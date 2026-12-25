import { arrayTrace, graphTrace, type Run } from "../src/algorithms.ts";
import type { SceneNode } from "../src/types.ts";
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
    assert.ok(dot?.t === "mesh" && Math.abs(dot.m[13] - (t === .5 ? 1.65 : .167)) < .01);
    assert.ok(mark?.t === "label" && mark.at[0] === .625);
  }
});

test("every sorting trace preserves duplicates and orders the row", () => {
  for (const kind of ["bubble","insertion","selection","quick","merge"]) {
    for (const values of [[3,1,1,0,9,-2], [1], [4,3,2,1], [1,2,3,4]]) {
      const trace = arrayTrace(kind, values);
      assert.deepEqual(trace.at(-1)!.values, values.slice().sort((a,b) => a-b),kind);
      assert.equal(trace.at(-1)!.comparisons, trace.filter(f => f.pair).length);
      assert.ok(trace.at(-1)!.done.every(Boolean));
    }
  }
  assert.equal(arrayTrace("binary",[1,3,6,9],6).at(-1)!.current,2);
  assert.equal(arrayTrace("binary",[1,3,6,9],4).at(-1)!.current,-1);
});

test("walks, shortest paths and spanning trees share named links", () => {
  const edges = [[0,1],[0,2],[1,2],[1,3],[2,3]].map(([a,b]) => ({ a,b,directed: false }));
  const run = (k: string) => graphTrace(k,4,edges,[6,1,1,1,9],0).at(-1)!;
  assert.deepEqual(run("bfs").values,[0,1,1,2]);
  assert.deepEqual(run("dfs").values,[0,1,2,3]);
  assert.deepEqual(run("dijkstra").values,[0,2,1,3]);
  for (const kind of ["prim","kruskal"]) assert.deepEqual(run(kind).tree.filter(Number.isInteger).sort(),[1,2,3]);
});

test("model functions share traces across steps and invalidate on new weights", () => {
  const b = compileBlock({ stem: 1, id: "graph", title: "Graph", about: "A graph with a choice of two paths",
    params: { w: { value: 8, min: 1, max: 10 } },
    vars: { total: "net_distance(2,net_steps())", work: "row_comparisons(row_steps())" },
    nodes: { ...vertices, net: { type: "group", layout: "layered", run: "dijkstra" }, ac: { ...vertices.ac, weight: "w" },
      row: { type: "array", run: "bubble", values: [3,2,1] } },
  }) as Block;
  assert.deepEqual(b.issues.filter(i => i.level === "error"), []);
  const sim = new Sim(b.program), run = b.program.runs.get("A") as Run;
  const read = (name: string) => sim.e[b.program.scope.find(name)!];
  sim.at(0);
  const old = run.trace(sim.e);
  assert.equal(read("total"),2);
  assert.equal(read("work"),3);
  assert.equal(old,run.trace(sim.at(.5)));
  sim.set("w",1);
  sim.at(0);
  assert.notEqual(old,run.trace(sim.e));
  assert.equal(read("total"),1);
  sim.set("w",8);
  assert.equal(old,run.trace(sim.at(0)));
});

test("a tree centres its parents and a grid evaluates both indices", () => {
  const nodes: Record<string, SceneNode> = { g: { type: "group", layout: "tree" } };
  for (let i=1;i<=15;i++) {
    nodes["v"+i] = { type: "vertex", in: "g" };
    if (i>1) nodes["e"+i] = { type: "edge", from: "v"+Math.floor(i/2), to: "v"+i };
  }
  const { positions } = graphLayout(nodes);
  assert.equal(new Set([...positions.values()].map(q => q.join(","))).size,15);
  assert.equal(positions.get("v1")![0],0);
  const b = compileBlock({ stem: 1, id: "grid", title: "Grid", about: "The address of each cell", nodes: {
    table: { type: "grid", rows: ["",""], columns: ["",""], value: "10*i+j", current: [1,1], depends: [[0,1]] },
  } }) as Block;
  assert.deepEqual(b.issues.filter(i => i.level === "error"), []);
  const sim = new Sim(b.program);
  const items = new SceneRunner(b.scene,sim).items({ theme: light, width: 6, flat: 1 });
  assert.deepEqual(items.flatMap(q => q.t === "label" && q.text[0].t === "text" ? [q.text[0].s] : []),["0","1","10","11"]);
});

test("five states keep opposite arrows separate and support a self-loop", () => {
  const nodes: Record<string, SceneNode> = { net: { type: "group", layout: "circle" } };
  for (const id of "ABCDE") nodes[id] = { type: "vertex", in: "net" };
  for (const id of ["AB","BC","CD","DE","EA","CB","EE"]) {
    nodes[id] = { type: "edge", from: id[0], to: id[1], directed: true };
  }
  const { positions, bends } = graphLayout(nodes);
  assert.equal(positions.size,5);
  assert.ok(bends.get("BC") && bends.get("CB"));
  const b = compileBlock({ stem: 1, id: "states", title: "States", about: "A cycle with a return path", nodes }) as Block;
  assert.deepEqual(b.issues.filter(i => i.level === "error"), []);
  const items = new SceneRunner(b.scene,new Sim(b.program)).items({ theme: light, width: 7, flat: 1 });
  assert.ok(items.some(i => i.node === "EE" && i.t === "mesh" && i.n >= 4));
});
