import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, type Block } from "../src/block.ts";
import { check } from "../src/check.ts";
import { hullFrame, layerOf, wellSpan } from "../src/ground.ts";
import { slicesOf } from "../src/slices.ts";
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

const lift = (items: ReturnType<typeof run>["items"], id: string) => items.filter((i) => i.t === "mesh" && i.node === id);
/** Height of the upper edge of a flat strip at x, read from its corners */
const topOf = (items: ReturnType<typeof run>["items"], id: string, x: number) => {
  let best = -Infinity;
  for (const i of lift(items, id)) if (i.t === "mesh") {
    const at: [number, number][] = [];
    for (let k = 0; k < i.geo.c.length; k += 3) at.push([i.geo.c[k], i.geo.c[k + 1]]);
    const up = new Map<number, number>();
    for (const [a, y] of at) up.set(a, Math.max(up.get(a) ?? -Infinity, y));
    const xs = [...up.keys()].sort((a, b) => a - b);
    for (let k = 1; k < xs.length; k++) if (x >= xs[k - 1] && x <= xs[k]) best = Math.max(best, up.get(xs[k - 1])! + ((up.get(xs[k])! - up.get(xs[k - 1])!) * (x - xs[k - 1])) / (xs[k] - xs[k - 1] || 1));
  }
  return best;
};

test("the top of a layer may be a function of the document, also while something in it moves", () => {
  for (const expr of ["2*clamp(x/5, 0, 1)", "2*clamp(x/5, 0, 1) + 0*t"]) {
    const { items } = run({ ...base, time: { duration: 4 }, fns: { yt: { args: ["x"], expr } }, nodes: { hill: { type: "stratum", kind: "clay", width: 12, top: "yt(x)", bottom: -2 } } }, 1);
    for (const x of [-4, 1, 2.5, 5, 5.9]) assert.ok(Math.abs(topOf(items, "hill", x) - 2 * Math.min(1, Math.max(0, x / 5))) < 0.012, `${expr} at ${x}: ${topOf(items, "hill", x)}`);
  }
});
test("other parts that set a name by themselves read functions as well", () => {
  const { items } = run({ ...base, time: { duration: 4 }, fns: { A: { args: ["d"], expr: "0.5*exp(-d) + 0*t" } }, nodes: {
    sea: { type: "water", kind: "sea", width: 10, level: 0, thick: 3 }, drops: { type: "orbit", layer: "sea", cols: 1, depths: [0, 2], rx: "A(d)", phase: 0 },
  } }, 1);
  const beads = lift(items, "drops").flatMap((i) => (i.t === "mesh" ? Array.from({ length: i.n }, (_, k) => i.m[k * 16 + 13]) : []));
  near(beads.sort((a, b) => b - a), [0.5, -2 + 0.5 * Math.exp(-2)], 1e-5);
});
test("a layer is sampled more finely beside a corner and nowhere else", () => {
  const corners = (top: string) => {
    const m = lift(run({ ...base, nodes: { a: { type: "stratum", kind: "clay", width: 12, top, bottom: -3 } } }).items, "a")[0];
    return m.t === "mesh" ? m.geo : assert.fail();
  };
  const even = corners("0.3*cos(0.6*x)").c.length;
  assert.equal(corners("x/8").c.length, even, "a smooth curve costs nothing more");
  const kinked = corners("2*clamp((x - 0.05)/1.1, 0, 1)");
  assert.ok(kinked.c.length > even && kinked.c.length < even * 1.6, `${kinked.c.length} against ${even}`);
  const { items } = run({ ...base, nodes: { a: { type: "stratum", kind: "clay", width: 12, top: "2*clamp((x - 0.05)/1.1, 0, 1)", bottom: -3 } } });
  for (const x of [0, 0.05, 0.1, 1.1, 1.15, 1.2]) assert.ok(Math.abs(topOf(items, "a", x) - 2 * Math.min(1, Math.max(0, (x - 0.05) / 1.1))) < 0.02, `at ${x}: ${topOf(items, "a", x)}`);
});

