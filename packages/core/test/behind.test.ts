import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { overLight } from "../src/behind.ts";
import { dark, hex, light } from "../src/look.ts";
import { aim } from "../src/render.ts";
import { Stem } from "../src/stem.ts";
import { toSvg } from "../src/svg.ts";
import type { StemDoc } from "../src/types.ts";

const scene = (material: string, opacity = 1): Stem => {
  const doc = {
    stem: 1, id: "plate", title: "A plate", about: "A name before a plate.", time: { duration: 1 }, view: { mode: "2d" },
    nodes: { plate: { type: "box", size: [4, 2, 0.1], material, opacity }, pull: { type: "label", at: [0, 0, 0.2], text: "Pull", tone: "force" }, far: { type: "label", at: [4, 0, 0], text: "Far", tone: "force" } },
  } as unknown as StemDoc;
  const s = new Stem(doc, { calm: true });
  s.theme = dark;
  return s;
};
const over = (s: Stem) => {
  const items = s.items(true);
  return Object.fromEntries(items.flatMap((i) => (i.t === "label" ? [[i.node, overLight(items, s.camera(), i, 800, 400, 30)]] : [])));
};

test("a name knows whether something light lies behind it", () => {
  assert.deepEqual(over(scene("white")), { pull: true, far: false });
  assert.deepEqual(over(scene("rubber")), { pull: false, far: false });
  assert.deepEqual(over(scene("white", 0.1)), { pull: false, far: false }, "a thin veil leaves the page dark");
});

test("on a dark page a name over a light map has the ink of a light page", () => {
  const doc = JSON.parse(readFileSync(new URL("../../../blocks/json/cylinder-flow.json", import.meta.url), "utf8")) as StemDoc;
  const s = new Stem(doc, { calm: true });
  aim(s, { beat: doc.story!.at(-1)!.id, dark: true });
  s.sim.at(s.t);
  const svg = (theme: typeof dark) => toSvg(s.items(true), s.camera(), { env: s.env, theme, width: 700 }).match(/fill="(#\w+)"[^>]*>Lifts/)?.[1];
  assert.equal(svg(dark), hex(light.tones.force));
});
