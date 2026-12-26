/**
 * Parts of an electric circuit, each between two ends. In the round they are the things on a bench;
 * in the flat view they are the symbols of IEC 60617. Both have the same place and about the same size.
 */
import type { Env, Fn } from "./expr.ts";
import { expr, f, one, place, req, SHADE, side, TONES, type Fields } from "./form.ts";
import * as G from "./geo.ts";
import { materials, onDark, painted, rgb, type RGB, type Surface, type Theme, type Tone } from "./look.ts";
import { v3 as v3At } from "./place.ts";
import type { SceneNode } from "./types.ts";
import type { CNode, End, Vocab } from "./vocab.ts";
import { along, clamp, cross, dot, len, mix, mul, scaled, sub, unit, type M4, type V3 } from "./math.ts";

export const PARTS = new Set(["wire", "resistor", "capacitor", "inductor", "source", "switch", "lamp", "ground"]);

/** What the scene lends to a part. */
export type Kit = {
  e: Env; m: M4; theme: Theme;
  /** Alpha of the part, and how much of it is a symbol: 0 in the round, 1 flat */
  alpha: number; flat: number;
  /** A hundredth of the picture, for sizes that are not given */
  u: number;
  sides: (few: number, many: number) => number;
  put: (geo: G.Geo, m: M4, alpha: number, edge: number, s: Surface, color: RGB, see?: boolean) => void;
  line: (pts: number[], alpha: number, w: number, tone: Tone) => void;
  words: (at: V3, side: string) => void;
  /** The value that `color` gives, as a colour */
  shade?: RGB;
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;
type Skin = Surface & { color: RGB; alpha?: number };

const plain = (color: string, rough: number, metal = 0): Skin => ({ color: rgb(color), rough, metal, glow: 0 });
const CERAMIC = plain("#d8c3a0", 0.5);
const PAINTED = plain("#f1f1ed", 0.5);
const WARM = rgb("#ffc21a");
/** The colour code of resistors, for 0 to 9, then gold and silver. */
const CODE = ["#1d1d1d", "#6b3a1e", "#c2281d", "#e2711d", "#e8c51f", "#2f8a4c", "#2458b8", "#7a4aa8", "#8b8f91", "#f4f4f0", "#c29a3a", "#b9bdbd"].map((c) => plain(c, 0.45));
/** Two digits, the power of ten and the tolerance, as numbers in the table above. */
export function bandsOf(ohms: number): number[] {
  if (!(ohms > 0) || !Number.isFinite(ohms)) return [];
  let p = Math.floor(Math.log10(ohms) + 1e-9) - 1;
  let d = Math.round(ohms / 10 ** p);
  if (d === 100) [d, p] = [10, p + 1];
  if (p < -2 || p > 9) return [];
  return [Math.floor(d / 10), d % 10, p < 0 ? 9 - p : p, 10];
}

/** The way through points with right angles: along x first, then y, then z. */
export function route(points: readonly V3[]): V3[] {
  const out: V3[] = [];
  const add = (q: V3) => {
    const [a, b] = [out.at(-2), out.at(-1)];
    if (b && len(sub(q, b)) < 1e-9) return;
    // A point on a straight piece is not a corner
    if (a && b && dot(unit(sub(b, a)), unit(sub(q, b))) > 1 - 1e-9) out.pop();
    out.push(q);
  };
  points.forEach((q, k) => {
    if (k) for (const i of [0, 1]) {
      const b = out.at(-1)!;
      add(b.map((v, j) => (j <= i ? q[j] : v)) as V3);
    }
    add(q);
  });
  return out;
}
/** The same way with round bends, as a stiff wire has. */
export function bent(p: readonly V3[], r: number, n: number): V3[] {
  const out: V3[] = [p[0]];
  for (let k = 1; k + 1 < p.length; k++) {
    const [a, b] = [sub(p[k - 1], p[k]), sub(p[k + 1], p[k])];
    const s = Math.min(r, len(a) / 2, len(b) / 2);
    const [u, v] = [unit(a), unit(b)];
    for (let i = 0; i <= n; i++) {
      const q = (i / n) * (Math.PI / 2);
      out.push(p[k].map((x, j) => x + u[j] * s * (1 - Math.sin(q)) + v[j] * s * (1 - Math.cos(q))) as V3);
    }
  }
  return [...out, p.at(-1)!];
}

export function drawPart(type: string, p: Props, raw: Props, kit: Kit): void {
  const { e, theme, u, sides, flat } = kit;
  const num = (f: Fn | undefined, d: number) => (f ? f(e) : d);
  const v3 = (f: Fn[]) => f.map((g) => g(e)) as V3;
  const [solid, drawn] = [kit.alpha * (1 - flat), kit.alpha * flat];
  const tone = (raw.tone as Tone | undefined) ?? "ink";
  const lead = u * 0.42;

  if (type === "wire") {
    const way = route((p.points as Fn[][]).map(v3));
    if (way.length < 2 || !way.flat().every(Number.isFinite)) return;
    const r = num(p.r, lead);
    const mat = materials[(raw.material as keyof typeof materials) ?? "steel"];
    if (solid > 0 && r > 0) {
      const path = bent(way, r * 5, sides(2, 6));
      const key = `wire${sides(6, 14)},${r.toFixed(4)}|${path.map((q) => q.map((x) => x.toFixed(4)).join()).join(";")}`;
      kit.put(G.shape(key, () => G.wire(path, sides(6, 14), r, false)), kit.m, solid * mat.alpha, 0, mat, raw.tone ? theme.tones[tone] : theme.dark ? onDark(mat.color) : mat.color);
    }
    kit.line(way.flat(), drawn, 2, tone);
    for (const [q, end] of [[way[0], "start"], [way.at(-1)!, "end"]] as const) if (raw.dots === end || raw.dots === "both") {
      const s = 2 * u * 0.75;
      kit.put(G.ball(sides(10, 20)), scaled(mul(kit.m, at(q)), s, s, s), kit.alpha, 0, { ...painted, glow: 0.3 + 0.7 * kit.flat }, theme.tones[tone]);
    }
    return kit.words(way[way.length >> 1], "right");
  }

  // The frame of the part: x runs from one end to the other, z towards the reader
  const [from, to] = [v3(p.from), v3(p.to)];
  const d = sub(to, from);
  const L = len(d);
  if (!(L > 1e-6)) return;
  const x = unit(d);
  const up: V3 = Math.abs(x[2]) > 0.99 ? [1, 0, 0] : [0, 0, 1];
  const z = unit(up.map((v, i) => v - x[i] * dot(up, x)) as V3);
  const y = cross(z, x);
  const mid = from.map((v, i) => (v + to[i]) / 2) as V3;
  const T = mul(kit.m, Float64Array.of(...x, 0, ...y, 0, ...z, 0, ...mid, 1));
  const E = L / 2;

  const skin = (s: Skin): RGB => (theme.dark ? onDark(s.color) : s.color);
  const put = (geo: G.Geo, m: M4, s: Skin, edge = 0, color = skin(s), a = solid) => a > 0 && kit.put(geo, mul(T, m), a * (s.alpha ?? 1), edge, s, color, (s.alpha ?? 1) < 0.5);
  /** Something round along the part, or along another direction */
  const rod = (a: V3, b: V3, r: number, s: Skin, color?: RGB, few = 0.08) => {
    const q = sub(b, a);
    const h = len(q);
    if (h > 1e-6) put(G.rod(sides(12, r > u ? 40 : 18)), along(a.map((v, i) => (v + b[i]) / 2) as V3, q, 1, [2 * r, h, 2 * r]), s, Math.min(r, h) * few, color);
  };
  const box = (c: V3, s: V3, k: Skin, color?: RGB) => put(G.box(), scaled(at(c), ...s), k, Math.min(...s) * 0.16, color);
  const ball = (c: V3, r: number, s: Skin, color?: RGB, a = solid) => put(G.ball(sides(10, r > u ? 40 : 14)), scaled(at(c), 2 * r, 2 * r, 2 * r), s, 0, color, a);
  const pipe = (pts: V3[], r: number, s: Skin, color?: RGB) => {
    const key = `part${sides(5, 8)},${r.toFixed(4)}|${pts.map((q) => q.map((v) => v.toFixed(4)).join()).join(";")}`;
    put(G.shape(key, () => G.wire(pts, sides(5, 8), r, false)), at([0, 0, 0]), s, 0, color);
  };
  /** Bare wire from an end to the body */
  const leads = (a: number, b = a) => {
    rod([-E, 0, 0], [-a, 0, 0], lead, materials.steel);
    rod([b, 0, 0], [E, 0, 0], lead, materials.steel);
    draw([[-E, 0], [-a, 0]]);
    draw([[b, 0], [E, 0]]);
  };
  const draw = (pts: [number, number][], w = 2, t = tone) => drawn > 0 && kit.line(pts.flatMap(([a, b]) => mid.map((v, i) => v + x[i] * a + y[i] * b)), drawn, w, t);
  const arc = (cx: number, cy: number, r: number, a: number, b: number, n = sides(20, 48)): [number, number][] =>
    Array.from({ length: n + 1 }, (_, k) => [cx + Math.cos(a + ((b - a) * k) / n) * r, cy + Math.sin(a + ((b - a) * k) / n) * r]);
  /** A sign that stays upright, whichever way the part runs */
  const sign = (cx: number, cy: number, r: number, plus: boolean, t = tone, w = 1.75) => {
    const s = (i: number): [number, number][] => [-1, 1].map((k) => [cx + x[i] * r * k, cy + y[i] * r * k]);
    draw(s(0), w, t);
    if (plus) draw(s(1), w, t);
  };
  /** Words above a part that lies, and beside one that stands */
  const name = (half: number) => {
    const side = (raw.side as string) ?? (Math.abs(x[1]) > 0.7 ? "right" : "top");
    const out = { left: [-1, 0], right: [1, 0], top: [0, 1], bottom: [0, -1] }[side] ?? [0, 0];
    kit.words([mid[0] + out[0] * half, mid[1] + out[1] * half, mid[2]], side);
  };
  const fill = (a: number, b: number, color: RGB, alpha: number, disc = false) =>
    disc ? put(G.rod(sides(24, 48)), along([0, 0, -a * 0.02], [0, 0, 1], 1, [2 * a, a * 0.02, 2 * a]), { ...painted, glow: 1, color }, 0, color, drawn * alpha)
      : put(G.box(), scaled(at([0, 0, -b * 0.02]), a, b, b * 0.02), { ...painted, glow: 1, color }, 0, color, drawn * alpha);

  switch (type) {
    case "resistor": {
      const w = num(p.size, u * 6.5);
      const h = Math.min(L * 0.4, w * 1.5);
      const r = w / 2;
      const s = Math.min(w, h);
      // Thicker over the caps at both ends
      const half: [number, number][] = [[0, h], [r * 0.6, h], [r * 0.86, h - s * 0.05], [r * 0.98, h - s * 0.15], [r, h - s * 0.26], [r, h - s * 0.42], [r * 0.95, h - s * 0.52], [r * 0.86, h - s * 0.62]];
      put(G.lathe([...half.map(([a, b]): [number, number] => [a, -b]), ...half.reverse()], 0, Math.PI * 2, sides(16, 48)), along([0, 0, 0], [1, 0, 0], 1, [1, 1, 1]), CERAMIC, 0, kit.shade);
      if (p.value) bandsOf(num(p.value, 0)).forEach((c, k) => {
        const [c0, q] = [[-h + s * 0.34, -h * 0.28, h * 0.04, h - s * 0.34][k], k === 0 || k === 3 ? r * 1.015 : r * 0.875];
        rod([c0 - s * 0.07, 0, 0], [c0 + s * 0.07, 0, 0], q, CODE[c], undefined, 0.02);
      });
      leads(h * 0.98);
      if (kit.shade) fill(2 * h, w, kit.shade, 1);
      draw([[-h, -r], [h, -r], [h, r], [-h, r], [-h, -r]]);
      return name(r);
    }
    case "capacitor": {
      const w = num(p.size, u * 15);
      const g = Math.min(num(p.gap, w * 0.3), L * 0.8) / 2;
      const t = w * 0.05;
      for (const s of [-1, 1]) {
        box([s * (g + t / 2), 0, 0], [t, w, w], materials.aluminium);
        rod([s * (g + t), 0, 0], [s * (g + t * 2.4), 0, 0], w * 0.07, materials.brass);
      }
      leads(g + t, g + t);
      const full = clamp(num(p.charge, 0), -1, 1);
      if (full) {
        // They sit on the inner faces, spread evenly at any number
        const [n, r] = [6, w * 0.038];
        for (let k = 0; k < n * n; k++) {
          const size = r * clamp(Math.abs(full) * n * n - k, 0, 1);
          if (size < r * 0.05) break;
          const q = (k * 13 + 14) % (n * n);
          const c = [q % n, Math.floor(q / n)].map((v) => ((v + 0.5) / n - 0.5) * w * 0.96);
          for (const s of [-1, 1]) ball([s * (g - r * 0.7), c[0], c[1]], size, { ...painted, color: WARM }, theme.tones[s * full < 0 ? "hot" : "cold"]);
        }
        for (let k = 0; k < 7; k++) {
          const size = clamp(Math.abs(full) * 7 - k, 0, 1);
          if (size < 0.05) break;
          const c = [0, 2, -2, 1, -1, 3, -3][k] * w * 0.135;
          for (const s of [-1, 1]) sign(s * (g - w * 0.065), c, w * 0.036 * size, s * full < 0, s * full < 0 ? "hot" : "cold", 2);
        }
      }
      for (const s of [-1, 1]) draw([[s * g, -w / 2], [s * g, w / 2]], 3.5);
      if (g + t > g) draw([[-g - t, 0], [-g, 0]]), draw([[g, 0], [g + t, 0]]);
      return name(w / 2);
    }
    case "inductor": {
      const w = num(p.size, u * 7);
      const h = Math.min(L * 0.42, w * 1.6);
      put(G.coil((raw.turns as number) ?? 9, sides(4, 9), sides(10, 28)), along([0, 0, 0], [1, 0, 0], 1, [w, 2 * h, w]), materials.copper, w * 0.055, kit.shade);
      rod([-h * 0.92, 0, 0], [h * 0.92, 0, 0], w * 0.36, materials.graphite);
      leads(h * 0.98);
      const r = h / 4;
      draw([0, 1, 2, 3].flatMap((k) => arc(-h + r * (2 * k + 1), 0, r, Math.PI, 0, sides(8, 18))));
      return name(w / 2);
    }
    case "source": {
      const kind = (raw.kind as string) ?? "battery";
      const w = num(p.size, u * (kind === "battery" ? 9 : 11));
      const r = w / 2;
      if (kind === "battery") {
        const h = Math.min(L * 0.42, w * 1.25);
        rod([-h, 0, 0], [-h + w * 0.05, 0, 0], r * 0.8, materials.steel);
        rod([-h + w * 0.04, 0, 0], [h * 0.42, 0, 0], r, materials.graphite);
        rod([h * 0.42, 0, 0], [h - w * 0.13, 0, 0], r, materials.brass);
        rod([h - w * 0.14, 0, 0], [h, 0, 0], r * 0.36, materials.steel);
        // Painted on the side that faces the reader
        const [s, b] = [w * 0.24, w * 0.055];
        for (const [c, i] of [[h * 0.18, 0], [h * 0.18, 1], [-h * 0.72, 0]] as const) {
          const q: V3 = [Math.abs(x[i]) * s + Math.abs(y[i]) * b, Math.abs(x[i]) * b + Math.abs(y[i]) * s, w * 0.03];
          box([c, 0, r], q, PAINTED);
        }
        leads(h, h);
        const g = w * 0.13;
        draw([[-h, 0], [-g, 0]]);
        draw([[g, 0], [h, 0]]);
        draw([[-g, -w * 0.32], [-g, w * 0.32]], 5);
        draw([[g, -w * 0.6], [g, w * 0.6]]);
        // The plus stands on the side where no words are
        const q = Math.abs(x[1]) > 0.7 ? (raw.side === "left" ? 1 : -1) * Math.sign(-y[0] || 1) * -1 : (raw.side === "bottom" ? 1 : -1) * Math.sign(y[1] || 1);
        sign(g + w * 0.26, q * w * 0.4, w * 0.11, true);
        return name(r * 1.2);
      }
      rod([0, 0, -r * 0.7], [0, 0, r * 0.7], r, materials.graphite);
      rod([0, 0, r * 0.7], [0, 0, r * 0.78], r * 0.86, PAINTED);
      const wave = Array.from({ length: 25 }, (_, k): [number, number] => [((k / 24) * 2 - 1) * r * 0.52, Math.sin((k / 24) * Math.PI * 2) * r * 0.32]);
      if (kind === "ac") pipe(wave.map(([a, b]) => [a, b, r * 0.8]), w * 0.025, materials.graphite);
      else for (const [c, s] of [[r * 0.42, [r * 0.36, r * 0.08]], [r * 0.42, [r * 0.08, r * 0.36]], [-r * 0.42, [r * 0.08, r * 0.36]]] as const) box([c, 0, r * 0.79], [s[0], s[1], r * 0.05], materials.graphite);
      leads(r);
      draw(arc(0, 0, r, 0, Math.PI * 2));
      if (kind === "ac") draw(wave);
      else {
        draw([[-r, 0], [r, 0]]);
        sign(r * 1.35, -r * 0.5, w * 0.09, true);
      }
      return name(r);
    }
    case "switch": {
      const w = num(p.size, u * 6);
      const h = Math.min(L * 0.36, w * 1.3);
      const turn = (1 - clamp(num(p.on, 0), 0, 1)) * 0.85;
      box([0, 0, -w * 0.52], [2 * h + w * 0.9, w * 0.9, w * 0.2], PAINTED);
      for (const s of [-1, 1]) {
        box([s * h, 0, -w * 0.2], [w * 0.34, w * 0.34, w * 0.5], materials.brass);
        for (const q of [-1, 1]) box([s * h, q * w * 0.11, w * 0.12], [w * 0.26, w * 0.07, w * 0.34], materials.brass);
      }
      // The blade turns in its fork, up from the base
      const tip = (s: number, lift = 0): V3 => [-h + Math.cos(turn) * s - Math.sin(turn) * lift, 0, w * 0.12 + Math.sin(turn) * s + Math.cos(turn) * lift];
      const blade = mul(at(tip(h * 1.08)), along([0, 0, 0], [Math.cos(turn), 0, Math.sin(turn)], 0, [1, 1, 1]));
      put(G.box(), scaled(blade, 2.3 * h, w * 0.1, w * 0.2), materials.copper, w * 0.015);
      rod(tip(2.2 * h), tip(2.2 * h + w * 0.62), w * 0.13, materials.graphite, undefined, 0.5);
      leads(h + w * 0.1);
      draw([[-h - w * 0.1, 0], [-h, 0]]);
      draw([[h, 0], [h + w * 0.1, 0]]);
      const a = turn * 0.62;
      draw([[-h, 0], [-h + Math.cos(a) * 2 * h, Math.sin(a) * 2 * h]], 2.5);
      for (const s of [-1, 1]) ball([s * h, 0, 0], u * 0.6, { ...painted, glow: 1, color: WARM }, theme.tones[tone], drawn);
      return name(w * 0.62);
    }
    case "lamp": {
      const w = num(p.size, u * 9);
      const r = Math.min(w / 2, L * 0.4);
      const lit = clamp(num(p.light, 0), 0, 1);
      for (const s of [-1, 1]) {
        rod([s * r * 0.86, 0, 0], [s * r * 1.32, 0, 0], r * 0.36, materials.brass);
        rod([s * r * 0.45, 0, 0], [s * r * 0.9, 0, 0], r * 0.035, materials.steel);
      }
      const hot = [0, 1, 2].map((i) => mix(0.18, WARM[i] * 1.15, lit)) as RGB;
      put(G.coil(7, sides(4, 6), sides(8, 16)), along([0, 0, 0], [1, 0, 0], 1, [r * 0.3, r * 0.92, r * 0.3]), { rough: 0.4, metal: 0.4 * (1 - lit), glow: lit, color: hot }, r * 0.035, hot);
      if (lit > 0.01) for (const [q, a] of [[0.4, 0.5], [0.66, 0.34], [0.92, 0.22]]) ball([0, 0, 0], r * q, { ...painted, glow: 1, color: WARM }, WARM, solid * lit * a);
      ball([0, 0, 0], r, materials.glass);
      leads(r * 1.3);
      if (lit > 0.01) fill(r, r, WARM, lit, true);
      draw([[-r * 1.3, 0], [-r, 0]]);
      draw([[r, 0], [r * 1.3, 0]]);
      draw(arc(0, 0, r, 0, Math.PI * 2));
      for (const s of [-1, 1]) draw([[-r * Math.SQRT1_2, -s * r * Math.SQRT1_2], [r * Math.SQRT1_2, s * r * Math.SQRT1_2]]);
      return name(r);
    }
    case "ground": {
      const w = num(p.size, u * 6);
      const s = Math.min(w, L) * 0.55;
      rod([-E, 0, 0], [E - s, 0, 0], lead, materials.steel);
      rod([E - s - w * 0.06, 0, 0], [E - s + w * 0.06, 0, 0], w * 0.42, materials.brass);
      put(G.cone(sides(12, 28)), along([E - s, 0, 0], [1, 0, 0], 1, [w * 0.3, s, w * 0.3]), materials.steel);
      const g = Math.min(w, L) * 0.17;
      draw([[-E, 0], [E - 2 * g, 0]]);
      [1, 0.62, 0.26].forEach((k, i) => draw([[E - (2 - i) * g, (-w / 2) * k], [E - (2 - i) * g, (w / 2) * k]]));
      return name(w / 2);
    }
  }
}
const at = (q: V3): M4 => Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...q, 1);

