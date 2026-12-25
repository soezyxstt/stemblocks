import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, type Block } from "../src/block.ts";
import { dark, light } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { placeOf } from "../src/place.ts";
import { toPixels } from "../src/raster.ts";
import { SceneRunner, type Item, type LabelItem, type LineItem, type MeshItem } from "../src/scene.ts";
import { Stem } from "../src/stem.ts";
import { toSvg } from "../src/svg.ts";
import { plain } from "../src/text.ts";
import type { StemDoc } from "../src/types.ts";

const make = (nodes: Record<string, unknown>, more: object = {}): Block => {
  const b = compileBlock({
    stem: 1,
    id: "marks-test",
    title: "Marks test",
    about: "Automated geometry and physics test for the marks vocabulary.",
    nodes,
    ...more,
  } as unknown as StemDoc) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), []);
  return b;
};

const runItems = (b: Block, t = 0, flat = 1, theme = light): { items: Item[]; sim: Sim } => {
  const sim = new Sim(b.program);
  sim.at(t);
  const runner = new SceneRunner(b.scene, sim);
  return { items: runner.items({ theme, width: 10, flat }), sim };
};

test("trail supports age fade, dashed future path, and label while keeping default unchanged", () => {
  const base = make({
    ball: { type: "sphere", r: 0.2, at: ["t", "t^2", 0] },
    p0: { type: "trail", at: "ball" },
    pFade: { type: "trail", at: "ball", fade: true },
    pFut: { type: "trail", at: "ball", future: true, label: "Arc" },
    pAhead: { type: "trail", at: "ball", future: 0.5 },
  }, { time: { duration: 2 } });

  // At t = 0: default trail has nothing, future: true draws the full dashed curve to x = 2
  const at0 = runItems(base, 0).items;
  assert.equal(at0.filter((i) => i.node === "p0").length, 0);
  const fut0 = at0.filter((i): i is LineItem => i.t === "line" && i.node === "pFut");
  assert.equal(fut0.length, 1);
  assert.equal(fut0[0].dash, true);
  assert.ok(Math.abs(fut0[0].p[fut0[0].p.length - 3] - 2) < 1e-3, "future: true reaches t = duration");
  assert.equal(at0.filter((i) => i.t === "label" && i.node === "pFut").length, 1);

  const ahead0 = at0.filter((i): i is LineItem => i.t === "line" && i.node === "pAhead");
  assert.equal(ahead0.length, 1);
  assert.ok(Math.abs(ahead0[0].p[ahead0[0].p.length - 3] - 0.5) < 1e-3, "future: 0.5 stops at t + 0.5");

  // At t = 1.5: fade splits into multiple opacity bands increasing toward now
  const at15 = runItems(base, 1.5).items;
  const plainLines = at15.filter((i): i is LineItem => i.t === "line" && i.node === "p0");
  assert.equal(plainLines.length, 1);
  const fadeLines = at15.filter((i): i is LineItem => i.t === "line" && i.node === "pFade");
  assert.ok(fadeLines.length >= 4);
  assert.ok(fadeLines[0].c[3] < fadeLines[fadeLines.length - 1].c[3], "older trail bands are more faded");
});

test("ghosts copy bodies and groups from the solved ODE run with fade, ticks and velocity arrows", () => {
  const b = make({
    rig: { type: "group", at: ["x", "y", 0], rot: [0, 0, "t"] },
    bar: { type: "box", in: "rig", size: [0.8, 0.2, 0.2] },
    knob: { type: "sphere", in: "rig", at: [0.4, 0, 0], r: 0.12 },
    st: { type: "ghosts", of: "rig", step: 0.5, ticks: "x", velocity: true, labels: true },
  }, {
    states: {
      x: { init: 0, rate: 2, unit: "m" },
      y: { init: 4, rate: "vy", unit: "m" },
      vy: { init: 0, rate: -2, unit: "m/s" },
    },
    time: { duration: 2 },
  });

  const { items } = runItems(b, 1.6);
  // Ghosts at t = 0, 0.5, 1.0, 1.5 -> 4 copies of 2 meshes + 4 velocity arrows
  const ghostMeshes = items.filter((i): i is MeshItem => i.t === "mesh" && i.node === "st");
  assert.ok(ghostMeshes.length >= 8, "includes copies of group children and velocity arrows");
  // Check x positions of the box copies match x(t) = 2*t = 0, 1, 2, 3
  const boxXs = ghostMeshes.filter((m) => m.geo.inset === 1 && Math.abs(m.m[0] ** 2 + m.m[1] ** 2 - 0.64) < 0.05).map((m) => m.m[12]);
  assert.equal(boxXs.length, 4);
  for (let i = 0; i < 4; i++) assert.ok(Math.abs(boxXs[i] - i) < 1e-2, `ghost ${i} at x=${i}`);
  // Check older ghosts are more transparent than newer ones
  const boxAlphas = ghostMeshes.filter((m) => m.geo.inset === 1 && Math.abs(m.m[0] ** 2 + m.m[1] ** 2 - 0.64) < 0.05).map((m) => m.c[3]);
  assert.ok(boxAlphas[0] < boxAlphas[3], "older ghosts fade more than newer ghosts");
  // Ticks on x emit drop lines and vertical floor ticks
  const tickLines = items.filter((i): i is LineItem => i.t === "line" && i.node === "st");
  assert.ok(tickLines.length >= 8, "drop lines and ground ticks drawn");
  // Time labels emitted
  const labels = items.filter((i): i is LabelItem => i.t === "label" && i.node === "st");
  assert.equal(labels.length, 4);
});

