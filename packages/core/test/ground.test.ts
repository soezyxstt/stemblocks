import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, type Block } from "../src/block.ts";
import { check } from "../src/check.ts";
import { hullFrame, layerOf, wellSpan } from "../src/ground.ts";
import { light } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { SceneRunner } from "../src/scene.ts";
import type { StemDoc } from "../src/types.ts";

const base = { stem: 1 as const, id: "g", title: "Ground layers test", about: "A small geological cross-section used only for unit tests." };

const run = (doc: StemDoc, t = 0, flat = 1) => {
  const b = compileBlock(doc) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), []);
  const sim = new Sim(b.program);
  sim.at(t);
  const r = new SceneRunner(b.scene, sim);
  return { b, r, sim, items: r.items({ theme: light, width: 12, flat }) };
};

const near = (a: readonly number[] | null, b: number[], eps = 1e-6) => {
  assert.ok(a, "expected a position");
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < eps, `${a} is not close to ${b}`));
};

test("stacked strata inherit width and follow folds and pinch-outs", () => {
  const { b, sim } = run({
    ...base,
    nodes: {
      cap: { type: "stratum", kind: "clay", width: 12, top: "2.4 + 0.6*cos(0.5*x)", thick: 0.8, label: "Cap clay" },
      gas: { type: "stratum", kind: "gas", under: "cap", bottom: 1.5, label: "Gas" },
      oil: { type: "stratum", kind: "oil", under: "gas", bottom: 0.5, label: "Oil" },
      aquifer: { type: "stratum", kind: "water", under: "oil", bottom: -2, label: "Water" },
    },
  });
  const lookup = (id: string) => b.scene.byId.get(id);
  const cap = layerOf(lookup("cap")!, sim.e, lookup);
  const gas = layerOf(lookup("gas")!, sim.e, lookup);
  const oil = layerOf(lookup("oil")!, sim.e, lookup);
  const water = layerOf(lookup("aquifer")!, sim.e, lookup);

  assert.equal(gas.width, 12);
  assert.equal(oil.width, 12);
  assert.equal(water.width, 12);
  // At crest x = 0: cap bottom is 2.2, gas runs 2.2 -> 1.5, oil runs 1.5 -> 0.5
  assert.ok(Math.abs(cap.botAt(0) - 2.2) < 1e-9);
  assert.ok(Math.abs(gas.topAt(0) - 2.2) < 1e-9);
  assert.ok(Math.abs(gas.botAt(0) - 1.5) < 1e-9);
  // On flank x = 4: cos(2) < 0, cap bottom = 1.6 + 0.6*cos(2) ≈ 1.35 < 1.5, so gas pinches out to zero
  const flank = 1.6 + 0.6 * Math.cos(2);
  assert.ok(Math.abs(gas.topAt(4) - flank) < 1e-9);
  assert.ok(Math.abs(gas.botAt(4) - flank) < 1e-9);
  // Oil picks up directly under cap on the flank down to 0.5
  assert.ok(Math.abs(oil.topAt(4) - flank) < 1e-9);
  assert.ok(Math.abs(oil.botAt(4) - 0.5) < 1e-9);
});

test("faulted stratum splits cleanly into separate meshes at the jump", () => {
  const { items } = run({
    ...base,
    nodes: {
      bed: { type: "stratum", kind: "rock", width: 10, top: "x > 0 ? 1.0 : 2.2", thick: 1.0, label: "Rock" },
    },
  });
  const meshes = items.filter((i) => i.t === "mesh" && i.node === "bed");
  // Two fault blocks (left and right of x = 0), each with its own slab geometry
  assert.ok(meshes.length >= 2, `expected at least 2 fault block meshes, got ${meshes.length}`);
});

test("well attaches to named layers and exposes top, shoe, open and bottom ports", () => {
  const { b, r, sim } = run({
    ...base,
    nodes: {
      cap: { type: "stratum", kind: "clay", width: 10, top: 2, thick: 1 },
      oil: { type: "stratum", kind: "oil", under: "cap", thick: 2 },
      w: { type: "well", x: 0.5, from: "cap", to: "oil", depth: 1.2, open: 0.5, flow: 1 },
      mTop: { type: "sphere", r: 0.1, at: "w.top" },
      mShoe: { type: "sphere", r: 0.1, at: "w.shoe" },
      mOpen: { type: "sphere", r: 0.1, at: "w.open" },
      mBot: { type: "sphere", r: 0.1, at: "w.bottom" },
    },
  });
  const s = wellSpan(b.scene.byId.get("w")!, sim.e, (id) => b.scene.byId.get(id));
  // cap top = 2, oil top = 1, well bottom = 1 - 1.2 = -0.2, shoe = -0.2 + 0.5 = 0.3
  assert.ok(Math.abs(s.yTop - 2) < 1e-9);
  assert.ok(Math.abs(s.yBot - -0.2) < 1e-9);
  assert.ok(Math.abs(s.yShoe - 0.3) < 1e-9);
  near(r.placeOf("mTop"), [0.5, 2, 0]);
  near(r.placeOf("mShoe"), [0.5, 0.3, 0]);
  near(r.placeOf("mOpen"), [0.5, 0.05, 0]);
  near(r.placeOf("mBot"), [0.5, -0.2, 0]);
});