// ------------------------------------------------------------------ the vocabulary

/** An end of a part, with the way out along the part. */
export function leadOf(n: CNode, port: string | undefined, e: Env): End | undefined {
  const { from, to } = n.p;
  if (!from || !to || (port !== "from" && port !== "to")) return undefined;
  const [a, b] = port === "from" ? [v3At(from, e), v3At(to, e)] : [v3At(to, e), v3At(from, e)];
  return { at: a, out: unit(sub(a, b)), loose: true };
}
/**
 * Places for parts with two ends, as the wires between them say. The first source stands on the left.
 * From its plus end the circuit runs along the top, and what leads back to its minus end stands between
 * top and bottom. One plain loop goes round a rectangle. `loose` are parts that no wire reaches.
 */
export function circuitPlaces(parts: Record<string, SceneNode>, links: readonly { from: string; to: string }[], size?: readonly number[]): { spots: Record<string, { from: V3; to: V3 }>; loose: string[] } {
  const net = new Map<string, string>();
  const find = (q: string): string => (net.has(q) ? find(net.get(q)!) : q);
  const touched = new Set(links.flatMap((l) => [l.from, l.to]));
  for (const l of links) if (find(l.from) !== find(l.to)) net.set(find(l.from), find(l.to));
  const ids = Object.keys(parts);
  const loose = ids.filter((id) => !touched.has(`${id}.from`) && !touched.has(`${id}.to`));
  const ends = (id: string): [string, string] => [find(`${id}.from`), find(`${id}.to`)];
  const left = new Set(ids.filter((id) => parts[id].type !== "ground" && !loose.includes(id)));
  const ring = ringOf([...left], parts, ends);
  if (ring) {
    const [first, ...rest] = ring;
    const top = Math.ceil((rest.length - 1) / 2);
    const [w, h] = size ?? [Math.max(1, top) * 1.6 + 0.8, clamp(top + 1, 1.9, 2.6)];
    const long = Math.min((w / Math.max(1, top)) * 0.62, h * 0.55);
    const spots: Record<string, { from: V3; to: V3 }> = {};
    const put = ([id, turned]: Ringed, x: number, y: number, dx: number, dy: number) => {
      const s = (turned ? -1 : 1) * long / 2;
      spots[id] = { from: [x - dx * s, y - dy * s, 0], to: [x + dx * s, y + dy * s, 0] };
    };
    put(first, -w / 2, 0, 0, 1);
    // Clockwise: the top, the right side, and back along the bottom
    rest.slice(0, top).forEach((q, k) => put(q, w * ((k + 0.5) / top - 0.5), h / 2, 1, 0));
    if (rest.length) put(rest[top], w / 2, 0, 0, -1);
    const low = rest.slice(top + 1);
    low.forEach((q, k) => put(q, w * (0.5 - (k + 0.5) / low.length), -h / 2, -1, 0));
    earth(spots, () => [-w / 2, (low.length ? -h : -long) / 2 - long * 0.35], long);
    return { spots, loose };
  }
  /** Earth hangs below the net that it belongs to */
  function earth(spots: Record<string, { from: V3; to: V3 }>, at: (net: string) => [number, number], long: number) {
    for (const id of ids) if (parts[id].type === "ground" && !loose.includes(id)) {
      const [x, y] = at(ends(id)[0]);
      spots[id] = { from: [x, y, 0], to: [x, y - long * 0.12, 0] };
    }
  }
  // In units of the length of one part
  const [step, beside, lift] = [1.7, 1.35, 0.95];
  type Part = { id: string; x: number; y?: number; up: boolean };
  const lay: Part[] = [];
  const where = new Map<string, { x: number; low: boolean }>();
  let edge = 0;
  while (left.size) {
    const head = [...left].find((id) => parts[id].type === "source") ?? [...left][0];
    left.delete(head);
    const [minus, plus] = ends(head);
    lay.push({ id: head, x: edge, up: true });
    where.set(minus, { x: edge, low: true });
    // The other nets in the order in which the current meets them
    const nets = [plus];
    for (let k = 0; k < nets.length; k++) for (const id of left) {
      const [a, b] = ends(id);
      const next = a === nets[k] ? b : b === nets[k] ? a : undefined;
      if (next !== undefined && next !== minus && !nets.includes(next)) nets.push(next);
    }
    /** Where each net starts and ends along the top, and how many parts lie above each stretch */
    const span: [number, number][] = [];
    const high: number[] = [];
    nets.forEach((n, k) => {
      const x = k ? span[k - 1][1] + step : edge;
      const down = [...left].filter((id) => ends(id).includes(n) && ends(id).includes(minus));
      down.forEach((id, i) => {
        left.delete(id);
        lay.push({ id, x: x + (k ? i : i + 1) * beside, up: ends(id)[0] === minus });
      });
      span.push([x, x + Math.max(0, down.length - (k ? 1 : 0)) * beside]);
      where.set(n, { x, low: false });
    });
    const across = [...left].map((id) => ({ id, at: ends(id).map((n) => nets.indexOf(n)) as [number, number] })).filter((q) => q.at[0] >= 0 && q.at[1] >= 0)
      .sort((a, b) => Math.abs(a.at[0] - a.at[1]) - Math.abs(b.at[0] - b.at[1]));
    for (const { id, at } of across) {
      left.delete(id);
      const [a, b] = [Math.min(...at), Math.max(...at)];
      const gaps = Array.from({ length: Math.max(1, b - a) }, (_, i) => a + i);
      const y = Math.max(0, ...gaps.map((g) => high[g] ?? 0));
      for (const g of gaps) high[g] = y + 1;
      lay.push({ id, x: a === b ? span[a][1] + 0.5 : (span[a][1] + span[b][0]) / 2, y, up: at[0] <= at[1] });
    }
    edge = Math.max(edge, ...span.map((q) => q[1])) + step;
  }
  const wide = edge - step || 1;
  const [w, h] = size ?? [wide, clamp(wide / 2.2, 1.6, 3)];
  const k = w / wide;
  const long = Math.min(k, h * 0.66);
  const spots: Record<string, { from: V3; to: V3 }> = {};
  for (const { id, x, y, up } of lay) {
    const [cx, s] = [(x - wide / 2) * k, (up ? 1 : -1) * long / 2];
    const cy = y === undefined ? 0 : h / 2 + y * lift * long;
    spots[id] = y === undefined ? { from: [cx, -s, 0], to: [cx, s, 0] } : { from: [cx - s, cy, 0], to: [cx + s, cy, 0] };
  }
  earth(spots, (net) => {
    const q = where.get(net) ?? { x: 0, low: true };
    return [(q.x - wide / 2) * k - (q.low ? 0 : long * 0.6), -h / 2 - long * 0.2];
  }, long);
  return { spots, loose };
}
/** A part of a loop, and whether the way round enters it at `to`. */
type Ringed = [id: string, turned: boolean];
/** The parts in the order of one plain loop from the first source on, or nothing when the circuit has branches. */
function ringOf(ids: readonly string[], parts: Record<string, SceneNode>, ends: (id: string) => [string, string]): Ringed[] | undefined {
  const at = new Map<string, string[]>();
  for (const id of ids) for (const n of ends(id)) at.set(n, [...(at.get(n) ?? []), id]);
  if (ids.length < 2 || [...at.values()].some((q) => q.length !== 2 || q[0] === q[1])) return undefined;
  const first = ids.find((id) => parts[id].type === "source") ?? ids[0];
  const out: Ringed[] = [[first, false]];
  for (let net = ends(first)[1]; ; ) {
    const id = at.get(net)!.find((q) => q !== out.at(-1)![0])!;
    if (id === first) return out.length === ids.length ? out : undefined;
    const [a, b] = ends(id);
    out.push([id, b === net]);
    net = b === net ? a : b;
  }
}
const END = (which: string) => place(`${which}. Leave out both ends to have the parts placed by the wires between them`);
/** Where a new part stands before anybody has joined it to something */
export const HERE = { from: [-0.2, 0, 0], to: [0.2, 0, 0] };
export const PART: Fields = {
  from: END("One end"), to: END("Other end"),
  side: side("Where its label sits. Above a part that lies and right of one that stands, by default"),
  tone: one(TONES, "Of the label, and of the symbol in the flat view"),
  opacity: expr("0 to 1"),
};

