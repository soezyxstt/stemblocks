import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const base = { stem: 1 as const, id: "c", title: "What the checker says", about: "A small scene that is used only for unit tests." };
const issues = (doc: object) => check({ ...base, ...doc } as StemDoc).issues;
const said = (doc: object) => issues(doc).map((i) => `${i.level} ${i.path} ${i.message} ${i.hint ?? ""}`).join("\n");

test("a value worked out inside a text needs a unit when its formula has one", () => {
  const story = (say: string) => ({ params: { a: { value: 2, min: 1, max: 3, unit: "m" }, b: { value: 1, unit: "m", hidden: true }, n: { value: 2, min: 1, max: 3 } }, nodes: { s: { type: "sphere", r: 1 } }, story: [{ id: "x", title: "X", say }] });
  assert.match(said(story("It is {a - b:2} up.")), /warning story\.0\.say \{a - b\} is in m, .*Write \{a - b:3\|m\}/);
  for (const fine of ["It is {a - b:2|m} up.", "It is {a - b:2} m up.", "It is {a - b:2} metres up.", "It is {a:2} up.", "It is {a/b:2} times as high.", "It is {2*n} up.", "From {a - b} m to {a + b}."]) assert.doesNotMatch(said(story(fine)), /without a unit/, fine);
  assert.match(said({ ...story("Go."), nodes: { s: { type: "sphere", r: 1, label: "{a + b}" } } }), /nodes\.s\.label/);
});

const hidden = (shell: object, more: object = {}) => said({ nodes: { shell: { type: "box", size: [2, 2, 2], material: "steel", ...shell }, core: { type: "sphere", r: 0.5, tone: "hot", label: "Core" } }, ...more });
test("a named part inside an opaque one is told, and only when nobody can ever see it", () => {
  assert.match(hidden({}), /warning nodes\.core Is always hidden inside or behind "shell"/);
  for (const shell of [{ material: "glass" }, { opacity: 0.5 }, { at: [1.2, 0, 0] }, { cut: { normal: [0, 0, 1] } }, { explode: [0, 0, 2] }]) assert.doesNotMatch(hidden(shell), /hidden inside/, JSON.stringify(shell));
  assert.doesNotMatch(hidden({ at: ["2*a", 0, 0] }, { params: { a: { value: 0, min: 0, max: 1 } } }), /hidden inside/, "a slider moves it out");
  assert.doesNotMatch(hidden({ show: "t > 1" }, { time: { duration: 2 } }), /hidden inside/);
});

test("a node with an error is not also said to be never drawn", () => {
  const doc = (vec: unknown[]) => ({ params: { d: { value: 1, unit: "m", hidden: true } }, nodes: { s: { type: "sphere", r: 1 }, w: { type: "arrow", vec, tone: "force" } } });
  assert.match(said(doc([0, 0, 0])), /nodes\.w Is never drawn/);
  const bad = said({ ...doc([0, "0/0", 0]) });
  assert.ok(!(/error nodes\.w/.test(bad) && /never drawn/.test(bad)), bad);
});

test("a beat that ends where it starts stands still", () => {
  const doc = { time: { duration: 4 }, nodes: { s: { type: "sphere", r: 1, at: ["t", 0, 0] } }, story: [{ id: "a", title: "A", say: "Still.", at: 1, until: 1 }, { id: "b", title: "B", say: "Goes.", at: 1, until: 2 }] };
  assert.doesNotMatch(said(doc), /until/);
  assert.match(said({ ...doc, story: [{ ...doc.story[0], until: 0.5 }] }), /error story\.0\.until Cannot come before/);
  const s = new Stem({ ...base, ...doc } as StemDoc);
  s.goto("a");
  assert.equal(s.t, 1);
  assert.equal(s.snap.playing, false);
  s.goto("b");
  assert.equal(s.snap.playing, true);
});

