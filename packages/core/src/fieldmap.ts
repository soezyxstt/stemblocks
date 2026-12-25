/**
 * Maps of a quantity over a plane region: colours with a scale, contour lines with their values,
 * arrows, streamlines, and a probe that reads one place. The map lies flat in a drawing and can rise
 * as a surface in the round; what is `on` it rises with it.
 *
 * A map is a mesh of triangles that is cut along the edge of its shape once. After that only its values
 * change, so a frame fills buffers that are already there. Contour lines come from the same triangles.
 */
import { spend, type Env, type Fn, type Scope } from "./expr.ts";
import * as G from "./geo.ts";
import type { Keep } from "./hoist.ts";
import { colorAt, light, painted, type MapName, type RGB, type Surface, type Theme, type Tone } from "./look.ts";
import { clamp, type M4, type V3 } from "./math.ts";
import { expr, f, list, MAPS, node, obj, one, req, SHADE, side, text, TONES, vec, type Fields } from "./form.ts";
import type { Sim } from "./model.ts";
import type { Item } from "./scene.ts";
import type { Pull, Vocab } from "./vocab.ts";
import { fmt, unitText, type Part } from "./text.ts";
import type { StemDoc } from "./types.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;
type Words = Record<string, Part[]>;
export type FieldNode = {
  id: string; type: string; raw: Props; p: Props; parent?: FieldNode; scope: Scope; keep: Keep; label?: Words;
  /** Slots that the shape of the region needs, and those that the lines of the field need */
  shape?: number[]; uses?: number[];
  /** Slots that decide the size of the values over the whole run */
  rules?: number[];
  /** The region does not change while the run plays */
  firm?: boolean;
  /** Probes on a map. Its numbers make room for them */
  guests?: FieldNode[];
};
export type FieldKit = {
  e: Env; m: M4; theme: Theme; sim: Sim; out: Item[];
  /** Slots of the parameters */
  settings: readonly number[];
  alpha: number; flat: number; u: number; width: number; coarse: boolean; small: boolean; locale: string;
  /** Which copy of the node this is, from 1 */
  copy: number;
  /** What stays from frame to frame, for one node or for one copy of it */
  stay: (id: string) => object;
  words: (at: V3, side: string, own?: Words, opacity?: number) => void;
};

// ------------------------------------------------------------------ numbers

/** 1, 2 or 5 times a power of ten, not below v. */
export function nice(v: number): number {
  if (!(v > 0) || !Number.isFinite(v)) return 1;
  const p = 10 ** Math.floor(Math.log10(v) + 1e-9);
  const f = v / p;
  return (f <= 1.0001 ? 1 : f <= 2.0001 ? 2 : f <= 5.0001 ? 5 : 10) * p;
}
/** Round values between two ends, about `n` of them. The ends themselves are left out. */
export function levelsOf(lo: number, hi: number, n: number): { at: number[]; step: number } {
  if (!(n > 0) || !(hi > lo)) return { at: [], step: 1 };
  const step = nice((hi - lo) / (Math.min(n, 60) + 1));
  const at: number[] = [];
  for (let k = Math.floor(lo / step + 1e-6) + 1; k * step < hi - step * 1e-6; k++) at.push(k * step);
  return { at, step };
}
/** A value of a scale, with as many decimals as its step needs. */
export function said(v: number, step: number, top: number, locale: string): string {
  if (Math.abs(v) < step * 1e-6) return "0";
  let d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  // A step of 0.25 or 12.5 needs one more
  for (let k = 0; k < 2 && Math.abs(v * 10 ** d - Math.round(v * 10 ** d)) > 1e-3 * 10 ** d * step; k++) d++;
  const t = Math.max(Math.abs(v), top);
  return fmt(v, Math.max(1, d + 1 + Math.floor(Math.log10(t * 1.0000001))), locale, top);
}
const same = (sig: Float64Array | undefined, slots: readonly number[], e: Env, extra = 0): boolean => {
  if (!sig || sig.length !== slots.length + 1 || sig[slots.length] !== extra) return false;
  for (let i = 0; i < slots.length; i++) if (sig[i] !== e[slots[i]]) return false;
  return true;
};
const sign = (slots: readonly number[], e: Env, extra = 0) => Float64Array.from([...slots.map((s) => e[s]), extra]);

// ------------------------------------------------------------------ the region

/** The node that says where a field is: the map it lies on, or itself. */
const baseOf = (n: FieldNode): FieldNode => (n.parent && n.parent.type === "fieldmap" ? n.parent : n);
type Region = { x0: number; x1: number; y0: number; y1: number; w: number; h: number; inside: (x: number, y: number) => boolean; on?: FieldNode };
function regionOf(n: FieldNode, e: Env): Region | null {
  const b = baseOf(n);
  const { x, y, where } = b.p as { x?: Fn[]; y?: Fn[]; where?: Fn };
  if (!x || !y) return null;
  const [a, c, d, f] = [x[0](e), x[1](e), y[0](e), y[1](e)];
  const [x0, x1, y0, y1] = [Math.min(a, c), Math.max(a, c), Math.min(d, f), Math.max(d, f)];
  if (!(x1 - x0 > 0) || !(y1 - y0 > 0) || !Number.isFinite(x1 - x0 + y1 - y0)) return null;
  const [sx, sy] = [b.scope.slots.get("px")!, b.scope.slots.get("py")!];
  const inside = (px: number, py: number) => {
    if (px < x0 || px > x1 || py < y0 || py > y1) return false;
    if (!where) return true;
    e[sx] = px;
    e[sy] = py;
    return where(e) > 0;
  };
  return { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0, inside, on: b === n ? undefined : b };
}

export type Mesh = {
  sig: Float64Array; cx: number; cy: number; n: number;
  x: Float64Array; y: Float64Array; v: Float64Array;
  c: Float32Array; nor: Float32Array; col: Float32Array; i: Uint32Array;
  /** Pairs of corners along the edge of the shape */
  rim: Uint32Array;
  faces: () => number[][][];
};
/** Triangles over a region. Those that its edge runs through are cut there. */
export function meshOf(r: Pick<Region, "x0" | "y0" | "w" | "h" | "inside">, nx: number, ny: number, sig = new Float64Array(0)): Mesh {
  const row = nx + 1;
  const total = row * (ny + 1);
  const X: number[] = [];
  const Y: number[] = [];
  const at = new Int32Array(total).fill(-1);
  const cut = new Int32Array(total * 3).fill(-1);
  const gx = (k: number) => r.x0 + (r.w * (k % row)) / nx;
  const gy = (k: number) => r.y0 + (r.h * Math.floor(k / row)) / ny;
  for (let k = 0; k < total; k++) {
    const [x, y] = [gx(k), gy(k)];
    // The last column must not fall outside by a rounding error
    if (!r.inside(Math.min(x, r.x0 + r.w), Math.min(y, r.y0 + r.h))) continue;
    at[k] = X.length;
    X.push(x);
    Y.push(y);
  }
  /** Where the edge crosses the way from a to b. `key` names that way */
  const cross = (a: number, b: number, key: number): number => {
    if (cut[key] >= 0) return cut[key];
    if (at[a] < 0) [a, b] = [b, a];
    let [lo, hi] = [0, 1];
    const [ax, ay, dx, dy] = [gx(a), gy(a), gx(b) - gx(a), gy(b) - gy(a)];
    for (let q = 0; q < 16; q++) {
      const s = (lo + hi) / 2;
      if (r.inside(ax + dx * s, ay + dy * s)) lo = s;
      else hi = s;
    }
    X.push(ax + dx * lo);
    Y.push(ay + dy * lo);
    return (cut[key] = X.length - 1);
  };
  const i: number[] = [];
  const rim: number[] = [];
  /** Corners a, b, c the left way round, and the names of the sides ab, bc and ca */
  const tri = (a: number, b: number, c: number, ab: number, bc: number, ca: number) => {
    const n = +(at[a] >= 0) + +(at[b] >= 0) + +(at[c] >= 0);
    if (!n) return;
    if (n === 3) return void i.push(at[a], at[b], at[c]);
    // Turned so that a is the one that differs from the other two
    while (at[a] >= 0 !== (n === 1) || (n === 1 ? at[b] >= 0 || at[c] >= 0 : at[b] < 0 || at[c] < 0)) [a, b, c, ab, bc, ca] = [b, c, a, bc, ca, ab];
    const [p, q] = [cross(a, b, ab), cross(c, a, ca)];
    if (n === 1) i.push(at[a], p, q);
    else i.push(p, at[b], at[c], p, at[c], q);
    rim.push(p, q);
  };
  const full: number[] = [];
  for (let k = 0; k < ny; k++) for (let j = 0; j < nx; j++) {
    const a = k * row + j;
    const [b, c, d] = [a + 1, a + row + 1, a + row];
    const from = i.length;
    tri(a, b, c, a * 3, b * 3 + 1, a * 3 + 2);
    tri(a, c, d, a * 3 + 2, d * 3, a * 3 + 1);
    if (at[a] >= 0 && at[b] >= 0 && at[c] >= 0 && at[d] >= 0) full.push(from);
  }
  const side = (a: number, b: number, key: number) => {
    if (at[a] < 0 && at[b] < 0) return;
    rim.push(at[a] < 0 ? cross(a, b, key) : at[a], at[b] < 0 ? cross(a, b, key) : at[b]);
  };
  for (let j = 0; j < nx; j++) for (const a of [j, ny * row + j]) side(a, a + 1, a * 3);
  for (let k = 0; k < ny; k++) for (const a of [k * row, k * row + nx]) side(a, a + row, a * 3 + 1);
  const n = X.length;
  let faces: number[][][] | undefined;
  const [cx, cy] = [r.x0 + r.w / 2, r.y0 + r.h / 2];
  const c = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    c[k * 3] = X[k] - cx;
    c[k * 3 + 1] = Y[k] - cy;
    nor[k * 3 + 2] = 1;
  }
  return {
    sig, cx, cy, n, x: Float64Array.from(X), y: Float64Array.from(Y), v: new Float64Array(n), c, nor, col: new Float32Array(n * 3), i: Uint32Array.from(i), rim: Uint32Array.from(rim),
    // Only the painters without a GPU ask for these
    faces: () => {
      if (faces) return faces;
      faces = [];
      const whole = new Set(full);
      for (let k = 0; k < i.length; k += 3) {
        if (whole.has(k)) {
          faces.push([[i[k], i[k + 1], i[k + 2], i[k + 5]]]);
          k += 3;
        } else faces.push([[i[k], i[k + 1], i[k + 2]]]);
      }
      return faces;
    },
  };
}

