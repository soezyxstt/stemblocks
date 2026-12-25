import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { check, checkAsync } from "../src/check.ts";
import { compile, Scope } from "../src/expr.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const doc: StemDoc = { stem: 1, id: "x", title: "Test", about: "A test of the limits on a model.", nodes: {} };
const limit = { timeout: 3000 };

// A timer on the same thread cannot interrupt a stuck loop.
for (const expr of [
  "sum(i,9007199254740992,9007199254740992,a)",
  "sum(i,1,2000,sum(j,1,2000,sum(k,1,2000,i*j*k*a)))",
  "sum(i,1,a,integral(j,0,1,quantile(k,0,1,k+j+i,0.5)))",
]) test(expr, limit, () => {
  const url = new URL("../src/expr.ts", import.meta.url);
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import {compile, Scope} from "${url}";
    import assert from "node:assert/strict";
    const scope = new Scope();
    scope.add("a");
    assert.throws(() => compile("${expr}", scope).f(new Float64Array([2000,0,0,0])), /work limit|safe integer/i);
  `], { timeout: 2000, encoding: "utf8" });
  assert.equal(child.status, 0, child.error?.message ?? child.stderr);
});

test("sum counts safe integers, including the last one", limit, () => {
  const s = new Scope();
  s.add("a");
  const f = compile("sum(i,a,a,1)", s).f;
  assert.equal(f(new Float64Array([Number.MAX_SAFE_INTEGER, 0])), 1);
  for (const n of [0.5, Infinity, NaN, 2 ** 53]) assert.throws(() => f(new Float64Array([n, 0])), /safe integer/);
});

const fns = Object.fromEntries(Array.from({ length: 25 }, (_, i) =>
  ["f" + i, { args: ["x"], expr: i ? `f${i - 1}(x)+f${i - 1}(x)` : "x" }]));
for (const [name, patch] of Object.entries({
  functions: { fns },
  row: { time: { duration: 1 }, states: { x: { count: 600, init: 0, rate: "sum(j,1,2000,j*i)" } } },
  solver: { time: { duration: 1 }, states: { x: { init: 0, rate: "sum(j,1,10000,j*t)" } } },
  repeats: { nodes: { a: { type: "box", repeat: { i: 10000, j: 10000 } } } },
  dynamic: { nodes: { a: { type: "box", size: [1,1,1], show: 0, repeat: { i: "10000+t", j: "10000+t" } } } },
  list: { lists: { a: { count: 2000, expr: "sum(j,1,2000,j*i)" } } },
  size: { title: "x".repeat(513000) },
  nodes: { nodes: Object.fromEntries(Array.from({ length: 513 }, (_, i) => ["n" + i, { type: "group" }])) },
  depth: { title: Array.from({ length: 50 }).reduce<unknown>((a) => [a], 0) },
})) test(`bounded ${name}`, limit, () => {
  const result = check({ ...doc, ...patch });
  assert.ok(result.issues.some((i) => /work limit|too large|512 nodes/i.test(i.message)), JSON.stringify(result.issues));
});

test("async checks agree with synchronous checks and a stale patch cannot overwrite an edit", limit, async () => {
  const initial = { ...doc, vars: { a: 2 }, checks: [{ about: "two", expr: "a", equals: 2 }] };
  assert.deepEqual(await checkAsync(initial), check(initial));
  const s = new Stem(initial);
  assert.equal((await s.patchChecked({ vars: { a: 3 } })).ok, false);
  assert.equal(s.block.doc, initial);
  const pending = s.patchChecked({ title: "old" });
  assert.ok(s.patch({ title: "new" }).ok);
  assert.match((await pending).issues[0].message, /changed during/);
  assert.equal(s.block.doc.title, "new");
});
test("lists have a limit of their own", limit, () => {
  const said = (lists: object) => check({ ...doc, lists } as StemDoc).issues.filter((i) => i.level === "error").length;
  const list = (count: number) => ({ count, expr: "i" });
  assert.equal(said({ a: list(2000), b: list(2000) }), 0);
  assert.ok(said({ a: list(2001) }) > 0);
  assert.ok(said({ a: list(2000), b: list(2000), c: list(1) }) > 0);
  assert.ok(said(Object.fromEntries(Array.from({ length: 33 }, (_, i) => ["l" + i, list(1)]))) > 0);
});
