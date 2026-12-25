/**
 * Cutaways. A plane or a wedge takes a piece out of a solid, and the face of the cut is closed. The
 * browser does this for each pixel; the two painters without a GPU ask here for the faces that are left.
 */
import type { Geo } from "./geo.ts";
import { type RGB, type Theme, type Tone } from "./look.ts";
import { cross, dot, unit, type V3 } from "./math.ts";

/** x, y, z and w: a point is on the side that goes where x px + y py + z pz + w is below zero. */
export type Plane = [number, number, number, number];
export type Cut = {
  a: Plane;
  /** The other side of a wedge. What is below both planes goes */
  b?: Plane;
  /** A wedge of more than half a turn: what is below one of them goes */
  either?: boolean;
  /** Colours of the face and of the lines on it, linear */
  face: RGB; ink: RGB;
  lines: boolean;
  /** From one line to the next. It follows the size of the picture by default */
  gap?: number;
  /** Slant of the lines, in radians */
  slant: number;
  /** A plane on its way: whose cut it is, how far it has come, and where it ends */
  way?: { owner: string; amount: number; w: number };
};

export const COPPER: RGB = [0.8, 0.33, 0.16];
const SCORED: RGB = [0.52, 0.17, 0.06];
/** Lines across a picture as wide as this many of them */
const MANY = 110;
/** Half of a line, as a share of the distance between two */
export const HALF = 0.12;

/** Two planes that take out a wedge around an axis. It opens towards `m`, which stands on the axis. */
export function wedge(at: V3, axis: V3, m: V3, angle: number): Pick<Cut, "a" | "b" | "either"> {
  const s = cross(axis, m);
  const h = Math.min(angle, Math.PI * 2) / 2;
  const side = (k: number): Plane => {
    const n = m.map((v, i) => -Math.sin(h) * v + k * Math.cos(h) * s[i]) as V3;
    return [n[0], n[1], n[2], -dot(n, at)];
  };
  // Half a turn has one face and not two in the same place
  if (Math.abs(h - Math.PI / 2) < 1e-6) return { a: side(1) };
  return { a: side(1), b: side(-1), either: h > Math.PI / 2 };
}
const over = (p: Plane, q: ArrayLike<number>) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3];
/** Whether the cut takes this point away. */
export function gone(c: Cut, q: ArrayLike<number>): boolean {
  const a = over(c.a, q) < 0;
  if (!c.b) return a;
  const b = over(c.b, q) < 0;
  return c.either ? a || b : a && b;
}

/** Where a line of sight comes out of the part that is gone, as a share of the way from a to b, or null. `b` is kept. */
export function exit(c: Cut, a: V3, b: V3): number | null {
  const both = !!c.b && !c.either;
  let [lo, hi] = [0, both ? 1 : -1];
  for (const p of c.b ? [c.a, c.b] : [c.a]) {
    const [u, v] = [over(p, a), over(p, b)];
    const s = u / (u - v);
    if (u < 0 && v >= 0) hi = both ? Math.min(hi, s) : Math.max(hi, s);
    if (both && u >= 0) lo = v < 0 ? Math.max(lo, s) : 2;
  }
  return hi < 0 || hi >= 1 || lo >= hi ? null : hi;
}

