import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, type Block } from "../src/block.ts";
import { light } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { SceneRunner, type Item, type MeshItem } from "../src/scene.ts";
import { NODES } from "../src/spec.ts";
import { vocabOf } from "../src/vocabularies.ts";
import { DEMOS, demoOf } from "../../../apps/site/src/elements/demos.ts";

/**
 * Types of a vocabulary whose solid shapes, or some of them, turn into a drawing by themselves: an even colour and an
 * edge. A new one here is worth a thought. Is there a standard symbol? Then draw that. See AGENTS.md, "Every element has a 2D look".
 */
const BY_ITSELF: string[] = [
  "axes", "bars", "blood", "bucket", "bulb", "crowd", "ghosts", "grains", "ions", "jet", "livingCell", "neuron", "particles", "person", "phasor", "pile", "piston", "point", "probe",
  "springFit", "tracer", "vehicle", "wheel",
];

/** What the demo of a type shows of it, half a second into the run */
const seen = new Map<string, ReturnType<typeof draw>>();
const looks = (type: string) => {
  let l = seen.get(type);
  if (!l) seen.set(type, (l = draw(type)));
  return l;
};
const draw = (type: string) => {
  const b = compileBlock(demoOf(type)!) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), [], type);
  const sim = new Sim(b.program);
  if (b.doc.time) sim.at(0.5);
  const run = (flat: number) => {
    // A runner of its own each time, because one keeps its buffers
    return new SceneRunner(b.scene, sim).items({ theme: light, width: 4, flat }).filter((i) => b.scene.byId.get(i.node)?.type === type);
  };
  return { solid: run(0), drawn: run(1), run };
};
const types = Object.keys(NODES).filter((t) => t !== "group");
const meshes = (items: Item[]) => items.filter((i): i is MeshItem => i.t === "mesh");

