import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, type Block } from "../src/block.ts";
import { light } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import type { StemDoc } from "../src/types.ts";
import { SceneRunner, type LineItem, type MeshItem } from "../src/scene.ts";

const draw = (nodes: Record<string, unknown>, flat: number, view = {}) => {
  const b = compileBlock({ stem: 1, id: "drawn", title: "Drawn", about: "Shapes", view, nodes } as unknown as StemDoc) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), []);
  const items = new SceneRunner(b.scene, new Sim(b.program)).items({ theme: light, width: 6, flat });
  return { lines: items.filter((i): i is LineItem => i.t === "line"), meshes: items.filter((i): i is MeshItem => i.t === "mesh") };
};
const box = (l: LineItem) => [0, 1].map((k) => {
  const v = [...l.p].filter((_, i) => i % 3 === k);
  return [Math.min(...v), Math.max(...v)];
});
const near = (a: number, b: number, by = 0.01) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);

test("only the flat view gives a shape an edge and takes its light away", () => {
  const nodes = { a: { type: "box", size: [2, 1, 1], material: "steel" } };
  const solid = draw(nodes, 0);
  assert.equal(solid.lines.length, 0);
  assert.ok(solid.meshes[0].look.metal > 0);
  const { lines, meshes } = draw(nodes, 1);
  assert.deepEqual([meshes[0].look.glow, meshes[0].look.metal], [1, 0]);
  const [x, y] = box(lines[0]);
  near(x[0], -1); near(x[1], 1); near(y[0], -0.5); near(y[1], 0.5);
});
test("the edge is that of the outside, for turned shapes too, and holes have one", () => {
  const [x] = box(draw({ a: { type: "box", size: [1, 1, 1], round: 0, rot: [0, "pi/4", 0] } }, 1).lines[0]);
  near(x[1], Math.SQRT1_2);
  const plain = draw({ a: { type: "extrude", rect: { w: 2, h: 2 }, depth: 0.2 } }, 1).lines[0];
  assert.equal(plain.p.length / 6, 4);
  assert.ok(draw({ a: { type: "extrude", rect: { w: 2, h: 2 }, depth: 0.2, holes: [{ r: 0.5 }] } }, 1).lines[0].p.length > plain.p.length);
});
test("a spring is a zigzag with its true ends, and stays a coil when it points at the reader", () => {
  const spring = { type: "spring", from: [-1, 0, 0], to: [1, 0.5, 0], r: 0.2, turns: 5 };
  const { lines, meshes } = draw({ s: spring }, 1);
  assert.equal(meshes.length, 0);
  const p = lines[0].p;
  assert.deepEqual([...p.slice(0, 3), ...p.slice(-3)], [-1, 0, 0, 1, 0.5, 0]);
  assert.equal(p.length / 3, 4 + 10);
  assert.equal(draw({ s: spring }, 0).lines.length, 0);
  assert.equal(draw({ s: { ...spring, from: [0, 0, -1], to: [0, 0, 1] } }, 1).meshes.length, 1);
  assert.equal(draw({ s: { ...spring, from: [0, 0, -1], to: [0, 0, 1] } }, 1, { flat: { yaw: 90 } }).meshes.length, 0);
});
test("a damper is a pot and a plate, and its ends stay", () => {
  const { lines, meshes } = draw({ d: { type: "damper", from: [-1, 0, 0], to: [1, 0, 0], r: 0.2 } }, 1);
  assert.equal(meshes.length, 0);
  assert.equal(lines.length, 4);
  assert.equal(lines[0].p[0], -1);
  assert.equal(lines[3].p[3], 1);
});
test("tiles, and shapes that say so, have no edge", () => {
  assert.equal(draw({ a: { type: "box", repeat: { i: 30 }, at: ["i*0.2 - 3", 0, 0], size: [0.2, 1, 0.1] } }, 1).lines.length, 0);
  assert.equal(draw({ g: { type: "group", outline: false }, a: { type: "box", in: "g", size: [1, 1, 1] } }, 1).lines.length, 0);
});
