import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { layout } from "../src/chart.ts";
import { compileBlock } from "../src/block.ts";
import { samplePlot } from "../src/plot.ts";
import { changeOf, decimals, isGap, MADE, madeOf, told, typed } from "../src/shown.ts";
import { Stem } from "../src/stem.ts";
import { inLocale, plain, unitText } from "../src/index.ts";
import { formatTrialParam } from "../src/trials.ts";
import type { StemDoc } from "../src/types.ts";
import { parseUnit, sameDim } from "../src/units.ts";

const doc = (more: object = {}): StemDoc => ({
  stem: 1, id: "units", title: "Units", about: "A test of units.",
  params: {
    s: { value: 10, unit: "s", hidden: true }, v: { value: 25, min: 0, max: 40, step: 1, unit: "m/s", label: "Speed" }, T: { value: 20, min: -10, max: 100, step: 1, unit: "degC", label: "Water" },
    Ta: { value: 5, min: 0, max: 10, step: 1, unit: "degC" }, p: { value: 200, min: 0, max: 500, step: 5, unit: "kPa" },
  },
  vars: { D: { expr: "T - Ta", unit: "K" }, x: { expr: "v*t", unit: "m" }, q: { expr: "p*(1 - t/s)", unit: "kPa" } },
  time: { duration: 10 },
  nodes: { a: { type: "sphere", r: 0.3, at: [0, 0, 0], label: "{v} and {T}" } },
  readouts: ["v", "T", "D", { expr: "T - Ta", unit: "degC", label: "Warmer by" }],
  plots: { pressure: { y: [{ expr: "q", unit: "kPa" }] }, heat: { over: { T: [0, 100] }, y: ["T"] } },
  story: [{ id: "a", title: "A", say: "It runs at {v}, {T - Ta|degC} warmer." }],
  ...more,
}) as unknown as StemDoc;
const flat = (s: string) => s.replace(/\u202f/g, " ");
const readouts = (s: Stem) => s.block.readouts.map((r) => flat(told(r.f(s.env), r.digits, r, s.env)));

test("the words that define a unit are the unit itself", () => {
  for (const [name, by] of Object.entries(MADE)) {
    const u = parseUnit(name)!;
    assert.ok(u, name);
    if (!by) continue;
    const w = parseUnit(by)!;
    assert.ok(w && sameDim(u.d, w.d) && Math.abs(u.f / w.f - 1) < 1e-12, `${name} is not ${by}`);
  }
});
test("says what a unit is made of", () => {
  const says = (u: string) => flat(madeOf(u));
  assert.equal(says("N"), "1 N = 1 kg·m/s²");
  assert.equal(says("kPa"), "1 kPa = 1000 N/m² = 1000 kg/(m·s²)");
  assert.equal(says("MPa"), "1 MPa = 10⁶ N/m² = 10⁶ kg/(m·s²)");
  assert.equal(says("Hz"), "1 Hz = 1/s");
  assert.equal(says("kohm"), "1 kΩ = 1000 V/A = 1000 kg·m²/(s³·A²)");
  assert.equal(says("km/h"), "1 km/h = 0.2778 m/s");
  // A torque is no energy
  assert.equal(says("N*m"), "1 N·m = 1 kg·m²/s²");
  assert.equal(says("degC"), "0 °C = 273.15 K");
  for (const u of ["m", "cm", "s", "min", "K", "1", "%", "deg", "°", "rad/s", "m/s", "mL", "nonsense"]) assert.equal(says(u), "", u);
  // Whatever it says has the size it says
  for (const u of ["N", "J", "V", "T", "H", "S", "F", "C", "Wb", "kW", "psi", "atm", "mmHg", "hp", "kWh", "N/m", "W/K"]) {
    assert.ok(madeOf(u), u);
    for (const step of flat(madeOf(u)).split(" = ").slice(1)) {
      const [, f, unit] = /^([\d.,]+(?:×10[⁰-⁹⁻¹²³]+)?|10[⁰-⁹⁻¹²³]+)? ?(.+)$/.exec(step)!;
      if (!f || !/^[\d.,]+$/.test(f)) continue;
      const [a, b] = [parseUnit(u)!, parseUnit(unit)!];
      assert.ok(sameDim(a.d, b.d) && Math.abs((b.f * +f.replace(/,/g, "")) / a.f - 1) < 1e-3, `${u}: ${step}`);
    }
  }
});
test("exponents in brackets do not take the bracket with them", () => {
  assert.equal(unitText("kg/(m*s^2)"), "kg/(m·s²)");
  assert.equal(unitText("m^(-1)"), "m⁻¹");
});

