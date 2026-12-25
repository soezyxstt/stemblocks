import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { besselJ0, besselJ1, erf, erfc, expint, gamma } from "../src/special.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const near = (f: (x: number) => number, table: [number, number][], rel: number, abs = 0) => {
  for (const [x, y] of table) assert.ok(Math.abs(f(x) - y) <= Math.max(Math.abs(y) * rel, abs), `${f.name}(${x}) = ${f(x)}, not ${y}`);
};
// Values of Abramowitz and Stegun, tables 5.1, 6.1, 7.1 and 9.1, with more digits where these are known
test("the well function of Theis is right from a tiny to a large argument", () => {
  near(expint, [[0.01, 4.037929576538114], [0.5, 0.5597735947761608], [1, 0.21938393439552029], [2, 0.04890051070806112], [5, 0.0011482955912753257], [10, 4.156968929685324e-6]], 1e-12);
  // Limits: -gamma - ln x for small x, exp(-x)/x for large x
  for (const x of [1e-12, 1e-8]) near(expint, [[x, -0.5772156649015329 - Math.log(x)]], 1e-8);
  assert.ok(Math.abs(expint(300) * 300 * Math.exp(300) - 1) < 0.01);
  assert.equal(expint(0), Infinity);
  assert.equal(expint(Infinity), 0);
  assert.ok(Number.isNaN(expint(-1)));
});
test("the well function has no step where one way of working it out takes over from another", () => {
  // Its slope is -exp(-x)/x everywhere
  for (let x = 0.05; x < 40; x *= 1.07) {
    const h = Math.min(1, x) * 1e-4;
    const k = (expint(x + h) - expint(x - h)) / (2 * h);
    assert.ok(Math.abs(k / (-Math.exp(-x) / x) - 1) < 1e-6, `slope at ${x}`);
  }
});
test("erf, erfc, gamma and the Bessel functions agree with the tables", () => {
  near(erf, [[0, 0], [0.5, 0.5204998778130465], [1, 0.8427007929497149], [2, 0.9953222650189527], [-1, -0.8427007929497149]], 1e-13);
  near(erfc, [[0, 1], [0.5, 0.4795001221869535], [2, 0.004677734981047266], [5, 1.5374597944280349e-12], [-1, 1.8427007929497148]], 1e-12);
  near(gamma, [[1, 1], [5, 24], [0.5, Math.sqrt(Math.PI)], [1.5, Math.sqrt(Math.PI) / 2], [-0.5, -2 * Math.sqrt(Math.PI)], [11, 3628800]], 1e-12);
  near(besselJ0, [[0, 1], [1, 0.7651976865579666], [2.404825557695773, 0], [5, -0.1775967713143383], [20, 0.16702466434058316]], 1e-10, 1e-11);
  near(besselJ1, [[0, 0], [1, 0.44005058574493355], [3.8317059702075125, 0], [5, -0.32757913759146523], [-1, -0.44005058574493355]], 1e-10, 1e-11);
});
test("formulas know these names, want a plain number, and lead other names to them", () => {
  const doc = (expr: string): StemDoc => ({ stem: 1, id: "s", title: "Special functions", about: "Only for a test of names in formulas.", params: { r: { value: 2, min: 1, max: 3, unit: "m" } }, vars: { v: expr }, nodes: { a: { type: "sphere", r: 1 } } });
  const s = new Stem(doc("expint(1) + erf(1) + erfc(1) + gamma_fn(5) + bessel_J0(0) + bessel_J1(0)"));
  assert.ok(Math.abs(s.env[s.block.program.scope.slots.get("v")!] - (0.21938393439552029 + 1 + 24 + 1)) < 1e-9);
  const said = (expr: string) => check(doc(expr)).issues.filter((i) => i.path.startsWith("vars")).map((i) => `${i.message} ${i.hint ?? ""}`).join();
  assert.match(said("expint(r)"), /without a unit.*Divide by a reference/);
  assert.match(said("ln(r)"), /Divide by a reference/);
  assert.match(said("E1(2)"), /expint/);
  assert.match(said("log(2)"), /ln/);
});
