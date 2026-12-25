import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compileBlock } from "../src/block.ts";
import { project } from "../src/camera.ts";
import { check } from "../src/check.ts";
import { applyPatch } from "../src/patch.ts";
import { Stem } from "../src/stem.ts";
import { mountTips, TIP_WORDS, wayOf } from "../src/tiphands.ts";
import { atLimit, endsOf, guides, nudge, pull, reachOf, tipsOf, valuesOf } from "../src/tip.ts";
import type { StemDoc } from "../src/types.ts";

const doc = {
  stem: 1, id: "pull", title: "Pull", about: "A rope pulls a cart to the side", view: { mode: "2d" },
  params: { F: { label: "Pull", value: 5, min: 1, max: 9, step: 0.5, unit: "N" }, a: { label: "Angle", value: 30, min: 0, max: 90, step: 5, unit: "deg" } },
  vars: { Fx: { expr: "F*cos(a*pi/180)", unit: "N" }, Fy: { expr: "F*sin(a*pi/180)", unit: "N" } },
  nodes: { pull: { type: "arrow", at: [1, 0, 0], vec: ["Fx", "Fy", 0], len: 0.5, drag: { tip: true } } },
} as unknown as StemDoc;
const made = (patch = {}) => new Stem(applyPatch(doc, patch) as StemDoc, { calm: true });
/** Holds the end of the first arrow at a place in the scene, as seen from the camera. */
const to = (s: Stem, x: number, y: number, z = 0) => {
  const tip = tipsOf(s.block)[0];
  s.sim.at(s.t);
  const cam = s.camera(1.6);
  const p = project(cam, x, y, z);
  return pull(tip, reachOf(tip, s.sim), cam, p[0], p[1], valuesOf(tip, s.snap.params));
};
const near = (a: readonly number[], b: readonly number[], by = 1e-6) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < by, `${a} is not ${b}`));

test("the formulas are worked backwards: a length and an angle", () => {
  const s = made();
  assert.deepEqual(tipsOf(s.block)[0].grips.map((g) => g.name).sort(), ["F", "a"]);
  const names = tipsOf(s.block)[0].grips.map((g) => g.name);
  const got = to(s, 1 + 0.5 * 8 * Math.cos(Math.PI / 3), 0.5 * 8 * Math.sin(Math.PI / 3));
  near([got[names.indexOf("F")], got[names.indexOf("a")]], [8, 60]);
  assert.equal(s.snap.params.F, 5, "nothing is set by looking");
});

test("the end stops at the limits, and keeps to the steps", () => {
  const s = made();
  const tip = tipsOf(s.block)[0];
  const at = (n: string) => tip.grips.findIndex((g) => g.name === n);
  const far = to(s, 41, 40 * Math.tan(Math.PI / 6));
  near([far[at("F")], far[at("a")]], [9, 30]);
  assert.deepEqual([atLimit(tip, far)[at("F")], atLimit(tip, far)[at("a")]], [true, false]);
  const below = to(s, 1 + 0.5 * 6, -3);
  assert.equal(below[at("a")], 0);
  const off = to(s, 1 + 0.5 * 6.2 * Math.cos(0.41), 0.5 * 6.2 * Math.sin(0.41));
  near([off[at("F")] * 2 % 1, off[at("a")] % 5], [0, 0]);
});

test("two components, and an arrow in a turned group in space", () => {
  const s = made({ params: { F: { value: 1, min: -4, max: 4, step: null }, a: { value: 1, min: -4, max: 4, step: null, unit: null } }, vars: { Fx: "F", Fy: "a" }, view: { mode: "3d", yaw: -30, pitch: 25 }, nodes: { g: { type: "group", at: [0, 1, 0], rot: [0.4, 0.6, 0] }, pull: { in: "g", vec: ["Fx", 0, "Fy"] } } });
  const tip = tipsOf(s.block)[0];
  const want = reachOf(tip, s.sim)([-2.5, 3]).tip;
  near(to(s, ...want), [-2.5, 3], 1e-4);
});

test("an angle goes on over the end of its range", () => {
  const s = made({ params: { a: { value: 355, min: 0, max: 360 }, F: { hidden: true } } });
  near(to(s, 1 + 2.5 * Math.cos(0.17), 2.5 * Math.sin(0.17)), [10]);
});

