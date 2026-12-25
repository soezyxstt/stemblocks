import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fmt } from "../src/text.ts";
import { BOLD, REGULAR } from "../src/glyphs.ts";

test("fmt formats zero cleanly without trailing zeroes when scale is unknown", () => {
  assert.equal(fmt(0), "0");
  assert.equal(fmt(-0), "0");
  // A small number is a number. What is only rounding is cleared by tidy, which knows where it came from
  assert.equal(fmt(1e-14), "1.00×10⁻¹⁴");
  assert.equal(fmt(0, 4, "en", 0), "0");
});

test("fmt keeps width steady when zero follows a known scale", () => {
  assert.equal(fmt(0, 3, "en", 12), "0.0");
  assert.equal(fmt(5.4, 3, "en", 12), "5.4");
  assert.equal(fmt(0, 3, "en", 1.5), "0.00");
  assert.equal(fmt(0, 3, "en", 250), "0");
});

test("a PNG has an outline for every sign that maths can write", () => {
  const src = readFileSync(new URL("../src/text.ts", import.meta.url), "utf8");
  const signs = [...src.matchAll(/^const (?:GREEK|OPER) = "([^"]*)"/gm)].flatMap((m) => m[1].match(/[^\x00-\x7f]/gu) ?? []);
  assert.ok(signs.length > 80);
  assert.deepEqual(signs.filter((c) => !REGULAR[c] || !BOLD[c]), []);
});
