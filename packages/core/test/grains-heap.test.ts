import assert from "node:assert/strict";
import { test } from "node:test";
import { areaOf, Grains, sizeFor, type Setup } from "../src/granular.ts";

/** A box of grains whose right side sinks slowly, so that they flow out and leave a slope. Its angle at the end, in degrees. */
const left = (friction: number, roll: number, seed: number, fine = 1) => {
  const s: Setup = {
    size: 0, spread: 0.2, count: 260, seed, fill: [-2.5, 0], top: () => 1.4, ground: () => 0, pour: null, density: 2.65, gravity: 9.80665, friction, wallFriction: 0.8, roll, cohesion: 0, bounce: 0.3, drag: 0, stiff: 300, waterDensity: 1, until: 4, frames: 60, fine,
    walls: (t) => [Float64Array.of(-9, 0, 9, 0), Float64Array.of(-2.5, 0, -2.5, 5), Float64Array.of(0, -2, 0, 1.6 - 0.5 * t)], water: null, shake: null,
  };
  s.size = sizeFor(areaOf(s.fill!, s.top, s.ground).area, s.count);
  const q = new Grains(s);
  q.finish();
  return (q.frames.slice(-10).reduce((a, f) => a + f.angle, 0) / 10) * (180 / Math.PI);
};
const mean = (friction: number, roll: number, fine = 1) => [1, 2, 3, 4].reduce((a, s) => a + left(friction, roll, s, fine), 0) / 4;
// Four packings each, because one heap of a few hundred grains is some degrees off the mean
const sand = mean(0.5, 0.3);

test("the angle of repose grows with friction, and is that of dry sand with the settings for sand", () => {
  const [ice, low] = [mean(0.05, 0.02), mean(0.25, 0.1)];
  assert.ok(ice < low - 3 && low < sand - 3, `${ice} ${low} ${sand}`);
  // Measured for dry sand: 30 to 35 degrees
  assert.ok(sand > 28 && sand < 37, `${sand}`);
});
test("half the time step changes the result little", () => {
  const half = mean(0.5, 0.3, 2);
  assert.ok(Math.abs(half - sand) < 3, `${half} against ${sand}`);
});
