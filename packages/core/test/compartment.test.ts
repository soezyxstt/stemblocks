import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, type Block } from "../src/block.ts";
import { check } from "../src/check.ts";
import { dark, light } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { SceneRunner } from "../src/scene.ts";
import type { StemDoc } from "../src/types.ts";

const base = { stem: 1 as const, id: "x", title: "Compartment test", about: "A small biomedical and process scene used only for tests." };

const run = (doc: StemDoc, t = 0, flat = 1, theme = light) => {
  const b = compileBlock(doc) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), []);
  const sim = new Sim(b.program);
  sim.at(t);
  const r = new SceneRunner(b.scene, sim);
  return { b, r, sim, items: r.items({ theme, width: 12, flat }) };
};

test("compartment ports resolve in local and group frames and particle count matches formula", () => {
  const { r, items } = run({
    ...base,
    nodes: {
      pool: { type: "compartment", at: [1, 2, 0], size: [2.4, 1.6], level: 0.5, count: 10, label: "Blood" },
      east: { type: "sphere", r: 0.1, at: "pool.right" },
      north: { type: "sphere", r: 0.1, at: "pool.top" },
    },
  }, 0, 1);
  const near = (a: readonly number[] | null, b: number[]) => a!.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} != ${b}`));
  near(r.placeOf("east"), [2.2, 2, 0]);
  near(r.placeOf("north"), [1, 2.8, 0]);
  // Particle count scales with `count` (compare count=10 against count=4)
  const rodCount = (items_: typeof items) => items_.filter((i) => i.t === "mesh" && i.node === "pool" && i.geo.inset === 1).reduce((s, i) => s + (i.t === "mesh" ? i.n : 0), 0);
  const fewer = run({
    ...base,
    nodes: { pool: { type: "compartment", at: [1, 2, 0], size: [2.4, 1.6], level: 0.5, count: 4, label: "Blood" } },
  }, 0, 1).items;
  assert.equal(rodCount(items) - rodCount(fewer), 6);
});

test("exchanges share scale, reverse on negative rate, and separate opposite arrows", () => {
  const { items } = run({
    ...base,
    nodes: {
      a: { type: "compartment", at: [-2.5, 0, 0], size: [2, 1.6], level: 0.8, label: "Blood" },
      b: { type: "compartment", at: [2.5, 0, 0], size: [2, 1.6], level: 0.3, label: "Tissue" },
      fwd: { type: "exchange", from: "a.right", to: "b.left", rate: 40, label: "In" },
      rev: { type: "exchange", from: "b.left", to: "a.right", rate: 10, label: "Out" },
    },
  }, 0, 1);
  const shaftOf = (node: string) => {
    const m = items.find((i) => i.t === "mesh" && i.node === node && i.geo.inset === 1);
    assert.ok(m && m.t === "mesh");
    const w = Math.hypot(m.m[0], m.m[1], m.m[2]);
    return { w, y: m.m[13] };
  };
  const f = shaftOf("fwd");
  const r = shaftOf("rev");
  // Larger rate gets wider shaft; opposite arrows sit in separate vertical lanes
  assert.ok(f.w > r.w * 2, `expected ${f.w} > ${r.w * 2}`);
  assert.ok(f.y > 0.2 && r.y < -0.2, `expected separated lanes, got ${f.y} and ${r.y}`);

  // Negative rate reverses arrowhead direction
  const neg = run({
    ...base,
    nodes: {
      x: { type: "exchange", from: [-2, 0, 0], to: [2, 0, 0], rate: -5, max: 10 },
    },
  }, 0, 1);
  const head = neg.items.find((i) => i.t === "mesh" && i.node === "x" && !i.geo.inset);
  assert.ok(head && head.t === "mesh");
  // Local +y of head points along -x when reversed
  assert.ok(head.m[4] < -0.1, `expected reversed head pointing -x, got ${head.m[4]}`);
});

test("membrane exposes out/in ports and animates open channels and active pumps", () => {
  const doc: StemDoc = {
    ...base,
    time: { duration: 4 },
    nodes: {
      mem: {
        type: "membrane", from: [-2.4, 0, 0], to: [2.4, 0, 0], thickness: 0.44,
        channels: [
          { at: 0.25, open: 1, flux: 1, tone: "cold", label: "K+" },
          { at: 0.55, open: 0, flux: 1, tone: "hot", label: "Na+" },
        ],
        pumps: [{ at: 0.82, rate: 1, outTone: "hot", inTone: "cold", label: "ATP" }],
      },
      outside: { type: "sphere", r: 0.1, at: "mem.out" },
      inside: { type: "sphere", r: 0.1, at: "mem.in" },
    },
  };
  const a = run(doc, 0, 1);
  const b = run(doc, 0.5, 0, dark);
  assert.ok(a.r.placeOf("outside")![1] > 0.25 && a.r.placeOf("inside")![1] < -0.25);
  assert.ok(a.items.some((i) => i.t === "label" && i.node === "mem" && i.key.endsWith("ch0")));
  assert.ok(b.items.some((i) => i.t === "mesh" && i.node === "mem"));
});

test("vessel radius responds to formula and pulse wave in 2D and 3D", () => {
  const make = (r: number, pulse: number) => run({
    ...base, time: { duration: 2 },
    nodes: { v: { type: "vessel", from: [-2.5, 0, 0], to: [2.5, 0, 0], r, pulse, phase: 0.5, label: "Aorta" } },
  }, 0.5, 0);
  const narrow = make(0.18, 0);
  const wide = make(0.36, 0.3);
  const maxY = (items: typeof narrow.items) => {
    const m = items.find((i) => i.t === "mesh" && i.node === "v" && i.glass);
    assert.ok(m && m.t === "mesh");
    let hi = 0;
    for (let k = 1; k < m.geo.c.length; k += 3) hi = Math.max(hi, Math.abs(m.geo.c[k]));
    return hi;
  };
  assert.ok(maxY(wide.items) > maxY(narrow.items) * 2);
});

test("heart ports connect to vessels and valves react to formulas", () => {
  const doc: StemDoc = {
    ...base,
    params: { sys: { value: 1, min: 0, max: 1 } },
    nodes: {
      h: { type: "heart", size: 2.6, ra: 0.4, rv: "0.8 - 0.5*sys", la: 0.4, lv: "0.8 - 0.5*sys", tricuspid: "1 - sys", mitral: "1 - sys", pulmonary: "sys", aortic: "sys", label: "Heart" },
      aorta: { type: "vessel", from: "h.ao", to: [2.4, 2.2, 0], r: 0.16, tone: "hot" },
      vc: { type: "vessel", from: [-2.8, 0.52, 0], to: "h.vc", r: 0.16, tone: "cold" },
    },
  };
  const s = run(doc, 0, 1);
  const d = run({ ...doc, params: { sys: { value: 0, min: 0, max: 1 } } }, 0, 1);
  // Systole opens the upper semilunar valves (y > 0.5); diastole opens the lower AV valves (y ~ 0.08)
  const valveYs = (items: typeof s.items) => items.filter((i) => i.t === "mesh" && i.node === "h" && i.n === 2 && !i.geo.inset).flatMap((m) => (m.t === "mesh" ? [m.m[13], m.m[16 + 13]] : []));
  const sysY = valveYs(s.items);
  const diaY = valveYs(d.items);
  assert.equal(sysY.length, 2);
  assert.equal(diaY.length, 2);
  assert.ok(sysY.every((y) => y > 0.6) && diaY.every((y) => Math.abs(y) < 0.3));
  // Check bad port error message lists valid heart ports
  const bad = compileBlock({ ...base, nodes: { h: { type: "heart" }, v: { type: "vessel", from: "h.bad", to: [2, 0, 0] } } }).issues.map((i) => `${i.message} ${i.hint}`).join();
  assert.match(bad, /no port "bad".*vc, pa, pv, ao, in, out/);
});

test("reactor reuses plant loop layout, pipes and tracer", () => {
  const doc: StemDoc = {
    ...base,
    time: { duration: 4 },
    view: { mode: "2d", modes: ["2d", "3d"] },
    nodes: {
      loop: { type: "group", layout: "loop", size: [8, 5] },
      pump: { type: "pump", in: "loop", label: "Pump" },
      cstr: { type: "reactor", in: "loop", level: 0.75, jacket: 0.8, label: "Reactor" },
      cond: { type: "condenser", in: "loop", label: "Cooler" },
      hold: { type: "tank", in: "loop", level: 0.6, label: "Tank" },
      p1: { type: "pipe", in: "loop", from: "pump.out", to: "cstr.in" },
      p2: { type: "pipe", in: "loop", from: "cstr.out", to: "cond.in" },
      p3: { type: "pipe", in: "loop", from: "cond.out", to: "hold.in" },
      p4: { type: "pipe", in: "loop", from: "hold.out", to: "pump.in" },
      dot: { type: "tracer", loop: "loop", s: "t" },
    },
    checks: [{ about: "Time stays within the loop", expr: "t >= 0 && t <= 4" }],
  };
  const r = check(doc);
  assert.deepEqual(r.issues.filter((i) => i.level === "error"), []);
  const m = run(doc, 1.5, 1).items.find((i) => i.node === "dot");
  assert.ok(m && m.t === "mesh");
  // At t = 1.5 the tracer is at the reactor (index 1: top of loop at [0, 2.5])
  assert.ok(Math.abs(m.m[12]) < 0.1 && Math.abs(m.m[13] - 2.5) < 0.1, `got ${m.m[12]}, ${m.m[13]}`);
});
