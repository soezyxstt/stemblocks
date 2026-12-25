import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { compileBlock, type Block } from "../src/block.ts";
import { light } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { loopPlaces } from "../src/place.ts";
import { pipeWay } from "../src/plant.ts";
import { samplePlot } from "../src/plot.ts";
import { SceneRunner } from "../src/scene.ts";
import { plain } from "../src/text.ts";
import type { StemDoc } from "../src/types.ts";

const base = { stem: 1 as const, id: "x", title: "Water goes round", about: "A small plant that is only here for a test." };
const plant = {
  plant: { type: "group", layout: "loop", size: [8, 6] },
  pump: { type: "pump", in: "plant", energy: 5 },
  boiler: { type: "boiler", in: "plant", energy: 100 },
  turbine: { type: "turbine", in: "plant", energy: 40 },
  condenser: { type: "condenser", in: "plant", energy: 65 },
  feed: { type: "pipe", in: "plant", from: "pump.out", to: "boiler.in" },
  drop: { type: "tracer", loop: "plant", s: "t" },
};
const run = (doc: StemDoc, t = 0, flat = 1) => {
  const b = compileBlock(doc) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), []);
  const sim = new Sim(b.program);
  sim.at(t);
  const r = new SceneRunner(b.scene, sim);
  return { b, r, sim, items: r.items({ theme: light, width: 12, flat }) };
};

test("four machines of a loop stand clockwise and point along the way round", () => {
  assert.deepEqual(loopPlaces(4, 8, 6).map((p) => [...p.at.slice(0, 2).map((v) => v + 0), p.dir]), [[-4, 0, "up"], [0, 3, "right"], [4, 0, "down"], [0, -3, "left"]]);
  for (let n = 1; n < 9; n++) assert.equal(loopPlaces(n, 8, 6).filter(Boolean).length, n);
});

test("a pipe leaves and enters along its ends, with right angles only", () => {
  const way = pipeWay({ at: [-4, 1, 0], out: [0, 1, 0] }, { at: [-1.5, 3, 0], out: [-1, 0, 0] }, [], 0.4);
  assert.deepEqual(way, [[-4, 1, 0], [-4, 3, 0], [-1.5, 3, 0]]);
  // Two ends that look away from each other: it has to go around
  const back = pipeWay({ at: [0, 0, 0], out: [-1, 0, 0] }, { at: [4, 2, 0], out: [1, 0, 0] }, [], 0.5);
  assert.ok(back[1][0] < 0 && back.at(-2)![0] > 4);
  back.slice(1).forEach((q, i) => assert.ok(Math.min(Math.abs(q[0] - back[i][0]), Math.abs(q[1] - back[i][1])) < 1e-9));
});

