/**
 * The pen for vessels and apparatus. One outline [radius, height] gives the section of the flat view, the
 * turned body in the round, the liquid in it, and how much it holds. Vocabularies draw with it: see
 * process.ts and labware.ts.
 */
import type { Kit } from "./circuit.ts";
import { rand, type Env, type Fn } from "./expr.ts";
import { f, map, one, expr, TONES, type Field } from "./form.ts";
import * as G from "./geo.ts";
import { colorAt, materials, onDark, painted, type MapName, type RGB, type Surface, type Tone } from "./look.ts";
import { along, apply, clamp, len, mul, scaled, sub, type M4, type V3 } from "./math.ts";
import type { SceneNode, StemDoc } from "./types.ts";
import type { CNode, Draw, Maker, Props } from "./vocab.ts";

export type P2 = [number, number];
export const move = (x: number, y: number, z = 0): M4 => Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1);
export const flatly = (color: RGB): Surface & { color: RGB } => ({ ...painted, glow: 1, color });
export const pale = (c: RGB, dark: boolean, k: number): RGB => c.map((v) => v + ((dark ? 0.02 : 0.95) - v) * k) as RGB;
export const frac = (x: number) => x - Math.floor(x);

// ------------------------------------------------------------------ outlines and what they hold

/** The same outline, further out. Both ends on the axis stay there. */
export function grown(p: readonly P2[], t: number): P2[] {
  const n = p.slice(1).map((q, k): P2 => {
    const [x, y] = [q[0] - p[k][0], q[1] - p[k][1]];
    const l = Math.hypot(x, y) || 1;
    return [y / l, -x / l];
  });
  return p.map((q, k): P2 => {
    const [a, b] = [n[Math.max(0, k - 1)], n[Math.min(n.length - 1, k)]];
    const d = Math.max(0.4, 1 + a[0] * b[0] + a[1] * b[1]);
    return [q[0] < 1e-9 ? 0 : Math.max(0, q[0] + ((a[0] + b[0]) / d) * t), q[1] + ((a[1] + b[1]) / d) * t];
  });
}
/** The radius of an outline at a height. It has to go up all the way. */
export function radiusAt(p: readonly P2[], y: number): number {
  for (let k = 1; k < p.length; k++) if (y <= p[k][1] && p[k][1] > p[k - 1][1]) return p[k - 1][0] + ((p[k][0] - p[k - 1][0]) * Math.max(0, y - p[k - 1][1])) / (p[k][1] - p[k - 1][1]);
  return p.at(-1)![0];
}
const slice = (a: number, b: number, h: number) => (Math.PI * h * (a * a + a * b + b * b)) / 3;
/** The volume under a height. Between two points of the outline the vessel is a cone, so this is exact. */
export function volumeTo(p: readonly P2[], y: number): number {
  let v = 0;
  for (let k = 1; k < p.length && p[k - 1][1] < y; k++) {
    const h = p[k][1] - p[k - 1][1];
    if (!(h > 0)) continue;
    const s = Math.min(1, (y - p[k - 1][1]) / h);
    v += slice(p[k - 1][0], p[k - 1][0] + (p[k][0] - p[k - 1][0]) * s, h * s);
  }
  return v;
}
/** The height that a volume reaches, or the rim when it is too much. */
export function heightOf(p: readonly P2[], volume: number): number {
  if (!(volume > 0)) return p[0][1];
  for (let k = 1; k < p.length; k++) {
    const h = p[k][1] - p[k - 1][1];
    if (!(h > 0)) continue;
    const v = slice(p[k - 1][0], p[k][0], h);
    if (volume > v) {
      volume -= v;
      continue;
    }
    let [lo, hi] = [0, 1];
    for (let i = 0; i < 40; i++) {
      const s = (lo + hi) / 2;
      if (slice(p[k - 1][0], p[k - 1][0] + (p[k][0] - p[k - 1][0]) * s, h * s) < volume) lo = s;
      else hi = s;
    }
    return p[k - 1][1] + (h * (lo + hi)) / 2;
  }
  return p.at(-1)![1];
}
/** Points of an arc of an outline, around [x, y]. The angle is counted from straight down. */
export const bow = (x: number, y: number, rx: number, ry: number, from: number, to: number, n = 8): P2[] =>
  Array.from({ length: n + 1 }, (_, k): P2 => {
    const a = from + ((to - from) * k) / n;
    return [Math.max(0, x + Math.sin(a) * rx), y - Math.cos(a) * ry];
  });
