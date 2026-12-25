import type { StemDoc } from "@stemblocks/core";
import list from "virtual:blocks";
import { heroDoc } from "./home/engine.ts";
import { keep } from "./ui/keep.ts";

const files = import.meta.glob<StemDoc>("../../../blocks/json/*.json", { import: "default" });

/** In the order in which they are shown. New ones come last until they get a place here. */
const FIRST = ["heat-exchanger", "gyroscope", "beam-deflection", "coupled-carts", "induction-motor", "slider-crank", "double-integral", "collision", "rc-circuit", "mohr-circle", "rotating-field", "complex-exponential", "double-slit", "tunnelling", "eigenvectors", "divergence", "curl", "otto-cycle", "rankine-cycle", "refrigerator", "diffusion", "bond-energy", "film-boiling", "truss", "static-friction", "uniform-load", "contours", "cylinder-flow", "water-polarity", "wave-orbits", "rectifier", "drug-compartments", "dijkstra", "sorting-work"];
const rank = (id: string) => FIRST.indexOf(id) + 1 || 99;
export const entries = list.toSorted((a, b) => rank(a.id) - rank(b.id));
export const entryOf = (id: string) => entries.find((e) => e.id === id);
export const titleOf = (id: string) => entryOf(id)?.title ?? id;

/** Fields of engineering, for the filter of the gallery. The first one that fits a topic counts. */
const FIELDS: [string, RegExp][] = [
  ["Civil and Earth", /civil engineering|geomatics|ocean engineering|coastal|geotechnical|petroleum/],
  ["Mechanics", /\bdynamics|mechanical vibration|materials|kinematic|gyroscope|impact|bending/],
  ["Electricity", /electric|circuit|motor|three-phase|field/],
  ["Heat", /heat|thermo/],
  ["Chemistry", /chemistry|diffusion/],
  ["Modern physics", /quantum|modern|wave-particle|tunnel/],
  ["Mathematics", /calculus|complex|integral|euler|eigen/],
];
export const fieldOf = (id: string) => {
  const words = entryOf(id)?.topics.join(" ").toLowerCase() ?? "";
  return FIELDS.find(([, r]) => r.test(words))?.[0] ?? "Other";
};
export const fields = [...FIELDS.map(([n]) => n), "Other"].filter((n) => entries.some((e) => fieldOf(e.id) === n));

const got = new Map<string, Promise<StemDoc>>();
/** The same promise each time, so that React can wait for it. */
export function docOf(id: string): Promise<StemDoc> {
  const p = got.get(id) ?? files[`../../../blocks/json/${id}.json`]?.() ?? Promise.reject(new Error(`There is no block "${id}"`));
  got.set(id, p);
  return keep(p);
}
let engine: Promise<StemDoc> | undefined;
export const engineDoc = () => (engine ??= docOf("slider-crank").then(heroDoc));