const ball = (more: object = {}) => ({ s: { type: "sphere", r: 1, ...more } });
const still = /warning time Play changes nothing you can see/;
test("a run in which nothing in the scene moves is told", () => {
  const time = { duration: 4 };
  assert.match(said({ time, nodes: ball() }), still);
  assert.match(said({ time, nodes: { ...ball(), l: { type: "label", at: [0, 2, 0], text: "{t} s" } } }), still, "a number that counts is only text");
  assert.match(said({ time, nodes: ball(), plots: { p: { y: ["t^2"] } } }), still, "a chart is not the scene");
  assert.match(said({ time, nodes: ball({ at: ["1e-5*t", 0, 0] }) }), still, "less than a pixel");
  assert.match(said({ time, params: { go: { value: 0, min: 0, max: 1 } }, nodes: ball({ at: ["go*t", 0, 0] }) }), still, "the opening stands still");
  for (const fine of [{ at: ["t", 0, 0] }, { at: ["sin(tau*t)", 0, 0] }, { at: ["t > 3.8 ? 1 : 0", 0, 0] }, { r: "1 + t/4" }, { opacity: "t/4" }, { color: "t/4", map: "thermal", range: [0, 1] }]) assert.doesNotMatch(said({ time, nodes: ball(fine) }), still, JSON.stringify(fine));
  assert.doesNotMatch(said({ nodes: ball() }), still, "no time, no play");
});

const dead = /warning params\.k This control changes nothing you can see/;
test("a control that changes nothing a reader can see is told", () => {
  const time = { duration: 4 };
  const doc = (nodes: object, more: object = {}, k: object = { min: 0, max: 2 }) => said({ params: { k: { value: 1, ...k } }, nodes, ...more });
  assert.match(doc(ball()), dead);
  assert.match(doc(ball(), { vars: { twice: "2*k" } }), dead, "a value that nobody shows");
  assert.match(doc(ball({ at: ["t", 0, 0] }), { time }), dead, "a scene that moves without it");
  assert.match(doc(ball(), {}, { options: [{ value: 0, label: "Off" }, { value: 1, label: "On" }] }), dead);
  assert.doesNotMatch(doc(ball({ r: "1 + k" })), dead);
  assert.doesNotMatch(doc(ball({ at: ["t > 3.7 ? k : 0", 0, 0] }), { time }), dead, "it matters late in the run");
  assert.doesNotMatch(doc(ball(), { plots: { p: { over: { x: [0, 1] }, y: ["k*x"] } } }), dead, "a chart follows it");
  assert.doesNotMatch(doc(ball(), { readouts: ["3*k"] }), dead, "a readout follows it");
  assert.doesNotMatch(doc({ ...ball(), l: { type: "label", at: [0, 2, 0], text: "{3*k}" } }), dead, "a label follows it");
  assert.doesNotMatch(doc(ball({ r: "1 + (k > 0.9 && k < 1.6 ? 0 : 1)" })), dead);
});

test("a control is judged where it is shown, and next to other settings", () => {
  const doc = (story: object[], more: object = {}) => said({ params: { k: { value: 1, min: 0, max: 2, hidden: true }, on: { value: 0, min: 0, max: 1, hidden: true } }, nodes: ball({ r: "1 + on*k" }), story, ...more });
  const beat = { id: "a", title: "A", say: "Look." };
  assert.doesNotMatch(doc([beat]), dead, "hidden and never shown");
  assert.match(doc([{ ...beat, show: ["k"] }]), dead);
  assert.doesNotMatch(doc([{ ...beat, show: ["k"], set: { on: 1 } }]), dead);
  assert.doesNotMatch(doc([{ ...beat, set: { on: 1 } }, { ...beat, id: "b", show: ["k"] }]), dead, "settings of earlier beats stay");
  assert.doesNotMatch(said({ params: { k: { value: 1, min: 0, max: 2 }, on: { value: 0, options: [{ value: 0, label: "Off" }, { value: 1, label: "On" }] } }, nodes: ball({ r: "1 + on*k" }) }), dead, "it needs another control");
});
