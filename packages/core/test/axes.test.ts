import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, type Block } from "../src/block.ts";
import { basisAt, toCoords, toValues } from "../src/axes.ts";
import type { Env } from "../src/expr.ts";
import { light } from "../src/look.ts";
import { cross, dot, type V3 } from "../src/math.ts";
import { Sim } from "../src/model.ts";
import { SceneRunner, type Item, type LabelItem, type LineItem } from "../src/scene.ts";
import { Stem } from "../src/stem.ts";
import { plain } from "../src/text.ts";
import type { StemDoc } from "../src/types.ts";

const near = (a: ArrayLike<number>, b: ArrayLike<number>, tol = 1e-6, say = "") => {
  assert.equal(a.length, b.length);
  for (let i = 0; i < a.length; i++) assert.ok(Math.abs(a[i] - b[i]) <= tol, `${say} [${Array.from(a)}] is not [${Array.from(b)}]`);
};
const docOf = (nodes: Record<string, unknown>, more: object = {}) => ({ stem: 1, id: "x", title: "Axes", about: "Only here for a test.", nodes, ...more }) as unknown as StemDoc;
const issues = (nodes: Record<string, unknown>, more: object = {}) => (compileBlock(docOf(nodes, more)) as Block).issues.filter((i) => i.level === "error");
const scene = (nodes: Record<string, unknown>, more: object = {}) => {
  const b = compileBlock(docOf(nodes, more)) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), []);
  const sim = new Sim(b.program);
  for (const _ of sim.prepare());
  const run = new SceneRunner(b.scene, sim);
  return { b, sim, run, draw: (flat = 1, t = 0, small = false) => (sim.at(t), run.items({ theme: light, width: 8, flat, small })) };
};
/** Where a place such as "p.foot" is: a line from there ends in the picture */
const placeOf = (nodes: Record<string, unknown>, at: string, t = 0, more: object = {}): number[] => {
  const line = scene({ ...nodes, probe: { type: "line", points: [at, [9, 9, 9]] } }, more).draw(1, t).find((i): i is LineItem => i.node === "probe" && i.t === "line")!;
  return Array.from(line.p.slice(0, 3));
};
const words = (items: Item[], node: string, e: Env = new Float64Array()) => items.filter((i): i is LabelItem => i.node === node && i.t === "label").map((l) => plain(l.text, l.values ?? e));
const { sin, cos, PI } = Math;

test("coordinates and places lead back to each other in every system", () => {
  near(toValues("spherical", [2, PI / 2, PI / 2]), [0, 2, 0], 1e-12);
  near(toValues("spherical", [2, 0, 1]), [0, 0, 2], 1e-12);
  near(toValues("cylindrical", [2, PI / 2, 3]), [0, 2, 3], 1e-12);
  near(toValues("polar", [2, PI, 0]), [-2, 0, 0], 1e-12);
  for (const s of ["cartesian", "polar", "cylindrical", "spherical", "complex"] as const) for (const q of [[1.3, 0.7, 0.4], [0.2, 2.6, -1.9], [2, 1.5, 3]] as V3[]) {
    if (s === "polar") q[2] = 0;
    near(toCoords(s, toValues(s, q)), q, 1e-9, s);
  }
});

test("unit vectors are the directions in which each coordinate grows, right-handed", () => {
  for (const s of ["cartesian", "cylindrical", "spherical"] as const) {
    const q: V3 = [1.4, 0.8, 2.1];
    const b = basisAt(s, q);
    near(cross(b[0], b[1]), b[2], 1e-9, s);
    for (let i = 0; i < 3; i++) {
      const h = 1e-6;
      const to = q.map((v, j) => v + (i === j ? h : 0)) as V3;
      const [x, y] = [toValues(s, q), toValues(s, to)];
      const d = y.map((v, j) => v - x[j]);
      const l = Math.hypot(...d);
      near(b[i], d.map((v) => v / l), 1e-5, `${s} ${i}`);
      assert.ok(Math.abs(dot(b[i], b[i]) - 1) < 1e-12);
    }
  }
});

test("z stands up in a sphere: x comes to the reader, y goes right", () => {
  const nodes = { a: { type: "axes", system: "spherical", at: [1, 0, 0] }, p: { type: "point", on: "a", at: [2, 0.5, 0.3] } };
  near(placeOf(nodes, "p"), [1 + 2 * sin(0.5) * sin(0.3), 2 * cos(0.5), 2 * sin(0.5) * cos(0.3)], 1e-5);
  near(placeOf(nodes, "p.foot"), [1 + 2 * sin(0.5) * sin(0.3), 0, 2 * sin(0.5) * cos(0.3)], 1e-5);
  const c = { a: { type: "axes", z: [0, 3] }, p: { type: "point", on: "a", at: [1, 2, 3] } };
  near(placeOf(c, "p"), [1, 2, 3]);
  near(placeOf({ ...c, a: { ...c.a, up: "z" } }, "p"), [2, 3, 1]);
});