/** A standing vessel with a round bottom, and a round lid when `lid` is given. */
export const drum = (r: number, h: number, bottom: number, lid?: number): P2[] => [...bow(0, -h + bottom, r, bottom, 0, Math.PI / 2, 6), ...(lid === undefined ? [[r, h] as P2] : bow(0, h - lid, r, lid, Math.PI / 2, Math.PI, 6))];

// ------------------------------------------------------------------ what is mixed

/** One tone for each name, the same in the whole document. */
const SPECIES: Tone[] = ["accent", "cold", "reaction", "moment", "acceleration", "muted"];
export const mixField = (doc: string): Field => map(expr(), doc);
export const MIX_TONES: Field = f("map", 'Colours of the names in `mix`: { "A": "hot" }. One place is enough for the whole document', { of: one(TONES) });
export type Share = { name: string; f: Fn; tone: Tone };
const palettes = new WeakMap<StemDoc, Map<string, Tone>>();
export function tonesOf(doc: StemDoc): Map<string, Tone> {
  let all = palettes.get(doc);
  if (all) return all;
  all = new Map();
  const own = new Map<string, Tone>();
  const nodes = Object.values(doc.nodes) as (SceneNode & Record<string, unknown>)[];
  for (const n of nodes) if (n.mixTones && typeof n.mixTones === "object") for (const [k, t] of Object.entries(n.mixTones)) own.set(k, t as Tone);
  for (const n of nodes) for (const key of ["mix", "vapour", "permeate"]) {
    const m = n[key];
    if (m && typeof m === "object" && !Array.isArray(m)) for (const k of Object.keys(m)) if (!all.has(k)) all.set(k, own.get(k) ?? SPECIES[all.size % SPECIES.length]);
  }
  palettes.set(doc, all);
  return all;
}
/** Compiles the shares in one field of a node. */
export function mixOf(raw: unknown, c: Maker, key: string): Share[] | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const tones = tonesOf(c.doc);
  return Object.entries(raw).map(([name, x]) => ({ name, f: c.formula(x, `${c.path}.${key}.${name}`), tone: tones.get(name) ?? "accent" }));
}
/** The shares now. What adds up to less than one leaves room for the rest, such as water. More than one is brought back to one. */
export function sharesOf(mix: readonly Share[], e: Env): number[] {
  const v = mix.map((s) => {
    const x = s.f(e);
    return Number.isFinite(x) ? Math.max(0, x) : 0;
  });
  const all = v.reduce((a, b) => a + b, 0);
  return all > 1 ? v.map((x) => x / all) : v;
}

// ------------------------------------------------------------------ the pen

