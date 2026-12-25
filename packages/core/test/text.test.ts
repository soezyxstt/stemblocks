import assert from "node:assert/strict";
import { test } from "node:test";
import { fmt } from "../src/text.ts";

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
