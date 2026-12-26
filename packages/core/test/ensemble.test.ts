import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { spread, strands } from "../src/ensemble.ts";
import { applyPatch, type Patch } from "../src/patch.ts";
import { sceneView } from "../src/preview.ts";
import { samplePlot } from "../src/plot.ts";
import type { LineItem, MeshItem } from "../src/scene.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

/** A ball that falls and jumps: an event sets its state, which a row of states cannot do */
const doc = {
  stem: 1, id: "ball", title: "Ball", about: "A ball that jumps on the floor", view: { mode: "2d", center: [2, 1.5, 0], width: 8 },
  params: { h: { label: "Height", value: 2, min: 1, max: 3 }, v: { value: 1, hidden: true } },
  states: { y: { init: "h", rate: "w" }, w: { init: 0, rate: -9.81 } },
  events: [{ when: "y", set: { w: "-0.8*w", y: 0 } }],
  time: { duration: 2 },
  ensemble: { runs: 5, vary: { h: "h - 0.4 + 0.2*k" }, nodes: ["ball", "path"], label: "5 balls" },
  nodes: { ball: { type: "sphere", at: ["v*t", "y", 0], r: 0.1 }, path: { type: "trail", at: "ball" }, wall: { type: "box", at: [4, 1, 0], size: [0.2, 2, 1] } },
  plots: { up: { y: ["y"] } },
} as unknown as StemDoc;
const made = (patch: Patch = {}) => new Stem(applyPatch(doc, patch) as StemDoc, { calm: true });
const runs = (s: Stem) => {
  s.sim.at(s.t);
  return s.runs();
};
const says = (patch: Patch) => check(applyPatch(doc, patch) as StemDoc).issues.filter((i) => i.path !== "checks").map((i) => `${i.path}: ${i.message}`).join("\n");

test("each run follows the same model with its own settings, at the same time", () => {
  const s = made();
  s.seek(0.4);
  const balls = runs(s).filter((i): i is MeshItem => i.t === "mesh");
  assert.equal(balls.length, 5);
  balls.forEach((b, k) => {
    assert.equal(b.node, "ball");
    assert.ok(Math.abs(b.m[12] - 0.4) < 1e-6 && Math.abs(b.m[13] - (1.6 + 0.2 * k - (9.81 * 0.16) / 2)) < 1e-5, `run ${k}`);
  });
  assert.ok(runs(s).every((i) => i.t !== "label" && "pale" in i && i.pale), "pale, and without words");
  assert.equal(runs(s).filter((i): i is LineItem => i.t === "line" && i.node !== "ball").length, 5, "each has a trail");
  const live = s.items().find((i): i is MeshItem => i.t === "mesh" && i.node === "ball")!;
  assert.ok(live.c[3] > 2 * balls[0].c[3], "the run of now keeps its colour");
  s.seek(1.9);
  assert.equal(new Set(runs(s).filter((i): i is MeshItem => i.t === "mesh").map((b) => b.m[13].toFixed(3))).size, 5, "also after the jumps");
});

test("the runs follow a setting of the reader", () => {
  const s = made();
  const first = s.ensemble;
  assert.equal(s.ensemble, first, "nothing is made again without a change");
  s.set({ h: 2.5 });
  assert.deepEqual(s.ensemble!.values.map((v) => +v.h.toFixed(6)), [2.1, 2.3, 2.5, 2.7, 2.9]);
});

test("a chart over time has all runs, and room for them", () => {
  const s = made();
  s.sim.at(0);
  const c = s.block.plots[0];
  const live = samplePlot(c, s.sim, new Float64Array(s.env.length));
  const all = s.ensemble!.curves(c, 0);
  assert.equal(all.length, 5);
  assert.equal(strands(c, live, all, 0).length, 4, "the one that is the run of now is not drawn twice");
  assert.ok(Math.abs(Math.max(...all[4].ys[0]) - 2.4) < 1e-6);
  assert.ok(spread(live, all).y[1] >= 2.4);
});

test("a beat has its own runs, and none while its question waits", () => {
  const { ensemble } = doc;
  const s = made({ ensemble: null, story: [{ id: "a", title: "A", say: "A" }, { id: "b", title: "B", say: "B", ensemble, ask: { question: "Which?", options: [{ text: "x", reply: "x", right: true }, { text: "y", reply: "y" }] } }] } as unknown as Patch);
  assert.equal(s.ensemble, null);
  s.goto("b");
  assert.equal(s.ensemble, null, "it would give the answer away");
  s.answer(0);
  assert.equal(s.ensemble!.of.runs, 5);
  s.goto("a");
  assert.equal(s.ensemble, null);
});

test("on a page the runs come one after the other", () => {
  const s = made();
  s.show(true);
  assert.equal(s.ensemble!.ready, 0);
  for (let k = 0; k < 9; k++) s.step(0.001);
  assert.equal(s.ensemble!.ready, 5);
  s.show(false);
});

test("the picture of the command line has them", () => {
  const [a, b] = [made(), made({ ensemble: null })].map((s) => {
    s.seek(1);
    return sceneView(s, { width: 300, background: "#ffffff" } as never).picture;
  });
  assert.ok(a.data.some((v, i) => v !== b.data[i]));
});

test("a place that the layout found is the same for every run", () => {
  const s = made({ nodes: { box: { type: "group", layout: "row" }, left: { type: "box", in: "box", size: ["h", 1, 1] }, right: { type: "group", in: "box" }, ball: { in: "right" }, path: { in: "right" } } });
  s.seek(0);
  s.sim.at(0);
  const live = s.items().find((i): i is MeshItem => i.t === "mesh" && i.node === "ball")!;
  for (const b of runs(s)) if (b.t === "mesh") assert.ok(Math.abs(b.m[12] - live.m[12]) < 1e-6);
});

test("the checker says what is wrong with an ensemble", () => {
  assert.equal(says({}), "");
  assert.match(says({ ensemble: { vary: { hh: "1" } } } as never), /"hh" is not a parameter/);
  assert.match(says({ ensemble: { vary: { h: "h + t" } } }), /cannot change with time/);
  assert.match(says({ ensemble: { vary: { h: "h + k" } } }), /Run 2 gets 4, which is outside 1 to 3/);
  assert.match(says({ ensemble: { vary: { h: "h" } } }), /Some runs have the same settings/);
  assert.match(says({ ensemble: { nodes: ["bal"] } }), /There is no node "bal"/);
  assert.match(says({ ensemble: { runs: 40 } }), /from 2 to 24/);
  assert.match(says({ ensemble: { nodes: null }, plots: { up: null } }), /Nobody sees these runs/);
  assert.match(says({ ensemble: { vary: { h: null, u: "1 + k" } }, params: { u: { value: 1, hidden: true } } }), /All runs look the same/);
  assert.match(says({ ensemble: { vary: { h: null, v: "1 + k" } } }), /is outside the picture/);
});

test("the text about the patients agrees with the runs", () => {
  const s = new Stem(JSON.parse(readFileSync(new URL("../../../blocks/json/pharmacokinetics-two-compartment-dosing.json", import.meta.url), "utf8")), { calm: true });
  s.goto("others");
  s.sim.at(0);
  const means = s.ensemble!.values.map((v) => {
    const o = new Stem(s.snap.doc, { calm: true });
    o.set(v);
    o.sim.at(0);
    return o.sim.get("mean");
  });
  assert.deepEqual([means.filter((m) => m < 10).length, means.filter((m) => m > 20).length], [2, 3]);
});
