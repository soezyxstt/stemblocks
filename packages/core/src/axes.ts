/**
 * Axes, points read on them, and phasors. The axes carry the scale: what is `on` them is given in their
 * own coordinates, and moves, turns and shows with them.
 *
 * Three spaces meet here. Coordinates are what an author writes, such as (r, theta, phi). Values are the
 * same place along the straight axes, x, y and z. Places are in the space of the node: values times the
 * scale, along the way each axis points.
 */
import { cameraOf, poseOf } from "./camera.ts";
import type { Env, Fn } from "./expr.ts";
import { nice, said } from "./fieldmap.ts";
import { expr, f, list, node, obj, one, place, req, side, text, TONES, type Fields } from "./form.ts";
import * as G from "./geo.ts";
import { painted, type RGB, type Tone } from "./look.ts";
import { along, apply, clamp, cross, dot, invert, len, mul, scaled, sub, turn, unit, type V3 } from "./math.ts";
import { texText, unitText, type Part } from "./text.ts";
import type { StemDoc, Text } from "./types.ts";
import type { CNode, Draw, Maker, Vocab, Words } from "./vocab.ts";

const { PI } = Math;
const TAU = PI * 2;
type System = "cartesian" | "polar" | "cylindrical" | "spherical" | "complex";
const SYSTEMS = ["cartesian", "polar", "cylindrical", "spherical", "complex"] as const;
/** Coordinates that are angles */
const ANGLES: Record<System, readonly number[]> = { cartesian: [], polar: [1], cylindrical: [1], spherical: [1, 2], complex: [] };
const NAMES: Record<System, readonly string[]> = { cartesian: ["$x$", "$y$", "$z$"], polar: ["$r$"], cylindrical: ["$x$", "$y$", "$z$"], spherical: ["$x$", "$y$", "$z$"], complex: ["Re", "Im"] };
const BASIS: Record<System, readonly string[]> = {
  cartesian: ["$e_x$", "$e_y$", "$e_z$"], polar: ["$e_r$", "$e_\\theta$"], cylindrical: ["$e_r$", "$e_\\varphi$", "$e_z$"], spherical: ["$e_r$", "$e_\\theta$", "$e_\\varphi$"], complex: ["$1$", "$j$"],
};

// ------------------------------------------------------------------ coordinates

/** Coordinates as x, y and z. Angles are in radians: around from the x axis, and for a sphere first the one from the pole. */
export function toValues(system: System, [a, b, c]: V3): V3 {
  switch (system) {
    case "polar": return [a * Math.cos(b), a * Math.sin(b), 0];
    case "cylindrical": return [a * Math.cos(b), a * Math.sin(b), c];
    case "spherical": return [a * Math.sin(b) * Math.cos(c), a * Math.sin(b) * Math.sin(c), a * Math.cos(b)];
    default: return [a, b, c];
  }
}
/** The other way round. Angles around the pole run from -pi to pi. */
export function toCoords(system: System, [x, y, z]: V3): V3 {
  switch (system) {
    case "polar": return [Math.hypot(x, y), Math.atan2(y, x), 0];
    case "cylindrical": return [Math.hypot(x, y), Math.atan2(y, x), z];
    case "spherical": return [Math.hypot(x, y, z), Math.atan2(Math.hypot(x, y), z), Math.atan2(y, x)];
    default: return [x, y, z];
  }
}
/** The directions in which each coordinate grows, along x, y and z. */
export function basisAt(system: System, [, b, c]: V3): V3[] {
  if (system === "spherical") return [toValues(system, [1, b, c]), [Math.cos(b) * Math.cos(c), Math.cos(b) * Math.sin(c), -Math.sin(b)], [-Math.sin(c), Math.cos(c), 0]];
  if (system === "polar" || system === "cylindrical") return [[Math.cos(b), Math.sin(b), 0], [-Math.sin(b), Math.cos(b), 0], [0, 0, 1]];
  return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
}

type Frame = { system: System; /** How many axes are drawn */ n: number; /** Has a third direction */ solid: boolean; d: readonly V3[]; lo: V3; hi: V3; /** Where the axes cross */ c: V3; k: V3 };
const RIGHT: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** z up, x to the reader, y to the right: as in most books */
const POLE: V3[] = [[0, 0, 1], [1, 0, 0], [0, 1, 0]];
const systemOf = (raw: CNode["raw"]): System => (raw as { system?: System }).system ?? "cartesian";
const solidOf = (raw: CNode["raw"]) => ["cylindrical", "spherical"].includes(systemOf(raw)) || (systemOf(raw) === "cartesian" && (!!raw.z || raw.up !== undefined || !!raw.triad));

export function frameOf(n: CNode, e: Env): Frame {
  const { p, raw } = n;
  const system = systemOf(raw);
  const solid = solidOf(raw);
  const lo: V3 = [0, 0, 0];
  const hi: V3 = [0, 0, 0];
  if (raw.triad) hi.fill(1);
  else if (system === "cartesian") {
    [lo[0], hi[0], lo[1], hi[1], lo[2], hi[2]] = solid ? [-2, 2, -2, 2, -2, 2] : [-3, 3, -2, 2, 0, 0];
    if (p.r) for (let i = 0; i < (solid ? 3 : 2); i++) [lo[i], hi[i]] = [-(p.r as Fn)(e), (p.r as Fn)(e)];
  }
  else {
    const R = p.r ? (p.r as Fn)(e) : system === "complex" ? 1.5 : 1;
    hi.fill(R);
    if (system === "complex") lo.fill(-R);
    if (!solid) lo[2] = hi[2] = 0;
  }
  ["x", "y", "z"].forEach((a, i) => {
    if (!p[a] || raw.triad) return;
    const [u, v] = [(p[a] as Fn[])[0](e), (p[a] as Fn[])[1](e)];
    [lo[i], hi[i]] = [Math.min(u, v), Math.max(u, v)];
  });
  const c = [0, 1, 2].map((i) => (p.origin && system === "cartesian" ? (p.origin as Fn[])[i](e) : clamp(0, lo[i], hi[i]))) as V3;
  const k: V3 = [1, 1, 1];
  const span = (i: number) => hi[i] - lo[i] || 1;
  if (Array.isArray(p.size)) for (let i = 0; i < 3; i++) k[i] = i < (raw.size as unknown[]).length ? (p.size as Fn[])[i](e) / span(i) : k[0];
  else if (p.size) k.fill((p.size as Fn)(e) / Math.max(...[0, 1, 2].map((i) => hi[i] - lo[i])));
  const up = (raw.up as string | undefined) ?? (solid && system !== "cartesian" ? "z" : "y");
  return { system, n: system === "polar" ? 1 : solid ? 3 : 2, solid, d: up === "z" ? POLE : RIGHT, lo, hi, c, k };
}
/** Values as a place in the space of the axes. */
function placeAt(F: Frame, v: V3): V3 {
  const o: V3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) for (let j = 0, s = (v[i] - F.c[i]) * F.k[i]; j < 3; j++) o[j] += F.d[i][j] * s;
  return o;
}
const valueAt = (F: Frame, q: V3): V3 => F.d.map((d, i) => dot(d, q) / (F.k[i] || 1) + F.c[i]) as V3;
/** A direction given along x, y and z. */
const toward = (F: Frame, v: V3): V3 => [0, 1, 2].map((j) => F.d[0][j] * v[0] + F.d[1][j] * v[1] + F.d[2][j] * v[2]) as V3;

/** The coordinates of a point. One that stands at another node reads them there. */
function coordsOf(n: CNode, F: Frame, e: Env): V3 {
  const q = n.p.coords as Fn[] & { node?: CNode };
  const v: V3 = [q[0](e), q[1](e), q[2](e)];
  return q.node ? toCoords(F.system, valueAt(F, v)) : v;
}

// ------------------------------------------------------------------ phasors

const MOST = 24;
/** A phasor as [real, imaginary], without the turn of its axes. */
export function phasorOf(n: CNode, e: Env): [number, number] {
  const { p, raw, all } = n;
  const of = (id: unknown) => phasorOf(all.get(String(id))!, e);
  if (p.polar) {
    const [r, a] = [(p.polar as Fn[])[0](e), (p.polar as Fn[])[1](e)];
    return [r * Math.cos(a), r * Math.sin(a)];
  }
  if (raw.sum) return (raw.sum as string[]).reduce<[number, number]>((s, id) => ((q) => [s[0] + q[0], s[1] + q[1]] as [number, number])(of(id)), [0, 0]);
  if (raw.product) return (raw.product as string[]).reduce<[number, number]>((s, id) => ((q) => [s[0] * q[0] - s[1] * q[1], s[0] * q[1] + s[1] * q[0]] as [number, number])(of(id)), [1, 0]);
  if (raw.conjugate) return ((q) => [q[0], -q[1]] as [number, number])(of(raw.conjugate));
  if (raw.root) {
    const [x, y] = of(raw.root);
    const m = rootsOf(n, e);
    const [r, a] = [Math.hypot(x, y) ** (1 / m), Math.atan2(y, x) / m];
    return [r * Math.cos(a), r * Math.sin(a)];
  }
  const q = p.coords as Fn[] | undefined;
  return q ? [q[0](e), q[1](e)] : [0, 0];
}
const rootsOf = (n: CNode, e: Env) => clamp(Math.round(n.p.n ? (n.p.n as Fn)(e) : 2), 1, MOST) || 1;
const turned = ([x, y]: readonly number[], a: number): V3 => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), 0];
const turnOf = (n: CNode, e: Env) => (n.parent?.p.turn ? (n.parent.p.turn as Fn)(e) : 0);
/** Where a phasor starts and ends, in values. */
function spanOf(n: CNode, e: Env, a = turnOf(n, e)): { from: V3; to: V3 } {
  const from: V3 = n.raw.after ? spanOf(n.all.get(String(n.raw.after))!, e, a).to : [0, 0, 0];
  const v = turned(phasorOf(n, e), a);
  return { from, to: [from[0] + v[0], from[1] + v[1], 0] };
}
const NAMED = ["sum", "product"] as const;
const ALONE = ["conjugate", "root", "after", "arcFrom"] as const;
const namesOf = (raw: Record<string, unknown>): string[] => [...NAMED.flatMap((k) => (Array.isArray(raw[k]) ? (raw[k] as unknown[]).map(String) : [])), ...ALONE.flatMap((k) => (raw[k] === undefined ? [] : [String(raw[k])]))];
/** Whether a phasor needs itself, by way of others. */
function loops(doc: StemDoc, id: string): boolean {
  const seen = new Set<string>();
  const go = (at: string): boolean => namesOf(doc.nodes[at] ?? {}).some((n) => n === id || (!seen.has(n) && (seen.add(n), go(n))));
  return go(id);
}

