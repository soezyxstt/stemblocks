import assert from "node:assert/strict";
import { test } from "node:test";
import { gesture, settle } from "../src/stage.ts";

test("a vertical touch pan belongs to the page before pointercancel arrives", () => {
  assert.equal(gesture(1, -3, true), "wait");
  assert.equal(gesture(2, 100, true), "scroll");
  assert.equal(gesture(0, -100, true), "scroll");
  assert.equal(gesture(12, -3, true), "drag");
  // A handle or mouse can still move a part along the vertical axis.
  assert.equal(gesture(0, -100, false), "drag");
});

test("a new theme ends the fades of colour, and leaves what moves", () => {
  const ended: string[] = [];
  const all = ["color", "background-color", "box-shadow", "height", "translate", undefined].map((transitionProperty) => ({ transitionProperty, finish: () => ended.push(transitionProperty ?? "an animation") }));
  settle({ getAnimations: () => all as unknown as Animation[] });
  assert.deepEqual(ended, ["color", "background-color", "box-shadow"]);
  // An old browser, or a page of a test, has no animations to ask for
  settle({} as Element);
});