export const circuits: Vocab = {
  name: "Circuit",
  turns: true,
  types: {
    resistor: { doc: "A resistor. The circuit parts are real things in 3d and IEC symbols in 2d.", fields: { ...PART, size: expr("Its thickness"), value: expr("Resistance in ohms. Paints the colour bands for it"), ...SHADE }, start: HERE },
    capacitor: { doc: "A capacitor with two plates.", fields: { ...PART, size: expr("Width of the plates"), gap: expr("Between the plates"), charge: expr("How full the plates are, -1 to 1. Above 0 the plate at `from` is positive") }, start: HERE },
    inductor: { doc: "A coil on an iron core.", fields: { ...PART, size: expr("Diameter of the coil"), turns: f("number", "9 by default, in 3d"), ...SHADE }, start: HERE },
    source: { doc: "A source of voltage. Its minus end is `from`, its plus end is `to`.", fields: { ...PART, size: expr("Its thickness"), kind: one(["battery", "dc", "ac"], "battery by default. dc and ac are supplies, drawn as a circle") }, start: HERE, words: "battery voltage" },
    switch: { doc: "A switch with a blade that turns.", fields: { ...PART, size: expr("Its thickness"), on: req(expr("1 closed, 0 open. The blade turns in between")) }, start: { ...HERE, on: 0 } },
    lamp: { doc: "A lamp with a filament.", fields: { ...PART, size: expr("Diameter of the glass"), light: expr("How bright it is, 0 to 1") }, start: { ...HERE, light: 1 } },
    ground: { doc: "A connection to earth. `from` is on the circuit, `to` is in the ground.", fields: { ...PART, size: expr("Its width") }, start: { from: [0, 0, 0], to: [0, -0.08, 0] } },
  },
  place: leadOf,
  draw: (n, kit) => drawPart(n.type, n.p, n.raw, kit),
};
