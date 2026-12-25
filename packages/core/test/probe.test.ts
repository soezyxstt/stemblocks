import assert from "node:assert/strict";
import { test } from "node:test";
import { describe, moment } from "../src/agent.ts";
import { compileBlock } from "../src/block.ts";
import { compile, Scope } from "../src/expr.ts";
import type { LabelItem, LineItem, MeshItem } from "../src/scene.ts";
import { Stem } from "../src/stem.ts";
import { plain } from "../src/text.ts";
import type { StemDoc } from "../src/types.ts";

const near = (a: number, b: number, tol = 1e-6, say = "") => assert.ok(Math.abs(a - b) <= tol, `${say} ${a} is not ${b}`);
const docOf = (nodes: object, more: object = {}) => ({ stem: 1, id: "t", title: "A probe", about: "Only here for a test.", nodes, ...more }) as unknown as StemDoc;
const stem = (nodes: object, more: object = {}) => new Stem(docOf(nodes, more), { calm: true });
const errs = (nodes: object, more: object = {}) => compileBlock(docOf(nodes, more)).issues.filter((i) => i.level === "error").map((i) => i.path);
const value = (s: Stem, src: string) => compile(src, new Scope(s.block.program.scope, true)).f(s.sim.e);
/** A hand on a line of sight straight from the front. */
const hand = (s: Stem, x: number, y: number) => (s.set(s.follow("eye", [x, y, 50], [0, 0, -1])!), s.items());
/** All words of a node, as a reader sees them. */
const words = (s: Stem, id: string) => s.items().filter((i): i is LabelItem => i.t === "label" && i.node === id).map((l) => plain(l.text, l.values ?? s.sim.e)).join(" | ").replace(/[\u00a0\u202f]/g, " ");
const p = (value: number, min: number, max: number, step = 0.01) => ({ value, min, max, step });

