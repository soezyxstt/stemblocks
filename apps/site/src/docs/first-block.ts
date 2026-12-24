/**
 * The steps of the tutorial "Your first block". Each one is what the page prints at that step, and the
 * live block below it is all steps up to there, merged in the way of a patch.
 */
import { applyPatch, type Patch, type StemDoc } from "@stemblocks/core";

export const STEPS: Patch[] = [
  {
    stem: 1,
    id: "spring-mass",
    title: "The spring always pulls to the middle",
    about: "A block slides on a smooth table. A spring pulls it back to the middle whenever it moves away.",
    params: {
      m: { value: 1, min: 0.5, max: 4, step: 0.1, label: "Mass", unit: "kg" },
      k: { value: 40, min: 10, max: 100, step: 5, label: "Stiffness of the spring", unit: "N/m" },
      A: { value: 0.1, min: 0.05, max: 0.15, step: 0.01, label: "Start position", unit: "m" },
    },
    states: {
      x: { init: "A", rate: "v", label: "Position", unit: "m" },
      v: { init: 0, rate: "-k*x/m", label: "Velocity", unit: "m/s" },
    },
    time: { duration: 6 },
    nodes: {},
  },
  {
    vars: {
      E: { expr: "m*v^2/2 + k*x^2/2", label: "Energy", unit: "J" },
      T: { expr: "tau*sqrt(m/k)", label: "Time of one swing", unit: "s" },
    },
    checks: [
      { about: "No energy is lost", expr: "E", constant: true },
      { about: "The motion is a cosine", expr: "x", equals: "A*cos(tau*t/T)", scale: "A" },
    ],
  },
  {
    view: { mode: "3d", modes: ["2d", "3d"], aspect: 2.2 },
    nodes: {
      table: { type: "box", at: [0, -0.02, 0], size: [0.86, 0.04, 0.24], material: "wood", about: "The table. It is so smooth that friction does not matter." },
      wall: { type: "box", at: [-0.41, 0.07, 0], size: [0.04, 0.14, 0.24], material: "graphite", about: "The wall holds one end of the spring." },
      block: { type: "box", at: ["x + 0.06", 0.05, 0], size: [0.12, 0.1, 0.12], material: "aluminium", about: "The block. It moves without friction.", drag: { param: "A", along: "x" } },
      spring: { type: "spring", from: [-0.39, 0.05, 0], to: ["x", 0.05, 0], r: 0.025, material: "steel", about: "The spring. It pulls when it is long and pushes when it is short." },
      force: { type: "arrow", at: ["x + 0.06", 0.13, 0], vec: ["-k*x", 0], len: 0.025, tone: "force", label: "force", about: "The force of the spring on the block. It always points to the middle." },
    },
  },
  {
    plots: { motion: { title: "Position", y: ["x"] } },
    readouts: ["T"],
  },
  {
    story: [
      { id: "pull", title: "The force points to the middle", say: "The [spring](spring) pulls the [block](block) back. In the middle the force is zero, but the block is fast, so it goes on to the other side.", set: { m: 1 }, at: 0, until: 2, show: ["motion"] },
      {
        id: "heavy", title: "Four times the mass, twice the time",
        ask: {
          question: "One swing takes {T:2} now. We make the [block](block) four times as heavy. How long does one swing take then?",
          options: [
            { text: "The same time", reply: "The spring pulls with the same force. But the block is heavier, so it gains speed more slowly." },
            { text: "Twice as long", right: true, reply: "The time follows the square root of the mass, and the square root of four is two." },
            { text: "Four times as long", reply: "The block gains speed four times as slowly. But the time follows the square root of the mass." },
          ],
          set: { m: 1 },
        },
        say: "Now one swing takes {T:2}.", set: { m: 4 }, at: 0, until: 6, show: ["motion", "T"],
      },
    ],
  },
];

/** The document after so many steps, from 1. */
export const firstBlock = (steps = STEPS.length): StemDoc => STEPS.slice(0, steps).reduce<StemDoc>((doc, p) => applyPatch(doc, p), {} as StemDoc);
