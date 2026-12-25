import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, type Block } from "../src/block.ts";
import { Sim } from "../src/model.ts";
import { structurePlace } from "../src/structure.ts";
import type { Env, Fn } from "../src/expr.ts";

const env = new Float64Array(1);
const ends = { from: [() => 0, () => 0, () => 0], to: [() => 3, () => 4, () => 0] };

test("the centre is half a block height above the slope along its normal", () => {
  const c = structurePlace("slopeBlock", { ...ends, size: () => 3 }, undefined, env);
  assert.ok(Math.abs(c[0] - 0.7) < 1e-10 && Math.abs(c[1] - 2.6) < 1e-10);
});

test("a cable drops by its sag at midspan and keeps both ends", () => {
  const cable = { ...ends, sag: () => 1 };
  assert.deepEqual(structurePlace("cable", cable, "mid", env), [1.5, 1, 0]);
  assert.deepEqual(structurePlace("cable", cable, "to", env), [3, 4, 0]);
});

test("a support follows a named station on a bent member between joints", () => {
  const b = compileBlock({ stem: 1, id: "span", title: "Span", about: "Test", nodes: {
    a: { type: "joint" }, b: { type: "joint", at: [4,0,0] },
    beam: { type: "member", from: "a", to: "b", bend: "-4*px*(1-px)", s: 0.25 },
    seat: { type: "support", at: "beam.station", kind: "roller" },
    wheel: { type: "pulley", at: "beam.mid", r: 0.5 },
    rope: { type: "cable", from: "wheel.right", to: "b" },
  } }) as Block;
  assert.deepEqual(b.issues.filter(i => i.level === "error"), []);
  const sim = new Sim(b.program);
  const e: Env = sim.at(0);
  const read = (id: string, key: string) => (b.scene.nodes.find(n => n.id === id)!.p[key] as Fn[]).map(f => f(e));
  assert.deepEqual(read("seat", "at"), [1,-0.75,0]);
  assert.deepEqual(read("rope", "from"), [2.5,-1,0]);
});
