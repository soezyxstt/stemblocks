/**
 * Solid shapes as a drawing: an even colour with an edge around it, and the usual symbols of
 * mechanics for a spring and a damper. The flat view uses it, the others show the solid thing.
 * What a vocabulary draws without a flat look of its own becomes such a drawing too.
 */
import type { Geo } from "./geo.ts";
import type { RGB, Surface, Theme } from "./look.ts";
import { apply, cross, dot, invert, len, mix, unit, type M4, type V3 } from "./math.ts";
import type { LineItem } from "./scene.ts";
import type { View } from "./types.ts";

/** These are lines and words in every view. All other types become a drawing, a new one too. */
export const LINES: ReadonlySet<string> = new Set(["group", "line", "trail", "dimension", "label"]);
/** An arrow is a mark, and a spring and a damper are lines already. */
export const EDGED: ReadonlySet<string> = new Set(["box", "sphere", "cylinder", "lathe", "extrude", "sweep", "tube"]);
/** More faces than this belong to a relief, whose edge would cost more than it tells. */
const MOST = 8000;
const EDGE = 1.5;
/** So many flat pieces side by side are tiles of one picture, and edges would lay a grid over it. */
export const TILES = 20;

/** The surface on its way to paper: no lamp, no gloss. */
export const paperOf = (s: Surface, flat: number): Surface => (flat && !s.halo ? { ...s, rough: mix(s.rough, 1, flat), metal: mix(s.metal, 0, flat), glow: mix(s.glow, 1, flat) } : s);
/** The colour of an edge: that of the shape, on its way to ink. */
export const edgeOf = (c: ArrayLike<number>, theme: Theme): RGB => theme.tones.ink.map((v, i) => mix(c[i], v, 0.78)) as RGB;
/** Towards the eye of the flat view. */
export function flatDir(view: View | undefined): V3 {
  const [yaw, pitch] = [view?.flat?.yaw ?? 0, view?.flat?.pitch ?? 0].map((d) => (d * Math.PI) / 180);
  return [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
}

const known = new WeakMap<Geo, Map<string, Float32Array>>();
/** Where the outside of a shape turns away from the eye, two points for each piece, in the space of the shape. */
function rimOf(g: Geo, dir: V3, grow: V3): Float32Array {
  let kept = known.get(g);
  if (!kept) known.set(g, (kept = new Map()));
  const key = [...dir, ...grow].map((x) => x.toFixed(4)).join();
  const was = kept.get(key);
  if (was) return was;
  const count = g.c.length / 3;
  const at = new Float64Array(g.c.length);
  const same = new Int32Array(count);
  const ids = new Map<string, number>();
  const fine = 1e5 / (g.r || 1);
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) at[i * 3 + k] = g.c[i * 3 + k] + g.n[i * 3 + k] * grow[k];
    const id = `${Math.round(at[i * 3] * fine)},${Math.round(at[i * 3 + 1] * fine)},${Math.round(at[i * 3 + 2] * fine)}`;
    same[i] = ids.get(id) ?? i;
    if (same[i] === i) ids.set(id, i);
  }
  /** Each edge with how many faces to the eye it has, less those that look away */
  const edges = new Map<number, { a: number; b: number; front: number; back: number }>();
  for (const face of g.faces) {
    const n: V3 = [0, 0, 0];
    const l = face[0];
    for (let k = 0; k < l.length; k++) {
      const [p, q] = [l[k] * 3, l[(k + 1) % l.length] * 3];
      n[0] += (at[p + 1] - at[q + 1]) * (at[p + 2] + at[q + 2]);
      n[1] += (at[p + 2] - at[q + 2]) * (at[p] + at[q]);
      n[2] += (at[p] - at[q]) * (at[p + 1] + at[q + 1]);
    }
    const size = len(n);
    if (!(size > 1e-14)) continue;
    // A face seen from its edge counts as turned away
    const front = dot(n, dir) > 0.012 * size;
    for (const ring of face) for (let k = 0; k < ring.length; k++) {
      const [a, b] = [same[ring[k]], same[ring[(k + 1) % ring.length]]];
      if (a === b) continue;
      const id = Math.min(a, b) * count + Math.max(a, b);
      let s = edges.get(id);
      if (!s) edges.set(id, (s = { a, b, front: 0, back: 0 }));
      if (front) s.front++;
      else s.back++;
    }
  }
  const out: number[] = [];
  for (const s of edges.values()) if (s.front % 2 === 1) for (const i of [s.a, s.b]) out.push(at[i * 3], at[i * 3 + 1], at[i * 3 + 2]);
  if (kept.size > 48) kept.clear();
  const made = Float32Array.from(out);
  kept.set(key, made);
  return made;
}