// ------------------------------------------------------------------ words beside things

type Eye = { right: V3; up: V3; dir: V3 };
const eyesOf = (doc: StemDoc): [Eye, Eye] => [cameraOf(poseOf(doc.view, doc.view?.mode === "iso" ? "iso" : "3d"), 1), cameraOf(poseOf(doc.view, "2d"), 1)];
/** The size of words in the picture, in scene units: half the width and half the height. */
const letter = (kit: Draw) => (kit.small ? 2.06 : 1.17) * kit.u;
const row = (kit: Draw) => (kit.small ? 4.7 : 2.8) * kit.u;
const wordsOf = (w: Words | undefined, kit: Draw): readonly Part[] => (w ? (w[""] ?? w[kit.locale] ?? w.en ?? Object.values(w)[0]) : []);
const counted = new WeakMap<readonly Part[], number>();
const lettersIn = (ps: readonly Part[]): number => {
  let n = counted.get(ps);
  if (n === undefined) counted.set(ps, (n = countOf(ps)));
  return n;
};
const countOf = (ps: readonly Part[]) => ps.reduce((s, q) => s + (q.t === "value" ? 5 + (q.unit?.length ?? 0) : q.t === "tex" ? texText(q.s).replace(/[_^()]/g, "").length : q.s.length), 0);
/** Phasors that turn would run over the numbers, so these are left out there. */
const numbered = (raw: CNode["raw"]) => (raw.numbers as boolean | undefined) ?? raw.turn === undefined;
class Pen {
  readonly kit: Draw;
  readonly eye: Eye;
  private back?: ReturnType<typeof invert>;
  constructor(n: CNode, kit: Draw) {
    this.kit = kit;
    this.eye = (n.p.eyes as [Eye, Eye])[kit.flat >= 0.5 ? 1 : 0];
  }
  /** A direction as the reader sees it from where the block opens: right, up, and how much of it shows. */
  seen(d: V3): V3 {
    const g = unit(turn(this.kit.m, ...d));
    return [dot(g, this.eye.right), dot(g, this.eye.up), dot(g, this.eye.dir)];
  }
  /** A direction in the picture that keeps away from others: the freest of eight. */
  free(taken: readonly V3[]): V3 {
    const used = taken.map((d) => this.seen(d)).filter((q) => Math.hypot(q[0], q[1]) > 0.15).map((q) => Math.atan2(q[1], q[0]));
    let [best, most] = [PI / 4, -1];
    // The corners first: words there stand clear of what lies level or upright
    for (let k = 0; k < 8; k++) {
      const a = (k < 4 ? PI / 4 : 0) + (k * PI) / 2;
      const room = Math.min(PI, ...used.map((b) => Math.abs(((((a - b) % TAU) + TAU + PI) % TAU) - PI)));
      if (room > most + 0.1) [best, most] = [a, room];
    }
    this.back ??= invert(this.kit.m);
    return turn(this.back, ...(this.eye.right.map((r, j) => r * Math.cos(best) + this.eye.up[j] * Math.sin(best)) as V3));
  }
  /** The middle of words that stand beside a place, in the direction d, and do not touch it, or the line across d there. */
  beside(at: V3, d: V3, letters: number, gap: number, size = 1, line = false): V3 {
    const { kit } = this;
    const [w, h] = [Math.max(1, letters) * letter(kit) * 0.5 * size, row(kit) * 0.5 * size];
    let [x, y] = this.seen(d);
    const l = Math.hypot(x, y);
    const s = len(turn(kit.m, ...unit(d))) || 1;
    if (l < 0.2) {
      // It points at the reader: down and to the left on the page
      [x, y] = [-0.8, -0.6];
      this.back ??= invert(kit.m);
      const far = gap + Math.min(w / 0.8, h / 0.6);
      return at.map((v, i) => v + turn(this.back!, ...(this.eye.right.map((r, j) => (r * x + this.eye.up[j] * y) * far) as V3))[i]) as V3;
    }
    const reach = line ? w * Math.abs(x / l) + h * Math.abs(y / l) : Math.min(w / Math.max(1e-3, Math.abs(x / l)), h / Math.max(1e-3, Math.abs(y / l)));
    const far = (gap + reach) / Math.max(l, 0.45) / s;
    const g = unit(d);
    return at.map((v, i) => v + g[i] * far) as V3;
  }
  name(at: V3, d: V3, w: Words | string, key: string, o: { tone?: Tone; gap?: number; alpha?: number; size?: number; line?: boolean } = {}): void {
    const n = typeof w === "string" ? w.length : lettersIn(wordsOf(w, this.kit));
    if (n) this.kit.say(this.beside(at, d, n, o.gap ?? this.kit.u * 0.9, o.size, o.line), "center", w, { key, tone: o.tone, alpha: o.alpha, size: o.size });
  }
  /** An arrow of a given thickness. */
  arrow(from: V3, to: V3, r: number, color: RGB, alpha: number): void {
    const { kit } = this;
    const d = sub(to, from);
    const L = len(d);
    if (!(L > r * 0.6) || !Number.isFinite(L)) return;
    const h = Math.min(r * 6.5, L * 0.6);
    const w = Math.min(r * 2.5, h * 0.42) * 2;
    const neck = from.map((x, i) => x + (d[i] / L) * (L - h)) as V3;
    if (L - h > 1e-6) kit.put(G.rod(kit.sides(8, 20)), mul(kit.m, along(from.map((x, i) => (x + neck[i]) / 2) as V3, d, 1, [2 * r, L - h, 2 * r])), alpha, 0, painted, color);
    kit.put(G.cone(kit.sides(10, 28)), mul(kit.m, along(neck, d, 1, [w, h, w])), alpha, 0, painted, color);
  }
  head(at: V3, d: V3, h: number, w: number, color: RGB, alpha: number): void {
    this.kit.put(G.cone(this.kit.sides(10, 28)), mul(this.kit.m, along(at, d, 1, [w, h, w])), alpha, 0, painted, color);
  }
  dot(at: V3, r: number, color: RGB, alpha: number): void {
    if (r > 0) this.kit.put(G.ball(this.kit.sides(12, 28)), mul(this.kit.m, scaled(Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...at, 1), 2 * r, 2 * r, 2 * r)), alpha, 0, painted, color);
  }
  /** A line that measures: cased, so that it can be read on anything. */
  cased(pts: number[], w: number, tone: Tone, alpha: number): void {
    const dark = this.kit.theme.dark;
    // In the round it would fight with its own edge
    if (this.kit.flat >= 0.5) this.kit.stroke(pts, alpha * 0.9, w + 2.5, tone, false, dark ? [0.01, 0.01, 0.01] : [0.9, 0.9, 0.9]);
    this.kit.stroke(pts, alpha, w, tone);
  }
  /** An arc round `o` from the direction a towards b, by an angle. The place in its middle, and the way out there. */
  arc(o: V3, a: V3, b: V3, angle: number, r: number, w: number, tone: Tone, alpha: number, tip = false): { at: V3; out: V3 } {
    const at = (t: number): V3 => [0, 1, 2].map((i) => o[i] + (a[i] * Math.cos(t) + b[i] * Math.sin(t)) * r) as V3;
    const { u } = this.kit;
    const h = tip ? Math.sign(angle) * Math.min(Math.abs(angle) * 0.5, (u * 2) / r) : 0;
    const n = Math.max(2, Math.ceil(Math.abs(angle) / 0.09));
    const pts: number[] = [];
    for (let k = 0; k <= n; k++) pts.push(...at(((angle - h) * k) / n));
    this.cased(pts, w, tone, alpha);
    if (tip && h) {
      const [p, q] = [at(angle - h), at(angle)];
      this.head(p, sub(q, p), len(sub(q, p)), u * 1.5, this.kit.theme.tones[tone], alpha);
    }
    const mid = at(angle / 2);
    return { at: mid, out: unit(sub(mid, o)) };
  }
}