test("a reading has an offset and a difference has none", () => {
  const known = (n: string) => ({ T: { unit: "degC" }, Ta: { unit: "degC" }, D: { unit: "W" } })[n];
  for (const s of ["T - Ta", "abs(T - Ta)", "0.5*(T - Ta)", "-(T - Ta)"]) assert.equal(isGap(s, "degC", known), true, s);
  for (const s of ["T", "T + (Ta - T)*0.5", "(T + Ta)/2", "T - 5", "max(T, Ta)"]) assert.equal(isGap(s, "degC", known), false, s);
  assert.equal(isGap("T - Ta", "W", known), false);
  // °C behind a value in K: a difference, or a reading that was declared so. Nobody can tell
  const K = (n: string) => ({ D: { unit: "K" }, T1: { unit: "K" }, T: { unit: "degC" } })[n];
  for (const s of ["D", "abs(D)", "T1 - D", "2*D"]) assert.equal(isGap(s, "degC", K), "unsure", s);
  assert.equal(isGap("T - D", "degC", K), false);
  assert.equal(isGap("D/T1", "degC", K), false);
  assert.equal(isGap("D - T1", "K", K), true);
  const two = new Stem(doc({ readouts: [{ expr: "D", unit: "degC" }] }));
  two.showUnit("degC", "degF");
  assert.deepEqual(readouts(two), ["15.0 °C"]);
  const s = new Stem(doc());
  assert.deepEqual(readouts(s), ["25.0 m/s", "20.0 °C", "15.0 K", "15.0 °C"]);
  assert.ok(s.showUnit("degC", "degF"));
  assert.deepEqual(readouts(s), ["25.0 m/s", "68.0 °F", "15.0 K", "27.0 °F"]);
  assert.ok(s.showUnit("degC", "K"));
  assert.deepEqual(readouts(s), ["25.0 m/s", "293 K", "15.0 K", "15.0 K"]);
});
test("a choice reaches words, names in the scene and the values of a pin, and goes back", () => {
  const s = new Stem(doc());
  s.pin();
  const said = () => flat(plain(inLocale(s.block.say[0].words, "en"), s.env));
  assert.equal(said(), "It runs at 25.0 m/s, 15.0 °C warmer.");
  assert.ok(s.showUnit("m/s", "km/h"));
  s.showUnit("degC", "degF");
  assert.equal(said(), "It runs at 90.0 km/h, 27.0 °F warmer.");
  assert.equal(changeOf({ unit: "m/s" }, s.pinned!.at(0))?.unit, "km/h");
  s.showUnit("m/s", "m/s");
  s.showUnit("degC");
  assert.deepEqual(s.snap.units, {});
  assert.equal(said(), "It runs at 25.0 m/s, 15.0 °C warmer.");
});
test("the model, trials, addresses and checks keep the units of the document", () => {
  const one = new Stem(doc());
  const two = new Stem(doc());
  two.showUnit("m/s", "km/h");
  two.showUnit("kPa", "bar");
  for (const s of [one, two]) {
    s.set({ v: 30 });
    s.seek(4);
    s.saveTrial();
  }
  assert.deepEqual([...one.env], [...two.env]);
  const bare = (s: Stem) => s.snap.trials.map(({ params, values, t, points }) => ({ params, values, t, points }));
  assert.deepEqual(bare(one), bare(two));
  assert.equal(one.cite(), two.cite());
  assert.deepEqual(two.snap.doc, doc());
  // Only what is written follows
  assert.equal(flat(formatTrialParam(two.block.doc.params!.v, 30, "en", two.env)), "108.0 km/h");
  assert.equal(flat(formatTrialParam(two.block.doc.params!.v, 30, "en")), "30 m/s");
});