const wells = { clay: { type: "stratum", kind: "clay", width: 12, top: 0, thick: 2 }, sand: { type: "stratum", kind: "sand", under: "clay", thick: 2 } };
test("a pressure level, and the pipes and the well that show it", () => {
  const { b, r, sim, items } = run({ ...base, params: { Q: { value: 1, min: 0, max: 1 } }, nodes: {
    ...wells,
    now: { type: "water", kind: "pressure", across: "sand", level: "-1 + 0.1*x", label: "Level" },
    p: { type: "piezometer", x: 3, to: "sand", into: 0.25 },
    q: { type: "piezometer", x: -3, to: "sand", level: -9, height: 0.5 },
    w: { type: "well", from: "clay", to: "sand", reads: "now", flow: 0.2, on: "Q" },
    dot: { type: "sphere", r: 0.1, at: "p.level" }, dot2: { type: "sphere", r: 0.1, at: "w.level" },
  } });
  const look = (id: string) => b.scene.byId.get(id);
  const p = wellSpan(look("p")!, sim.e, look);
  // It takes the only level across its layer, and stands out of the highest layer
  assert.ok(Math.abs(p.yLevel! - -0.7) < 1e-9 && Math.abs(p.yTop - 0.35) < 1e-9 && Math.abs(p.yBot - -2.5) < 1e-9, JSON.stringify(p));
  const q = wellSpan(look("q")!, sim.e, look);
  assert.ok(q.yLevel === q.yBot && Math.abs(q.yTop - 0.5) < 1e-9, "water stands no lower than the end of the pipe");
  near(r.placeOf("dot"), [3, -0.7, 0]);
  near(r.placeOf("dot2"), [0, -1, 0]);
  const line = items.find((i) => i.t === "line" && i.node === "now");
  assert.ok(line?.t === "line" && !line.dash, "a pressure level is a solid line");
  const cones = (n: number) => {
    sim.set("Q", n);
    sim.at(0);
    return lift(r.items({ theme: light, width: 12, flat: 1 }), "w").reduce((s, i) => s + (i.t === "mesh" ? i.n : 0), 0);
  };
  assert.ok(cones(1) > cones(0), "arrows only while the pump is on");
});
test("a pipe without a level says what to do", () => {
  const say = (nodes: object) => (compileBlock({ ...base, nodes: { ...wells, ...nodes } } as StemDoc) as Block).issues.map((i) => `${i.path} ${i.message} ${i.hint ?? ""}`).join("\n");
  assert.match(say({ p: { type: "piezometer", to: "sand" } }), /nodes\.p A piezometer needs the level.*"kind": "pressure"/);
  const two = { a: { type: "water", kind: "pressure", across: "sand", level: 0 }, b: { type: "water", kind: "pressure", across: "sand", level: 1 } };
  assert.match(say({ ...two, p: { type: "piezometer", to: "sand" } }), /one of a, b/);
  assert.equal(say({ ...two, p: { type: "piezometer", to: "sand", reads: "b" } }), "");
});

const slope = { top: "3*clamp(x/5, 0, 1)", circle: { at: [1.6, 5.6], r: 6 }, count: 10 };
test("slices end where the circle meets the ground, and turn about its centre", () => {
  const { b, sim, r } = run({ ...base, params: { a: { value: 0, min: 0, max: 1 } }, nodes: {
    soil: { type: "stratum", kind: "clay", width: 18, top: "3*clamp(x/5, 0, 1)", bottom: -2, without: "body" },
    body: { type: "slices", ...slope, chosen: 4, turn: "a" },
    mid: { type: "group", at: "body.mid" }, base: { type: "group", at: "body.base" }, centre: { type: "group", at: "body.centre" },
  } });
  const node = b.scene.byId.get("body")!;
  const B = slicesOf(node, sim.e);
  const [from, to] = [1.6 - Math.sqrt(36 - 5.6 ** 2), 1.6 + Math.sqrt(36 - 2.6 ** 2)];
  assert.ok(Math.abs(B.from - from) < 1e-6 && Math.abs(B.to - to) < 1e-6, `${B.from} to ${B.to}, not ${from} to ${to}`);
  const x = from + (3.5 * (to - from)) / 10;
  const low = 5.6 - Math.sqrt(36 - (x - 1.6) ** 2);
  near(r.placeOf("base")!.slice(0, 2), [x, low], 1e-6);
  near(r.placeOf("mid")!.slice(0, 2), [x, (low + (3 * x) / 5) / 2], 1e-6);
  // The body and the hole in the layer have the same edge
  const look = (id: string) => b.scene.byId.get(id);
  const L = layerOf(look("soil")!, sim.e, look);
  for (const q of [from - 0.5, x, 5, to - 0.01]) assert.ok(Math.abs(L.topAt(q) - (q > from ? 5.6 - Math.sqrt(36 - (q - 1.6) ** 2) : 3 * Math.max(0, Math.min(1, q / 5)))) < 1e-9);
  // Clockwise: what is right of the centre and below it goes down and to the left
  const before = r.placeOf("base")!;
  sim.set("a", 0.3);
  sim.at(0);
  const after = r.placeOf("base")!;
  const [c, s] = [Math.cos(0.3), Math.sin(0.3)];
  const [dx, dy] = [before[0] - 1.6, before[1] - 5.6];
  near(after.slice(0, 2), [1.6 + dx * c + dy * s, 5.6 - dx * s + dy * c], 1e-6);
  assert.ok(after[0] < before[0]);
});
test("the area of the slices is the area between ground and arc, and water fills its share", () => {
  const area = (nodes: object, id: string, k: number) => {
    const m = lift(run({ ...base, nodes } as StemDoc).items, id)[k];
    if (m?.t !== "mesh") return 0;
    const { c, i } = m.geo;
    let sum = 0;
    // The front face only
    for (let q = 0; q < i.length; q += 3) {
      const [a, b, d] = [i[q] * 3, i[q + 1] * 3, i[q + 2] * 3];
      const s = ((c[b] - c[a]) * (c[d + 1] - c[a + 1]) - (c[d] - c[a]) * (c[b + 1] - c[a + 1])) / 2;
      if (s > 0) sum += s;
    }
    return sum;
  };
  const [from, to] = [1.6 - Math.sqrt(36 - 5.6 ** 2), 1.6 + Math.sqrt(36 - 2.6 ** 2)];
  let want = 0;
  for (let k = 0; k < 20000; k++) {
    const x = from + ((k + 0.5) * (to - from)) / 20000;
    want += ((3 * Math.max(0, Math.min(1, x / 5)) - 5.6 + Math.sqrt(36 - (x - 1.6) ** 2)) * (to - from)) / 20000;
  }
  const got = area({ body: { type: "slices", ...slope } }, "body", 0);
  assert.ok(Math.abs(got / want - 1) < 0.003, `${got} against ${want}`);
  assert.ok(Math.abs(area({ body: { type: "slices", ...slope, wet: 0.4 } }, "body", 1) / want - 0.4) < 0.003);
  assert.equal(lift(run({ ...base, nodes: { body: { type: "slices", ...slope, gap: 0.05 } } }).items, "body").reduce((n, i) => n + (i.t === "mesh" ? i.n : 0), 0), 10, "with a gap each slice stands alone");
});
test("slices say what is missing", () => {
  const say = (n: object) => (compileBlock({ ...base, nodes: { b: { type: "slices", top: 0, ...n } } } as StemDoc) as Block).issues.map((i) => `${i.path} ${i.message}`).join("\n");
  assert.match(say({}), /needs? a slip surface/i);
  assert.match(say({ bottom: "-1" }), /nodes\.b\.from .*needs `from`/);
  assert.match(say({ bottom: "-1", from: -1, to: 1, turn: 1 }), /Only a body on a circle can turn/);
});

