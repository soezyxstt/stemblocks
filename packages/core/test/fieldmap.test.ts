import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, type Block } from "../src/block.ts";
import { levelsOf, meshOf, rangeOf, trace } from "../src/fieldmap.ts";
import { light } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { pullsOf } from "../src/probe.ts";
import { SceneRunner, type Item, type LabelItem, type LineItem, type MeshItem } from "../src/scene.ts";
import { plain } from "../src/text.ts";
import type { StemDoc } from "../src/types.ts";

const near = (a: number, b: number, tol = 1e-6, say = "") => assert.ok(Math.abs(a - b) <= tol, `${say} ${a} is not ${b}`);
const box = (inside: (x: number, y: number) => boolean = () => true) => ({ x0: -2, x1: 2, y0: -1, y1: 1, w: 4, h: 2, inside: (x: number, y: number) => x >= -2 && x <= 2 && y >= -1 && y <= 1 && inside(x, y) });
const docOf = (nodes: Record<string, unknown>, more: object = {}) => ({ stem: 1, id: "x", title: "A map", about: "Only here for a test.", nodes, ...more }) as unknown as StemDoc;
const scene = (nodes: Record<string, unknown>, more: object = {}) => {
  const doc = docOf(nodes, more);
  const b = compileBlock(doc) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), []);
  const sim = new Sim(b.program);
  for (const _ of sim.prepare());
  const run = new SceneRunner(b.scene, sim);
  return { doc, sim, run, draw: (flat = 1, t = 0, small = false) => (sim.at(t), run.items({ theme: light, width: 8, flat, small })) };
};
const of = <T extends Item>(items: Item[], node: string, t: T["t"]) => items.filter((i): i is T => i.node === node && i.t === t);
const MAP = { type: "fieldmap", x: [-2, 2], y: [-1, 1], value: "px + 2*py" };

