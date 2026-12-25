import assert from "node:assert/strict";
import { test } from "node:test";
import { describe, moment, stemTools } from "../src/agent.ts";
import { compileBlock, compiled, inLocale } from "../src/block.ts";
import { cameraOf, poseOf, project } from "../src/camera.ts";
import { check } from "../src/check.ts";
import { askedOf, bend, carried, coveredIn, knotsOf, lift, markAt, replyTo, shutIn, STEPS, stroke, truthOf, valueOf, whole, type Drawn, type Span } from "../src/guess.ts";
import { applyPatch } from "../src/patch.ts";
import { aim, draw } from "../src/render.ts";
import { Stem } from "../src/stem.ts";
import { replyOf } from "../src/story.ts";
import { plain } from "../src/text.ts";
import type { StemDoc } from "../src/types.ts";

const doc = {
  stem: 1, id: "ball", title: "Ball", about: "A ball that rolls along a line and gets faster all the time",
  params: { a: { label: "Push", value: 2, min: 0, max: 9, unit: "m/s^2" }, see: { value: 0, hidden: true } },
  vars: { x: { expr: "a*t^2/2", unit: "m", label: "Way" } }, time: { duration: 4 },
  nodes: { ball: { type: "sphere", at: ["x", 0, 0], r: 1 } },
  plots: { way: { y: ["x"] }, over: { over: { a: [0, 9] }, y: ["x"] }, all: { y: ["x"], future: true } },
  checks: [{ about: "It starts at rest", at: 0, expr: "x", equals: 0, scale: 1 }],
  story: [
    { id: "start", title: "Start", say: "It rolls.", at: 0, until: 0.5, show: ["way"] },
    { id: "draw", title: "Faster and faster", say: "It bends up.", at: 1, until: 3, show: ["way"], ask: {
      question: "Draw how far it gets.", sketch: { plot: "way" },
      replies: [{ when: "my_end < my_start + 0.5", text: "It keeps rolling." }, { when: "miss < 0.2*true_end", right: true, text: "It ends at {true_end:2}, you said {my_end:2}." }, { text: "Not as much." }],
    } },
    { id: "put", title: "Four times as far", say: "It is there.", at: 1, until: 2, ask: {
      question: "Where is it after twice the time?", place: { of: "ball", start: [1, 0, 0], over: "x" },
      replies: [{ when: "abs(my_x - 2) < 0.4", text: "Twice as far." }, { when: "miss < 0.4", right: true, text: "Four times as far, {miss:1} off." }, { text: "Look again." }],
    } },
  ],
} as unknown as StemDoc;
const made = (patch: object = {}) => {
  const b = compileBlock(applyPatch(doc, patch as never));
  if (!compiled(b)) throw new Error(b.issues.map((i) => i.message).join("\n"));
  return b;
};
const issues = (beat: string, ask: object, more: object = {}) => compileBlock(applyPatch(doc, { story: { [beat]: { ask } }, ...more } as never)).issues.filter((i) => i.level === "error").map((i) => i.path);
const span: Span = { from: 1, to: 3, start: 1 };
const line = (to: number): Drawn => ({ sketch: [[1, 1], [3, to]] });

test("the numbers of a drawing pick the first reply that is true, and the values in it stay", () => {
  const b = made();
  const flat = replyTo(b, 1, line(1));
  assert.equal(flat.index, 0);
  assert.ok(Math.abs(flat.numbers.true_end - 9) < 1e-6);
  assert.ok(Math.abs(flat.numbers.my_slope) < 1e-9);
  const near = replyTo(b, 1, line(9));
  assert.ok(near.right);
  assert.equal(plain(inLocale(near.words, "en"), new Float64Array(0)), "It ends at 9.0\u202fm, you said 9.0\u202fm.");
  // The chord lies above the parabola by 4/3 on average, and the sample ends count as well
  assert.ok(Math.abs(near.numbers.miss - 2 / 3) < 0.03, String(near.numbers.miss));
  assert.equal(replyTo(b, 1, line(3)).index, 2);
  const peak = replyTo(b, 1, { sketch: [[1, 1], [2, 5], [3, 0]] }).numbers;
  assert.deepEqual([peak.my_max, peak.my_max_at, peak.my_min, peak.my_min_at, peak.my_end], [5, 2, 0, 3, 0]);
});