test("an arrow that follows from the motion is worked out at the start", () => {
  const s = made({
    states: { vy: { init: "Fy", rate: -1 }, x: { init: 0, rate: "Fx" } }, time: { duration: 4 },
    nodes: { pull: { at: ["x", 0, 0], vec: ["Fx", "vy", 0] } },
  });
  s.seek(2);
  s.sim.at(2);
  const tip = tipsOf(s.block)[0];
  assert.deepEqual([tip.start, tip.moves], [true, true]);
  const ends = reachOf(tip, s.sim)(tip.grips.map((g) => (g.name === "F" ? 4 : 90)));
  near(ends.tail, [0, 0, 0]);
  near(ends.tip, [0, 2, 0]);
});

test("the arrow keys turn and stretch", () => {
  const s = made();
  const tip = tipsOf(s.block)[0];
  const press = (turn: number, stretch: number, steps = 1) => {
    const v = nudge(tip, reachOf(tip, s.sim), s.camera(1.6), valuesOf(tip, s.snap.params), turn, stretch, steps);
    return Object.fromEntries(tip.grips.map((g, i) => [g.name, v[i]]));
  };
  assert.deepEqual(press(1, 0), { F: 5, a: 35 });
  assert.deepEqual(press(-1, 0), { F: 5, a: 25 });
  assert.deepEqual(press(0, 1), { F: 5.5, a: 30 });
  assert.deepEqual(press(0, -1, 5), { F: 2.5, a: 30 });
  s.set({ F: 9, a: 0 });
  s.sim.at(0);
  assert.deepEqual(press(-1, 0), { F: 9, a: 0 }, "it stays at its limits");
  assert.deepEqual(press(0, 1), { F: 9, a: 0 });
});

test("with two angles the keys have one angle each, and are never stuck between the limits", () => {
  const s = new Stem(JSON.parse(readFileSync(new URL("../../../blocks/json/vector-dot-projection-3d.json", import.meta.url), "utf8")), { calm: true });
  const [tip] = tipsOf(s.block);
  const [side, up] = ["side", "up"].map((n) => tip.grips.findIndex((g) => g.name === n));
  for (const u of [10, 40, 70]) for (const v of [30, 60, 100]) {
    s.set({ side: v, up: u });
    s.sim.at(0);
    const now = valuesOf(tip, s.snap.params);
    const press = (turn: number, stretch: number) => nudge(tip, reachOf(tip, s.sim), s.camera(1.6), now, turn, stretch);
    assert.deepEqual([press(0, 1)[up], press(0, -1)[up]], [u + 5, u - 5]);
    assert.deepEqual([press(1, 0)[side], press(-1, 0)[side]].sort((a, b) => a - b), [v - 5, v + 5]);
  }
});

test("the ways of the end run from limit to limit", () => {
  const s = made();
  const tip = tipsOf(s.block)[0];
  const all = guides(tip, reachOf(tip, s.sim), valuesOf(tip, s.snap.params), s.theme);
  assert.deepEqual(all.map((i) => i.t), ["mesh", "line", "line"]);
});

test("direction in words", () => {
  assert.equal(wayOf([1, 1, 0], TIP_WORDS), "right and up, 45° above level");
  assert.equal(wayOf([-1, 0, 0], TIP_WORDS), "left");
  assert.equal(wayOf([0, -2, 0], TIP_WORDS), "down");
  assert.equal(wayOf([0, 0, 0], TIP_WORDS), "");
});

test("the checker says why an arrow cannot be dragged", () => {
  const issues = (patch: object) => check(applyPatch(doc, patch as never)).issues.filter((i) => i.path.startsWith("nodes.pull.drag")).map((i) => `${i.level}: ${i.message}`).join("\n");
  assert.equal(issues({}), "");
  const third = { params: { k: { label: "k", value: 1, min: 1, max: 2 } }, vars: { Fx: "k*F*cos(a*pi/180)" } };
  assert.match(issues(third), /3 parameters are behind it/);
  assert.equal(issues({ ...third, nodes: { pull: { drag: { tip: ["F", "a"] } } } }), "");
  assert.match(issues({ nodes: { pull: { vec: [1, 2, 0] } } }), /no control with/);
  assert.match(issues({ nodes: { pull: { vec: ["F", "a", 0], drag: { tip: ["F", "b"] } } } }), /"b" is not a parameter/);
  assert.match(issues({ nodes: { pull: { vec: ["F", 0, 0], drag: { tip: ["a"] } } } }), /"a" is not in its/);
  assert.match(issues({ nodes: { pull: { vec: ["F + a", 0, 0] } } }), /both move its end along the same line/);
  assert.match(issues({ nodes: { pull: { vec: ["F", "0*a", 0] } } }), /"a" does not move its end/);
  assert.match(issues({ nodes: { pull: { repeat: { i: 3 } } } }), /it is repeated/);
  assert.match(issues({ nodes: { pull: { show: "F > 100" } } }), /warning: .*not in the picture/);
  assert.match(issues({ nodes: { pull: { drag: { tip: null, along: "x" } } } }), /needs the parameter it changes/);
  assert.match(issues({ nodes: { pull: { type: "sphere", r: 1, vec: null, len: null } } }), /Only an arrow has a tip/);
});

