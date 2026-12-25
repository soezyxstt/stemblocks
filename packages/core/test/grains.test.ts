import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { areaOf, Grains, pressure, sizeFor, type Setup } from "../src/granular.ts";
import type { Sand } from "../src/grains.ts";
import { Sim } from "../src/model.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const g = 9.80665;
const deg = Math.PI / 180;
const near = (a: number, b: number, tol: number, what = "") => assert.ok(Math.abs(a - b) <= tol * Math.max(Math.abs(b), 1e-12), `${what} ${a} is not near ${b}`);
const setup = (o: Partial<Setup>): Setup => {
  const s: Setup = { size: 0, spread: 0.2, count: 200, seed: 1, fill: [-2, 2], top: () => 1.5, ground: () => 0, pour: null, density: 2.65, gravity: g, friction: 0.5, wallFriction: 0.5, roll: 0.3, cohesion: 0, bounce: 0.3, drag: 0, stiff: 300, waterDensity: 1, until: 2, frames: 80, fine: 1, walls: () => [Float64Array.of(-9, 0, 9, 0)], water: null, shake: null, ...o };
  if (!s.size) s.size = s.fill ? sizeFor(areaOf(s.fill, s.top, s.ground).area, s.count) : 0.1;
  return s;
};
const run = (o: Partial<Setup>) => {
  const q = new Grains(setup(o));
  q.finish();
  return q;
};
const weight = (q: Grains) => q.r.reduce((a, r) => a + q.s.density * Math.PI * r * r * g, 0);
const box = (x: number) => () => [Float64Array.of(-x, 0, x, 0), Float64Array.of(-x, 0, -x, 9), Float64Array.of(x, 0, x, 9)];
const last = (q: Grains) => q.frames[q.frames.length - 1];

