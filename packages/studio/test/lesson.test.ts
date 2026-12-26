import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { StemDoc } from "@stemblocks/core";
import type { Host } from "../src/host/host.ts";
import type { Store } from "../src/model/drafts.ts";
import { fileOf, isLesson, itemsOf, Lessons, MOST, readLesson, saysLesson, writeLesson, type Lesson } from "../src/model/lesson.ts";
import { TEMPLATES } from "../src/model/templates.ts";
import { atEnd, first, keyParams, last, next, previous, start, stepsOf, type Place } from "../src/teach/steps.ts";

function memory(room = Infinity): Store & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map, get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null, getItem: (k) => map.get(k) ?? null, removeItem: (k) => void map.delete(k),
    setItem: (k, v) => { if (v.length > room) throw new Error("full"); map.set(k, v); },
  };
}
const doc = TEMPLATES[0].doc;
const lesson = (): Lesson => ({ format: "stemblocks-lesson", version: 1, id: "abc", title: "Waves", items: [{ key: "a", title: "One", note: "Ask first", block: "gyroscope" }, { key: "b", title: "Two", doc }] });
const bad = (change: (l: any) => void) => {
  const l = structuredClone(lesson());
  change(l);
  return JSON.stringify(l);
};

test("a lesson goes into a file and comes out the same, under a new id", () => {
  const { id, ...back } = readLesson(writeLesson(lesson()));
  const { id: was, ...own } = lesson();
  assert.deepEqual(back, own);
  assert.notEqual(id, was);
  assert.match(id, /^[\w-]+$/);
});
test("a file from a stranger is refused in plain words", () => {
  const cases: [string, RegExp][] = [
    ["", /cannot be read/], ["{", /cannot be read/], ["[]", /not a StemBlocks lesson/], [JSON.stringify(doc), /not a StemBlocks lesson/],
    [bad((l) => (l.version = 2)), /newer version/], [bad((l) => (l.items = {})), /damaged/], [bad((l) => (l.title = 4)), /damaged/],
    [bad((l) => (l.items[1].key = "a")), /Block 2 .*damaged/], [bad((l) => (l.items[0].doc = doc)), /Block 1 .*damaged/], [bad((l) => delete l.items[0].block), /Block 1 .*damaged/],
    [bad((l) => (l.items[0].block = "../secret")), /name that cannot be read/], [bad((l) => (l.items[1].doc = { id: "x" })), /cannot be shown/],
    [bad((l) => (l.items[0].note = "x".repeat(MOST.note + 1))), /note that is too long/], [bad((l) => (l.title = "x".repeat(MOST.title + 1))), /title .* too long/],
    [bad((l) => (l.items = Array.from({ length: MOST.items + 1 }, (_, i) => ({ key: `k${i}`, title: "", block: "a" })))), /61 blocks/],
    [bad((l) => (l.items[1].doc.about = "x".repeat(600_000))), /Block 2 .*too large/], [" ".repeat(MOST.file + 1), /8 MB/],
  ];
  for (const [text, why] of cases) assert.throws(() => readLesson(text), why, text.slice(0, 80));
});
test("a block that only talks about lessons is not a lesson", () => {
  assert.ok(saysLesson(writeLesson(lesson())));
  assert.ok(!saysLesson(JSON.stringify({ ...doc, title: "stemblocks-lesson" })));
  assert.ok(!saysLesson('{"format": "stemblocks-lesson"'));
});
test("only known fields come out of a file", () => {
  const l = readLesson(bad((x) => { x.script = "x"; x.items[0].onclick = "y"; }));
  assert.deepEqual([Object.keys(l).sort(), Object.keys(l.items[0]).sort()], [["format", "id", "items", "title", "version"], ["block", "key", "note", "title"]]);
});
test("lessons are kept, listed with the newest first, and removed", async () => {
  const store = memory();
  store.map.set("stemblocks-studio:draft:x", "{}");
  store.map.set("stemblocks-studio:lesson:broken", "{");
  const all = new Lessons(store);
  let heard = 0;
  const off = all.subscribe(() => heard++);
  const a = all.create("First");
  await new Promise((f) => setTimeout(f, 3));
  assert.equal(all.save({ ...lesson(), id: "second" }), true);
  assert.deepEqual(all.all().map((l) => l.title), ["Waves", "First"]);
  assert.deepEqual(new Lessons(store).get("second")!.items, lesson().items);
  assert.ok(isLesson(all.get(a.id)));
  all.remove(a.id);
  assert.equal(all.get(a.id), null);
  assert.equal(heard, 3);
  off();
});
test("a full or missing storage loses nothing while the page is open", () => {
  for (const store of [memory(200), null]) {
    const all = new Lessons(store);
    assert.equal(all.save(lesson()), false);
    assert.deepEqual(all.get("abc"), lesson());
    assert.equal(all.all().length, 1);
    all.remove("abc");
    assert.equal(all.all().length, 0);
  }
});
test("a file gets a name that every disk takes", () => {
  assert.deepEqual(["Waves: 1/2", "  ", "..", "a".repeat(200)].map((title) => fileOf({ title }).length < 95 && fileOf({ title })), ["Waves 1 2.stemlesson", "Lesson.stemlesson", "Lesson.stemlesson", `${"a".repeat(80)}.stemlesson`]);
});
test("items to teach load a block when it is its turn, and keep a copy as it is", async () => {
  const asked: string[] = [];
  const items = itemsOf(lesson(), { block: async (id: string) => (asked.push(id), doc) } as unknown as Host);
  assert.deepEqual([items.map((x) => [x.id, x.title, x.note]), asked], [[["a", "One", "Ask first"], ["b", "Two", undefined]], []]);
  assert.equal(await (items[0].doc as () => Promise<StemDoc>)(), doc);
  assert.deepEqual([asked, items[1].doc], [["gyroscope"], doc]);
});

