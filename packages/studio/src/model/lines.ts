/** What changed between two texts, line by line, and inside a line that only changed in part. */
export type Bit = { s: string; on: boolean };
export type Line = { t: "same" | "in" | "out"; bits: Bit[]; /** Lines that are left out before this one */ gap?: number };

const whole = (s: string, on = false): Bit[] => [{ s, on }];
/** The middle of a line that is not the same at both ends. */
function halves(a: string, b: string): [Bit[], Bit[]] {
  let i = 0;
  while (i < Math.min(a.length, b.length) && a[i] === b[i]) i++;
  let j = 0;
  while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  // Whole words read better than single letters
  while (i > 0 && /[\w.]/.test(a[i - 1])) i--;
  while (j > 0 && /[\w.]/.test(a[a.length - j])) j--;
  const cut = (s: string) => [{ s: s.slice(0, i), on: false }, { s: s.slice(i, s.length - j), on: true }, { s: s.slice(s.length - j), on: false }].filter((x) => x.s);
  return i + j < Math.max(a.length, b.length) * 0.25 ? [whole(a), whole(b)] : [cut(a), cut(b)];
}
const kept = new Map<string, ReturnType<typeof compare>>();
/** The same as `compare`, but the last ones are kept: a conversation asks again each time it comes back on the screen. */
export function changes(before: string, after: string): ReturnType<typeof compare> {
  const key = `${before.length}:${before}${after}`;
  const c = kept.get(key) ?? compare(before, after);
  kept.delete(key);
  kept.set(key, c);
  if (kept.size > 40) kept.delete(kept.keys().next().value!);
  return c;
}
export function compare(before: string, after: string, around = 0): { lines: Line[]; added: number; removed: number } {
  // A comma that only appears because another line follows is not a change
  const bare = (s: string) => s.split("\n").map((l) => l.replace(/,$/, ""));
  const [a, b] = [bare(before), bare(after)];
  let top = 0;
  while (top < Math.min(a.length, b.length) && a[top] === b[top]) top++;
  let end = 0;
  while (end < Math.min(a.length, b.length) - top && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const [p, q] = [a.slice(top, a.length - end), b.slice(top, b.length - end)];
  const all: { t: Line["t"]; s: string }[] = a.slice(0, top).map((s) => ({ t: "same", s }));
  if (p.length * q.length > 4_000_000) all.push(...p.map((s) => ({ t: "out" as const, s })), ...q.map((s) => ({ t: "in" as const, s })));
  else {
    const w = q.length + 1;
    const best = new Uint32Array((p.length + 1) * w);
    for (let i = p.length - 1; i >= 0; i--) for (let j = q.length - 1; j >= 0; j--) best[i * w + j] = p[i] === q[j] ? best[(i + 1) * w + j + 1] + 1 : Math.max(best[(i + 1) * w + j], best[i * w + j + 1]);
    for (let i = 0, j = 0; i < p.length || j < q.length; ) {
      if (i < p.length && j < q.length && p[i] === q[j]) {
        all.push({ t: "same", s: p[i++] });
        j++;
      } else if (i < p.length && (j >= q.length || best[(i + 1) * w + j] >= best[i * w + j + 1])) all.push({ t: "out", s: p[i++] });
      else all.push({ t: "in", s: q[j++] });
    }
  }
  all.push(...a.slice(a.length - end).map((s) => ({ t: "same" as const, s })));
  const near = (i: number) => all.slice(Math.max(0, i - around), i + around + 1).some((l) => l.t !== "same");
  const out: Line[] = [];
  let gap = 0;
  for (let i = 0; i < all.length; ) {
    if (all[i].t === "same") {
      if (near(i)) {
        out.push({ t: "same", bits: whole(all[i].s), gap });
        gap = 0;
      } else gap++;
      i++;
      continue;
    }
    // Lines out and lines in that stand together are compared in pairs
    const run = [];
    while (i < all.length && all[i].t !== "same") run.push(all[i++]);
    const [gone, come] = [run.filter((l) => l.t === "out"), run.filter((l) => l.t === "in")];
    const pairs = gone.length === come.length ? gone.map((l, k) => halves(l.s, come[k].s)) : [];
    const first = out.length;
    gone.forEach((l, k) => out.push({ t: "out", bits: pairs[k]?.[0] ?? whole(l.s) }));
    come.forEach((l, k) => out.push({ t: "in", bits: pairs[k]?.[1] ?? whole(l.s) }));
    out[first].gap = gap;
    gap = 0;
  }
  return { lines: out, added: all.filter((l) => l.t === "in").length, removed: all.filter((l) => l.t === "out").length };
}
