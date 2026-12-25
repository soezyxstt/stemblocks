import assert from "node:assert/strict";
import { test } from "node:test";
import { cellAt, graphLayout } from "../src/graph.ts";
import { compileBlock, type Block } from "../src/block.ts";
import { Sim } from "../src/model.ts";
import { SceneRunner } from "../src/scene.ts";
import { light } from "../src/look.ts";

const vertices = {
  A: { type: "vertex", in: "net" }, B: { type: "vertex", in: "net" }, C: { type: "vertex", in: "net" },
  ab: { type: "edge", from: "A", to: "B" }, bc: { type: "edge", from: "B", to: "C" },
  ac: { type: "edge", from: "A", to: "C" },
};
test("rank follows links and the shortcut avoids the middle vertex", () => {
  for (const layout of ["tree", "layered", "circle"]) {
    const { positions, bends } = graphLayout({ net: { type: "group", layout }, ...vertices });
    const [a,b,c] = ["A","B","C"].map(k => positions.get(k)!);
    if (layout === "tree") assert.ok(a[1] > b[1] && b[1] > c[1]);
    if (layout === "layered") assert.ok(a[0] < b[0] && b[0] < c[0]);
    if (layout === "circle") assert.ok(Math.abs(Math.hypot(...a)-Math.hypot(...c)) < 1e-8);
    else assert.ok(bends.get("ac"));
  }
});

test("swapping cells pass on opposite sides and finish at the other address", () => {
  assert.ok(cellAt(0,3,[0,2,.5])[1] < -1);
  assert.ok(cellAt(2,3,[0,2,.5])[1] > 1);
  assert.deepEqual(cellAt(0,3,[0,2,1]).slice(0,1), cellAt(2,3).slice(0,1));
});

test("a token follows the routed midpoint and cell ports stay at fixed addresses", () => {
  const b = compileBlock({ stem: 1, id: "graph", title: "Test", about: "Test graph", time: { duration: 1 }, nodes: {
    net: { type: "group", layout: "layered" }, ...vertices,
    dot: { type: "token", edge: "ac", s: "t" },
    row: { type: "array", values: [1, "t"], swap: [0,1,"t"] },
    mark: { type: "label", text: "mark", at: "row.cell1" },
  } }) as Block;
  assert.deepEqual(b.issues.filter(i => i.level === "error"), []);
  const sim = new Sim(b.program);
  const runner = new SceneRunner(b.scene,sim);
  for (const t of [0,.5,1]) {
    sim.at(t);
    const items = runner.items({ theme: light, width: 10, flat: 1 });
    const dot = items.find(i => i.node === "dot");
    const mark = items.find(i => i.node === "mark");
    assert.ok(dot?.t === "mesh" && Math.abs(dot.m[13] - (t === .5 ? 1.65 : .268)) < .01);
    assert.ok(mark?.t === "label" && mark.at[0] === .625);
  }
});
