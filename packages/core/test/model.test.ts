import assert from "node:assert/strict";
import { test } from "node:test";
import { compileModel, Sim } from "../src/model.ts";
import type { StemDoc } from "../src/types.ts";

const doc = (d: Partial<StemDoc>): StemDoc => ({ stem: 1, id: "t", title: "t", about: "t", nodes: {}, ...d });
const sim = (d: Partial<StemDoc>) => {
  const p = compileModel(doc(d));
  assert.deepEqual(p.issues, []);
  return new Sim(p);
};
const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

test("a damped oscillator matches its closed form", () => {
  const s = sim({
    params: { m: { value: 2, hidden: true }, k: { value: 80, min: 1, max: 200 }, c: { value: 1.6, min: 0, max: 10 } },
    states: { x: { init: 0.3, rate: "v" }, v: { init: 0, rate: "a" } },
    vars: { a: "(-k*x - c*v)/m" },
    time: { duration: 10 },
  });
  const z = 1.6 / (2 * Math.sqrt(160));
  const wn = Math.sqrt(40);
  const wd = wn * Math.sqrt(1 - z * z);
  for (const t of [0, 0.37, 1.234, 5, 9.99]) {
    s.at(t);
    near(s.get("x"), 0.3 * Math.exp(-z * wn * t) * (Math.cos(wd * t) + ((z * wn) / wd) * Math.sin(wd * t)), 2e-6);
  }
  s.set("k", 0.0001 + 40);
  s.at(3);
  s.set("k", 80);
  s.at(1);
  const again = s.get("x");
  s.at(7);
  s.at(1);
  assert.equal(s.get("x"), again, "scrubbing back gives the same value");
});

test("a bouncing ball hits the floor at the right moments and comes to rest", () => {
  const s = sim({
    params: { g: { value: 9.81, hidden: true }, e: { value: 0.8, min: 0, max: 1 } },
    states: { y: { init: 2, rate: "v" }, v: { init: 0, rate: "-g" } },
    events: [{ when: "y", set: { v: "-e*v", y: 0 } }],
    time: { duration: 8 },
  });
  const t1 = Math.sqrt(4 / 9.81);
  s.at(t1 - 1e-7);
  near(s.get("v"), -9.81 * t1, 1e-4);
  s.at(t1 + 1e-7);
  near(s.get("v"), 0.8 * 9.81 * t1, 1e-4);
  s.at(t1 + 0.8 * t1);
  near(s.get("y"), 0.64 * 2, 1e-6);
  for (let t = 0; t <= 8; t += 0.01) {
    s.at(t);
    assert.ok(s.get("y") > -1e-6, `below the floor at ${t}`);
  }
  near(s.get("y"), 0, 1e-6);
});

test("vars are put in order and cycles are named", () => {
  const s = sim({ vars: { c: "b + 1", b: "2*a", a: 3 } });
  s.at(0);
  assert.equal(s.get("c"), 7);
  const p = compileModel(doc({ vars: { a: "b", b: "c", c: "a" } }));
  assert.match(p.issues[0].message, /a -> b -> c -> a/);
});

test("functions can use each other but not themselves", () => {
  const s = sim({ fns: { g: { args: ["x"], expr: "h(x)^2" }, h: { args: ["x"], expr: "x + k" } }, vars: { k: 2, y: "g(3)" } });
  s.at(0);
  assert.equal(s.get("y"), 25);
  assert.match(compileModel(doc({ fns: { f: { args: ["x"], expr: "f(x-1)" } } })).issues[0].message, /calls itself/);
});

test("live phases never jump when a parameter changes", () => {
  const s = sim({ params: { q: { value: 1, min: 0, max: 5 } }, states: { ph: { init: 0, rate: "q", live: true } }, time: { duration: 10 } });
  s.at(0);
  s.advance(2);
  s.at(2);
  near(s.get("ph"), 2);
  s.set("q", 4);
  s.at(2);
  near(s.get("ph"), 2);
  s.advance(0.5);
  s.at(2.5);
  near(s.get("ph"), 4);
});

test("problems in a model come with a path", () => {
  const p = compileModel(doc({ params: { k: { value: 9, min: 0, max: 5 } }, states: { x: { init: "t", rate: "vv" } }, vars: { sin: 1 } }));
  const at = Object.fromEntries(p.issues.map((i) => [i.path, i.message]));
  assert.match(at["params.k.value"], /outside/);
  assert.match(at["states.x.rate"], /Unknown name "vv"/);
  assert.match(at["states.x.init"], /cannot depend on t/);
  assert.match(at["vars.sin"], /reserved/);
  assert.match(at["time"], /need a time/);
});

test("a function from a table", () => {
  const f = (table: object, extra: object = {}) => doc({ fns: { f: { args: ["x"], table: { input: "1", output: "1", ...table }, ...extra } } } as never);
  const s = sim({ fns: { f: { args: ["x"], table: { x: [0, 1, 3, 4], y: [5, 7, 3, 3], input: "1", output: "1" } } }, vars: { a: "f(0)", b: "f(0.5)", c: "f(2)", d: "f(4)", low: "f(-0.1)", high: "f(4.1)", none_: "f(none)" } });
  s.at(0);
  assert.deepEqual(["a", "b", "c", "d"].map((k) => s.get(k)), [5, 6, 5, 3]);
  for (const k of ["low", "high", "none_"]) assert.ok(Number.isNaN(s.get(k)), k);
  for (const bad of [f({ x: [0, 0], y: [1, 2] }), f({ x: [0, 1], y: [1] }), f({ x: [0], y: [1] }), f({ x: [0, 1], y: [1, 2], input: "blob" }), f({ x: [0, 1], y: [1, 2] }, { args: ["x", "y"] }), f({ x: [0, 1], y: [1, 2] }, { expr: "x" })])
    assert.match(compileModel(bad).issues[0].message, /A table needs/);
  assert.match(compileModel(doc({ fns: { f: { args: ["x"] } } })).issues[0].message, /expr or table/);
});

test("a looser accuracy takes fewer steps and stays within it, and without it nothing changes", () => {
  const run = (tol?: number) => {
    let calls = 0;
    const p = compileModel(doc({ states: { x: { init: 1, rate: "v" }, v: { init: 0, rate: "-x" } }, time: { duration: 60, ...(tol === undefined ? {} : { tol }) } }));
    const rate = p.states[0].rate;
    p.states[0].rate = (e) => (calls++, rate(e));
    const s = new Sim(p);
    s.at(60);
    return { calls, off: Math.abs(s.get("x") - Math.cos(60)), x: s.get("x") };
  };
  const [exact, loose] = [run(), run(0.001)];
  assert.ok(loose.calls < exact.calls / 3, `${loose.calls} against ${exact.calls}`);
  assert.ok(loose.off < 0.05 && exact.off < 1e-6, `${loose.off} and ${exact.off}`);
  // What makes no sense is not taken
  for (const tol of [0, -1]) assert.equal(run(tol).x, exact.x);
});
