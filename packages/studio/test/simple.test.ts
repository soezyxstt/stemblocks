import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { compileBlock } from "../../core/src/block.ts";
import { check } from "../../core/src/check.ts";
import type { StemDoc } from "../src/model/core.ts";
import { find } from "../src/model/find.ts";
import { get, put } from "../src/model/paths.ts";
import { addBeat, badParam, beatRows, draftSteps, hiddenUi, insertValue, namePart, paramRows, partRow, plainIssue, removeBeat, screenRows, setBeat, setLook, setParam, setScreen, setSize, setTitle, showParam, titleWords, valueRows } from "../src/model/simple.ts";
import { EMPTY, TEMPLATES } from "../src/model/templates.ts";

const dir = new URL("../../../blocks/json/", import.meta.url);
const blocks: StemDoc[] = [...readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(new URL(f, dir), "utf8")) as StemDoc), EMPTY, ...TEMPLATES.map((t) => t.doc)];
const errors = (d: StemDoc) => compileBlock(d).issues.filter((i) => i.level === "error").map((i) => `${i.path}: ${i.message}`);
const spring = TEMPLATES[1].doc;

/** The places where two values differ. */
function changed(a: unknown, b: unknown, at = ""): string[] {
  if (Object.is(a, b)) return [];
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return [at];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => changed((a as never)[k], (b as never)[k], at ? `${at}.${k}` : k));
}