test("mark computes weighted centre of mass and renders all nine kinds in 2D, 3D, SVG and PNG", () => {
  const b = make({
    a: { type: "sphere", r: 0.2, at: [-1, 0, 0] },
    b: { type: "sphere", r: 0.2, at: [3, 4, 0] },
    com: { type: "mark", kind: "com", of: [{ at: "a", mass: 1 }, { at: "b", mass: 3 }], label: "G" },
    follower: { type: "arrow", at: "com", vec: [0, -1, 0] },
    piv: { type: "mark", kind: "pivot", at: [-3, 0, 0] },
    hng: { type: "mark", kind: "hinge", at: [-2, 0, 0] },
    nod: { type: "mark", kind: "node", at: [-1, 2, 0] },
    ant: { type: "mark", kind: "antinode", at: [0, 2, 0] },
    fix: { type: "mark", kind: "fixed", at: [1, 2, 0] },
    ra: { type: "mark", kind: "right-angle", at: [0, 0, 0], from: [2, 0, 0], to: [0, 2, 0], size: 0.5 },
    eq: { type: "mark", kind: "equal", segments: [[[0, 0, 0], [2, 0, 0]], [[0, 0, 0], [0, 2, 0]]], count: 2 },
    ic: { type: "mark", kind: "instant", at: [2, -2, 0], rays: ["a", "b"] },
  });

  const { sim } = runItems(b, 0);
  // Weighted COM: (1*(-1,0,0) + 3*(3,4,0)) / 4 = (2, 3, 0)
  const comNode = b.scene.byId.get("com")!;
  const comPos = placeOf(comNode, undefined, sim.e).at;
  assert.ok(Math.abs(comPos[0] - 2) < 1e-9 && Math.abs(comPos[1] - 3) < 1e-9, `COM at [2, 3, 0], got ${comPos}`);

  // Follower arrow attaches to the computed COM
  const folPos = placeOf(b.scene.byId.get("follower")!, undefined, sim.e).at;
  assert.ok(Math.abs(folPos[0] - 2) < 1e-9 && Math.abs(folPos[1] - 3) < 1e-9);

  // Right-angle corner sits at [0.5, 0.5, z]
  const items2d = runItems(b, 0, 1).items;
  const raLine = items2d.find((i): i is LineItem => i.t === "line" && i.node === "ra")!;
  assert.ok(raLine && raLine.p.length === 9);
  assert.ok(Math.abs(raLine.p[3] - 0.5) < 1e-6 && Math.abs(raLine.p[4] - 0.5) < 1e-6);

  // Equal with 2 segments x count 2 = 4 hash lines
  assert.equal(items2d.filter((i) => i.t === "line" && i.node === "eq").length, 4);

  // Instant centre with 2 rays has dashed lines
  assert.ok(items2d.filter((i): i is LineItem => i.t === "line" && i.node === "ic" && !!i.dash).length === 2);

  // Every mark renders cleanly in 3D, dark, SVG and PNG
  const s = new Stem(b.doc, { calm: true });
  s.look("3d");
  s.theme = dark;
  const items3d = s.items();
  for (const id of ["com", "piv", "hng", "nod", "ant", "fix", "ra", "eq", "ic"]) {
    assert.ok(items3d.some((i) => i.node === id), `${id} draws in 3D`);
  }
  const svg = toSvg(items3d, s.camera(), { env: s.env, theme: dark, width: 400 });
  assert.ok(svg.includes('stroke-dasharray="7 5"'), "SVG renders dashed construction rays");
  const px = toPixels(items3d, s.camera(), { width: 200, theme: dark, background: "#15191a" });
  assert.equal(px.data.length, px.width * px.height * 4);
});

