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
