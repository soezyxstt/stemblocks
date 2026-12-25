import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, compiled } from "../src/block.ts";
import { check } from "../src/check.ts";
import { compileModel, Sim } from "../src/model.ts";
import { applyPatch } from "../src/patch.ts";
import { markerOf } from "../src/plot.ts";
import type { StemDoc } from "../src/types.ts";

const doc = (d: Partial<StemDoc>): StemDoc => ({ stem: 1, id: "t", title: "t", about: "t", nodes: {}, ...d });
const sim = (d: Partial<StemDoc>) => {
  const p = compileModel(doc(d));
  assert.deepEqual(p.issues, []);
  return new Sim(p);
};
const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const flagged = (when: string, more = {}) => sim({ states: { x: { init: 0, rate: 1 }, flag: { init: 0, rate: 0 } }, events: [{ when, set: { flag: "flag + 1" } }], time: { duration: 1, ...more } });

test("an event needs a crossing: a value that is negative all along sets nothing off", () => {
  const s = flagged("-1 - t");
  s.at(1);
  near(s.get("flag"), 0);
  near(s.get("x"), 1);
});
test("a switch acts once and the rest goes on", () => {
  const s = flagged("0.4 - t");
  s.at(0.39);
  near(s.get("flag"), 0);
  s.at(1);
  near(s.get("flag"), 1);
  near(s.get("x"), 1);
});
test("a touch shorter than a step is seen, a very short one with maxStep", () => {
  const a = flagged("(t - 0.50123)^2 - 0.0000009");
  a.at(1);
  near(a.get("flag"), 1);
  const b = flagged("(t - 0.50123)^2 - 0.00000001", { maxStep: 0.0004 });
  b.at(1);
  near(b.get("flag"), 1);
});
test("two that pass their lines at the same moment both go on", () => {
  // Two equal springs, pulled unequally: they cross the middle together, again and again
  const s = sim({
    states: { a: { init: 1, rate: "va" }, va: { init: 0, rate: "-a" }, b: { init: 0.3, rate: "vb" }, vb: { init: 0, rate: "-b" }, n: { init: 0, rate: 0 }, m: { init: 0, rate: 0 } },
    events: [{ when: "a", dir: "down", set: { n: "n + 1" } }, { when: "b", dir: "down", set: { m: "m + 1" } }],
    time: { duration: 20 },
  });
  s.at(20);
  near(s.get("a"), Math.cos(20), 1e-5);
  near(s.get("b"), 0.3 * Math.cos(20), 1e-5);
  near(s.get("n"), 3);
  near(s.get("m"), 3);
});

test("two contacts at the same moment both act", () => {
  // Three equal balls in a row, the first one moving: its speed arrives at the last one
  const s = sim({
    states: { x1: { init: 0, rate: "v1" }, x2: { init: 2, rate: "v2" }, x3: { init: 3, rate: "v3" }, v1: { init: 1, rate: 0 }, v2: { init: 0, rate: 0 }, v3: { init: 0, rate: 0 } },
    events: [{ when: "x2 - x1 - 1", set: { v1: "v2", v2: "v1" } }, { when: "x3 - x2 - 1", set: { v2: "v3", v3: "v2" } }],
    time: { duration: 3 },
  });
  s.at(3);
  near(s.get("v1"), 0);
  near(s.get("v2"), 0);
  near(s.get("v3"), 1);
  near(s.get("x3"), 5);
});
test("a row of states follows the same equations, cell by cell", () => {
  // A string fixed at both ends, bent into its first shape, comes back after one period
  const N = 20;
  const s = sim({
    vars: { w: `2*sin(pi/${2 * (N + 1)})` },
    states: { y: { count: N, init: `sin(pi*(i + 1)/${N + 1})`, rate: "v[i]" }, v: { count: N, init: 0, rate: `(i > 0 ? y[i - 1] : 0) - 2*y[i] + (i < ${N - 1} ? y[i + 1] : 0)` } },
    time: { duration: 60 },
  });
  s.at((2 * Math.PI) / (2 * Math.sin(Math.PI / (2 * (N + 1)))));
  near(s.get("y[9]"), Math.sin((Math.PI * 10) / (N + 1)), 1e-5);
  const bad = compileModel(doc({ states: { y: { count: 3, init: 0, rate: "y" } }, time: { duration: 1 } }));
  assert.match(bad.issues[0].message, /row of 3 values/);
});
test("the marker of a sweep solves the equations for its own setting", () => {
  const b = compileBlock(doc({ params: { a: { value: 1, min: 0, max: 2 } }, states: { x: { init: 0, rate: "a" } }, time: { duration: 2 }, plots: { p: { over: { a: [0, 2] }, y: ["x"], now: 2 } } }));
  assert.ok(compiled(b));
  const s = new Sim(b.program);
  s.at(1);
  near(markerOf(b.plots[0], s, new Float64Array(s.e.length))!.y[0], 2);
});
test("patches by key work on an empty or missing list, and checks report their own time", () => {
  for (const d of [doc({ story: [] }), doc({})]) assert.deepEqual(applyPatch(d, { story: { intro: { title: "Hi", say: "ok" } } }).story, [{ id: "intro", title: "Hi", say: "ok" }]);
  const r = check(doc({ time: { duration: 2 }, checks: [{ about: "x", expr: "t", equals: 0, at: 1 }] }));
  assert.match(r.issues.find((i) => i.level === "error")!.message, /At t = 1: /);
});
test("a value that only the change at an event needs is worked out when it happens, not before", () => {
  const s = sim({ vars: { twice: "2*x", more: "twice + 1" }, states: { x: { init: 0, rate: 1 }, kept: { init: 0, rate: 0 } }, events: [{ when: "0.4 - t", set: { kept: "more" } }], time: { duration: 1 } });
  assert.deepEqual([s.p.rateVars.length, s.p.setVars.map((v) => v.name)], [0, ["twice", "more"]]);
  s.at(1);
  near(s.get("kept"), 1.8);
});
