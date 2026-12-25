import assert from "node:assert/strict";
import { test } from "node:test";
import { cameraOf, project } from "../src/camera.ts";
import { arrange } from "../src/dodge.ts";
import type { Item, LabelItem } from "../src/scene.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const base = { stem: 1, id: "x", title: "Test", about: "A test of names.", view: { mode: "2d", modes: ["2d"], center: [0, 0, 0], width: 10 } };
const scene = (nodes: object, w = 700, more: object = {}) => {
  const s = new Stem({ ...base, ...more, nodes } as unknown as StemDoc, { calm: true });
  const items = s.items(true) as Item[];
  const cam = s.camera();
  const h = w / cam.aspect;
  arrange(items, cam, { env: s.env, w, h });
  const at = (p: ArrayLike<number>, k = 0) => {
    const q = project(cam, p[k], p[k + 1], p[k + 2]);
    return [q[0] * w, q[1] * h];
  };
  return { s, items, at, w, h, cam, label: (id: string) => items.find((i): i is LabelItem => i.t === "label" && i.node === id)! };
};
const arrow = { type: "arrow", at: [0, 0, 0], vec: [2, 0, 0], label: "$F$" };

test("the name of an arrow stands past its tip while nothing is in the way", () => {
  assert.equal(scene({ a: arrow }).label("a").side, "right");
  assert.equal(scene({ a: { ...arrow, vec: [0, -2, 0] } }).label("a").side, "bottom");
});
test("it steps aside from a line and from other words", () => {
  assert.notEqual(scene({ a: arrow, l: { type: "line", points: [[2, 0, 0], [4, 0, 0]] } }).label("a").side, "right");
  assert.notEqual(scene({ a: arrow, l: { type: "label", at: [2.35, 0, 0], text: "Block" } }).label("a").side, "right");
});
test("labelAt and side put it where the author wants it", () => {
  const x = (labelAt: string) => scene({ a: { ...arrow, labelAt } }).label("a").at[0];
  assert.deepEqual([x("tip") > 1.99, Math.abs(x("middle") - 1) < 0.1, x("tail") < 0.05], [true, true, true]);
  const l = { type: "line", points: [[2, 0, 0], [2, 3, 0]] };
  assert.equal(scene({ a: { ...arrow, side: "top" }, l }).label("a").side, "top", "a line does not move what the author has placed");
});
test("a name keeps its side until that gets worse, and goes home when the way is free", () => {
  const { items, s, w, h, cam } = scene({ a: arrow });
  const memory = new Map([["a", { side: "top", first: "right" }]]);
  const l = items.find((i): i is LabelItem => i.t === "label")!;
  memory.set(l.key, { side: "top", first: "right" });
  arrange(items, cam, { env: s.env, w, h, memory });
  assert.equal(l.side, "top");
});

test("the line of a dimension is open where its words stand", () => {
  for (const to of [[4, 0, 0], [0, 3, 0], [3, 2, 0]]) {
    const { items, at, label } = scene({ d: { type: "dimension", from: [-4 + 4, 0, 0], to, label: "Length" } });
    const l = label("d");
    assert.equal(l.side, "center");
    const [x, y] = at(l.at);
    const near = Math.min(...items.filter((i) => i.t === "line").flatMap((i) => Array.from({ length: i.p.length / 3 }, (_, k) => {
      const q = at(i.p, k * 3);
      return Math.max(Math.abs(q[0] - x) / 26, Math.abs(q[1] - y) / 9);
    })));
    assert.ok(near >= 0.95, `${to}: a line comes as near as ${near}`);
  }
});
test("where the line is too short the words stand beside it, and it is whole", () => {
  const { items, label } = scene({ d: { type: "dimension", from: [0, 0, 0], to: [0.5, 0, 0], label: "Length" } });
  assert.notEqual(label("d").side, "center");
  const xs = items.filter((i) => i.t === "line").flatMap((i) => [i.p[0], i.p[3]]);
  assert.ok(xs.some((v) => Math.abs(v - 0.25) < 1e-6), "both halves meet in the middle");
});
