import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, compiled } from "../src/block.ts";
import { check } from "../src/check.ts";
import { compileModel, Sim } from "../src/model.ts";
import { eventLabel, hasAutoSlow, momentsOf, slowAt, stepMoment, visibleMoments } from "../src/moments.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const doc = (d: Partial<StemDoc>): StemDoc => ({
  stem: 1,
  id: "moments-test",
  title: "Moments test",
  about: "Tests named moments and slow motion around events.",
  nodes: { dot: { type: "sphere", at: ["t", 0, 0], r: 0.1 } },
  ...d,
});

const hitting = (extra: Partial<StemDoc> = {}): StemDoc =>
  doc({
    states: { x: { init: 0, rate: 1, unit: "m" }, hit: { init: 0, rate: 0 } },
    events: [{ when: "0.4 - t", set: { hit: 1 }, about: "The puck touches the wall. Then it moves on." }],
    time: { duration: 1, rate: 1 },
    ...extra,
  });

test("default behaviour: named events get marks, unnamed events do not, and nothing slows down", () => {
  const s = new Stem(hitting());
  s.show(true);
  const ms = s.moments();
  assert.equal(ms.length, 1);
  assert.ok(Math.abs(ms[0].t - 0.4) < 1e-6);
  assert.equal(ms[0].label, "The puck touches the wall");
  assert.equal(ms[0].slow, undefined);
  assert.equal(s.hasSlow, false);

  // Playback advances at exact constant speed across the event
  s.seek(0.38);
  s.play();
  s.step(0.05);
  assert.ok(Math.abs(s.t - 0.43) < 1e-6);
  assert.equal(s.slow().factor, 1);
  assert.equal(s.slow().moment, null);

  // Unnamed events get no marks
  const unnamed = new Stem(doc({
    states: { x: { init: 0, rate: 1 }, flag: { init: 0, rate: 0 } },
    events: [{ when: "0.4 - t", set: { flag: 1 } }],
    time: { duration: 1 },
  }));
  assert.deepEqual(unnamed.moments(), []);
});

test("eventLabel prefers label over first sentence of about, and empty label hides mark", () => {
  assert.equal(eventLabel({ when: "t", set: {}, label: "Contact", about: "Longer sentence. Second." }), "Contact");
  assert.equal(eventLabel({ when: "t", set: {}, about: "First sentence. Second sentence." }), "First sentence");
  assert.equal(eventLabel({ when: "t", set: {}, label: "", about: "Hidden" }), undefined);
  assert.equal(eventLabel({ when: "t", set: {} }), undefined);
});

test("automatic slow motion slows across the event, reports its state, and resumes normal speed", () => {
  const s = new Stem(hitting({
    events: [{ when: "0.4 - t", set: { hit: 1 }, label: "Contact" }],
    time: { duration: 1, rate: 1, slow: { factor: 0.2, before: 0.05, after: 0.15 } },
  }));
  s.show(true);
  assert.equal(s.hasSlow, true);
  const ms = s.moments();
  assert.equal(ms.length, 1);
  assert.equal(ms[0].label, "Contact");
  assert.ok(ms[0].slow);
  assert.ok(Math.abs(ms[0].slow!.from - 0.35) < 1e-6);
  assert.ok(Math.abs(ms[0].slow!.to - 0.55) < 1e-6);

  // Outside window: full speed
  s.seek(0.1);
  s.play();
  s.step(0.05);
  assert.ok(Math.abs(s.t - 0.15) < 1e-6);
  assert.equal(s.slow().factor, 1);

  // Right at the event: slowed to 0.2x
  s.seek(0.4);
  s.step(0.05);
  assert.ok(Math.abs(s.t - 0.41) < 1e-5, `expected 0.41, got ${s.t}`);
  assert.ok(s.slow().factor < 0.25);
  assert.equal(s.slow().moment?.label, "Contact");

  // Past the window: back to full speed
  s.seek(0.6);
  s.step(0.05);
  assert.ok(Math.abs(s.t - 0.65) < 1e-6);
  assert.equal(s.slow().factor, 1);
  assert.equal(s.slow().moment, null);
});

test("time.slow: false switches slowing off even if an event or moment asks for it", () => {
  const d = hitting({
    events: [{ when: "0.4 - t", set: { hit: 1 }, label: "Contact", slow: 0.15 }],
    time: { duration: 1, slow: false, moments: [{ at: 0.8, label: "End", slow: true }] },
  });
  assert.equal(hasAutoSlow(d), false);
  const s = new Stem(d);
  const ms = s.moments();
  assert.equal(ms.length, 2);
  assert.equal(ms[0].slow, undefined);
  assert.equal(ms[1].slow, undefined);
});

