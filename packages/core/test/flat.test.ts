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
  return { solid: run(0), drawn: run(1), before: run(0.499), after: run(0.501) };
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
    for (const { look } of meshes(drawn)) assert.ok(look.halo || (look.glow === 1 && look.metal === 0), `${type} has light and shade in 2D`);
    if (meshes(solid).length) assert.notDeepEqual(drawn, solid, `${type} looks the same in 2D and 3D`);
    // Only the scene makes a surface as rough as paper
    if (vocabOf(type) && meshes(drawn).some((i) => i.look.rough === 1)) byItself.push(type);
  }
  assert.deepEqual(byItself.sort(), [...BY_ITSELF].sort(), "draw the standard symbol of a new element, or add it to BY_ITSELF when there is none");
});
test("on the way from 3D to 2D nothing changes at once", () => {
  /** Every single thing in a picture as a row of numbers: the shapes with their place, colour and how much light they keep back, and the lines */
  const rows = (items: Item[]) => items.flatMap((i): number[][] => {
    if (i.t === "line") return [[...i.p, ...i.c]];
    if (i.t !== "mesh") return [];
    return Array.from({ length: i.n }, (_, k) => [...i.m.subarray(k * 16, k * 16 + 16), ...i.c.subarray(k * 4, k * 4 + 4)]);
  });
  const apart = (a: number[], b: number[]) => (a.length === b.length ? a.reduce((most, v, i) => Math.max(most, Math.abs(v - b[i])), 0) : Infinity);
  const leaps: string[] = [];
  for (const type of types.filter((t) => DEMOS[t])) {
    const { before, after } = looks(type);
    const [a, b] = [rows(before), rows(after)];
    // A part may have moved to another place in the list
    const far = a.length === b.length ? Math.max(0, ...a.map((x, i) => (apart(x, b[i]) < 0.05 ? 0 : Math.min(...b.map((y) => apart(x, y)))))) : Infinity;
    if (far > 0.05) leaps.push(`${type} ${far.toFixed(2)}`);
  }
  assert.deepEqual(leaps, [], "let these turn bit by bit with `flat`, or take them out of `turns` of their vocabulary");
});
