import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { project } from "../src/camera.ts";
import { check } from "../src/check.ts";
import { framesOf } from "../src/frame.ts";
import { bandOf, leadsOf, roundOf, wordAt, type LoupeItem } from "../src/loupe.ts";
import { nearestTo, onward, ringsOf, spotOf } from "../src/loupehands.ts";
import { applyPatch, type Patch } from "../src/patch.ts";
import { toPixels } from "../src/raster.ts";
import type { LabelItem } from "../src/scene.ts";
import { Stem } from "../src/stem.ts";
import { toSvg } from "../src/svg.ts";
import type { StemDoc } from "../src/types.ts";

const doc = {
  stem: 1, id: "rod", title: "Rod", about: "A rod with a lens that shows what is inside", view: { mode: "2d", modes: ["2d", "3d"] },
  params: { x: { label: "Spot", value: 1, min: -2, max: 2, step: 0.1 } },
  nodes: {
    rod: { type: "box", size: [5, 0.3, 0.3], material: "steel" },
    lens: { type: "group", magnify: { on: ["x", 0, 0], r: 0.2, at: [0, 2, 0], size: 0.9, label: "Inside", drag: "x" } },
    dot: { type: "sphere", in: "lens", r: "0.3 + 0.1*x", tone: "hot", label: "Atom" },
  },
} as unknown as StemDoc;
const made = (patch: Patch = {}) => new Stem(applyPatch(doc, patch) as StemDoc, { calm: true });
const lens = (s: Stem) => {
  s.sim.at(s.t);
  return s.items().find((i): i is LoupeItem => i.t === "loupe")!;
};
const near = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);

test("what is in a lens is drawn only there", () => {
  const s = made();
  const items = s.items();
  assert.ok(!items.some((i) => i.t === "mesh" && i.node === "dot"));
  assert.deepEqual(lens(s).items.map((i) => [i.t, i.node]), [["mesh", "dot"], ["line", "dot"]], "the dot and its edge");
  assert.equal(made({ nodes: { lens: null, dot: null } }).items().filter((i) => i.t === "loupe").length, 0);
});

test("the two lines touch both circles, and there are none when one covers the other", () => {
  const q = { x: 0.7, y: 0.3, r: 0.15, on: { x: 0.2, y: 0.6, r: 0.03 }, ahead: true };
  const ls = leadsOf(q);
  assert.equal(ls.length, 2);
  for (const [a, b, c, d] of ls) {
    near(Math.hypot(a - 0.2, b - 0.6), 0.03);
    near(Math.hypot(c - 0.7, d - 0.3), 0.15);
    near((c - a) * (a - 0.2) + (d - b) * (b - 0.6), 0);
    near((c - a) * (c - 0.7) + (d - b) * (d - 0.3), 0);
  }
  assert.equal(leadsOf({ ...q, on: { x: 0.7, y: 0.32, r: 0.03 } }).length, 0);
});

test("the round picture lies in the frame from every side, and its words belong to it", () => {
  for (const mode of ["2d", "3d"] as const) {
    const s = made();
    s.look(mode);
    const cam = s.camera();
    const q = roundOf(lens(s), cam);
    assert.ok(q.x - q.r > -0.01 && q.x + q.r < 1.01 && q.y - q.r > -0.01 && q.y + q.r < 1 / cam.aspect + 0.01, mode);
    const word = (id: string) => {
      const p = project(cam, ...wordAt(s.items().find((i): i is LabelItem => i.t === "label" && i.node === id)!, cam));
      return [p[0], p[1] / cam.aspect];
    };
    const [x, y] = word("dot");
    assert.ok(Math.hypot(x - q.x, y - q.y) < q.r, "the name of the atom stands in the circle");
    near(word("lens")[1], q.y - q.r, 1e-6);
  }
});

test("with below false it stays beside the object on a phone, and the picture gets no band", () => {
  const s = made({ nodes: { lens: { magnify: { below: false } } } } as Patch);
  s.fit(360);
  const q = roundOf(lens(s), s.camera());
  assert.equal(bandOf(s.block.doc), 0);
  assert.equal(lens(s).below, undefined);
  assert.ok(q.y + q.r < q.on.y, "above the rod, where the document has it");
});
test("on a phone it stands below the scene, larger, and the scene keeps its frame", () => {
  const s = made();
  const wide = roundOf(lens(s), s.camera()).r;
  s.fit(360);
  const cam = s.camera();
  const q = roundOf(lens(s), cam);
  assert.ok(q.r > wide);
  assert.ok(q.y - q.r > 1 / cam.aspect - bandOf(s.block.doc) && q.y + q.r < 1 / cam.aspect);
  near(q.x, 0.5);
  assert.ok(q.on.y < 1 / cam.aspect - bandOf(s.block.doc), "the ring is still in the scene");
  assert.ok(framesOf(s.block, false, {}, true)["2d"].width < framesOf(s.block)["2d"].width, "the lens asks for no room in the scene there");
});

test("the ring follows a hand along the object, in steps and inside the limits", () => {
  const s = made();
  const [ring] = ringsOf(s.block);
  const cam = s.camera();
  const spot = spotOf(ring, s.sim);
  const at = (x: number, y = 0) => project(cam, x, y, 0);
  for (const [x, want] of [[0.52, 0.5], [-1.29, -1.3], [9, 2], [-9, -2]]) near(nearestTo(ring, spot, cam, at(x, 0.7)[0], at(x, 0.7)[1]), want, 1e-9);
  assert.equal(s.snap.params.x, 1, "nothing moves by asking");
});