test("a hole is cut along its edge, not along the cells", () => {
  const m = meshOf(box((x, y) => Math.hypot(x, y) > 0.5), 40, 20);
  let area = 0;
  for (let k = 0; k < m.i.length; k += 3) {
    const [a, b, c] = [m.i[k], m.i[k + 1], m.i[k + 2]];
    const s = ((m.x[b] - m.x[a]) * (m.y[c] - m.y[a]) - (m.x[c] - m.x[a]) * (m.y[b] - m.y[a])) / 2;
    assert.ok(s > -1e-12, "all triangles look the same way");
    area += s;
  }
  near(area, 8 - Math.PI / 4, 0.01, "area");
  const hole = [...m.rim].filter((k) => Math.abs(m.x[k]) < 1.9 && Math.abs(m.y[k]) < 0.9);
  assert.ok(hole.length > 20);
  for (const k of hole) near(Math.hypot(m.x[k], m.y[k]), 0.5, 1e-4, "edge");
});
test("levels and ends are round, and a peak without a limit does not take all colours", () => {
  const { at, step } = levelsOf(-140, 140, 6);
  assert.deepEqual([at, step], [[-100, -50, 0, 50, 100], 50]);
  const v = Float64Array.from([...Array.from({ length: 99 }, (_, i) => i / 10), 1e9]);
  const r = rangeOf(v, false);
  assert.ok(r.over && r.hi < 11 && r.lo === 0);
  const s = rangeOf(Float64Array.of(-3, 0, 7), true);
  near(s.lo, -s.hi, 1e-12);
});
test("each contour line lies where the map has its value", () => {
  const { draw } = scene({ map: { ...MAP, levels: [-1, 0, 1.5] } });
  const lines = of<LineItem>(draw(), "map", "line").filter((l) => l.pieces);
  const l = lines[1];
  assert.ok(l.p.length > 100);
  for (let k = 0; k < l.p.length; k += 3) {
    const v = l.p[k] + 2 * l.p[k + 1];
    near(Math.min(...[-1, 0, 1.5].map((z) => Math.abs(v - z))), 0, 1e-4, "level");
  }
});
test("a map is flat in a drawing and rises by its height in the round", () => {
  const { draw } = scene({ map: { ...MAP, height: 0.1 } });
  const z = (flat: number) => {
    const { c } = of<MeshItem>(draw(flat), "map", "mesh")[0].geo;
    return Math.max(...Array.from({ length: c.length / 3 }, (_, k) => c[k * 3 + 2]));
  };
  near(z(1), 0);
  near(z(0), 0.4, 1e-5);
});
test("still parts of a formula are worked out for each place, on the map and on what lies on it", () => {
  // Every part of this field stands still, so all of it is kept: once per place, not once per copy
  const { draw } = scene({ map: { ...MAP, value: "sin(a*px)*cos(a*py)" }, arrows: { type: "vectors", on: "map", field: ["cos(a*px)*3", "sin(a*py)*3"], equal: true, gap: 0.5 } }, { params: { a: { value: 1, min: 0, max: 2 } } });
  for (const flat of [1, 0]) {
    const a = of<MeshItem>(draw(flat), "arrows", "mesh")[0];
    assert.ok(a.n > 15);
    for (let k = 0; k < a.n; k++) {
      const [x, y] = [a.m[k * 16 + 12], a.m[k * 16 + 13]];
      near(Math.atan2(a.m[k * 16 + 1], a.m[k * 16]), Math.atan2(Math.sin(y), Math.cos(x)), 1e-5, "direction");
    }
  }
});
test("arrows never reach their neighbours or into a hole", () => {
  const { draw } = scene({ v: { type: "vectors", x: [-2, 2], y: [-1, 1], where: "hypot(px, py) > 0.5", field: ["5*px", "5*py"], gap: 0.4, most: 1 } });
  const a = of<MeshItem>(draw(), "v", "mesh")[0];
  for (let k = 0; k < a.n; k++) {
    const o = k * 16;
    const [ux, uy, x, y] = [a.m[o], a.m[o + 1], a.m[o + 12], a.m[o + 13]];
    assert.ok(Math.hypot(ux, uy) < 0.4);
    for (const s of [-0.5, 0.5]) assert.ok(Math.hypot(x + s * ux, y + s * uy) > 0.499);
  }
});
test("streamlines of a turning field close, and keep their distance", () => {
  const L = trace(box(), (x, y, o) => ((o[0] = -y), (o[1] = x)), 0.25, null);
  assert.ok(L.from.length > 4);
  for (let q = 0; q + 1 < L.from.length; q++) {
    const r0 = Math.hypot(L.x[L.from[q]], L.y[L.from[q]]);
    for (let k = L.from[q]; k < L.from[q + 1]; k++) near(Math.hypot(L.x[k], L.y[k]), r0, 0.01, "radius");
  }
  for (let q = 0; q + 1 < L.from.length; q++) for (let k = L.from[q]; k < L.from[q + 1]; k += 3) for (let j = L.from[q + 1]; j < L.n; j += 3) {
    assert.ok(Math.hypot(L.x[k] - L.x[j], L.y[k] - L.y[j]) > 0.25 * 0.4, "two lines come too close");
  }
});
test("particles take the time that the field gives them", () => {
  const L = trace(box(), (x, _y, o) => ((o[0] = 2 + x / 2), (o[1] = 0)), 0.5, { edge: "left" });
  assert.equal(L.from.length - 1, 4);
  const end = L.from[1] - 1;
  near(L.s[end], 4, 0.02, "length");
  // Integral of dx/(2 + x/2) from -2 to 2
  near(L.t[end], 2 * Math.log(3), 0.02, "time");
});
test("a probe reads the map at its place and says nothing in a hole", () => {
  const { sim, draw } = scene({ map: { ...MAP, where: "hypot(px, py) > 0.5", unit: "Pa" }, eye: { type: "probe", on: "map", at: ["a", 0.5] } }, { params: { a: { value: 1, min: -2, max: 2 } } });
  const says = () => {
    const l = of<LabelItem>(draw(), "eye", "label")[0];
    return plain(l.text, l.values ?? sim.e);
  };
  assert.match(says(), /^2\.00\sPa$/);
  sim.set("a", -1.5);
  assert.match(says(), /^.0\.500\sPa$/);
  sim.set("a", 0);
  assert.doesNotMatch(says(), /\d/);
});
test("a probe follows the hand along the parameters of its place", () => {
  const { doc, run, draw } = scene({ s: { type: "group", layout: "table" }, map: { ...MAP, in: "s", height: 0.1 }, eye: { type: "probe", on: "map", at: ["a", "b"] }, still: { type: "probe", on: "map", at: ["a + 1", 0] } }, { params: { a: { value: 1, min: -2, max: 2 }, b: { value: 0.5, min: -1, max: 1 } } });
  assert.deepEqual(pullsOf(doc, "eye").map((q) => [q.param, q.along]), [["a", "x"], ["b", "y"]]);
  assert.deepEqual(pullsOf(doc, "still"), []);
  assert.deepEqual(pullsOf(doc, "map"), []);
  // On the lying map up is y and the far side is -z
  draw(0);
  const p = run.placeOf("eye")!;
  near(p[0], 1);
  near(p[1], 0.2 + 0.032, 1e-6);
  near(p[2], -0.5);
  draw(1);
  near(run.placeOf("eye")![1], 0.5);
});
test("the numbers on a map cover neither each other nor a probe", () => {
  for (const small of [false, true]) {
    const { sim, draw } = scene({ map: { ...MAP, value: "10*(px^2 + 3*py^2)" }, eye: { type: "probe", on: "map", at: [0.4, 0.3] } });
    const px = 8 / (small ? 360 : 720);
    const items = draw(1, 0, small);
    const nums = of<LabelItem>(items, "map", "label").filter((l) => l.side === "center").map((l) => ({ x: l.at[0], y: l.at[1], w: plain(l.text, sim.e).length * 7.4 * px }));
    assert.ok(nums.length >= 1);
    nums.forEach((a, i) => nums.slice(i + 1).forEach((b) => assert.ok(Math.abs(a.x - b.x) > (a.w + b.w) / 2 || Math.abs(a.y - b.y) > 16 * px)));
    for (const a of nums) assert.ok(Math.hypot(a.x - 0.4, a.y - 0.3) > 12 * px);
  }
});
test("a map that changes with time uses its buffers again", () => {
  const { draw } = scene({ map: { ...MAP, value: "sin(px - t)", height: 0.1 } }, { time: { duration: 6 } });
  const [a, b] = [0.1, 0.2].map((t) => of<MeshItem>(draw(0, t), "map", "mesh")[0].geo);
  assert.notEqual(a, b, "a new wrapper says that the values are new");
  assert.equal(a.c, b.c);
  assert.equal(a.col, b.col);
  assert.equal(a.i, b.i);
});
test("faults have a place and say what to do", () => {
  const errs = (nodes: Record<string, unknown>) => compileBlock(docOf(nodes)).issues.filter((i) => i.level === "error").map((i) => i.path);
  assert.deepEqual(errs({ map: MAP, v: { type: "vectors", on: "mop", field: [1, 0] } }), ["nodes.v.on"]);
  assert.deepEqual(errs({ b: { type: "box", size: [1, 1, 1] }, v: { type: "probe", on: "b" } }), ["nodes.v.on"]);
  assert.deepEqual(errs({ v: { type: "streamlines", field: [1, 0] } }), ["nodes.v"]);
});

test("the scale of a map is a place beside it, not a size", () => {
  const words = (scale: string, more: object) => {
    const s = scene({ m: { ...MAP, unit: "m", scale, ...more } });
    return [1, 0].map((flat) => of<LabelItem>(s.draw(flat), "m", "label").length);
  };
  for (const more of [{}, { height: 0.2 }, { rot: [0.3, 0, 0] }]) {
    const none = words("none", more);
    for (const place of ["right", "left", "bottom"]) words(place, more).forEach((n, i) => assert.ok(n > none[i], `${place} has numbers, none has not`));
  }
  // It does not grow or shrink the map either
  const wide = (more: object) => Math.max(...of<MeshItem>(scene({ m: { ...MAP, ...more } }).draw(), "m", "mesh")[0].m);
  assert.equal(wide({ scale: "left" }), wide({}));
});