test("scale, origin and a turned group carry the point", () => {
  near(placeOf({ a: { type: "axes", x: [2000, 2020], y: [10, 30], size: [5, 3] }, p: { type: "point", on: "a", at: [2012, 18] } }, "p"), [3, 1.2, 0], 1e-5);
  near(placeOf({ a: { type: "axes", x: [0, 10], y: [0, 5], size: 4 }, p: { type: "point", on: "a", at: [5, 5] } }, "p"), [2, 2, 0], 1e-5);
  near(placeOf({ g: { type: "group", at: [1, 1, 0], rot: [0, 0, PI / 2] }, a: { type: "axes", in: "g" }, p: { type: "point", on: "a", at: [2, 0] } }, "p"), [1, 3, 0], 1e-5);
});

test("a point at a node shows the coordinates of that node", () => {
  const nodes = { b: { type: "sphere", r: 0.1, at: [1, 2, 0] }, a: { type: "axes", at: [0, 1, 0], rot: [0, 0, PI / 4] }, p: { type: "point", on: "a", at: "b" } };
  near(placeOf(nodes, "p"), [1, 2, 0], 1e-5);
  // In the turned axes it lies on x, at the root of 2
  near(placeOf(nodes, "p.x"), [1, 2, 0], 1e-5);
  near(placeOf(nodes, "p.y"), [0, 1, 0], 1e-5);
});

const C = { a: { type: "axes", system: "complex", r: 4 } };
const z = { type: "phasor", on: "a", at: [1, 2] };
const w = { type: "phasor", on: "a", at: [3, -1] };
test("sum, product, conjugate and root are those of complex numbers", () => {
  const to = (n: object) => placeOf({ ...C, z, w, s: { type: "phasor", on: "a", ...n } }, "s.to").slice(0, 2);
  near(to({ sum: ["z", "w"] }), [4, 1], 1e-5);
  near(to({ product: ["z", "w"] }), [5, 5], 1e-5);
  near(to({ conjugate: "z" }), [1, -2], 1e-5);
  const [x, y] = to({ root: "z", n: 2 });
  near([x * x - y * y, 2 * x * y], [1, 2], 1e-5);
  near(to({ polar: [2, PI / 6], after: "z" }), [1 + 2 * cos(PI / 6), 3], 1e-5);
});

test("all phasors turn with their axes, and a chain stays closed", () => {
  const turn = { ...C, a: { ...C.a, turn: "pi/2*t" } };
  const more = { time: { duration: 4 } };
  near(placeOf({ ...turn, z }, "z.to", 1, more), [-2, 1, 0], 1e-4);
  const chain = { ...turn, z, w: { ...w, after: "z" }, s: { type: "phasor", on: "a", sum: ["z", "w"] } };
  near(placeOf(chain, "w.to", 1.3, more), placeOf(chain, "s.to", 1.3, more), 1e-5);
});

test("the wave has the height of the projection at this moment", () => {
  for (const part of ["im", "re"] as const) {
    const { draw } = scene({ a: { type: "axes", system: "complex", turn: "2*t", wave: { length: 5, of: part, turns: 2 } }, z: { type: "phasor", on: "a", polar: [1.2, 0.4] } }, { time: { duration: 6 } });
    for (const t of [0.3, 1.1, 4]) {
      const lines = draw(1, t).filter((i): i is LineItem => i.node === "z" && i.t === "line");
      const done = lines.filter((l) => !l.dash && l.width === 2.75)[0];
      const k = part === "im" ? 1 : 0;
      const end = done.p[done.p.length - 3 + k];
      assert.ok(Math.abs(end - 1.2 * (part === "im" ? sin : cos)(2 * t + 0.4)) < 0.13, `${part} at ${t}: ${end}`);
    }
  }
});

