import assert from "node:assert/strict";
import { test } from "node:test";
import { cameraOf } from "../src/camera.ts";
import { bandsOf, bent, PARTS, route } from "../src/circuit.ts";
import { light } from "../src/look.ts";
import type { V3 } from "../src/math.ts";
import { toPixels } from "../src/raster.ts";
import type { Item, LineItem, MeshItem } from "../src/scene.ts";
import { fields, NODES } from "../src/spec.ts";
import { Stem } from "../src/stem.ts";
import { toSvg } from "../src/svg.ts";
import type { Mode, StemDoc } from "../src/types.ts";

const ENDS = { from: [-1, 0, 0], to: [1, 0, 0] };
const EACH: Record<string, object> = {
  wire: { points: [[-1, 0, 0], [1, 1, 0]], dots: "both" }, resistor: { ...ENDS, value: 4700 }, capacitor: { ...ENDS, charge: 0.5 }, inductor: ENDS, source: ENDS, switch: { ...ENDS, on: 0 }, lamp: { ...ENDS, light: 1 }, ground: ENDS,
};
const stem = (nodes: object, mode: Mode = "3d", more: object = {}) => new Stem({ stem: 1, id: "t", title: "t", about: "t", nodes, view: { mode, center: [0, 0, 0], width: 4 }, ...more } as unknown as StemDoc, { calm: true });
const lines = (items: readonly Item[]) => items.filter((i): i is LineItem => i.t === "line");
const meshes = (items: readonly Item[]) => items.filter((i): i is MeshItem => i.t === "mesh");
/** How far the drawing reaches along an axis */
const reach = (ls: readonly LineItem[], axis: number) => {
  const v = ls.flatMap((l) => [...l.p].filter((_, i) => i % 3 === axis));
  return [Math.min(...v), Math.max(...v)];
};
const beads = (s: Stem, id = "f") => meshes(s.items()).filter((i) => i.node === id).flatMap((m) => Array.from({ length: m.n }, (_, k) => [m.m[k * 16 + 12], m.m[k * 16 + 13], m.m[k * 16]]));

test("every part is a solid thing in 3d and only a symbol in 2d, in both painters", () => {
  assert.deepEqual(Object.keys(EACH).sort(), [...PARTS].sort());
  const cam = cameraOf({ yaw: 0, pitch: 0, fov: 0.012, width: 4, center: [0, 0, 0] }, 1.6);
  for (const [type, p] of Object.entries(EACH)) {
    const doc = { x: { type, ...p, label: "Name" } };
    const [round, flat] = [stem(doc), stem(doc, "2d")];
    assert.equal(lines(round.items()).length, 0, `${type} has lines in 3d`);
    assert.ok(meshes(round.items()).length > 0, `${type} is nothing in 3d`);
    const symbol = lines(flat.items());
    assert.ok(symbol.length > 0, `${type} has no symbol`);
    // The symbol ends where the wires come in
    const [x0, x1] = reach(symbol, 0);
    assert.ok(Math.abs(x0 + 1) < 1e-6 && Math.abs(x1 - 1) < 1e-6, `${type} reaches from ${x0} to ${x1}`);
    for (const s of [round, flat]) {
      for (const m of meshes(s.items())) assert.ok(m.m.subarray(0, m.n * 16).every(Number.isFinite) && m.c.subarray(0, m.n * 4).every(Number.isFinite), type);
      assert.equal(s.items().filter((i) => i.t === "label").length, 1, `${type} has its words once`);
      const px = toPixels(s.items(), cam, { width: 200, theme: light, background: "#ffffff" });
      assert.ok(px.data.filter((v, i) => i % 4 === 0 && v < 200).length > 60, `${type} is not seen`);
      const svg = toSvg(s.items(true), cam, { env: s.env });
      assert.ok(svg.includes("<path") && !svg.includes("NaN") && svg.includes(">Name</text>"), type);
    }
  }
});
test("a part may point anywhere, and lie in a group that is turned", () => {
  for (const to of [[0, 2, 0], [0, 0, 2], [-1, -1, 0.5]]) for (const type of PARTS) if (type !== "wire") {
    const s = stem({ g: { type: "group", rot: ["-pi/2", 0, 0] }, x: { type, ...EACH[type], in: "g", from: [0, 0, 0], to } });
    for (const m of meshes(s.items())) assert.ok(m.m.subarray(0, m.n * 16).every(Number.isFinite), `${type} to ${to}`);
  }
});
test("on the way from 3d to 2d both are drawn, and neither is full", () => {
  const s = stem({ x: { type: "resistor", ...ENDS } });
  s.calm = false;
  s.show(true);
  s.look("2d", 1000);
  s.step(0.5);
  const items = s.items();
  const [a, b] = [lines(items)[0].c[3], meshes(items)[0].c[3]];
  assert.ok(a > 0.05 && a < 0.95 && b > 0.05 && b < 0.95, `${a} and ${b}`);
  for (let k = 0; k < 20; k++) s.step(0.1);
  s.show(false);
  assert.equal(meshes(s.items()).length, 0);
});
test("the colour bands are those of the value", () => {
  // Brown black orange gold, yellow violet red gold, red red gold gold
  assert.deepEqual([10000, 4700, 2.2, 0, NaN].map(bandsOf), [[1, 0, 3, 10], [4, 7, 2, 10], [2, 2, 10, 10], [], []]);
  assert.deepEqual(bandsOf(999.9), [1, 0, 2, 10]);
});
test("wires turn at right angles and their bends stay between the corners", () => {
  assert.deepEqual(route([[0, 0, 0], [2, 1, 0], [2, 3, 0]]), [[0, 0, 0], [2, 0, 0], [2, 3, 0]]);
  assert.deepEqual(route([[0, 0, 0], [1, 1, 1]]), [[0, 0, 0], [1, 0, 0], [1, 1, 0], [1, 1, 1]]);
  assert.deepEqual(route([[0, 0, 0], [1, 0, 0], [1, 0, 0], [3, 0, 0]]), [[0, 0, 0], [3, 0, 0]]);
  const way: V3[] = [[0, 0, 0], [2, 0, 0], [2, 1, 0]];
  const b = bent(way, 0.2, 4);
  assert.deepEqual([b[0], b.at(-1)], [way[0], way[2]]);
  assert.ok(Math.abs(b[1][0] - 1.8) < 1e-9 && Math.abs(b.at(-2)![1] - 0.2) < 1e-9);
});
test("charge fills the plates, the plus on the side it comes from", () => {
  const count = (charge: number) => {
    const s = stem({ x: { type: "capacitor", ...ENDS, charge } });
    return meshes(s.items()).filter((m) => m.geo.round).flatMap((m) => Array.from({ length: m.n }, (_, k) => ({ x: m.m[k * 16 + 12], red: m.c[k * 4] > m.c[k * 4 + 2] })));
  };
  assert.equal(count(0).length, 0);
  assert.ok(count(1).length > count(0.4).length && count(0.4).length > 4);
  assert.ok(count(0.5).every((b) => b.red === b.x < 0));
  assert.ok(count(-0.5).every((b) => b.red === b.x > 0));
  assert.equal(count(5).length, count(1).length);
});
test("a lamp shines with its light, and a switch closes", () => {
  const glow = (light_: number) => Math.max(...meshes(stem({ x: { type: "lamp", ...ENDS, light: light_ } }).items()).map((m) => m.look.glow));
  assert.ok(glow(1) > glow(0));
  const lift = (on: number) => {
    const ls = lines(stem({ x: { type: "switch", ...ENDS, on } }, "2d").items());
    return reach(ls, 1)[1];
  };
  assert.ok(lift(0) > 0.2 && lift(0.5) < lift(0) && Math.abs(lift(1)) < 1e-9);
});