export type Look = { material?: keyof typeof materials; color?: RGB; alpha?: number; see?: boolean };
export type Pen = ReturnType<typeof penOf>;
/** `open` from 0 to 1 takes the front off bodies in the round. `local` turns or mirrors the drawing in the place of the node. */
export function penOf(kit: Kit & { stroke?: Draw["stroke"] }, S: number, open = 0, local?: M4) {
  const base = local ? mul(kit.m, local) : kit.m;
  const trace = (pts: number[], alpha: number, w: number, tone: Tone) => {
    if (local) for (let k = 0; k < pts.length; k += 3) [pts[k], pts[k + 1], pts[k + 2]] = apply(local, pts[k], pts[k + 1], pts[k + 2]);
    kit.line(pts, alpha, w, tone);
  };
  const { theme, sides, flat } = kit;
  const [solid, drawn] = [kit.alpha * (1 - flat), kit.alpha * flat];
  const ink = theme.tones.ink;
  const metal = theme.dark ? onDark(materials.steel.color) : materials.steel.color;
  const page: RGB = theme.dark ? pale(ink, true, 0.9) : [0.93, 0.94, 0.94];
  const wide = Math.PI * 0.86 * clamp(open, 0, 1);
  const skin = (l: Look) => l.color ?? (theme.dark ? onDark(materials[l.material ?? "steel"].color) : materials[l.material ?? "steel"].color);
  const put = (geo: G.Geo, m: M4, l: Look = {}, edge = 0) => {
    const mat = materials[l.material ?? "steel"];
    const a = solid * (l.alpha ?? 1);
    if (a > 0.004) kit.put(geo, mul(base, m), a, edge, mat, skin(l), l.see ?? a < solid * 0.6);
  };
  /** A line of the flat view */
  const line = (pts: readonly P2[], w = 2.25, tone: Tone = "ink", a = 1, z = 0.05) => {
    if (drawn * a > 0.004) trace(pts.flatMap((q) => [q[0], q[1], z * S]), drawn * a, w, tone);
  };
  /** A filled shape of the flat view. It is kept, so give it corners that do not move */
  const area = (pts: P2[], color: RGB, a = 1, z = 0) => {
    if (drawn * a > 0.004) kit.put(G.extrude(pts, [], 0.004 * S), mul(base, move(0, 0, z * S)), drawn * a, 0, flatly(color), color, a < 0.95);
  };
  /** A rectangle that may change its size: middle, width and height */
  const slab = (x: number, y: number, w: number, h: number, color: RGB, a = 1, z = 0.01) => {
    if (drawn * a > 0.004 && w > 1e-6 && h > 1e-6) kit.put(G.box(), mul(base, scaled(move(x, y, z * S), w, h, 0.004 * S)), drawn * a, 0, flatly(color), color, a < 0.95);
  };
  const spot = (x: number, y: number, r: number, color: RGB, a = 1, z = 0.045) => {
    if (drawn * a > 0.004 && r > 1e-6) kit.put(G.rod(sides(12, 20)), mul(base, along([x, y, z * S], [0, 0, 1], 1, [2 * r, 0.004 * S, 2 * r])), drawn * a, 0, flatly(color), color, a < 0.95);
  };
  const rod = (a: V3, b: V3, r: number, l: Look = {}) => {
    const d = sub(b, a);
    const h = len(d);
    if (h > 1e-6 && r > 1e-6) put(G.rod(sides(12, r > S * 0.06 ? 40 : 18)), along(a.map((v, i) => (v + b[i]) / 2) as V3, d, 1, [2 * r, h, 2 * r]), l, Math.min(r, h) * 0.08);
  };
  const box = (c: V3, s: V3, l: Look = {}, turn?: M4) => {
    if (Math.min(...s) > 1e-6) put(G.box(), scaled(turn ? mul(move(...c), turn) : move(...c), ...s), l, Math.min(...s) * 0.12);
  };
  const ball = (c: V3, r: number, color: RGB, a = 1) => {
    if (r > 1e-6 && solid * a > 0.004) kit.put(G.ball(sides(8, 16)), mul(base, scaled(move(...c), 2 * r, 2 * r, 2 * r)), solid * a, 0, painted, color);
  };
  /** Something small in both looks. In the flat view its depth does not count. */
  const bead = (x: number, y: number, z: number, r: number, color: RGB, a = 1, layer = 0.045) => {
    spot(x, y, r, color, a, layer);
    ball([x, y, z], r, color, a);
  };
  /** A closed or open body from its inner outline. In the round the front is off as far as `open` says, and the edges of the cut are copper. */
  const body = (inner: P2[], o: { thick?: number; look?: Look; fill?: RGB | null; x?: number; w?: number } = {}) => {
    const { thick = 0.022 * S, look = {}, fill = page, x = 0, w = 2.25 } = o;
    const shut = inner.at(-1)![0] < 1e-9;
    if (drawn > 0.004) {
      const ring: P2[] = [...inner.map(([r, y]): P2 => [x + r, y]), ...[...inner].reverse().map(([r, y]): P2 => [x - r, y])].filter((q, k, all) => !k || Math.hypot(q[0] - all[k - 1][0], q[1] - all[k - 1][1]) > 1e-9);
      if (fill) area(Math.hypot(ring[0][0] - ring.at(-1)![0], ring[0][1] - ring.at(-1)![1]) < 1e-9 ? ring.slice(0, -1) : ring, fill);
      // An open vessel has no line over its mouth
      const right = inner.map(([r, y]): P2 => [x + r, y]);
      const left = inner.map(([r, y]): P2 => [x - r, y]).reverse();
      line(shut ? [...right, ...left, right[0]] : [...left, ...right.slice(inner[0][0] < 1e-9 ? 1 : 0)], w);
    }
    if (solid > 0.004) {
      const outer = grown(inner, thick);
      const wall: P2[] = [...inner, ...outer.reverse(), inner[0]];
      const from = wide / 2;
      const m = move(x, 0, 0);
      put(G.lathe(wall, from, Math.PI * 2 - wide, sides(20, 48)), m, look);
      if (wide > 0.05) for (const a of [from, -from]) {
        // The section of the wall, a little in front of it
        const cap = G.extrude(wall.slice(0, -1), [], 0.012 * S);
        put(cap, mul(m, Float64Array.of(Math.sin(a), 0, Math.cos(a), 0, 0, 1, 0, 0, -Math.cos(a), 0, Math.sin(a), 0, 0, 0, 0, 1)), { material: "copper", color: theme.tones.accent });
      }
    }
  };
  /** Liquid in an outline up to a height. `home` keeps the shape until the level moves. */
  const pool = (inner: readonly P2[], y: number, color: RGB, home: object, o: { x?: number; tone?: Tone; alpha?: number; gap?: number; dip?: number } = {}) => {
    const { x = 0, tone = "cold", alpha = 0.55, gap = 0.014 * S, dip = 0 } = o;
    const top = inner.at(-1)![1];
    const h = Math.min(y, top);
    if (!(h > inner[0][1] + 1e-4 * S)) return;
    const r = Math.max(1e-4, radiusAt(inner, h) - gap);
    if (drawn > 0.004) {
      const geo = held(home, "flat", h, inner, () => strip(inner, h, gap));
      kit.put(geo, mul(base, move(x, 0, 0.012 * S)), drawn, 0, flatly(color), color);
      line(dip > 0 ? Array.from({ length: 17 }, (_, k): P2 => [x + r * (k / 8 - 1), h - dip * Math.exp(-((k / 8 - 1) ** 2) * 8)]) : [[x - r, h], [x + r, h]], 1.75, tone, 0.9, 0.03);
    }
    if (solid > 0.004) {
      const seg = sides(16, 36);
      const a = solid * alpha;
      const geo = held(home, `turned${seg}`, h, inner, () => turned(inner, h, gap, seg));
      kit.put(geo, mul(base, move(x, 0)), a, 0, materials.water, color, true);
      kit.put(G.rod(seg), mul(base, along([x, h - 0.002 * S, 0], [0, 1, 0], 1, [2 * r, 0.004 * S, 2 * r])), Math.min(1, a * 1.25), 0, materials.water, color, true);
    }
  };
  /** Dots whose counts show the shares of a mixture. `where` gives a place in the vessel for three numbers from 0 to 1 and the number of the dot; null leaves it out. */
  const dots = (mix: readonly Share[] | undefined, n: number, r: number, where: (u: number, v: number, w: number, k: number) => V3 | null, e: Env, prepare?: (u: number, v: number, k: number) => void) => {
    if (!mix?.length) return;
    let now = prepare ? [] : sharesOf(mix, e);
    for (let k = 0; k < n; k++) {
      const [u, v, w] = [frac(k * 0.61803398875 + 0.17), rand(k, 7), rand(k, 13)];
      if (prepare) {
        prepare(u, v, k);
        now = sharesOf(mix, e);
      }
      // Every dot has a rank of its own, spread evenly, so a share of 0.3 is 30 % of the dots
      const rank = frac(k * 0.7548776662 + 0.5 / n);
      let low = 0;
      for (let i = 0; i < mix.length; i++) {
        const high = low + now[i];
        if (rank >= low && rank < high) {
          const at = where(u, v, w, k);
          if (at) bead(at[0], at[1], at[2] * (1 - flat), r * clamp((high - rank) * n + 0.4, 0, 1), theme.tones[mix[i].tone]);
          break;
        }
        low = high;
      }
    }
  };
  /** A plus or a minus on something round, in the colour of the page */
  const sign = (x: number, y: number, z: number, r: number, plus: boolean, a = 1) => {
    const q = z * (1 - flat) + r * 1.05 * (1 - flat) + 0.06 * S * flat;
    const alpha = kit.alpha * a;
    if (alpha < 0.004) return;
    const c: RGB = theme.dark ? [0.01, 0.01, 0.01] : [1, 1, 1];
    const w = clamp((r / kit.u) * 1.7, 1, 3);
    const one = (p: number[]) => (kit.stroke ? kit.stroke(p, alpha, w, "ink", false, c) : trace(p, alpha, w, "ink"));
    one([x - r * 0.58, y, q, x + r * 0.58, y, q]);
    if (plus) one([x, y - r * 0.58, q, x, y + r * 0.58, q]);
  };
  /** A frame in the drawing with a size, for a shape of your own */
  const on = (m: M4, x: number, y: number, z: number, lift: number): M4 => {
    const w = scaled(m, x, y, z);
    w[14] += lift;
    return mul(base, w);
  };
  return { on, S, solid, drawn, flat, theme, sides, page, metal, open: wide, put, line, area, slab, spot, rod, box, ball, bead, body, pool, dots, sign };
}
type Held = Record<string, { h: number; of: readonly P2[]; geo: G.Geo; home: object } | undefined>;
/** One shape for each vessel, made again only when its level has moved. */
function held(home: object, key: string, h: number, of: readonly P2[], make: () => G.Geo): G.Geo {
  const all = home as Held;
  const old = all[key];
  if (old && old.h === h && old.of.length === of.length && old.of.every((q, k) => q[0] === of[k][0] && q[1] === of[k][1])) return old.geo;
  const geo = make();
  geo.home = old?.home ?? {};
  all[key] = { h, of, geo, home: geo.home };
  return geo;
}
/** The outline up to a height. Points above it lie at the surface, so the count never changes. */
const upTo = (p: readonly P2[], h: number, gap: number): P2[] => {
  const top = Math.max(1e-4, radiusAt(p, h) - gap);
  const low = p[0][1] + gap;
  return p.map(([r, y]): P2 => (y >= h ? [top, h] : [Math.max(0, r - gap), Math.min(h, Math.max(low, y))])).concat([[top, h]]);
};
function strip(p: readonly P2[], h: number, gap: number): G.Geo {
  const q = upTo(p, h, gap);
  const pos = new Float32Array(q.length * 6);
  q.forEach(([r, y], k) => pos.set([-r, y, 0, r, y, 0], k * 6));
  const g = G.sheet(pos, 1, q.length - 1);
  for (let k = 0; k < g.n.length; k++) g.n[k] = k % 3 === 2 ? 1 : 0;
  return g;
}
function turned(p: readonly P2[], h: number, gap: number, seg: number): G.Geo {
  const q = upTo(p, h, gap);
  const pos = new Float32Array(q.length * (seg + 1) * 3);
  let k = 0;
  for (const [r, y] of q) for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    pos[k++] = Math.sin(a) * r;
    pos[k++] = y;
    pos[k++] = Math.cos(a) * r;
  }
  return G.sheet(pos, seg, q.length - 1);
}