test("a block that cannot roll slips on a plane at the friction angle, and as fast as the law says", () => {
  const slide = (a: number) => {
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const q = run({ count: 1, size: 0.4, spread: 0, roll: 5, fill: [-0.25, 0.25], top: (x) => -x * (s / c) + 0.55, ground: (x) => -x * (s / c), walls: () => [Float64Array.of(-20 * c, 20 * s, 20 * c, -20 * s)], until: 1, frames: 40 });
    return Math.hypot(last(q).at[0] - q.frames[0].at[0], last(q).at[1] - q.frames[0].at[1]);
  };
  const limit = Math.atan(0.5);
  assert.ok(slide(limit - 0.5 * deg) < 1e-3);
  assert.ok(slide(limit + 0.5 * deg) > 0.02);
  for (const a of [29 * deg, 35 * deg]) near(slide(a), 0.5 * g * (Math.sin(a) - 0.5 * Math.cos(a)), 0.01, "way");
});
test("a ball without rolling resistance rolls down a slope with two thirds of the pull", () => {
  const a = 15 * deg;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const q = run({ count: 1, size: 0.4, spread: 0, roll: 0, fill: [-0.25, 0.25], top: (x) => -x * (s / c) + 0.55, ground: (x) => -x * (s / c), walls: () => [Float64Array.of(-20 * c, 20 * s, 20 * c, -20 * s)], until: 1, frames: 40 });
  // A disc has half of m r^2, so a = g sin / (1 + 1/2)
  near(Math.hypot(last(q).at[0] - q.frames[0].at[0], last(q).at[1] - q.frames[0].at[1]), (0.5 * g * s) / 1.5, 0.01, "way");
});
test("a grain bounces with the restitution that was asked for", () => {
  for (const e of [0.3, 0.6, 0.9]) {
    const q = run({ fill: null, count: 0, size: 0.2, spread: 0, stiff: 5000, bounce: e, pour: { at: [0, 1.1], rate: 1e6, count: 1, speed: 0, width: 0 }, until: 0.52, frames: 2080 });
    const v = q.frames.map((f, i) => (i && f.live && q.frames[i - 1].live ? (f.at[1] - q.frames[i - 1].at[1]) / q.every : 0));
    const hit = v.findIndex((x, i) => i > 5 && x > 0 && v[i - 1] < 0);
    near(Math.max(...v.slice(hit, hit + 60)) / -Math.min(...v.slice(0, hit)), e, 0.05, "restitution");
  }
});
test("two grains that meet keep their momentum, and lose the energy that restitution says", () => {
  const q = new Grains(setup({ count: 2, size: 0.4, spread: 0, gravity: 1e-9, stiff: 1e13, fill: [-1, 1], top: () => 0.4, walls: () => [Float64Array.of(-9, -5, 9, -5)], bounce: 0.5, until: 1, frames: 60 }));
  while (!q.settled) q.advance(1);
  [q.x[0], q.y[0], q.vx[0], q.vy[0]] = [-0.5, 0.2, 1, 0.1];
  [q.x[1], q.y[1], q.vx[1], q.vy[1]] = [0.5, 0.25, -0.6, 0];
  (q as unknown as { spare: number }).spare = 0;
  const spin = () => [0, 1].reduce((a, i) => a + q.x[i] * q.vy[i] - q.y[i] * q.vx[i] + (q.r[i] ** 2 / 2) * q.w[i], 0);
  const [px, py, L] = [q.vx[0] + q.vx[1], q.vy[0] + q.vy[1], spin()];
  const before = 1.6;
  q.finish();
  near(q.vx[0] + q.vx[1], px, 1e-6, "momentum in x");
  near(q.vy[0] + q.vy[1], py, 1e-6, "momentum in y");
  near(spin(), L, 1e-3, "angular momentum");
  const [dx, dy] = [q.x[1] - q.x[0], q.y[1] - q.y[0]];
  assert.ok(Math.abs(dx) > 0.41 && q.vx[1] - q.vx[0] > 0.3 * before, "they part");
  assert.ok(Math.hypot(dx, dy) > 0.4);
});
test("the ground carries the whole weight, and no more", () => {
  const q = run({ until: 3 });
  const rest = q.frames.slice(-20);
  near(-rest.reduce((a, f) => a + f.walls[1], 0) / rest.length, weight(q), 0.01, "force on the ground");
  assert.ok(Math.abs(last(q).walls[0]) < 0.01 * weight(q));
});
test("without work from outside the energy only falls", () => {
  const q = run({ fill: [-1, 1], top: (x) => 2.5 * (1 - Math.abs(x)), until: 3 });
  const E = q.frames.map((f) => f.total);
  const scale = E[0] - E[E.length - 1];
  assert.ok(scale > 0.05 * E[0], "it has come down");
  for (let i = 1; i < E.length; i++) assert.ok(E[i] <= E[i - 1] + 2e-3 * scale, `energy rises at frame ${i} by ${(E[i] - E[i - 1]) / scale}`);
});
test("pressure from grain to grain grows with depth as the weight above", () => {
  const q = run({ count: 400, fill: [-2, 2], top: () => 4, walls: box(2), wallFriction: 0, until: 1 });
  const bulk = weight(q) / (4 * 3.9);
  // Up and down it is the weight above, sideways a share of that: between a third and all of it
  for (const y of [0.8, 2]) {
    const p = [-1, 0, 1].reduce((a, x) => a + pressure(last(q), x, y, 0.6), 0) / 3;
    const up = bulk * (3.9 - y);
    assert.ok(p > 0.6 * up && p < 1.1 * up, `${p} under ${up}`);
  }
});
test("still water lifts the grains as Archimedes says, and a slanting level pushes them", () => {
  const water = (slant: number) => () => ({ x0: -5, dx: 5, y0: 0, dy: 1, nx: 3, level: Float64Array.of(20 - 5 * slant, 20, 20 + 5 * slant) });
  const still = run({ walls: box(2), water: water(0), until: 1 });
  const load = (q: Grains, k: number) => q.frames.slice(-10).reduce((a, f) => a + f.walls[k], 0) / 10;
  const down = (q: Grains) => -(load(q, 1) + load(q, 3) + load(q, 5));
  near(down(still), weight(still) * (1 - 1 / 2.65), 0.01, "load under water");
  const push = run({ walls: box(2), water: water(0.1), until: 2, drag: 3, wallFriction: 0 });
  // To the left, where the level is lower: gradient times weight of water in the whole room, grains and gaps
  near(load(push, 0) + load(push, 2) + load(push, 4), (-0.1 * weight(push)) / 2.65 / 0.82, 0.02, "push of seepage");
});
test("glue holds a wall that falls without it, and a broken bond stays broken", () => {
  const steep = (cohesion: number) => run({ fill: [0, 2], top: () => 2, count: 150, cohesion, walls: () => [Float64Array.of(-6, 0, 2, 0), Float64Array.of(2, 0, 2, 4)], until: 2 });
  const [dry, glued] = [steep(0), steep(80)];
  assert.ok(last(dry).moved > 30, `${last(dry).moved}`);
  assert.equal(last(glued).moved, 0);
  const b = steep(4).frames.map((f) => f.broken);
  assert.ok(b.every((v, i) => !i || v >= b[i - 1]) && b[b.length - 1] > 0);
});
test("the run is the same however it is cut up, and starts from a kept bed as from a new one", () => {
  const o = { count: 80, until: 0.5, frames: 20 };
  const [a, b] = [new Grains(setup(o)), new Grains(setup(o))];
  a.finish();
  while (!b.done) b.advance(7);
  assert.deepEqual(last(a), last(b));
  const c = new Grains(setup({ ...o, friction: 0.3 }), a);
  c.finish();
  const d = run({ ...o, friction: 0.3 });
  assert.deepEqual(last(c), last(d));
  // Also when the kept one has not settled yet
  const e = new Grains(setup({ ...o, friction: 0.3 }), new Grains(setup(o)));
  e.finish();
  assert.deepEqual(last(e), last(d));
});

