import assert from "node:assert/strict";
import { test } from "node:test";
import { namesIn } from "../src/strip.ts";

const five = [60, 60, 60, 60, 60];

test("all names stand there when they fit", () => {
  assert.deepEqual(namesIn(five, 4, 400, 0), [0, 5]);
  assert.deepEqual(namesIn([], 4, 400, 0), [0, 0]);
});
test("no name is cut: only so many as fit whole, from the last one that has passed", () => {
  assert.deepEqual(namesIn(five, 4, 187, 0), [0, 2]);
  assert.deepEqual(namesIn(five, 4, 188, 0), [0, 3]);
  assert.deepEqual(namesIn(five, 4, 188, 2), [2, 5]);
  assert.deepEqual(namesIn(five, 4, 188, 4), [2, 5]);
});
test("the names stay while the moment is among them", () => {
  assert.deepEqual(namesIn(five, 4, 188, 2, [0, 3]), [0, 3]);
  assert.deepEqual(namesIn(five, 4, 188, 3, [0, 3]), [2, 5]);
  // A narrower line, or fewer names than before
  assert.deepEqual(namesIn(five, 4, 130, 1, [0, 3]), [1, 3]);
  assert.deepEqual(namesIn(five.slice(0, 2), 4, 188, 1, [0, 3]), [0, 2]);
});
test("a name that is too long for the line stands alone", () => {
  assert.deepEqual(namesIn([60, 300, 60], 4, 188, 1), [1, 2]);
});
