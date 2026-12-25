import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, type Block } from "../src/block.ts";
import { light } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { SceneRunner } from "../src/scene.ts";
import type { StemDoc } from "../src/types.ts";

const base = { stem: 1 as const, id: "x", title: "Process unit test", about: "A small flow sheet used only for tests." };
const run = (nodes: object, flat = 1, t = 0) => {
  const b = compileBlock({ ...base, time: { duration: 5 }, nodes } as unknown as StemDoc) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), []);
  const sim = new Sim(b.program);
  sim.at(t);
  const r = new SceneRunner(b.scene, sim);
  return { b, r, items: r.items({ theme: light, width: 12, flat }) };
};
const PORTS: Record<string, string[]> = {
  tubeReactor: ["in", "out", "side"], distillation: ["feed", "top", "bottom"], absorber: ["gasIn", "gasOut", "liquidIn", "liquidOut"], flash: ["feed", "vapour", "liquid"],
  mixer: ["a", "b", "out"], divider: ["in", "a", "b"], membraneUnit: ["feed", "retentate", "permeate"], crystalliser: ["feed", "liquid", "vapour", "crystals"], filter: ["feed", "filtrate", "cake"],
};

test("every unit draws in both looks, and a pipe joins each of its ports", () => {
  for (const [type, ports] of Object.entries(PORTS)) {
    const nodes: Record<string, object> = { u: { type } };
    ports.forEach((p, i) => (nodes[`p${i}`] = { type: "pipe", from: `u.${p}`, to: [6 + i, 5 + i, 0], look: i % 2 ? "line" : "pipe" }));
    for (const flat of [0, 1]) assert.ok(run(nodes, flat).items.some((i) => i.node === "u"), `${type} ${flat}`);
  }
});

test("a unit that faces left has its ports mirrored", () => {
  for (const [type, ports] of Object.entries(PORTS)) for (const p of ports) {
    const at = (dir: string) => run({ u: { type, dir }, s: { type: "sphere", r: 0.1, at: `u.${p}` } }).r.placeOf("s")!;
    const [a, b] = [at("right"), at("left")];
    assert.ok(Math.abs(a[0] + b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9, `${type}.${p}`);
  }
});

test("the reactor keeps its length, and its ends are its ports", () => {
  const { r } = run({ u: { type: "tubeReactor", length: 5, at: [1, 0, 0] }, a: { type: "sphere", r: 0.1, at: "u.in" }, b: { type: "sphere", r: 0.1, at: "u.out" } });
  assert.ok(Math.abs(r.placeOf("b")![0] - r.placeOf("a")![0] - 5) < 0.6);
  assert.ok(Math.abs(r.placeOf("b")![0] + r.placeOf("a")![0] - 2) < 1e-9);
});

/** How much is drawn on top for a mixture, in meshes of the node. */
const drawn = (nodes: object, id = "u") => run(nodes).items.reduce((s, i) => s + (i.node === id && i.t === "mesh" ? i.n : 0), 0);

test("the number of dots follows the share", () => {
  for (const type of ["tubeReactor", "reactor"]) {
    const n = (share: string) => drawn({ u: { type, dots: 100, mix: { A: share } } }) - drawn({ u: { type, dots: 100, mix: { A: "0" } } });
    assert.ok(Math.abs(n("0.6") - 60) <= 2, `${type} ${n("0.6")}`);
    assert.ok(Math.abs(n("0.3") - 30) <= 2, `${type} ${n("0.3")}`);
  }
});

test("a tube shows where a species is gone", () => {
  const n = (share: string) => drawn({ u: { type: "tubeReactor", dots: 200, mix: { A: share } } }) - drawn({ u: { type: "tubeReactor", dots: 200, mix: { A: "0" } } });
  assert.ok(Math.abs(n("px < 0.5 ? 1 : 0") - 100) <= 12, `${n("px < 0.5 ? 1 : 0")}`);
});

test("more trays give more to draw, and the feed port moves with its tray", () => {
  assert.ok(drawn({ u: { type: "distillation", trays: 12 } }) > drawn({ u: { type: "distillation", trays: 5 } }));
  const y = (feed: number) => run({ u: { type: "distillation", trays: 10, feed }, s: { type: "sphere", r: 0.1, at: "u.feed" } }).r.placeOf("s")![1];
  assert.ok(y(8) > y(5) && y(5) > y(2));
});

test("valves, tanks and stream lines of a flow sheet draw in every kind", () => {
  for (const kind of ["gate", "globe", "ball", "check", "control", "relief"]) for (const flat of [0, 1]) assert.ok(run({ v: { type: "valve", kind, open: 0.4 } }, flat).items.length > 1, kind);
  for (const kind of ["closed", "storage", "open", "sphere"]) for (const flat of [0, 1]) assert.ok(run({ v: { type: "tank", kind, level: 0.4 } }, flat).items.length > 1, kind);
});
