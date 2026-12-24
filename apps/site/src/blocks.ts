import type { StemDoc } from "@stemblocks/react";
import list from "virtual:blocks";

const files = import.meta.glob<StemDoc>("../../../blocks/json/*.json", { import: "default" });

/** In the order in which they are shown. New ones come last until they get a place here. */
const FIRST = ["heat-exchanger", "gyroscope", "beam-deflection", "coupled-carts", "induction-motor", "double-integral", "collision", "mohr-circle", "rotating-field", "complex-exponential", "double-slit", "tunnelling", "slider-crank"];
const rank = (id: string) => FIRST.indexOf(id) + 1 || 99;
export const entries = list.toSorted((a, b) => rank(a.id) - rank(b.id));
export const titleOf = (id: string) => entries.find((e) => e.id === id)?.title ?? id;

const got = new Map<string, Promise<StemDoc>>();
/** The same promise each time, so that React can wait for it. */
export function docOf(id: string): Promise<StemDoc> {
  const p = got.get(id) ?? files[`../../../blocks/json/${id}.json`]?.() ?? Promise.reject(new Error(`There is no block "${id}"`));
  got.set(id, p);
  return p;
}

/** One change worth trying in each block, and what to expect from it. */
export const TRY: Record<string, { say: string; patch: unknown }> = {
  "heat-exchanger": { say: "Send both streams the same way. Now the cold water can never leave warmer than the hot water.", patch: { params: { flow: { value: -1 } } } },
  "beam-deflection": { say: "Make the beam 32 cm tall instead of 20. It sags about a third as much.", patch: { params: { h: { value: 0.32 } } } },
  "coupled-carts": { say: "Make the middle spring four times as stiff. The energy crosses over and returns in 1.3 seconds instead of 4.5.", patch: { params: { kc: { value: 120 } } } },
  collision: { say: "Make the copper puck twice as heavy. After the hit it keeps more of its speed.", patch: { params: { m1: { value: 2 } } } },
  "double-integral": { say: "Cut the volume into 24 slices. The steps along the edge almost disappear.", patch: { params: { n: { value: 24 } } } },
  "rotating-field": { say: "Swap two of the three wires. The field rotates the other way.", patch: { params: { swap: { value: 1 } } } },
  "complex-exponential": { say: "Let the arrow shrink while it turns. The coil becomes a narrowing spiral.", patch: { params: { s: { value: -0.3 } } } },
  "double-slit": { say: "Move the slits closer together. The stripes move further apart.", patch: { params: { d: { value: 170 } } } },
  tunnelling: { say: "Make the wall twice as thick. Only about a fifth as much gets through.", patch: { params: { w: { value: 0.8 } } } },
  "mohr-circle": { say: "Take the pull away and leave only the shear. The circle moves to the middle of the axes.", patch: { params: { sx: { value: 0 }, sy: { value: 0 } } } },
  gyroscope: { say: "Let the wheel spin only 5 times a second. It drops further, wobbles more and goes around the post faster.", patch: { params: { spin: { value: 5 } } } },
  "induction-motor": { say: "Give the bars five times the resistance. The motor starts with 30 N·m instead of 11.5, but under load it runs at about 2200 rpm instead of 2840.", patch: { params: { Rr: { value: 2 } } } },
  "slider-crank": { say: "Give the engine a longer rod. The two turning points of the piston become more alike.", patch: { params: { l: { value: 0.22 } } } },
};
