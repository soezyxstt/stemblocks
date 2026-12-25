/**
 * Shapes. A vertex is a skeleton point `c` and a direction `n`. The renderer moves it out by a
 * radius that does not scale with the shape, so one box geometry serves every size with the
 * same soft edge, and one spring serves every length with the same wire.
 */
import earcut from "earcut";
import { cross, sub, unit, type V3 } from "./math.ts";

export type Geo = {
  c: Float32Array;
  n: Float32Array;
  i: Uint32Array;
  /** 1: the edge is cut into the shape (boxes, rods). 0: it grows around the skeleton (wires) */
  inset: 0 | 1;
  /** Closed: the inside never shows, and a cut through it has a face */
  solid: boolean;
  /** Radius around the origin, for shadows and for picking */
  r: number;
  /** Colour of each vertex, linear */
  col?: Float32Array;
  /** Polygons for the vector painter. Each is an outline and its holes */
  faces: number[][][];
  round?: "sphere";
  /** The middle line of a wire, which the vector painter draws as one stroke */
  path?: readonly V3[];
  pipe?: number;
  /** Made for one frame; its buffers can go right after */
  brief?: boolean;
  /** Shapes of different frames with the same home share their buffers */
  home?: object;
  /** Pointing at the unit cube around it counts as pointing at it */
  hull?: boolean;
  /** The same shape for an edge of so many pixels on a page. What nobody can see needs no triangles */
  soft?: (px: number) => Geo;
};

/**
 * The same shape seen in a mirror (z turned round). A matrix that mirrors turns every triangle
 * inside out; with this shape and the matrix turned back, inside and outside are right again.
 */
export function mirrored(g: Geo): Geo {
  const old = twins.get(g);
  if (old) return old;
  const turn = (a: Float32Array) => a.map((v, i) => (i % 3 === 2 ? -v : v));
  const i = new Uint32Array(g.i.length);
  for (let k = 0; k < i.length; k += 3) i.set([g.i[k], g.i[k + 2], g.i[k + 1]], k);
  const twin: Geo = { ...g, c: turn(g.c), n: turn(g.n), i, faces: g.faces.map((f) => f.map((ring) => [...ring].reverse())), path: g.path?.map((q): V3 => [q[0], q[1], -q[2]]) };
  twins.set(g, twin);
  return twin;
}
const twins = new WeakMap<Geo, Geo>();

export class Builder {
  c: number[] = [];
  n: number[] = [];
  i: number[] = [];
  faces: number[][][] = [];
  add(c: readonly number[], n: readonly number[]): number {
    this.c.push(c[0], c[1], c[2]);
    this.n.push(n[0], n[1], n[2]);
    return this.c.length / 3 - 1;
  }
  tri(a: number, b: number, c: number) {
    this.i.push(a, b, c);
  }
  quad(a: number, b: number, c: number, d: number, face = false) {
    this.i.push(a, b, c, a, c, d);
    if (face) this.faces.push([[a, b, c, d]]);
  }
  /** A grid of rows, each a list of vertices, joined in order. */
  skin(rows: number[][], face: (row: number) => boolean = () => false, flip = false) {
    for (let r = 0; r + 1 < rows.length; r++) {
      for (let k = 0; k + 1 < rows[r].length; k++) {
        const [a, b, c, d] = [rows[r][k], rows[r][k + 1], rows[r + 1][k + 1], rows[r + 1][k]];
        if (flip) this.quad(a, d, c, b, face(r));
        else this.quad(a, b, c, d, face(r));
      }
    }
  }
  done(more: Partial<Geo> = {}): Geo {
    let r = 0;
    for (let k = 0; k < this.c.length; k += 3) r = Math.max(r, Math.hypot(this.c[k], this.c[k + 1], this.c[k + 2]));
    return { c: Float32Array.from(this.c), n: Float32Array.from(this.n), i: Uint32Array.from(this.i), inset: 0, solid: true, r, faces: this.faces, ...more };
  }
}

const cache = new Map<string, Geo>();
/** Builds a shape once for each key. Old ones leave when there are many. */
export function shape(key: string, make: () => Geo): Geo {
  let g = cache.get(key);
  if (g) {
    cache.delete(key);
    cache.set(key, g);
    return g;
  }
  g = make();
  cache.set(key, g);
  if (cache.size > 400) cache.delete(cache.keys().next().value!);
  return g;
}

