import assert from "node:assert/strict";
import { test } from "node:test";
import { covered, CROWDED, roomFor, roomIn } from "../src/float.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const [W, H] = [720, 450];
const stem = (nodes: object, more: object = {}) => new Stem({ stem: 1, id: "x", title: "X", about: "X", view: { mode: "2d", modes: ["2d"], center: [0, 0, 0], width: 8 }, nodes, ...more } as unknown as StemDoc);
const box = (at: unknown[], size: number[]) => ({ type: "box", at, size: [...size, 0.2] });

test("a panel goes to the empty corner and keeps off the scene", () => {
  // Everything but the lower left
  const s = stem({ a: box([0, 1.3, 0], [8, 2.2]), b: box([2, -1.3, 0], [4, 2.2]) });
  const [r] = roomFor(s, [{ w: 200, h: 120 }], W, H);
  assert.ok(r.covers < 0.02 && r.x < 60 && r.y > H / 2, JSON.stringify(r));
});
test("it keeps off what is only there later in the run", () => {
  const s = stem({ a: box(["-3 + 6*t", 1.6, 0], [1.6, 1.4]) }, { time: { duration: 1 } });
  const [r] = roomFor(s, [{ w: 160, h: 100 }], W, H);
  assert.ok(r.covers < 0.02 && r.y > H / 2, JSON.stringify(r));
});
test("two panels do not cover each other, and a panel stays while its place is good", () => {
  const s = stem({ a: box([0, 0, 0], [3, 3]) });
  const panels = [{ w: 180, h: 160 }, { w: 180, h: 160 }];
  const [a, b] = roomFor(s, panels, W, H);
  assert.ok(Math.abs(a.x - b.x) >= 180 || Math.abs(a.y - b.y) >= 160, JSON.stringify([a, b]));
  const was = { x: 12, y: H - 175 };
  assert.deepEqual({ x: roomFor(s, [{ ...panels[0], was }], W, H)[0].x, y: roomFor(s, [{ ...panels[0], was }], W, H)[0].y }, was);
});
test("a full scene says so", () => {
  const map = covered(stem({ a: box([0, 0, 0], [9, 6]) }), W / H);
  assert.ok(roomIn(map, [{ w: 200, h: 120 }], W, H)[0].covers > CROWDED);
});
test("a panel may not hide a large part of a thin thing", () => {
  const map = covered(stem({ a: box([0, 0, 0], [9, 0.3]) }), W / H);
  assert.ok(roomIn(map, [{ w: W * 0.6, h: H * 0.8 }], W, H)[0].covers > CROWDED);
  assert.ok(roomIn(map, [{ w: W * 0.6, h: H * 0.3 }], W, H)[0].covers < 0.02);
});
