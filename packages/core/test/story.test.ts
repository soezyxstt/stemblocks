import assert from "node:assert/strict";
import { test } from "node:test";
import { moment } from "../src/agent.ts";
import { compileBlock, compiled } from "../src/block.ts";
import { applyPatch } from "../src/patch.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const ask = {
  question: "Where is the ball after one second?",
  options: [
    { text: "At {x0 + 1:2}", reply: "It gains speed, so it goes further than {x:2}.", right: false },
    { text: "Further away", reply: "Yes, $x$ is {x:2}.", right: true },
  ],
};
const doc = {
  stem: 1, id: "ball", title: "Ball", about: "A ball that rolls",
  params: { x0: { label: "Start", value: 0, min: 0, max: 5 }, a: { label: "Push", value: 2, min: 0, max: 9 }, see: { value: 0, hidden: true } },
  vars: { x: "x0 + a*t^2" }, time: { duration: 4 },
  nodes: { ball: { type: "sphere", at: ["x", 0, 0], r: 1 } },
  plots: { way: { y: ["x"] } }, readouts: ["x", { expr: "2*x", label: "Twice" }], equations: { law: { tex: "x" } },
  story: [
    { id: "start", title: "Start", say: "It rolls.", play: true },
    { id: "guess", title: "Further", say: "It is now at {x}.", ask, set: { a: 3 }, at: 1, until: 2 },
    { id: "end", title: "End", say: "Done.", show: ["way", "2*x", "x0", "law"] },
  ],
} as unknown as StemDoc;
const made = (patch = {}) => compileBlock(applyPatch(doc, patch));
const issues = (patch: object) => made({ story: { guess: { ask: patch } } }).issues.map((i) => `${i.level} ${i.path}`);
const shown = (f: (s: Stem) => void, o = {}) => {
  const s = new Stem(doc, o);
  s.show(true);
  f(s);
  s.show(false);
};
const run = (s: Stem, seconds: number) => {
  for (let i = 0; i < seconds * 20; i++) s.step(0.05);
};

test("the scene waits at the question, runs after the choice, and takes another choice", () => shown((s) => {
  s.goto("start");
  run(s, 3);
  s.goto("guess");
  run(s, 3);
  assert.equal(s.t, 1);
  assert.equal(s.snap.playing, false);
  assert.ok(s.asking);
  s.seek(3);
  assert.equal(s.t, 1, "the slider does not go past the question");
  assert.equal(s.answer(7), false);
  assert.ok(s.answer(0));
  assert.equal(s.asking, null);
  assert.equal(s.snap.playing, true);
  run(s, 3);
  assert.equal(s.t, 2);
  assert.deepEqual(s.snap.answers, { guess: 0 });
  s.answer(1);
  assert.equal(s.t, 1, "the run starts again from the question");
  assert.deepEqual(s.snap.answers, { guess: 1 });
}));

test("a question never blocks: next, play and a link go on", () => shown((s) => {
  s.goto("guess");
  s.next();
  assert.equal(s.snap.beat, "end");
  assert.deepEqual(s.snap.answers, {});
  s.next(-1);
  assert.ok(s.asking);
  s.toggle();
  assert.equal(s.snap.answers.guess, "skipped");
  assert.equal(s.snap.playing, true);
  s.goto(null);
  assert.deepEqual(s.snap.answers, {}, "closing the story clears the answers");
  s.go("stem:ball?beat=guess&t=1.8");
  assert.equal(s.t, 1.8);
  s.reset();
  assert.deepEqual(s.snap.answers, {});
}));

test("the guided run waits for the choice and goes on after it", () => shown((s) => {
  s.tour();
  run(s, 8);
  assert.equal(s.snap.beat, "guess");
  run(s, 30);
  assert.equal(s.snap.beat, "guess");
  s.answer(1);
  run(s, 12);
  assert.equal(s.snap.beat, "end");
}));

test("ask.set holds until the choice", () => {
  const s = new Stem(applyPatch(doc, { story: { guess: { ask: { set: { a: 0 } } } } }));
  s.goto("guess");
  assert.equal(s.snap.params.a, 0);
  s.answer(1);
  assert.equal(s.snap.params.a, 3);
});