test("a probe reads the formula at its own place, and says it with name and unit", () => {
  const s = stem({ eye: { type: "probe", label: "Depth", value: "9.81*(2 - py) + px", unit: "kPa", at: ["a", 0.5] } }, { params: { a: p(1, -2, 2) } });
  near(value(s, "eye_value()"), 9.81 * 1.5 + 1);
  assert.match(words(s, "eye"), /Depth.*15\.7 kPa/);
  s.set({ a: -2 });
  near(value(s, "eye_value()"), 9.81 * 1.5 - 2);
});
test("the place is that of `at`, also in a group that is turned and moved", () => {
  const s = stem({ g: { type: "group", at: [5, 5, 0], rot: [0, 0, 1] }, eye: { type: "probe", in: "g", value: "10*px + py + 0.1*pz", at: [1, 2, 3] } });
  near(value(s, "eye_value()"), 12.3);
});
test("a probe reads what a node shows, and stands there", () => {
  const s = stem({ pull: { type: "arrow", at: [1, 0, 0], vec: ["F", 4, 0] }, eye: { type: "probe", of: "pull" }, far: { type: "probe", of: "eye", at: [0, 2, 0] } }, { params: { F: { ...p(3, 0, 9), unit: "N" } } });
  near(value(s, "eye_value()"), 5);
  near(value(s, "far_value()"), 5);
  assert.deepEqual([...s.placeOf("eye")!].map((v) => Math.round(v * 1e6) / 1e6), [1, 0, 0]);
});
test("two leads read a difference of places, or a value of the model", () => {
  const s = stem({
    u: { type: "probe", look: "voltmeter", value: "3*px", unit: "V", from: [-1, 0, 0], to: [1, 0, 0] },
    w: { type: "probe", look: "voltmeter", value: "U", from: [-1, 1, 0], to: [1, 1, 0] },
  }, { params: { U: { ...p(7, 0, 9), unit: "V" } } });
  near(value(s, "u_value()"), -6);
  near(value(s, "w_value()"), 7);
  // One wire from each end
  const ends = s.items().filter((i): i is LineItem => i.t === "line" && i.node === "u").flatMap((l) => [...Array(l.p.length / 3).keys()].map((k) => [l.p[k * 3], l.p[k * 3 + 1]]));
  for (const x of [-1, 1]) assert.ok(ends.some((q) => Math.hypot(q[0] - x, q[1]) < 0.12), `a lead at ${x}`);
});
test("two probes show their difference, in the words, the legend and in formulas", () => {
  const s = stem({ a: { type: "probe", label: "Here", value: "px^2", unit: "m^2", at: [1, 0] }, "b-2": { type: "probe", label: "There", value: "px^2", unit: "m^2", at: [3, 0], minus: "a" } });
  near(value(s, "b_2_minus()"), 8);
  assert.match(words(s, "b-2"), /8\.00/);
  assert.deepEqual(s.rows().map((r) => [r.node, Math.round(r.value * 100) / 100]), [["a", 1], ["b-2", 9], ["b-2", 8]]);
});
test("a hand moves a probe along its way, and it stays on the way", () => {
  // A quarter of a circle: the place is no straight way of its parameter
  const s = stem({ eye: { type: "probe", value: "px", at: ["2*cos(q)", "2*sin(q)"], slide: "q" } }, { params: { q: p(0.2, 0, 1.5, 0.001) } });
  for (const q of [0.4, 0.9, 1.3]) {
    // The hand is a little outside of the circle
    hand(s, 2.3 * Math.cos(q), 2.3 * Math.sin(q));
    near(s.sim.get("q"), q, 0.01, "place on the way");
  }
  assert.ok(s.handles().some((h) => (h as { node?: string }).node === "eye" || JSON.stringify(h).includes("eye")));
});
test("a hand moves a probe from stop to stop", () => {
  const s = stem({ eye: { type: "probe", value: "px", stops: [[-2, 0], [0, 1], [2, 0]], stop: "k" } }, { params: { k: p(0, 0, 2, 1) } });
  near(value(s, "eye_value()"), -2);
  hand(s, 1.7, 0.2);
  assert.equal(s.sim.get("k"), 2);
  near(value(s, "eye_value()"), 2);
  hand(s, 0.2, 0.8);
  near(value(s, "eye_value()"), 0);
});
test("a scope draws the last seconds of the solved run", () => {
  const s = stem({ eye: { type: "probe", look: "scope", value: "x", last: 2, range: [-1, 1] } }, { time: { duration: 10 }, vars: { x: { expr: "sin(3*t)" } } });
  const trace = (t: number) => {
    s.seek(t);
    s.sim.at(t);
    return s.items().filter((i): i is LineItem => i.t === "line" && i.node === "eye").reduce((a, b) => (b.p.length > a.p.length ? b : a)).p;
  };
  const swings = (q: Float32Array) => {
    const mid = (Math.max(...q.filter((_, k) => k % 3 === 1)) + Math.min(...q.filter((_, k) => k % 3 === 1))) / 2;
    let n = 0;
    for (let k = 4; k < q.length; k += 3) if (q[k] > mid !== q[k - 3] > mid) n++;
    return n;
  };
  // Two seconds at 3 rad/s hold about two crossings of zero
  assert.ok(Math.abs(swings(trace(6)) - 6 / Math.PI) <= 1, `${swings(trace(6))}`);
  assert.notDeepEqual([...trace(6)], [...trace(6.5)]);
});
test("the needle follows the reading over the range", () => {
  const s = stem({ eye: { type: "probe", look: "gauge", value: "a", range: [0, 10] } }, { params: { a: p(0, 0, 10) } });
  const all = () => s.items().filter((i): i is MeshItem => i.t === "mesh" && i.node === "eye").flatMap((i) => [...i.m]);
  const [zero] = [all()];
  s.set({ a: 5 });
  const half = all();
  assert.notDeepEqual(zero, half);
  s.set({ a: 0 });
  assert.deepEqual(all(), zero);
});
test("a secret probe says nothing before the answer, and an assistant does not either", () => {
  const more = {
    params: { a: p(1, 0, 9) },
    story: [{ id: "ask", title: "It grows", say: "It is {eye_value():2} now.", ask: { question: "What happens?", options: [{ text: "It grows", right: true, reply: "Yes, it does." }, { text: "It falls", reply: "It does not." }] }, set: { a: 7 } }],
  };
  const s = stem({ eye: { type: "probe", look: "gauge", label: "Meter", value: "10*a", secret: true, range: [0, 100] }, open: { type: "probe", value: "a", at: [2, 0] } }, more);
  s.goto("ask");
  assert.ok(s.asking);
  assert.doesNotMatch(words(s, "eye"), /\d/);
  assert.match(words(s, "eye"), /\?/);
  // What is behind it is already that of the beat
  assert.match(words(s, "open"), /7\.00/);
  assert.match(moment(s), /Probe eye: eye_value\(\) = hidden/);
  s.answer(0);
  assert.equal(s.asking, null);
  assert.match(words(s, "eye"), /70/);
  assert.match(moment(s), /Probe eye: eye_value\(\) = 70/);
});
test("the reading is a formula: in a chart, a check, a variable of the text and for an assistant", () => {
  const more = { params: { a: p(1, 0, 4) }, plots: { c: { title: "Along", over: { a: [0, 4] }, y: ["eye_value()"] } }, checks: [{ about: "It reads the square.", expr: "eye_value()", equals: "a^2" }], readouts: ["eye_value()"] };
  const s = stem({ eye: { type: "probe", label: "Square", value: "px^2", at: ["a", 0] } }, more);
  assert.deepEqual(errs({ eye: { type: "probe", value: "px^2", at: ["a", 0] } }, more), []);
  assert.match(describe(s.block), /eye reads eye_value\(\)/);
  assert.match(moment(s), /Probe eye: eye_value\(\) = 1/);
});
test("words of your own can hold the reading", () => {
  const s = stem({ eye: { type: "probe", label: "At {px:2|m}: {reading:2|kPa}", value: "3*px", at: [2, 0] } });
  assert.match(words(s, "eye"), /^At 2\.0 m: 6\.0 kPa$/);
});
test("faults have a place and say what to do", () => {
  const one = { type: "probe", value: 1 };
  assert.deepEqual(errs({ e: { type: "probe" } }), ["nodes.e"]);
  assert.deepEqual(errs({ e: { ...one, from: [0, 0] } }), ["nodes.e"]);
  assert.deepEqual(errs({ e: { ...one, stops: [[0, 0], [1, 0]] } }), ["nodes.e.stops"]);
  assert.deepEqual(errs({ e: { ...one, at: [0, 0], slide: "nope" } }), ["nodes.e.slide"]);
  assert.deepEqual(errs({ e: { ...one, at: ["s", 0], slide: "2*s" } }, { params: { s: p(1, 0, 2) } }), ["nodes.e.slide"]);
  assert.deepEqual(errs({ e: { ...one, look: "scope" } }), ["nodes.e.look"]);
  assert.deepEqual(errs({ b: { type: "box", size: [1, 1, 1] }, e: { type: "probe", of: "b" } }), ["nodes.e.of"]);
  assert.deepEqual(errs({ e: { ...one, minus: "e" } }), ["nodes.e.minus"]);
  assert.deepEqual(errs({ e: { ...one, at: [0, 0] }, "e-value": { ...one, at: [1, 0] } }), []);
});
