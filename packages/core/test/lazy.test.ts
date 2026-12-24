import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const doc = JSON.parse(readFileSync(new URL("../../../blocks/json/slider-crank.json", import.meta.url), "utf8")) as StemDoc;
const seen = (s: Stem) => JSON.stringify([s.snap, s.t, s.pose, s.camera(), [...s.env], s.items()]);

test("a lazy block waits with the model and the camera until somebody looks", () => {
  const s = new Stem(doc, { lazy: true });
  assert.equal(s.id, "slider-crank");
  assert.ok(s.duration > 0);
  s.seek(0.1);
  s.select("rod");
  s.cite();
  assert.equal(s.started, false);
  assert.ok(Number.isFinite(s.sim.get("x")));
  assert.equal(s.started, true);
});

const ways: Record<string, (s: Stem) => unknown> = {
  nothing: () => {},
  "a moment": (s) => s.seek(0.1),
  settings: (s) => s.set({ l: 0.24 }),
  "another view": (s) => s.look("2d"),
  "taken apart": (s) => s.explode(1),
  "a beat": (s) => s.goto(doc.story![2].id),
  "a link": (s) => s.go("stem:slider-crank?t=0.2&l=0.2&view=2d&sel=rod"),
  "an edit": (s) => s.patch({ params: { l: { value: 0.22 } } }),
};
for (const [name, act] of Object.entries(ways)) test(`a lazy block shows the same after ${name}`, () => {
  const [a, b] = [new Stem(doc), new Stem(doc, { lazy: true })];
  act(a);
  act(b);
  for (const s of [a, b]) s.sim.at(s.t);
  assert.equal(seen(b), seen(a));
});