/** Values of a formula over a region and over the run, sorted. For ends that nobody gave. */
function sample(n: FieldNode, f: (e: Env) => number, r: Region, kit: FieldKit): Float64Array {
  const { sim, e } = kit;
  const probe: Env = new Float64Array(e.length);
  const [sx, sy] = [n.scope.slots.get("px")!, n.scope.slots.get("py")!];
  const T = sim.duration;
  const out: number[] = [];
  for (const s of T ? [0, 0.19, 0.42, 0.67, 0.93] : [0]) {
    probe.set(e);
    if (T) sim.fill(probe, T * s);
    else probe.fields = e.fields;
    const take = (x: number, y: number) => {
      probe[sx] = x;
      probe[sy] = y;
      const v = f(probe);
      if (Number.isFinite(v)) out.push(v);
    };
    const [nx, ny] = [28, 18];
    const [wx, wy] = [r.w / nx, r.h / ny];
    let [here, row]: boolean[][] = [[], []];
    for (let j = 0; j <= ny; j++) {
      [row, here] = [here, []];
      for (let i = 0; i <= nx; i++) {
        const [x, y] = [r.x0 + (r.w * i) / nx, r.y0 + (r.h * j) / ny];
        here[i] = r.inside(x, y);
        if (here[i]) take(x, y);
        // The largest values often stand at the edge of a hole, between two points
        for (const [was, dx, dy] of [[i ? here[i - 1] : here[i], -wx, 0], [j ? row[i] : here[i], 0, -wy]] as [boolean, number, number][]) {
          if (was === here[i]) continue;
          let [lo, hi] = here[i] ? [0, 1] : [1, 0];
          for (let k = 0; k < 7; k++) {
            const m = (lo + hi) / 2;
            if (r.inside(x + dx * m, y + dy * m)) lo = m;
            else hi = m;
          }
          take(x + dx * lo, y + dy * lo);
        }
      }
    }
  }
  return Float64Array.from(out).sort();
}
/** Both ends of the colours, rounded. A peak that shoots up to infinity must not take all the colours. */
export function rangeOf(v: Float64Array, signed: boolean): { lo: number; hi: number; under: boolean; over: boolean } {
  if (!v.length) return { lo: 0, hi: 1, under: false, over: false };
  let [lo, hi] = [v[Math.floor(v.length * 0.02)], v[Math.ceil(v.length * 0.98) - 1]];
  const span = hi - lo;
  const [under, over] = [v[0] < lo - span * 0.6, v[v.length - 1] > hi + span * 0.6];
  if (!under) lo = v[0];
  if (!over) hi = v[v.length - 1];
  if (!(hi - lo > 1e-12 * Math.max(Math.abs(lo), Math.abs(hi), 1e-300))) return { lo: lo - (Math.abs(lo) || 1) / 2, hi: hi + (Math.abs(hi) || 1) / 2, under, over };
  if (signed && lo < 0 && hi > 0) [lo, hi] = [-Math.max(-lo, hi), Math.max(-lo, hi)];
  const step = nice((hi - lo) / 20);
  return { lo: Math.floor(lo / step + 1e-6) * step, hi: Math.ceil(hi / step - 1e-6) * step, under, over };
}
type Ends = { sig?: Float64Array; lo: number; hi: number; under: boolean; over: boolean };
/** What the colours of a map run over. What lies on the map asks as well, so that it rises as far. */
function endsOf(map: FieldNode, r: Region, kit: FieldKit): Ends {
  const s = kit.stay(`${map.id}|ends`) as Ends;
  if (map.p.range) {
    [s.lo, s.hi] = [(map.p.range as Fn[])[0](kit.e), (map.p.range as Fn[])[1](kit.e)];
    s.under = s.over = false;
  } else if (!same(s.sig, map.rules ?? kit.settings, kit.e)) {
    s.sig = sign(map.rules ?? kit.settings, kit.e);
    Object.assign(s, rangeOf(sample(map, map.p.value as Fn, r, kit), map.raw.map === "signed"));
  }
  return s;
}
/** How high the map stands at a place. 0 everywhere in a drawing. */
function heightOf(map: FieldNode | undefined, r: Region, kit: FieldKit): ((x: number, y: number) => number) | null {
  if (!map?.p.height || kit.flat >= 1) return null;
  const { e } = kit;
  const k = (map.p.height as Fn)(e) * (1 - kit.flat);
  if (!k || !Number.isFinite(k)) return null;
  const { lo, hi } = endsOf(map, r, kit);
  const [sx, sy] = [map.scope.slots.get("px")!, map.scope.slots.get("py")!];
  const f = map.p.value as Fn;
  return (x, y) => {
    e[sx] = x;
    e[sy] = y;
    const v = f(e);
    return v === v ? clamp(v, Math.min(lo, hi), Math.max(lo, hi)) * k : 0;
  };
}

// ------------------------------------------------------------------ drawing

const DARK: RGB = light.tones.ink;
const PALE: RGB = [0.96, 0.97, 0.97];
const GREY: RGB = [0.42, 0.43, 0.44];
const bright = (c: ArrayLike<number>, k = 0) => 0.2126 * c[k] + 0.7152 * c[k + 1] + 0.0722 * c[k + 2];
/** A colour that shows on another one. */
const against = (c: ArrayLike<number>, k = 0): RGB => (bright(c, k) < 0.16 ? PALE : DARK);
const tint: number[] = [0, 0, 0];