test("a hand moves the parameters behind a point and a phasor", () => {
  const params = { th: { label: "a", value: 40, min: 0, max: 180 }, ph: { label: "b", value: 30, min: 0, max: 360 }, V: { label: "c", value: 1, min: 0, max: 3 }, f: { label: "d", value: 0, min: -3, max: 3 } };
  const s = scene({ a: { type: "axes", system: "spherical" }, p: { type: "point", on: "a", at: [1, "th*pi/180", "ph*pi/180"] } }, { params });
  s.draw(0);
  // A line of sight along -z meets the front of the sphere
  const [th, ph] = [70, 20].map((v) => (v * PI) / 180);
  const at = [sin(th) * sin(ph), cos(th)];
  const got = s.run.reach("p", [at[0], at[1], 9], [0, 0, -1])!;
  near([got.th, got.ph], [70, 20], 1e-6);
  const c = scene({ a: { type: "axes", system: "complex", size: 6, turn: "0.5" }, q: { type: "phasor", on: "a", polar: ["V", "f"] } }, { params });
  c.draw(1);
  const next = c.run.reach("q", [2 * 2 * cos(1.2), 2 * 2 * sin(1.2), 9], [0, 0, -1])!;
  near([next.V, next.f], [2, 0.7], 1e-6);
  // The page asks the block itself
  const stem = new Stem(docOf({ a: { type: "axes", system: "complex" }, q: { type: "phasor", on: "a", polar: ["V", "f"] } }, { params }));
  near(Object.values(stem.follow("q", [0, 2, 9], [0, 0, -1])!), [2, PI / 2], 1e-6);
  assert.equal(scene({ ...C, z }).run.reach("z", [0, 0, 9], [0, 0, -1]), null);
});

test("ticks are round numbers, and a turning plane has none", () => {
  const nodes = { a: { type: "axes", x: [0, 2000], y: [0, 1], size: [5, 3], unit: "N", names: ["Load", ""] } };
  const said = words(scene(nodes).draw(), "a");
  assert.ok(said.includes("1000") && said.includes("0.4") && said.includes("Load (N)"), said.join());
  assert.ok(!words(scene({ ...C, a: { ...C.a, turn: "t" }, z }, { time: { duration: 2 } }).draw(), "a").some((q) => /\d/.test(q)));
});

test("axes without a span have one, and r gives it to all of them", () => {
  near(placeOf({ a: { type: "axes" } }, "a.x"), [3, 0, 0], 0.5);
  near(placeOf({ a: { type: "axes" } }, "a.y"), [0, 2, 0], 0.5);
  near(placeOf({ a: { type: "axes", r: 5, y: [0, 1] } }, "a.x"), [5, 0, 0], 0.5);
  near(placeOf({ a: { type: "axes", r: 5, y: [0, 1] } }, "a.y"), [0, 1, 0], 0.5);
});

test("names of angles follow the axes, and other books have others", () => {
  const p = { type: "point", on: "a", at: [1, 0.8, 0.9] };
  assert.deepEqual(words(scene({ a: { type: "axes", system: "spherical" }, p }).draw(0), "p"), ["θ", "φ"]);
  assert.deepEqual(words(scene({ a: { type: "axes", system: "spherical", angles: ["$\\varphi$", "$\\theta$"] }, p }).draw(0), "p"), ["φ", "θ"]);
});

test("nothing is drawn again while nothing moves", () => {
  const s = scene({ a: { type: "axes", grid: true }, ...{ p: { type: "point", on: "a", at: [1, 1], label: "$P$" } } });
  const [x, y] = [s.draw(), s.draw()].map((i) => i.find((q): q is LineItem => q.t === "line")!.p);
  assert.equal(x, y);
});

test("legend rows give the size of a phasor with its unit", () => {
  const params = { V: { label: "V", value: 3, unit: "V", hidden: true }, U: { label: "U", value: 4, unit: "V", hidden: true } };
  const { b, sim } = scene({ a: { type: "axes", system: "complex", r: 5 }, r: { type: "phasor", on: "a", polar: ["V", 0], label: "$V_R$" }, l: { type: "phasor", on: "a", polar: ["U", "pi/2"], label: "$V_L$" }, s: { type: "phasor", on: "a", sum: ["r", "l"], label: "$V$", about: "Voltage of the source" } }, { params });
  near(b.legend.map((r) => r.f(sim.e)), [3, 4, 5], 1e-9);
  assert.deepEqual(b.legend.map((r) => r.unit), ["V", "V", "V"]);
});

test("errors say what to do", () => {
  const say = (nodes: Record<string, unknown>) => issues(nodes).map((i) => `${i.message} ${i.hint ?? ""}`).join(" ");
  assert.match(say({ p: { type: "point", on: "a", at: [1, 1] } }), /Add \{ "type": "axes" \}/);
  assert.match(say({ a: { type: "axes" }, z }), /"system": "complex"/);
  assert.match(say({ ...C, z: { type: "phasor", on: "a" } }), /polar/);
  assert.match(say({ ...C, z: { type: "phasor", on: "a", sum: ["s"] }, s: { type: "phasor", on: "a", sum: ["z"] } }), /made from itself/);
  assert.match(say({ a: { type: "axes", system: "spherical" }, p: { type: "point", on: "a", at: [1, 1] } }), /angle from the pole/);
  assert.match(say({ a: { type: "axes", system: "complex", wave: 4 } }), /"turn": "w\*t"/);
});
