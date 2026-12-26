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
const looks = (type: string): Record<"solid" | "drawn", Item[]> => {
  const b = compileBlock(demoOf(type)!) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), [], type);
  const run = (flat: number) => {
    const sim = new Sim(b.program);
    if (b.doc.time) sim.at(0.5);
    return new SceneRunner(b.scene, sim).items({ theme: light, width: 4, flat }).filter((i) => b.scene.byId.get(i.node)?.type === type);
  };
  return { solid: run(0), drawn: run(1) };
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