test("offers what fits, what the document says, and nothing else", () => {
  const s = new Stem(doc());
  assert.deepEqual(s.units().map((r) => [r.unit, r.choices.length > 0]), [["m/s", true], ["degC", true], ["kPa", true]]);
  assert.equal(s.showUnit("m/s", "knots"), false);
  assert.equal(s.showUnit("m/s", "kPa"), false);
  assert.deepEqual(s.snap.units, {});
  const own = new Stem(doc({ units: { "m/s": ["kn"], degC: [], kPa: ["MPa"] } }));
  assert.deepEqual(own.units().map((r) => [r.unit, ...r.choices]), [["m/s", "kn"], ["kPa", "MPa"], ["degC"]]);
  assert.equal(own.showUnit("m/s", "km/h"), false);
  assert.equal(own.showUnit("m/s", "kn"), true);
  // A choice that an edit takes away is gone
  const r = own.patch({ units: { "m/s": ["mph"], degC: null, kPa: null } } as never);
  assert.ok(r.ok, JSON.stringify(r.issues));
  assert.deepEqual(own.snap.units, {});
  assert.equal(readouts(own)[0], "25.0 m/s");
});
test("the checker finds wrong lists", () => {
  const says = (units: object) => { const b = compileBlock(doc({ units })); return b.issues.map((i) => `${i.level} ${i.path}`); };
  assert.deepEqual(says({ kPa: ["bar", "psi"] }), []);
  assert.deepEqual(says({ kPa: ["m"] }), ["error units.kPa.0"]);
  assert.deepEqual(says({ kPa: ["bars"] }), ["error units.kPa.0"]);
  assert.deepEqual(says({ pressure: ["bar"] }), ["error units.pressure"]);
  assert.deepEqual(says({ kPa: ["kPa"] }), ["warning units.kPa.0"]);
  assert.deepEqual(says({ mol: ["kmol"] }), ["warning units.mol"]);
  // D is 15 K warmer, and not -258 °C
  assert.deepEqual(says({ K: ["degC"] }), ["warning units.K"]);
  assert.deepEqual(check(doc({ units: { kPa: ["bar"] } })).issues.filter((i) => i.level === "error"), []);
});

test("an axis has round numbers in the unit it is shown in, at the right places", () => {
  const s = new Stem(doc());
  const chart = (id: string) => {
    const plot = s.block.plots.find((p) => p.id === id)!;
    const curves = samplePlot(plot, s.sim, new Float64Array(s.env.length));
    s.sim.at(s.t);
    return layout([{ plot, curves }], 420, { doc: s.block.doc, locale: "en", env: s.env })[0];
  };
  const was = chart("pressure");
  s.showUnit("kPa", "bar");
  const bar = chart("pressure");
  assert.deepEqual(bar.curves.y, was.curves.y);
  assert.ok(bar.yt.length > 1);
  for (const q of bar.yt) assert.ok(Math.abs(+q.s - q.v / 100) < 1e-9, `${q.s} at ${q.v}`);
  assert.equal(bar.Y(100), was.Y(100));
  s.showUnit("degC", "degF");
  const hot = chart("heat");
  assert.match(hot.xName, /°F/);
  for (const q of hot.xt) assert.ok(Math.abs(+q.s.replace("−", "-") - (q.v * 1.8 + 32)) < 1e-9 && +q.s % 10 === 0, `${q.s} at ${q.v}`);
});

test("a typed value comes back in the unit of the document, and an end is that end", () => {
  const s = new Stem(doc());
  s.showUnit("m/s", "km/h");
  s.showUnit("degC", "degF");
  const { v, T } = s.block.doc.params!;
  assert.equal(typed(90, v, s.env, [0, 40]), 25);
  assert.equal(typed(144, v, s.env, [0, 40]), 40);
  assert.equal(typed(68, T, s.env, [-10, 100]), 20);
  assert.equal(typed(14, T, s.env, [-10, 100]), -10);
  // Every step of a slider goes there and back
  for (let x = -10; x <= 100; x++) {
    const c = changeOf(T, s.env)!;
    assert.equal(typed(+(x * c.k + c.b).toPrecision(12), T, s.env, [-10, 100]), x);
  }
  assert.deepEqual([1, 0.1, 0.25, 3.6, 0.36, 5].map(decimals), [0, 1, 2, 1, 2, 0]);
});