test("projection decomposes arrows along scene, turned, sloped line and 3D axes with values and units", () => {
  const b = make({
    ramp: { type: "line", points: [[0, 0, 0], [3, 4, 0]] }, // 3-4-5 slope: cos=0.6, sin=0.8
    W: { type: "arrow", at: [1.5, 2, 0], vec: [0, "-W0", 0], len: 0.02, tone: "force", label: "$W$" },
    pSlope: { type: "projection", of: "W", along: "ramp", names: ["$W_\\parallel$", "$W_\\perp$"] },
    v3d: { type: "arrow", at: [0, 0, 0], vec: [3, 4, 2], tone: "velocity", label: "$v$" },
    p3d: { type: "projection", of: "v3d" },
  }, {
    params: { W0: { value: 100, min: 50, max: 200, unit: "N" } },
  });

  const { items, sim } = runItems(b, 0, 1);
  // Along 3-4-5 slope: W_parallel = 100 * 0.8 = 80 N, W_perp = 100 * 0.6 = 60 N
  const slopeLabels = items.filter((i): i is LabelItem => i.t === "label" && i.node === "pSlope").map((l) => plain(l.text, sim.e));
  assert.equal(slopeLabels.length, 2);
  assert.ok(slopeLabels.some((s) => s.includes("80") && s.includes("N")), `expected 80 N in ${slopeLabels}`);
  assert.ok(slopeLabels.some((s) => s.includes("60") && s.includes("N")), `expected 60 N in ${slopeLabels}`);
  // Dashed box lines present
  assert.equal(items.filter((i): i is LineItem => i.t === "line" && i.node === "pSlope" && !!i.dash).length, 2);
  // 3D projection emits 3 labels and 9 dashed box edges
  assert.equal(items.filter((i) => i.t === "label" && i.node === "p3d").length, 3);
  assert.equal(items.filter((i): i is LineItem => i.t === "line" && i.node === "p3d" && !!i.dash).length, 9);
});

