import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, compiled } from "../src/block.ts";
import { check } from "../src/check.ts";
import { compile, Scope } from "../src/expr.ts";
import { dark, light, type RGB } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { SceneRunner, type Item, type MeshItem } from "../src/scene.ts";
import { themeOf } from "../src/style.ts";
import type { StemDoc } from "../src/types.ts";

const make = (more: object) => ({ stem: 1, id: "x", title: "Basics", about: "Test of new basic helpers and elements.", ...more }) as unknown as StemDoc;
const draw = (doc: StemDoc, t = 0, theme = light, flat = 0): Item[] => {
  const b = compileBlock(doc);
  assert.ok(compiled(b), JSON.stringify(b.issues));
  const sim = new Sim(b.program);
  sim.at(t);
  return new SceneRunner(b.scene, sim).items({ theme: themeOf(doc, theme), width: 6, flat });
};
const evalExpr = (src: string, vars: Record<string, number> = {}): number => {
  const scope = new Scope();
  const slots: [number, number][] = Object.entries(vars).map(([k, v]) => [scope.add(k), v]);
  const c = compile(src, scope);
  const e = new Float64Array(scope.size.n + 4);
  for (const [s, v] of slots) e[s] = v;
  return c.f(e);
};
const closeRgb = (a: ArrayLike<number>, b: RGB, off = 0) => {
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(a[off + i] - b[i]) < 1e-4, `channel ${i}: ${a[off + i]} vs ${b[i]}`);
};

test("pick selects by rounded clamped index and checks units", () => {
  assert.equal(evalExpr("pick(0, 10, 20, 30)"), 10);
  assert.equal(evalExpr("pick(1, 10, 20, 30)"), 20);
  assert.equal(evalExpr("pick(2.4, 10, 20, 30)"), 30);
  assert.equal(evalExpr("pick(-5, 10, 20, 30)"), 10);
  assert.equal(evalExpr("pick(99, 10, 20, 30)"), 30);
  assert.ok(Number.isNaN(evalExpr("pick(none, 10, 20, 30)")));

  const good = check(make({
    params: { k: { value: 1, min: 0, max: 2, step: 1 } },
    vars: { d: { expr: "pick(k, 1, 2, 3) * 1", unit: "m" } },
    nodes: { b: { type: "box", size: [1, 1, 1] } },
  }));
  assert.ok(good.ok, JSON.stringify(good.issues));

  const bad = check(make({
    params: { k: { value: 1, min: 0, max: 2, step: 1 }, L: { value: 2, min: 1, max: 3, unit: "m" }, T: { value: 2, min: 1, max: 3, unit: "s" } },
    vars: { x: "pick(k, L, T)" },
    nodes: { b: { type: "box", size: [1, 1, 1] } },
  }));
  assert.ok(!bad.ok && bad.issues.some((i) => /pick\(\) mixes/.test(i.message)), JSON.stringify(bad.issues));
});

test("formula-valued tone switches per copy and supports pick and custom tones", () => {
  const doc = make({
    tones: { custom: { light: "#3d8f5a", dark: "#6cc58c" } },
    params: { mode: { value: 1, min: 0, max: 2, step: 1 } },
    nodes: {
      dots: { type: "sphere", repeat: { i: 3 }, at: ["i - 1", 0, 0], r: 0.2, tone: "pick(i, cold, custom, accent)" },
      flag: { type: "box", at: [0, 1, 0], size: [0.5, 0.5, 0.5], tone: "mode > 0.5 ? hot : cold" },
    },
  });
  const r = check(doc);
  assert.ok(r.ok, JSON.stringify(r.issues));
  assert.ok(!r.issues.some((i) => i.path === "tones.custom"), "custom tone in formula must not warn as unused");

  for (const theme of [light, dark]) {
    const items = draw(doc, 0, theme);
    const t = themeOf(doc, theme);
    const dots = items.find((i): i is MeshItem => i.t === "mesh" && i.node === "dots")!;
    assert.equal(dots.n, 3);
    closeRgb(dots.c, t.tones.cold, 0);
    closeRgb(dots.c, t.tones["custom" as keyof typeof t.tones], 4);
    closeRgb(dots.c, t.tones.accent, 8);
    const flag = items.find((i): i is MeshItem => i.t === "mesh" && i.node === "flag")!;
    closeRgb(flag.c, t.tones.hot, 0);
  }
});

