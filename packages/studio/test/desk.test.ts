import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../../core/src/check.ts";
import { Desk } from "../src/model/desk.ts";
import { Drafts, type Store } from "../src/model/drafts.ts";
import type { Engine } from "../src/model/engine.ts";
import { rename } from "../src/model/names.ts";
import { addNode, firstSelection } from "../src/model/ops.ts";
import { put } from "../src/model/paths.ts";
import { EMPTY, TEMPLATES } from "../src/model/templates.ts";

const engine = { run: async (_job: string, doc: unknown) => (await new Promise((f) => setTimeout(f, 5)), check(doc)) } as unknown as Engine;
function memory(room = Infinity): Store & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map, get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null, getItem: (k) => map.get(k) ?? null, removeItem: (k) => void map.delete(k),
    setItem: (k, v) => { if (v.length > room) throw new Error("full"); map.set(k, v); },
  };
}
const make = (store = memory()) => ({ store, desk: new Desk(engine, new Drafts(store)) });
const signal = new AbortController().signal;

test("the scene keeps the last good version while the text is broken, and follows when it is repaired", async () => {
  const { desk } = make();
  desk.open(TEMPLATES[1].doc, { kind: "template" });
  await desk.rest();
  assert.equal(desk.view.state, "good");
  const good = desk.view.text;
  desk.type(good.replace('"steel"', '"steel'));
  assert.deepEqual([desk.view.state, desk.view.slip!.line > 1, desk.view.shown.nodes.block.material], ["held", true, "steel"]);
  // Forms wait while the text cannot be read
  desk.edit(addNode(desk.view.doc, "box").doc, "Add a box");
  assert.equal(desk.view.doc.nodes.box, undefined);
  desk.type(good.replace('"-k*x/m"', '"-k*y/m"'));
  assert.deepEqual([desk.view.state, desk.view.issues[0].path], ["held", "states.v.rate"]);
  // Compiles, but energy grows: only the checker sees it
  desk.type(good.replace('"-k*x/m"', '"k*x/m"'));
  await desk.rest();
  assert.equal(desk.view.state, "held");
  assert.equal(desk.view.shown.states!.v.rate, "-k*x/m");
  desk.type(good.replace('"steel"', '"brass"'));
  await desk.rest();
  assert.deepEqual([desk.view.state, desk.view.shown.nodes.block.material], ["good", "brass"]);
  desk.undo();
  await desk.rest();
  assert.equal(desk.view.text, good);
});
test("one line of undo for forms, JSON and the assistant, whose answer is one step", async () => {
  const { desk } = make();
  desk.open(TEMPLATES[1].doc, { kind: "template" });
  await desk.rest();
  desk.edit(rename(desk.view.doc, "nodes", "block", "mass"), "Rename block to mass", { select: "nodes.mass" });
  await desk.rest();
  assert.equal((await desk.apply(put(desk.view.doc, "nodes.mass.material", "brass"), "Assistant: Use brass", "ai:1", signal)).ok, true);
  assert.equal((await desk.apply(put(desk.view.doc, "nodes.mass.round", 0.02), "Assistant: Use brass", "ai:1", signal)).ok, true);
  const no = await desk.apply(put(desk.view.doc, "nodes.mass.at", ["zz", 0, 0]), "x", "ai:1", signal);
  assert.deepEqual([no.ok, no.issues[0].path, desk.view.doc.nodes.mass.at], [false, "nodes.mass.at.0", ["x", 0.08, 0]]);
  assert.ok(desk.isLast("ai:1"));
  assert.equal(desk.view.undo, "Assistant: Use brass");
  desk.undo();
  assert.deepEqual([desk.view.doc.nodes.mass.material, desk.view.undo, desk.view.selected], ["steel", "Rename block to mass", "nodes.mass"]);
  desk.undo();
  assert.deepEqual([desk.view.selected, desk.view.undo, desk.view.redo], [null, null, "Rename block to mass"]);
});
test("a change of the assistant does not write over what the person did meanwhile", async () => {
  const { desk } = make();
  desk.open(TEMPLATES[1].doc, { kind: "template" });
  await desk.rest();
  const late = desk.apply(put(desk.view.doc, "nodes.block.material", "brass"), "x", "ai:1", signal);
  desk.edit(put(desk.view.doc, "title", "Mine"), "Edit title");
  await assert.rejects(late, /at the same moment/);
  assert.equal(desk.view.doc.title, "Mine");
});
test("a draft starts with the first change, another tab gets its own, and a full store is said", async () => {
  const { store, desk } = make();
  desk.open(TEMPLATES[0].doc, { kind: "link" });
  desk.flush();
  assert.equal(store.map.size, 0);
  desk.edit(put(desk.view.doc, "title", "One"), "Edit title");
  desk.flush();
  const id = desk.view.draft!;
  const drafts = new Drafts(store);
  assert.equal(drafts.last()!.title, "One");
  // A second page opens the same draft and changes it
  const other = new Desk(engine, drafts);
  const d = drafts.get(id)!;
  other.open(d.text, { kind: "draft" }, { draft: d.id, rev: d.rev });
  other.edit(put(other.view.doc, "title", "Two"), "Edit title");
  other.flush();
  desk.edit(put(desk.view.doc, "title", "Three"), "Edit title");
  desk.flush();
  assert.notEqual(desk.view.draft, id);
  assert.ok(desk.view.forked);
  assert.deepEqual(drafts.all().map((x) => x.title).sort(), ["Three", "Two"]);
  const full = make(memory(10)).desk;
  full.edit(put(full.view.doc, "title", "X"), "Edit title");
  full.flush();
  assert.equal(full.view.saving, "failed");
  await Promise.all([desk.rest(), other.rest(), full.rest()]);
});
test("a document from a stranger is shown only after the check, and one that cannot run is not shown", async () => {
  const { desk } = make();
  desk.open(TEMPLATES[0].doc, { kind: "link" });
  assert.deepEqual(desk.view.shown.nodes, {});
  await desk.rest();
  assert.ok(desk.view.shown.nodes.ball);
  desk.open('{"stem": 1, "nodes": []}', { kind: "file" });
  assert.equal(desk.view.state, "held");
  desk.open("[1]", { kind: "file" });
  assert.equal(desk.view.state, "held");
});
test("opening a document selects a sensible non-group part near the centre", () => {
  assert.equal(firstSelection(EMPTY), null);
  assert.equal(firstSelection(TEMPLATES[0].doc), "nodes.ball");
  assert.equal(firstSelection(TEMPLATES[1].doc), "nodes.spring");
  assert.equal(firstSelection(TEMPLATES[2].doc), "nodes.resistor");
  const { desk } = make();
  desk.open(TEMPLATES[0].doc, { kind: "template" }, { trust: true });
  assert.equal(desk.view.selected, "nodes.ball");
});
test("a new block with a checker error still shows the scene as far as it compiles, then settles when repaired", async () => {
  const { desk } = make();
  desk.open(EMPTY, { kind: "empty" }, { trust: true });
  await desk.rest();
  const broken = {
    ...TEMPLATES[1].doc,
    params: { ...TEMPLATES[1].doc.params, m: { ...TEMPLATES[1].doc.params!.m, min: 0 } },
  };
  desk.edit(broken, "Build mass on a spring with m.min = 0");
  await desk.rest();
  assert.equal(desk.view.state, "held");
  assert.equal(desk.view.partial, true);
  assert.ok(desk.view.shown.nodes.block);
  assert.ok(desk.view.shown.nodes.spring);
  const fixed = put(desk.view.doc, "params.m.min", 0.5);
  desk.edit(fixed, "Repair m.min");
  await desk.rest();
  assert.equal(desk.view.state, "good");
  assert.equal(desk.view.partial, false);
  // Once a good scene exists, a new error holds the last good scene instead of showing the broken one
  desk.type(desk.view.text.replace('"-k*x/m"', '"k*x/m"'));
  await desk.rest();
  assert.equal(desk.view.state, "held");
  assert.equal(desk.view.partial, false);
  assert.equal(desk.view.shown.states!.v.rate, "-k*x/m");
});
test("a text that waited for room does not write over what another tab saved meanwhile", () => {
  let full = false;
  const inner = memory();
  const store: Store = { ...inner, get length() { return inner.map.size; }, setItem: (k, v) => { if (full) throw new Error("full"); inner.setItem(k, v); } };
  const [a, b] = [new Drafts(store), new Drafts(store)];
  const d = a.save(null, 0, "One", "1");
  full = true;
  const waits = a.save(d.id, d.rev, "Mine", "2");
  assert.ok(waits.held);
  full = false;
  assert.equal(b.save(d.id, d.rev, "Theirs", "3").id, d.id);
  const mine = a.save(d.id, waits.rev, "Mine", "4");
  assert.notEqual(mine.id, d.id);
  assert.deepEqual(a.all().map((x) => x.text).sort(), ["3", "4"]);
});
test("without room a block stays in the page when another one is opened", () => {
  const drafts = new Drafts(memory(10));
  const desk = new Desk(engine, drafts);
  desk.edit(put(desk.view.doc, "title", "Mine"), "Edit title");
  desk.flush();
  const id = desk.view.draft!;
  desk.edit(put(desk.view.doc, "title", "Mine too"), "Edit title");
  desk.open(TEMPLATES[0].doc, { kind: "template" });
  assert.deepEqual(drafts.all().map((d) => [d.id, d.title, d.held]), [[id, "Mine too", true]]);
  const d = drafts.get(id)!;
  desk.open(d.text, { kind: "draft" }, { draft: d.id, rev: d.rev });
  assert.equal(desk.view.saving, "failed");
  drafts.remove(id);
  assert.equal(drafts.all().length, 0);
});