/** Pieces of line that keep their shape: worked out once, and only moved after that. */
type Still = { sig: string; pts: Float64Array; out: Float32Array };
function still(kit: Draw, id: string, key: string, sig: string, make: () => number[], w: number, tone: Tone, alpha: number, pieces = true, dash = false): void {
  if (alpha < 0.004) return;
  const home = kit.home() as Record<string, Still | undefined>;
  let s = home[key];
  if (s?.sig !== sig) {
    const pts = Float64Array.from(make());
    home[key] = s = { sig, pts, out: new Float32Array(pts.length) };
  }
  const { pts, out } = s!;
  if (pts.length < 6 || !Number.isFinite(pts[0] + pts[pts.length - 1])) return;
  carry(kit, pts, out, pts.length);
  const c = kit.theme.tones[tone];
  kit.out.push({ t: "line", node: id, p: out, c: [c[0], c[1], c[2], alpha], width: w, dash, pieces });
}
function carry(kit: Draw, pts: Float64Array, out: Float32Array, n: number): void {
  const { m } = kit;
  for (let k = 0; k < n; k += 3) for (let r = 0; r < 3; r++) out[k + r] = m[r] * pts[k] + m[4 + r] * pts[k + 1] + m[8 + r] * pts[k + 2] + m[12 + r];
}
const ring = (F: Frame, r: number, z = 0, n = 96): number[] => Array.from({ length: n }, (_, k) => [k, k + 1].flatMap((q) => placeAt(F, [r * Math.cos((q / n) * TAU), r * Math.sin((q / n) * TAU), z]))).flat();
/** A round, broken line. */
const loop = (F: Frame, r: number, n = 120): number[] => Array.from({ length: n + 1 }, (_, q) => placeAt(F, [r * Math.cos((q / n) * TAU), r * Math.sin((q / n) * TAU), 0])).flat();

const pi = (v: number): string => {
  // A twelfth of a turn is the finest that has a name
  let [a, b] = [Math.round((v / PI) * 12), 12];
  for (const q of [2, 2, 3]) if (a % q === 0 && b % q === 0) [a, b] = [a / q, b / q];
  return a === 0 ? "0" : `${a < 0 ? "−" : ""}${Math.abs(a) === 1 ? "" : Math.abs(a)}π${b === 1 ? "" : `/${b}`}`;
};
const angleText = (raw: CNode["raw"], v: number) => (raw.angle === "rad" ? pi(v) : `${Math.round((v * 180) / PI)}°`);

// ------------------------------------------------------------------ the axes

const opacity = (n: CNode, kit: Draw) => kit.fade * (n.p.opacity ? clamp((n.p.opacity as Fn)(kit.e), 0, 1) : 1);

