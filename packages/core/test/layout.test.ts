import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compileBlock, compiled, type Block } from "../src/block.ts";
import { each } from "../src/frame.ts";
import { light } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { SceneRunner } from "../src/scene.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

type Box = [number, number, number, number];
const docOf = (nodes: object, more: object = {}) => ({ stem: 1, id: "x", title: "X", about: "X", view: { mode: "2d", modes: ["2d"] }, nodes, ...more }) as unknown as StemDoc;
const block = (nodes: object, more: object = {}): Block => {
  const b = compileBlock(docOf(nodes, more));
  assert.ok(compiled(b), JSON.stringify(b.issues));
  return b;
};
/** Where the shapes of each node are in the picture, without words. */
function boxes(b: Block, o: { small?: boolean; params?: Record<string, number>; t?: number } = {}): Record<string, Box> {
  const sim = new Sim(b.program);
  for (const [n, v] of Object.entries(o.params ?? {})) sim.set(n, v);
  sim.at(o.t ?? 0);
  const out: Record<string, Box> = {};
  for (const it of new SceneRunner(b.scene, sim).items({ theme: light, width: 6, flat: 1, small: o.small })) {
    const q = (out[it.node] ??= [Infinity, Infinity, -Infinity, -Infinity]);
    each(it, (x, y) => ([q[0], q[1], q[2], q[3]] = [Math.min(q[0], x), Math.min(q[1], y), Math.max(q[2], x), Math.max(q[3], y)]));
  }
  return out;
}
const near = (a: number, b: number, what = "", tol = 0.02) => assert.ok(Math.abs(a - b) < tol, `${what}: ${a} is not ${b}`);
const mid = (b: Box, k: 0 | 1) => (b[k] + b[k + 2]) / 2;
const box = (w: number | string, h: number | string, more: object = {}) => ({ type: "box", size: [w, h, 0.2], ...more });
const errors = (nodes: object) => compileBlock(docOf(nodes)).issues.map((i) => `${i.path}: ${i.message}. ${i.hint ?? ""}`).join("\n");