const block = (id: string): StemDoc => JSON.parse(readFileSync(new URL(`../../../blocks/json/${id}.json`, import.meta.url), "utf8"));
const docs = [block("gyroscope"), block("dijkstra"), doc, block("beam-deflection")];
const counts = docs.map((d) => stepsOf(d).length);
test("next goes through every step of every model once, and stops at the end", () => {
  assert.deepEqual(counts, [7, 4, 1, 4]);
  const way: Place[] = [first()];
  while (!atEnd(way.at(-1)!, counts)) way.push(next(way.at(-1)!, counts));
  assert.equal(way.length, 7 + 4 + 1 + 4 + 1);
  assert.deepEqual([way[6], way[7], way[11], way.at(-1)], [{ item: 0, step: 6 }, { item: 1, step: 0 }, { item: 2, step: 0 }, { item: 4, step: 0 }]);
  assert.deepEqual(next(way.at(-1)!, counts), way.at(-1));
  // And the same way back
  const back = [way.at(-1)!];
  while (back.at(-1)!.item || back.at(-1)!.step) back.push(previous(back.at(-1)!, counts));
  assert.deepEqual(back.reverse(), way);
  assert.deepEqual(previous(first(), counts), first());
});
test("start and last stay inside the lesson, also before a model is loaded", () => {
  assert.deepEqual([start(undefined, counts), start(2, counts), start(99, counts), start(-3, counts)], [0, 2, 3, 0].map((item) => ({ item, step: 0 })));
  assert.deepEqual(last(counts), { item: 3, step: 3 });
  const some = [7, null, 1];
  const back = previous({ item: 2, step: 0 }, some);
  assert.deepEqual(back, { item: 1, step: -1 });
  assert.deepEqual(previous(back, [7, 4, 1]), { item: 1, step: 2 });
  assert.deepEqual(next({ item: 1, step: 0 }, some), { item: 2, step: 0 });
  assert.ok(atEnd(start(0, []), []));
});
test("the controls of a step are the ones that it shows or sets", () => {
  assert.deepEqual(keyParams(docs[1], ["jam"], 2), ["jam", "bridge"]);
  assert.deepEqual(keyParams(doc, [], 0), ["L", "a0"]);
  assert.deepEqual(keyParams(docs[3], ["a"], 2), ["a"]);
});