// ------------------------------------------------------------------ words, and colours along a part

/** The value of `color` for a place in the part, as a colour. */
export function shader(n: CNode, e: Env, slot: number | undefined, tone: RGB): (px: number) => RGB {
  const { p, raw } = n;
  const g = p.color as Fn | undefined;
  if (!g) return () => tone;
  const [lo, hi] = p.range ? [(p.range as Fn[])[0](e), (p.range as Fn[])[1](e)] : [0, 1];
  const name = (raw.map as MapName | undefined) ?? "thermal";
  return (px) => {
    if (slot !== undefined) e[slot] = px;
    return [...colorAt(name, (g(e) - lo) / (hi - lo || 1))] as RGB;
  };
}
export const numOf = (e: Env) => (g: unknown, d: number): number => {
  if (!g) return d;
  const v = (g as Fn)(e);
  return Number.isFinite(v) ? v : d;
};
/** Where the name of an upright part of this half width and height stands. */
export function nameAt(raw: Props, box: readonly [x0: number, y0: number, x1: number, y1: number], gap: number, d: string): [V3, string] {
  const side = (raw.side as string | undefined) ?? d;
  const [x, y] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
  return [side === "left" ? [box[0] - gap, y, gap] : side === "right" ? [box[2] + gap, y, gap] : side === "top" ? [x, box[3] + gap, gap] : [x, box[1] - gap, gap], side];
}
