import assert from "node:assert/strict";
import { test } from "node:test";
import { gesture } from "../src/stage.ts";

test("a vertical touch pan belongs to the page before pointercancel arrives", () => {
  assert.equal(gesture(1, -3, true), "wait");
  assert.equal(gesture(2, 100, true), "scroll");
  assert.equal(gesture(0, -100, true), "scroll");
  assert.equal(gesture(12, -3, true), "drag");
  // A handle or mouse can still move a part along the vertical axis.
  assert.equal(gesture(0, -100, false), "drag");
});
