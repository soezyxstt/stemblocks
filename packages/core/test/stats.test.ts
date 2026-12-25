import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { light, dark } from "../src/look.ts";
import { placeOf, portsOf } from "../src/place.ts";
import { SceneRunner } from "../src/scene.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const makeDoc = (nodes: Record<string, unknown>, more: Record<string, unknown> = {}): StemDoc => ({
  stem: 1,
  id: "stats-test",
  title: "Stats test",
  about: "Test document for springFit, crowd and pile.",
  nodes,
  ...more,
}) as unknown as StemDoc;

const val = (s: Stem, name: string) => s.env[s.block.program.scope.slots.get(name)!];
const near = (a: number, b: number, tol = 1e-9, label = "") =>
  assert.ok(Math.abs(a - b) <= tol, `${label ? label + ": " : ""}${a} != ${b} (diff ${Math.abs(a - b)})`);

test("springFit rod mode computes exact least-squares line, spring energy, R^2, leverage and ghost fit", () => {
  // x = [0, 1, 2, 3], y = [1, 3, 2, 5] => xMean = 1.5, yMean = 2.75, Sxx = 5, Sxy = 5.5, Syy = 8.75
  // Exact OLS: b = 1.1, a = 1.1, resid = [-0.1, 0.8, -1.3, 0.6], SSE = 2.70, energy = 1.35
  const doc = makeDoc(
    { rig: { type: "springFit", x: [0, 1, 2, 3], y: [1, 3, 2, 5], mark: 3, ghost: true } },
    {
      vars: {
        a: "rig_intercept()",
        b: "rig_slope()",
        sse: "rig_sse()",
        en: "rig_energy()",
        r2: "rig_r2()",
        h0: "rig_leverage(0)",
        h1: "rig_leverage(1)",
        h2: "rig_leverage(2)",
        h3: "rig_leverage(3)",
        r0: "rig_resid(0)",
        ga: "rig_ghostIntercept()",
        gb: "rig_ghostSlope()",
      },
    },
  );
  const s = new Stem(doc);
  near(val(s, "a"), 1.1, 1e-10, "intercept");
  near(val(s, "b"), 1.1, 1e-10, "slope");
  near(val(s, "sse"), 2.7, 1e-10, "sse");
  near(val(s, "en"), 1.35, 1e-10, "energy");
  near(val(s, "r2"), 1 - 2.7 / 8.75, 1e-10, "r2");
  near(val(s, "h0"), 0.7, 1e-10, "h0");
  near(val(s, "h1"), 0.3, 1e-10, "h1");
  near(val(s, "h0") + val(s, "h1") + val(s, "h2") + val(s, "h3"), 2, 1e-10, "trace(H)");
  near(val(s, "r0"), -0.1, 1e-10, "resid(0)");
  // Ghost without point 3 ([0,1], [1,3], [2,2]): xMean=1, yMean=2, Sxx=2, Sxy=1 => b=0.5, a=1.5
  near(val(s, "gb"), 0.5, 1e-10, "ghostSlope");
  near(val(s, "ga"), 1.5, 1e-10, "ghostIntercept");

  // Ports exist and resolve cleanly
  const node = s.block.scene.byId.get("rig")!;
  for (const port of portsOf(node)) assert.ok(placeOf(node, port, s.env).at.every(Number.isFinite), port);
});

test("springFit settles smoothly over time and L1 resists a vertical outlier while yielding to extreme leverage", () => {
  // 6 collinear points + 1 vertical outlier at x = 6 (lever arm 3 < sum of others 9): L1 stays exact at slope 1
  const xs = [0, 1, 2, 3, 4, 5, 6];
  const ys = [0, 1, 2, 3, 4, 5, 30];
  // Extreme leverage outlier at x = 10 (lever arm 8 > sum of others 6): exact L1 minimum has slope 3.5 (loss 15 < 20)
  const xsLev = [0, 1, 2, 3, 4, 10];
  const ysLev = [0, 1, 2, 3, 4, 30];
  const doc = makeDoc(
    {
      l2: { type: "springFit", x: xs, y: ys, loss: "l2", settle: "t", start: [0, 0] },
      l1: { type: "springFit", x: xs, y: ys, loss: "l1", at: [0, -4.5, 0] },
      l1Lev: { type: "springFit", x: xsLev, y: ysLev, loss: "l1", at: [0, -9, 0] },
    },
    {
      time: { duration: 6, unit: "s" },
      vars: { b2: "l2_slope()", e2: "l2_energy()", b1: "l1_slope()", b1Lev: "l1Lev_slope()" },
    },
  );
  const s = new Stem(doc);
  s.sim.at(0);
  near(val(s, "b2"), 0, 1e-9, "starts flat");
  const eStart = val(s, "e2");
  s.sim.at(6);
  assert.ok(val(s, "e2") < eStart, "spring energy falls as rod settles");
  assert.ok(val(s, "b2") > 3.5, `expected L2 slope > 3.5, got ${val(s, "b2")}`);
  near(val(s, "b1"), 1, 1e-4, "L1 resists vertical outlier");
  near(val(s, "b1Lev"), 3.5, 1e-4, "L1 exact global optimum under extreme leverage");
});