test("scrubbing by hand never slows, and pausing clears the slow indicator", () => {
  const s = new Stem(hitting({
    events: [{ when: "0.4 - t", set: { hit: 1 }, label: "Contact" }],
    time: { duration: 1, rate: 1, slow: { factor: 0.1, before: 0.1, after: 0.2 } },
  }));
  s.show(true);
  s.seek(0.4);
  assert.equal(s.t, 0.4);
  assert.equal(s.slow().factor, 1);
  s.seek(0.45);
  assert.equal(s.t, 0.45);
  assert.equal(s.slow().factor, 1);

  s.play();
  s.step(0.02);
  assert.ok(s.slow().factor < 0.5);
  s.pause();
  assert.equal(s.slow().factor, 1);
  assert.equal(s.slow().moment, null);
});

test("reduced motion (calm) keeps marks and stepping, but never slows playback automatically", () => {
  const s = new Stem(hitting({
    events: [{ when: "0.4 - t", set: { hit: 1 }, label: "Contact" }],
    time: { duration: 1, rate: 1, slow: 0.15 },
  }), { calm: true });
  s.show(true);
  assert.equal(s.moments().length, 1);
  s.seek(0.4);
  s.play();
  s.step(0.05);
  assert.ok(Math.abs(s.t - 0.45) < 1e-6);
  assert.equal(s.slow().factor, 1);
  assert.equal(s.slow().moment, null);

  assert.equal(s.stepMoment(-1), true);
  assert.ok(Math.abs(s.t - 0.4) < 1e-6);
});

test("looping runs slow identically on every cycle without getting stuck", () => {
  const s = new Stem(hitting({
    events: [{ when: "0.4 - t", set: { hit: 1 }, label: "Contact" }],
    time: { duration: 1, rate: 1, loop: true, slow: { factor: 0.2, before: 0.05, after: 0.15 } },
  }));
  s.show(true);
  s.play();
  let loops = 0;
  let slowedSecondLoop = false;
  let prevT = 0;
  for (let i = 0; i < 400; i++) {
    s.step(0.02);
    if (s.t < prevT) loops++;
    if (loops >= 1 && s.slow().factor < 0.5) slowedSecondLoop = true;
    prevT = s.t;
  }
  assert.ok(loops >= 2, `expected at least 2 loops, got ${loops}`);
  assert.equal(slowedSecondLoop, true);
});

test("dense row of events (bouncing ball) thins marks and caps slow motion cleanly", () => {
  const s = new Stem(doc({
    params: { g: { value: 9.81, hidden: true, unit: "m/s^2" }, e: { value: 0.65, hidden: true } },
    states: {
      y: { init: 1, rate: "v", unit: "m" },
      v: { init: 0, rate: "-g", unit: "m/s" },
    },
    events: [{ when: "y", dir: "down", set: { v: "-e*v" }, label: "Bounce" }],
    time: { duration: 4, rate: 1, loop: false, slow: true },
  }));
  s.show(true);
  const rawHits = s.sim.run!.hits.length;
  assert.ok(rawHits >= 8, `expected dense bounces, got ${rawHits}`);
  const ms = s.moments();
  assert.ok(ms.length >= 2 && ms.length <= 6, `expected thinned marks (2..6), got ${ms.length}`);
  const slowed = ms.filter((m) => m.slow);
  assert.ok(slowed.length >= 1 && slowed.length <= 3, `expected capped slows (1..3), got ${slowed.length}`);
  // Ensure total slow coverage stays bounded and playback finishes in finite steps
  const totalSlow = slowed.reduce((a, m) => a + (m.slow!.to - m.slow!.from), 0);
  assert.ok(totalSlow <= 4 * 0.45 + 1e-6);
  s.play();
  for (let i = 0; i < 400 && s.snap.playing; i++) s.step(0.05);
  assert.equal(s.snap.playing, false);
  assert.ok(Math.abs(s.t - 4) < 1e-6);
});