function drawAxes(n: CNode, kit: Draw): void {
  const { e, u, small, theme, locale } = kit;
  const { p, raw } = n;
  const F = frameOf(n, e);
  if (![...F.lo, ...F.hi, ...F.k, ...F.c].every(Number.isFinite)) return;
  const pen = new Pen(n, kit);
  const a = opacity(n, kit);
  const { system, d, lo, hi, c, k } = F;
  const width = (raw.width as number | undefined) ?? 1.75;
  const toneOf = (i: number): Tone => (raw.tones as Tone[] | undefined)?.[i] ?? (raw.tone as Tone | undefined) ?? "ink";
  const plain = !!raw.triad;
  const sig = [...lo, ...hi, ...k, ...c, u].map((v) => v.toPrecision(7)).join();
  const heads = (raw.heads as string | undefined) ?? "end";
  const on = Array.from({ length: F.n }, (_, i) => hi[i] - lo[i] > 0);
  const [from, to] = [lo, hi].map((v) => v.map((q, i) => (q - c[i]) * k[i]));

  // Which side the numbers of an axis stand on: across it, and away from the other axes
  const look = d.map((v) => pen.seen(v));
  const asideOf = (i: number): V3 => {
    let [best, most] = [d[i ? 0 : 1].map((v) => -v) as V3, -Infinity];
    for (let j = 0; j < (F.solid ? 3 : 2); j++) for (const s of j === i ? [] : [-1, 1]) {
      const [x, y] = [look[j][0] * s, look[j][1] * s];
      const l = Math.hypot(...look[i].slice(0, 2)) || 1;
      const across = Math.abs(look[i][0] * y - look[i][1] * x) / l;
      // Below and to the left, where numbers are looked for, and not along the visible half of another axis
      const score = across - (s > 0 === to[j] > -from[j] ? 0.35 : 0) + (Math.abs(look[i][0]) > Math.abs(look[i][1]) ? -y : -x) * 0.3;
      if (score > most) [best, most] = [d[j].map((v) => v * s) as V3, score];
    }
    return best;
  };
  const steps = [0, 1, 2].map((i) => {
    const L = (hi[i] - lo[i]) * k[i];
    if (!(L > 0) || plain) return 0;
    const own = Array.isArray(p.step) ? (p.step as Fn[])[i] : (p.step as Fn | undefined);
    if (own) return Math.max(own(e), (hi[i] - lo[i]) / 200) || 0;
    const want = p.ticks ? (p.ticks as Fn)(e) : 10;
    let s = nice((hi[i] - lo[i]) / Math.max(1, want || 8));
    if (!numbered(raw)) return s;
    // Numbers must not touch each other
    const top = Math.max(Math.abs(lo[i]), Math.abs(hi[i]));
    const [x, y] = look[i].map(Math.abs);
    for (let q = 0; q < 9; q++, s = nice(s * 1.5)) {
      const w = (said(top, s, top, locale).length + (lo[i] < 0 ? 1 : 0) + (small ? 1.6 : 1.2)) * letter(kit) * 0.85;
      // What is further away is smaller
      if (s * k[i] * Math.hypot(x, y) * (small ? 1 - 0.2 * (1 - kit.flat) : 1) >= Math.min(w / Math.max(x, 1e-3), (row(kit) * (small ? 1.25 : 1.05)) / Math.max(y, 1e-3)) && s * k[i] >= u * (small ? 7 : 5)) break;
    }
    // One number is better than none
    const far = Math.max(hi[i] - c[i], c[i] - lo[i]);
    return s > far && !c[i] ? [1, 0.7, 0.4].map((q) => nice(far * q)).find((q) => q <= far * 1.001) ?? s : s;
  });
  const marked = !plain && (p.ticks ? (p.ticks as Fn)(e) >= 1 : !!p.step || system === "cartesian" || system === "polar" || system === "complex");
  const inner = (i: number) => {
    const s = steps[i];
    const out: number[] = [];
    if (s > 0) for (let q = Math.ceil(lo[i] / s - 1e-6); q * s <= hi[i] + s * 1e-6 && out.length < 400; q++) out.push(q * s);
    return out;
  };

  // The grid first: everything else lies on it
  const net = `${sig},${steps.join()}`;
  const faint = theme.dark ? 0.4 : 0.42;
  const planes = Array.isArray(raw.grid) ? (raw.grid as string[]) : (raw.grid ?? !F.solid) && !plain && system !== "complex" ? ["xy"] : raw.grid ? ["xy"] : [];
  if (system === "cartesian" || system === "complex") for (const g of planes) {
    const [i, j] = [..."xyz"].flatMap((q, w) => (g.includes(q) ? [w] : []));
    if (j === undefined || (!F.solid && j > 1)) continue;
    still(kit, n.id, `grid${g}`, net, () => {
      const pts: number[] = [];
      for (const [s, t] of [[i, j], [j, i]]) for (const v of [...inner(s), ...[lo[s], hi[s]].filter((q) => F.solid && Math.abs(q / steps[s] - Math.round(q / steps[s])) > 1e-6)]) {
        const [q, w]: V3[] = [[...c], [...c]];
        [q[s], w[s], q[t], w[t]] = [v, v, lo[t], hi[t]];
        pts.push(...placeAt(F, q), ...placeAt(F, w));
      }
      return pts;
    }, 1, "muted", a * faint);
  }
  const R = hi[0];
  if (system === "polar" || system === "cylindrical" || system === "spherical") {
    const full = system === "polar" ? raw.grid !== false : !!raw.grid;
    if (raw.grid !== false && !plain) still(kit, n.id, "rim", sig, () => ring(F, R), 1.25, "muted", a * 0.75);
    const rays = clamp(Math.round(p.rays ? (p.rays as Fn)(e) : 12), 0, 72);
    if (full && !plain) still(kit, n.id, "net", `${net},${rays}`, () => {
      const pts: number[] = [];
      if (system === "spherical") {
        const n = Math.max(2, Math.round(rays / 2));
        for (let q = 1; q < n; q++) pts.push(...ring(F, R * Math.sin((q / n) * PI), R * Math.cos((q / n) * PI), 72));
        for (let q = 0; q < rays; q++) for (let w = 0; w < 36; w++) for (const o of [w, w + 1]) pts.push(...placeAt(F, toValues(system, [R, (o / 36) * PI, (q / rays) * TAU])));
        return pts;
      }
      for (const r of inner(0)) if (r > 0 && r < R * 0.999) pts.push(...ring(F, r));
      for (let q = 0; q < rays; q++) pts.push(...placeAt(F, [0, 0, 0]), ...placeAt(F, toValues("polar", [R, (q / rays) * TAU, 0])));
      if (system === "cylindrical") {
        for (const z of [lo[2], hi[2]]) if (z) pts.push(...ring(F, R, z));
        for (let q = 0; q < rays; q++) pts.push(...[lo[2], hi[2]].flatMap((z) => placeAt(F, toValues(system, [R, (q / rays) * TAU, z]))));
      }
      return pts;
    }, 1, "muted", a * (F.solid ? faint * 0.7 : faint));
    if (system === "polar" && raw.numbers !== false && marked && rays) {
      const each = Math.max(1, Math.ceil(rays / (small ? 8 : 12)));
      for (let q = each; q < rays; q += each) {
        const v = toValues("polar", [1, (q / rays) * TAU, 0]);
        pen.name(placeAt(F, [v[0] * R, v[1] * R, 0]), v, angleText(raw, (q / rays) * TAU), `r${q}`, { size: 0.85, tone: "ink", alpha: a * 0.8 });
      }
    }
  }

  // The axes, with their numbers and names
  const [h, w] = [u * (small ? 3.4 : 2.6), u * (small ? 1.9 : 1.45)];
  const names = p.words as (Words | undefined)[];
  for (let i = 0; i < F.n; i++) {
    if (!on[i]) continue;
    const tone = toneOf(i);
    const color = theme.tones[tone];
    const away = look[i][2] > 0.985 ? 1 : look[i][2] < -0.985 ? -1 : 0;
    if (away) {
      // It points at the reader, or away: the usual sign for that
      const r = u * (small ? 1.7 : 1.1);
      const [s, t] = [0, 1, 2].filter((q) => q !== i).map((q) => d[q]);
      const at = (x: number, y: number) => [0, 1, 2].map((q) => (s[q] * x + t[q] * y) * r + d[i][q] * away * u * 0.6);
      kit.stroke(Array.from({ length: 33 }, (_, q) => at(Math.cos((q / 16) * PI), Math.sin((q / 16) * PI))).flat(), a, width, tone);
      if (away > 0) pen.dot([0, 0, 0], r * 0.32, color, a);
      else for (const s of [1, -1]) kit.stroke([...at(-0.7, -0.7 * s), ...at(0.7, 0.7 * s)], a, width, tone);
      if (names[i]) pen.name([0, 0, 0], d[i], names[i]!, `n${i}`, { tone, alpha: a, gap: r + u * 0.4 });
      continue;
    }
    const at = (s: number): V3 => d[i].map((v) => v * s) as V3;
    // Seen from the side an axis is short, and its name needs more room behind the last number
    const deep = F.solid ? 1 : 1 - kit.flat;
    const room = heads === "none" || plain ? 0 : h * (1.25 + deep * (small && numbered(raw) && marked ? 1.1 : 0.45));
    const [s, t] = [from[i] - (heads === "both" ? room : 0), to[i] + room];
    still(kit, n.id, `axis${i}`, `${sig},${heads},${room.toPrecision(5)}`, () => [...at(heads === "both" ? s + h * 0.6 : s), ...at(heads === "none" ? t : t - h * 0.6)], width, tone, a, true, !!raw.dash);
    if (heads !== "none") pen.head(at(t - h), d[i], h, w, color, a);
    if (heads === "both") pen.head(at(s + h), at(-1), h, w, color, a);
    if (names[i]) pen.name(at(t), d[i], names[i]!, `n${i}`, { tone, alpha: a, gap: u * 0.6 });
    // The frame is measured at a width that is only near the final one, and on a phone words are large
    const spare = (q: number, l: number) => kit.out.push({ t: "line", node: n.id, p: Float32Array.from([...apply(kit.m, ...at(q)), ...apply(kit.m, ...at(q + l))]), c: [0, 0, 0, 0], width: 1, dash: false });
    if (small && kit.coarse && names[i]) spare(t, row(kit) * 1.45);
    if (!marked || !(steps[i] > 0) || Math.hypot(look[i][0], look[i][1]) < 0.12) continue;
    const by = asideOf(i);
    // None where the axes cross, unless that is a corner with a value of its own
    const list = inner(i).filter((v) => (Math.abs(v - c[i]) > steps[i] * 1e-3 || (Math.abs(c[i]) > steps[i] * 1e-3 && c[i] <= lo[i])) && !(system === "polar" && v <= 0));
    const half = u * 0.6;
    still(kit, n.id, `ticks${i}`, `${net},${by.join()}`, () => list.flatMap((v) => [-half, half].flatMap((q) => at((v - c[i]) * k[i]).map((x, w) => x + by[w] * q))), 1.25, tone, a * 0.9);
    if (!numbered(raw)) continue;
    const top = Math.max(Math.abs(lo[i]), Math.abs(hi[i]));
    // At another width a number can come to stand at the very end
    if (small && kit.coarse && from[i] < 0) spare(from[i], -row(kit) * 0.8);
    for (const v of list) pen.name(at((v - c[i]) * k[i]), by, said(v, steps[i], top, locale), `t${i},${Math.round(v / steps[i])}`, { size: 0.85, tone, alpha: a * 0.85, gap: u * 0.9 });
  }

  if (n.label) {
    // A title stands above all of it
    const top = Math.max(...to.map((q, i) => (i < F.n && on[i] ? q * Math.max(0, look[i][1]) : 0)));
    const high = d.reduce((b, _, i) => (i < (F.solid ? 3 : 2) && Math.abs(look[i][1]) > Math.abs(look[b][1]) ? i : b), 0);
    pen.name(d[high].map((x) => x * (top + h * (kit.small ? 1 : 1.25) + (names.some(Boolean) ? row(kit) * (kit.small ? 1 : 1.2) : 0))) as V3, d[high], n.label, "", { tone: "ink", alpha: a, gap: u * (kit.small ? 0.3 : 0.6) });
  }

  // A circle to compare with
  const circle = p.circle ? (p.circle as Fn)(e) : system === "complex" && !raw.unit && R >= 1 && R <= 3 && !plain ? 1 : 0;
  if (circle > 0) {
    still(kit, n.id, "circle", `${sig},${circle}`, () => loop(F, circle), 1.6, "muted", a, false, true);
    if (p.said) pen.name(placeAt(F, [-circle * Math.SQRT1_2, -circle * Math.SQRT1_2, 0]), toward(F, [-1, -1, 0]), p.said as Words, "circle", { alpha: a, tone: "ink", size: 0.9 });
  }
  const W = waveOf(n, F, kit);
  if (!W) return;
  const { L, turns, put } = W;
  const [y0, y1] = W.im ? [from[1], to[1]] : [from[0], to[0]];
  still(kit, n.id, "strip", `${sig},${L},${turns},${W.im}`, () => {
    const pts = [...put(0, 0), ...put(L + h * 0.6, 0), ...put(0, y0), ...put(0, y1)];
    for (let q = 1; q <= turns * 4 + 1e-6; q++) pts.push(...put((q / turns / 4) * L, -half2), ...put((q / turns / 4) * L, half2));
    return pts;
  }, 1.25, "ink", a * 0.8);
  pen.head(put(L + h * 0.25, 0), sub(put(1, 0), put(0, 0)), h, w, theme.tones.ink, a);
  pen.name(put(L + h * 1.25, 0), sub(put(1, 0), put(0, 0)), p.phase as Words, "phase", { tone: "ink", alpha: a });
  if (raw.numbers === false) return;
  // Every half turn, or every whole one where that is too close
  const each = (L / turns / 2) > letter(kit) * 5 ? 0.5 : 1;
  for (let q = each; q <= turns + 1e-6; q += each) pen.name(put((q / turns) * L, 0), sub(put(0, -1), put(0, 0)), angleText(raw, q * TAU), `w${q}`, { size: 0.85, tone: "ink", alpha: a * 0.85 });
}
const half2 = 0.03;

type Strip = { L: number; turns: number; im: boolean; put: (s: number, v: number) => V3 };
/** The strip beside complex axes into which their phasors draw their waves. */
function waveOf(axes: CNode, F: Frame, kit: Draw): Strip | null {
  const w = axes.p.wave as Fn | { length?: Fn; turns?: Fn } | undefined;
  if (!w || F.system !== "complex") return null;
  const { e, u } = kit;
  const more = typeof w === "function" ? {} : w;
  const im = (axes.raw.wave as { of?: string }).of !== "re";
  const L = typeof w === "function" ? w(e) : more.length ? more.length(e) : (F.hi[0] - F.lo[0]) * F.k[0] * 1.4;
  if (!(L > 0)) return null;
  const turns = clamp(more.turns ? more.turns(e) : 1.5, 0.25, 12);
  const off = im ? (F.hi[0] - F.c[0]) * F.k[0] + u * (kit.small ? 13 : 9) : (F.c[1] - F.lo[1]) * F.k[1] + u * (kit.small ? 6 : 4);
  return { L, turns, im, put: im ? (s, v) => [off + s, v, 0] : (s, v) => [v, -off - s, 0] };
}

// ------------------------------------------------------------------ a point

