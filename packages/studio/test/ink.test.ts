import assert from "node:assert/strict";
import { test } from "node:test";
import { InkBook, touches, type Stroke } from "../src/teach/ink.ts";

const at = (x: number, y: number) => ({ x, y, press: 0.5 });
const line = (...p: [number, number][]): Stroke => ({ ink: 0, soft: false, points: p.map(([x, y]) => at(x, y)) });

test("strokes stay with their step", () => {
  const b = new InkBook();
  b.add("0/0", line([0, 0], [1, 1]));
  assert.equal(b.strokes("0/0").length, 1);
  assert.equal(b.strokes("0/1").length, 0);
  assert.equal(b.canUndo("0/1"), false);
  b.clear("0/1");
  assert.equal(b.strokes("0/0").length, 1);
});

test("adding, rubbing out and clearing can all be taken back", () => {
  const b = new InkBook();
  const [one, two] = [line([0.1, 0.1], [0.4, 0.1]), line([0.1, 0.8], [0.4, 0.8])];
  b.add("p", one);
  b.add("p", two);
  b.erase("p", at(0.2, 0.05), at(0.2, 0.15), 5, 1000, 500);
  assert.deepEqual(b.strokes("p"), [two]);
  b.clear("p");
  assert.deepEqual(b.strokes("p"), []);
  b.undo("p");
  assert.deepEqual(b.strokes("p"), [two]);
  b.undo("p");
  assert.deepEqual(b.strokes("p"), [one, two]);
  b.undo("p");
  b.undo("p");
  assert.deepEqual(b.strokes("p"), []);
  assert.equal(b.canUndo("p"), false);
  b.undo("p");
});

test("a rubber that meets nothing, an empty stroke and an empty page leave nothing to take back", () => {
  const b = new InkBook();
  b.add("p", line());
  b.clear("p");
  b.erase("p", at(0, 0), at(1, 1), 5, 100, 100);
  assert.equal(b.canUndo("p"), false);
  b.add("p", line([0.1, 0.1]));
  b.undo("p");
  b.add("p", line([0.1, 0.1]));
  b.erase("p", at(0.9, 0.9), at(0.9, 0.8), 5, 100, 100);
  b.undo("p");
  assert.equal(b.strokes("p").length, 0);
});

test("a fast rubber takes a stroke that it crosses between two points", () => {
  const s = line([0, 0.5], [1, 0.5]);
  assert.equal(touches(s, at(0.5, 0), at(0.5, 1), 1, 1000, 1000), true);
  assert.equal(touches(s, at(0.5, 0), at(0.5, 0.4), 50, 1000, 1000), false);
  assert.equal(touches(line([0.5, 0.5]), at(0.5, 0.49), at(0.5, 0.49), 12, 1000, 1000), true);
});

test("everybody who listens hears each change once", () => {
  const b = new InkBook();
  let n = 0;
  const stop = b.subscribe(() => n++);
  b.add("p", line([0, 0]));
  b.undo("p");
  stop();
  b.add("p", line([0, 0]));
  assert.equal(n, 2);
});
