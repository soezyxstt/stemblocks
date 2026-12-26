import assert from "node:assert/strict";
import { test } from "node:test";
import { compile, ExprError, parse, Scope } from "../src/expr.ts";
import { conversion, convert, infer, parseUnit, sameDim, UnitError, type Known } from "../src/units.ts";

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
  // The bracket after a power closes the group
  assert.ok(sameDim(u("m^3/(kg*s^2)").d, u("N*m^2/kg^2").d));
  assert.equal(u("m^(-2)").f, u("1/m^2").f);
});

test("wrong physics is caught by units", () => {
  const units: Record<string, string> = { m: "kg", v: "m/s", a: "m/s^2", k: "N/m", x: "m", xmm: "mm", th: "deg", ph: "rad" };
  const of = (src: string) => infer(parse(src), (n) => parseUnit(units[n] ?? "") as Known, () => undefined);
  assert.ok(sameDim(of("m*a + k*x")!.d, parseUnit("N")!.d));
  assert.ok(sameDim(of("sqrt(k/m)")!.d, parseUnit("rad/s")!.d));
  assert.ok(sameDim(of("integral(s, 0, x, k*s)")!.d, parseUnit("J")!.d));
  assert.throws(() => of("m*v + k*x"), UnitError);
  assert.throws(() => of("x + xmm"), /factor of 1000/);
  // A number of the law keeps the scale, a number that may convert does not
  assert.throws(() => of("x + xmm/4"), /factor of 1000/);
  assert.throws(() => of("x + 4/3*pi*xmm"), /factor of 1000/);
  assert.ok(of("x + xmm/1000"));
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

test("converts between units", () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
  near(convert(1, "hp", "W"), 745.6998715823);
  near(convert(100, "°C", "°F"), 212);
  near(convert(-40, "degF", "degC"), -40);
  near(convert(0, "K", "degC"), -273.15);
  // A difference has no offset
  near(convert(1, "Btu/(h*ft^2*degF)", "W/(m^2*K)"), 5.6782633411);
  near(conversion("72 km/h in m/s")!.value, 20);
  near(conversion("1.5e3 lbf*ft to N*m")!.value, 2033.7269224970);
  assert.equal(conversion("water in steel"), null);
  near(conversion(" 5 in to cm ")!.value, 12.7);
  assert.deepEqual(conversion("1. N m IN J"), { value: 1, unit: "J", from: "1. N m" });
  for (const text of ["5 in cm", "50 in cm", "5 m in", ""]) assert.equal(conversion(text), null, text);
  // Long input takes no longer than its length
  const start = performance.now();
  assert.equal(conversion("9".repeat(1e5) + "!"), null);
  assert.equal(conversion(".9!" + " ".repeat(1e5) + "!"), null);
  assert.ok(performance.now() - start < 1000);
  assert.throws(() => convert(1, "psi", "m"), /measure different things/);
  assert.throws(() => convert(1, "psi", "blorp"), /"blorp" is not a unit/);
  // New names do not change old ones
  for (const [name, f] of [["min", 60], ["cd", 1], ["Pa", 1], ["mPa", 1e-3], ["kN", 1e3], ["mol", 1], ["nm", 1e-9], ["GPa", 1e9], ["mT", 1e-3], ["dm", 0.1], ["hPa", 100], ["kpc", 3.08567758149e19]] as const) near(parseUnit(name)!.f / f, 1);
});
