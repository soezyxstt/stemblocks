/** Which names of moments fit in one line. Only numbers, so that it can be tested without a browser. */

/**
 * The names from the first number up to the second one, all of them whole. `at` is the one that has to be there.
 * The names that stood there before stay as long as they can, so that nothing moves away under a finger.
 */
export function namesIn(widths: readonly number[], gap: number, room: number, at: number, was?: readonly [number, number]): [number, number] {
  const n = widths.length;
  if (!n) return [0, 0];
  const now = Math.min(Math.max(at, 0), n - 1);
  const long = (from: number, to: number) => widths.slice(from, to).reduce((s, w) => s + w, 0) + gap * (to - from - 1);
  let [from, to] = was && was[0] <= now && now < was[1] && was[1] <= n && long(...(was as [number, number])) <= room ? was : [now, now + 1];
  while (to < n && long(from, to + 1) <= room) to++;
  while (from > 0 && long(from - 1, to) <= room) from--;
  return [from, to];
}