test("with options the ring goes from one spot to the next", () => {
  const s = made({ params: { x: { min: null, max: null, step: null, options: [{ value: 1, label: "Right" }, { value: -2, label: "Left" }, { value: 0, label: "Middle" }] } } } as Patch);
  const [ring] = ringsOf(s.block);
  const [cam, spot] = [s.camera(), spotOf(ring, s.sim)];
  for (const [x, want] of [[-1.9, -2], [-0.8, 0], [0.7, 1], [9, 1]]) assert.equal(nearestTo(ring, spot, cam, ...(project(cam, x, 0, 0).slice(0, 2) as [number, number])), want);
  assert.deepEqual([[0, 1], [0, -1], [1, 1], [-2, -1]].map(([v, by]) => onward(ring.grip, v, by, false)), [1, -2, 1, -2]);
  assert.deepEqual(check(s.snap.doc).issues.filter((i) => i.level === "error"), []);
});

test("every painter draws it", () => {
  const s = made();
  const [items, cam] = [s.items(), s.camera()];
  assert.match(toSvg(items, cam, { width: 600, env: s.env }), /clip-path="url\(#l\d+\)"/);
  const p = toPixels(items, cam, { width: 300, theme: s.theme, background: "#ffffff" });
  const q = roundOf(lens(s), cam);
  const i = (Math.round(q.y * 300) * 300 + Math.round(q.x * 300)) * 4;
  assert.ok(p.data[i] > p.data[i + 2] + 40, "the hot atom is in the middle");
});

test("the checker finds a lens that is misplaced, idle or wrongly built", () => {
  const says = (patch: Patch) => check(applyPatch(doc, patch) as StemDoc).issues.filter((i) => i.path?.startsWith("nodes.lens") || i.path?.startsWith("nodes.dot")).map((i) => i.message).join("; ");
  const at = (magnify: object): Patch => ({ nodes: { lens: { magnify } } }) as Patch;
  assert.equal(says({}), "");
  assert.match(says({ view: { center: [0, 0, 0], width: 5 } }), /leaves the frame/);
  assert.match(says(at({ at: [1.5, 0.2, 0] })), /covers its own spot.*hides \d+% of "rod"/);
  assert.match(says({ nodes: { dot: { r: 0.3 } } }), /never changes/);
  assert.match(says({ params: { k: { label: "Size", value: 1, min: 0, max: 2 } }, nodes: { dot: { r: "0.1 + 0.2*k" } }, story: [{ id: "a", title: "A", say: "Small now.", set: { k: 0.2 } }] } as Patch), /same wherever its ring goes/);
  assert.match(says(at({ size: 0.2 })), /Below a sixth|only \d+%/);
  assert.match(says({ nodes: { lens: { repeat: { i: 2 } } } }), /cannot be repeated/);
  assert.match(says({ nodes: { g: { type: "group" }, lens: { in: "g" } } }), /cannot be in a group/);
  assert.match(says(at({ drag: "y" })), /"y" is not a parameter/);
  assert.match(says({ params: { x: { max: null, hidden: true } } }), /no `min` and `max`/);
  assert.match(says({ nodes: { dot: null } }), /shows nothing/);
});

const block = (id: string) => new Stem(JSON.parse(readFileSync(new URL(`../../../blocks/json/${id}.json`, import.meta.url), "utf8")) as StemDoc, { calm: true });
test("the fibres in the lens of the plank are as long as the moment there says", () => {
  const s = block("beam-deflection");
  const rows = (look: number) => {
    s.set({ look, a: 2, h: 0.04 });
    s.seek(8);
    const m = lens(s).items.find((i) => i.t === "mesh")!;
    assert.ok(m.t === "mesh");
    // The same piece in the lowest, the middle and the highest layer
    return [0, 4, 8].map((j) => Math.hypot(m.m[(j * 8 + 3) * 16], m.m[(j * 8 + 3) * 16 + 1]) + 0.03);
  };
  const [low, mid, high] = rows(2);
  assert.ok(low > mid * 1.1 && high < mid * 0.9, `${low} ${mid} ${high}`);
  near(mid, 0.4, 1e-3);
  const eps = s.sim.e[s.block.program.vars.find((v) => v.name === "eps")!.slot];
  near(low / mid - 1, 60 * eps * (8 / 9), 2e-3);
  const [a, , c] = rows(0.1);
  near(a, c, 0.03);
});
test("two electrons stay behind for each zinc atom that leaves", () => {
  const s = block("galvanic-cell");
  s.seek(5);
  const n = (id: string) => lens(s).items.reduce((q, i) => q + (i.node === id && i.t === "mesh" ? i.n : 0), 0);
  assert.equal(n("zinc") + Math.floor(s.sim.e[s.block.program.vars.find((v) => v.name === "gone")!.slot]) + 1, 20);
  assert.ok(n("left") > 0);
  assert.equal(n("stay") % 2, 0);
  s.set({ bridge: 0 });
  s.seek(9);
  const was = n("zinc");
  s.seek(12);
  assert.equal(n("zinc"), was, "without the bridge no more atoms leave");
});