test("every element has a demo, which shows both looks", () => {
  assert.deepEqual(types.filter((t) => !DEMOS[t]), [], "add a demo in apps/site/src/elements/demos.ts");
});
test("every element is a drawing in 2D, without light and shade, and the ones without a symbol are known", () => {
  const byItself: string[] = [];
  for (const type of types.filter((t) => DEMOS[t])) {
    const { solid, drawn } = looks(type);
    assert.ok(drawn.length, `${type} shows nothing in 2D`);
    for (const { look } of meshes(drawn)) assert.ok(look.halo || (look.glow === 1 && look.metal === 0 && look.paper === 1), `${type} has light and shade in 2D`);
    if (meshes(solid).length) assert.notDeepEqual(drawn, solid, `${type} looks the same in 2D and 3D`);
    // Only the scene makes a surface as rough as paper
    if (vocabOf(type) && meshes(drawn).some((i) => i.look.rough === 1)) byItself.push(type);
  }
  assert.deepEqual(byItself.sort(), [...BY_ITSELF].sort(), "draw the standard symbol of a new element, or add it to BY_ITSELF when there is none");
});
/** The two ends of the way, the middle, and some places between. A step at any of them is far too small to be seen. */
const STEPS = [0, 0.1, 0.25, 0.4, 0.499, 0.6, 0.75, 0.9, 0.998].map((f) => [f, f + 0.002]);
const middleOf = (v: ArrayLike<number>) => [0, 1, 2].map((k) => {
  let [low, high] = [Infinity, -Infinity];
  for (let i = k; i < v.length; i += 3) [low, high] = [Math.min(low, v[i]), Math.max(high, v[i])];
  return [low, high];
}).flat();
type Row = { key: string; alpha: number; v: number[] };
/** Every single thing in a picture as a row of numbers: shapes with their size, place, colour and surface, lines, and words */
const rows = (items: Item[]) => items.flatMap((i): Row[] => {
  if (i.t === "line") return [{ key: `line ${i.dash} ${i.p.length}`, alpha: i.c[3], v: [...i.p, ...i.c, ...(i.col ?? []), i.width / 10] }];
  if (i.t === "label") return [{ key: `label ${i.key}`, alpha: i.alpha, v: [...i.at, i.alpha, i.size ?? 1] }];
  if (i.t !== "mesh") return [];
  const size = middleOf(i.geo.c);
  const col = i.geo.col ? middleOf(i.geo.col) : [];
  const { rough, metal, glow, paper = 0 } = i.look;
  return Array.from({ length: i.n }, (_, k) => ({ key: `mesh ${i.glass} ${col.length}`, alpha: i.c[k * 4 + 3], v: [...i.m.subarray(k * 16, k * 16 + 16), ...i.c.subarray(k * 4, k * 4 + 4), ...size, ...col, rough, metal, glow, paper] }));
});
const apart = (a: Row, b: Row) => (a.key === b.key && a.v.length === b.v.length ? a.v.reduce((most, v, i) => Math.max(most, Math.abs(v - b.v[i])), 0) : Infinity);
/** How far the picture is from the other one. What can hardly be seen may come and go. */
const leapOf = (a: Row[], b: Row[]) => {
  const one = (from: Row[], to: Row[]) => from.reduce((most, x, i) => {
    if (x.alpha < 0.05 || (to[i] && apart(x, to[i]) < 0.05)) return most;
    return Math.max(most, Math.min(...to.map((y) => apart(x, y))));
  }, 0);
  return Math.max(one(a, b), one(b, a));
};
test("on the way from 3D to 2D nothing changes at once", () => {
  const leaps: string[] = [];
  for (const type of types.filter((t) => DEMOS[t])) for (const [f, g] of STEPS) {
    const { run } = looks(type);
    const far = leapOf(rows(run(f)), rows(run(g)));
    if (far > 0.05) leaps.push(`${type} at ${f}: ${far.toFixed(2)}`);
  }
  assert.deepEqual(leaps, [], "let these turn bit by bit with `flat`, or take them out of `turns` of their vocabulary");
});
test("a dot where wires part goes from the colour of the wire to ink", () => {
  const b = compileBlock({ stem: 1, id: "wires", title: "Wires", about: "Two dots", nodes: { w: { type: "wire", from: [-1, 0, 0], to: [1, 0.5, 0], dots: "both" } } }) as Block;
  const run = (flat: number) => rows(new SceneRunner(b.scene, new Sim(b.program)).items({ theme: light, width: 4, flat }));
  assert.ok(run(1).some((r) => r.key.startsWith("mesh")), "the dots are there");
  assert.ok(leapOf(run(0.499), run(0.501)) < 0.05);
});
test("a stretched sphere has an edge of its own shape", () => {
  const b = compileBlock({ stem: 1, id: "egg", title: "Egg", about: "A stretched sphere", nodes: { egg: { type: "sphere", r: 0.5, scale: [2, 1, 1] } } }) as Block;
  const lines = new SceneRunner(b.scene, new Sim(b.program)).items({ theme: light, width: 4, flat: 1 }).filter((i) => i.t === "line");
  const reach = (k: number) => Math.max(...lines.flatMap((l) => [...l.p].filter((_, i) => i % 3 === k)));
  assert.ok(Math.abs(reach(0) - 1) < 0.02, `across ${reach(0)}`);
  assert.ok(Math.abs(reach(1) - 0.5) < 0.02, `up ${reach(1)}`);
});
test("half way there are two whole looks, which the browser paints one by one", () => {
  // The mix of two pictures cannot leap, whatever hides or tints what in either of them
  const { solid, drawn, run } = looks("jet");
  const alphas = (items: Item[]) => items.flatMap((i) => (i.t === "mesh" ? Array.from({ length: i.n }, (_, k) => i.c[k * 4 + 3] / (i.turn?.by ?? 1)) : i.t === "line" ? [i.c[3] / (i.turn?.by ?? 1)] : [])).map((a) => +a.toFixed(4));
  for (const f of [0.002, 0.3, 0.499, 0.501, 0.9]) {
    const items = run(f).filter((i) => i.t === "mesh" || i.t === "line");
    assert.ok(items.every((i) => i.turn?.flat === f), `every part belongs to a look at ${f}`);
    assert.deepEqual(alphas(items.filter((i) => i.turn!.drawn)), alphas(drawn), `the drawing at ${f}`);
    assert.deepEqual(alphas(items.filter((i) => !i.turn!.drawn)), alphas(solid), `the solid look at ${f}`);
  }
});
test("a surface follows the view while a setting is being changed", () => {
  const b = compileBlock(demoOf("surface")!) as Block;
  const runner = new SceneRunner(b.scene, new Sim(b.program));
  const paper = (flat: number) => meshes(runner.items({ theme: light, width: 4, flat, draft: true }))[0].look.paper ?? 0;
  assert.deepEqual([paper(0), paper(1), paper(0)], [0, 1, 0]);
});