/** Copies of one shape, in buffers that are used again. */
class Copies {
  n = 0;
  m = new Float32Array(16 * 64);
  c = new Float32Array(4 * 64);
  b = new Float32Array(64);
  /** Lies along (ux, uy, uz) at a place, with its width in the plane of the map */
  add(M: M4, x: number, y: number, z: number, ux: number, uy: number, uz: number, s: number, c: ArrayLike<number>, a: number) {
    if (this.n === this.b.length) {
      const more = (v: Float32Array) => {
        const o = new Float32Array(v.length * 2);
        o.set(v);
        return o;
      };
      [this.m, this.c, this.b] = [more(this.m), more(this.c), more(this.b)];
    }
    const l = Math.hypot(ux, uy) || 1;
    const vx = -uy / l, vy = ux / l;
    // The third direction stands on the other two
    const wx = -uz * vy, wy = uz * vx, wz = ux * vy - uy * vx;
    const o = this.n * 16;
    const { m } = this;
    for (let r = 0; r < 3; r++) {
      const a0 = M[r], a1 = M[4 + r], a2 = M[8 + r];
      m[o + r] = (a0 * ux + a1 * uy + a2 * uz) * s;
      m[o + 4 + r] = (a0 * vx + a1 * vy) * s;
      m[o + 8 + r] = (a0 * wx + a1 * wy + a2 * wz) * s;
      m[o + 12 + r] = a0 * x + a1 * y + a2 * z + M[12 + r];
    }
    m[o + 3] = m[o + 7] = m[o + 11] = 0;
    m[o + 15] = 1;
    const k = this.n * 4;
    this.c[k] = c[0];
    this.c[k + 1] = c[1];
    this.c[k + 2] = c[2];
    this.c[k + 3] = a;
    this.b[this.n++] = 0;
  }
}
/** Separate pieces of line, all drawn at once. */
class Pieces {
  n = 0;
  p = new Float32Array(6 * 256);
  col = new Float32Array(6 * 256);
  room(n: number) {
    if (n * 6 <= this.p.length) return;
    const more = (v: Float32Array) => {
      const o = new Float32Array(Math.max(v.length * 2, n * 6));
      o.set(v);
      return o;
    };
    [this.p, this.col] = [more(this.p), more(this.col)];
  }
  put(k: number, M: M4, x: number, y: number, z: number, c: ArrayLike<number>, at = 0) {
    for (let r = 0; r < 3; r++) {
      this.p[k * 3 + r] = M[r] * x + M[4 + r] * y + M[8 + r] * z + M[12 + r];
      this.col[k * 3 + r] = c[at + r];
    }
  }
  item(node: string, alpha: number, width: number): Item {
    return { t: "line", node, p: this.p.subarray(0, this.n * 6), col: this.col.subarray(0, this.n * 6), c: [0, 0, 0, alpha], width, dash: false, pieces: true };
  }
}
type Lasting = {
  mesh?: Mesh; lent?: Copies; beads?: Copies; pieces?: Pieces; rim?: Pieces;
  /** Contour lines: x and y of both ends, and the number of the level */
  seg?: Float64Array; lev?: Uint8Array;
  spots?: Map<string, { x: number; y: number; text: Part[] }>;
  words?: Map<string, Part[]>; title?: Words;
  /** How high a probe stands */
  z?: number;
  lines?: Lines; most?: { sig?: Float64Array; v: number };
};
const flatly = (flat: number): Surface => ({ ...painted, glow: 0.35 + 0.65 * flat });
const plane = (key: string, pts: [number, number][]) => G.extrude(pts, [], 0.012);
const ARROW = () => plane("arrow", [[-0.5, -0.032], [0.16, -0.032], [0.12, -0.15], [0.5, 0], [0.12, 0.15], [0.16, 0.032], [-0.5, 0.032]]);
const HEAD = () => plane("head", [[-0.5, -0.36], [0.5, 0], [-0.5, 0.36], [-0.32, 0]]);
/** Where the title of a map, a field or its measure stands: a line of text above the region. */
const above = (r: Region, kit: FieldKit) => r.y1 + kit.u * (kit.small ? 3.6 : 2.4);
const at = (M: M4, x: number, y: number, z: number): V3 => [0, 1, 2].map((r) => M[r] * x + M[4 + r] * y + M[8 + r] * z + M[12 + r]) as V3;

export function drawField(n: FieldNode, kit: FieldKit): void {
  // Values that are kept belong to one point, and here the points change under one copy
  n.keep.at = baseOf(n).keep.at = -1;
  const r = regionOf(n, kit.e);
  if (!r) return;
  if (n.type === "fieldmap") drawMap(n, r, kit);
  else if (n.type === "vectors") drawVectors(n, r, kit);
  else if (n.type === "streamlines") drawLines(n, r, kit);
  else drawProbe(n, r, kit);
}
const texts = (s: Lasting, key: string): Part[] => {
  const all = (s.words ??= new Map());
  let p = all.get(key);
  if (!p) {
    if (all.size > 200) all.clear();
    all.set(key, (p = [{ t: "text", s: key }]));
  }
  return p;
};