test("the exact answer is right for a drawing and for a mark", () => {
  const b = made();
  for (const i of [1, 2]) {
    const r = replyTo(b, i, truthOf(b, i));
    assert.ok(r.right);
    assert.ok(r.numbers.miss < 1e-6);
  }
  assert.deepEqual(truthOf(b, 2), { place: [4, 0, 0] });
});

test("a hand draws from the curve to the edge, and may go back over it", () => {
  let g = stroke(null, span, [2, 5], [2, 5]);
  assert.equal(valueOf(g, 1), 1, "it starts where the curve is");
  assert.ok(Math.abs(valueOf(g, 1.5) - 3) < 1e-6, "and what was left out is a straight line");
  assert.ok(!whole(g, span));
  g = stroke(g, span, [2, 5], [2.95, 5]);
  assert.ok(whole(lift(g, span), span), "a line that nearly gets there goes on to the edge");
  g = stroke(lift(g, span), span, [2.5, 2], [1, 9]);
  assert.equal(valueOf(g, 1), 1, "the known start stays");
  assert.equal(valueOf(g, 3), 5);
  assert.ok(Math.abs(valueOf(g, 2.5) - 2) < 1e-6);
  assert.equal(g.sketch.length, STEPS + 1);
});

test("the keyboard draws with five points", () => {
  let g: Drawn | null = null;
  knotsOf(span).forEach((_, k) => (g = bend(g, span, k, 2 + k)));
  assert.ok(whole(g!, span));
  assert.equal(valueOf(g!, 3), 6);
  const at = (k: number) => 1 + (2 * knotsOf(span)[k]) / STEPS;
  const moved = bend(g, span, 2, 0);
  assert.ok(Math.abs(valueOf(moved, at(2))) < 1e-4);
  assert.ok(Math.abs(valueOf(moved, at(1)) - 3) < 1e-4 && Math.abs(valueOf(moved, at(3)) - 5) < 1e-4, "its neighbours stay");
});

test("the scene waits for a drawing, runs over it, and can be asked again", () => {
  const s = new Stem(doc);
  s.show(true);
  s.goto("draw");
  assert.ok(s.asking);
  assert.ok(Math.abs(askedOf(s)!.span.start - 1) < 1e-9);
  assert.equal(s.answer(0), false, "it has no options");
  assert.equal(s.answer({ place: [0, 0, 0] }), false);
  assert.equal(s.answer({ sketch: [[1, NaN], [2, 3]] }), false);
  s.draw(stroke(null, askedOf(s)!.span, [1, 1], [2, 2]));
  assert.equal(s.ready, false);
  s.draw({ place: [0, 0, 0] });
  assert.ok("sketch" in s.snap.draft!, "a mark is no drawing");
  s.draw(line(1));
  assert.ok(s.ready);
  assert.ok(s.answer(s.snap.draft!));
  assert.equal(s.snap.draft, null);
  assert.equal(s.snap.playing, true);
  assert.equal(replyOf(s)!.right, false);
  assert.ok(shutIn(s, s.block.plots[0]), "the real curve comes with the run");
  s.again();
  assert.ok(s.asking && s.ready, "the line of before is there to change");
  assert.equal(s.t, 1);
  s.answer("skipped");
  assert.equal(replyOf(s), undefined);
  assert.equal(askedOf(s)!.shown, null);
  s.goto("draw");
  s.goto(null);
  assert.equal(askedOf(s), null);
  s.show(false);
});

test("play hands in a finished drawing, and skips without one", () => {
  const s = new Stem(doc);
  s.show(true);
  s.goto("draw");
  s.draw(line(9));
  s.play();
  assert.equal(typeof s.snap.answers.draw, "object");
  s.goto("put");
  s.play();
  assert.equal(s.snap.answers.put, "skipped");
  s.show(false);
});

