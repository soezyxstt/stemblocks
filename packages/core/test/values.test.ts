import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { Stem } from "../src/stem.ts";
import { math, plain } from "../src/text.ts";
import type { LabelItem } from "../src/scene.ts";
import type { StemDoc } from "../src/types.ts";

const base = { stem: 1, id: "x", title: "Test", about: "A test of values.", nodes: {} };
const stem = (more: object) => new Stem({ ...base, ...more } as unknown as StemDoc, { calm: true });
/** What a label says */
const says = (text: string, more: object = {}, t = 0) => {
  const s = stem({ ...more, nodes: { l: { type: "label", text } } });
  if (t) s.seek(t);
  const l = s.items(true).find((i): i is LabelItem => i.t === "label")!;
  return plain(l.text, l.values ?? s.env);
};
const errors = (more: object) => check({ ...base, ...more }).issues.filter((i) => i.level === "error").map((i) => `${i.path}: ${i.message}`);

test("a value in maths is live, and the braces of a command are not a value", () => {
  const more = { params: { v: { value: 3, min: 0, max: 9, unit: "m/s" }, i: { value: 2, min: 0, max: 5 } } };
  assert.match(says("$v = {v}$", more), /3\.00\s*m\/s/);
  assert.doesNotMatch(says("$x_{i} + \\frac{i}{v}$", more), /[23]/);
  assert.match(says("$\\frac{{i}}{{v}}$", more), /2.*3/);
});
test("maths knows more signs, and an unknown command is reported with the nearest one", () => {
  for (const [src, sign] of [["a \\mid b", "∣|"], ["\\neg a", "¬"], ["90^\\circ", "°"], ["\\hat{\\imath}", "ı"], ["\\hat{\\jmath}", "ȷ"]]) {
    const out = math(src);
    assert.ok([...sign].some((c) => out.includes(c)) && !/mid|neg|circ|math\b.*imath/.test(out.split(/<[^>]*>/).join("")), `${src}: ${out}`);
  }
  const issues = check({ ...base, equations: { a: { tex: "a \\nge b" } } }).issues;
  assert.ok(issues.some((i) => i.path === "equations.a.tex" && /\\nge/.test(i.message)), JSON.stringify(issues));
});
test("a parameter with whole steps prints whole", () => {
  assert.equal(says("{n} of {x}", { params: { n: { value: 16, min: 1, max: 20, step: 1 }, x: { value: 16, min: 1, max: 20, step: 0.5 } } }), "16 of 16.0");
});
test("what is only rounding prints 0, and a truly small value stays", () => {
  for (const f of ["sin(pi)", "0.1 + 0.2 - 0.3", "1e6*cos(pi/2)", "(1/3)*3 - 1"]) assert.match(says(`{${f}}`), /^0(\.0+)?$/, f);
  for (const f of ["1.602e-19", "6.626e-34*3e8", "8.85e-12/2", "1e-14"]) assert.match(says(`{${f}}`), /×10⁻/, f);
  // The same size, once as a leftover of large numbers and once as a value
  const vars = { charge: "1.6e-19*1", rest: "(1e3 + 1e-14) - 1e3" };
  assert.match(says("{charge}", { vars }), /1\.60×10⁻¹⁹/);
  assert.match(says("{rest}", { vars }), /^0(\.0+)?$/);
});

const lists = { draw: { count: 500, expr: "rand(i, n)" }, run: { count: 10, index: "k", expr: "k < 1 ? 1 : 2*run[k - 1]" } };
const params = { n: { value: 3, min: 1, max: 9, step: 1 } };
test("a list gives formulas, sums and repeats the same numbers, once for each setting", () => {
  const s = stem({ params, lists, vars: { mean: "sum(k, 0, 499, draw[k])/500", direct: "sum(k, 0, 499, rand(k, n))/500" }, nodes: { b: { type: "sphere", repeat: { i: 5 }, at: ["i", "draw[i]", 0], r: 0.1 } } });
  const mean = s.sim.get("mean");
  assert.ok(Math.abs(mean - s.sim.get("direct")) < 1e-12);
  assert.equal(s.sim.get("mean"), mean);
  s.set({ n: 4 });
  assert.notEqual(s.sim.get("mean"), mean);
  assert.ok(Math.abs(s.sim.get("mean") - s.sim.get("direct")) < 1e-12);
  s.set({ n: 3 });
  assert.equal(s.sim.get("mean"), mean);
  assert.equal(stem({ lists: { run: lists.run }, vars: { last: "run[9]" } }).sim.get("last"), 512);
});
test("a list says what is wrong with it", () => {
  assert.match(errors({ lists: { a: { count: 3, expr: "t" } }, time: { duration: 1 } }).join(), /lists\.a/);
  assert.match(errors({ lists: { a: { count: 2.5, expr: "i" } } }).join(), /lists\.a/);
  assert.match(errors({ lists: { a: { count: 3, expr: "1/i" } } }).join(), /lists\.a/);
  const wrong = check({ ...base, lists: { a: { count: 3, expr: "i" } }, vars: { v: "a(1)" } }).issues[0];
  assert.match(String(wrong.hint), /a\[i\]/);
});
test("the length of the run may follow a parameter, and is checked", () => {
  const doc = { params: { T: { value: 2, min: 1, max: 4 } }, time: { duration: "3*T" }, vars: { x: "sin(tau*t/T)" }, plots: { p: { y: ["x"] } } };
  const s = stem(doc);
  assert.equal(s.duration, 6);
  s.set({ T: 4 });
  assert.equal(s.duration, 12);
  assert.deepEqual(errors(doc), []);
  assert.match(errors({ ...doc, time: { duration: "T - 1" } }).join(), /time\.duration/);
  assert.match(errors({ ...doc, time: { duration: "t + 1" } }).join(), /time\.duration/);
});

