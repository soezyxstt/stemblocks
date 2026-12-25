import assert from "node:assert/strict";
import { test } from "node:test";
import { moment } from "../src/agent.ts";
import { compileBlock } from "../src/block.ts";
import { check } from "../src/check.ts";
import { applyPatch } from "../src/patch.ts";
import { samplePlot } from "../src/plot.ts";
import { Stem } from "../src/stem.ts";
import { MAX_TRIALS, plotParam, trialCellValue, trialColumns, trialCurveAlike, trialDots, trialLayout, trialTimeCurves, trialUsesTime, withTrialRange } from "../src/trials.ts";
import type { StemDoc } from "../src/types.ts";
import { uiOf } from "../src/ui.ts";

const doc = {
  stem: 1,
  id: "spring-cart",
  title: "Spring cart",
  about: "A cart pushed by a spring whose force depends on stiffness and mass.",
  params: {
    k: { label: "Stiffness", value: 20, min: 5, max: 80, step: 5, unit: "N/m" },
    m: { label: "Mass", value: 2, min: 0.5, max: 8, step: 0.5, unit: "kg" },
  },
  vars: {
    omega: { expr: "sqrt(k/m)", label: "Frequency", unit: "rad/s" },
    x: { expr: "cos(omega*t)", label: "Position", unit: "m" },
  },
  time: { duration: 4, unit: "s" },
  nodes: {
    cart: { type: "box", at: ["x", 0, 0], size: [0.5, 0.3, 0.3], label: "Cart" },
  },
  plots: {
    motion: { title: "Position over time", y: ["x"] },
    sweep: { title: "Frequency vs stiffness", over: { k: [5, 80] }, y: ["omega"] },
    localParam: { title: "Frequency vs stiffness (local)", over: { u: [5, 80] }, now: "k", y: ["sqrt(u/m)"] },
  },
  readouts: ["omega", "x"],
  story: [
    { id: "intro", title: "Start", say: "Frequency is {omega:2}." },
    {
      id: "guess",
      title: "Predict",
      say: "At stiffer k, frequency is {omega:2}.",
      at: 0,
      until: 2,
      set: { k: 80 },
      ask: {
        question: "What happens when k is four times larger?",
        options: [
          { text: "Frequency doubles", reply: "Yes, {omega:2}.", right: true },
          { text: "Frequency stays the same", reply: "No, {omega:2}.", right: false },
        ],
      },
    },
  ],
} as unknown as StemDoc;

const made = (patch: Record<string, unknown> = {}) => new Stem(applyPatch(doc, patch) as StemDoc, { calm: true });

test("trials save only on demand, hold changed settings and readouts, and restore settings and moment", () => {
  const s = made();
  assert.equal(s.trials.length, 0);
  // Changing settings or time never saves automatically
  s.set({ k: 40 });
  s.seek(1.5);
  assert.equal(s.trials.length, 0);

  const t1 = s.saveTrial();
  assert.ok(t1);
  assert.equal(t1.params.k, 40);
  assert.equal(t1.params.m, 2);
  assert.deepEqual(t1.changed, ["k"]);
  assert.equal(t1.t, 1.5);
  assert.ok(Math.abs(t1.values.omega - Math.sqrt(20)) < 1e-6);

  s.set({ k: 80, m: 1 });
  s.seek(0.25);
  const t2 = s.saveTrial();
  assert.ok(t2);
  assert.equal(s.trials.length, 2);

  // Columns include changed params (k, m), time (since t > 0), and readouts
  const cols = trialColumns(s.block, s.trials);
  assert.deepEqual(cols.map((c) => c.key), ["k", "m", "t", "omega", "x"]);
  assert.equal(trialCellValue(t1, cols[0]), 40);
  assert.equal(trialCellValue(t1, cols[2]), 1.5);

  // Pressing row 1 brings back its settings and its moment, pausing playback
  s.play();
  assert.equal(s.snap.playing, true);
  assert.equal(s.applyTrial(t1.id), true);
  assert.equal(s.snap.playing, false);
  assert.equal(s.snap.params.k, 40);
  assert.equal(s.snap.params.m, 2);
  assert.equal(s.t, 1.5);
});