/** What the face of a cut looks like. `own` is the colour of the part, `turn` keeps neighbours apart. */
export function faceOf(o: { face?: string; tone?: Tone; gap?: number; angle?: number }, theme: Theme, own: RGB, turn: number): Pick<Cut, "face" | "ink" | "lines" | "gap" | "slant"> {
  const part = o.face === "part" && !o.tone;
  const base = o.tone ? theme.tones[o.tone] : part ? own : COPPER;
  // Lines are darker than the face, and lighter on something black
  const bright = 0.3 * base[0] + 0.6 * base[1] + 0.1 * base[2];
  const ink = base === COPPER ? SCORED : (base.map((v) => (bright > 0.06 ? v * 0.42 : v + 0.16)) as RGB);
  return { face: base, ink, lines: o.face !== "plain", gap: o.gap, slant: o.angle ?? (part && turn % 2 ? (3 * Math.PI) / 4 : Math.PI / 4) };
}
/** Two directions in a plane. The same in every painter, so that the lines are the same. */
export function basis(p: Plane): [V3, V3] {
  const n: V3 = [p[0], p[1], p[2]];
  const t = unit(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  return [t, cross(n, t)];
}
/** Lines for one unit of length across them. */
export const rate = (c: Cut, width: number) => (c.gap && c.gap > 0 ? 1 / c.gap : (Math.SQRT2 * MANY) / width);

// ------------------------------------------------------------------ faces

/** The polygons of a shape. Some have none, because their painters have a shorter way; then it is the triangles. */
export function facesOf(g: Geo): number[][][] {
  if (g.faces.length && !g.path && !g.round) return g.faces;
  let f = made.get(g);
  if (!f) {
    f = [];
    for (let k = 0; k < g.i.length; k += 3) f.push([[g.i[k], g.i[k + 1], g.i[k + 2]]]);
    made.set(g, f);
  }
  return f;
}
const made = new WeakMap<Geo, number[][][]>();

/** The part of an outline on one side of a plane. Where it is cut in two, a line without area joins the parts. */
function half(p: readonly V3[], q: Plane, sign: 1 | -1, eps: number): V3[] {
  const out: V3[] = [];
  if (!p.length) return out;
  let a = p[p.length - 1];
  let sa = side(q, a, eps) * sign;
  for (const b of p) {
    const sb = side(q, b, eps) * sign;
    if (sa >= 0 !== sb >= 0) out.push(between(a, b, sa, sb));
    if (sb >= 0) out.push(b);
    [a, sa] = [b, sb];
  }
  return out.length > 2 ? out : [];
}
const side = (q: Plane, p: V3, eps: number) => {
  const s = over(q, p);
  return Math.abs(s) < eps ? 0 : s;
};
/** Worked out from the same end by both faces that meet there, so that the points are the same. */
function between(a: V3, b: V3, sa: number, sb: number): V3 {
  if (sa < sb) [a, b, sa, sb] = [b, a, sb, sa];
  const k = sa / (sa - sb);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}
const some = (rings: V3[][]) => rings.filter((r) => r.length > 2);
/** What a cut leaves of a face: nothing, one piece or two. Each is an outline with its holes. */
export function leaves(face: V3[][], c: Cut, eps: number): V3[][][] {
  const keep = (rings: V3[][], p: Plane, s: 1 | -1) => some(rings.map((r) => half(r, p, s, eps)));
  const first = keep(face, c.a, 1);
  if (!c.b) return first.length ? [first] : [];
  if (c.either) {
    const both = keep(first, c.b, 1);
    return both.length ? [both] : [];
  }
  return [first, keep(keep(face, c.a, -1), c.b, 1)].filter((q) => q.length);
}
/** The closed face that a plane cuts out of a solid, as outlines and holes. */
function section(faces: readonly V3[][][], p: Plane, eps: number): V3[][] {
  const from: V3[] = [];
  const to: V3[] = [];
  for (const face of faces) {
    const hits: V3[] = [];
    for (const r of face) for (let k = 0; k < r.length; k++) {
      const [a, b] = [r[k], r[(k + 1) % r.length]];
      const [sa, sb] = [side(p, a, eps), side(p, b, eps)];
      if (sa >= 0 !== sb >= 0) hits.push(between(a, b, sa, sb));
    }
    if (hits.length > 2) {
      // They lie on one line: in and out of the face by turns
      const far = hits.reduce((m, q) => (gap2(q, hits[0]) > gap2(m, hits[0]) ? q : m), hits[0]);
      const d: V3 = [far[0] - hits[0][0], far[1] - hits[0][1], far[2] - hits[0][2]];
      hits.sort((a, b) => dot(a, d) - dot(b, d));
    }
    for (let k = 0; k + 1 < hits.length; k += 2) if (gap2(hits[k], hits[k + 1]) > eps * eps) {
      from.push(hits[k]);
      to.push(hits[k + 1]);
    }
  }
  // Pieces that touch become one way round
  const free = from.map((_, k) => k);
  const out: V3[][] = [];
  const near = (eps * 40) ** 2;
  while (free.length) {
    const k = free.pop()!;
    const ring = [from[k], to[k]];
    for (;;) {
      const end = ring[ring.length - 1];
      if (ring.length > 2 && gap2(end, ring[0]) < near) break;
      let [best, low, flip] = [-1, near, false];
      for (let i = 0; i < free.length; i++) {
        const [a, b] = [gap2(from[free[i]], end), gap2(to[free[i]], end)];
        if (a < low) [best, low, flip] = [i, a, false];
        if (b < low) [best, low, flip] = [i, b, true];
      }
      if (best < 0) break;
      const j = free[best];
      free[best] = free[free.length - 1];
      free.pop();
      ring.push(flip ? from[j] : to[j]);
    }
    if (ring.length > 2) out.push(ring);
  }
  return out;
}
const gap2 = (a: V3, b: V3) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

export type Cap = { plane: Plane; rings: V3[][]; /** The lines on it, as thin areas */ lines: V3[][] };
/** The faces of a cut through a solid. */
export function capsOf(faces: readonly V3[][][], c: Cut, eps: number, width: number): Cap[] {
  const out: Cap[] = [];
  for (const [p, other] of [[c.a, c.b], [c.b, c.a]] as const) {
    if (!p) continue;
    let rings = section(faces, p, eps);
    if (other) rings = some(rings.map((r) => half(r, other, c.either ? 1 : -1, eps)));
    if (!rings.length) continue;
    const lines: V3[][] = [];
    if (c.lines) {
      const [t, q] = basis(p);
      const [cs, sn, k] = [Math.cos(c.slant), Math.sin(c.slant), rate(c, width)];
      const d = t.map((v, i) => (cs * v + sn * q[i]) * k) as V3;
      let [lo, hi] = [Infinity, -Infinity];
      for (const r of rings) for (const v of r) [lo, hi] = [Math.min(lo, dot(v, d)), Math.max(hi, dot(v, d))];
      if (hi - lo < 600) for (let n = Math.floor(lo - 0.5); n + 0.5 - HALF < hi; n++) for (const r of rings) {
        const strip = half(half(r, [d[0], d[1], d[2], -(n + 0.5 - HALF)], 1, 0), [-d[0], -d[1], -d[2], n + 0.5 + HALF], 1, 0);
        if (strip.length) lines.push(strip);
      }
    }
    out.push({ plane: p, rings, lines });
  }
  return out;
}

// ------------------------------------------------------------------ a plane on its way

const boxes = new WeakMap<Geo, [V3, V3]>();
/** How far a shape reaches against a direction: the lowest value of n times a place in it. */
export function lowest(g: Geo, m: ArrayLike<number>, o: number, n: ArrayLike<number>): number {
  let b = boxes.get(g);
  if (!b) {
    const [lo, hi]: V3[] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
    for (let k = 0; k < g.c.length; k++) [lo[k % 3], hi[k % 3]] = [Math.min(lo[k % 3], g.c[k]), Math.max(hi[k % 3], g.c[k])];
    boxes.set(g, (b = [lo.map((v, i) => (v + hi[i]) / 2) as V3, lo.map((v, i) => (hi[i] - v) / 2) as V3]));
  }
  let v = n[0] * m[o + 12] + n[1] * m[o + 13] + n[2] * m[o + 14];
  let r = 0;
  for (let i = 0; i < 3; i++) {
    const w = n[0] * m[o + i * 4] + n[1] * m[o + i * 4 + 1] + n[2] * m[o + i * 4 + 2];
    v += w * b[0][i];
    r += g.round ? (w * b[1][i]) ** 2 : Math.abs(w) * b[1][i];
  }
  return v - (g.round ? Math.sqrt(r) : r);
}