function drawMap(n: FieldNode, r: Region, kit: FieldKit): void {
  const { e, m: M, theme, out, alpha, u, flat, coarse } = kit;
  const s = kit.stay(`${n.id}#${kit.copy}${coarse ? "c" : ""}`) as Lasting;
  const { p, raw, keep } = n;
  const map = (raw.map as MapName | undefined) ?? "thermal";
  const f = p.value as Fn;
  const { lo, hi, under, over } = endsOf(n, r, kit);
  const span = hi - lo || 1;

  let nx = coarse ? 40 : clamp(Math.round((raw.n as number | undefined) ?? 80), 4, 200);
  let ny = Math.max(2, Math.round((nx * r.h) / r.w));
  const most = coarse ? 1200 : 24000;
  if (nx * ny > most) [nx, ny] = [Math.max(2, Math.floor(nx * Math.sqrt(most / (nx * ny)))), Math.max(2, Math.floor(ny * Math.sqrt(most / (nx * ny))))];
  if (!same(s.mesh?.sig, n.shape!, e, nx)) {
    spend(e, nx * ny * 4);
    s.mesh = meshOf(r, nx, ny, sign(n.shape!, e, nx));
  }
  const q = s.mesh!;
  if (!q.n) return;
  spend(e, q.n * 2);
  const [sx, sy] = [n.scope.slots.get("px")!, n.scope.slots.get("py")!];
  const { v, c, col, nor, i } = q;
  const rise = p.height && flat < 1 ? (p.height as Fn)(e) * (1 - flat) : 0;
  const [low, high] = [Math.min(lo, hi), Math.max(lo, hi)];
  // Parts of the formula that stand still are kept for each corner, as long as the corners stay
  const kept = !!n.firm && kit.copy === 1;
  let far = 0;
  for (let k = 0; k < q.n; k++) {
    if (kept) keep.at = k;
    e[sx] = q.x[k];
    e[sy] = q.y[k];
    const w = (v[k] = f(e));
    if (w === w) colorAt(map, w === Infinity ? 1 : w === -Infinity ? 0 : (w - lo) / span, col, k * 3);
    else for (let j = 0; j < 3; j++) col[k * 3 + j] = GREY[j];
    const z = rise && w === w ? clamp(w, low, high) * rise : 0;
    c[k * 3 + 2] = z;
    if (Math.abs(z) > far) far = Math.abs(z);
  }
  keep.at = -1;
  if (rise) {
    nor.fill(0);
    for (let k = 0; k < i.length; k += 3) {
      const a = i[k] * 3, b = i[k + 1] * 3, d = i[k + 2] * 3;
      const ux = c[b] - c[a], uy = c[b + 1] - c[a + 1], uz = c[b + 2] - c[a + 2];
      const wx = c[d] - c[a], wy = c[d + 1] - c[a + 1], wz = c[d + 2] - c[a + 2];
      const X = uy * wz - uz * wy, Y = uz * wx - ux * wz, Z = ux * wy - uy * wx;
      for (let j = 0, o = a; j < 3; j++, o = j === 1 ? b : d) {
        nor[o] += X;
        nor[o + 1] += Y;
        nor[o + 2] += Z;
      }
    }
    for (let k = 0; k < nor.length; k += 3) {
      const l = 1 / (Math.sqrt(nor[k] * nor[k] + nor[k + 1] * nor[k + 1] + nor[k + 2] * nor[k + 2]) || 1);
      nor[k] *= l;
      nor[k + 1] *= l;
      nor[k + 2] *= l;
    }
  } else for (let k = 0; k < nor.length; k += 3) {
    nor[k] = nor[k + 1] = 0;
    nor[k + 2] = 1;
  }
  // The buffers are the same every time; a new wrapper tells the renderer that they have changed
  const geo: G.Geo = { c, n: nor, col, i, inset: 0, solid: false, r: Math.hypot(r.w / 2, r.h / 2, far), get faces() { return q.faces(); }, brief: true, home: s };
  const lent = (s.lent ??= new Copies());
  lent.n = 0;
  const own = p.opacity ? clamp((p.opacity as Fn)(e), 0, 1) : 1;
  const a = alpha * own;
  if (a < 0.004) return;
  lent.add(M, q.cx, q.cy, 0, 1, 0, 0, 1, [1, 1, 1], a);
  out.push({ t: "mesh", node: n.id, geo, n: 1, m: lent.m, c: lent.c, b: lent.b, look: rise ? flatly(flat) : { ...painted, glow: 1 }, glass: false });

  // Lines on a sheet that stands still would sink into it
  const lift = u * 0.06;
  const rim = (s.rim ??= new Pieces());
  rim.n = q.rim.length / 2;
  rim.room(rim.n);
  for (let k = 0; k < q.rim.length; k++) rim.put(k, M, q.x[q.rim[k]], q.y[q.rim[k]], c[q.rim[k] * 3 + 2] + lift, theme.tones.ink);
  if (rim.n) out.push(rim.item(n.id, a, 1.75));

  // Contour lines
  const listed = Array.isArray(raw.levels) ? (p.levels as Fn[]).map((g) => g(e)).filter(Number.isFinite).sort((x, y) => x - y).slice(0, 60) : null;
  const auto = listed ? null : levelsOf(low, high, p.levels ? (p.levels as Fn)(e) : 8);
  const L = listed ?? auto!.at;
  const step = auto?.step ?? (L.length > 1 ? Math.min(...L.slice(1).map((x, k) => x - L[k]).filter((d) => d > 0)) : Math.abs(L[0]) || 1);
  const pieces = (s.pieces ??= new Pieces());
  pieces.n = 0;
  if (L.length) {
    let count = 0;
    let seg = (s.seg ??= new Float64Array(4 * 1024));
    let lev = (s.lev ??= new Uint8Array(1024));
    for (let k = 0; k < i.length; k += 3) {
      const A = i[k], B = i[k + 1], C = i[k + 2];
      const va = v[A], vb = v[B], vc = v[C];
      const top = va > vb ? (va > vc ? va : vc) : vb > vc ? vb : vc;
      const bot = va < vb ? (va < vc ? va : vc) : vb < vc ? vb : vc;
      if (!(top > L[0]) || !(bot <= L[L.length - 1]) || va !== va || vb !== vb || vc !== vc) continue;
      // Where a phase starts again there is no line
      if (map === "phase" && top - bot > Math.abs(span) / 2) continue;
      for (let j = 0; j < L.length; j++) {
        const z = L[j];
        if (z >= top) break;
        if (z < bot) continue;
        if (count === lev.length) {
          const [g, h] = [new Float64Array(seg.length * 2), new Uint8Array(lev.length * 2)];
          g.set(seg);
          h.set(lev);
          s.seg = seg = g;
          s.lev = lev = h;
        }
        let o = count * 4;
        const end = o + 4;
        for (let w = 0; w < 3; w++) {
          const P = w === 0 ? A : w === 1 ? B : C, Q = w === 0 ? B : w === 1 ? C : A;
          const g = v[P], h = v[Q];
          if (g > z === h > z || o === end) continue;
          const t = Number.isFinite(h - g) ? (z - g) / (h - g) : Number.isFinite(g) ? 0 : 1;
          seg[o++] = q.x[P] + (q.x[Q] - q.x[P]) * t;
          seg[o++] = q.y[P] + (q.y[Q] - q.y[P]) * t;
        }
        if (o === end) lev[count++] = j;
      }
    }
    pieces.room(count);
    pieces.n = count;
    const inks = L.map((z) => against(colorAt(map, (z - lo) / span, tint)));
    for (let k = 0; k < count; k++) {
      const z = clamp(L[lev[k]], low, high) * rise + lift;
      for (let j = 0; j < 2; j++) pieces.put(k * 2 + j, M, seg[k * 4 + j * 2], seg[k * 4 + j * 2 + 1], z, inks[lev[k]]);
    }
    if (count) out.push(pieces.item(n.id, a * 0.62, 1.25));
    if (raw.values !== false) numbers(n, r, kit, s, L, step, !!auto, count, rise, lift, a, f, lo, hi);
  }

  // The scale
  const top = Math.max(Math.abs(lo), Math.abs(hi));
  const title = !n.label && !raw.unit ? undefined : (s.title ??= Object.fromEntries(Object.entries(n.label ?? { "": [] }).map(([l, ps]) => [l, raw.unit ? [...ps, { t: "text" as const, s: ps.length ? ` (${unitText(raw.unit as string)})` : unitText(raw.unit as string) }] : ps])));
  const place = (raw.scale as string | undefined) ?? (kit.small ? "bottom" : "right");
  if (place === "none") {
    if (title) kit.words([r.x1, above(r, kit), 0], "left", title, own);
    return;
  }
  const lies = place === "bottom";
  const long = lies ? r.w * 0.8 : r.h * 0.88;
  const wide = u * (kit.small ? 3 : 2);
  // From the low end, along the scale
  const [ox, oy] = lies ? [q.cx - long / 2, r.y0 - u * (kit.small ? 5 : 3.2)] : [place === "left" ? r.x0 - u * 3.2 : r.x1 + u * 3.2, q.cy - long / 2];
  const [dx, dy] = lies ? [1, 0] : [0, 1];
  const bar = ribbon(map);
  // Across it: down for one that lies, so that its front still looks at the reader
  const [bx, by] = [dy, -dx];
  const B = new Float32Array(16);
  for (let k = 0; k < 3; k++) {
    B[k] = (M[k] * bx + M[4 + k] * by) * wide;
    B[4 + k] = (M[k] * dx + M[4 + k] * dy) * long;
    B[8 + k] = M[8 + k];
    B[12 + k] = M[k] * ox + M[4 + k] * oy + M[12 + k];
  }
  B[15] = 1;
  out.push({ t: "mesh", node: n.id, geo: bar, n: 1, m: B, c: Float32Array.of(1, 1, 1, a), b: new Float32Array(1), look: { ...painted, glow: 1 }, glass: false });
  const ink = theme.tones.ink;
  const stroke = (pts: number[], w: number) => out.push({ t: "line", node: n.id, p: Float32Array.from(pts), c: [ink[0], ink[1], ink[2], a], width: w, dash: false });
  const on = (g: number, w: number) => at(M, ox + dx * long * g + (bx * wide * w) / 2, oy + dy * long * g + (by * wide * w) / 2, lift);
  stroke([...on(0, -1), ...on(0, 1), ...on(1, 1), ...on(1, -1), ...on(0, -1)], 1.25);
  const say = (z: number, text: string, k: string) => {
    const g = (z - lo) / span;
    const side = lies ? 1 : place === "left" ? -1 : 1;
    if (g > 0.01 && g < 0.99) stroke([...on(g, -side), ...on(g, side)], 1);
    out.push({ t: "label", node: n.id, key: `${n.id}#${kit.copy}s${k}`, at: on(g, side), text: texts(s, text), tone: "ink", side: lies ? "bottom" : place === "left" ? "left" : "right", alpha: Math.min(1, a), values: null });
  };
  const fine = nice(Math.abs(span) / 20);
  say(lo, (under ? "< " : "") + said(lo, fine, top, kit.locale), "a");
  say(hi, (over ? "> " : "") + said(hi, fine, top, kit.locale), "b");
  if (raw.values === false || !L.length) {
    const inner = levelsOf(low, high, kit.small ? 1 : 3);
    inner.at.filter((z) => Math.abs((z - lo) / span - 0.5) < 0.38).forEach((z, k) => say(z, said(z, inner.step, top, kit.locale), `m${k}`));
  }
  if (title) kit.words([place === "right" ? ox + wide : r.x1, above(r, kit), 0], "left", title, own);
}
const bars = new Map<MapName, G.Geo>();
/** The colours of a map from 0 to 1 along y, 1 wide. */
function ribbon(map: MapName): G.Geo {
  let g = bars.get(map);
  if (!g) {
    const N = 36;
    const [pos, col] = [new Float32Array((N + 1) * 6), new Float32Array((N + 1) * 6)];
    for (let k = 0; k <= N; k++) for (const i of [0, 1]) {
      pos.set([i - 0.5, k / N, 0], k * 6 + i * 3);
      colorAt(map, map === "phase" ? Math.min(k / N, 0.9999) : k / N, col, k * 6 + i * 3);
    }
    bars.set(map, (g = { ...G.sheet(pos, 1, N, col), brief: false }));
  }
  return g;
}