test("numbered dots appear on parameter-axis plots when that parameter is in the row, and never on time plots", () => {
  const s = made();
  s.set({ k: 20 });
  s.saveTrial();
  s.set({ k: 60 });
  s.saveTrial();

  const motion = s.block.plots.find((p) => p.id === "motion")!;
  const sweep = s.block.plots.find((p) => p.id === "sweep")!;
  const localParam = s.block.plots.find((p) => p.id === "localParam")!;

  assert.equal(plotParam(motion, s.block.doc), null);
  assert.equal(plotParam(sweep, s.block.doc), "k");
  assert.equal(plotParam(localParam, s.block.doc), "k");

  assert.deepEqual(trialDots(s.block, motion, s.trials), [], "time plots never get dots");
  const sweepDots = trialDots(s.block, sweep, s.trials);
  assert.equal(sweepDots.length, 2);
  assert.deepEqual(sweepDots.map((d) => [d.num, d.x]), [[1, 20], [2, 60]]);
  assert.ok(Math.abs(sweepDots[0].y - Math.sqrt(10)) < 1e-6);
  assert.ok(Math.abs(sweepDots[1].y - Math.sqrt(30)) < 1e-6);

  const localDots = trialDots(s.block, localParam, s.trials);
  assert.equal(localDots.length, 2);
  assert.deepEqual(localDots.map((d) => [d.num, d.x]), [[1, 20], [2, 60]]);

  // If the reader only changed m (not k), k is not in the row, so k-plots get no dot
  const s2 = made();
  s2.set({ m: 4 });
  s2.saveTrial();
  assert.deepEqual(trialColumns(s2.block, s2.trials).map((c) => c.key), ["m", "omega", "x"]);
  assert.deepEqual(trialDots(s2.block, sweep, s2.trials), []);
});

test("optional log chooses exact columns and validates formulas and units", () => {
  const s = made({ log: ["k", { expr: "2*omega", label: "Double", unit: "rad/s" }] });
  s.set({ k: 50 });
  const tr = s.saveTrial()!;
  const cols = trialColumns(s.block, s.trials);
  assert.deepEqual(cols.map((c) => c.key), ["k", "2*omega"]);
  assert.equal(cols[0].kind, "param");
  assert.equal(cols[1].kind, "value");
  assert.ok(Math.abs(tr.values["2*omega"] - 2 * Math.sqrt(25)) < 1e-6);

  const badExpr = compileBlock(applyPatch(doc, { log: ["missing_var"] }) as StemDoc);
  assert.ok(badExpr.issues.some((i) => i.level === "error" && i.path === "log.0"));

  const badUnit = check(applyPatch(doc, { log: [{ expr: "omega", unit: "kg" }] }));
  assert.ok(badUnit.issues.some((i) => i.level === "error" && i.path === "log.0"));
});

test("at most 12 rows can be saved, one can be removed, and all can be cleared", () => {
  const s = made();
  for (let i = 0; i < MAX_TRIALS + 3; i++) {
    s.set({ k: 5 + i * 5 });
    const saved = s.saveTrial();
    if (i < MAX_TRIALS) assert.ok(saved);
    else assert.equal(saved, null);
  }
  assert.equal(s.trials.length, MAX_TRIALS);
  const removedId = s.trials[1].id;
  assert.equal(s.removeTrial(removedId), true);
  assert.equal(s.trials.length, MAX_TRIALS - 1);
  assert.equal(s.removeTrial(removedId), false);
  // Can save again once below 12
  assert.ok(s.saveTrial());
  assert.equal(s.trials.length, MAX_TRIALS);
  s.clearTrials();
  assert.equal(s.trials.length, 0);
});

test("while a question waits, saved trials are hidden and cannot be saved or applied", () => {
  const s = made();
  s.set({ k: 40 });
  const tr = s.saveTrial()!;
  assert.equal(s.trials.length, 1);

  s.goto("guess");
  assert.ok(s.asking);
  assert.equal(s.trials.length, 0, "hidden while a question waits");
  assert.equal(s.saveTrial(), null, "cannot save during a question");
  assert.equal(s.applyTrial(tr.id), false, "cannot restore during a question");
  assert.match(moment(s), /Saved trials are hidden while a question waits/);
  assert.doesNotMatch(moment(s), /Trial 1:/);

  // After answering, trials return and appear in agent moment()
  s.answer(0);
  assert.equal(s.asking, null);
  assert.equal(s.trials.length, 1);
  assert.match(moment(s), /Saved trials \(1 of 12\):[\s\S]*Trial 1: Stiffness = 40\sN\/m/);
});

