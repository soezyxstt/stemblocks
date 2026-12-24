import assert from "node:assert/strict";
import { test } from "node:test";
import { compile, ExprError, parse, Scope } from "../src/expr.ts";
import { infer, parseUnit, sameDim, UnitError, type Known } from "../src/units.ts";

const run = (src: string, vals: Record<string, number> = {}) => {
  const s = new Scope();
  for (const k in vals) s.add(k);
  const c = compile(src, s);
  const e = new Float64Array(s.size.n + 4);
  for (const k in vals) e[s.find(k)!] = vals[k];
  return c.f(e);
};

test("precedence follows mathematics", () => {
  assert.equal(run("2 + 3 * 4 ^ 2"), 50);
  assert.equal(run("-3 ^ 2"), -9);
  assert.equal(run("2 ^ 3 ^ 2"), 512);
  assert.equal(run("2 ^ -1"), 0.5);
  assert.equal(run("10 - 4 - 3"), 3);
  assert.equal(run("1 < 2 && 3 > 4 ? 1 : 7"), 7);
});

test("sum and integral bind their own variable", () => {
  assert.equal(run("sum(n, 1, 100, n)"), 5050);
  assert.ok(Math.abs(run("integral(s, 0, pi, sin(s))") - 2) < 1e-6);
  assert.ok(Math.abs(run("integral(s, 0, L, s^2) ", { L: 3 }) - 9) < 1e-9);
});

test("user functions can nest calls to themselves in arguments", () => {
  const s = new Scope();
  s.add("x");
  const inner = new Scope(s);
  const a = inner.add("a");
  const b = inner.add("b");
  const body = compile("a - 2*b", inner);
  s.fns.set("f", { args: ["a", "b"], slots: [a, b], body: body.f, ast: body.ast, deps: new Set() });
  const c = compile("f(f(x, 1), f(2, x))", s);
  const e = new Float64Array(s.size.n);
  e[0] = 10;
  assert.equal(c.f(e), 10 - 2 - 2 * (2 - 20));
});

test("errors point at the place and suggest a fix", () => {
  const fail = (src: string, vals = {}) => {
    try {
      run(src, vals);
    } catch (e) {
      return e as ExprError;
    }
    throw new Error("did not fail: " + src);
  };
  assert.match(fail("2x", { x: 1 }).hint!, /2\*x/);
  assert.match(fail("omga * 2", { omega: 1 }).hint!, /omega/);
  assert.match(fail("log(3)").hint!, /ln/);
  assert.equal(fail("3 + * 4").pos, 4);
  assert.match(fail("x = 3", { x: 1 }).hint!, /==/);
  assert.throws(() => run("constructor"), ExprError);
  assert.throws(() => run("toString(1)"), ExprError);
});

test("units parse, including prefixes and powers", () => {
  const u = (s: string) => parseUnit(s)!;
  assert.ok(sameDim(u("kg·m/s^2").d, u("N").d));
  assert.ok(sameDim(u("W/(m^2 K)").d, u("kg/(s^3·K)").d));
  assert.equal(u("kN").f, 1000);
  assert.equal(u("mm").f, 1e-3);
  assert.equal(u("min").f, 60);
  assert.ok(Math.abs(u("cm²").f - 1e-4) < 1e-18);
  assert.equal(parseUnit("blorp"), null);
});

test("wrong physics is caught by units", () => {
  const units: Record<string, string> = { m: "kg", v: "m/s", a: "m/s^2", k: "N/m", x: "m", xmm: "mm", th: "deg", ph: "rad" };
  const of = (src: string) => infer(parse(src), (n) => parseUnit(units[n] ?? "") as Known, () => undefined);
  assert.ok(sameDim(of("m*a + k*x")!.d, parseUnit("N")!.d));
  assert.ok(sameDim(of("sqrt(k/m)")!.d, parseUnit("rad/s")!.d));
  assert.ok(sameDim(of("integral(s, 0, x, k*s)")!.d, parseUnit("J")!.d));
  assert.throws(() => of("m*v + k*x"), UnitError);
  assert.throws(() => of("x + xmm"), /factor of 1000/);
  assert.doesNotThrow(() => of("x + xmm/1000"));
  assert.throws(() => of("sin(th)"), /degrees/);
  assert.throws(() => of("exp(x)"), UnitError);
});

test("quantile inverts a density, and follows a limit that has the name of its variable", () => {
  const s = new Scope();
  const x = s.add("x");
  const { f } = compile("quantile(x, 0, x, 1, 0.5)", s);
  const e = new Float64Array(16);
  for (const v of [2, 4, 1]) {
    e[x] = v;
    assert.ok(Math.abs(f(e) - v / 2) < 1e-9, `${f(e)} at ${v}`);
  }
  const g = compile("quantile(q, 0, 3, 2*q, 0.25)", new Scope()).f(new Float64Array(16));
  assert.ok(Math.abs(g - 1.5) < 1e-3, `${g}`);
});