/** The values on the contour lines: not on each other, not over an edge, and not jumping about while the map changes. */
function numbers(n: FieldNode, r: Region, kit: FieldKit, s: Lasting, L: readonly number[], step: number, even: boolean, count: number, rise: number, lift: number, a: number, f: Fn, lo: number, hi: number): void {
  const { e, small } = kit;
  const [seg, lev] = [s.seg!, s.lev!];
  const spots = (s.spots ??= new Map());
  const px = kit.width / (small ? 360 : 720);
  const high = (small ? 17 : 20) * px;
  const top = Math.max(Math.abs(lo), Math.abs(hi));
  const most = small ? 3 : 5;
  const each = Math.max(1, Math.ceil(L.length / most));
  const placed: { x: number; y: number; w: number }[] = [];
  // The words of a probe go first
  const taken: [number, number, number, number][] = [];
  for (const g of n.guests ?? []) if (g.p.at) {
    const [x, y] = (g.p.at as Fn[]).map((c) => c(e));
    const w = (small ? 92 : 104) * px;
    const right = toRight(x, y, r, kit);
    taken.push([right ? x - high : x - w, y - high, right ? x + w : x + high, y + high]);
  }
  const [sx, sy] = [n.scope.slots.get("px")!, n.scope.slots.get("py")!];
  const value = (x: number, y: number) => {
    e[sx] = x;
    e[sy] = y;
    return f(e);
  };
  L.forEach((z, j) => {
    // Round numbers first: with a step of 5 and every second line, 10 and 20 rather than 5 and 15
    if ((even ? Math.round(z / step) : j) % each) return;
    const key = said(z, step, top, kit.locale);
    const wide = (key.length * (small ? 7.4 : 8.4) + 6) * px;
    const free = (x: number, y: number) => {
      for (const o of placed) if (Math.abs(o.x - x) < (o.w + wide) / 2 + px * 6 && Math.abs(o.y - y) < high * 1.25) return false;
      const [w, h] = [wide * 0.56, high * 0.55];
      for (const b of taken) if (x + w > b[0] && x - w < b[2] && y + h > b[1] && y - h < b[3]) return false;
      return r.inside(x - w, y - h) && r.inside(x + w, y - h) && r.inside(x - w, y + h) && r.inside(x + w, y + h) && r.inside(x - w, y) && r.inside(x + w, y);
    };
    let old = spots.get(key);
    let [best, bx, by, long, near, nx, ny] = [-Infinity, 0, 0, 0, Infinity, 0, 0];
    let mine = 0;
    for (let k = 0; k < count; k++) if (lev[k] === j) {
      mine++;
      const o = k * 4;
      long += Math.abs(seg[o] - seg[o + 2]) + Math.abs(seg[o + 1] - seg[o + 3]);
      if (!old) continue;
      const [x, y] = [(seg[o] + seg[o + 2]) / 2, (seg[o + 1] + seg[o + 3]) / 2];
      const d = Math.hypot(x - old.x, y - old.y);
      if (d < near) [near, nx, ny] = [d, x, y];
    }
    // A line that is hardly longer than its number would vanish behind it
    if (long < wide * 1.6) return void spots.delete(key);
    if (old && near < wide * 0.7 && free(nx, ny)) [best, bx, by] = [0, nx, ny];
    else {
      const jump = Math.max(1, Math.floor(mine / 60));
      for (let k = 0, c = 0; k < count; k++) {
        if (lev[k] !== j || c++ % jump) continue;
        const o = k * 4;
        const [x, y] = [(seg[o] + seg[o + 2]) / 2, (seg[o + 1] + seg[o + 3]) / 2];
        if (!free(x, y)) continue;
        // Best where the next line is far away, and away from the other numbers but in a row with them
        const tight = Math.max(Math.abs(value(x, y + high) - z), Math.abs(value(x, y - high) - z)) / step;
        let gap = 4 * wide;
        for (const q of placed) gap = Math.min(gap, Math.hypot(x - q.x, y - q.y));
        const score = gap / wide - 3 * Math.min(3, tight) - Math.hypot((x - r.x0) / r.w - 0.5, (y - r.y0) / r.h - 0.62) * 2;
        if (score > best) [best, bx, by] = [score, x, y];
      }
    }
    if (best === -Infinity) return void spots.delete(key);
    placed.push({ x: bx, y: by, w: wide });
    if (!old) spots.set(key, (old = { x: 0, y: 0, text: texts(s, key) }));
    old.x = bx;
    old.y = by;
    kit.out.push({ t: "label", node: n.id, key: `${n.id}#${kit.copy}v${key}`, at: at(kit.m, bx, by, z * rise + lift), text: old.text, tone: "ink", side: "center", alpha: Math.min(1, a), values: null });
  });
}

/** The colour of something that lies on a map or stands alone. */
function painter(n: FieldNode, r: Region, kit: FieldKit, tone: Tone): (x: number, y: number) => ArrayLike<number> {
  const { e, theme } = kit;
  const { p, raw } = n;
  if (p.color) {
    const f = p.color as Fn;
    const [lo, hi] = p.range ? [(p.range as Fn[])[0](e), (p.range as Fn[])[1](e)] : [0, 1];
    const map = (raw.map as MapName | undefined) ?? "thermal";
    const [sx, sy] = [n.scope.slots.get("px")!, n.scope.slots.get("py")!];
    return (x, y) => {
      e[sx] = x;
      e[sy] = y;
      return colorAt(map, (f(e) - lo) / (hi - lo || 1), tint);
    };
  }
  const seen = r.on && (!r.on.p.opacity || (r.on.p.opacity as Fn)(e) > 0.5);
  if (raw.tone || !r.on || !seen) return () => theme.tones[(raw.tone as Tone | undefined) ?? tone];
  // On a map it is dark on light colours and light on dark ones
  const { lo, hi } = endsOf(r.on, r, kit);
  const map = (r.on.raw.map as MapName | undefined) ?? "thermal";
  const f = r.on.p.value as Fn;
  const [sx, sy] = [r.on.scope.slots.get("px")!, r.on.scope.slots.get("py")!];
  return (x, y) => {
    e[sx] = x;
    e[sy] = y;
    return against(colorAt(map, (f(e) - lo) / (hi - lo || 1), tint));
  };
}

function drawVectors(n: FieldNode, r: Region, kit: FieldKit): void {
  const { e, m: M, u, out, flat } = kit;
  const s = kit.stay(`${n.id}#${kit.copy}`) as Lasting;
  const { p, raw } = n;
  const [fx, fy] = p.field as Fn[];
  const [sx, sy] = [n.scope.slots.get("px")!, n.scope.slots.get("py")!];
  const gap = p.gap ? (p.gap as Fn)(e) : Math.max(r.w / 18, r.h / 12, u * 4.5);
  if (!(gap > 0)) return;
  const [nx, ny] = [clamp(Math.floor(r.w / gap + 1e-6), 1, 60), clamp(Math.floor(r.h / gap + 1e-6), 1, 60)];
  spend(e, nx * ny * 16);
  let full: number;
  if (p.most) full = (p.most as Fn)(e);
  else {
    const q = (s.most ??= { v: 1 });
    if (!same(q.sig, n.rules ?? kit.settings, e)) {
      q.sig = sign(n.rules ?? kit.settings, e);
      const all = sample(n, (o) => Math.hypot(fx(o), fy(o)), r, kit);
      q.v = all.length ? all[Math.ceil(all.length * 0.97) - 1] : 1;
    }
    full = q.v;
  }
  const longest = gap * 0.92;
  const lent = (s.lent ??= new Copies());
  lent.n = 0;
  const a = kit.alpha * (p.opacity ? clamp((p.opacity as Fn)(e), 0, 1) : 1);
  const color = painter(n, r, kit, "velocity");
  const height = heightOf(r.on, r, kit);
  const lift = u * 0.25;
  if (full > 0) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const [x, y] = [(r.x0 + r.x1) / 2 + (i - (nx - 1) / 2) * gap, (r.y0 + r.y1) / 2 + (j - (ny - 1) / 2) * gap];
    if (!r.inside(x, y)) continue;
    e[sx] = x;
    e[sy] = y;
    const [vx, vy] = [fx(e), fy(e)];
    const size = Math.hypot(vx, vy);
    if (!(size > 1e-12 * full) || !Number.isFinite(size)) continue;
    const l = longest * (raw.equal ? 0.85 : Math.min(1, size / full));
    if (l < gap * 0.05) continue;
    const [dx, dy] = [vx / size, vy / size];
    const [ax, ay, bx, by] = [x - (dx * l) / 2, y - (dy * l) / 2, x + (dx * l) / 2, y + (dy * l) / 2];
    // An arrow that reaches into a hole would point at nothing
    if (!r.inside(bx, by) || !r.inside(ax, ay)) continue;
    let [z, dz, k] = [lift, 0, 1];
    if (height) {
      const [za, zb] = [height(ax, ay), height(bx, by)];
      z += (za + zb) / 2;
      dz = (zb - za) / l;
      k = Math.sqrt(1 + dz * dz);
    }
    lent.add(M, x, y, z, dx / k, dy / k, dz / k, l * k, color(x, y), a);
  }
  if (lent.n && a > 0.004) out.push({ t: "mesh", node: n.id, geo: ARROW(), n: lent.n, m: lent.m, c: lent.c, b: lent.b, look: flatly(flat), glass: false });
  if (!raw.unit || raw.equal || !(full > 0)) return n.label ? kit.words([r.x0, above(r, kit), 0], "right", n.label, a / kit.alpha) : undefined;
  // One arrow whose value is known, so the others can be measured
  const known = nice(full * 0.4);
  const l = (longest * known) / full;
  const key = (s.beads ??= new Copies());
  key.n = 0;
  const y = above(r, kit);
  key.add(M, r.x0 + l / 2, y, 0, 1, 0, 0, l, kit.theme.tones[(raw.tone as Tone | undefined) ?? "ink"], a);
  out.push({ t: "mesh", node: n.id, geo: ARROW(), n: 1, m: key.m, c: key.c, b: key.b, look: flatly(flat), glass: false });
  s.title ??= Object.fromEntries(Object.entries(n.label ?? { "": [] }).map(([l, ps]) => [l, ps.length ? [{ t: "text" as const, s: " " }, ...ps] : ps]));
  const text = `${said(known, known, known, kit.locale)} ${unitText(raw.unit as string)}`;
  const words = Object.fromEntries(Object.entries(s.title).map(([l, ps]) => [l, ps.length ? [...texts(s, text), ...ps] : texts(s, text)]));
  kit.words([r.x0 + l, y, 0], "right", words, a / kit.alpha);
}