const AXIS_NAMES = ["x", "y", "z"] as const;
function drawPoint(n: CNode, kit: Draw): void {
  const { e, u, small, theme } = kit;
  const { p, raw } = n;
  const F = frameOf(n.parent!, e);
  const q = coordsOf(n, F, e);
  const v = toValues(F.system, q);
  const at = placeAt(F, v);
  (kit.home() as { at?: V3 }).at = at;
  if (!at.every(Number.isFinite)) return;
  const pen = new Pen(n, kit);
  const a = opacity(n, kit);
  const tone = (raw.tone as Tone | undefined) ?? "accent";
  const color = theme.tones[tone];
  const width = (raw.width as number | undefined) ?? 1.5;
  const zero = placeAt(F, [0, 0, 0]);
  const round = F.system !== "cartesian" && F.system !== "complex";
  const foot = placeAt(F, [v[0], v[1], F.solid ? (F.system === "cartesian" ? F.c[2] : 0) : v[2]]);
  const upward = F.system === "cartesian" && (n.parent!.raw.up ?? "y") === "y" && F.solid;
  const drop = (raw.drop as string | undefined) ?? (F.system === "polar" ? "none" : round ? "foot" : "axes");
  const dash = (x: V3, y: V3, al = 0.85) => len(sub(x, y)) > u * 0.2 && kit.stroke([...x, ...y], a * al, width, tone, true);
  // The floor under a point: the plane of the two axes that lie
  const floor = upward ? placeAt(F, [v[0], F.c[1], v[2]]) : foot;
  if (drop !== "none") {
    const feet = AXIS_NAMES.slice(0, F.solid ? 3 : 2).map((_, i) => placeAt(F, F.c.map((c, j) => (j === i ? v[i] : c)) as V3));
    if (F.solid) dash(at, floor);
    if (drop === "foot" && F.solid) dash(zero, floor, 0.6);
    if (drop === "axes" || drop === "box") {
      const lying = !F.solid ? [0, 1] : upward ? [0, 2] : [0, 1];
      const rise = upward ? 1 : 2;
      if (F.solid) dash(at, feet[rise]);
      for (const i of lying) dash(F.solid ? floor : at, feet[i]);
      if (drop === "box" && F.solid) for (const i of lying) {
        const top = at.map((x, j) => x - (floor[j] - feet[i][j])) as V3;
        dash(top, feet[i], 0.6);
        dash(top, at, 0.6);
        dash(top, feet[rise], 0.6);
      }
      const marks = p.feet as Words[] | undefined;
      const beside = numbered(n.parent!.raw) && n.parent!.raw.ticks !== 0;
      feet.forEach((s, i) => {
        pen.dot(s, u * (small ? 0.7 : 0.45), color, a);
        if (marks?.[i]) {
          const other = F.solid ? (i === rise ? lying[0] : rise) : 1 - i;
          pen.name(s, F.d[other].map((x) => x * (v[other] - F.c[other] >= 0 ? -1 : 1)) as V3, marks[i], `f${i}`, { tone, alpha: a, gap: u * 1.2 + (beside ? (Math.abs(pen.seen(F.d[i])[0]) > 0.7 ? row(kit) * 0.8 : letter(kit) * 3) : 0) });
        }
      });
    }
    if (F.solid && drop !== "axes") pen.dot(floor, u * (small ? 0.6 : 0.4), color, a * 0.8);
  }
  const reach = len(sub(at, zero));
  if ((raw.arrow as boolean | undefined) ?? round) pen.arrow(zero, at, u * (small ? 0.62 : 0.42), color, a);

  if (((raw.arcs as boolean | undefined) ?? round) && reach > u) {
    const own = p.angles as (Words | undefined)[];
    const R = (raw.arcR !== undefined ? (p.arcR as Fn)(e) : Math.max(reach * 0.32, u * 5));
    const X = toward(F, [1, 0, 0]);
    const Y = toward(F, [0, 1, 0]);
    // Seen from its edge, an arc is a line on the arrow, and its name would lie on both
    const show = (r: { at: V3; out: V3 }, w: Words | undefined, key: string, x = X, y = Y) => w && Math.abs(pen.seen(cross(unit(x), unit(y)))[2]) > 0.12 && pen.name(r.at, r.out, w, key, { tone, alpha: a, gap: u * 0.7 });
    if (F.system === "spherical") {
      const Z = toward(F, [0, 0, 1]);
      const out = X.map((x, i) => x * Math.cos(q[2]) + Y[i] * Math.sin(q[2])) as V3;
      if (Math.abs(q[1]) > 0.02) show(pen.arc(zero, Z, out, q[1], Math.min(R, reach * 0.9), 2, tone, a, true), own[0], "a0", Z, out);
      if (Math.abs(q[2]) > 0.02 && len(sub(floor, zero)) > u * 0.5) show(pen.arc(zero, X, Y, q[2], R, 2, tone, a, true), own[1], "a1");
    } else {
      const t = F.system === "cartesian" || F.system === "complex" ? Math.atan2(v[1], v[0]) : q[1];
      if (Math.abs(t) > 0.02 && len(sub(foot, zero)) > u * 0.5) show(pen.arc(zero, X, Y, t, Math.min(R, Math.max(u * 3, len(sub(foot, zero)) * 0.8)), 2, tone, a, true), own[0], "a0");
    }
  }
  const long = p.basis ? (p.basis as Fn)(e) : 0;
  const basis = long > 0 ? basisAt(F.system, q).slice(0, F.solid ? 3 : 2).map((b) => toward(F, b)) : [];
  // What leaves from the point, so that words keep away from it
  const arms = [sub(zero, at), ...(F.solid ? [sub(floor, at)] : []), ...basis].filter((d) => len(d) > u * 0.2);
  if (long > 0) basis.forEach((t, i) => {
    const tip = at.map((x, j) => x + t[j] * long) as V3;
    const ink = (raw.basisTone as Tone | undefined) ?? "ink";
    pen.arrow(at, tip, u * (small ? 0.55 : 0.36), theme.tones[ink], a);
    const w = (p.basisWords as (Words | undefined)[])[i];
    if (!w) return;
    // One that points at the reader, or lies on a longer one, has its name beside the point
    const [x, y] = pen.seen(t);
    const l = Math.hypot(x, y);
    const hidden = l < 0.4 || basis.some((o, j) => j !== i && ((q) => Math.hypot(q[0], q[1]) > l && x * q[0] + y * q[1] > 0.95 * l * Math.hypot(q[0], q[1]))(pen.seen(o)));
    const way = hidden ? pen.free(arms) : t;
    if (hidden) arms.push(way);
    pen.name(hidden ? at : tip, way, w, `b${i}`, { tone: ink, alpha: a, gap: u * (hidden ? 1.6 : 0.5) });
  });
  const r = p.r ? (p.r as Fn)(e) : u * (small ? 1.25 : 0.85);
  pen.dot(at, r, color, a);
  if (!n.label) return;
  if (raw.side) return kit.say(at, raw.side as string, undefined, { tone, alpha: a });
  // Outwards, unless a unit vector goes there
  const out = reach > u ? sub(at, zero) : toward(F, [1, 1, 0]);
  pen.name(at, long > 0 ? pen.free(arms) : pen.seen(out).slice(0, 2).every((x) => Math.abs(x) < 0.2) ? F.d[1] : out, n.label, "", { tone, alpha: a, gap: r + u * 0.6 });
}

// ------------------------------------------------------------------ a phasor