/** A unit cube. Its edges are rounded by the renderer. */
export const box = (): Geo => shape("box", () => ({ ...cuboid(3), soft: (px: number) => (px < FINE ? cube() : px < 2.5 ? chamfered() : box()) }));
/** The same with one bend for each edge: 108 triangles. Up to an edge of 2.5 pixels it looks the same. */
const chamfered = () => shape("box1", () => cuboid(1));
/** An edge that is smaller than this, in pixels, is as good as sharp */
export const FINE = 0.35;
/** A unit cube with sharp edges: 12 triangles, where the other one needs 588. For pictures made of many of them. */
export const cube = () => shape("cube", () => cuboid(0));
function cuboid(K: number): Geo {
  const b = new Builder();
  // Offsets from the flat part to the edge, for the low corner and for the high corner
  const cols = !K ? [[-1, 0], [1, 0]] : [...Array.from({ length: K + 1 }, (_, k) => [-1, -1 + k / K]), ...Array.from({ length: K + 1 }, (_, k) => [1, k / K])];
  const bend = (o: number) => Math.tan((o * Math.PI) / 4);
  for (let f = 0; f < 6; f++) {
    const a = f % 3;
    const s = f < 3 ? 1 : -1;
    const rows = cols.map(([sv, ov]) => cols.map(([su, ou]) => {
      const c = [0, 0, 0];
      const n = [0, 0, 0];
      c[a] = s / 2;
      n[a] = s;
      const [p, q] = s > 0 ? [(a + 1) % 3, (a + 2) % 3] : [(a + 2) % 3, (a + 1) % 3];
      c[p] = su / 2;
      c[q] = sv / 2;
      n[p] = bend(ou);
      n[q] = bend(ov);
      return b.add(c, unit(n as V3));
    }));
    b.skin(rows);
    b.faces.push([[rows[K][K], rows[K][K + 1], rows[K + 1][K + 1], rows[K + 1][K]]]);
  }
  return b.done({ inset: 1 });
}

/** A unit rod along y, 1 wide and 1 long. */
export const rod = (seg: number): Geo => shape(`rod${seg}`, () => {
  const b = new Builder();
  const K = 3;
  const ring = (y: number, up: number, out: number) => Array.from({ length: seg + 1 }, (_, k) => {
    const a = (k / seg) * Math.PI * 2;
    return b.add([Math.sin(a) / 2, y, Math.cos(a) / 2], [Math.sin(a) * out, up, Math.cos(a) * out]);
  });
  const hub = (y: number) => Array.from({ length: seg + 1 }, () => b.add([0, y, 0], [0, Math.sign(y), 0]));
  const q = (k: number) => (k / K) * (Math.PI / 2);
  const low = Array.from({ length: K + 1 }, (_, k) => ring(-0.5, -Math.cos(q(k)), Math.sin(q(k))));
  const high = Array.from({ length: K + 1 }, (_, k) => ring(0.5, Math.sin(q(k)), Math.cos(q(k))));
  b.skin([hub(-0.5), ...low, ...high, hub(0.5)], (r) => r === K + 1);
  b.faces.push([low[0].slice(0, -1).reverse()], [high[K].slice(0, -1)]);
  return b.done({ inset: 1, soft: (px) => (px < FINE ? post(seg) : rod(seg)) });
});
/** The same rod with sharp ends: 4 triangles for each side, where the other one needs 18. */
const post = (seg: number) => shape(`post${seg}`, () => {
  const b = new Builder();
  const ring = (y: number, up: number) => Array.from({ length: seg + 1 }, (_, k) => {
    const a = (k / seg) * Math.PI * 2;
    return b.add([Math.sin(a) / 2, y, Math.cos(a) / 2], up ? [0, up, 0] : [Math.sin(a), 0, Math.cos(a)]);
  });
  const [under, low, high, over] = [ring(-0.5, -1), ring(-0.5, 0), ring(0.5, 0), ring(0.5, 1)];
  const [foot, head] = [b.add([0, -0.5, 0], [0, -1, 0]), b.add([0, 0.5, 0], [0, 1, 0])];
  b.skin([low, high], () => true);
  for (let k = 0; k < seg; k++) {
    b.tri(foot, under[k + 1], under[k]);
    b.tri(head, over[k], over[k + 1]);
  }
  b.faces.push([under.slice(0, -1).reverse()], [over.slice(0, -1)]);
  return b.done({ inset: 1 });
});