test("hull follows a moving sea surface, heels around keel, and exposes cg and cb ports", () => {
  const { b, r, sim } = run({
    ...base,
    time: { duration: 4 },
    nodes: {
      bed: { type: "stratum", kind: "sand", width: 12, top: -3, thick: 1 },
      sea: { type: "water", above: "bed", level: 0, wave: "0.4*cos(0.5*x - t)" },
      ship: { type: "hull", on: "sea", x: 0, width: 2, height: 1.2, draft: 0.6, heel: "0.2", cg: 0.7, cb: [0.15, 0.35] },
      gDot: { type: "sphere", r: 0.05, at: "ship.cg" },
      bDot: { type: "sphere", r: 0.05, at: "ship.cb" },
      wlDot: { type: "sphere", r: 0.05, at: "ship.waterline" },
    },
  }, 0);
  const f0 = hullFrame(b.scene.byId.get("ship")!, sim.e, (id) => b.scene.byId.get(id));
  assert.ok(Math.abs(f0.yWL - 0.4) < 1e-9);
  assert.ok(Math.abs(f0.yKeel - -0.2) < 1e-9);
  near(r.placeOf("wlDot"), [0, 0.4, 0]);
  near(r.placeOf("gDot"), [0.7 * Math.sin(0.2), -0.2 + 0.7 * Math.cos(0.2), 0]);
  near(r.placeOf("bDot"), [0.15 * Math.cos(0.2) + 0.35 * Math.sin(0.2), -0.2 - 0.15 * Math.sin(0.2) + 0.35 * Math.cos(0.2), 0]);

  // At t = pi, wave at x = 0 is -0.4, so hull moves down by 0.8
  sim.at(Math.PI);
  near(r.placeOf("wlDot"), [0, -0.4, 0], 1e-4);
});

test("orbit and seepage attach to layers by name and animate over time", () => {
  const { items: i0, r, sim } = run({
    ...base,
    time: { duration: 4 },
    nodes: {
      bed: { type: "stratum", kind: "sand", width: 10, top: -3, thick: 1.2 },
      sea: { type: "water", above: "bed", level: 0, wave: "0.3*cos(0.6*x - t)" },
      drops: { type: "orbit", layer: "sea", rows: 3, cols: 4, rx: "0.3*exp(-0.6*d)", ry: "0.3*exp(-0.6*d)", phase: "0.6*x - t" },
      seep: { type: "seepage", layer: "bed", field: [1, "-0.2*x"], from: "left", lines: 4, beads: 3 },
    },
  }, 0);
  const balls0 = i0.find((i) => i.t === "mesh" && i.node === "drops");
  assert.ok(balls0 && balls0.t === "mesh" && balls0.n === 12);
  const seepLines = i0.filter((i) => i.t === "line" && i.node === "seep");
  assert.equal(seepLines.length, 4);

  // Particle positions change at a later time
  sim.at(1.2);
  const i1 = r.items({ theme: light, width: 12, flat: 1 });
  const balls1 = i1.find((i) => i.t === "mesh" && i.node === "drops");
  assert.ok(balls1 && balls1.t === "mesh");
  assert.ok(Math.abs(balls0.m[12] - balls1.m[12]) > 1e-3 || Math.abs(balls0.m[13] - balls1.m[13]) > 1e-3);
});

test("wrong layer references and ports produce helpful errors", () => {
  const bad = (nodes: Record<string, unknown>) => compileBlock({ ...base, nodes } as StemDoc).issues.map((i) => `${i.path} ${i.message} ${i.hint ?? ""}`).join(" | ");
  assert.match(bad({ cap: { type: "stratum", kind: "clay" }, w: { type: "well", to: "capp" } }), /nodes\.w\.to There is no node "capp" Did you mean "cap"/);
  assert.match(bad({ a: { type: "box", size: [1, 1, 1] }, w: { type: "well", to: "a" } }), /is a box, not stratum or water/);
  assert.match(bad({ a: { type: "stratum", kind: "sand", under: "b" }, b: { type: "stratum", kind: "clay", under: "a" } }), /depend on each other/);
  assert.match(bad({ h: { type: "hull" }, p: { type: "sphere", r: 0.1, at: "h.bow" } }), /no port "bow".*cg, cb, keel, deck, waterline/);
});

test("stacked cross-section with labels fits cleanly on a phone without overlaps", () => {
  const doc: StemDoc = {
    ...base,
    view: { mode: "2d", modes: ["2d", "3d"] },
    checks: [{ about: "Dummy law", expr: "1 > 0" }],
    nodes: {
      cap: { type: "stratum", kind: "clay", width: 10, top: 2.2, thick: 1.0, side: "left", label: "Clay" },
      oil: { type: "stratum", kind: "oil", under: "cap", thick: 1.4, side: "left", label: "Oil" },
      water: { type: "stratum", kind: "water", under: "oil", thick: 1.4, side: "left", label: "Water" },
      w: { type: "well", from: "cap", to: "oil", depth: 0.9, open: 0.4, label: "Well" },
    },
  };
  const r = check(doc);
  assert.deepEqual(r.issues.filter((i) => i.level === "error" || /cover|leave/.test(i.message)), []);
});