function drawPhasor(n: CNode, kit: Draw): void {
  const { e, u, small, theme, sim } = kit;
  const { p, raw, all } = n;
  const axes = n.parent!;
  const F = frameOf(axes, e);
  const spin = turnOf(n, e);
  const { from, to } = spanOf(n, e, spin);
  if (![...from, ...to].every(Number.isFinite)) return;
  const pen = new Pen(n, kit);
  const a = opacity(n, kit);
  const tone = (raw.tone as Tone | undefined) ?? (raw.sum ? "ink" : "accent");
  const color = theme.tones[tone];
  const r = p.r ? (p.r as Fn)(e) : u * (small ? 0.8 : 0.55) * (raw.sum ? 0.6 : 1);
  const v: V3 = [to[0] - from[0], to[1] - from[1], 0];
  const size = Math.hypot(v[0], v[1]);
  const arg = Math.atan2(v[1], v[0]);
  // Phasors that lie on each other are still two things
  const lift = u * 0.12 * ((p.order as number | undefined) ?? 0) + (raw.sum ? u * 0.9 : 0);
  const on = (q: readonly number[], z = lift): V3 => {
    const w = placeAt(F, [q[0], q[1], 0]);
    return [w[0], w[1], w[2] + z];
  };
  const across: V3 = [Math.sin(arg), -Math.cos(arg), 0];
  // Back along the one before it: beside it, or it would hide it
  let shift = p.shift ? (p.shift as Fn)(e) : 0;
  if (!p.shift && raw.after) {
    const w = turned(phasorOf(all.get(String(raw.after))!, e), spin);
    const c = (w[0] * v[0] + w[1] * v[1]) / (Math.hypot(w[0], w[1]) * size || 1);
    shift = u * (small ? 3.6 : 2.7) * clamp((-c - 0.94) / 0.05, 0, 1);
  }
  const aside = (q: V3): V3 => [q[0] + across[0] * shift, q[1] + across[1] * shift, q[2]];
  const [A, B] = [aside(on(from)), aside(on(to))];
  (kit.home() as { at?: V3 }).at = B;
  const thin = (pts: V3[], al: number, t: Tone = tone, dash = true, w = 1.5) => kit.stroke(pts.flat(), a * al, w, t, dash);
  const other = (id: unknown) => all.get(String(id))!;
  const toneOf = (m: CNode): Tone => (m.raw.tone as Tone | undefined) ?? (m.raw.sum ? "ink" : "accent");
  const work = raw.work !== false;

  // How it comes about
  if (work && raw.sum) {
    const ids = raw.sum as string[];
    // Phasors that stand tip to tail already show their sum
    const chained = ids.every((id, i) => !i || other(id).raw.after === ids[i - 1]);
    if (!chained) {
      const vs = ids.map((id) => turned(phasorOf(other(id), e), spin));
      let at: V3 = [0, 0, 0];
      vs.forEach((w, i) => {
        const next: V3 = [at[0] + w[0], at[1] + w[1], 0];
        if (i) thin([on(at, 0), on(next, 0)], 0.9, toneOf(other(ids[i])));
        at = next;
      });
      if (vs.length === 2) thin([on(vs[1], 0), on(at, 0)], 0.9, toneOf(other(ids[0])));
    }
  }
  if (work && raw.conjugate) thin([on(to, 0), on(turned(phasorOf(other(raw.conjugate), e), spin), 0)], 0.8);
  if (work && raw.product && (raw.product as string[]).length === 2) {
    // The triangle 0, 1, z grows and turns into the triangle 0, w, zw
    const [z, w] = (raw.product as string[]).map((id) => ({ m: other(id), v: turned(phasorOf(other(id), e), 0) }));
    const t = toneOf(z.m);
    thin([on([1, 0], 0), on(z.v, 0)], 0.75, t);
    thin([on(w.v, 0), on(to, 0)], 0.75, t);
    const R = u * (small ? 7 : 5);
    const angle = Math.atan2(z.v[1], z.v[0]);
    const s = Math.atan2(w.v[1], w.v[0]);
    const [X, Y] = [F.d[0], F.d[1]];
    pen.arc(on([0, 0], 0), X, Y, angle, R, 2, t, a, true);
    pen.arc(on([0, 0], 0), X.map((x, i) => x * Math.cos(s) + Y[i] * Math.sin(s)) as V3, X.map((x, i) => Y[i] * Math.cos(s) - x * Math.sin(s)) as V3, angle, R * 1.6, 2, t, a, true);
  }
  if (raw.root) {
    const m = rootsOf(n, e);
    thin(Array.from({ length: 97 }, (_, k) => on([size * Math.cos((k / 48) * PI), size * Math.sin((k / 48) * PI)], 0)), 0.7);
    for (let k = 1; k < m; k++) pen.arrow(on([0, 0]), on(turned(v, (k / m) * TAU)), r * 0.85, color, a * 0.75);
  }

  // Its real and imaginary parts
  if (raw.parts) {
    const [x, y] = [on([to[0], F.c[1]], 0), on([F.c[0], to[1]], 0)];
    const words = p.partWords as Words[] | undefined;
    [[x, 0], [y, 1]].forEach(([q, i]) => {
      const t = (axes.raw.tones as Tone[] | undefined)?.[i as number] ?? tone;
      thin([on(to, 0), q as V3], 0.85, t);
      pen.dot(q as V3, u * (small ? 0.95 : 0.65), theme.tones[t], a);
      const down = F.d[i ? 0 : 1].map((c) => c * (to[i ? 0 : 1] >= 0 ? -1 : 1)) as V3;
      if (words?.[i as number]) pen.name(q as V3, down, words[i as number], `p${i}`, { tone: t, alpha: a, gap: u * 1.3 });
    });
  }

  // Its angle, from the real axis or from another phasor
  const start = raw.arcFrom !== undefined ? ((w) => Math.atan2(w[1], w[0]))(turned(phasorOf(other(raw.arcFrom), e), spin)) : 0;
  if ((raw.arc || raw.arcFrom !== undefined || p.arcWords) && size > 0) {
    let by = arg - start;
    // The short way between two. From the axis as it is
    by -= Math.round(by / TAU) * TAU;
    const L = size * F.k[0];
    const R = p.arcR ? (p.arcR as Fn)(e) : Math.max(u * 3.5, Math.min(L * 0.72, (F.hi[0] - F.lo[0]) * F.k[0] * 0.5 * (0.24 + 0.1 * (p.arcs as number))));
    if (Math.abs(by) > 0.015) {
      const [X, Y] = [F.d[0], F.d[1]];
      const t = (raw.arcTone as Tone | undefined) ?? tone;
      const c = pen.arc(on(from, u * 0.3), X.map((x, i) => x * Math.cos(start) + Y[i] * Math.sin(start)) as V3, X.map((x, i) => Y[i] * Math.cos(start) - x * Math.sin(start)) as V3, by, R, 2, t, a, true);
      if (p.arcWords) pen.name(c.at, c.out, p.arcWords as Words, "arc", { tone: t, alpha: a, gap: u * 0.8 });
    }
  }
  if (shift > u * 0.3) thin([on(from), A], 0.9, "muted");
  pen.arrow(A, B, r, color, a);
  if (n.label) {
    // Where another one goes on from its tip its name stands beside it
    if (raw.after || p.leads) pen.name(A.map((x, i) => x + (B[i] - x) * 0.55) as V3, F.d[0].map((x, i) => x * across[0] + F.d[1][i] * across[1]) as V3, n.label, "", { tone, alpha: a, gap: r * 2.6 + u * 0.3, line: true });
    else {
      // Close to an axis it goes to the side where the axis has no numbers
      const quarter = Math.round(arg / (PI / 2));
      const near = clamp(1 - Math.abs(arg - (quarter * PI) / 2) / 0.45, 0, 1);
      const lean = arg + 0.75 * near * (quarter === 0 || quarter === -1 ? 1 : -1);
      pen.name(B, size > 0 ? toward(F, [Math.cos(lean), Math.sin(lean), 0]) : F.d[0], n.label, "", { tone, alpha: a, gap: u * 0.9 });
    }
  }

  // The wave that its projection draws
  const W = raw.wave === false ? null : waveOf(axes, F, kit);
  if (!W) return;
  const { L, turns, put, im } = W;
  const base = turned(phasorOf(n, e), 0);
  const [m, g] = [Math.hypot(base[0], base[1]), Math.atan2(base[1], base[0])];
  const scale = F.k[im ? 1 : 0];
  const N = Math.min(600, Math.round(turns * (kit.coarse ? 24 : 64)));
  const s = kit.home() as { sig?: string; pts?: Float64Array; out?: Float32Array };
  const sig = [m, g, scale, L, turns, u].map((q) => q.toPrecision(6)).join();
  if (s.sig !== sig) {
    if (s.pts?.length !== (N + 1) * 3) [s.pts, s.out] = [new Float64Array((N + 1) * 3), new Float32Array((N + 1) * 3)];
    s.sig = sig;
    for (let k = 0; k <= N; k++) s.pts!.set(put((k / N) * L, m * scale * (im ? Math.sin : Math.cos)(g + (k / N) * turns * TAU)), k * 3);
  }
  carry(kit, s.pts!, s.out!, s.pts!.length);
  const done = spin - Math.floor(spin / (turns * TAU)) * turns * TAU;
  const x = done / (turns * TAU);
  const c = theme.tones[tone];
  const moving = !!axes.p.turn && n.moves && sim.duration > 0;
  const line = (n1: number, al: number, w: number) => n1 > 1 && kit.out.push({ t: "line", node: n.id, p: s.out!.subarray(0, n1 * 3), c: [c[0], c[1], c[2], a * al], width: w, dash: false });
  line(N + 1, moving ? 0.4 : 1, moving ? 1.5 : 2.5);
  if (moving) line(Math.floor(x * N) + 1, 1, 2.75);
  const now = put(x * L, m * scale * (im ? Math.sin : Math.cos)(g + done));
  const free = turned(base, spin);
  thin([raw.after ? put(0, now[im ? 1 : 0]) : on(free, 0), now], 0.6, tone, true, 1.25);
  pen.dot(now, u * (small ? 1 : 0.7), color, a);
}

// ------------------------------------------------------------------ hands