test("without motion the choice shows the end of the run, and play still plays it", () => shown((s) => {
  s.goto("guess");
  s.answer(1);
  assert.equal(s.t, 2);
  assert.equal(s.snap.playing, false);
  s.goto(null);
  s.goto("guess");
  s.play();
  assert.equal(s.t, 1);
  assert.equal(s.snap.playing, true);
}, { calm: true }));

test("an edit of a question asks it again, another edit keeps the answer", () => shown((s) => {
  s.goto("guess");
  s.answer(1);
  run(s, 2);
  s.patch({ title: "Another title" });
  assert.equal(s.snap.answers.guess, 1);
  s.patch({ story: { guess: { ask: { question: "How far is the ball?" } } } });
  assert.ok(s.asking);
  assert.equal(s.t, 1);
}));

test("an assistant sees the question and the choice", () => {
  const s = new Stem(doc);
  s.goto("guess");
  assert.match(moment(s), /"Further away" \(right\).*has not chosen yet/);
  s.answer(0);
  assert.match(moment(s), /The reader chose "At /);
});

test("a question that cannot work is refused", () => {
  assert.deepEqual(issues({}), []);
  assert.deepEqual(issues({ options: { 1: { right: false } } }), ["error story.1.ask.options"]);
  assert.deepEqual(issues({ options: { 0: { right: true } } }), ["error story.1.ask.options"]);
  assert.deepEqual(issues({ options: { 0: { reply: null } } }), ["error story.1.ask.options.0.reply"]);
  assert.deepEqual(issues({ options: { 0: { reply: " " } } }), ["error story.1.ask.options.0.reply"]);
  assert.deepEqual(issues({ options: [ask.options[1]] }), ["error story.1.ask.options"]);
  assert.deepEqual(issues({ options: { 0: { text: "further away." } } }), ["error story.1.ask.options"]);
  assert.deepEqual(issues({ question: "Why is the ball further away?" }), ["error story.1.ask.question"]);
  assert.deepEqual(issues({ question: "Is it at {x0 + 1:2} or further away?" }), [], "a question may name all its options");
  assert.deepEqual(issues({ set: { b: 1 } }), ["error story.1.ask.set.b"]);
  assert.deepEqual(made({ story: { guess: { play: false } } }).issues.map((i) => i.level), ["warning"]);
});

test("show names what stands beside the scene, and a beat shows what it changes without it", () => {
  const b = made();
  assert.ok(compiled(b));
  assert.deepEqual(b.say.map((x) => x.show), [
    { params: [], plots: [], equations: [], readouts: [] },
    { params: ["a"], plots: [], equations: [], readouts: [] },
    { params: ["x0"], plots: ["way"], equations: ["law"], readouts: ["2*x"] },
  ]);
  const bad = made({ story: { end: { show: ["wey", "see"] } } }).issues;
  assert.deepEqual(bad.map((i) => i.path), ["story.2.show.0", "story.2.show.1"]);
  assert.match(bad[0].hint!, /way/);
  assert.match(bad[1].message, /hidden/);
});

test("a hidden parameter with a range has a control in the beats that name it", () => {
  const beat = { id: "one", title: "One", say: "Look.", show: ["k"] };
  const with_ = (k: object) => made({ params: { k: { value: 1, hidden: true, ...k } }, story: { one: beat } }).issues.filter((i) => i.message.includes('"k"'));
  assert.equal(with_({ min: 0, max: 2 }).length, 0);
  assert.equal(with_({}).length, 1);
});

test("who draws from the settings hears of it when they have arrived, not only when they set off", () => {
  const s = new Stem(doc);
  s.show(true);
  const heard: number[] = [];
  let last = s.snap.params;
  s.subscribe(() => {
    if (s.snap.params !== last) heard.push(s.sim.get("a"));
    last = s.snap.params;
  });
  s.set({ a: 8 }, 600);
  for (let i = 0; i < 40; i++) s.step(0.05);
  s.show(false);
  assert.equal(s.snap.params.a, 8);
  assert.equal(heard.at(-1), 8, `heard at ${heard.join()}`);
  assert.ok(heard.length <= 3, "once at the end, not in each frame");
});