/** A unit ball. */
export const ball = (seg: number) => shape(`ball${seg}`, () => {
  const b = new Builder();
  const rows = Array.from({ length: seg / 2 + 1 }, (_, r) => {
    const p = (r / (seg / 2)) * Math.PI;
    return Array.from({ length: seg + 1 }, (_, k) => {
      const a = (k / seg) * Math.PI * 2;
      const n = [Math.sin(a) * Math.sin(p), -Math.cos(p), Math.cos(a) * Math.sin(p)];
      return b.add(n.map((v) => v / 2), n);
    });
  });
  // A ball that is stretched is drawn from its faces
  b.skin(rows, () => true);
  return b.done({ round: "sphere" });
});

/** An arrowhead: 1 wide at y = 0, its tip at y = 1. */
export const cone = (seg: number) => shape(`cone${seg}`, () => {
  const b = new Builder();
  const at = (k: number) => (k / seg) * Math.PI * 2;
  const base = Array.from({ length: seg + 1 }, (_, k) => b.add([Math.sin(at(k)) / 2, 0, Math.cos(at(k)) / 2], unit([Math.sin(at(k)), 0.5, Math.cos(at(k))])));
  const tip = Array.from({ length: seg + 1 }, (_, k) => b.add([0, 1, 0], unit([Math.sin(at(k)), 0.5, Math.cos(at(k))])));
  const under = Array.from({ length: seg + 1 }, (_, k) => b.add([Math.sin(at(k)) / 2, 0, Math.cos(at(k)) / 2], [0, -1, 0]));
  const hub = Array.from({ length: seg + 1 }, () => b.add([0, 0, 0], [0, -1, 0]));
  b.skin([base, tip]);
  b.skin([hub, under]);
  for (let k = 0; k < seg; k++) b.faces.push([[base[k], base[k + 1], tip[k]]]);
  b.faces.push([under.slice(0, -1).reverse()]);
  return b.done();
});

/** A coil along y, 1 wide and 1 long, with straight ends on the axis. The wire is added by the renderer. */
export const coil = (turns: number, sides: number, per: number) => shape(`coil${turns},${sides},${per}`, () => {
  const path: V3[] = [[0, -0.5, 0]];
  const n = Math.round(turns * per);
  for (let k = 0; k <= n; k++) {
    const s = k / n;
    // The coil opens and closes over half a turn
    const r = 0.5 * Math.min(1, Math.min(s, 1 - s) * turns * 2);
    const a = s * turns * Math.PI * 2;
    path.push([Math.sin(a) * r, -0.42 + 0.84 * s, Math.cos(a) * r]);
  }
  path.push([0, 0.5, 0]);
  return { ...wire(path, sides, 0, false), hull: true };
});

/** A round wire along a path. With r = 0 the vertices stay on the path and only point outwards. */
export function wire(path: readonly V3[], sides: number, r: number, closed: boolean): Geo {
  const b = new Builder();
  const m = path.length;
  const dir = (k: number): V3 => {
    const [p, q] = closed ? [path[(k - 1 + m) % m], path[(k + 1) % m]] : [path[Math.max(0, k - 1)], path[Math.min(m - 1, k + 1)]];
    return unit(sub(q, p));
  };
  let t = dir(0);
  let u = unit(cross(Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], t));
  const rows: number[][] = [];
  const last = closed ? m : m - 1;
  for (let k = 0; k <= last; k++) {
    const p = path[k % m];
    const next = dir(k % m);
    // Carry the frame along without twisting it
    const w = cross(next, u);
    u = unit(cross(w, next));
    t = next;
    const v = cross(t, u);
    rows.push(Array.from({ length: sides + 1 }, (_, s) => {
      const a = (s / sides) * Math.PI * 2;
      const [x, y] = [Math.cos(a), Math.sin(a)];
      const d = [u[0] * x + v[0] * y, u[1] * x + v[1] * y, u[2] * x + v[2] * y];
      return b.add([p[0] + d[0] * r, p[1] + d[1] * r, p[2] + d[2] * r], d);
    }));
  }
  b.skin(rows, () => true);
  if (!closed && r > 0) {
    for (const [k, s] of [[0, -1], [m - 1, 1]] as const) {
      const d = dir(k).map((x) => x * s);
      const hub = b.add(path[k], d);
      const rim = rows[k].map((j) => b.add(b.c.slice(j * 3, j * 3 + 3), d));
      for (let q = 0; q < sides; q++) s > 0 ? b.tri(hub, rim[q], rim[q + 1]) : b.tri(hub, rim[q + 1], rim[q]);
      b.faces.push([s > 0 ? rim.slice(0, -1) : rim.slice(0, -1).reverse()]);
    }
  }
  return b.done({ path: closed ? [...path, path[0]] : path, pipe: r });
}