test("trials coexist cleanly with Pin: restoring a trial keeps the reader pin", () => {
  const s = made();
  s.set({ k: 20 });
  const t1 = s.saveTrial()!;
  s.pin();
  s.set({ k: 60 });
  const t2 = s.saveTrial()!;

  assert.equal(s.snap.pin?.params.k, 20);
  s.applyTrial(t1.id);
  assert.equal(s.snap.params.k, 20);
  assert.equal(s.snap.pin?.params.k, 20, "reader pin remains intact");
  s.applyTrial(t2.id);
  assert.equal(s.snap.params.k, 60);
  assert.equal(s.snap.pin?.params.k, 20);
});

test("blocks with no parameters cannot save trials, and trials start folded by default", () => {
  const noParams = new Stem({
    stem: 1,
    id: "still",
    title: "Still",
    about: "A block with no parameters.",
    nodes: { a: { type: "box", size: [1, 1, 1] } },
  }, { calm: true });
  assert.equal(noParams.saveTrial(), null);
  assert.equal(uiOf(doc, "trials").place, "box");
  assert.equal(uiOf(doc, "trials").open, false);
  assert.equal(uiOf({ ...doc, ui: { trials: { open: true } } }, "trials").open, true);
});

test("withTrialRange widens auto-scaled y axis to include dots from other parameter settings", () => {
  const s = made();
  s.set({ k: 80, m: 0.5 }); // omega = sqrt(160) ~ 12.65
  s.saveTrial();
  s.set({ k: 20, m: 8 }); // max omega on sweep at m=8 is sqrt(10) ~ 3.16
  const sweep = s.block.plots.find((p) => p.id === "sweep")!;
  const raw = samplePlot(sweep, s.sim, new Float64Array(s.sim.e.length));
  const dots = trialDots(s.block, sweep, s.trials);
  const widened = withTrialRange(raw, sweep, dots);
  assert.ok(widened.y[1] > 12.65, "y axis expands so dot 1 stays visible");
  assert.equal(withTrialRange(raw, sweep, []), raw, "zero allocation when no dots");
});

test("applying a trial restores t even when duration depends on parameters", () => {
  const dyn = new Stem({
    stem: 1,
    id: "dyn",
    title: "Dynamic duration",
    about: "Run length depends on speed.",
    params: { v: { label: "Speed", value: 1, min: 1, max: 4 } },
    vars: { x: "v*t" },
    time: { duration: "8/v", unit: "s" },
    nodes: { a: { type: "box", at: ["x", 0, 0], size: [0.4, 0.4, 0.4] } },
    readouts: ["x"],
  }, { calm: true });
  dyn.seek(6); // valid when v=1 (duration=8)
  const t1 = dyn.saveTrial()!;
  dyn.set({ v: 4 }); // now duration=2
  assert.equal(dyn.duration, 2);
  assert.equal(dyn.applyTrial(t1.id), true);
  assert.equal(dyn.snap.params.v, 1);
  assert.equal(dyn.t, 6);
});

test("without log, from two rows on equal readouts are omitted, keeping one if all are equal", () => {
  const mixed = new Stem({
    stem: 1,
    id: "mixed",
    title: "Mixed readouts",
    about: "Some readouts change and some stay constant.",
    params: { a: { label: "A", value: 1, min: 1, max: 5 }, b: { label: "B", value: 2, min: 1, max: 5 } },
    vars: { fixed1: "10", fixed2: "20", varied: "a*3", varied2: "a*5" },
    nodes: { box: { type: "box", size: ["a", 1, 1] } },
    readouts: ["fixed1", "fixed2", "varied", "varied2"],
  }, { calm: true });
  mixed.set({ a: 2 });
  mixed.saveTrial();
  // One row: up to 3 readouts shown as usual
  assert.deepEqual(trialColumns(mixed.block, mixed.trials).map((c) => c.key), ["a", "fixed1", "fixed2", "varied"]);
  mixed.set({ a: 4 });
  mixed.saveTrial();
  // From two rows on: fixed1 and fixed2 are equal across rows, so only varied and varied2 remain
  assert.deepEqual(trialColumns(mixed.block, mixed.trials).map((c) => c.key), ["a", "varied", "varied2"]);

  // If all readouts are equal across rows, keep the first one
  const flat = new Stem({
    stem: 1,
    id: "flat",
    title: "Constant readouts",
    about: "Readouts do not change when the parameter moves.",
    params: { a: { label: "A", value: 1, min: 1, max: 5 } },
    vars: { c1: "10", c2: "20" },
    nodes: { box: { type: "box", size: ["a", 1, 1] } },
    readouts: ["c1", "c2"],
  }, { calm: true });
  flat.set({ a: 2 });
  flat.saveTrial();
  flat.set({ a: 4 });
  flat.saveTrial();
  assert.deepEqual(trialColumns(flat.block, flat.trials).map((c) => c.key), ["a", "c1"]);
});