test("attached strata, water, wells, hulls, orbits and seepage follow a layer shifted by at", () => {
  const { items, r } = run({
    ...base,
    nodes: {
      cap: { type: "stratum", kind: "clay", width: 4, top: "2 + 0.4*x", thick: 1, at: [5, 1, 0], label: "Cap" },
      sand: { type: "stratum", kind: "sand", under: "cap", thick: 1.5, label: "Sand" },
      sea: { type: "water", kind: "sea", above: "cap", level: 4.5, label: "Sea" },
      wt: { type: "water", kind: "table", across: "sand", level: 1.5, label: "WT" },
      w: { type: "well", from: "cap", to: "sand", x: 6 },
      ship: { type: "hull", on: "sea", x: 5, draft: 0.5 },
      drops: { type: "orbit", layer: "sea", rows: 2, cols: 3, rx: 0.1, phase: 0 },
      seep: { type: "seepage", layer: "sand", field: [1, 0.4], lines: 3, beads: 0 },
      pLeft: { type: "sphere", r: 0.05, at: "sand.left" },
      pRight: { type: "sphere", r: 0.05, at: "sand.right" },
      wTop: { type: "sphere", r: 0.05, at: "w.top" },
      wl: { type: "sphere", r: 0.05, at: "ship.waterline" },
    },
  });
  const xSpan = (id: string) => {
    let [lo, hi] = [Infinity, -Infinity];
    for (const it of items) if (it.node === id && it.t === "line") for (let i = 0; i < it.p.length; i += 3) {
      lo = Math.min(lo, it.p[i]);
      hi = Math.max(hi, it.p[i]);
    }
    return [lo, hi];
  };
  for (const id of ["cap", "sand", "sea", "wt"]) {
    const [lo, hi] = xSpan(id);
    assert.ok(Math.abs(lo - 3) < 0.08 && Math.abs(hi - 7) < 0.08, `${id} x span [${lo}, ${hi}] should be [3, 7]`);
  }
  const [seepLo, seepHi] = xSpan("seep");
  assert.ok(Math.abs(seepLo - 3.04) < 0.05 && seepHi > 6.5 && seepHi <= 7.01, `seep x span [${seepLo}, ${seepHi}] should lie inside [3, 7]`);
  const [orbLo, orbHi] = xSpan("drops");
  assert.ok(orbLo > 3 && orbHi < 7, `orbit x span [${orbLo}, ${orbHi}] should sit inside [3, 7]`);
  // At world x = 6 (local x = 1 on cap): cap top is 1 + (2 + 0.4*1) = 3.4
  near(r.placeOf("wTop"), [6, 3.4, 0], 1e-5);
  // Sand left/right ports sit at x = 3 and x = 7, matching cap
  near(r.placeOf("pLeft")!.slice(0, 1), [3], 1e-5);
  near(r.placeOf("pRight")!.slice(0, 1), [7], 1e-5);
  near(r.placeOf("wl"), [5, 4.5, 0], 1e-5);
});
