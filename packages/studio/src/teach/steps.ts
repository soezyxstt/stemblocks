/** The order of the steps of a lesson: through the story of each model, then on to the next model, then the end. */
import type { StemDoc } from "@stemblocks/core";

/** `step` counts from 0. LAST is the last step of a model whose steps are not known yet. `item` is the number of models at the end. */
export type Place = { item: number; step: number };
export const LAST = -1;
/** The steps of each model. Null while a model is not loaded */
export type Counts = readonly (number | null)[];

/** The beats of the story. A model without a story is one step, which is null. */
export const stepsOf = (doc: Pick<StemDoc, "story">): (string | null)[] => (doc.story?.length ? doc.story.map((b) => b.id) : [null]);
export const atEnd = (p: Place, counts: Counts): boolean => p.item >= counts.length;

/** Puts a place inside what is there, once the steps are known. */
export function settle(p: Place, counts: Counts): Place {
  if (p.item >= counts.length) return { item: counts.length, step: 0 };
  const item = Math.max(0, p.item);
  const n = counts[item];
  if (n === null) return { item, step: p.step };
  return { item, step: p.step === LAST ? n - 1 : Math.min(Math.max(p.step, 0), n - 1) };
}
export function next(p: Place, counts: Counts): Place {
  const at = settle(p, counts);
  if (atEnd(at, counts)) return at;
  const n = counts[at.item];
  // A model that is still on its way can be passed over
  return n !== null && at.step < n - 1 ? { item: at.item, step: at.step + 1 } : settle({ item: at.item + 1, step: 0 }, counts);
}
export function previous(p: Place, counts: Counts): Place {
  const at = settle(p, counts);
  if (!atEnd(at, counts) && at.step > 0) return { item: at.item, step: at.step - 1 };
  return at.item > 0 ? settle({ item: at.item - 1, step: LAST }, counts) : at;
}
export const first = (): Place => ({ item: 0, step: 0 });
/** The last step of the last model, before the end. */
export const last = (counts: Counts): Place => settle({ item: Math.max(0, counts.length - 1), step: LAST }, counts);
export const start = (item: number | undefined, counts: Counts): Place => settle({ item: Math.min(Math.max(0, Math.trunc(item || 0)), Math.max(0, counts.length - 1)), step: 0 }, counts);

/** Two or three parameters that matter for a step: what it shows, then what it sets, then the first ones that a reader may change. */
export function keyParams(doc: Pick<StemDoc, "params" | "story">, shown: readonly string[], step: number, most = 3): string[] {
  const open = Object.entries(doc.params ?? {}).filter(([, p]) => !p.hidden).map(([n]) => n);
  const set = doc.story?.[step]?.set ?? {};
  const own = [...new Set([...shown, ...open.filter((n) => Object.hasOwn(set, n))])];
  return (own.length ? own : open).slice(0, most);
}