test("a mark keeps to its line or its plane, under the hand and in the picture", () => {
  const s = new Stem(doc);
  s.goto("put");
  assert.deepEqual(markAt(s)!.at, [1, 0, 0]);
  const cam = cameraOf(poseOf({ yaw: -20, pitch: 40 }, "3d", { center: [0, 0, 0], width: 8 }), 1.6);
  const over = carried(cam, [1, 0.5, 0], [0, 2], 0.6, 0.55)!;
  assert.equal(over[1], 0.5);
  const p = project(cam, ...over);
  assert.ok(Math.hypot(p[0] - 0.6, p[1] - 0.55) < 1e-3);
  const along = carried(cam, [1, 0, 0], [0], 0.7, 0.5)!;
  assert.deepEqual(along.slice(1), [0, 0]);
  assert.ok(along[0] > 1);
  const out = carried(cam, [1, 0, 0], [0, 1], 4, 0.5)!;
  assert.ok(project(cam, ...out)[0] < 1);
});

test("an assistant reads both kinds and can answer them", async () => {
  const s = new Stem(doc);
  const control = stemTools(() => [s]).find((t) => t.name === "stem_control")!;
  assert.match(describe(s.block), /draws the curve "Way" in m in the chart "way" from t = 1 to 3/);
  assert.match(await control.execute({ answer: { skip: true } }), /^Failed/);
  s.goto("draw");
  assert.match(moment(s), /Do not give the answer away/);
  assert.doesNotMatch(moment(s), /The real one/);
  assert.match(await control.execute({ answer: { option: 0 } }), /^Failed/);
  assert.match(await control.execute({ answer: { sketch: [[1, 1], [3, 1]] } }), /real one goes from 1 to 9.*It keeps rolling\./);
  s.goto("put");
  assert.match(await control.execute({ answer: { place: [2, 0, 0] } }), /really ends at \(4, 0, 0\), 2 away.*Twice as far/);
});

test("what cannot be asked is refused", () => {
  assert.deepEqual(issues("draw", {}), []);
  assert.deepEqual(issues("draw", { sketch: { plot: "wey" } }), ["story.1.ask.sketch.plot"]);
  assert.deepEqual(issues("draw", { sketch: { plot: "over" } }), ["story.1.ask.sketch.plot"]);
  assert.deepEqual(issues("draw", { sketch: { plot: "all" } }), ["story.1.ask.sketch.plot"], "it shows the answer already");
  assert.deepEqual(issues("draw", { sketch: { curve: "y" } }), ["story.1.ask.sketch.curve"]);
  assert.deepEqual(issues("draw", { sketch: null }), ["story.1.ask.options"]);
  assert.deepEqual(issues("draw", { place: { of: "ball", start: [0, 0, 0] } }), ["story.1.ask.place"]);
  assert.deepEqual(issues("draw", { replies: null }), ["story.1.ask.replies"]);
  assert.deepEqual(issues("draw", { replies: [{ when: "my_x > 1", text: "a" }, { right: true, text: "b" }] }), ["story.1.ask.replies.0.when"]);
  assert.deepEqual(issues("draw", { replies: [{ text: "a" }, { right: true, text: "b" }] }), ["story.1.ask.replies.0"]);
  assert.deepEqual(issues("draw", { replies: [{ when: "miss > 1", text: "a" }, { text: "b" }] }), ["story.1.ask.replies"]);
  assert.deepEqual(issues("put", { place: { of: "bell" } }), ["story.2.ask.place.of"]);
  assert.deepEqual(issues("put", {}, { vars: { miss: "1" } }).includes("story.2.ask.place"), true);
});