test("story beat ending at a moment reaches until and stops cleanly", () => {
  const s = new Stem(hitting({
    events: [{ when: "0.4 - t", set: { hit: 1 }, label: "Contact" }],
    time: { duration: 1, rate: 1, slow: { factor: 0.2, before: 0.08, after: 0.12 } },
    story: [
      { id: "reach", title: "Up to contact", say: "Stops at contact.", at: 0.3, until: 0.4, play: true },
      { id: "ask", title: "Predict", say: "Answer.", at: 0.1, until: 0.6, ask: { question: "What happens?", options: [{ text: "Hits", reply: "Yes", right: true }, { text: "Misses", reply: "No" }] } },
    ],
  }));
  s.show(true);
  s.goto("reach");
  assert.equal(s.snap.playing, true);
  let sawSlow = false;
  for (let i = 0; i < 200 && s.snap.playing; i++) {
    s.step(0.02);
    if (s.slow().factor < 0.9) sawSlow = true;
  }
  assert.equal(sawSlow, true);
  assert.equal(s.snap.playing, false);
  assert.ok(Math.abs(s.t - 0.4) < 1e-6);

  // While a question waits, future marks are hidden so they do not spoil the answer
  s.goto("ask");
  assert.ok(s.asking);
  assert.deepEqual(s.moments(), []);
  s.answer(0);
  assert.equal(s.moments().length, 1);
});

test("simultaneous events merge into one mark, and authored moments take precedence", () => {
  const d = doc({
    params: { t0: { value: 0.5, min: 0.2, max: 0.8, unit: "s" } },
    states: { a: { init: 0, rate: 0 }, b: { init: 0, rate: 0 } },
    events: [
      { when: "t0 - t", set: { a: 1 }, label: "First" },
      { when: "t0 - t", set: { b: 1 }, label: "Second" },
    ],
    time: { duration: 1, slow: true, moments: [{ at: "t0", label: "Named peak" }] },
  });
  const s = new Stem(d);
  const ms = s.moments();
  assert.equal(ms.length, 1);
  assert.equal(ms[0].label, "Named peak");
  assert.ok(ms[0].slow);

  // Updating parameter moves the cached moment without extra solves when unchanged
  const firstRef = momentsOf(s.sim);
  assert.equal(momentsOf(s.sim), firstRef);
  s.set({ t0: 0.7 });
  const moved = s.moments();
  assert.equal(moved.length, 1);
  assert.ok(Math.abs(moved[0].t - 0.7) < 1e-6);
});

test("stepMoment moves cleanly forward and back across marks and stops at both ends", () => {
  const s = new Stem(doc({
    time: { duration: 10, moments: [{ at: 2, label: "A" }, { at: 5, label: "B" }, { at: 8, label: "C" }] },
  }));
  assert.equal(s.stepMoment(-1), false);
  assert.equal(s.stepMoment(1), true);
  assert.equal(s.t, 2);
  assert.equal(s.stepMoment(1), true);
  assert.equal(s.t, 5);
  assert.equal(s.stepMoment(1), true);
  assert.equal(s.t, 8);
  assert.equal(s.stepMoment(1), false);
  assert.equal(s.stepMoment(-1), true);
  assert.equal(s.t, 5);
  assert.equal(stepMoment(visibleMoments(s.moments(), 5, false, true), 5, 1, 10), null);
});

test("validation catches bad slow factors, time-dependent moments, and wrong units", () => {
  const badFactor = compileModel(doc({ time: { duration: 1, slow: 1.5 } }));
  assert.ok(badFactor.issues.some((i) => i.path === "time.slow"));

  const badStateMoment = compileModel(doc({
    states: { x: { init: 0, rate: 1 } },
    time: { duration: 1, moments: [{ at: "x", label: "Bad" }] },
  }));
  assert.ok(badStateMoment.issues.some((i) => i.path === "time.moments.0.at"));

  const badUnit = check(doc({
    params: { L: { value: 2, hidden: true, unit: "m" } },
    time: { duration: 5, unit: "s", moments: [{ at: "L", label: "Wrong unit" }] },
    checks: [{ about: "ok", expr: "1 == 1" }],
  }));
  assert.ok(badUnit.issues.some((i) => i.path === "time.moments.0.at" && i.level === "error"));

  // Valid formula with matching unit compiles cleanly
  const good = compileBlock(doc({
    params: { T: { value: 4, hidden: true, unit: "s" } },
    time: { duration: "T", unit: "s", moments: [{ at: "T/2", label: "Half" }] },
  }));
  assert.ok(compiled(good));
  const sim = new Sim(good.program);
  assert.equal(slowAt(momentsOf(sim), 2).factor, 1);
});
