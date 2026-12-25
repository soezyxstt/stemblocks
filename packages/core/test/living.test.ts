import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { dotsOf, outlineOf, shareAt, volumes } from "../src/living.ts";
import { arrival, shotsOf, voltage, type Nerve } from "../src/nerve.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const doc = (nodes: object) => ({ stem: 1, id: "c", title: "A cell", about: "A test of living cells.", time: { duration: 10 }, nodes }) as unknown as StemDoc;
const errors = (nodes: object) => check(doc(nodes)).issues.filter((i) => i.level === "error").map((i) => `${i.path}: ${i.message}`);
const nerve = (fire: number[], push: number[], more: Partial<Nerve> = {}): Nerve => ({ rest: -70, threshold: -55, peak: 30, low: -80, speed: 0.5, width: 1, sleeves: 0, shots: shotsOf(fire, push, 15, 1), ...more });
const most = (n: Nerve, s: number) => Math.max(...Array.from({ length: 2001 }, (_, i) => voltage(n, s, i / 200)));

test("all or nothing: a spike has one height, and a weak push fades", () => {
  for (const push of [15, 20, 80]) for (const s of [0, 0.5, 1]) assert.ok(Math.abs(most(nerve([1], [push]), s) - 30) < 0.1);
  const weak = nerve([1], [14]);
  assert.ok(most(weak, 0) < -55 && most(weak, 0) > -58);
  assert.ok(most(weak, 0.5) < -69.5);
});
test("a push soon after a spike starts nothing", () => {
  assert.deepEqual(shotsOf([0, 0.5, 1, 1.2, 2.5], [20], 15, 1).map((q) => q.spike), [true, false, true, false, true]);
  assert.deepEqual(shotsOf([0, 0.5], [10, 20], 15, 1).map((q) => q.spike), [false, true]);
});
test("the spike arrives when its speed says, and jumps under myelin", () => {
  assert.equal(arrival({ speed: 0.5, sleeves: 0 }, 0.5), 1);
  const coated = { speed: 0.5, sleeves: 4 };
  assert.ok(Math.abs(arrival(coated, 1) - 2) < 1e-6);
  for (const k of [1, 2, 3]) assert.ok(Math.abs(arrival(coated, k / 4) - k / 2) < 1e-9);
  // Most of the time goes by at the gaps
  assert.ok(arrival(coated, 0.2) < 0.1);
  let last = -1;
  for (let i = 0; i <= 400; i++) { const a = arrival(coated, i / 400); assert.ok(a >= last - 1e-12); last = a; }
  const n = nerve([1], [20]);
  // The threshold is passed after the same time everywhere
  for (const s of [0, 0.4, 1]) assert.ok(Math.abs(voltage(n, s, 1 + s / 0.5 + 0.15) + 55) < 1e-6);
});
test("formulas read the voltage and count the spikes", () => {
  const s = new Stem(doc({ n: { type: "neuron", from: [0, 0, 0], to: [5, 0, 0], fire: 0.5 }, a: { type: "label", text: "{n_spikes(t):1}" } })).sim;
  const f = s.p.scope.fns.get("n_spikes")!;
  s.e[f.slots[0]] = 5;
  assert.equal(f.body(s.e), 3);
});
test("where a vessel is half as wide, cells are four times as fast", () => {
  const r = Array.from({ length: 101 }, (_, k) => (k > 40 && k < 60 ? 0.5 : 1));
  const v = volumes(r, 10);
  const speed = (q: number) => (shareAt(v, q + 1e-4) - shareAt(v, q)) * 10 / 1e-4;
  assert.ok(Math.abs(speed(v[20]) - 1) < 1e-6);
  assert.ok(Math.abs(speed(v[50]) - 4) < 1e-6);
});
test("dots count the concentrations on one scale", () => {
  const d = dotsOf([4, 145], [140, 12], undefined);
  assert.equal(d.per, 5);
  assert.deepEqual([d.up, d.down], [[1, 29], [28, 2]]);
  assert.deepEqual(dotsOf([0], [10], 2).up, [0]);
});
test("volume: an animal cell keeps it, and a plant cell is held by its wall", () => {
  const area = (p: readonly (readonly [number, number])[]) => Math.abs(p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return s + x * v - u * y; }, 0)) / 2;
  const at = (k: "animal" | "plant", v: number) => area(outlineOf(k, v, [2, 1.5], 96));
  assert.ok(Math.abs(at("animal", 1.5) / at("animal", 1) / 1.5 ** (2 / 3) - 1) < 0.01);
  assert.ok(at("plant", 0.5) < 0.7 * at("plant", 1));
  assert.equal(at("plant", 1.5), at("plant", 1));
});
test("mistakes get an answer", () => {
  const ends = { from: [0, 0, 0], to: [5, 0, 0] };
  assert.match(errors({ c: { type: "livingCell", organelles: ["chloroplast"] } }).join(), /No chloroplast in this kind/);
  assert.match(errors({ c: { type: "livingCell", names: { nukleus: "x" } } }).join(), /no part of a cell/);
  assert.match(errors({ n: { type: "neuron", ...ends, threshold: 40 } }).join(), /must go up in this order/);
  assert.match(errors({ n: { type: "neuron", ...ends, v: "px", fire: [1] } }).join(), /do nothing/);
  assert.match(errors({ n: { type: "neuron", ...ends, fire: [3, 1] } }).join(), /in order/);
  assert.deepEqual(errors({ c: { type: "livingCell", kind: "plant", names: true, mark: 1, parts: [{ kind: "lysosome", at: [0, 0], label: "Mine" }] }, l: { type: "arrow", at: "c.nucleus", vec: [0, 1, 0] }, b: { type: "blood", ...ends, at: [0, 5, 0] } }), []);
});