const LOOP = [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]];
test("charge goes as far as it is told, both ways, and round a closed path", () => {
  const run = (moved: number | string, more: object = {}) => beads(stem({ f: { type: "flow", points: LOOP, closed: true, gap: 0.5, r: 0.05, moved, ...more } }));
  const start = run(0);
  assert.equal(start.length, 16);
  assert.deepEqual(start[0].slice(0, 2).map((v) => +v.toFixed(6)), [-1, -1]);
  assert.ok(Math.abs(run(0.2)[0][0] + 0.8) < 1e-6);
  assert.ok(Math.abs(run(-0.2)[0][1] + 0.8) < 1e-6 && Math.abs(run(-0.2)[0][0] + 1) < 1e-6, "backwards it comes from the other side");
  // Once round is where it started, and every bead is on the wire
  run(8).forEach((b, i) => b.forEach((v, k) => assert.ok(Math.abs(v - start[i][k]) < 1e-5)));
  for (const [x, y] of run(3.33)) assert.ok(Math.abs(Math.max(Math.abs(x), Math.abs(y)) - 1) < 1e-5);
});
test("on an open path no charge jumps from the end to the start", () => {
  for (const moved of [0, 0.13, 0.37, 2.9]) for (const [x, y, size] of beads(stem({ f: { type: "flow", points: LOOP, gap: 0.5, r: 0.05, moved } }))) {
    assert.ok(Math.abs(x) > 0.999 ? x > 0 || Math.abs(y) > 0.999 : true, "nothing on the missing side");
    assert.ok(size <= 0.1 + 1e-6, `${size}`);
  }
  const open = beads(stem({ f: { type: "flow", points: LOOP, gap: 0.5, r: 0.05, moved: 0, size: "py > 0.5 ? 0 : 1" } }));
  assert.ok(open.length > 4 && open.every((b) => b[1] <= 0.5 + 1e-6));
});
test("`only` shows a node in one of the views", () => {
  const doc = { a: { type: "box", size: [1, 1, 1], only: "3d" }, g: { type: "group", only: "2d" }, b: { type: "label", in: "g", text: "b" } };
  assert.deepEqual(stem(doc).items().map((i) => i.node), ["a"]);
  assert.deepEqual(stem(doc, "2d").items().map((i) => i.node), ["b"]);
  assert.deepEqual(stem(doc, "iso").items().map((i) => i.node), ["a"]);
});
test("a wrong field of a part is reported", () => {
  const issues: Parameters<typeof fields>[3] = [];
  fields({ from: [0, 0], kind: "batery" }, NODES.source.fields, "nodes.x", issues);
  assert.deepEqual(issues.map((i) => i.path), ["nodes.x.kind", "nodes.x.to"]);
});