type P2 = readonly [number, number];
const num = (v: number) => Math.round(v * 1e4) / 1e4;
const keyOf = (p: readonly P2[]) => p.map((q) => `${num(q[0])},${num(q[1])}`).join(";");

/** Normals of an outline at both ends of each edge, smooth where the corner is flat enough. */
function rims(p: readonly P2[], closed: boolean): { a: P2; b: P2 }[] {
  const m = p.length;
  const e = Array.from({ length: closed ? m : m - 1 }, (_, k): P2 => {
    const [x, y] = [p[(k + 1) % m][0] - p[k][0], p[(k + 1) % m][1] - p[k][1]];
    const l = Math.hypot(x, y) || 1;
    return [y / l, -x / l];
  });
  const join = (q: P2, w: P2 | undefined): P2 => {
    if (!w || q[0] * w[0] + q[1] * w[1] < 0.8) return q;
    const l = Math.hypot(q[0] + w[0], q[1] + w[1]) || 1;
    return [(q[0] + w[0]) / l, (q[1] + w[1]) / l];
  };
  const n = e.length;
  return e.map((q, k) => ({ a: join(q, closed ? e[(k - 1 + n) % n] : e[k - 1]), b: join(q, closed ? e[(k + 1) % n] : e[k + 1]) }));
}
const area = (p: readonly P2[]) => p.reduce((s, q, k) => s + q[0] * p[(k + 1) % p.length][1] - p[(k + 1) % p.length][0] * q[1], 0) / 2;

/** A profile [radius, height] turned about y. */
export const lathe = (profile: P2[], from: number, sweep: number, seg: number) => shape(`lathe${seg},${num(from)},${num(sweep)}|${keyOf(profile)}`, () => {
  const b = new Builder();
  const loop = Math.hypot(profile[0][0] - profile.at(-1)![0], profile[0][1] - profile.at(-1)![1]) < 1e-9;
  let pts = loop ? profile.slice(0, -1) : profile;
  // The material is on the left of the way round, so that normals point out
  const poly: P2[] = loop ? pts : [...pts, [0, pts.at(-1)![1]], [0, pts[0][1]]];
  const ccw = area(poly) > 0;
  if (!ccw) pts = [...pts].reverse();
  const full = sweep >= Math.PI * 2 - 1e-6;
  const steps = Math.max(2, Math.ceil((seg * Math.min(sweep, Math.PI * 2)) / (Math.PI * 2)));
  const row = (p: P2, n: P2) => Array.from({ length: steps + 1 }, (_, k) => {
    const a = from + (k / steps) * sweep;
    return b.add([Math.sin(a) * p[0], p[1], Math.cos(a) * p[0]], [Math.sin(a) * n[0], n[1], Math.cos(a) * n[0]]);
  });
  rims(pts, loop).forEach((n, k) => {
    const q = pts[(k + 1) % pts.length];
    if (pts[k][0] < 1e-9 && q[0] < 1e-9) return;
    b.skin([row(pts[k], n.a), row(q, n.b)], () => true);
  });
  const closed = loop || (pts[0][0] < 1e-6 && pts.at(-1)![0] < 1e-6);
  if (!full && closed) {
    const flat = loop ? pts : pts.filter((p, k) => k === 0 || k === pts.length - 1 || p[0] > 1e-9);
    const tris = earcut(flat.flat());
    for (const [a, s] of [[from, -1], [from + sweep, 1]] as const) {
      const n = [Math.cos(a) * s, 0, -Math.sin(a) * s];
      const ids = flat.map((p) => b.add([Math.sin(a) * p[0], p[1], Math.cos(a) * p[0]], n));
      for (let k = 0; k < tris.length; k += 3) facing(b, ids[tris[k]], ids[tris[k + 1]], ids[tris[k + 2]]);
      b.faces.push([s > 0 ? [...ids].reverse() : ids]);
    }
  }
  return b.done({ solid: closed });
});
/** Adds a triangle so that its front agrees with its normal. */
function facing(b: Builder, p: number, q: number, r: number) {
  const v = (k: number) => b.c.slice(k * 3, k * 3 + 3) as V3;
  const g = cross(sub(v(q), v(p)), sub(v(r), v(p)));
  const n = b.n.slice(p * 3, p * 3 + 3);
  if (g[0] * n[0] + g[1] * n[1] + g[2] * n[2] >= 0) b.tri(p, q, r);
  else b.tri(p, r, q);
}