test("unknown tone typo gives a helpful error", () => {
  const b = compileBlock(make({ nodes: { a: { type: "box", size: [1, 1, 1], tone: "acsent" } } }));
  assert.ok(!compiled(b));
  assert.ok(b.issues.some((i) => i.path === "nodes.a.tone" && /not a tone/.test(i.message) && /accent/.test(i.hint ?? "")), JSON.stringify(b.issues));
});

test("spacing, timing and waveform helpers compute exact values and respect units", () => {
  assert.equal(evalExpr("even(0, 5, -2, 2)"), -2);
  assert.equal(evalExpr("even(2, 5, -2, 2)"), 0);
  assert.equal(evalExpr("even(4, 5, -2, 2)"), 2);
  assert.equal(evalExpr("even(0, 1, -2, 2)"), 0);

  assert.equal(evalExpr("slot(0, 4, 0, 8)"), 1);
  assert.equal(evalExpr("slot(3, 4, 0, 8)"), 7);

  assert.equal(evalExpr("unmix(2, 6, 1)"), 0);
  assert.equal(evalExpr("unmix(2, 6, 4)"), 0.5);
  assert.equal(evalExpr("unmix(2, 6, 9)"), 1);

  assert.equal(evalExpr("remap(4, 2, 6, 10, 20)"), 15);
  assert.equal(evalExpr("remap(0, 2, 6, 10, 20)"), 10);
  assert.equal(evalExpr("remap(9, 2, 6, 10, 20)"), 20);

  assert.ok(Math.abs(evalExpr("bounce(0)") - 0) < 1e-12);
  assert.ok(Math.abs(evalExpr("bounce(0.5)") - 0.5) < 1e-12);
  assert.ok(Math.abs(evalExpr("bounce(1)") - 1) < 1e-12);
  assert.ok(Math.abs(evalExpr("bounce(1.5)") - 0.5) < 1e-12);
  assert.ok(Math.abs(evalExpr("bounce(2)") - 0) < 1e-12);
  assert.ok(Math.abs(evalExpr("bounce(-0.25)") - 0.25) < 1e-12);

  assert.equal(evalExpr("pulse(1, 2, 4, 5, 0.5)"), 0);
  assert.equal(evalExpr("pulse(1, 2, 4, 5, 3)"), 1);
  assert.equal(evalExpr("pulse(1, 2, 4, 5, 6)"), 0);
  assert.ok(Math.abs(evalExpr("pulse(1, 2, 4, 5, 1.5)") - 0.5) < 1e-12);

  const ok = check(make({
    time: { duration: 4, unit: "s" },
    params: {
      a: { value: 1, min: 0, max: 2, unit: "m" },
      b: { value: 5, min: 3, max: 8, unit: "m" },
      sec: { value: 1, hidden: true, unit: "s" },
    },
    vars: {
      p: { expr: "even(1, 3, a, b)", unit: "m" },
      q: { expr: "slot(0, 4, a, b)", unit: "m" },
      u: { expr: "unmix(0*sec, 4*sec, t)", unit: "1" },
      y: { expr: "remap(t, 0*sec, 4*sec, a, b)", unit: "m" },
      w: { expr: "pulse(0.5*sec, 1*sec, 3*sec, 3.5*sec, t)", unit: "1" },
      z: { expr: "bounce(t/sec)", unit: "1" },
    },
    nodes: { box: { type: "box", at: ["y/a", 0, 0], size: [1, 1, 1] } },
  }));
  assert.ok(ok.ok, JSON.stringify(ok.issues));
});