test("in the blocks that use it, the arrow comes back to where it was held", () => {
  for (const id of ["projectile-independence", "vector-dot-projection-3d", "rotating-field", "least-squares-orthogonal-projection"]) {
    const b = compileBlock(JSON.parse(readFileSync(new URL(`../../../blocks/json/${id}.json`, import.meta.url), "utf8")));
    const s = new Stem(b.doc, { calm: true });
    s.seek(0);
    s.sim.at(0);
    const [tip] = tipsOf(s.block);
    assert.ok(tip, id);
    const want = tip.grips.map((g) => g.lo + Math.round((0.4 * (g.hi - g.lo)) / g.p.step!) * g.p.step!);
    const reach = reachOf(tip, s.sim);
    const cam = s.camera(1.6);
    const q = project(cam, ...reach(want).tip);
    const got = pull(tip, reach, cam, q[0], q[1], valuesOf(tip, s.snap.params));
    s.set(Object.fromEntries(tip.grips.map((g, i) => [g.name, got[i]])));
    s.sim.at(0);
    const p = project(cam, ...endsOf(tip.node, s.sim.e).tip);
    assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.01, `${id}: ${got} for ${want}`);
  }
});

test("while an arrow is held the camera stays, and the path ahead follows at once", () => {
  const s = new Stem(JSON.parse(readFileSync(new URL("../../../blocks/json/projectile-independence.json", import.meta.url), "utf8")), { calm: true });
  const path = () => {
    s.sim.at(s.t);
    return s.items().filter((i) => i.t === "line" && i.node === "arc").map((i) => (i.t === "line" ? i.p.at(-3) : 0))[0]!;
  };
  s.show(true);
  s.seek(0);
  const [was, wide] = [path(), s.camera(1.6).width];
  s.grip(true);
  s.set({ v0: 24 });
  for (let i = 0; i < 80; i++) s.step(0.02);
  assert.equal(s.camera(1.6).width, wide);
  assert.ok(path() > was * 1.5);
  s.grip(false);
  s.show(false);
});

test("while time runs, the hold of an arrow says a new setting, and nothing of the motion", () => {
  type El = { attrs: Record<string, string>; kids: El[]; writes: number };
  const made_: El[] = [];
  const el = (): El => {
    const e = { attrs: {} as Record<string, string>, kids: [] as El[], writes: 0, dataset: {}, style: {}, hidden: false, isConnected: true, offsetWidth: 0, offsetHeight: 0, textContent: "", addEventListener() {}, toggleAttribute() {}, remove() {}, append(...k: El[]) { e.kids.push(...k); }, setAttribute(k: string, v: string) { e.attrs[k] = v; if (k === "aria-valuetext") e.writes++; } };
    made_.push(e);
    return e;
  };
  const was = globalThis.document;
  Object.assign(globalThis, { document: { createElement: el } });
  try {
    // The force has a setting, and turns with time by itself
    const s = made({ time: { duration: 4 }, vars: { Fy: { expr: "F*sin(a*pi/180)*(1 + t)" } } });
    const hands = mountTips(s, el() as unknown as HTMLElement);
    const draw = () => (s.sim.at(s.t), hands.draw(s.camera(1.6), [400, 250], (p) => [100 + p[0], 100 - p[1]]));
    draw();
    const hold = made_.find((e) => e.attrs.role === "slider")!;
    assert.match(hold.attrs["aria-valuetext"], /Pull 5.N/);
    s.snap.playing = true;
    s.seek(1);
    s.snap.playing = true;
    const before = hold.writes;
    draw();
    assert.equal(hold.writes, before, "the motion alone is not said");
    s.set({ F: 8 }, 0);
    s.snap.playing = true;
    draw();
    assert.match(hold.attrs["aria-valuetext"], /Pull 8.N/);
    s.set({ a: 60 }, 0);
    s.snap.playing = true;
    draw();
    assert.match(hold.attrs["aria-valuetext"], /Angle 60/);
    assert.equal(hold.writes, before + 2);
  } finally {
    Object.assign(globalThis, { document: was });
  }
});
