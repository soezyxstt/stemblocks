import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AIR, goalsOf, LEAST, lowOf, roomOf, shiftOf, type Room } from "../src/reach.ts";

// A phone of 390 x 700 on the site: a bar of 56 px, a page that keeps 80 px free, and a scene of 360 px that sticks
const phone: Room = { height: 200, window: 700, bar: 56, scene: 360, pad: 80, alone: false };
/** Where the part stands after the page has moved */
const after = (top: number, r: Room) => {
  const room = roomOf(r);
  const y = top - shiftOf(top, r.height, r.window, room);
  return { top: y, bottom: y + r.height, ...room };
};

test("what comes first: the question, then the reply, and the chart after a drawing", () => {
  assert.deepEqual(goalsOf({ asks: false, waits: false, sketch: false }), ["story"]);
  assert.deepEqual(goalsOf({ asks: true, waits: true, sketch: false }), ["ask"]);
  assert.deepEqual(goalsOf({ asks: true, waits: true, sketch: true }), ["ask"]);
  assert.deepEqual(goalsOf({ asks: true, waits: false, sketch: false }), ["reply", "say"]);
  assert.deepEqual(goalsOf({ asks: true, waits: false, sketch: true }), ["plots"]);
});

test("a part ends up between the scene and the lower edge, from wherever it was", () => {
  for (const top of [-300, 40, 300, 423, 500, 690, 1400]) {
    const at = after(top, phone);
    assert.ok(at.top >= 56 + 360 + AIR, `clear of the scene from ${top}`);
    assert.ok(at.bottom <= 700 - AIR, `above the edge from ${top}`);
  }
  assert.equal(after(450, phone).top, 450, "what can be read already does not move");
});

test("a text that is too long is shown from its top, and the scene stays", () => {
  const at = after(600, { ...phone, height: 400 });
  assert.equal(at.block, "start");
  assert.equal(at.free, false);
  assert.equal(at.top, 56 + 360 + AIR);
});

test("a question that does not fit takes the place of the scene, one that fits does not", () => {
  const long = after(600, { ...phone, height: 420, alone: true });
  assert.equal(long.free, true);
  assert.ok(long.top >= 80 && long.bottom <= 700 - AIR, "all of it is in the window");
  assert.equal(roomOf({ ...phone, alone: true }).free, false);
  assert.equal(roomOf({ ...phone, height: 900, alone: true }).block, "start");
});

test("a question goes right below the scene, so that no half of the steps shows", () => {
  const at = after(450, { ...phone, close: true });
  assert.equal(at.top, 56 + 360 + AIR);
  assert.equal(roomOf({ ...phone, height: 420, alone: true, close: true }).block, "nearest", "a scene that has given up its place may show in part");
});

test("the place that the page keeps free is not counted twice", () => {
  const { clear, margin } = roomOf(phone);
  assert.equal(margin + phone.pad, clear);
  // Beside the scene, on a wide page, only the bar counts
  const wide = roomOf({ ...phone, scene: 0 });
  assert.deepEqual([wide.clear, wide.margin, wide.free], [80, 0, false]);
});

test("the style sheet keeps the same air at the lower edge", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.match(css, /scroll-margin-block: var\(--stem-clear, [^;]*\) 0\.5rem;/);
  assert.equal(AIR, 0.5 * 16);
});

test("while the true curve runs the scene stays, as high as the chart and the reply leave it", () => {
  const r = { window: 700, bar: 56, rest: 56 };
  const high = lowOf({ ...r, needs: [300, 200] });
  assert.equal(high, 700 - 56 - 56 - 300 - 2 * AIR);
  assert.equal(lowOf({ ...r, needs: [500, 200] }), 700 - 56 - 56 - 200 - 2 * AIR, "the chart alone, where the reply is too long");
  assert.equal(lowOf({ ...r, needs: [500, 480] }), 0, "too little is left, so the scene goes");
  assert.ok(lowOf({ ...r, needs: [700 - 56 - 56 - 2 * AIR - LEAST] }) === LEAST);
});