test("bucket draws single fill, stacked layers, wave, mark, spout and live ports", () => {
  const doc = make({
    maps: { when: ["#173f7a", "#59b8a8", "#d9572b"] },
    params: { h: { value: 0.6, min: 0, max: 1, step: 0.05 } },
    nodes: {
      cup: { type: "bucket", at: [-2, 0, 0], size: [1.8, 2.2], level: "h", mark: 0.8, markLabel: "10 ml", spout: "right", spoutAt: 0.85, wave: "0.03*sin(6*px)", tone: "cold", label: "Cup" },
      stack: { type: "bucket", at: [2, 0, 0], size: [1.8, 2.2], shape: "round", layers: { count: 4, height: "0.15", color: "i" }, map: "when", range: [0, 3], label: "Layers" },
      floatDot: { type: "sphere", at: "cup.surface", r: 0.08, tone: "accent" },
      drain: { type: "line", points: ["cup.spout", [0, -1, 0]], tone: "cold" },
    },
  });
  const r = check(doc);
  assert.ok(r.ok, JSON.stringify(r.issues));
  for (const flat of [0, 1]) {
    const items = draw(doc, 0, light, flat);
    const cupMeshes = items.filter((i): i is MeshItem => i.t === "mesh" && i.node === "cup");
    const stackMeshes = items.filter((i): i is MeshItem => i.t === "mesh" && i.node === "stack");
    assert.ok(cupMeshes.length >= 1, `cup meshes at flat=${flat}`);
    assert.ok(stackMeshes.some((m) => m.n >= 4), `stacked layers mesh at flat=${flat}`);
    const dot = items.find((i): i is MeshItem => i.t === "mesh" && i.node === "floatDot")!;
    // surface port sits above bucket bottom (-1.1) and below top (+1.1)
    assert.ok(dot.m[13] > -0.5 && dot.m[13] < 0.8, `surface port y=${dot.m[13]}`);
  }
});

test("wheel draws all five kinds and rotates rim/mark ports with angle", () => {
  const doc = make({
    params: { th: { value: 1.2, min: 0, max: 6.28, step: 0.1 } },
    nodes: {
      sp: { type: "wheel", at: [-4, 0, 0], r: 0.8, kind: "spokes", count: 6, angle: "th", mark: true, label: "Flywheel" },
      bl: { type: "wheel", at: [-2, 0, 0], r: 0.8, kind: "blades", count: 8, angle: "th", tone: "accent", label: "Turbine" },
      gr: { type: "wheel", at: [0, 0, 0], r: 0.8, kind: "gear", count: 14, angle: "-th", mark: true, label: "Gear" },
      ds: { type: "wheel", at: [2, 0, 0], r: 0.8, kind: "disc", angle: "th", label: "Disc" },
      tr: { type: "wheel", at: [4, 0, 0], r: 0.8, kind: "tire", angle: "-th", mark: true, label: "Tire" },
      pin: { type: "sphere", at: "sp.rim", r: 0.08, tone: "accent" },
    },
  });
  const r = check(doc);
  assert.ok(r.ok, JSON.stringify(r.issues));
  const items = draw(doc, 0, light, 0);
  for (const id of ["sp", "bl", "gr", "ds", "tr"]) {
    assert.ok(items.some((i) => i.t === "mesh" && i.node === id), `${id} drawn`);
  }
  const pin = items.find((i): i is MeshItem => i.t === "mesh" && i.node === "pin")!;
  assert.ok(Math.abs(pin.m[12] - (-4 + 0.8 * Math.cos(1.2))) < 1e-4);
  assert.ok(Math.abs(pin.m[13] - (0.8 * Math.sin(1.2))) < 1e-4);
});

