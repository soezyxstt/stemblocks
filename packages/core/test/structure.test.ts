import { SceneRunner } from "../src/scene.ts";
import { light } from "../src/look.ts";
import { plain } from "../src/text.ts";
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

test("the cable leaves a wheel at right angles to its radius", () => {
  const centre = [() => 0, () => 0, () => 0];
  const leg = { from: [() => 3, () => -2, () => 0], to: [() => 1, () => 0, () => 0], toWheel: centre, toSide: 1 };
  const [x,y] = structurePlace("cable", leg, "to", env);
  assert.ok(Math.abs(x*x+y*y-1) < 1e-10);
  assert.ok(Math.abs((3-x)*x+(-2-y)*y) < 1e-10);
});

test("arrow scales compare units and stay fixed across the mass slider", () => {
  const b = compileBlock({ stem: 1, id: "forces", title: "Forces", about: "Test", params: {
    mass: { value: 100, min: 0, max: 200, unit: "kg" }, g: { value: 10, unit: "m/s^2" }, R: { value: 1, unit: "kN" },
  }, nodes: {
    a: { type: "support", kind: "roller", ry: "mass*g" },
    b: { type: "support", kind: "pin", ry: "R" },
  } }) as Block;
  const [a,c] = b.scene.nodes;
  assert.equal(a.p.units.ry, "N");
  assert.equal(c.p.units.ry, "kN");
  assert.equal(a.p.refs.force, 2000);
  assert.equal(a.p.refs, c.p.refs);
  const sim = new Sim(b.program);
  const runner = new SceneRunner(b.scene, sim);
  function lengths(mass: number) {
    sim.set("mass",mass);
    sim.at(0);
    return runner.items({ theme: light, width: 10, flat: 1 }).filter(it => it.t === "line" && it.p[0] === 0 && it.p[3] === 0).map(it => it.t === "line" ? it.p[1] : 0);
  }
  assert.deepEqual(lengths(100), lengths(100).map(() => Math.fround(-0.9)));
  assert.deepEqual(lengths(200), [Math.fround(-1.8), Math.fround(-0.9)]);
  assert.deepEqual(lengths(0), [Math.fround(-0.9)]);
});

test("the diagram reads the exact marked section and the signed extreme", () => {
  const b = compileBlock({ stem: 1, id: "plot", title: "Shear", about: "Test", params: {
    R: { value: 12, unit: "kN" },
  }, nodes: {
    beam: { type: "member", from: [0,0,0], to: [6,0,0] },
    shear: { type: "diagram", member: "beam", value: "R*(1-2*px)", s: 0.81 },
  } }) as Block;
  const sim = new Sim(b.program);
  sim.at(0);
  const items = new SceneRunner(b.scene,sim).items({ theme: light, width: 10, flat: 1 });
  const labels = items.filter(it => it.t === "label").map(it => plain(it.text, it.values ?? sim.e));
  assert.deepEqual(labels, ["Peak 12.0 kN", "−7.44 kN"]);
});