/** Splits the long sides of an outline, so that none is longer than its extent over `n`. */
export function refine(p: readonly P2[], n: number): P2[] {
  const [x, y] = [0, 1].map((i) => Math.max(...p.map((q) => q[i])) - Math.min(...p.map((q) => q[i])));
  const most = Math.max(x, y) / n;
  return p.flatMap((a, k) => {
    const b = p[(k + 1) % p.length];
    const m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / most - 1e-6));
    return Array.from({ length: m }, (_, i): P2 => [a[0] + ((b[0] - a[0]) * i) / m, a[1] + ((b[1] - a[1]) * i) / m]);
  });
}

/**
 * An outline [across, up] carried along a path. `spin` turns it on the way and `size` scales it;
 * `paint` gives the colour at a place along the path and in the outline. Made anew every frame.
 */
export function sweep(outline: readonly P2[], path: readonly V3[], spin: readonly number[], size: readonly number[], paint?: (at: number, x: number, y: number, out: Float32Array, k: number) => void): Geo {
  const p = area(outline) > 0 ? outline : [...outline].reverse();
  const m = p.length;
  const n = rims(p, true);
  const N = path.length;
  const rows = N * m * 2;
  const c = new Float32Array((rows + 2 * m) * 3);
  const d = new Float32Array(c.length);
  const col = paint ? new Float32Array(c.length) : undefined;
  let up: V3 = [0, 1, 0];
  let r = 0;
  for (let a = 0; a < N; a++) {
    const t = unit(sub(path[Math.min(a + 1, N - 1)], path[Math.max(a - 1, 0)]));
    // The first ring stands upright; the next ones follow the path without turning about it
    if (!a && Math.abs(t[1]) > 0.98) up = [0, 0, -1];
    const flat = unit(cross(t, up));
    up = unit(cross(flat, t));
    const [cs, sn, P] = [Math.cos(spin[a]), Math.sin(spin[a]), path[a]];
    const [s0, s1, s2] = [flat[0] * cs + up[0] * sn, flat[1] * cs + up[1] * sn, flat[2] * cs + up[2] * sn];
    const [u0, u1, u2] = [up[0] * cs - flat[0] * sn, up[1] * cs - flat[1] * sn, up[2] * cs - flat[2] * sn];
    const end = !a ? rows : a === N - 1 ? rows + m : -1;
    for (let k = 0; k < m; k++) {
      const [x, y] = [p[k][0] * size[a], p[k][1] * size[a]];
      const [q0, q1, q2] = [P[0] + s0 * x + u0 * y, P[1] + s1 * x + u1 * y, P[2] + s2 * x + u2 * y];
      r = Math.max(r, q0 * q0 + q1 * q1 + q2 * q2);
      // Each corner starts one side and ends the side before it
      const before = k ? k - 1 : m - 1;
      const [i, j, e] = [(a * m + k) * 6, (a * m + before) * 6 + 3, (end + k) * 3];
      const [v, w] = [n[k].a, n[before].b];
      c[i] = c[j] = q0;
      c[i + 1] = c[j + 1] = q1;
      c[i + 2] = c[j + 2] = q2;
      d[i] = s0 * v[0] + u0 * v[1];
      d[i + 1] = s1 * v[0] + u1 * v[1];
      d[i + 2] = s2 * v[0] + u2 * v[1];
      d[j] = s0 * w[0] + u0 * w[1];
      d[j + 1] = s1 * w[0] + u1 * w[1];
      d[j + 2] = s2 * w[0] + u2 * w[1];
      if (paint) {
        paint(a, p[k][0], p[k][1], col!, i);
        col!.copyWithin(j, i, i + 3);
      }
      if (end < 0) continue;
      const o = a ? 1 : -1;
      c.copyWithin(e, i, i + 3);
      d[e] = t[0] * o;
      d[e + 1] = t[1] * o;
      d[e + 2] = t[2] * o;
      col?.copyWithin(e, i, i + 3);
    }
  }
  const { i, faces } = joints(p, N);
  return { c, n: d, i, inset: 0, solid: true, r: Math.sqrt(r), col, faces, brief: true };
}
/** How the corners of a sweep are joined. It stays the same while the path moves. */
function joints(p: readonly P2[], N: number) {
  const key = `sweep${N}|${keyOf(p)}`;
  let g = grids.get(key);
  if (g) return g;
  const m = p.length;
  const rows = N * m * 2;
  const i: number[] = [];
  const faces: number[][][] = [];
  for (let a = 0; a + 1 < N; a++) {
    for (let k = 0; k < m; k++) {
      const q = (a * m + k) * 2;
      const f = [q, q + 2 * m, q + 2 * m + 1, q + 1];
      i.push(f[0], f[1], f[2], f[0], f[2], f[3]);
      faces.push([f]);
    }
  }
  const tris = earcut(p.flat());
  const turn = area([p[tris[0]], p[tris[1]], p[tris[2]]]) > 0;
  for (const [from, back] of [[rows, !turn], [rows + m, turn]] as const) {
    for (let k = 0; k < tris.length; k += 3) i.push(from + tris[k], from + tris[k + (back ? 2 : 1)], from + tris[k + (back ? 1 : 2)]);
    const ring = p.map((_, k) => from + k);
    faces.push([from === rows ? ring : ring.reverse()]);
  }
  if (grids.size > 60) grids.clear();
  grids.set(key, (g = { i: Uint32Array.from(i), faces }));
  return g;
}