test("particles draws stream, rise, gas, radial, shear profile, and variable speed", () => {
  const doc = make({
    time: { duration: 4, unit: "s" },
    nodes: {
      pipe: { type: "particles", kind: "stream", from: [-3, 1.5, 0], to: [3, 1.5, 0], width: 0.8, count: 80, r: 0.04, speed: "2*(1 - (2*py)^2)", tone: "cold" },
      nozzle: { type: "particles", kind: "stream", from: [-3, 0, 0], to: [3, 0, 0], width: 0.6, count: 60, r: 0.04, speed: "1 + 3*exp(-((px - 0.5)/0.15)^2)", tone: "velocity" },
      steam: { type: "particles", kind: "rise", from: [-2, -2, 0], to: [-2, -0.5, 0], width: 0.3, spread: 0.5, grow: 1.2, fade: true, count: 40, r: 0.04, speed: 1, tone: "muted" },
      atoms: { type: "particles", kind: "gas", at: [0, -1.5, 0], size: [1.4, 1.2], count: 40, r: 0.05, speed: 1.5, tone: "hot" },
      burst: { type: "particles", kind: "radial", at: [2.5, -1.5, 0], width: 1.1, fade: true, count: 40, r: 0.04, speed: 1.2, color: "u", map: "thermal", range: [0, 1] },
    },
  });
  const r = check(doc);
  assert.ok(r.ok, JSON.stringify(r.issues));
  const f0 = draw(doc, 0, light, 0);
  const f1 = draw(doc, 1.2, light, 0);
  for (const id of ["pipe", "nozzle", "steam", "atoms", "burst"]) {
    const m0 = f0.find((i): i is MeshItem => i.t === "mesh" && i.node === id)!;
    const m1 = f1.find((i): i is MeshItem => i.t === "mesh" && i.node === id)!;
    assert.ok(m0 && m1 && m0.n > 0 && m1.n > 0, `${id} drawn`);
    // Particles actually moved between t = 0 and t = 1.2
    let moved = false;
    for (let k = 0; k < Math.min(m0.n, m1.n); k++) {
      if (Math.abs(m0.m[k * 16 + 12] - m1.m[k * 16 + 12]) > 1e-3 || Math.abs(m0.m[k * 16 + 13] - m1.m[k * 16 + 13]) > 1e-3) {
        moved = true;
        break;
      }
    }
    assert.ok(moved, `${id} must move over time`);
  }
});

test("1000 particles render well under 1 ms per frame in Node with reused buffers", () => {
  const doc = make({
    time: { duration: 10, unit: "s" },
    nodes: {
      p: { type: "particles", kind: "stream", from: [-5, 0, 0], to: [5, 0, 0], width: 1.5, count: 1000, r: 0.04, speed: "2*(1 - (2*py)^2)", tone: "cold" },
    },
  });
  const b = compileBlock(doc);
  assert.ok(compiled(b), JSON.stringify(b.issues));
  const sim = new Sim(b.program);
  const runner = new SceneRunner(b.scene, sim);
  const opts = { theme: light, width: 10, flat: 0 };
  // Warm up JIT and allocate reusable typed arrays once
  for (let k = 0; k < 20; k++) {
    sim.at(k * 0.05);
    runner.items(opts);
  }
  const first = runner.items(opts).find((i): i is MeshItem => i.t === "mesh" && i.node === "p")!;
  assert.equal(first.n, 1000);
  const refM = first.m;
  const N = 200;
  const t0 = performance.now();
  for (let k = 0; k < N; k++) {
    sim.at(1 + k * 0.03);
    const items = runner.items(opts);
    const mesh = items[0] as MeshItem;
    assert.equal(mesh.m, refM, "instance matrix buffer must be reused across frames");
  }
  const ms = (performance.now() - t0) / N;
  assert.ok(ms < 1, `1000 particles took ${ms.toFixed(3)} ms/frame, expected < 1 ms`);
});




