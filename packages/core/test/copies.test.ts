import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, compiled } from "../src/block.ts";
import { light } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { SceneRunner, type MeshItem } from "../src/scene.ts";
import type { StemDoc } from "../src/types.ts";

test("copies of boxes and balls keep their own places, in groups too, and a later frame leaves an earlier one alone", () => {
  const b = compileBlock({
    stem: 1, id: "t", title: "t", about: "t", params: { up: { value: 0, min: 0, max: 9 } },
    nodes: {
      row: { type: "group", repeat: { i: 2 }, at: ["10*i", 0, 0] },
      balls: { type: "sphere", in: "row", repeat: { j: 7 }, at: ["j", "up", 0], r: "0.1*(j + 1)" },
      // The first copy stands at 0 and has no place of its own
      boxes: { type: "box", repeat: { k: 3 }, at: ["k", 0, 0], size: [1, 2, 3] },
    },
  } as unknown as StemDoc);
  assert.ok(compiled(b));
  const sim = new Sim(b.program);
  const run = new SceneRunner(b.scene, sim);
  const places = (node: string) => run.items({ theme: light, width: 20, coarse: true }).filter((i): i is MeshItem => i.t === "mesh" && i.node === node);
  const xy = (all: MeshItem[]) => all.flatMap((it) => Array.from({ length: it.n }, (_, k) => [it.m[k * 16], it.m[k * 16 + 12], it.m[k * 16 + 13]].map((v) => Math.round(v * 100) / 100)));
  sim.at(0);
  const first = places("balls");
  const want = (up: number) => [0, 10].flatMap((x) => [0, 1, 2, 3, 4, 5, 6].map((j) => [Math.round(20 * (j + 1)) / 100, x + j, up]));
  assert.deepEqual(xy(first), want(0));
  assert.deepEqual(xy(places("boxes")), [[1, 0, 0], [1, 1, 0], [1, 2, 0]]);
  sim.set("up", 4);
  sim.at(0);
  assert.deepEqual(xy(places("balls")), want(4));
  assert.deepEqual(xy(first), want(0));
});
