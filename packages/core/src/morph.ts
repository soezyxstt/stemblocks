/** One scene turning into another. Parts keep their identity through their node id. */
import type { Env } from "./expr.ts";
import type { Geo } from "./geo.ts";
import { mix, type V3 } from "./math.ts";
import type { Item, LineItem, MeshItem } from "./scene.ts";

const lerp = (a: Float32Array, b: Float32Array, s: number) => b.map((v, i) => a[i] + (v - a[i]) * s) as Float32Array;
const byNode = (items: readonly Item[]) => {
  const m = new Map<string, Item[]>();
  for (const i of items) (m.get(i.node) ?? m.set(i.node, []).get(i.node)!).push(i);
  return m;
};
export function faded<T extends Item>(it: T, k: number): T {
  if (it.t === "label") return { ...it, alpha: it.alpha * k };
  if (it.t === "loupe") return { ...it, alpha: it.alpha * k };
  if (it.t === "line") return { ...it, c: [it.c[0], it.c[1], it.c[2], it.c[3] * k] };
  const c = it.c.slice();
  for (let i = 3; i < it.n * 4; i += 4) c[i] *= k;
  return { ...it, c };
}
/** What stays of a picture when the next one comes: its words keep their numbers, and what has nearly faded is let go. */
export function left(items: readonly Item[], e: Env): Item[] {
  const clear = (it: Item): boolean => {
    if (it.t === "label" || it.t === "loupe") return it.alpha > 0.2;
    if (it.t === "line") return it.c[3] > 0.2;
    // Glass is faint to begin with
    for (let i = 3; i < it.n * 4; i += 4) if (it.c[i] > (it.glass ? 0.03 : 0.2)) return true;
    return false;
  };
  return items.filter(clear).map((it) => (it.t === "label" && !it.values ? { ...it, values: e } : it));
}
const alike = (a: Geo, b: Geo) => a === b || (a.c.length === b.c.length && a.i.length === b.i.length && a.inset === b.inset);

/** The scene s of the way from a to b, where s runs from 0 to 1. */
export function blend(a: readonly Item[], b: readonly Item[], s: number): Item[] {
  if (s >= 1) return b as Item[];
  const out: Item[] = [];
  const [A, B] = [byNode(a), byNode(b)];
  for (const [node, now] of B) {
    const was = A.get(node);
    if (!was) {
      out.push(...now.map((i) => faded(i, s)));
      continue;
    }
    const used = new Set<Item>();
    for (const it of now) {
      const old = was.find((o) => !used.has(o) && o.t === it.t && fits(o, it));
      if (!old) {
        out.push(faded(it, s));
        continue;
      }
      used.add(old);
      out.push(between(old, it, s));
    }
    for (const o of was) if (!used.has(o)) out.push(faded(o, 1 - s));
  }
  for (const [node, was] of A) if (!B.has(node)) out.push(...was.map((i) => faded(i, 1 - s)));
  return out;
}
function fits(o: Item, it: Item): boolean {
  if (it.t === "label" || it.t === "loupe") return true;
  if (it.t === "line") return (o as LineItem).p.length === it.p.length;
  const m = o as MeshItem;
  return m.n === it.n && alike(m.geo, it.geo);
}
function between(o: Item, it: Item, s: number): Item {
  if (it.t === "label") return { ...it, at: it.at.map((v, i) => mix((o as typeof it).at[i], v, s)) as V3, alpha: mix((o as typeof it).alpha, it.alpha, s) };
  if (it.t === "loupe") {
    const q = o as typeof it;
    const way = (a: V3, b: V3) => a.map((v, i) => mix(v, b[i], s)) as V3;
    return { ...it, on: way(q.on, it.on), at: way(q.at, it.at), r: mix(q.r, it.r, s), size: mix(q.size, it.size, s), alpha: mix(q.alpha, it.alpha, s), items: blend(q.items, it.items, s) };
  }
  if (it.t === "line") {
    const q = o as LineItem;
    return { ...it, p: lerp(q.p, it.p, s), c: it.c.map((v, i) => mix(q.c[i], v, s)) as LineItem["c"], width: mix(q.width, it.width, s) };
  }
  const m = o as MeshItem;
  const [n16, n4] = [it.n * 16, it.n * 4];
  const geo: Geo = m.geo === it.geo ? it.geo : { ...it.geo, c: lerp(m.geo.c, it.geo.c, s), n: lerp(m.geo.n, it.geo.n, s), col: m.geo.col && it.geo.col ? lerp(m.geo.col, it.geo.col, s) : it.geo.col, r: Math.max(m.geo.r, it.geo.r), brief: true };
  return {
    ...it, geo, m: lerp(m.m.subarray(0, n16), it.m.subarray(0, n16), s), c: lerp(m.c.subarray(0, n4), it.c.subarray(0, n4), s), b: lerp(m.b.subarray(0, it.n), it.b.subarray(0, it.n), s),
    look: { rough: mix(m.look.rough, it.look.rough, s), metal: mix(m.look.metal, it.look.metal, s), glow: mix(m.look.glow, it.look.glow, s), halo: it.look.halo },
  };
}