/** Whether the triangles of outlines and their holes are as large as what the outlines enclose. */
function covers(loops: readonly P2[][], tris: readonly number[]): boolean {
  const p = loops.flat();
  let sum = 0;
  for (let k = 0; k < tris.length; k += 3) sum += Math.abs(area([p[tris[k]], p[tris[k + 1]], p[tris[k + 2]]]));
  const all = loops.reduce((s, l) => s + area(l), 0);
  return Math.abs(sum - all) <= 1e-6 * Math.abs(all);
}
/** A flat outline with holes and thickness, its edges broken by a small chamfer. */
export const extrude = (outline: P2[], holes: P2[][], depth: number) => shape(`ex${num(depth)}|${keyOf(outline)}|${holes.map(keyOf).join("|")}`, () => {
  const b = new Builder();
  const wind = (p: P2[], ccw: boolean) => (area(p) > 0 === ccw ? p : [...p].reverse());
  const loops = [wind(outline, true), ...holes.map((h) => wind(h, false))];
  const w = Math.max(...outline.map((p) => p[0])) - Math.min(...outline.map((p) => p[0]));
  // Each corner moves into the material by the chamfer
  const inside = (p: readonly P2[], n: { a: P2; b: P2 }[], by: number) => p.map((q, k): P2 => {
    const [e, f] = [n[(k - 1 + p.length) % p.length].b, n[k].a];
    const d = Math.max(0.35, 1 + e[0] * f[0] + e[1] * f[1]);
    return [q[0] - ((e[0] + f[0]) / d) * by, q[1] - ((e[1] + f[1]) / d) * by];
  });
  const rim = loops.map((p) => rims(p, true));
  const starts = loops.slice(1).map((_, k) => loops.slice(0, k + 1).reduce((m, p) => m + p.length, 0));
  // Where the material is thinner than its chamfer the outline would cross itself and leave a hole
  let cut = Math.min(depth * 0.18, w * 0.01, 0.02);
  let within: P2[][];
  let tris: number[];
  for (let tries = 0; ; tries++) {
    if (tries === 5) cut = 0;
    within = loops.map((p, k) => inside(p, rim[k], cut));
    tris = earcut(within.flat(2), starts);
    if (!cut || covers(within, tris)) break;
    cut /= 3;
  }
  const h = depth / 2;
  const caps: { front: number[]; back: number[] }[] = [];
  const sharp: typeof caps = [];
  loops.forEach((p, l) => {
    const m = p.length;
    const n = rim[l];
    const inner = within[l];
    for (let k = 0; k < m; k++) {
      const j = (k + 1) % m;
      const pair = (q: readonly P2[], z: number, up: number) => [[k, n[k].a], [j, n[k].b]].map(([i, d]) => {
        const s = Math.hypot(1, up);
        return b.add([q[i as number][0], q[i as number][1], z], [(d as P2)[0] / s, (d as P2)[1] / s, up / s]);
      });
      b.skin([pair(inner, -h, -1), pair(p, -h + cut, 0), pair(p, h - cut, 0), pair(inner, h, 1)]);
      const [lo, hi] = [pair(p, -h, 0), pair(p, h, 0)];
      b.faces.push([[lo[0], lo[1], hi[1], hi[0]]]);
    }
    caps.push({ front: inner.map((q) => b.add([q[0], q[1], h], [0, 0, 1])), back: inner.map((q) => b.add([q[0], q[1], -h], [0, 0, -1])) });
    sharp.push({ front: p.map((q) => b.add([q[0], q[1], h], [0, 0, 1])), back: p.map((q) => b.add([q[0], q[1], -h], [0, 0, -1])) });
  });
  const [front, back] = [caps.flatMap((c) => c.front), caps.flatMap((c) => c.back)];
  for (let k = 0; k < tris.length; k += 3) {
    facing(b, front[tris[k]], front[tris[k + 1]], front[tris[k + 2]]);
    facing(b, back[tris[k]], back[tris[k + 1]], back[tris[k + 2]]);
  }
  b.faces.push(sharp.map((c) => c.front), sharp.map((c) => [...c.back].reverse()));
  return b.done();
});

