/** The blocks that are on the page now, so that text and agents can find them by id. */
import type { Stem } from "./stem.ts";

const all = new Set<Stem>();
const watchers = new Set<() => void>();
let list: readonly Stem[] = [];
const changed = () => {
  list = [...all];
  watchers.forEach((f) => f());
};
export function register(s: Stem): () => void {
  all.add(s);
  changed();
  return () => {
    all.delete(s);
    changed();
  };
}
export const stems = (): readonly Stem[] => list;
export const stemById = (id: string): Stem | undefined => list.find((s) => s.id === id);
export function onStems(f: () => void): () => void {
  watchers.add(f);
  return () => void watchers.delete(f);
}