/** Collects the edges of all copies of a node, and gives them as few items. */
export class Edges {
  private readonly sets = new Map<string, { p: number[]; c: number[]; w: number; alpha: number }>();
  private readonly dir: V3;
  private readonly unit: number;
  private readonly theme: Theme;
  /** `unit` is the length of a pixel in the scene. */
  constructor(dir: V3, unit: number, theme: Theme) {
    this.dir = dir;
    this.unit = unit;
    this.theme = theme;
  }
  /** `thick` is how wide the shape is where it is thin, and `bulge` the radius with which it comes towards the eye behind its edge. */
  add(g: Geo, m: M4, edge: number, color: ArrayLike<number>, alpha: number, thick: number, bulge: number): void {
    const w = Math.min(EDGE, (thick / this.unit) * 0.1);
    if (w < 0.6 || alpha < 0.02 || g.faces.length > MOST) return;
    const key = `${w.toFixed(1)}|${alpha.toFixed(2)}`;
    let s = this.sets.get(key);
    if (!s) this.sets.set(key, (s = { p: [], c: [], w, alpha }));
    const c = edgeOf(color, this.theme);
    const { dir } = this;
    // The inner half of the line would else be inside the shape
    const lift = Math.sqrt(Math.max(0, bulge) * w * this.unit);
    const put = (x: number, y: number, z: number) => {
      s.p.push(x + dir[0] * lift, y + dir[1] * lift, z + dir[2] * lift);
      s.c.push(c[0], c[1], c[2]);
    };
    const size = [0, 4, 8].map((i) => Math.hypot(m[i], m[i + 1], m[i + 2]) || 1e-9);
    // A sphere that is stretched has the edge of any other shape
    if (g.round === "sphere" && Math.abs(size[1] / size[0] - 1) < 0.01 && Math.abs(size[2] / size[0] - 1) < 0.01) {
      const r = size[0] / 2;
      const [a, b] = across(dir);
      const n = Math.max(16, Math.min(64, Math.round(Math.sqrt(r / this.unit) * 6)));
      for (let k = 0; k < n; k++) for (const q of [k, k + 1]) {
        const [x, y] = [Math.cos((q / n) * Math.PI * 2) * r, Math.sin((q / n) * Math.PI * 2) * r];
        put(m[12] + a[0] * x + b[0] * y, m[13] + a[1] * x + b[1] * y, m[14] + a[2] * x + b[2] * y);
      }
      return;
    }
    const back = invert(m);
    const local = unit([0, 1, 2].map((r) => back[r] * dir[0] + back[4 + r] * dir[1] + back[8 + r] * dir[2]) as V3);
    const p = rimOf(g, local, size.map((q) => (g.inset ? 0 : edge / q)) as V3);
    for (let i = 0; i < p.length; i += 3) put(...apply(m, p[i], p[i + 1], p[i + 2]));
  }
  items(node: string): LineItem[] {
    return [...this.sets.values()].filter((s) => s.p.length).map((s) => ({ t: "line", node, p: Float32Array.from(s.p), col: Float32Array.from(s.c), c: [0, 0, 0, s.alpha], width: s.w, dash: false, pieces: true }));
  }
}
/** Two directions across the line of sight. */
function across(dir: V3): [V3, V3] {
  const a = unit(cross(Math.abs(dir[1]) > 0.9 ? [0, 0, -1] : [0, 1, 0], dir));
  return [a, cross(dir, a)];
}

/** The direction in the picture that is at right angles to a part, or null when it points at the reader. */
export function besideOf(d: V3, dir: V3): V3 | null {
  const n = cross(dir, unit(d));
  return len(n) > 0.2 ? unit(n) : null;
}
/** A spring: a straight end, a zigzag with one tooth for each turn, a straight end. */
export function zigzag(from: V3, d: V3, side: V3, r: number, turns: number): V3[] {
  const n = Math.max(2, Math.round(turns)) * 2;
  const lead = Math.min(0.1, r / len(d));
  const at = (s: number, h: number) => from.map((x, i) => x + d[i] * s + side[i] * h) as V3;
  return [at(0, 0), at(lead, 0), ...Array.from({ length: n }, (_, k) => at(lead + ((1 - 2 * lead) * (k + 0.5)) / n, k % 2 ? -r : r)), at(1 - lead, 0), at(1, 0)];
}
/** A damper: an open pot on the one rod, and a plate on the other. */
export function dashpot(from: V3, d: V3, side: V3, r: number, body: number, head: number): V3[][] {
  const L = len(d);
  const at = (s: number, h: number) => from.map((x, i) => x + (d[i] / L) * s + side[i] * h) as V3;
  const floor = Math.min(r * 0.8, head * 0.5);
  return [[at(0, 0), at(floor, 0)], [at(body, r), at(floor, r), at(floor, -r), at(body, -r)], [at(head, r * 0.8), at(head, -r * 0.8)], [at(head, 0), at(L, 0)]];
}
