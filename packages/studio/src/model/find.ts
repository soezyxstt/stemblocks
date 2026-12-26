/** Search over the finished blocks, for people who do not know what they are called. */
import { fieldOf, type Entry } from "../catalog.ts";

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const words = (s: string) => plain(s).split(/[^a-z0-9]+/).filter(Boolean);
const SMALL = new Set(["a", "an", "and", "the", "of", "in", "on", "to", "for", "with", "is", "are", "how", "why", "what", "about"]);

/** One letter more, less, other or swapped, and two in a long word. */
function near(a: string, b: string): boolean {
  const most = a.length >= 9 ? 2 : a.length >= 5 ? 1 : 0;
  if (!most || Math.abs(a.length - b.length) > most) return false;
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + +(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    [before, row] = [row, next];
  }
  return row[b.length] <= most;
}
/** How well one word fits: 3 it begins so, 2 it is in there, 1 it is almost that. */
function fit(w: string, all: readonly string[]): number {
  let best = 0;
  for (const h of all) {
    // "springs" finds "spring", and "spring" finds "springs"
    if (h.startsWith(w) || (h.length >= 4 && w.startsWith(h) && w.length - h.length <= 3)) return 3;
    if (w.length >= 3 && h.includes(w)) best = Math.max(best, 2);
    else if (near(w, h)) best = Math.max(best, 1);
  }
  return best;
}
/** The blocks that have every word of the question, the best first. All of them for an empty one. */
export function find<T extends Entry>(list: readonly T[], query: string): T[] {
  const all = words(query);
  const asked = all.some((w) => !SMALL.has(w)) ? all.filter((w) => !SMALL.has(w)) : all;
  if (!asked.length) return [...list];
  return list.flatMap((e, i) => {
    const [title, other] = [words(`${e.title} ${e.id}`), words(`${e.topics.join(" ")} ${fieldOf(e)}`)];
    let score = 0;
    for (const w of asked) {
      const s = Math.max(fit(w, title) * 2, fit(w, other));
      if (!s) return [];
      score += s;
    }
    return [{ e, i, score }];
  }).sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.e);
}
