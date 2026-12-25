import assert from "node:assert/strict";
import { test } from "node:test";
import { lacks, sentences } from "../src/waiting.ts";
import type { Part } from "@stemblocks/core";

const v = (n: number): Part => ({ t: "value", f: () => n, src: "x", digits: 2, deps: new Set() });
const t = (s: string): Part => ({ t: "text", s });
const show = (x: readonly Part[]) => x.map((p) => (p.t === "text" || p.t === "ref" ? p.s : p.t === "value" ? "#" : "$")).join("");

test("a text falls into sentences, and nothing of it is lost", () => {
  const parts = [t("The slope is "), v(NaN), t(", and that of the high heap "), v(3), t(". Heaps of 2.5 cm differ. Why?")];
  const out = sentences(parts).map(show);
  assert.deepEqual(out, ["The slope is #, and that of the high heap #.", " Heaps of 2.5 cm differ.", " Why?"]);
  assert.equal(out.join(""), show(parts));
  assert.deepEqual(sentences([]), []);
});
test("a full stop inside a sentence does not end it", () => {
  assert.equal(sentences([t("It is approx. 3 m long, e.g. here. Next")]).length, 2);
});
test("only a sentence with a value that is not there yet waits", () => {
  const [a, b] = sentences([t("Now "), v(NaN), t(". Before "), v(4), t(".")]);
  const e = new Float64Array(1);
  assert.equal(lacks(a, e), true);
  assert.equal(lacks(b, e), false);
  // A value without an end is a result, not a wait
  assert.equal(lacks([v(Infinity)], e), false);
});