test("every bundled block can be read, and each edit changes one place only", () => {
  for (const doc of blocks) {
    const before = JSON.stringify(doc);
    assert.deepEqual(changed(doc, setTitle(doc, "Another title")), ["title"], doc.id);
    assert.ok(titleWords(doc));
    for (const p of paramRows(doc)) {
      assert.ok(p.label, `${doc.id}: ${p.id} has words`);
      assert.deepEqual(changed(doc, setParam(doc, p.id, { label: "Other words" })), [`params.${p.id}.label`]);
      if (p.value !== null) assert.equal(badParam(doc, p.id, { value: p.value }), null, `${doc.id}: ${p.id}`);
      if (p.max !== null) assert.equal(badParam(doc, p.id, { max: p.max }), null, `${doc.id}: ${p.id}`);
    }
    for (const b of beatRows(doc)) {
      const at = `story.${b.index}`;
      assert.deepEqual(changed(doc, setBeat(doc, b.index, { title: "New words" })), [`${at}.title`]);
      assert.deepEqual(changed(doc, setBeat(doc, b.index, { say: "New words" })), [`${at}.say`]);
    }
    for (const v of valueRows(doc)) assert.ok(v.label && v.name);
    for (const id of Object.keys(doc.nodes)) {
      const p = partRow(doc, id)!;
      assert.ok(p.name);
      for (const s of p.sizes) assert.deepEqual(changed(doc, setSize(doc, id, s.path, s.value + 1)), [`nodes.${id}.${s.path}`]);
      if (p.look?.value) assert.deepEqual(changed(get(doc, `nodes.${id}`), get(setLook(doc, id, p.look.value), `nodes.${id}`)).filter((k) => k !== "tone"), [], `${doc.id}: ${id}`);
    }
    for (const s of screenRows(doc, true)) {
      const off = setScreen(doc, s.id, false);
      assert.ok(changed(doc, off).every((k) => k.startsWith("ui")), doc.id);
      assert.deepEqual(setScreen(off, s.id, true), doc, `${doc.id}: ${s.id} and back`);
    }
    assert.equal(JSON.stringify(doc), before, `${doc.id} is not changed in place`);
  }
});
test("what a teacher does to a block still compiles", () => {
  for (const doc of blocks.filter((d) => Object.keys(d.nodes).length)) {
    const made = addBeat(doc);
    assert.deepEqual(errors(made.doc), [], doc.id);
    assert.deepEqual(removeBeat(made.doc, beatRows(doc).length), doc);
    assert.deepEqual(errors(screenRows(doc, true).reduce((d, s) => setScreen(d, s.id, false), doc)), [], doc.id);
    const hidden = paramRows(doc).find((p) => !p.shown);
    if (hidden) {
      const open = showParam(doc, hidden.id, true);
      const row = paramRows(open).find((p) => p.id === hidden.id)!;
      assert.ok(row.shown && (row.options || row.min! < row.max! && row.min! <= row.value! && row.value! <= row.max!), `${doc.id}: ${hidden.id}`);
      assert.deepEqual(errors(open), [], `${doc.id}: ${hidden.id}`);
    }
  }
});
test("reading does not throw on what is not a document", () => {
  const odd = [{}, null, [], { params: 3, story: {}, nodes: [], ui: 4 }, { params: { a: null, b: "k*2", c: { value: "x+1", label: 7, options: [null, 3] } }, story: [null, { say: 4 }], nodes: { a: null, b: { type: "nothing", size: ["x", null] } }, ui: { plots: 7 }, plots: { a: 1 } }] as unknown as StemDoc[];
  for (const d of odd) {
    for (const f of [titleWords, paramRows, beatRows, valueRows, screenRows, hiddenUi]) assert.doesNotThrow(() => f(d), JSON.stringify(d));
    assert.doesNotThrow(() => [partRow(d, "a"), partRow(d, "b")]);
  }
  assert.deepEqual(paramRows(odd[4]).map((p) => [p.id, p.value, p.formula]), [["a", null, ""], ["b", null, "k*2"], ["c", null, "x+1"]]);
});
test("a value that does not fit is refused with the reason", () => {
  assert.equal(badParam(spring, "k", { value: 500 }), "Choose a value from 10 to 160");
  assert.equal(badParam(spring, "k", { min: 200 }), "Choose less than 160, the largest value");
  assert.equal(badParam(spring, "k", { min: 50 }), "The start value is 40. Choose that or less");
  assert.equal(badParam(put(spring, "story", [{ id: "a", title: "A", say: "B", set: { k: 150 } }]), "k", { max: 100 }), "Step 1 of the explanation sets it to 150. Choose 150 or more");
  assert.equal(setParam(spring, "k", { value: 500 }), spring);
  assert.equal(setParam(spring, "k", { value: 80 }).params!.k.value, 80);
});
test("texts in several languages keep the others", () => {
  const doc = put(spring, "title", { en: "One", id: "Satu" });
  assert.deepEqual(setTitle(doc, "Two").title, { en: "Two", id: "Satu" });
});
test("a value is put where the cursor stands", () => {
  assert.deepEqual(insertValue("The force is", "F", 12), { text: "The force is {F}", at: 16 });
  assert.deepEqual(insertValue("It is now.", "F", 5, 5), { text: "It is {F} now.", at: 9 });
  assert.equal(insertValue("It is .", "F", 6).text, "It is {F}.");
});
test("a part gets a name from words, and what uses it follows", () => {
  const doc = put(spring, "about", "The [mass](block) moves.");
  const r = namePart(doc, "block", "Heavy block");
  assert.deepEqual([r.id, r.doc.about, partRow(r.doc, r.id)!.name], ["heavy_block", "The [mass](heavy_block) moves.", "Heavy block"]);
  assert.equal(namePart(doc, "block", "Block").doc, doc);
  assert.throws(() => namePart(doc, "block", "Spring"), /called "Spring" already/);
  assert.throws(() => namePart(doc, "block", "?"), /letters/);
});
test("one look at a time, and formulas have no field", () => {
  const red = setLook(spring, "block", "tone:force");
  assert.deepEqual([red.nodes.block.material, red.nodes.block.tone, partRow(red, "block")!.look!.value], [undefined, "force", "tone:force"]);
  const p = partRow(put(spring, "nodes.block.size.0", "m/10"), "block")!;
  assert.deepEqual([p.formula, p.sizes.map((s) => s.label)], [true, ["Height", "Depth"]]);
});
test("a mistake is said with the words of the block", () => {
  assert.equal(plainIssue(spring, { path: "params.k.min", message: "min is above max" }), 'The setting "Stiffness of the spring": min is above max.');
  assert.equal(plainIssue(spring, { path: "story.1.say", message: "No value x." }), "Step 2 of the explanation: No value x.");
});
test("search takes words in any order, parts of words and small slips", () => {
  const list = blocks.slice(0, -4).map((d) => ({ id: d.id, title: String(d.title), topics: d.topics ?? [] }));
  const ids = (q: string) => find(list, q).map((e) => e.id);
  assert.equal(ids("").length, list.length);
  assert.ok(ids("beam deflection").includes("beam-deflection") && ids("deflection of a beam").includes("beam-deflection"));
  assert.ok(ids("gyroscop").includes("gyroscope") && ids("gyrosocpe").includes("gyroscope") && ids("Gyroscopes").includes("gyroscope"));
  assert.ok(ids("circuits").includes("rc-circuit"));
  assert.ok(ids("optics").includes("thin-lens-image"));
  assert.deepEqual(ids("zebra crossing"), []);
});

test("steps that are drafted for a block without any pass the checker and start from the opening settings", () => {
  for (const { doc, id } of TEMPLATES) {
    const { story: _, ...bare } = doc;
    const made = draftSteps(bare as StemDoc);
    if (!Object.keys(doc.nodes).length) continue;
    const old = new Set(check(bare as StemDoc).issues.map((i) => i.path + i.message));
    assert.deepEqual(check(made).issues.filter((i) => (i.level === "error" || i.path.startsWith("story")) && !old.has(i.path + i.message)), [], id);
    const beats = made.story!;
    assert.ok(beats.length >= 2 && beats.length <= 5, id);
    assert.equal(new Set(beats.map((b) => b.id)).size, beats.length);
    for (const b of beats) for (const [k, v] of Object.entries(b.set ?? {})) assert.notEqual(v, doc.params![k].value, `${id} ${k}`);
  }
});