/** A coordinate that is a parameter, or a parameter in degrees, can be moved by hand. */
function freeOf(doc: StemDoc, id: string): { i: number; param: string; per: number }[] {
  const { at, polar, type } = doc.nodes[id] as { at?: unknown; polar?: unknown; type: string };
  const q = type === "phasor" ? (polar ?? at) : at;
  if (!Array.isArray(q)) return [];
  return q.flatMap((v, i) => {
    const m = typeof v === "string" ? /^\s*([A-Za-z_]\w*)\s*(\*\s*pi\s*\/\s*180|\/\s*180\s*\*\s*pi)?\s*$/.exec(v) : null;
    return m && doc.params?.[m[1]] ? [{ i, param: m[1], per: m[2] ? 180 / PI : 1 }] : [];
  });
}
/** Where a line of sight meets the plane through `at` with a normal. */
const onPlane = (o: V3, d: V3, at: V3, n: V3): V3 | null => {
  const s = dot(d, n);
  if (Math.abs(s) < 0.04) return null;
  const t = dot(sub(at, o), n) / s;
  return o.map((v, i) => v + d[i] * t) as V3;
};
/** New values for the parameters of a point or phasor that a hand pulls to a line of sight, in the space of its axes. */
export function reachOf(doc: StemDoc, n: CNode, o: V3, d: V3, e: Env): Record<string, number> | null {
  const free = freeOf(doc, n.id);
  const axes = n.parent;
  if (!free.length || !axes) return null;
  const F = frameOf(axes, e);
  let now: V3;
  let next: V3 | null = null;
  if (n.type === "phasor") {
    const { from } = spanOf(n, e);
    const hit = onPlane(o, d, [0, 0, 0], [0, 0, 1]);
    if (!hit) return null;
    const v = valueAt(F, hit);
    const w = turned([v[0] - from[0], v[1] - from[1]], -turnOf(n, e));
    const p = phasorOf(n, e);
    now = doc.nodes[n.id].polar ? toCoords("polar", [p[0], p[1], 0]) : [p[0], p[1], 0];
    next = doc.nodes[n.id].polar ? toCoords("polar", w) : w;
  } else {
    now = coordsOf(n, F, e);
    const at = placeAt(F, toValues(F.system, now));
    const zero = placeAt(F, [0, 0, 0]);
    if (F.system === "spherical" && !free.some((q) => q.i === 0)) {
      // On the sphere, on the side that shows. Beside it: its edge
      const [w, l] = [sub(o, zero), unit(d)];
      const b = dot(w, l);
      const h = b * b - dot(w, w) + (now[0] * F.k[0]) ** 2;
      const t = -b - Math.sqrt(Math.max(0, h));
      next = toCoords(F.system, valueAt(F, o.map((v, i) => v + l[i] * t) as V3));
    } else {
      // In the plane that the free coordinates span, or the one that faces the reader
      const flat = !F.solid || ((F.system !== "spherical") && !free.some((q) => q.i === 2));
      const hit = onPlane(o, d, at, flat ? F.d[2] : unit(d));
      next = hit && toCoords(F.system, valueAt(F, hit));
    }
  }
  if (!next || !next.every(Number.isFinite)) return null;
  const angles = n.type === "phasor" ? (doc.nodes[n.id].polar ? [1] : []) : ANGLES[F.system];
  const out: Record<string, number> = {};
  for (const { i, param, per } of free) {
    let v = next[i];
    if (angles.includes(i)) {
      const p = doc.params![param];
      v -= Math.round((v - now[i]) / TAU) * TAU;
      // A slider that runs from 0 to 360 starts again at its end
      if (p.max !== undefined && v * per > p.max && v * per - TAU * per >= (p.min ?? 0)) v -= TAU;
      if (p.min !== undefined && v * per < p.min && v * per + TAU * per <= (p.max ?? 0)) v += TAU;
    }
    out[param] = v * per;
  }
  return out;
}

// ------------------------------------------------------------------ the vocabulary

const PLANES = ["xy", "xz", "yz"] as const;
const ON = req(node(["axes"], "The `axes` it is read on. It moves and shows with them, so leave out `in`"));
const LOOK: Fields = { tone: one(TONES, "accent by default"), opacity: expr("0 to 1") };
const PORTS: Record<string, readonly string[]> = { axes: ["origin", "x", "y", "z"], point: ["foot", "x", "y", "z", "mid"], phasor: ["from", "to", "mid", "re", "im"] };
const ON_COMPLEX = 'Phasors need "system": "complex"';