test("a port follows its node, also into another group", () => {
  const { r, sim } = run({
    ...base, time: { duration: 4 },
    nodes: {
      cart: { type: "group", at: ["t", 2, 0], rot: [0, 0, "pi/2"] },
      motor: { type: "pump", in: "cart", at: [1, 0, 0] },
      mark: { type: "sphere", r: 0.1, at: "motor.out" },
      rod: { type: "cylinder", r: 0.1, from: "mark", to: [0, 0, 0] },
      end: { type: "sphere", r: 0.1, at: "rod.to" },
    },
  }, 3);
  const near = (a: readonly number[] | null, b: number[]) => a!.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} is not ${b}`));
  // The motor stands one step up from the cart, and its outlet 0.68 further
  near(r.placeOf("mark"), [3, 3.68, 0]);
  near(r.placeOf("end"), [0, 0, 0]);
  sim.at(1);
  near(r.placeOf("mark"), [1, 3.68, 0]);
});

test("a wrong name of a node or a port says what there is", () => {
  const bad = (to: string) => compileBlock({ ...base, nodes: { pump: { type: "pump" }, p: { type: "pipe", from: "pump.out", to } } }).issues.map((i) => `${i.path} ${i.message} ${i.hint}`).join();
  assert.match(bad("pumpp.in"), /nodes\.p\.to There is no node "pumpp" Did you mean "pump"/);
  assert.match(bad("pump.exit"), /no port "exit" It has in, out, side/);
  const round = compileBlock({ ...base, nodes: { a: { type: "sphere", r: 1, at: "b" }, b: { type: "sphere", r: 1, at: "a" } } }).issues;
  assert.match(round[0].message, /take their place from each other/);
});

test("energy arrows of one plant share a scale, and have words of their own", () => {
  const { items } = run({ ...base, time: { duration: 4 }, nodes: plant });
  const words = items.filter((i) => i.t === "label").map((i) => i.t === "label" && i.key);
  assert.deepEqual(words.sort(), ["boiler#1e", "condenser#1e", "pump#1head", "pump#1value", "turbine#1head", "turbine#1value"]);
  const wide = (node: string) => {
    const m = items.filter((i) => i.node === node && i.t === "mesh").at(-1)!;
    if (m.t !== "mesh") return 0;
    const xs = Array.from(m.geo.c).filter((_, i) => i % 3 === 0).map(Math.abs);
    const at = [...new Set(xs.map((v) => +v.toFixed(2)))].sort((a, b) => a - b);
    return at.at(-2)!;
  };
  assert.ok(wide("boiler") > wide("condenser") && wide("condenser") > wide("turbine"));
});

test("on a phone the names of a loop fit beside each other", () => {
  const long = Object.fromEntries(Object.entries(plant).map(([k, n]) => [k, "energy" in n ? { ...n, label: "Evaporator" } : n]));
  const r = check({ ...base, time: { duration: 4 }, view: { mode: "2d", modes: ["2d"] }, nodes: long } as StemDoc);
  assert.deepEqual(r.issues.filter((i) => /cover|leave/.test(i.message)), []);
});

test("a tracer passes machine k between k and k + 1", () => {
  const at = (t: number) => {
    const m = run({ ...base, time: { duration: 4 }, nodes: plant }, t).items.find((i) => i.node === "drop")!;
    return m.t === "mesh" ? [m.m[12], m.m[13]].map((v) => Math.round(v * 100) / 100 + 0) : [];
  };
  assert.deepEqual(at(0.5), [-4, 0]);
  assert.deepEqual(at(1.5), [0, 3]);
  assert.deepEqual(at(2.5), [4, 0]);
  assert.deepEqual(at(3.5), [0, -3]);
});

test("a curve with its own x closes a loop, and marked points come along", () => {
  const { b, sim } = run({ ...base, params: { r: { value: 2, min: 1, max: 3 } }, nodes: { a: { type: "sphere", r: 1 } }, plots: { p: { over: { u: [0, 6.283185307179586] }, y: [{ expr: "r*sin(u)", x: "r*cos(u)", inside: true }, { expr: "0*u", x: "4*u/tau", mark: false }], points: { top: { x: 0, y: "r" } } } } });
  const c = samplePlot(b.plots[0], sim, new Float64Array(sim.e.length));
  assert.ok(Math.abs(c.x[0] + 2) < 1e-6 && Math.abs(c.x[1] - 4) < 1e-6);
  assert.ok(Math.abs(c.xss[0][0] - c.xss[0].at(-1)!) < 1e-6);
  const { label, ...top } = c.points[0];
  assert.deepEqual(top, { id: "top", x: 0, y: 2, side: undefined });
  assert.equal(plain(label[""], sim.e), "top");
});

test("property functions check their units", () => {
  const issues = (P: string) => check({ ...base, params: { P: { value: 100, min: 50, max: 200, unit: P }, T: { value: 400, min: 390, max: 450, unit: "K" } }, vars: { h: { expr: "water_h(P, T)", unit: "kJ/kg" } }, nodes: { a: { type: "sphere", r: 1 } } }).issues.filter((i) => i.level === "error").map((i) => i.message).join();
  assert.equal(issues("kPa"), "");
  assert.match(issues("Pa"), /takes kPa at place 1.*0\.001/);
  assert.match(issues("K"), /takes kPa at place 1, not K/);
});

test("a chart that is drawn by hand is noticed", () => {
  const nodes = { a: { type: "sphere", r: 1 }, ...Object.fromEntries([1, 2, 3, 4].map((v) => [`t${v}`, { type: "label", at: [v, 0, 0], text: String(v) }])) };
  assert.ok(check({ ...base, nodes }).issues.some((i) => /scale of a chart/.test(i.message)));
});