// ------------------------------------------------------------------ in a document

const doc = (node: object, more: object = {}) => JSON.parse(JSON.stringify({ stem: 1, id: "s", title: "Sand", about: "A heap of sand that comes to rest.", time: { duration: 1 }, params: { mu: { value: 0.5, min: 0.1, max: 1, label: "Friction", about: "Between grains" } }, nodes: { sand: { type: "grains", fill: [-1, 1], top: "1 - abs(x)", count: 60, friction: "mu", ...node } }, ...more })) as StemDoc;
const errors = (d: StemDoc) => check(d).issues.filter((i) => i.level === "error").map((i) => `${i.path}: ${i.message}`);

test("formulas read the run, and a setting changes it", () => {
  const s = new Stem(doc({}, { vars: { a: "sand_angle(1)", w: "-sand_wall_y(0, t)" } }));
  const e = s.sim.at(1);
  assert.ok(e.length && s.sim.get("a") > 0.2);
  near(s.sim.get("w"), (s.block.program.runs.get("sand") as Sand).trace(s.sim.e).r.reduce((a, r) => a + 2650 * Math.PI * r * r * g, 0), 0.05);
  const was = s.sim.get("a");
  s.sim.set("mu", 0.1);
  s.sim.at(1);
  assert.notEqual(s.sim.get("a"), was);
});
test("on a page a run is solved in slices, and nothing is told that is not known yet", () => {
  const { program } = new Stem(doc({ count: 300 }, { time: { duration: 4 }, vars: { a: "sand_angle(4)", now: "sand_count(t)" } })).block;
  const sim = new Sim(program, 1);
  // The settings of the document are solved already
  sim.set("mu", 0.4);
  const from = performance.now();
  sim.at(0);
  assert.ok(sim.known <= 0 && Number.isNaN(sim.get("a")));
  assert.ok(sim.ahead(5));
  // One slice, and the packing before it. Generous, because the test may share its processor
  assert.ok(performance.now() - from < 400);
  let turns = 0;
  while (sim.ahead(5)) turns++;
  assert.ok(turns > 5 && sim.known === Infinity);
  sim.at(4);
  assert.ok(sim.get("a") > 0.2 && sim.get("now") === 300);
});
test("a sum over grains waits on a page until their number is known", () => {
  const { program } = new Stem(doc({}, { vars: { n: "sand_count(t)", x: "sum(i, 0, n - 1, sand_x(i, t))/n" } })).block;
  const sim = new Sim(program, 1);
  sim.set("mu", 0.35);
  sim.at(1);
  assert.ok(Number.isNaN(sim.get("x")));
  while (sim.ahead(20));
  sim.at(1);
  assert.ok(Math.abs(sim.get("x")) < 0.3);
});
test("what does not fit is refused with a reason", () => {
  assert.match(errors(doc({ count: 5000 })).join(), /5000 grains, and it takes 1200/);
  assert.match(errors(doc({ count: undefined, size: 0.005 })).join(), /grains, and it takes 1200/);
  assert.match(errors(doc({ count: 1200 }, { time: { duration: 500 } })).join(), /million steps/);
  assert.match(errors(doc({ top: "0" })).join(), /no room for grains/);
  assert.match(errors(doc({ fill: undefined, top: undefined })).join(), /Has no grains/);
  assert.match(errors(doc({ water: 0.2, pressure: 1 })).join(), /same thing/);
  assert.match(errors(doc({ friction: "mu*sand_angle(1)" })).join(), /sand/);
  assert.match(errors(doc({ water: "h" }, { states: { h: { init: 0, rate: 1 } } })).join(), /cannot follow a state/);
  assert.match(errors(doc({}, { states: { h: { init: 0, rate: "sand_speed(t)" } } })).join(), /cannot read the grains/);
  assert.match(errors(doc({}, { plots: { p: { title: "x", over: { mu: [0.1, 1] }, y: ["sand_angle(1)"] } } })).join(), /each point of a chart/);
  assert.match(errors(doc({}, { nodes: Object.fromEntries(["a", "b", "c", "d"].map((k) => [k, { type: "grains", fill: [0, 1], top: "x", count: 5 }])) })).join(), /At most 3/);
});
test("poured grains come one by one, and a gate that opens lets them out", () => {
  const s = new Stem(doc({ fill: undefined, top: undefined, count: undefined, size: 0.1, pour: { at: [0, 1.2], rate: 20, count: 15 } }, { vars: { n: "sand_count(t)" } }));
  s.sim.at(0.5);
  assert.ok(s.sim.get("n") >= 9 && s.sim.get("n") <= 10);
  s.sim.at(1);
  assert.equal(s.sim.get("n"), 15);
  const gate = new Stem(doc({ fill: [0, 1], top: "1", sides: "left", walls: [[[1, "2*max(0, t - 0.3)"], [1, 3]]] }, { vars: { n: "sand_moved(t)" } }));
  gate.sim.at(0.3);
  assert.equal(gate.sim.get("n"), 0);
  gate.sim.at(1);
  assert.ok(gate.sim.get("n") > 5);
});
test("the picture has every grain, its water and its forces, in both views", () => {
  const s = new Stem(doc({ water: 0.4, chains: 1, chainSize: 3, color: "force" }));
  s.sim.at(0.5);
  for (const mode of ["2d", "3d"] as const) {
    s.look(mode, 0);
    const items = s.items().filter((i) => i.node === "sand");
    const parts = items.flatMap((i) => (i.t === "mesh" ? [i.n] : []));
    // 60 grains, and the larger ones of the forces between them
    assert.ok(parts.reduce((a, b) => a + b, 0) > 80, "grains and forces");
    assert.ok(items.every((i) => i.t !== "mesh" || i.m.subarray(0, i.n * 16).every(Number.isFinite)));
  }
});

test("the drag on grains is a friction, not a handle", () => {
  const doc = { stem: 1, id: "x", title: "Sand", about: "Only here for a test.", time: { duration: 1 }, nodes: { s: { type: "grains", count: 20, fill: [-1, 1], top: 1, drag: 2 }, floor: { type: "box", size: [4, 0.1, 1] } } } as unknown as StemDoc;
  assert.deepEqual(check(doc).issues.filter((i) => i.level === "error"), []);
  assert.deepEqual(new Stem(doc).handles(), []);
});