test("a row keeps its gap between shapes of any size, and lines them up", () => {
  const nodes = (align?: string) => ({ r: { type: "group", layout: "row", gap: 0.5, ...(align && { align }) }, a: box(1, 1, { in: "r" }), b: box(2, 0.4, { in: "r" }), c: box(0.5, 2, { in: "r" }) });
  const q = boxes(block(nodes()));
  near(q.b[0] - q.a[2], 0.5, "first gap");
  near(q.c[0] - q.b[2], 0.5, "second gap");
  for (const id of ["a", "b", "c"]) near(mid(q[id], 1), 0, id);
  const top = boxes(block(nodes("top")));
  for (const id of ["a", "b", "c"]) near(top[id][3], 0, id);
});
test("a column goes down, and a group in it is one thing", () => {
  const q = boxes(block({ c: { type: "group", layout: "column", gap: 0.2, align: "left" }, a: box(1, 1, { in: "c" }), r: { type: "group", in: "c", layout: "row", gap: 0.1 }, b: box(1, 0.5, { in: "r" }), d: box(1, 0.8, { in: "r" }), e: box(3, 0.3, { in: "c" }) }));
  near(q.a[1] - q.d[3], 0.2, "above the row");
  near(q.d[1] - q.e[3], 0.2, "below the row");
  near(q.d[0] - q.b[2], 0.1, "in the row");
  near(q.a[0], q.b[0], "left");
  near(q.a[0], q.e[0], "left");
});
test("a grid lines up its columns and rows", () => {
  const q = boxes(block({ g: { type: "group", layout: "grid", columns: 2, gap: 0.3 }, a: box(1, 1, { in: "g" }), b: box(0.4, 0.2, { in: "g" }), c: box(2, 0.5, { in: "g" }), d: box(1, 1.5, { in: "g" }) }));
  near(mid(q.a, 0), mid(q.c, 0), "first column");
  near(mid(q.b, 0), mid(q.d, 0), "second column");
  near(mid(q.a, 1), mid(q.b, 1), "first row");
  near(q.d[0] - q.c[2], 0.3, "between the columns");
});
test("words take room, and more of it on a phone", () => {
  const b = block({ r: { type: "group", layout: "row", gap: 0.1 }, a: box(1, 1, { in: "r", label: "A name of some length" }), b: box(1, 1, { in: "r" }) });
  const [page, phone] = [boxes(b), boxes(b, { small: true })];
  assert.ok(page.b[0] - page.a[2] > 0.6, "the name stands between the two");
  assert.ok(phone.b[0] - phone.a[2] > 1.5 * (page.b[0] - page.a[2]));
});
test("a trail moves with the place that the layout gives it", () => {
  const long = (k: number) => box(1, 0.6, { in: "r", label: `A long name for part ${k}` });
  const b = block({ r: { type: "group", layout: "row", wrap: true }, a: long(1), b: long(2), g: { type: "group", in: "r" }, room: box(1, 0.6, { in: "g" }), dot: { type: "sphere", in: "g", r: 0.05, at: ["0.4*sin(t)", 0, 0] }, way: { type: "trail", at: "dot" } }, { time: { duration: 3 } });
  const sim = new Sim(b.program);
  sim.at(2.5);
  const run = new SceneRunner(b.scene, sim);
  const y = (small: boolean, id: string) => {
    let sum = 0, n = 0;
    for (const it of run.items({ theme: light, width: 6, flat: 1, small })) if (it.node === id) each(it, (_, v) => ((sum += v), n++));
    return sum / n;
  };
  const [dot, way] = ["dot", "way"].map((id) => y(false, id) - y(true, id));
  assert.ok(Math.abs(dot) > 0.04, "the words are larger on a phone, so the row stands elsewhere");
  near(way, dot, "the trail moves as far as the dot", 0.001);
});
test("a row that may wrap is a column on a phone, and the picture gets a square for it", () => {
  const long = (k: number) => box(1, 0.6, { in: "r", label: `A long name for part ${k}` });
  const doc = { r: { type: "group", layout: "row", wrap: true }, a: long(1), b: long(2), c: long(3) };
  const q = boxes(block(doc), { small: true });
  assert.ok(q.a[1] > q.b[3] && q.b[1] > q.c[3], "below each other");
  near(mid(q.a, 0), mid(q.c, 0), "lined up");
  const s = new Stem(docOf(doc));
  assert.equal(s.aspect, 1.6);
  s.fit(360);
  assert.equal(s.aspect, 1);
});
test("a typed place wins, and does not take part in the row", () => {
  const q = boxes(block({ r: { type: "group", layout: "row", gap: 1 }, a: box(1, 1, { in: "r" }), x: box(1, 1, { in: "r", at: [0, 5, 0] }), b: box(1, 1, { in: "r" }) }));
  near(mid(q.x, 1), 5);
  near(q.b[0] - q.a[2], 1);
});
test("a row does not move while the block plays or a setting changes, and with `room` run it follows", () => {
  const more = { params: { w: { value: 1, min: 0.5, max: 2 } }, time: { duration: 1 } };
  const nodes = (room?: string) => ({ r: { type: "group", layout: "row", gap: 0.2, ...(room && { room }) }, a: box("w*(1 + 0.5*t)", 1, { in: "r" }), b: box(1, 1, { in: "r" }) });
  const all = block(nodes(), more);
  const at = [boxes(all), boxes(all, { t: 0.9 }), boxes(all, { params: { w: 2 } }), boxes(all, { params: { w: 0.5 } })].map((q) => q.b[0]);
  for (const x of at) near(x, at[0], "still", 1e-9);
  const last = boxes(all, { params: { w: 2 }, t: 0.999 });
  near(last.b[0] - last.a[2], 0.2, "just enough room for the largest");
  const run = block(nodes("run"), more);
  const [p, q] = [boxes(run, { t: 0.999 }), boxes(run, { t: 0.999, params: { w: 2 } })];
  near(p.b[0] - p.a[2], 0.2, "small");
  near(q.b[0] - q.a[2], 0.2, "large");
  near(boxes(run).b[0], p.b[0], "no motion in time", 1e-9);
});
test("a node stands beside another one and follows it", () => {
  const b = block({ a: box("w", 1), r: box(1, 2, { at: { right: "a", gap: 0.3 } }), u: box(1, 0.4, { at: { above: "r", gap: 0.1, align: "left" } }), two: box(0.2, 0.2, { at: { left: "a", below: "r", gap: 0 } }) }, { params: { w: { value: 1, min: 0.5, max: 3 } } });
  for (const w of [1, 3]) {
    const q = boxes(b, { params: { w } });
    near(q.r[0] - q.a[2], 0.3, "right");
    near(mid(q.r, 1), mid(q.a, 1), "level");
    near(q.u[1] - q.r[3], 0.1, "above");
    near(q.u[0], q.r[0], "left edge");
    near(q.two[2], q.a[0], "x from one");
    near(q.two[3], q.r[1], "y from the other");
  }
});
test("room for words never makes the shapes tiny, also on a phone", () => {
  const ball = (label: string, more = {}) => ({ type: "sphere", r: 0.5, label, ...more });
  const b = block({ a: ball("A name that is long"), b: ball("Another name that is long", { at: { right: "a" } }) });
  for (const small of [false, true]) {
    const q = boxes(b, { small });
    const x = q.b[0];
    assert.ok(x > 0.5 && x < 7, `${small}: ${x}`);
  }
});
test("beside works from one group to another, turned and scaled", () => {
  const q = boxes(block({ g: { type: "group", at: [3, 1, 0], scale: 2 }, a: box(1, 1, { in: "g" }), h: { type: "group", at: [-1, 0, 0], rot: [0, 0, "pi/2"] }, b: box(1, 0.5, { in: "h", at: { above: "a", gap: 0.25 } }) }));
  // Above, as the group of the node itself sees it: that is to the left in the scene
  near(q.a[0] - q.b[2], 0.25);
  near(mid(q.b, 1), mid(q.a, 1));
});
test("a circuit stands around its source, as the wires say", () => {
  const part = (type: string, more = {}) => ({ type, ...more });
  const wire = (from: string, to: string) => ({ type: "wire", from, to });
  const b = block({ V: part("source"), R1: part("resistor"), R2: part("resistor"), C: part("capacitor"), w1: wire("V.to", "R1.from"), w2: wire("R1.to", "R2.from"), w3: wire("R1.to", "C.from"), w4: wire("R2.to", "V.from"), w5: wire("C.to", "V.from") });
  const at = (id: string) => b.scene.byId.get(id)!.raw as unknown as { from: number[]; to: number[] };
  assert.ok(at("V").to[1] > at("V").from[1], "plus on top");
  assert.equal(at("R1").from[1], at("R1").to[1], "in series along the top");
  assert.ok(at("R1").from[0] > at("V").to[0]);
  for (const id of ["C", "R2"]) assert.ok(at(id).from[1] > at(id).to[1] && at(id).from[0] > at("R1").to[0], `${id} leads down`);
  assert.notEqual(at("C").from[0], at("R2").from[0]);
});
test("a circuit in series goes around a rectangle of the size that was asked for", () => {
  const wire = (from: string, to: string) => ({ type: "wire", in: "loop", from, to });
  const part = (type: string) => ({ type, in: "loop" });
  const b = block({ loop: { type: "group", layout: "circuit", size: [4, 3] }, V: part("source"), R: part("resistor"), L: part("inductor"), C: part("capacitor"), w1: wire("V.to", "R.from"), w2: wire("R.to", "L.from"), w3: wire("L.to", "C.from"), w4: wire("C.to", "V.from") });
  const at = (id: string) => b.scene.byId.get(id)!.raw as unknown as { from: number[]; to: number[] };
  const mid = (id: string) => [0, 1].map((k) => (at(id).from[k] + at(id).to[k]) / 2);
  const near = (got: number[], want: number[], id: string) => got.forEach((v, k) => assert.ok(Math.abs(v - want[k]) < 1e-9, `${id}: ${got}`));
  near([mid("L")[0] - mid("V")[0], mid("R")[1] - mid("C")[1]], [4, 3], "size");
  near([mid("V")[1], mid("R")[0]], [mid("L")[1], mid("C")[0]], "opposite sides");
  assert.ok(at("R").from[0] < at("R").to[0] && at("L").from[1] > at("L").to[1] && at("C").from[0] > at("C").to[0], "clockwise from the plus end");
});
test("machines that are joined by pipes find a place, in a line or around a loop", () => {
  const pipe = (from: string, to: string) => ({ type: "pipe", from, to });
  const line = { a: { type: "tank" }, b: { type: "pump" }, c: { type: "turbine" }, p: pipe("a.out", "b.in"), q: pipe("b.out", "c.in") };
  const q = boxes(block(line));
  assert.ok(q.a[2] < q.b[0] && q.b[2] < q.c[0]);
  near(mid(q.p, 1), mid(q.q, 1), "both pipes run at one height");
  assert.ok(q.p[3] - q.p[1] < 0.5, "and straight");
  const loop = block({ ...line, d: { type: "condenser" }, r: pipe("c.out", "d.in"), s: pipe("d.out", "a.in") });
  const spots = ["a", "b", "c", "d"].map((id) => loop.scene.byId.get(id)!.raw.at as number[]);
  assert.ok(spots[0][0] < 0 && spots[1][1] > 0 && spots[2][0] > 0 && spots[3][1] < 0, "clockwise from the left");
});
test("what cannot be placed says what to do", () => {
  const a = box(1, 1);
  assert.match(errors({ a, b: { ...a, at: { right: "aa" } } }), /no node "aa".*Did you mean "a"/s);
  assert.match(errors({ a, b: { ...a, at: { right: "a.out" } } }), /Name the node alone: "a"/);
  assert.match(errors({ a: { ...a, at: { left: "b" } }, b: { ...a, at: { right: "a" } } }), /take their place from each other/);
  assert.match(errors({ g: { type: "group" }, b: { ...a, in: "g", at: { right: "g" } } }), /inside each other/);
  assert.match(errors({ a, b: { ...a, at: { right: "a", align: "left" } } }), /Use top, center or bottom/);
  assert.match(errors({ a, b: { ...a, at: { right: "a", left: "a" } } }), /two opposite sides/);
  assert.match(errors({ a, b: { ...a, at: {} } }), /Say what it stands beside/);
  assert.match(errors({ r: { type: "group", layout: "row", align: "left" }, a: { ...a, in: "r" } }), /does not fit a row/);
  assert.match(errors({ V: { type: "source" }, R: { type: "resistor" }, w: { type: "wire", from: "V.to", to: "V.from" } }), /"R" is joined to nothing/);
  assert.match(errors({ R: { type: "resistor", from: [0, 0, 0] } }), /Missing "to"/);
});
test("no block that types its places is laid out again", () => {
  const dir = new URL("../../../blocks/json/", import.meta.url);
  for (const id of ["dijkstra", "refrigerator", "cylinder-flow"]) {
    const b = compileBlock(JSON.parse(readFileSync(new URL(`${id}.json`, dir), "utf8")));
    assert.ok(compiled(b) && !b.scene.arranger, id);
  }
});