// ------------------------------------------------------------------ streamlines

/** Lines one after the other: their points, and the time a particle needs from the start to each of them. */
export type Lines = { sig?: Float64Array; n: number; x: Float64Array; y: Float64Array; t: Float64Array; s: Float64Array; /** Where each line starts, and the end of the last one */ from: number[]; /** Time for a unit of length on the middle one of the lines */ slow?: number };
export type Seeds = { rings: { x: number; y: number; r: number; n: number }[] } | { edge: string } | null;
const MOST = 60000;
/**
 * Follows a field both ways from each start. Without starts the lines fill the region evenly: a new one
 * begins a gap beside an old one, and a line ends where it comes too close to another.
 */
export function trace(r: Pick<Region, "x0" | "x1" | "y0" | "y1" | "w" | "h" | "inside">, dir: (x: number, y: number, out: Float64Array) => void, gap: number, seeds: Seeds, old?: Lines): Lines {
  const L: Lines = old ?? { n: 0, x: new Float64Array(4096), y: new Float64Array(4096), t: new Float64Array(4096), s: new Float64Array(4096), from: [] };
  L.n = 0;
  L.from.length = 0;
  const h = Math.min(gap * 0.2, Math.max(r.w, r.h) / 160);
  const steps = Math.min(4000, Math.ceil((3 * (r.w + r.h)) / h));
  const [d, g] = [new Float64Array(2), new Float64Array(2)];
  const [bx, by, bt] = [new Float64Array(2 * steps + 3), new Float64Array(2 * steps + 3), new Float64Array(2 * steps + 3)];
  // Points of finished lines by cell, to find what is near
  const [cw, ch] = [Math.min(300, Math.ceil(r.w / gap)) + 1, Math.min(300, Math.ceil(r.h / gap)) + 1];
  const head = new Int32Array(cw * ch).fill(-1);
  const next = new Int32Array(MOST);
  const [kx, ky] = [(cw - 1) / r.w, (ch - 1) / r.h];
  const close = (x: number, y: number, far: number): boolean => {
    const i = Math.floor((x - r.x0) * kx), j = Math.floor((y - r.y0) * ky);
    for (let b = Math.max(0, j - 1); b <= Math.min(ch - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(cw - 1, i + 1); a++) {
      for (let k = head[b * cw + a]; k >= 0; k = next[k]) if ((L.x[k] - x) ** 2 + (L.y[k] - y) ** 2 < far * far) return true;
    }
    return false;
  };
  /** Goes from a point until something ends it. Gives the number of points after the first, negative for a closed line. */
  const walk = (x: number, y: number, way: 1 | -1, k0: number): number => {
    const [sx, sy] = [x, y];
    let time = 0;
    for (let k = 1; k <= steps; k++) {
      dir(x, y, d);
      const l = Math.hypot(d[0], d[1]);
      if (!(l > 1e-12) || !Number.isFinite(l)) return k - 1;
      let w = h * way;
      let nx = 0, ny = 0, v = 0;
      let ok = false;
      let edge = false;
      // At a border the last step gets shorter, so that the line ends on it
      for (let q = 0; q < 6 && !ok; q++, w /= 2) {
        dir(x + (d[0] / l) * w * 0.5, y + (d[1] / l) * w * 0.5, g);
        v = Math.hypot(g[0], g[1]);
        if (v > 1e-12 && Number.isFinite(v)) {
          nx = x + (g[0] / v) * w;
          ny = y + (g[1] / v) * w;
          ok = r.inside(nx, ny);
        }
        if (ok) break;
        edge = true;
      }
      if (!ok) return k - 1;
      if (!seeds && close(nx, ny, gap * 0.5)) return k - 1;
      time += Math.abs(w) / v;
      x = nx;
      y = ny;
      bx[k0 + k * way] = x;
      by[k0 + k * way] = y;
      bt[k0 + k * way] = time * way;
      if (k > 12 && Math.hypot(x - sx, y - sy) < h * 0.75) return -k;
      if (edge && Math.abs(w) < h / 20) return k;
    }
    return steps;
  };
  const line = (x: number, y: number): boolean => {
    if (!r.inside(x, y)) return false;
    const mid = steps + 1;
    bx[mid] = x;
    by[mid] = y;
    bt[mid] = 0;
    let on = walk(x, y, 1, mid);
    const ring = on < 0;
    on = Math.abs(on);
    const back = ring ? 0 : Math.abs(walk(x, y, -1, mid));
    const n = on + back + 1;
    if (n * h < (seeds ? h * 3 : gap * 1.5) || L.n + n > MOST) return false;
    while (L.x.length < L.n + n) for (const c of ["x", "y", "t", "s"] as const) {
      const o = new Float64Array(L[c].length * 2);
      o.set(L[c]);
      L[c] = o;
    }
    L.from.push(L.n);
    for (let k = 0; k < n; k++) {
      const a = mid - back + k, b = L.n + k;
      L.x[b] = bx[a];
      L.y[b] = by[a];
      L.t[b] = bt[a] - bt[mid - back];
      L.s[b] = k ? L.s[b - 1] + Math.hypot(bx[a] - bx[a - 1], by[a] - by[a - 1]) : 0;
      const c = Math.floor((by[a] - r.y0) * ky) * cw + Math.floor((bx[a] - r.x0) * kx);
      next[b] = head[c];
      head[c] = b;
    }
    L.n += n;
    return true;
  };
  if (seeds && "edge" in seeds) {
    const { edge } = seeds;
    const up = edge === "left" || edge === "right";
    const n = clamp(Math.round((up ? r.h : r.w) / gap), 1, 200);
    const e = 1e-6;
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n;
      line(edge === "left" ? r.x0 + r.w * e : edge === "right" ? r.x1 - r.w * e : r.x0 + f * r.w, edge === "bottom" ? r.y0 + r.h * e : edge === "top" ? r.y1 - r.h * e : r.y0 + f * r.h);
    }
  } else if (seeds) {
    for (const q of seeds.rings) for (let k = 0; k < Math.min(q.n, 200); k++) {
      const a = ((k + 0.5) / q.n) * Math.PI * 2;
      line(q.x + Math.cos(a) * q.r, q.y + Math.sin(a) * q.r);
    }
  } else {
    const fits = (x: number, y: number) => r.inside(x, y) && !close(x, y, gap * 0.98) && line(x, y);
    for (let i = 0; i < 40 && !L.n; i++) fits(r.x0 + r.w * ((0.5 + i * 0.618) % 1), r.y0 + r.h * ((0.5 + i * 0.382) % 1));
    // Beside each line on both sides, in the order in which the lines came
    for (let q = 0; q < L.from.length && L.from.length < 400; q++) {
      const end = L.from[q + 1] ?? L.n;
      for (let k = L.from[q]; k + 1 < end; k += 4) {
        const [ux, uy] = [L.x[k + 1] - L.x[k], L.y[k + 1] - L.y[k]];
        const l = Math.hypot(ux, uy) || 1;
        for (const w of [1, -1]) fits(L.x[k] - (uy / l) * gap * w, L.y[k] + (ux / l) * gap * w);
      }
    }
    // What no line has reached
    for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) fits(r.x0 + ((i + 0.5) * r.w) / cw, r.y0 + ((j + 0.5) * r.h) / ch);
  }
  L.from.push(L.n);
  return L;
}