test("the checker looks at what really happens", () => {
  const found = (patch: object) => check(applyPatch(doc, patch as never)).issues.filter((i) => i.level === "error").map((i) => i.path);
  assert.deepEqual(found({}), []);
  assert.deepEqual(found({ story: { draw: { ask: { replies: [{ when: "miss < 1", text: "a" }, { right: true, text: "b" }] } } } }), ["story.1.ask.replies.0"]);
  assert.deepEqual(found({ story: { start: { until: 2.5 } } }), ["story.1.ask.sketch.plot"], "a beat before it has shown the curve");
  assert.deepEqual(found({ story: { put: { ask: { place: { start: [4, 0, 0] } } } } }), ["story.2.ask.place.start"]);
  assert.deepEqual(found({ story: { put: { ask: { place: { start: [1, 1, 0] } } } } }), ["story.2.ask.place"]);
  assert.deepEqual(found({ story: { draw: { ask: { replies: [{ when: "my_end > my_max_at", text: "a" }, { right: true, text: "b" }] } } } }).includes("story.1.ask.replies.0.when"), true, "metres are not seconds");
});

test("the sheet of beats has the question with the blank chart", () => {
  const s = new Stem(doc, { calm: true });
  aim(s, {});
  const sheet = draw(s, { beats: true, width: 300 });
  assert.equal(sheet.count, 5);
});

test("a curve over a place is all blank, and all of it is the reader's", async () => {
  const more = { plots: { over: { range: [0, 90] }, lines: { over: { a: [0, 9] }, y: ["x", "40", "x/2"], range: [0, 90] } }, story: { start: { show: [] }, draw: { ask: {
    sketch: { plot: "lines" }, replies: [{ when: "my_max_at < 4 && my_max > 9", text: "Less push, less way." }, { when: "miss < 0.2*true_end", right: true, text: "Straight up to {true_end:2} at {true_max_at:1}." }, { text: "Not as much." }],
  } } } };
  const b = made(more);
  assert.deepEqual(check(b.doc).issues.filter((i) => i.level === "error").map((i) => `${i.path} ${i.message}`), []);
  const s = new Stem(b.doc);
  s.goto("draw");
  const own = askedOf(s)!;
  assert.deepEqual([own.span.from, own.span.to, own.span.start], [0, 9, NaN]);
  assert.deepEqual(coveredIn(s, b.plots[3], [[0, 1, 2], [40, 40, 40], [0, 1, 1]]), [true, false, true], "a level line is a measure");
  assert.equal(coveredIn(s, b.plots[0], [[0, 1, 2]]), null);
  // The keyboard moves the first point as well
  let g = null as Drawn | null;
  knotsOf(own.span).forEach((_, k) => (g = bend(g, own.span, k, 10 * k)));
  assert.deepEqual([valueOf(g!, 0), valueOf(g!, 9)], [0, 40]);
  g = bend(g, own.span, 0, 5);
  assert.equal(valueOf(g, 0), 5);
  s.draw(g);
  assert.ok(s.ready && s.answer(g));
  assert.ok(replyOf(s)!.right);
  assert.equal(coveredIn(s, b.plots[3], [[0, 1, 2]]), null);
  assert.match(describe(b), /in the chart "lines" from a = 0 to 9 m\/s/);
  assert.match(moment(s), /highest 40 at a = 9/);
  assert.deepEqual(check(applyPatch(b.doc, { story: { start: { show: ["lines"] } } } as never)).issues.filter((i) => i.level === "error").map((i) => i.path), ["story.1.ask.sketch.plot"], "shown before");
  assert.deepEqual(compileBlock(applyPatch(b.doc, { plots: { lines: { range: null } } } as never)).issues.filter((i) => i.level === "error").map((i) => i.path), ["story.1.ask.sketch.plot"], "a scale that follows the answer");
});

test("a pinned setting waits for the answer", () => {
  const s = new Stem(applyPatch(doc, { story: { draw: { pin: { set: { a: 1 } } } } } as never));
  s.goto("draw");
  assert.ok(s.snap.pin && !s.pinned);
  s.answer("skipped");
  assert.ok(s.pinned);
  s.again();
  assert.equal(s.pinned, null);
});
