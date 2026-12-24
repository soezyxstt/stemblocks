import assert from "node:assert/strict";
import { test } from "node:test";
import { Stem } from "../src/stem.ts";
import { plain } from "../src/text.ts";
import type { StemDoc } from "../src/types.ts";

const doc = (id: string, name: string, v: number): StemDoc =>
  ({ stem: 1, id, title: id, about: id, params: { a: { label: "a", value: v, min: 0, max: 100 } }, nodes: { [name]: { type: "label", at: [0, 0, 0], text: "{a:3}" }, [`${name}Box`]: { type: "box", size: [1, 1, 1] } } }) as unknown as StemDoc;

test("words that fade away keep the numbers of their own model", () => {
  const s = new Stem(doc("one", "x", 42));
  s.show(true);
  s.step(0.01);
  assert.ok(s.replace(doc("two", "y", 7)).ok);
  s.step(0.05);
  const words = s.items().flatMap((i) => (i.t === "label" ? [`${i.node} ${plain(i.text, i.values ?? s.env)}`] : []));
  assert.deepEqual(words.sort(), ["x 42.0", "y 7.00"]);
  s.show(false);
});

test("a quick walk through many blocks does not pile them up", () => {
  const s = new Stem(doc("b0", "n0", 1));
  s.show(true);
  for (let i = 1; i < 12; i++) {
    s.replace(doc(`b${i}`, `n${i}`, i));
    s.step(0.12);
  }
  assert.ok(new Set(s.items().map((i) => i.node)).size <= 10, `${s.items().length} items`);
  for (let i = 0; i < 20; i++) s.step(0.1);
  assert.equal(new Set(s.items().map((i) => i.node)).size, 2);
  s.show(false);
});

test("glass stays where it is while something else changes", () => {
  const s = new Stem({ stem: 1, id: "g", title: "g", about: "g", nodes: { a: { type: "box", size: [1, 1, 1], material: "glass" }, b: { type: "box", size: [2, 1, 1] } } } as unknown as StemDoc);
  s.show(true);
  const alpha = () => s.items().flatMap((i) => (i.t === "mesh" && i.node === "a" ? [i.c[3]] : [])).reduce((x, y) => x + y, 0);
  const was = alpha();
  s.patch({ nodes: { b: { size: [3, 1, 1] } } });
  for (let i = 0; i < 5; i++) {
    s.step(0.1);
    assert.ok(Math.abs(alpha() - was) < 1e-6, `${alpha()} is not ${was}`);
  }
  s.show(false);
});