const arrows = { type: "arrow", repeat: { i: 4 }, at: ["i", 0, 0] };
test("arrows that repeat share one row: the value of all, or the largest", () => {
  const s = stem({ params: { F: { value: 5, min: 1, max: 9, unit: "N" } }, nodes: {
    same: { ...arrows, vec: [0, "F", 0], about: "Load" }, grows: { ...arrows, vec: [0, "F*i", 0], about: "Push", tone: "velocity" }, none: { ...arrows, vec: [0, "i", 0], about: "Bare" },
  } });
  const rows = s.rows();
  assert.deepEqual(rows.map((r) => [r.label, r.value, r.unit, !!r.most?.now]), [["Load", 5, "N", false], ["Push", 15, "N", true]]);
  s.set({ F: 2 });
  assert.deepEqual(s.rows().map((r) => r.value), [2, 6]);
});
test("the legend keeps its values and hidden parts to itself while a question waits", () => {
  const arrow = (show: string) => ({ type: "arrow", vec: ["F", 0, 0], show });
  const s = stem({ time: { duration: 2 }, params: { F: { value: 5, min: 1, max: 9, unit: "N" } }, nodes: { a: { ...arrow("1"), about: "Seen" }, b: { ...arrow("t > 1"), about: "Answer", tone: "velocity" } },
    story: [{ id: "a", title: "A", at: 0, until: 2, say: "Go.", ask: { question: "Which?", options: [{ text: "Up", right: true, reply: "Yes." }, { text: "Down", reply: "No." }] } }] });
  assert.deepEqual(s.rows().map((r) => [r.told, r.away]), [[true, false], [true, false]]);
  s.goto("a");
  assert.deepEqual(s.rows().map((r) => [r.told, r.away, r.value]), [[false, false, NaN], [false, true, NaN]], "two places stay, so that nothing jumps");
  s.answer(0);
  assert.ok(s.rows().every((r) => r.told && !r.away));
});
test("an empty place in the legend stands at the end, and no row moves while a beat plays", () => {
  const arrow = (show: string, about: string, tone = "force") => ({ type: "arrow", vec: ["F", 0, 0], show, about, tone });
  const ask = { question: "Which?", options: [{ text: "Up", right: true, reply: "Yes." }, { text: "Down", reply: "No." }] };
  const s = stem({ time: { duration: 4 }, params: { F: { value: 5, min: 1, max: 9, unit: "N" }, on: { value: 0, min: 0, max: 1 } },
    nodes: { a: arrow("on", "First"), b: arrow("1", "Second", "velocity"), c: arrow("t < 1", "Third", "moment") },
    story: [{ id: "one", title: "A", at: 0, until: 3, say: "Go." }, { id: "two", title: "B", at: 0, say: "Go.", set: { on: 1 } }, { id: "three", title: "C", say: "Go.", ask }] });
  const look = () => s.rows().map((r) => r.label + (r.away ? " away" : ""));
  s.goto("one");
  assert.deepEqual(look(), ["Second", "Third"], "a part of another beat has no row here");
  s.t = 2;
  s.sim.at(2);
  assert.deepEqual(look(), ["Second", "Third away"], "it leaves while the beat plays, and the others stand still");
  s.goto("two");
  s.sim.at(s.t);
  assert.deepEqual(look(), ["First", "Second", "Third"], "the next beat has the order of the document again");
});
test("the legend of a beat has the rows of what is in it, and of what its controls bring", () => {
  const arrow = (show: string, about: string, tone: string) => ({ type: "arrow", vec: ["F", 0, 0], show, about, tone });
  const s = stem({ time: { duration: 4 }, params: { F: { value: 5, min: 1, max: 9, unit: "N" }, part: { value: 0, hidden: true }, on: { value: 0, min: 0, max: 1 } },
    nodes: { a: arrow("part == 1", "First", "force"), b: arrow("part == 2", "Second", "velocity"), c: arrow("on", "Third", "moment"), d: arrow("t > 3", "Late", "ok") },
    story: [{ id: "one", title: "A", at: 0, until: 1, say: "Go.", set: { part: 1 }, show: [] }, { id: "two", title: "B", at: 0, until: 4, say: "Go.", set: { part: 2 }, show: ["on"] }] });
  const look = () => s.rows().map((r) => r.label);
  s.goto("one");
  assert.deepEqual(look(), ["First"]);
  s.goto("two");
  assert.deepEqual(look(), ["Second", "Third", "Late"]);
});
test("a part that shows for a short while is found by the checker", () => {
  const said = (show: string) => check({ ...base, time: { duration: 10 }, nodes: { a: { type: "sphere", r: 1 }, b: { type: "sphere", r: 0.5, show } } }).issues.filter((i) => /never drawn/i.test(i.message)).map((i) => i.path);
  assert.deepEqual(said("t > 6 && t < 7.2"), []);
  assert.deepEqual(said("t > 60"), ["nodes.b"]);
});