export const axes: Vocab = {
  name: "Axes and phasors",
  types: {
    axes: {
      doc: "Axes with names, ticks and a grid: cartesian, polar, cylindrical, spherical, or the plane of complex numbers. Points and phasors stand `on` them. `at` is the place where the axes cross, `rot` turns them, and in a group they move with a body.",
      fields: {
        system: one(SYSTEMS, "cartesian by default. A point then has the coordinates [x, y, z], [r, angle], [r, angle around, z], [r, angle from the pole, angle around] or [real, imaginary]"),
        x: f("span", "First and last value of an axis. In complex this is the real axis"), y: f("span", "The same for the second axis"), z: f("span", "The same for the third axis. It makes cartesian axes 3D"),
        r: expr("How far the axes reach, 1 by default, 1.5 for complex. In cartesian: from -r to r on each axis without a span of its own"),
        size: { ...expr("Length of the longest axis in the scene, with one scale for all. By default a value of 1 is 1 long"), or: { t: "vec", doc: "A length for each axis, for quantities that differ" } },
        up: one(["y", "z"], "Which axis points up in 3D. z for cylindrical and spherical: then x comes to the reader and y goes right, as in most books. y for cartesian: x right, z to the reader. Always right-handed"),
        origin: f("vec", "Values at which cartesian axes cross, 0 by default, or the end that is nearest to 0"),
        names: list(text(), 'Words at the ends of the axes: ["$x$", "$y$", "$z$"], ["Re", "Im"]. An empty text leaves one out'),
        unit: f("string", "One unit for all axes, written after each name. When they differ, write it in the names: \"$F$ [N]\""),
        ticks: expr("About how many ticks on an axis. As many as fit by default, none in 3D round systems. 0 draws none"),
        step: { ...expr("Distance from one tick to the next, in place of `ticks`"), or: { t: "vec", doc: "One for each axis" } },
        numbers: f("bool", "false: ticks without numbers. false by default when `turn` is set, because phasors would run over them"),
        grid: { ...list(one(PLANES), 'The planes that get a grid: ["xy", "xz"]'), or: f("bool", "On for flat cartesian and polar axes. true on a sphere draws its circles") },
        rays: expr("Lines around the pole in a round grid, 12 by default"),
        angle: one(["deg", "rad"], "How angles are written at the ticks, deg by default"),
        angles: list(text(), 'Names of the angles of its points, in the order of the coordinates: ["$\\\\theta$", "$\\\\varphi$"]. Books differ, so change them here'),
        heads: one(["end", "both", "none"], "Arrowheads"),
        triad: f("bool", "The small form: three short arrows with names, `size` long"),
        turn: expr("Angle by which all phasors on complex axes are turned, such as \"w*t\""),
        wave: { ...expr("Draws the wave of each phasor beside complex axes, on a strip this long. Needs `turn`"), or: obj({ length: expr("Length of the strip"), of: one(["im", "re"], "Which part is drawn. im: the strip is on the right, by default. re: it is below"), turns: expr("How many turns fit on it, 1.5 by default"), name: text("Name of its axis, $\\omega t$ by default") }) },
        circle: expr("Radius of a dashed circle to compare with. The unit circle by default on complex axes without a unit. 0 draws none"), circleLabel: text("Its name"),
        label: text("A title above the axes"), tone: one(TONES, "ink by default"), tones: list(one(TONES), "A tone for each axis"),
        width: f("number", "In pixels, 1.75 by default"), dash: f("bool"), opacity: expr("0 to 1"),
      },
      whole: true, sign: "line", tone: "ink", start: { system: "cartesian", x: [-1, 1], y: [-1, 1], size: 0.8 }, words: "coordinate system frame triad grid cartesian polar cylindrical spherical complex plane real imaginary argand",
    },
    point: {
      doc: "A point given by its coordinates on `axes`. It can show its position vector, dashed projections, its angles, and the unit vectors there. When a coordinate is a parameter, as in [\"r\", \"th*pi/180\"], a reader can drag it.",
      fields: {
        on: ON, at: req(place('Its coordinates in the system of the axes, with angles in radians: [x, y, z], [r, "th*pi/180"]. Or the name of a node, whose coordinates it then shows')),
        arrow: f("bool", "Draws its position vector. On in round systems"),
        drop: one(["axes", "foot", "box", "none"], "Dashed projections. foot: down to the plane under it. axes: also on to each axis. box: all edges. By default axes in cartesian, foot in 3D round systems, none in polar"),
        feet: list(text(), "Words where the projections meet the axes"),
        arcs: f("bool", "Draws its angles. On in round systems. In flat cartesian: the angle from the x axis"), arcR: expr("Radius of these arcs"), angles: list(text(), "Words at its angles, in place of the names that the axes give: [\"$\\\\theta$ {th:2|deg}\"]"),
        basis: expr("Length of the unit vectors at the point, such as e_r. None by default"), basisNames: list(text(), "Their names"), basisTone: one(TONES, "ink by default"),
        r: expr("Radius of the dot. 0 leaves it out"), width: f("number", "Of the dashed lines, in pixels"), side: side("Where its label stands. Away from the origin by default"), ...LOOK,
      },
      whole: true, sign: "dot", start: { on: "axes", at: [0.6, 0.4] }, with: { axes: { type: "axes", x: [-1, 1], y: [-1, 1], size: 0.8 } }, words: "coordinates position vector projection theta phi unit vectors",
    },
    phasor: {
      doc: "A complex number or a phasor: an arrow on complex `axes`. Give its value, or name the phasors that it is made from. The `turn` of the axes turns all of them.",
      fields: {
        on: ON, at: f("point", "Real and imaginary part"), polar: f("point", 'Size and angle in radians: ["V", "-phi"]'),
        sum: list(node(["phasor"]), "It is the sum of these phasors", { min: 1 }), product: list(node(["phasor"]), "It is the product of these", { min: 2 }),
        conjugate: node(["phasor"], "It is the conjugate of this one"), root: node(["phasor"], "It is a root of this one. All `n` roots are drawn"), n: expr("Which root, 2 by default: 3 for cube roots"),
        work: f("bool", "false leaves out the dashed lines that show how a sum, product or conjugate comes about"),
        after: node(["phasor"], "Starts at the tip of this one instead of the origin. A chain like this shows a sum"),
        parts: f("bool", "Dashed lines to the real and the imaginary part"), partNames: list(text(), "Words at both parts", { min: 2, max: 2 }),
        arc: f("bool", "Draws its angle from the real axis"), arcFrom: node(["phasor"], "Draws the angle from this phasor to it, the short way"), arcLabel: text("Name of that angle: \"$\\\\varphi$ {phi*180/pi:2|deg}\""), arcR: expr("Radius of the arc"), arcTone: one(TONES),
        wave: f("bool", "false: no wave of this one on axes that have a `wave`"),
        shift: expr("Moves it sideways. By itself when it runs back along the one before it"), r: expr("Radius of the shaft"), ...LOOK, tone: one(TONES, "accent by default, ink for a sum"),
      },
      oneOf: [["at", "polar", "sum", "product", "conjugate", "root"]], whole: true, sign: "arrow",
      start: { on: "plane", polar: [1, 0.7], label: "$z$" }, with: { plane: { type: "axes", system: "complex", size: 0.8 } }, words: "complex number modulus argument conjugate roots impedance alternating current three-phase",
    },
  },
  carrier: ({ on, type }, c) => {
    if (type === "axes" || on === undefined) return;
    const { nodes } = c.doc;
    if (nodes[String(on)]?.type === "axes") return c.make(String(on));
    c.err(`${c.path}.on`, nodes[String(on)] ? `"${on}" is not axes` : `There is no node "${on}"`, `Axes here: ${Object.keys(nodes).filter((k) => nodes[k].type === "axes").join(", ") || 'none yet. Add { "type": "axes" }'}`);
  },
  compile: (n, c) => {
    const { p, raw, type } = n;
    p.eyes = eyesOf(c.doc);
    const words = (xs: unknown, key: string) => (Array.isArray(xs) ? xs.map((x, i) => (x === "" ? undefined : c.say(x as Text, `${key}.${i}`))) : undefined);
    if (type === "axes") return compileAxes(n, c, words);
    const base = n.parent?.type === "axes" ? n.parent : undefined;
    if (!base) return void (p.lost = true);
    const system = systemOf(base.raw);
    const [pull] = freeOf(c.doc, n.id);
    if (pull) p.drag ??= { param: pull.param };
    // Coordinates are no place in the scene, so the node itself stays where the axes cross
    if (p.at) [p.coords, p.at] = [p.at, undefined];
    if (type === "point") {
      const want = solidOf(base.raw) ? 3 : 2;
      if (Array.isArray(raw.at) && raw.at.length < want && want === 3) c.err(`${c.path}.at`, `A point on ${system} axes needs three coordinates`, { cartesian: "[x, y, z]", cylindrical: "[r, angle around, z]", spherical: "[r, angle from the pole, angle around], in radians" }[system as string]);
      p.feet = words(raw.feet, "feet");
      p.angles = words(raw.angles, "angles") ?? base.p.angles;
      p.basisWords = words(raw.basisNames, "basisNames") ?? BASIS[system].map((s, i) => c.say(s, `basisNames.${i}`));
    } else {
      if (system !== "complex") c.err(`${c.path}.on`, `"${String(raw.on)}" has the system ${system}`, ON_COMPLEX);
      if (!["at", "polar", "sum", "product", "conjugate", "root"].some((k) => k in raw)) c.err(c.path, "A phasor needs a value", 'Give it polar: [size, angle in radians], at: [real, imaginary], or name others in sum, product, conjugate or root');
      if (loops(c.doc, n.id)) return c.err(c.path, `"${n.id}" is made from itself`, "Phasors in sum, product, conjugate, root, after and arcFrom must not lead back to it"), void (p.lost = true);
      const used = namesOf(raw);
      for (const id of used) {
        const to = c.doc.nodes[id];
        if (to?.type !== "phasor" || to.on !== raw.on) {
          p.lost = true;
          c.err(c.path, !to ? `There is no node "${id}"` : to.type !== "phasor" ? `"${id}" is a ${to.type}, not a phasor` : `"${id}" is on other axes`, `Phasors on "${String(raw.on)}": ${Object.keys(c.doc.nodes).filter((k) => c.doc.nodes[k].type === "phasor" && c.doc.nodes[k].on === raw.on && k !== n.id).join(", ") || "no others yet"}`);
        } else c.follow(id);
      }
      p.partWords = words(raw.partNames, "partNames");
      p.arcWords = c.say(raw.arcLabel as Text | undefined, "arcLabel");
    }
  },
  link: (nodes) => {
    const count = new Map<CNode, { n: number; arcs: number }>();
    for (const n of nodes) {
      if (n.type !== "phasor" || !n.parent) continue;
      const c = count.get(n.parent) ?? { n: 0, arcs: 0 };
      count.set(n.parent, c);
      n.p.order = c.n++;
      n.p.arcs = c.arcs;
      if (n.raw.arc || n.raw.arcFrom || n.raw.arcLabel) c.arcs++;
      const to = n.raw.after === undefined ? undefined : n.all.get(String(n.raw.after));
      if (to) to.p.leads = true;
    }
  },
  ports: (n) => (n.type === "axes" && !solidOf(n.raw) ? ["origin", "x", "y"] : PORTS[n.type]),
  place: (n, port, e) => {
    if (n.type === "axes") {
      if (!port || port === "origin") return { at: [0, 0, 0] };
      const F = frameOf(n, e);
      const i = port.charCodeAt(0) - 120;
      return { at: F.d[i].map((v) => v * (F.hi[i] - F.c[i]) * F.k[i]) as V3, out: F.d[i] };
    }
    if (n.p.lost || !n.parent) return { at: [0, 0, 0] };
    const F = frameOf(n.parent, e);
    if (n.type === "phasor") {
      const { from, to } = spanOf(n, e);
      const v: V3 = port === "from" ? from : port === "mid" ? [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, 0] : port === "re" ? [to[0], F.c[1], 0] : port === "im" ? [F.c[0], to[1], 0] : to;
      return { at: placeAt(F, v) };
    }
    const v = toValues(F.system, coordsOf(n, F, e));
    if (port === "foot") return { at: placeAt(F, F.solid && F.system === "cartesian" && (n.parent.raw.up ?? "y") === "y" ? [v[0], F.c[1], v[2]] : [v[0], v[1], F.solid ? 0 : v[2]]) };
    if (port === "mid") return { at: placeAt(F, v.map((x) => x / 2) as V3) };
    return { at: placeAt(F, port ? (F.c.map((c, i) => (AXIS_NAMES[i] === port ? v[i] : c)) as V3) : v) };
  },
  draw: (n, kit) => {
    if (n.p.lost) return;
    if (n.type === "axes") drawAxes(n, kit);
    else if (n.type === "point") drawPoint(n, kit);
    else drawPhasor(n, kit);
  },
  legend: (n) => {
    if (n.type !== "phasor" || n.raw.label === undefined) return [];
    const { polar, at, sum } = n.raw as { polar?: unknown[]; at?: unknown[]; sum?: string[] };
    if (polar) return [{ src: [String(polar[0])] }];
    if (at) return [{ src: at.map(String) }];
    // A sum of phasors that are given by numbers has a size that can be written down
    const parts = sum?.map((id) => n.all.get(id)?.raw as typeof n.raw & { polar?: unknown[]; at?: unknown[] } | undefined);
    if (!parts?.every((q) => q?.polar || q?.at)) return [];
    return [{ tone: (n.raw.tone as Tone | undefined) ?? "ink", src: [0, 1].map((i) => parts.map((q) => (q!.at ? `(${String(q!.at[i])})` : `(${String(q!.polar![0])})*${i ? "sin" : "cos"}(${String(q!.polar![1])})`)).join(" + ")) }];
  },
  pulls: (doc, id) => freeOf(doc, id).map(({ param }) => ({ param, along: "x", gain: 1 })),
  hold: (n, stay) => ((stay(`${n.id}#1`) ?? stay(`${n.id}#1c`)) as { at?: V3 } | undefined)?.at ?? [0, 0, 0],
  reach: reachOf,
};
function compileAxes(n: CNode, c: Maker, words: (xs: unknown, key: string) => (Words | undefined)[] | undefined): void {
  const { p, raw } = n;
  const system = systemOf(raw);
  if (system !== "cartesian" && Array.isArray(raw.size)) c.err(`${c.path}.size`, `${system} axes have one scale`, "Give one length");
  if (system !== "complex") for (const k of ["turn", "wave"]) if (raw[k] !== undefined) c.err(`${c.path}.${k}`, `Only complex axes have \`${k}\``, ON_COMPLEX);
  if (raw.wave !== undefined && raw.turn === undefined) c.err(`${c.path}.wave`, "A wave needs phasors that turn", 'Give the axes "turn": "w*t", and the phasors only their angle at the start');
  if (["polar", "complex"].includes(system) && raw.z !== undefined) c.err(`${c.path}.z`, `${system} axes are flat`, "Use cylindrical for a third direction");
  // The unit follows the name
  const unitPart: Part[] = raw.unit ? [{ t: "text", s: ` (${unitText(raw.unit as string)})` }] : [];
  const names = words(raw.names ?? NAMES[system], "names")!;
  p.words = names.map((w) => w && Object.fromEntries(Object.entries(w).map(([l, ps]) => [l, [...ps, ...unitPart]])));
  p.angles = words(raw.angles ?? (system === "spherical" ? ["$\\theta$", "$\\varphi$"] : system === "cylindrical" ? ["$\\varphi$"] : ["$\\theta$"]), "angles");
  p.said = c.say(raw.circleLabel as Text | undefined, "circleLabel");
  p.phase = c.say(((raw.wave as { name?: Text } | undefined)?.name ?? "$\\omega t$") as Text, "wave.name");
}