test("springFit trolley mode satisfies Steiner parallel-axis energy identity", () => {
  const xs = [1, 2, 6]; // mean = 3, median = 2, Sxx = 4+1+9 = 14, around mu=0: 1+4+36 = 41 = 14 + 3*(3-0)^2
  const doc = makeDoc(
    {
      clamped: { type: "springFit", mode: "trolley", x: xs, clamp: 0 },
      free: { type: "springFit", mode: "trolley", x: xs, anchor: 0, at: [0, -2, 0] },
      med: { type: "springFit", mode: "trolley", x: xs, loss: "l1", at: [0, -4, 0] },
    },
    {
      vars: {
        sseC: "clamped_sse()",
        sseF: "free_sse()",
        cF: "free_center()",
        cM: "med_center()",
      },
    },
  );
  const s = new Stem(doc);
  near(val(s, "cF"), 3, 1e-10, "free mean");
  near(val(s, "cM"), 2, 1e-10, "L1 median");
  near(val(s, "sseF"), 14, 1e-10, "free SSE");
  near(val(s, "sseC"), 41, 1e-10, "clamped SSE");
  near(val(s, "sseC"), val(s, "sseF") + 3 * val(s, "cF") ** 2, 1e-10, "Steiner identity");
});

test("pile computes exact count, mean, SD and threshold counts, and renders in 2D and 3D", () => {
  const doc = makeDoc(
    {
      p: {
        type: "pile",
        values: [1, 2, 2, 3, 4],
        range: [0, 5],
        step: 0.5,
        cut: 2.5,
        mark: 2.4,
        density: "exp(-0.5*((px - 2.4)/1.1)^2)/(sqrt(tau)*1.1)",
      },
    },
    {
      vars: {
        cnt: "p_count()",
        mu: "p_mean()",
        sd: "p_sd()",
        hi: "p_above()",
        lo: "p_below()",
        v3: "p_value(3)",
      },
    },
  );
  const s = new Stem(doc);
  near(val(s, "cnt"), 5, 1e-10);
  near(val(s, "mu"), 2.4, 1e-10);
  near(val(s, "sd"), Math.sqrt(1.3), 1e-10);
  near(val(s, "hi"), 2, 1e-10);
  near(val(s, "lo"), 3, 1e-10);
  near(val(s, "v3"), 3, 1e-10);
  const runner = new SceneRunner(s.block.scene, s.sim);
  for (const flat of [0, 1]) {
    for (const theme of [light, dark]) {
      const items = runner.items({ theme, width: 10, flat });
      assert.ok(items.length > 0);
    }
  }
  // Cut falling inside a bin colours each ball by its own value, agreeing strictly with _above()
  const splitDoc = makeDoc(
    { p: { type: "pile", values: [0.1, 0.2, 0.3, 0.6, 0.7, 0.8], range: [0, 1], step: 1, cut: 0.5, aboveTone: "force", tone: "velocity" } },
    { vars: { hi: "p_above()" } },
  );
  const ss = new Stem(splitDoc);
  const itemsSplit = new SceneRunner(ss.block.scene, ss.sim).items({ theme: light, width: 8, flat: 1 });
  const ballsMesh = itemsSplit.find((it) => it.t === "mesh" && it.n === 6);
  assert.ok(ballsMesh && ballsMesh.t === "mesh");
  const aboveCol = light.tones.force;
  let redCount = 0;
  for (let i = 0; i < 6; i++) {
    if (Math.abs(ballsMesh.c[i * 4] - aboveCol[0]) < 1e-4 && Math.abs(ballsMesh.c[i * 4 + 1] - aboveCol[1]) < 1e-4) redCount++;
  }
  assert.equal(redCount, val(ss, "hi"));
  assert.equal(redCount, 3);

  const rep = check(doc);
  assert.deepEqual(rep.issues.filter((i) => i.level === "error"), []);
});