/** One change worth trying in each block, without giving away the block's own question. */
export const TRY: Record<string, { say: string; patch: unknown }> = {
  "bond-energy": { say: "Give the atoms a stronger kick and watch for a turn.", patch: { params: { kick: { value: 5.5 } } } },
  "film-boiling": { say: "Raise the wall superheat and compare the bubbles with the peak.", patch: { params: { heat: { value: 35 } } } },
  "uniform-load": { say: "Move the section to midspan and compare the shear and moment.", patch: { params: { s: { value: 0.5 } } } },
  "static-friction": { say: "Make the ramp rougher and compare the friction force with its limit.", patch: { params: { mu: { value: 1 } } } },
  truss: { say: "Start at the middle and watch the diagonal as the load moves right.", patch: { params: { start: { value: 0.25 } } } },
  "cylinder-flow": { say: "Drag the mark along the wall and find the place where the pressure is that of the open air.", patch: { params: { qx: { value: -0.9 }, qy: { value: 0.55 } } } },
  contours: { say: "Move the survey point south and compare the bend in the water path.", patch: { params: { south: { value: 0.65 } } } },
  divergence: { say: "Turn the top and bottom arrows outwards and add the face values again.", patch: { params: { flowType: { value: 1 } } } },
  curl: { say: "Switch to straight streams and watch the marked paddle as the wheel travels.", patch: { params: { flowType: { value: 2 } } } },
  diffusion: { say: "Lower the diffusion coefficient and compare the width at the same time.", patch: { params: { D: { value: 0.06 } } } },
  "otto-cycle": { say: "Add less heat and compare the loop area and efficiency.", patch: { params: { q: { value: 360 } } } },
  "rankine-cycle": { say: "Raise the condenser to 100 kPa and watch the loop on the chart lose its lower part.", patch: { params: { low: { value: 100 } } } },
  dijkstra: { say: "Lower the bridge cost and follow the new route to F.", patch: { params: { bridge: { value: 2 } } } },
  "sorting-work": { say: "Lengthen both rows and compare the work.", patch: { params: { n: { value: 12 } } } },
  refrigerator: { say: "Let the condenser work at a higher pressure and compare the two heat arrows with the work.", patch: { params: { high: { value: 1300 } } } },
  eigenvectors: { say: "Give the diagonal entries different values and track the copper arrows.", patch: { params: { a: { value: 1.2 }, d: { value: 0.9 } } } },
  "heat-exchanger": { say: "Make it twice as easy for heat to cross the wall and compare the two outlet temperatures.", patch: { params: { UA: { value: 4800 } } } },
  "beam-deflection": { say: "Make the beam 32 cm tall instead of 20 cm and watch how much less it sags.", patch: { params: { h: { value: 0.32 } } } },
  "coupled-carts": { say: "Make the middle spring four times as stiff and watch how the rhythm of the two carts changes.", patch: { params: { kc: { value: 120 } } } },
  collision: { say: "Make the copper puck twice as heavy and watch how much speed it keeps after the hit.", patch: { params: { m1: { value: 2 } } } },
  "double-integral": { say: "Cut the space into 24 slices instead of 6 and watch the columns follow the surface.", patch: { params: { n: { value: 24 } } } },
  "rotating-field": { say: "Swap two of the three wires and watch how the turning field responds.", patch: { params: { swap: { value: 1 } } } },
  "complex-exponential": { say: "Let the arrow shrink while it turns and watch the path its tip traces.", patch: { params: { s: { value: -0.3 } } } },
  "double-slit": { say: "Move the slits closer together and watch how the spacing on the screen changes.", patch: { params: { d: { value: 170 } } } },
  tunnelling: { say: "Give the electron more energy than the wall needs and watch what happens at the barrier.", patch: { params: { E: { value: 0.8 }, V: { value: 0.6 } } } },
  "mohr-circle": { say: "Remove the pull and push, leaving only shear, and see where the centre of the circle moves.", patch: { params: { sx: { value: 0 }, sy: { value: 0 } } } },
  gyroscope: { say: "Let the wheel spin the other way and watch how the axle responds.", patch: { params: { spin: { value: -9 } } } },
  "induction-motor": { say: "Give the rotor bars five times the resistance and compare the starting torque and running speed.", patch: { params: { Rr: { value: 2 } } } },
  "rc-circuit": { say: "Halve the capacitance and see how quickly the capacitor fills.", patch: { params: { C: { value: 0.1 } } } },
  rectifier: { say: "Take a smaller capacitor and compare the lamp voltage between two bursts.", patch: { params: { C: { value: 0.2 } } } },
  "slider-crank": { say: "Give the engine a longer rod and compare the piston motion at top and bottom.", patch: { params: { l: { value: 0.22 } } } },
  "drug-compartments": { say: "Slow the return from tissue and compare the early drop with the late tail.", patch: { params: { k21: { value: 0.15 } } } },
  "wave-orbits": { say: "Make the wavelength 12 m and compare the orbit shape near the seabed with shorter waves.", patch: { params: { L: { value: 12 } } } },
  "water-polarity": { say: "Open the H-O-H bond angle to 180 degrees and watch the net dipole drop to zero.", patch: { params: { theta: { value: 180 } } } },
};
