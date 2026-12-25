import assert from "node:assert/strict";
import { test } from "node:test";
import type { Part } from "@stemblocks/core";
import { tied } from "../src/tied.ts";

const t = (s: string): Part => ({ t: "text", s });
const ref = (s: string): Part => ({ t: "ref", s, to: "x" });
const show = (parts: Part[]) => tied(parts).map((x) => `${x.before}${(x.part as { s: string }).s}${x.after}`);

test("a full stop, a comma and a bracket stay with the word that they follow", () => {
  assert.deepEqual(show([t("It touches the "), ref("gold"), t(". The battery")]), ["It touches the ", "gold.", " The battery"]);
  assert.deepEqual(show([t("A "), ref("triangle"), t(" ("), { t: "tex", s: "v" }, t("), and")]), ["A ", "triangle", " ", "(v),", " and"]);
  assert.deepEqual(show([ref("one"), t(", "), ref("two"), t(".")]), ["one,", " ", "two."]);
});
test("a word after a pointer stays on its own, and nothing is lost", () => {
  const parts = [ref("rotor"), t("s turn ("), ref("here"), t(")."), t("End")];
  assert.equal(show(parts).join(""), "rotors turn (here).End");
  assert.deepEqual(show(parts)[0], "rotor");
});