test("fbd isolates body in place or aside, moves force tails to body, and draws net force or equilibrium", () => {
  const b = make({
    floor: { type: "box", size: [5, 0.2, 1], at: [0, -0.6, 0] },
    crate: { type: "box", size: [1, 1, 1], at: [0, 0, 0] },
    W: { type: "arrow", at: "crate", vec: [0, "-100", 0], len: 0.02, tone: "force", label: "W" },
    N: { type: "arrow", at: [0, -0.5, 0], body: "crate", vec: [0, "100", 0], len: 0.02, tone: "reaction", label: "N" },
    P: { type: "arrow", at: [-0.5, 0, 0], body: "crate", vec: ["push", 0, 0], len: 0.02, tone: "moment", label: "P" },
    vel: { type: "arrow", at: "crate", vec: [1, 0, 0], tone: "velocity", label: "v" },
    fbdIn: { type: "fbd", of: "crate", show: "on", sum: true },
  }, {
    params: {
      on: { value: 0, options: [{ value: 0, label: "Off" }, { value: 1, label: "On" }] },
      push: { value: 0, min: 0, max: 100, unit: "N" },
    },
  });

  // Off: floor stays at alpha = 1
  const off = runItems(b, 0, 1).items;
  const floorOff = off.find((i): i is MeshItem => i.t === "mesh" && i.node === "floor")!;
  assert.ok(floorOff.c[3] > 0.99);

  // On with push = 0 (equilibrium): floor fades, crate becomes pale with outline, vel fades, sum label reads ΣF = 0
  const sim = new Sim(b.program);
  sim.set("on", 1);
  sim.set("push", 0);
  sim.at(0);
  const runner = new SceneRunner(b.scene, sim);
  const eqItems = runner.items({ theme: light, width: 10, flat: 1 });
  const floorOn = eqItems.find((i): i is MeshItem => i.t === "mesh" && i.node === "floor")!;
  const crateOn = eqItems.find((i): i is MeshItem => i.t === "mesh" && i.node === "crate")!;
  const velOn = eqItems.find((i): i is MeshItem => i.t === "mesh" && i.node === "vel")!;
  assert.ok(floorOn.c[3] < 0.2, "unrelated floor fades in place");
  assert.ok(crateOn.c[3] > 0.2 && crateOn.c[3] < 0.4, "isolated body becomes pale so force tails show through");
  assert.ok(eqItems.some((i): i is LineItem => i.t === "line" && i.node === "fbdIn" && !!i.pieces), "pale body gets an outline");
  assert.ok(velOn.c[3] < 0.2, "velocity arrow is excluded from FBD forces");
  const sumLabel = eqItems.find((i): i is LabelItem => i.t === "label" && i.node === "fbdIn" && i.key.endsWith("sum"))!;
  const sumText = plain(sumLabel.text, sim.e);
  assert.ok(!sumText.includes("$"), `TeX parsed cleanly without $: ${sumText}`);
  assert.ok(sumText.includes("0"), `equilibrium says 0: ${sumText}`);

  // Single force: sum: true does NOT draw a duplicate net force arrow
  const bOne = make({
    crate: { type: "box", size: [1, 1, 1], at: [0, 0, 0] },
    W: { type: "arrow", at: "crate", vec: [0, -1, 0], tone: "force", label: "W" },
    fbd1: { type: "fbd", of: "crate", sum: true },
  });
  const oneItems = runItems(bOne, 0, 1).items;
  assert.equal(oneItems.filter((i): i is LabelItem => i.t === "label" && i.node === "fbd1" && i.key.endsWith("sum")).length, 0, "no duplicate sum arrow for one force");

  // Dashed line renders with gaps in CPU pixel rasteriser
  const bDash = make({
    solid: { type: "line", points: [[-3, 0.5, 0], [3, 0.5, 0]], width: 2, tone: "ink" },
    dashed: { type: "line", points: [[-3, -0.5, 0], [3, -0.5, 0]], width: 2, dash: true, tone: "ink" },
  }, { view: { mode: "2d" } });
  const sDash = new Stem(bDash.doc, { calm: true });
  const pxDash = toPixels(sDash.items(), sDash.camera(), { width: 300, theme: light, background: "#ffffff" });
  const darkCount = (y: number) => {
    let n = 0;
    for (let x = 0; x < pxDash.width; x++) if (pxDash.data[(y * pxDash.width + x) * 4] < 200) n++;
    return n;
  };
  let [topInk, botInk] = [0, 0];
  for (let y = 0; y < pxDash.height / 2; y++) topInk = Math.max(topInk, darkCount(y));
  for (let y = Math.floor(pxDash.height / 2); y < pxDash.height; y++) botInk = Math.max(botInk, darkCount(y));
  assert.ok(topInk > 80 && botInk > 30 && botInk < topInk * 0.78, `dashed line has visible gaps (${botInk} vs ${topInk})`);

  // On with push = 60 N: net force label shows 60
  sim.set("push", 60);
  sim.at(0);
  const netItems = runner.items({ theme: light, width: 10, flat: 1 });
  const netLabel = netItems.find((i): i is LabelItem => i.t === "label" && i.node === "fbdIn" && i.key.endsWith("sum"))!;
  assert.ok(plain(netLabel.text, sim.e).includes("60"));

  // Aside mode: keeps floor bright and translates copied body by [4, 0, 0]
  const bAside = make({
    floor: { type: "box", size: [5, 0.2, 1], at: [0, -0.6, 0] },
    crate: { type: "box", size: [1, 1, 1], at: [0, 0, 0] },
    W: { type: "arrow", at: "crate", vec: [0, -1, 0], tone: "force", label: "W" },
    fbdOut: { type: "fbd", of: "crate", aside: [4, 0, 0], sum: true, label: "Crate FBD" },
  });
  const asideItems = runItems(bAside, 0, 1).items;
  assert.ok(asideItems.find((i): i is MeshItem => i.t === "mesh" && i.node === "floor")!.c[3] > 0.99);
  const copiedCrate = asideItems.find((i): i is MeshItem => i.t === "mesh" && i.node === "fbdOut" && i.geo.inset === 1 && Math.abs(i.m[12] - 4) < 1e-6);
  assert.ok(copiedCrate, "moved-aside FBD copies body at x = 4");
});

test("a none value in a line curve or points leaves a gap instead of dropping the whole line", () => {
  const b = make({
    curved: {
      type: "line",
      curve: { over: { s: [0, 4, 20] }, at: ["s", "s > 1.5 && s < 2.5 ? none : sin(s)", 0] },
      color: "s",
      range: [0, 4],
      label: "Split curve",
    },
    broken: {
      type: "line",
      points: [[0, 0, 0], [1, 1, 0], [1.5, "none", 0], [2, 2, 0], [2.5, "none", 0], [3, 1, 0], [4, 0, 0]],
    },
  });
  const { items } = runItems(b, 0, 1);
  const curved = items.filter((i): i is LineItem => i.t === "line" && i.node === "curved");
  assert.equal(curved.length, 2, `expected 2 finite runs for curved line, got ${curved.length}`);
  for (const seg of curved) {
    assert.ok(seg.p.length >= 6 && seg.p.every(Number.isFinite));
    assert.equal(seg.col?.length, seg.p.length, "per-vertex color matches segment length");
  }
  const label = items.find((i): i is LabelItem => i.t === "label" && i.node === "curved");
  assert.ok(label && label.at.every(Number.isFinite), "label falls back to a finite point");

  const broken = items.filter((i): i is LineItem => i.t === "line" && i.node === "broken");
  assert.equal(broken.length, 2, `isolated point between two nones is skipped; expected 2 runs, got ${broken.length}`);
  assert.deepEqual([...broken[0].p], [0, 0, 0, 1, 1, 0]);
  assert.deepEqual([...broken[1].p], [3, 1, 0, 4, 0, 0]);
});