test("crowd counts rooms, kinds and shares accurately and exposes room ports", () => {
  const doc = makeDoc(
    {
      pop: {
        type: "crowd",
        count: 40,
        look: "people",
        rooms: [
          { id: "left", at: [-2, 0], size: [2.4, 2], label: "Left" },
          { id: "right", at: [2, 0], size: [2.4, 2], shape: "circle", label: "Right" },
        ],
        where: "i < 10 ? 0 : 1",
        from: "0",
        progress: "clamp(t, 0, 1)",
        kind: "i % 2",
        sort: "clamp(t - 1, 0, 1)",
      },
    },
    {
      time: { duration: 2, unit: "s" },
      vars: {
        tot: "pop_total()",
        r0: "pop_in(0)",
        r1: "pop_in(1)",
        k01: "pop_kind_in(0, 1)",
        sh1: "pop_share(1, 1)",
      },
    },
  );
  const s = new Stem(doc);
  // Before transition starts, present counts reflect the starting room, not destination
  s.sim.at(0);
  near(val(s, "r0"), 40);
  near(val(s, "r1"), 0);
  // After arrival, counts reflect destination rooms
  s.sim.at(1.5);
  near(val(s, "tot"), 40);
  near(val(s, "r0"), 10);
  near(val(s, "r1"), 30);
  near(val(s, "k01"), 5);
  near(val(s, "sh1"), 0.5);
  const node = s.block.scene.byId.get("pop")!;
  assert.deepEqual(portsOf(node), ["left", "right"]);
  assert.deepEqual(placeOf(node, "left", s.env).at, [-2, 0, 0]);
  assert.deepEqual(placeOf(node, "right", s.env).at, [2, 0, 0]);
  const rep = check(doc);
  assert.deepEqual(rep.issues.filter((i) => i.level === "error"), []);
});

test("pile fulcrum, clip overflow counts and crowd trace work cleanly, including under Pin", () => {
  const doc = makeDoc(
    {
      p: {
        type: "pile",
        values: "vals[i]",
        count: 6,
        range: [0, 10],
        step: 2,
        fulcrum: true,
        clip: true,
        cap: 6,
      },
      c: {
        type: "crowd",
        count: 6,
        look: "dots",
        trace: true,
        cols: 3,
        rooms: [
          { id: "a", at: [-2, 0], size: [2, 1.5] },
          { id: "b", at: [2, 0], size: [2, 1.5] },
        ],
        from: "0",
        where: "1",
        progress: "clamp(t, 0, 1)",
        kind: "i % 2",
      },
    },
    {
      time: { duration: 2, unit: "s" },
      params: { shift: { value: 0, min: 0, max: 5 } },
      lists: { vals: { count: 6, expr: "i*3 - 2 + shift" } }, // at shift=0: [-2, 1, 4, 7, 10, 13] -> under=1, over=1, mean=5.5
      vars: {
        mu: "p_mean()",
        ov: "p_over()",
        un: "p_under()",
      },
    },
  );
  const s = new Stem(doc);
  s.sim.at(1.5);
  near(val(s, "mu"), 5.5, 1e-6);
  near(val(s, "ov"), 1);
  near(val(s, "un"), 1);
  const runner = new SceneRunner(s.block.scene, s.sim);
  const items = runner.items({ theme: light, width: 10, flat: 1 });
  // pile clip keeps 4 in-range balls (not 6) + 1 fulcrum triangle
  const pileMeshes = items.filter((it): it is Extract<typeof it, { t: "mesh" }> => it.t === "mesh" && it.node === "p");
  assert.ok(pileMeshes.some((m) => m.n === 4));
  assert.ok(pileMeshes.some((m) => m.n === 1));
  // crowd trace leaves pale copies in starting room, so 6 live + 6 trace = 12 drawn across 2 shapes (3+3 each), plus 2 room boxes
  const crowdMeshes = items.filter((it): it is Extract<typeof it, { t: "mesh" }> => it.t === "mesh" && it.node === "c" && it.n >= 3);
  assert.equal(crowdMeshes.length, 2);
  assert.equal(crowdMeshes.reduce((q, it) => q + it.n, 0), 12);

  // Pinning shift=0 and moving shift=4 must keep distinct pinned vs live states
  s.pin();
  s.set({ shift: 4 });
  s.sim.at(1.5);
  near(val(s, "mu"), 9.5, 1e-6);
  assert.ok(s.pinned);
  const pinnedEnv = s.pinned!.at(1.5);
  assert.ok(Math.abs(pinnedEnv[s.block.program.scope.slots.get("mu")!] - 5.5) < 1e-6);
});

