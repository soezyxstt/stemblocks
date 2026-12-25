import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { BUILTINS, rand } from "../src/expr.ts";
import { compileModel, Sim } from "../src/model.ts";
import { svd } from "../src/svd.ts";
import type { StemDoc } from "../src/types.ts";

const near = (a: number, b: number, tol = 1e-10) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
const doc = (d: Partial<StemDoc>): StemDoc => ({ stem: 1, id: "t", title: "t", about: "t", nodes: {}, ...d });

test("the pieces add up to the table and stand at right angles, tall, wide, thin and without full rank", () => {
  const flat = (r: number, c: number, f: (i: number, j: number) => number) => Array.from({ length: r * c }, (_, k) => f(Math.floor(k / c), k % c));
  const cases: [number, number, (i: number, j: number) => number][] = [
    [9, 5, (i, j) => rand(i, j) - 0.5], [5, 9, (i, j) => rand(i, j)], [40, 40, (i, j) => rand(i, j + 7)], [1, 6, (_, j) => j - 2], [6, 1, (i) => i],
    [8, 8, (i, j) => (i + 1) * (j - 3)], [7, 7, (i, j) => +(i === j)], [6, 4, () => 0], [5, 5, (i, j) => 1e-9 * rand(i, j)],
  ];
  for (const [r, c, f] of cases) {
    const a = flat(r, c, f);
    const { size, left, right } = svd(a, r, c);
    const n = Math.min(r, c);
    const most = Math.max(1e-9, size[0]);
    assert.equal(size.length, n);
    for (let k = 1; k < n; k++) assert.ok(size[k] <= size[k - 1] && size[k] >= 0);
    for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) near(size.reduce((s, x, k) => s + x * left[i + r * k] * right[j + c * k], 0), a[i * c + j], 1e-12 * most);
    for (const [side, long] of [[left, r], [right, c]] as const) for (let p = 0; p < n; p++) for (let q = 0; q <= p; q++) {
      let dot = 0;
      for (let i = 0; i < long; i++) dot += side[i + long * p] * side[i + long * q];
      near(dot, p === q && size[p] > 0 ? 1 : 0);
    }
  }
  // Known by hand: the sizes of [[3, 0], [4, 5]] are the roots of 45 and 5
  const { size } = svd([3, 0, 4, 5], 2, 2);
  near(size[0], Math.sqrt(45));
  near(size[1], Math.sqrt(5));
});
test("formulas read the pieces of a list, and follow a parameter", () => {
  const p = compileModel(doc({
    params: { g: { value: 1, min: 1, max: 5 } },
    lists: { A: { count: 6, unit: "kPa", expr: "g*(floor(i/3) == 0 ? i%3 + 1 : 0)" } },
    vars: { top: { expr: "svd_size(A, 2, 0)", unit: "kPa" }, back: { expr: "sum(k, 0, 1, svd_size(A, 2, k)*svd_left(A, 2, 0, k)*svd_right(A, 2, 2, k))", unit: "kPa" }, out: "svd_left(A, 2, 5, 0)", odd: "svd_size(A, 4, 0)" },
  }));
  assert.deepEqual(p.issues, []);
  const s = new Sim(p);
  s.at(0);
  near(s.get("top"), Math.sqrt(14));
  near(s.read("back"), 3);
  assert.ok(Number.isNaN(s.get("out")) && Number.isNaN(s.get("odd")));
  s.set("g", 4);
  s.at(0);
  near(s.get("top"), 4 * Math.sqrt(14));
  near(s.get("back"), 12);
});
test("a wrong use says what is wrong, and the size has the unit of the list", () => {
  const errs = (vars: StemDoc["vars"]) => check(doc({ params: { L: { value: 1, unit: "m", hidden: true } }, lists: { A: { count: 4, unit: "m", expr: "i*L" } }, vars })).issues.filter((i) => i.level === "error").map((i) => i.message).join();
  assert.equal(errs({ a: { expr: "svd_size(A, 2, 0)", unit: "m" } }), "");
  assert.match(errs({ a: { expr: "svd_size(A, 2, 0)", unit: "s" } }), /./);
  assert.match(errs({ a: "svd_size(L, 2, 0)" }), /name of a list/);
  assert.match(errs({ a: "svd_left(A, 2, 0)" }), /takes 4 arguments/);
  assert.ok(Object.keys(BUILTINS).includes("svd_right"));
});