function drawLines(n: FieldNode, r: Region, kit: FieldKit): void {
  const { e, m: M, u, out, flat, coarse } = kit;
  const s = kit.stay(`${n.id}#${kit.copy}`) as Lasting;
  const { p, raw } = n;
  const [fx, fy] = p.field as Fn[];
  const [sx, sy] = [n.scope.slots.get("px")!, n.scope.slots.get("py")!];
  const gap = p.gap ? (p.gap as Fn)(e) : Math.min(r.w, r.h) / 11;
  if (!(gap > Math.max(r.w, r.h) / 400)) return;
  if (!same(s.lines?.sig, n.uses!, e, gap)) {
    const seeds: Seeds = typeof raw.from === "string" ? (raw.from === "even" ? null : { edge: raw.from })
      : raw.from ? { rings: (p.from as Props[]).map((q) => ({ x: q.at[0](e), y: q.at[1](e), r: q.r ? q.r(e) : gap * 0.2, n: q.lines ? Math.round(q.lines(e)) : 12 })) } : null;
    const lines = trace(r, (x, y, o) => {
      e[sx] = x;
      e[sy] = y;
      o[0] = fx(e);
      o[1] = fy(e);
    }, gap, seeds, s.lines);
    spend(e, lines.n * 32);
    const slow = lines.from.slice(1).map((z, q) => lines.t[z - 1] / (lines.s[z - 1] || 1)).sort((x, y) => x - y);
    lines.slow = slow[slow.length >> 1] ?? 0;
    lines.sig = sign(n.uses!, e, gap);
    s.lines = lines;
  }
  const L = s.lines!;
  const a = kit.alpha * (p.opacity ? clamp((p.opacity as Fn)(e), 0, 1) : 1);
  const runs = L.from.length - 1;
  if (runs < 1 || a < 0.004) return;
  const height = heightOf(r.on, r, kit);
  const lift = u * 0.18;
  const color = painter(n, r, kit, "field");
  const pieces = (s.pieces ??= new Pieces());
  // Every second point is enough for the painters that write each piece down
  const skip = coarse ? 4 : 1;
  pieces.room(L.n);
  let k = 0;
  for (let q = 0; q < runs; q++) for (let i = L.from[q]; i + 1 < L.from[q + 1]; i += skip) {
    const j = Math.min(i + skip, L.from[q + 1] - 1);
    for (let end = 0; end < 2; end++) {
      const o = end ? j : i;
      if (!end && i !== L.from[q]) {
        // The start of a piece is the end of the one before
        pieces.p.copyWithin(k * 3, k * 3 - 3, k * 3);
        pieces.col.copyWithin(k * 3, k * 3 - 3, k * 3);
      } else pieces.put(k, M, L.x[o], L.y[o], (height ? height(L.x[o], L.y[o]) : 0) + lift, color(L.x[o], L.y[o]));
      k++;
    }
  }
  pieces.n = k / 2;
  out.push(pieces.item(n.id, a * 0.9, (raw.width as number | undefined) ?? 1.5));

  // Heads show the way in a picture that stands still
  const lent = (s.lent ??= new Copies());
  lent.n = 0;
  const big = u * (kit.small ? 3 : 2.1);
  const mark = (c: Copies, i: number, f: number, size: number, up: number) => {
    const [x, y] = [L.x[i] + (L.x[i + 1] - L.x[i]) * f, L.y[i] + (L.y[i + 1] - L.y[i]) * f];
    const [dx, dy] = [L.x[i + 1] - L.x[i], L.y[i + 1] - L.y[i]];
    const l = Math.hypot(dx, dy) || 1;
    c.add(M, x, y, (height ? height(x, y) : 0) + up, dx / l, dy / l, 0, size, color(x, y), a);
  };
  for (let q = 0; q < runs; q++) {
    const [from, end] = [L.from[q], L.from[q + 1] - 1];
    const long = L.s[end];
    if (long < big * 2.5) continue;
    const m = clamp(Math.round(long / (gap * 7)), 1, 3);
    for (let j = 0, i = from; j < m; j++) {
      const want = (long * (j + 0.5)) / m;
      while (i + 1 < end && L.s[i + 1] < want) i++;
      mark(lent, i, (want - L.s[i]) / (L.s[i + 1] - L.s[i] || 1), big, lift + u * 0.05);
    }
  }
  if (lent.n) out.push({ t: "mesh", node: n.id, geo: HEAD(), n: lent.n, m: lent.m, c: lent.c, b: lent.b, look: flatly(flat), glass: false });
  if (p.run) {
    // Particles that came in together, one row after the other. They go with the speed of the field
    const run = (p.run as Fn)(e);
    const beat = gap * 2.2 * L.slow!;
    const beads = (s.beads ??= new Copies());
    beads.n = 0;
    const size = u * (kit.small ? 1.9 : 1.25);
    if (beat > 0 && Number.isFinite(run)) for (let q = 0; q < runs && beads.n < 1500; q++) {
      const [from, end] = [L.from[q], L.from[q + 1] - 1];
      const shift = typeof raw.from === "string" && raw.from !== "even" ? 0 : q * 0.618;
      let w = (run / beat + shift) % 1;
      if (w < 0) w += 1;
      let last = -Infinity;
      for (let i = from, t = w * beat; t < L.t[end] && beads.n < 1500; t += beat) {
        while (i + 1 < end && L.t[i + 1] < t) i++;
        const f = (t - L.t[i]) / (L.t[i + 1] - L.t[i] || 1);
        const d = L.s[i] + (L.s[i + 1] - L.s[i]) * f;
        // Where the field nearly stops they would pile up
        if (d - last < size) {
          if (L.t[end] - t > beat * 200) break;
          continue;
        }
        last = d;
        mark(beads, i, f, size * clamp(Math.min(d, L.s[end] - d) / size, 0, 1), lift + u * 0.1);
      }
    }
    if (beads.n) out.push({ t: "mesh", node: n.id, geo: G.ball(coarse ? 8 : 14), n: beads.n, m: beads.m, c: beads.c, b: beads.b, look: flatly(flat), glass: false });
  }
  if (n.label) kit.words([r.x0, above(r, kit), 0], "right", n.label, a / kit.alpha);
}

// ------------------------------------------------------------------ the probe

/** The side on which the words of a probe have room: on the map and not over a hole. */
const toRight = (x: number, y: number, r: Region, kit: FieldKit): boolean => {
  const w = (kit.width * (kit.small ? 86 : 92)) / (kit.small ? 360 : 720);
  const free = (way: number) => {
    let n = 0;
    for (let k = 1; k <= 4; k++) n += +r.inside(x + (way * w * k) / 4, y);
    return n;
  };
  const [a, b] = [free(1), free(-1)];
  return a === b ? (x - r.x0) / r.w < 0.66 : a > b;
};
function drawProbe(n: FieldNode, r: Region, kit: FieldKit): void {
  const { e, m: M, u, out, theme, flat } = kit;
  const { p, raw } = n;
  const s = kit.stay(`${n.id}#${kit.copy}`) as Lasting;
  const [x, y] = p.at ? [(p.at as Fn[])[0](e), (p.at as Fn[])[1](e)] : [0, 0];
  if (!Number.isFinite(x + y)) return;
  const a = kit.alpha * (p.opacity ? clamp((p.opacity as Fn)(e), 0, 1) : 1);
  const inside = r.inside(x, y);
  const z = inside ? (heightOf(r.on, r, kit)?.(x, y) ?? 0) : 0;
  const tone = (raw.tone as Tone | undefined) ?? "accent";
  const c = theme.tones[tone];
  const lift = u * 0.4;
  s.z = z + lift;
  const line = (pts: V3[], w: number, k: RGB, al = a) => out.push({ t: "line", node: n.id, p: Float32Array.from(pts.flat()), c: [k[0], k[1], k[2], al], width: w, dash: false });
  const R = u * (kit.small ? 2.6 : 1.7);
  const ring = Array.from({ length: 33 }, (_, k) => at(M, Math.cos((k / 16) * Math.PI) * R, Math.sin((k / 16) * Math.PI) * R, z + lift));
  // Two rings, because the map under it can have any colour
  line(ring, 5.5, theme.dark ? [0.02, 0.02, 0.02] : [1, 1, 1]);
  line(ring, 2.5, c);
  if (Math.abs(z) > u) line([at(M, 0, 0, 0), at(M, 0, 0, z)], 1.5, c, a * 0.8);
  const dot = (s.lent ??= new Copies());
  dot.n = 0;
  dot.add(M, 0, 0, z + lift, 1, 0, 0, R * 0.62, c, a);
  out.push({ t: "mesh", node: n.id, geo: G.ball(16), n: 1, m: dot.m, c: dot.c, b: dot.b, look: flatly(flat), glass: false });
  e[n.scope.slots.get("px")!] = x;
  e[n.scope.slots.get("py")!] = y;
  // Towards the side with more room
  const right = toRight(x, y, r, kit);
  kit.words([right ? R : -R, 0, z + lift], right ? "right" : "left", n.label ?? (p.reads as Words | undefined), a / kit.alpha);
}
/** The words of a probe that has none of its own: the value of the map at its place. */
export function readsOf(map: FieldNode, own: Scope): Words {
  const [sx, sy, x, y] = [map.scope.slots.get("px")!, map.scope.slots.get("py")!, own.slots.get("px")!, own.slots.get("py")!];
  const f = map.p.value as Fn;
  const w = map.p.where as Fn | undefined;
  return { "": [{ t: "value", src: String(map.raw.value), unit: map.raw.unit as string | undefined, digits: 3, deps: new Set<number>(), f: (e) => {
    e[sx] = e[x];
    e[sy] = e[y];
    return w && !(w(e) > 0) ? NaN : f(e);
  } }] };
}