/** Two eyes joined by tangents, the outline of a connecting rod. */
export function link(length: number, r0: number, r1: number, seg: number): P2[] {
  const a = Math.asin(Math.max(-0.99, Math.min(0.99, (r0 - r1) / (length || 1))));
  const arc = (x: number, r: number, from: number, to: number) => Array.from({ length: seg + 1 }, (_, k): P2 => {
    const t = from + ((to - from) * k) / seg;
    return [x + Math.cos(t) * r, Math.sin(t) * r];
  });
  return [...arc(0, r0, Math.PI / 2 - a, (3 * Math.PI) / 2 + a), ...arc(length, r1, -Math.PI / 2 + a, Math.PI / 2 - a)];
}
export const circle = (x: number, y: number, r: number, seg: number): P2[] =>
  Array.from({ length: seg }, (_, k): P2 => [x + Math.cos((k / seg) * Math.PI * 2) * r, y + Math.sin((k / seg) * Math.PI * 2) * r]);
export function rect(w: number, h: number, r: number, seg: number): P2[] {
  const q = Math.min(r, w / 2, h / 2);
  if (q <= 0) return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  return ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([sx, sy], c) =>
    Array.from({ length: seg + 1 }, (_, k): P2 => {
      const a = ((c + k / seg) * Math.PI) / 2;
      return [sx * (w / 2 - q) + Math.cos(a) * q, sy * (h / 2 - q) + Math.sin(a) * q];
    }));
}

/** A sheet of (nu + 1) by (nv + 1) points. Not cached: it usually moves. */
export function sheet(p: Float32Array, nu: number, nv: number, col?: Float32Array): Geo {
  const n = new Float32Array(p.length);
  const at = (i: number, j: number) => (j * (nu + 1) + i) * 3;
  let r = 0;
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const a = at(i > 0 ? i - 1 : 0, j);
      const b = at(i < nu ? i + 1 : nu, j);
      const c = at(i, j > 0 ? j - 1 : 0);
      const d = at(i, j < nv ? j + 1 : nv);
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[d] - p[c], vy = p[d + 1] - p[c + 1], vz = p[d + 2] - p[c + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      const l = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      const k = at(i, j);
      n[k] = x * l;
      n[k + 1] = y * l;
      n[k + 2] = z * l;
      r = Math.max(r, p[k] * p[k] + p[k + 1] * p[k + 1] + p[k + 2] * p[k + 2]);
    }
  }
  r = Math.sqrt(r);
  const { i, faces } = grid(nu, nv);
  return { c: p, n, i, inset: 0, solid: false, r, col, faces, brief: true };
}
const grids = new Map<string, { i: Uint32Array; faces: number[][][] }>();
function grid(nu: number, nv: number) {
  const key = `${nu},${nv}`;
  let g = grids.get(key);
  if (!g) {
    const b = new Builder();
    b.skin(Array.from({ length: nv + 1 }, (_, j) => Array.from({ length: nu + 1 }, (_, i) => j * (nu + 1) + i)), () => true);
    grids.set(key, (g = { i: Uint32Array.from(b.i), faces: b.faces }));
  }
  return g;
}
