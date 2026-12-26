import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { check } from "../src/check.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";
import { DRAWN, fmt, math, mathSpans, pick, plain, plainMaths, undrawn } from "../src/text.ts";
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
  const signs = [...src.matchAll(/^const (?:GREEK|OPER) = "([^"]*)"/gm)].flatMap((m) => m[1].match(/[^ -~]/gu) ?? []);
  assert.ok(signs.length > 80);
  assert.deepEqual(signs.filter((c) => !REGULAR[c] || !BOLD[c]), []);
});

const doc = (say: string, more: object = {}) => ({ stem: 1, id: "x", title: "Costs \\$2", about: "A test of the signs in a text.", params: { p: { value: 5, min: 0, max: 9 } }, nodes: { l: { type: "label", text: say } }, ...more }) as unknown as StemDoc;
const says = (say: string, more: object = {}) => {
  const s = new Stem(doc(say, more), { calm: true });
  const l = s.items(true).find((i) => i.t === "label") as unknown as { text: Parameters<typeof plain>[0]; values?: Float64Array };
  return plain(l.text, l.values ?? s.env);
};

test("a dollar sign with a backslash is a dollar sign, and one without it still starts maths", () => {
  assert.equal(says("From \\$3 to \\$4"), "From $3 to $4");
  assert.equal(says("\\${p:1}, $x$ and \\$2"), "$5, x and $2");
  assert.equal(says("{p:1|\\$/kg} or {p:1|\\$/m}"), "5\u202f$/kg or 5\u202f$/m".replaceAll("\u202f", says("{p:1|m}")[1]));
  assert.equal(says("$c = \\$2$"), "c = $2");
  assert.ok(math("\\text{\\$2}").includes("$2"));
  assert.equal(pick("Costs \\$2"), "Costs $2");
});

test("a dollar sign stays when the text goes through a part of the document", () => {
  const more = { parts: { tag: { inputs: { c: 7 }, nodes: { words: { type: "label", text: "\\${c:1} or \\$8, $y$" } } } }, nodes: { one: { type: "tag" } } };
  assert.equal(says("", more), "$7 or $8, y");
});

test("the list of drawn signs is that of the font, and check warns about the others", () => {
  assert.equal(DRAWN, Object.keys(REGULAR).filter((c) => c > "~").join(""));
  assert.deepEqual(undrawn("5 € for an e\u0301clair, 2\u202fµm"), ["€"]);
  const found = (d: StemDoc) => check(d).issues.filter((i) => i.message.includes("PNG")).map((i) => i.path);
  assert.deepEqual(found(doc("Costs 5 €")), ["nodes.l.text"]);
  assert.deepEqual(found(doc("Costs \\$5, 20 °C")), []);
  // A PNG is in English
  assert.deepEqual(found(doc("x", { title: { en: "Heat", zh: "热" } })), []);
});

test("every --set counts", () => {
  const run = (...set: string[]) => spawnSync(process.execPath, ["packages/core/src/cli.ts", "compute", "-", "10*a + b", ...set], { cwd: new URL("../../..", import.meta.url), input: JSON.stringify(doc("x", { params: { a: { value: 1, hidden: true }, b: { value: 1, hidden: true } } })), encoding: "utf8" }).stdout;
  assert.match(run("--set", "a=2", "--set", "b=3"), /\b23\b/);
  assert.match(run("--set", "a=2,b=3", "--set", "a=4"), /\b43\b/);
});

test("symbols without dollar signs are maths, names of files and of code are not", () => {
  const spans = (s: string) => mathSpans(s).map((p) => (p.t === "tex" ? `[${p.s}]` : p.s)).join("");
  assert.equal(spans("It tilts because K_12 is nonzero"), "It tilts because [K_{12}] is nonzero");
  assert.equal(spans("omega_1, x_{node,1} and $v_0$"), "[\\omega_{1}], [x_{node,1}] and [v_0]");
  assert.equal(spans("my_file.x_1 a_b_c f_1(x)"), "my_file.x_1 a_b_c f_1(x)");
  assert.equal(spans("coordinates q = [y_G, theta]^T about G"), "coordinates [q = [y_{G}, \\theta]^{T}] about G");
  assert.equal(spans("spring k at x = L/6 (d_1 = L/6 - x_G) and 2k at x = L (d_2 = L - x_G)."), "spring k at [x = L/6] ([d_{1} = L/6 - x_{G}]) and 2k at [x = L] ([d_{2} = L - x_{G}]).");
  assert.equal(spans("K_12 = kd_1 + 2kd_2"), "[K_{12} = kd_{1} + 2kd_{2}]");
  for (const s of ["917 kg/m^3 of ice", "speed = distance/time", "9.8 m/s^2", "W(0.01) and/or x-y", "a 3-4 week stay", "the C=O bond", "https://example.org/?x=1&y=2"]) assert.equal(spans(s), s);
  assert.equal(math("a = 1, \\quad b = 2").match(/data-t="part"/g)?.length, 2);
  assert.ok(!math("f(x, y) = 1, 2, 3").includes('data-t="part"'));
  assert.equal(spans("Open x_1.json"), "Open x_1.json");
  const doc = { id: "x", title: "T", about: "The node x_{node,1} moves", nodes: {} } as unknown as StemDoc;
  assert.ok(!check(doc).issues.some((i) => i.path === "about" && i.level === "error"));
  assert.equal(plainMaths("Mode x_1"), "Mode x₁");
});

test("a line breaks between equations, and never inside a short formula", () => {
  assert.doesNotMatch(math("d_1 = L/6 - x_G"), /<wbr>/);
  assert.match(math("a_{11} = 3k + 2m,\\ K_{12} = kd_1 + 2kd_2"), /<\/span><wbr><span data-t="part">/);
});

test("a subscript that names a quantity of the model still shows its value", () => {
  const doc = { stem: 1, id: "x", title: "T", params: { h: { value: 2, min: 1, max: 3 } }, about: "Here x_{h} and T_{hot}", nodes: {} } as unknown as StemDoc;
  const about = Object.values(new Stem(doc).block.about)[0];
  assert.equal(about.filter((p) => p.t === "value").length, 1);
  assert.equal(about.filter((p) => p.t === "tex").length, 1);
});