// ------------------------------------------------------------------ hands

/** A probe that stands at two parameters follows the hand in both directions. */
export function pullsOf(doc: StemDoc, id: string): Pull[] {
  const n = doc.nodes[id];
  if (n?.type !== "probe" || !Array.isArray(n.at)) return [];
  return n.at.slice(0, 2).flatMap((v, i) => (typeof v === "string" && doc.params?.[v.trim()] ? [{ param: v.trim(), along: "xy"[i], gain: 1 }] : []));
}

// ------------------------------------------------------------------ the vocabulary

const REGION: Fields = {
  x: f("span", "Left and right edge"),
  y: f("span", "Lower and upper edge"),
  where: expr("The map exists only where this is true, in px and py: \"hypot(px, py) > R\" cuts a hole, \"py < h(px)\" gives it a shape"),
};
const ON = node(["fieldmap"], "The `fieldmap` it lies on. It takes the region, the hole and the height of that map, so leave out x, y, where and `in`");

export const maps: Vocab = {
  name: "Maps of fields",
  types: {
    fieldmap: {
      doc: "A map of a quantity over a plane region: colours with a scale, and contour lines with their values. Temperature, stress, potential, pressure, height of land. Flat in 2d; with `height` it rises as a surface in 3d.",
      fields: {
        ...REGION, x: req(REGION.x), y: req(REGION.y),
        value: req(expr("The quantity at the point (px, py). May use t")), unit: f("string", 'Unit of the value, as in "kPa". Stands at the scale and in a probe'),
        map: one(MAPS, "thermal by default. signed for values on both sides of zero, depth for land and other heights, phase for angles"),
        range: f("span", "Values at both ends of the colours. Found from the whole run by default, and then it changes with the settings. Give it when readers compare settings"),
        levels: { ...expr("About how many contour lines, 8 by default. 0 draws none"), or: list(expr(), "The values that get a line") },
        values: f("bool", "false: no numbers on the lines"),
        scale: one(["right", "left", "bottom", "none"], "Where the scale stands. Right by default, and below the map on a phone. The label of the map is its title"),
        height: expr("How far the map rises in 3d for one unit of the value. Put it in a group with the layout `table`"),
        n: f("number", "Cells across, 80 by default, at most 200"), opacity: expr("0 to 1"),
      },
      locals: ["px", "py"], start: { x: [-0.4, 0.4], y: [-0.25, 0.25], value: "sin(6*px)*cos(8*py)", map: "signed" }, words: "heatmap contour colour map temperature pressure potential",
    },
    vectors: {
      doc: "A vector field as arrows on an even grid. Their length is the size of the vector, and the longest just fits between its neighbours.",
      fields: {
        on: ON, ...REGION, field: req(vec("[along x, along y] at the point (px, py)")), gap: expr("From one arrow to the next"),
        most: expr("Size of the vector that gets the longest arrow. Found from the whole run by default. Larger ones do not get longer"),
        equal: f("bool", "All arrows are as long, for the direction alone. Good near a point where the field has no limit"),
        unit: f("string", "Unit of the vector. Draws one arrow above the field with its value"),
        tone: one(TONES, "velocity by default. On a map without a tone: dark on light colours, light on dark ones"), ...SHADE, color: expr("A value shown as colour, may use px and py"), opacity: expr("0 to 1"),
      },
      locals: ["px", "py"], start: { x: [-0.4, 0.4], y: [-0.25, 0.25], field: ["-py", "px"], tone: "velocity" }, words: "quiver arrows velocity field",
    },
    streamlines: {
      doc: "Many lines that follow a vector field, with heads that show the way. They fill the region evenly, or start where you say. Use it for flow, field lines and paths of steepest descent.",
      fields: {
        on: ON, ...REGION, field: req(vec("[along x, along y] at the point (px, py)")),
        from: { ...list(obj({ at: req(f("point", "Centre")), r: expr("Radius of the circle on which the lines start"), lines: expr("How many, 12 by default. Give charges lines in proportion to their size") }), "Circles where lines start, such as charges and wells"), or: one(["even", "left", "right", "top", "bottom"], "even fills the region. An edge starts them there at equal distances: where a uniform flow comes in, lines that come close then mean faster flow") },
        gap: expr("Distance between two lines, at their start or everywhere"),
        run: expr('Sends particles along the lines at the speed of the field, and says for how long they have moved. "t" for a steady flow. Leave it out for field lines where nothing moves'),
        width: f("number", "In pixels, 1.5 by default"), tone: one(TONES, "field by default. On a map without a tone: dark on light colours, light on dark ones"), ...SHADE, color: expr("A value shown as colour, may use px and py"), opacity: expr("0 to 1"),
      },
      locals: ["px", "py"], start: { x: [-0.4, 0.4], y: [-0.25, 0.25], field: [1, "cos(8*px)"], tone: "field" }, words: "flow lines field lines",
    },
    probe: {
      doc: "A mark that reads a map at its place. When `at` is made of two parameters, as in [\"qx\", \"qy\"], a reader can drag it over the map. Without a label it shows the value of the map.",
      fields: { label: text("Words next to it. $...$ is maths, {name} is a value. px and py are its place"), on: req(node(["fieldmap"], "The `fieldmap` that it reads")), tone: one(TONES, "accent by default"), side: side("Where its words stand"), opacity: expr("0 to 1") },
      locals: ["px", "py"], start: { on: "map", at: [0.1, 0.05] }, with: { map: { type: "fieldmap", x: [-0.4, 0.4], y: [-0.25, 0.25], value: "sin(6*px)*cos(8*py)", map: "signed" } }, words: "read value point sensor",
    },
  },
  // What lies on a map moves, turns and shows with it
  carrier: ({ on }, c) => {
    if (on === undefined) return;
    const [to, { nodes }] = [String(on), c.doc];
    if (nodes[to]?.type === "fieldmap") return c.make(to);
    c.err(`${c.path}.on`, nodes[to] ? `"${to}" is not a fieldmap` : `There is no node "${to}"`, `Maps here: ${Object.keys(nodes).filter((k) => nodes[k].type === "fieldmap").join(", ") || "none yet"}`);
  },
  // The points of a map stay where they are, so what only depends on them is kept
  frozen: (raw) => [raw.x, raw.y, raw.where].flat().filter((x) => x !== undefined && typeof x !== "object"),
  compile: (n, c) => {
    const { type, raw, scope } = n;
    const me = n as FieldNode;
    const map = n.parent?.type === "fieldmap" ? (n.parent as FieldNode) : undefined;
    if ((type === "vectors" || type === "streamlines") && !map && raw.on === undefined && !(raw.x && raw.y)) c.err(c.path, `${type === "vectors" ? "Vectors need" : "Streamlines need"} a region`, 'Put them on a map: "on": "map", or give x and y');
    const free = (xs: unknown[]) => [...new Set(c.slots(xs))].filter((s) => s !== scope.slots.get("px") && s !== scope.slots.get("py"));
    me.shape = free([raw.x, raw.y, raw.where]);
    // What a value over the whole run depends on. A quantity with a course of its own may depend on every setting
    const all = free([raw.x, raw.y, raw.where, raw.value, raw.field, ...(map ? [map.raw.x, map.raw.y, map.raw.where] : [])]).filter((s) => s !== c.program.t);
    me.rules = all.every((s) => c.known(s) && !c.active(s)) ? all : undefined;
    me.uses = [...new Set([...((n.parent as FieldNode | undefined)?.shape ?? me.shape), ...free([raw.field, typeof raw.from === "string" ? undefined : raw.from])])];
    if (type !== "probe" || !map) return;
    n.p.reads = readsOf(map, scope);
    // The hand takes hold of it where it stands on the map
    const [pull] = pullsOf(c.doc, n.id);
    if (pull) n.p.drag ??= { param: pull.param };
  },
  link: (nodes) => {
    // The numbers on a map make room for its probes
    for (const n of nodes) if (n.type === "probe" && n.parent?.type === "fieldmap") {
      ((n.parent as FieldNode).guests ??= []).push(n as FieldNode);
      n.parent.deps = [...new Set([...n.parent.deps, ...n.deps])];
    }
  },
  draw: (n, kit) => drawField(n as FieldNode, { ...kit, settings: kit.scene.settings, alpha: kit.fade, words: (at, side, own, opacity = 1) => kit.say(at, side, own, { alpha: kit.fade * opacity }) }),
  // A probe rises with its map
  hold: (n, stay) => [0, 0, n.type === "probe" ? ((stay(`${n.id}#1`) as { z?: number } | undefined)?.z ?? 0) : 0],
  pulls: pullsOf,
};