test("performance: 1,000-item pile and 1,000-item crowd stay well under 1 ms per frame", () => {
  const pileDoc = makeDoc(
    {
      p: { type: "pile", values: "xs[i]", count: 1000, shown: "floor(200 + 800*t/10)", range: [-4, 4], step: 0.25, cut: 1.5 },
    },
    {
      time: { duration: 10, unit: "s" },
      lists: { xs: { count: 1000, expr: "rnorm(i, 7)" } },
    },
  );
  const sp = new Stem(pileDoc);
  const pileRun = new SceneRunner(sp.block.scene, sp.sim);
  // Warm up JIT with real time progression (un-memoized redraws)
  for (let k = 0; k < 20; k++) { sp.sim.at((k + 0.1) * 0.4); pileRun.items({ theme: light, width: 10, flat: 1 }); }
  const FRAMES = 60;
  const pileTimes: number[] = [];
  for (let k = 0; k < FRAMES; k++) {
    sp.sim.at(((k + 0.5) / FRAMES) * 10);
    const t0 = performance.now();
    const items = pileRun.items({ theme: light, width: 10, flat: 1 });
    pileTimes.push(performance.now() - t0);
    assert.ok(items.some((it) => it.t === "mesh" && it.n >= 200));
  }
  pileTimes.sort((a, b) => a - b);
  const pileMs = pileTimes[FRAMES >> 1];
  assert.ok(pileMs < 1.0, `1000-item pile median ${pileMs.toFixed(3)} ms/frame (limit 1 ms)`);

  const crowdDoc = makeDoc(
    {
      c: {
        type: "crowd",
        count: 1000,
        look: "dots",
        rooms: [
          { id: "a", at: [-2.6, 0], size: [4.2, 3.2] },
          { id: "b", at: [2.6, 0], size: [4.2, 3.2] },
        ],
        where: "rm[i]",
        from: "0",
        progress: "clamp(t/5, 0, 1)",
        kind: "kd[i]",
        sort: "clamp((t - 5)/5, 0, 1)",
      },
    },
    {
      time: { duration: 10, unit: "s" },
      lists: {
        rm: { count: 1000, expr: "hash01(i, 1) < 0.4 ? 0 : 1" },
        kd: { count: 1000, expr: "hash01(i, 2) < 0.25 ? 1 : 0" },
      },
    },
  );
  const sc = new Stem(crowdDoc);
  const crowdRun = new SceneRunner(sc.block.scene, sc.sim);
  for (let k = 0; k < 20; k++) { sc.sim.at((k + 0.1) * 0.4); crowdRun.items({ theme: light, width: 12, flat: 1 }); }
  const crowdTimes: number[] = [];
  for (let k = 0; k < FRAMES; k++) {
    sc.sim.at(((k + 0.5) / FRAMES) * 10);
    const t1 = performance.now();
    const items = crowdRun.items({ theme: light, width: 12, flat: 1 });
    crowdTimes.push(performance.now() - t1);
    // Two distinct shape meshes (spheres for kind 0, rounded boxes for kind 1) totalling 1,000 items
    const meshes = items.filter((it): it is Extract<typeof it, { t: "mesh" }> => it.t === "mesh" && it.n > 10);
    assert.equal(meshes.length, 2);
    assert.equal(meshes.reduce((q, it) => q + it.n, 0), 1000);
  }
  crowdTimes.sort((a, b) => a - b);
  const crowdMs = crowdTimes[FRAMES >> 1];
  assert.ok(crowdMs < 1.0, `1000-item crowd median ${crowdMs.toFixed(3)} ms/frame (limit 1 ms)`);
  console.log(`Perf median: pile(1000) = ${pileMs.toFixed(3)} ms/frame, crowd(1000) = ${crowdMs.toFixed(3)} ms/frame`);
});