test("trialUsesTime distinguishes time-dependent models from static log columns", () => {
  const s = made();
  assert.equal(trialUsesTime(s.block), true);
  const staticLog = made({ log: ["k", "omega"] });
  assert.equal(trialUsesTime(staticLog.block), false);
  const dynamicLog = made({ log: ["k", "x"] });
  assert.equal(trialUsesTime(dynamicLog.block), true);
});

test("trialLayout shows differing columns first and lifts constant parameters and time into same", () => {
  const s = made();
  // Change both k and m from defaults, keep m constant across trials while varying k
  s.set({ k: 20, m: 4 });
  s.seek(1);
  s.saveTrial();
  s.set({ k: 60, m: 4 });
  s.seek(1);
  s.saveTrial();

  const lay = trialLayout(s.block, s.trials);
  assert.deepEqual(lay.columns.map((c) => c.key), ["k", "omega", "x"]);
  assert.deepEqual(lay.same.map((c) => c.key), ["m", "t"]);

  // Parameter-axis dots still appear even when a constant parameter is lifted into same
  const sSameK = made({ log: ["k", "m", "omega"] });
  sSameK.set({ k: 40, m: 1 });
  sSameK.saveTrial();
  sSameK.set({ k: 40, m: 4 });
  sSameK.saveTrial();
  const layLog = trialLayout(sSameK.block, sSameK.trials);
  assert.deepEqual(layLog.columns.map((c) => c.key), ["m", "omega"]);
  assert.deepEqual(layLog.same.map((c) => c.key), ["k"]);
  const sweep = sSameK.block.plots.find((p) => p.id === "sweep")!;
  assert.equal(trialDots(sSameK.block, sweep, sSameK.trials).length, 2);
});

test("time-axis plots capture pale curves once on save, deduplicate by settings, and widen axis range", () => {
  const s = made();
  const motion = s.block.plots.find((p) => p.id === "motion")!;
  const sweep = s.block.plots.find((p) => p.id === "sweep")!;

  s.set({ k: 20, m: 2 });
  s.seek(0.5);
  s.saveTrial();
  // Same settings at a later moment: should not produce a duplicate pale curve
  s.seek(2.0);
  s.saveTrial();
  // Different settings: produces a second distinct pale curve
  s.set({ k: 80, m: 1 });
  s.seek(1.0);
  s.saveTrial();

  assert.equal(trialTimeCurves(sweep, s.trials).length, 0, "parameter plots get no pale time curves");
  const tcs = trialTimeCurves(motion, s.trials);
  assert.equal(tcs.length, 2, "two distinct parameter settings yield two pale time curves");

  const live = samplePlot(motion, s.sim, new Float64Array(s.sim.e.length));
  assert.equal(trialCurveAlike(live, tcs[1].curve, 0), true, "matches live setting");
  assert.equal(trialCurveAlike(live, tcs[0].curve, 0), false, "differs from earlier setting");

  // Axis range widens when an earlier trial had a larger amplitude
  const scaled = new Stem({
    stem: 1,
    id: "amp",
    title: "Amplitude",
    about: "Scaled oscillation.",
    params: { a: { label: "Amplitude", value: 1, min: 1, max: 5 } },
    vars: { y: "a*sin(t)" },
    time: { duration: 4, unit: "s" },
    nodes: { b: { type: "box", at: [0, "y", 0], size: [0.3, 0.3, 0.3] } },
    plots: { wave: { title: "Wave", y: ["y"] } },
  }, { calm: true });
  scaled.set({ a: 5 });
  scaled.saveTrial();
  scaled.set({ a: 1 });
  const wave = scaled.block.plots[0];
  const small = samplePlot(wave, scaled.sim, new Float64Array(scaled.sim.e.length));
  const widened = withTrialRange(small, wave, [], trialTimeCurves(wave, scaled.trials));
  assert.ok(widened.y[1] > 4.5, "y axis expands for pale trial curve");
});
