import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { openOf, rimOf, tabsOf, valueFor } from "../src/cuttab.ts";
import { applyPatch, type Patch } from "../src/patch.ts";
import { Stem } from "../src/stem.ts";
import type { MeshItem } from "../src/scene.ts";
import type { StemDoc } from "../src/types.ts";

const doc = {
  stem: 1, id: "tube", title: "Tube", about: "A tube that can be cut open",
  params: { open: { label: "Cut", value: 0.5, min: 0, max: 1, step: 0.01 } },
  nodes: { tube: { type: "cylinder", axis: "x", h: 6, r: 1, inner: 0.8, cut: { at: [0, 0, 0], normal: [0, 0, -1], amount: "open", drag: true } } },
} as unknown as StemDoc;
const made = (patch = {}) => new Stem(applyPatch(doc, patch) as StemDoc, { calm: true });
const near = (a: number, b: number, by = 0.02) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);
const rim = (s: Stem) => {
  const [tab] = tabsOf(s.block);
  const open = openOf(tab, s.sim)(s.snap.params.open);
  return rimOf(tab, s.items(), s.sim, 0, open, [1, 0, 0])!;
};

test("the tab stands on the rim, at the plane that the picture shows", () => {
  const s = made();
  for (const open of [0.25, 0.5, 0.75]) {
    s.set({ open });
    const r = rim(s);
    const { a } = (s.items().find((i) => i.t === "mesh") as MeshItem).cut!;
    near(a[0] * r.at[0] + a[1] * r.at[1] + a[2] * r.at[2] + a[3], 0, 1e-6);
    near(r.at[1], 1);
    near(r.at[0], 0);
  }
  s.set({ open: 0 });
  near(rim(s).at[2], 1);
  s.set({ open: 1 });
  near(rim(s).at[2], 0);
});

test("a tube that is hidden has no tab", () => {
  const s = made({ nodes: { tube: { show: 0 } } });
  assert.equal(rim(s), null);
});

test("the parameter follows the plane, in its steps and inside its limits", () => {
  const s = made();
  const [tab] = tabsOf(s.block);
  const open = openOf(tab, s.sim);
  assert.equal(valueFor(tab, open, 0.314, 0.5), 0.31);
  assert.equal(valueFor(tab, open, 4, 0.5), 1);
  assert.equal(valueFor(tab, open, -4, 0.5), 0);
  assert.equal(s.snap.params.open, 0.5, "nothing moves by asking");
});

test("where part of the way does nothing, the value stays as close as it can", () => {
  const s = made({ nodes: { tube: { cut: { amount: "min(1, 2*open)" } } } });
  const [tab] = tabsOf(s.block);
  const open = openOf(tab, s.sim);
  assert.equal(valueFor(tab, open, 0.5, 0.9), 0.25);
  assert.equal(valueFor(tab, open, 1, 0.9), 0.9);
  assert.equal(valueFor(tab, open, 1, 0.2), 0.5);
});

test("the checker says why a cut cannot be pulled", () => {
  const says = (patch: Patch) => check(applyPatch(doc, patch) as StemDoc).issues.filter((i) => i.level === "error").map((i) => i.message).join("; ");
  assert.equal(says({}), "");
  assert.match(says({ nodes: { tube: { cut: { wedge: "pi/2", normal: null } } } }), /a wedge opens by an angle/);
  assert.match(says({ nodes: { tube: { cut: { amount: null } } } }), /no `amount`/);
  assert.match(says({ time: { duration: 2 }, nodes: { tube: { cut: { amount: "open*t/2" } } } }), /follows from the motion/);
  assert.match(says({ params: { more: { label: "More", value: 1, min: 0, max: 1 } }, nodes: { tube: { cut: { amount: "open*more" } } } }), /2 parameters/);
  assert.match(says({ params: { open: { hidden: true } } }), /no control with `min` and `max`/);
});

test("the blocks that use it can be pulled from closed to open", () => {
  for (const [id, n] of [["heat-exchanger", 2], ["slider-crank", 1]] as const) {
    const s = new Stem(JSON.parse(readFileSync(new URL(`../../../blocks/json/${id}.json`, import.meta.url), "utf8")), { calm: true });
    assert.equal(tabsOf(s.block).length, n);
    for (const tab of tabsOf(s.block)) {
      const open = openOf(tab, s.sim);
      assert.equal(open(tab.grip.lo), 0);
      assert.equal(open(tab.grip.hi), 1);
    }
  }
});
