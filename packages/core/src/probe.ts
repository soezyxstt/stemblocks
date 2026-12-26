/**
 * Probes: instruments that a reader puts somewhere to see what is there. A probe reads a formula at its
 * place, a map it lies on, or what another node shows, and looks like the instrument you name. Its place
 * can be a parameter, so a hand can move it, along a way or from stop to stop.
 *
 * The reading is one function of the values of the model. The words, the needle, the trace, the legend,
 * the charts and the checks all ask it, as `<probe>_value()`.
 */
import { compile, Scope, type Env, type Fn } from "./expr.ts";
import { drawField, fieldAt, nice, type FieldNode } from "./fieldmap.ts";
import { expr, f, list, node, one, place, side, text, TONES, vec } from "./form.ts";
import * as G from "./geo.ts";
import { materials, onDark, painted, type RGB, type Surface, type Tone } from "./look.ts";
import { along, apply, clamp, compose, cross, dot, ident, invert, len, mix, mul, scaled, sub, unit, type M4, type V3 } from "./math.ts";
import { own, v3 } from "./place.ts";
import { isTemperature } from "./shown.ts";
import type { Part } from "./text.ts";
import type { StemDoc, Text } from "./types.ts";
import type { CNode, Draw, Pull, Vocab, Words, Work } from "./vocab.ts";

const LOOKS = ["ring", "thermometer", "gauge", "voltmeter", "ammeter", "force", "speed", "scope"] as const;
type Look = (typeof LOOKS)[number];
const lookOf = (raw: object): Look => (raw as { look?: Look }).look ?? "ring";
/** The letter on the face of a dial */
const LETTER: Partial<Record<Look, string>> = { voltmeter: "V", ammeter: "A" };
const toneOf = (raw: object): Tone => (raw as { tone?: Tone }).tone ?? ({ thermometer: "hot", force: "force", speed: "velocity" } as Partial<Record<Look, Tone>>)[lookOf(raw)] ?? "accent";
type Reading = Work & { deps: Set<number>; read?: (e: Env) => number; apart?: (e: Env) => number };
const PLACE = ["px", "py", "pz"] as const;
const nameOf = (id: string) => id.replace(/\W/g, "_");
const param = (doc: StemDoc, x: unknown): string | undefined => (typeof x === "string" && doc.params && Object.hasOwn(doc.params, x.trim()) ? x.trim() : undefined);

// ------------------------------------------------------------------ what it reads

/** What the document says about a name, or about the field in "T(px)". */
function known(doc: StemDoc, src: unknown): { unit?: string; label?: Text; tex?: string } | undefined {
  const name = /^\s*([A-Za-z_]\w*)\s*(\([^()]*\))?\s*$/.exec(String(src))?.[1];
  for (const all of [doc.params, doc.states, doc.fields, doc.vars, doc.fns] as (Record<string, unknown> | undefined)[]) {
    if (name && all && Object.hasOwn(all, name)) return typeof all[name] === "object" ? (all[name] as { unit?: string }) : undefined;
  }
}
/** The formula of what a node shows in the legend: its arrow, its energy, its current. */
function shownBy(n: CNode, doc: StemDoc): { src: string; unit?: string } | undefined {
  const raw = n.raw as { legend?: unknown; vec?: unknown[] };
  const row = raw.legend;
  if (typeof row === "object" && row) return { src: String((row as { value: unknown }).value), unit: (row as { unit?: string }).unit ?? known(doc, (row as { value: unknown }).value)?.unit };
  if (row !== undefined && row !== "none") return { src: String(row), unit: known(doc, row)?.unit };
  const [r] = n.type === "arrow" && raw.vec ? [{ src: raw.vec.map(String), unit: undefined, signed: false }] : (n.vocab?.legend?.(n) ?? []);
  if (!r) return undefined;
  const parts = r.src.filter((s) => !/^\s*-?0*\.?0*\s*$/.test(s));
  const bare = parts.length === 1 ? parts[0].replace(/^\s*-/, "") : "";
  return { src: parts.length > 1 ? `hypot(${parts.join(", ")})` : r.signed ? parts[0] : `abs(${parts[0] ?? 0})`, unit: known(doc, bare)?.unit ?? r.unit };
}
/** Everything that the reading of a probe can depend on. Its place may be that of a node, which has formulas of its own. */
function depsOf(doc: StemDoc, id: string, scope: Scope, out: Set<number>): void {
  const seen = new Set<string>();
  const inner = new Scope(scope, true);
  for (const n of PLACE) inner.add(n);
  const top = scope.size.n;
  const visit = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const go = (x: unknown): void => {
      if (x && typeof x === "object") return Object.values(x).forEach(go);
      if (typeof x !== "string") return;
      const to = x.split(".")[0];
      if (Object.hasOwn(doc.nodes, to)) return visit(to);
      try {
        for (const d of compile(x, inner).deps) if (d < top) out.add(d);
      } catch {
        // Words, colours and the names of copies are no formulas
      }
    };
    for (const [k, x] of Object.entries(doc.nodes[id])) if (!["type", "about", "label", "drag", "unit"].includes(k)) go(x);
  };
  visit(id);
}

/** The value at a place, in the space that `at` is given in. */
function valueAt(n: CNode, q: readonly number[], e: Env): number {
  const { slots } = n.scope;
  PLACE.forEach((k, i) => (e[slots.get(k)!] = q[i]));
  return (n.p.gives as Fn)(e);
}
const leadsOf = (n: CNode) => n.p.leads as [Fn[], Fn[]] | undefined;
const spotOf = (n: CNode, e: Env): V3 => (n.p.at ? v3(n.p.at as Fn[], e) : [0, 0, 0]);
/** Reads it in any environment. Values that are kept belong to the picture, so nobody counts here. */
function read(n: CNode, e: Env): number {
  const was = n.chain.map((c) => c.keep.at);
  n.chain.forEach((c) => (c.keep.at = -1));
  const ends = leadsOf(n);
  const v = ends && n.p.placed ? valueAt(n, v3(ends[0], e), e) - valueAt(n, v3(ends[1], e), e) : valueAt(n, spotOf(n, e), e);
  n.chain.forEach((c, i) => (c.keep.at = was[i]));
  return v;
}

/** Values over the run, and the ends of a scale that holds them. Worked out again when a setting changes. */
type Kept = { set?: Float64Array; ends?: [number, number]; gap?: number; v?: Float64Array; env?: Env };
function fresh(kit: Draw, k: Kept): boolean {
  const { settings } = kit.scene;
  if (k.set && settings.every((s, i) => k.set![i] === kit.e[s])) return false;
  k.set = Float64Array.from(settings, (s) => kit.e[s]);
  k.ends = k.v = undefined;
  return true;
}
function at(n: CNode, kit: Draw, k: Kept, t: number): number {
  const env: Env = (k.env ??= new Float64Array(kit.e.length));
  env.set(kit.e);
  env.flat = kit.e.flat;
  kit.sim.fill(env, t);
  return read(n, env);
}
function endsOf(n: CNode, kit: Draw, k: Kept): [number, number] {
  const range = n.p.range as Fn[] | undefined;
  if (range) return [range[0](kit.e), range[1](kit.e)];
  if (k.ends) return k.ends;
  let [lo, hi] = [0, 0];
  const T = kit.sim.duration;
  for (let i = 0; i <= (T ? 48 : 0); i++) {
    const v = T ? at(n, kit, k, (T * i) / 48) : read(n, kit.e);
    if (Number.isFinite(v)) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
  }
  hi = hi > 0 ? nice(hi) : 0;
  lo = lo < 0 ? -nice(-lo) : 0;
  return (k.ends = hi > lo ? [lo, hi] : [0, 1]);
}

// ------------------------------------------------------------------ how it looks

const DARK: RGB = [0.012, 0.014, 0.016];
const PAPER: RGB = [0.86, 0.86, 0.84];
const flatly = (flat: number): Surface => ({ ...painted, glow: 0.55 + 0.45 * flat });
const NEEDLE: [number, number][] = [[-0.2, -0.05], [0, -0.075], [1, -0.012], [1, 0.012], [0, 0.075], [-0.2, 0.05]];

/** An instrument stands upright and looks to where the reader starts. x is right and y is up on its face. */
class Face {
  readonly m: M4;
  readonly kit: Draw;
  readonly id: string;
  readonly alpha: number;
  constructor(id: string, kit: Draw, at: V3, alpha: number) {
    const v = kit.sim.p.doc.view ?? {};
    const D = Math.PI / 180;
    const f = kit.flat;
    this.m = compose(at, [-mix(v.pitch ?? 20, v.flat?.pitch ?? 0, f) * D * mix(0.6, 1, f), mix(v.yaw ?? -28, v.flat?.yaw ?? 0, f) * D, 0], [1, 1, 1]);
    [this.id, this.kit, this.alpha] = [id, kit, alpha];
  }
  put(geo: G.Geo, x: number, y: number, z: number, color: RGB, look: Surface = flatly(this.kit.flat), more: M4 = ident()): void {
    const m = ident();
    [m[12], m[13], m[14]] = [x, y, z];
    this.kit.put(geo, mul(mul(this.m, m), more), this.alpha, 0, look, color);
  }
  /** A disc that looks at the reader. */
  disc(x: number, y: number, z: number, r: number, h: number, color: RGB, look?: Surface): void {
    this.put(G.rod(this.kit.sides(20, 48)), x, y, z, color, look, along([0, 0, 0], [0, 0, 1], 1, [2 * r, h, 2 * r]));
  }
  line(pts: readonly number[], w: number, color: RGB, alpha = 1): void {
    const p = new Float32Array((pts.length / 2) * 3);
    for (let k = 0; k * 2 < pts.length; k++) p.set(this.on(pts[k * 2], pts[k * 2 + 1]), k * 3);
    this.kit.out.push({ t: "line", node: this.id, p, c: [color[0], color[1], color[2], this.alpha * alpha], width: w, dash: false });
  }
  /** Just in front of the face. */
  on(x: number, y: number, z = 0.62 * this.kit.u): V3 {
    return apply(this.m, x, y, z);
  }
}
const metal = (kit: Draw): RGB => (kit.theme.dark ? onDark(materials.steel.color) : materials.steel.color);

type Shown = { v: number; ends: [number, number]; share: number; tone: RGB; hidden: boolean };
/** A round dial. Its needle goes over three quarters of the face, or over half of it for a speed. */
function dial(face: Face, R: number, look: Look, s: Shown): void {
  const { kit } = face;
  const { u, theme } = kit;
  const [paper, ink] = theme.dark ? [DARK, PAPER] : [PAPER, DARK];
  face.disc(0, 0, 0, R, u * 0.9, metal(kit), materials.steel);
  face.disc(0, 0, u * 0.3, R * 0.88, u * 0.5, paper);
  const [from, sweep] = look === "speed" ? [Math.PI, Math.PI] : [Math.PI * 1.25, Math.PI * 1.5];
  const y0 = look === "speed" ? -R * 0.18 : 0;
  const spot = (a: number, r: number) => [Math.cos(a) * r * R, y0 + Math.sin(a) * r * R];
  const n = 10;
  const step = kit.small ? 2 : 1;
  for (let k = 0; k <= n; k += step) {
    const a = from - (sweep * k) / n;
    face.line([...spot(a, k % 5 ? 0.7 : 0.62), ...spot(a, 0.79)], k % 5 ? 1.2 : 2, ink, k % 5 ? 0.6 : 0.9);
  }
  // Where zero is, when values go to both sides of it
  const [lo, hi] = s.ends;
  const at = (share: number) => from - sweep * share;
  const zero = lo < 0 && hi > 0 ? -lo / (hi - lo) : lo >= 0 ? 0 : 1;
  if (!s.hidden && Math.abs(s.share - zero) > 0.004) {
    const [a, b] = [at(zero), at(s.share)];
    const m = Math.max(2, Math.ceil(Math.abs(a - b) / 0.12));
    face.line(Array.from({ length: m + 1 }, (_, k) => spot(a + ((b - a) * k) / m, 0.79)).flat(), kit.small ? 3 : 3.5, s.tone);
  }
  const a = at(s.hidden ? zero : s.share);
  face.put(G.extrude(NEEDLE, [], 0.03), 0, y0, u * 0.62, s.hidden ? ink : s.tone, undefined, compose([0, 0, 0], [0, 0, a], [R * 0.68, R, u * 3]));
  face.disc(0, y0, u * 0.66, R * 0.1, u * 0.3, ink);
}
/** A tube with something that rises in it: mercury, or the hand of a spring balance. */
function column(face: Face, H: number, look: Look, s: Shown): void {
  const { kit } = face;
  const { u, theme } = kit;
  const w = H * (look === "force" ? 0.15 : 0.085);
  const [paper, ink] = theme.dark ? [DARK, PAPER] : [PAPER, DARK];
  const rod = G.rod(kit.sides(12, 28));
  const [y0, y1] = [w * 2.1, H * 0.95];
  const y = mix(y0, y1, s.hidden ? 0 : s.share);
  const bar = (x: number, a: number, b: number, r: number, z: number, c: RGB, l?: Surface) => face.put(rod, x, (a + b) / 2, z, c, l, compose([0, 0, 0], [0, 0, 0], [2 * r, b - a, 2 * r]));
  if (look === "thermometer") {
    bar(0, w, H, w, 0, theme.dark ? [0.1, 0.11, 0.12] : [0.78, 0.8, 0.82]);
    face.put(G.ball(kit.sides(12, 28)), 0, H, 0, theme.dark ? [0.1, 0.11, 0.12] : [0.78, 0.8, 0.82], undefined, scaled(ident(), 2 * w, 2 * w, 2 * w));
    face.put(G.ball(kit.sides(14, 32)), 0, 0, 0, s.tone, undefined, scaled(ident(), w * 3.4, w * 3.4, w * 3.4));
    bar(0, 0, Math.max(y, w * 1.8), w * 0.5, w * 0.72, s.tone);
  } else {
    // A spring balance: a case with a scale, a hook at the place where it pulls
    bar(0, w * 1.6, H, w, 0, metal(kit), materials.steel);
    face.put(G.box(), 0, (y0 + y1) / 2, w * 0.7, paper, undefined, scaled(ident(), w * 1.35, y1 - y0 + w * 0.5, w * 0.8));
    bar(0, 0, w * 1.7, w * 0.22, 0, metal(kit), materials.steel);
    face.put(G.ball(kit.sides(12, 24)), 0, 0, 0, s.tone, undefined, scaled(ident(), w * 0.9, w * 0.9, w * 0.9));
    face.put(G.box(), 0, y, w * 1.15, s.tone, undefined, scaled(ident(), w * 1.5, Math.max(H * 0.02, u * 0.35), w * 0.3));
  }
  for (let k = 0; k <= 10; k += kit.small ? 2 : 1) {
    const h = mix(y0, y1, k / 10);
    const [a, b] = look === "force" ? [-w * 0.62, -w * (k % 5 ? 0.3 : 0.05)] : [w * 1.25, w * (k % 5 ? 1.8 : 2.3)];
    const c = look === "force" ? ink : theme.tones.ink;
    const p = new Float32Array(6);
    p.set(face.on(a, h, look === "force" ? w * 1.2 : w * 0.4));
    p.set(face.on(b, h, look === "force" ? w * 1.2 : w * 0.4), 3);
    kit.out.push({ t: "line", node: face.id, p, c: [c[0], c[1], c[2], face.alpha * (k % 5 ? 0.6 : 0.9)], width: k % 5 ? 1.2 : 1.8, dash: false });
  }
}
/** A screen with the values of the last seconds. */
function scope(n: CNode, face: Face, W: number, H: number, s: Shown, k: Kept): void {
  const { kit } = face;
  const { u, sim, e, theme } = kit;
  const T = sim.duration;
  const now = e[sim.p.t];
  const last = Math.max(1e-9, n.p.last ? (n.p.last as Fn)(e) : T);
  face.put(G.box(), 0, 0, 0, metal(kit), materials.steel, scaled(ident(), W, H, u));
  face.put(G.box(), 0, 0, u * 0.4, DARK, undefined, scaled(ident(), W - u * 1.3, H - u * 1.3, u * 0.5));
  const [w, h] = [W - u * 2.4, H - u * 2.6];
  const grid: RGB = [0.25, 0.3, 0.31];
  const y = (v: number) => (clamp((v - s.ends[0]) / (s.ends[1] - s.ends[0]), -0.04, 1.04) - 0.5) * h;
  const x = (t: number) => ((t - now) / last + 0.5) * w;
  for (let i = 0; i <= 4; i++) face.line([(i / 4 - 0.5) * w, -h / 2, (i / 4 - 0.5) * w, h / 2], 1, grid, 0.55);
  for (const v of [s.ends[0], ...(s.ends[0] < 0 && s.ends[1] > 0 ? [0] : []), s.ends[1]]) face.line([-w / 2, y(v), w / 2, y(v)], v === 0 ? 1.6 : 1, grid, v === 0 ? 1 : 0.55);
  if (s.hidden) return;
  // Values on an even grid of times. They stay while time goes on, so a frame asks for one or two new ones
  const gap = Math.max(last / 150, T / 6000);
  if (!k.v || k.gap !== gap) [k.v, k.gap] = [new Float64Array(Math.floor(T / gap) + 2).fill(NaN), gap];
  const pts: number[] = [];
  const add = (t: number, v: number) => Number.isFinite(v) && pts.push(x(t), y(v));
  const first = Math.max(0, now - last);
  add(first, at(n, kit, k, first));
  for (let i = Math.floor(first / gap) + 1; i * gap < now; i++) {
    if (Number.isNaN(k.v[i])) k.v[i] = at(n, kit, k, i * gap);
    add(i * gap, k.v[i]);
  }
  add(now, s.v);
  const bright = theme.dark || Math.max(...s.tone) > 0.45 ? s.tone : (s.tone.map((c) => 0.25 + c * 0.75) as RGB);
  if (pts.length > 2) face.line(pts, 2.5, bright);
  const m = ident();
  if (pts.length) {
    const r = u * (kit.small ? 1.2 : 0.8);
    m.set(scaled(m, r, r, r));
    face.put(G.ball(kit.sides(8, 16)), pts[pts.length - 2], pts[pts.length - 1], u * 0.62, bright, undefined, m);
  }
}

/** Its name and its reading. Words with a value in them are the author's own. */
function wordsOf(n: CNode, hidden: boolean): Words {
  const value = n.p.says as Part;
  const out: Words = {};
  for (const [l, ps] of Object.entries(n.label ?? { "": [] })) {
    const mine = ps.some((q) => q.t === "value");
    const name = mine ? [] : ps.length ? [...ps, { t: "text", s: " " } as Part] : [];
    out[l] = hidden ? [...name, { t: "text", s: "?" }] : mine ? ps : [...name, value];
  }
  return out;
}

function drawProbe(n: CNode, kit: Draw): void {
  const { e, u, small, theme, out } = kit;
  const { p, raw } = n;
  const me = kit.home() as Kept & { back?: M4 };
  fresh(kit, me);
  const look = lookOf(raw);
  const hidden = !!raw.secret && kit.asking;
  const v = read(n, e);
  const { slots } = n.scope;
  spotOf(n, e).forEach((x, i) => (e[slots.get(PLACE[i])!] = x));
  e[slots.get("reading")!] = v;
  const says = (hidden ? (p.unsaid ??= wordsOf(n, true)) : (p.said ??= wordsOf(n, false))) as Words;
  const field = fieldAt(n as FieldNode, { ...kit, settings: kit.scene.settings, words: () => {} }, spotOf(n, e));
  const tone = toneOf(raw);
  const color = theme.tones[tone];
  const alpha = kit.alpha;
  const size = (p.size ? Math.max(0, (p.size as Fn)(e)) : 1) * u;
  const words = (at: V3, side: string, w = says, key = "", more: { tone?: Tone; size?: number } = {}) => kit.say(at, side, w, { tone, alpha, key, ...more });
  // The node stands at its own place. Other places are given in its group
  const here = own(p, e);
  const back = here ? invert(here) : ident();
  const inGroup = (q: V3, z = 0) => apply(kit.m, ...apply(back, q[0], q[1], q[2] + z));
  const line = (pts: readonly V3[], w: number, c: RGB, al = 1, dash = false) => out.push({ t: "line", node: n.id, p: Float32Array.from(pts.flat()), c: [c[0], c[1], c[2], alpha * al], width: w, dash });
  const dot = (q: V3, r: number, c: RGB, al = 1) => kit.put(G.ball(kit.sides(10, 20)), scaled(compose(q, [0, 0, 0], [1, 1, 1]), 2 * r, 2 * r, 2 * r), alpha * al, 0, painted, c);

  if (p.stops && !kit.coarse) {
    const now = Math.round((p.stop as Fn)(e));
    (p.stops as Fn[][]).forEach((q, i) => i !== now && dot(inGroup(v3(q, e), field.z), u * (small ? 0.9 : 0.55), theme.tones.muted, 0.75));
  }
  p.risen = field.z;
  const spot = apply(kit.m, 0, 0, field.z);
  const ends = leadsOf(n);
  // The words of two probes with a line between them stand at its outer ends
  const rival = p.other ?? p.rival;
  const there = rival && kit.where((rival as CNode).id);
  const away = there ? (there[0] > spot[0] ? -1 : 1) : 0;
  if (look === "ring" && !ends) {
    if (n.parent?.type === "fieldmap") drawField(n as FieldNode, { ...kit, settings: kit.scene.settings, alpha: kit.fade, words: (at, side, _own, opacity = 1) => {
      if (away) [at, side] = [[away * Math.abs(at[0]), at[1], at[2]], away > 0 ? "right" : "left"];
      kit.say(at, side, says, { alpha: kit.fade * opacity });
    } });
    else {
      const R = size * (small ? 2.4 : 1.5);
      const face = new Face(n.id, kit, spot, alpha);
      const ring = Array.from({ length: 33 }, (_, k) => face.on(Math.cos((k / 16) * Math.PI) * R, Math.sin((k / 16) * Math.PI) * R, 0));
      line(ring, 5.5, theme.dark ? [0.02, 0.02, 0.02] : [1, 1, 1]);
      line(ring.map((_, k) => face.on(Math.cos((k / 16) * Math.PI) * R, Math.sin((k / 16) * Math.PI) * R, u * 0.25)), 2.5, color);
      dot(spot, R * 0.42, color);
      words(apply(invert(kit.m), ...face.on((away || 1) * R, 0, 0)), away < 0 ? "left" : "right");
    }
  } else if (Number.isFinite(v) || hidden) instrument();
  else dot(spot, u, theme.tones.muted);
  if (p.other && !hidden) apart();

  function instrument(): void {
    const scale = endsOf(n, kit, me);
    const s: Shown = { v, ends: scale, share: clamp((v - scale[0]) / (scale[1] - scale[0] || 1), -0.02, 1.02), tone: color, hidden };
    const tall = look === "thermometer" || look === "force";
    const R = size * (look === "scope" ? (small ? 11 : 7.5) : small ? 7.6 : 4.8);
    const [W, H] = look === "scope" ? [R * 2.9, R * 1.7] : tall ? [0, size * (small ? 21 : 14)] : [2 * R, 2 * R];
    const free = !ends || !p.set;
    const aside: V3 = p.aside ? v3(p.aside as Fn[], e) : tall || !free ? [0, 0, 0] : [0, H / 2 + size * (small ? 5 : 3.4), 0];
    // Its size follows the screen, and the place must not be under it on a phone
    if (p.aside && !tall && len(aside) > u * 0.5) {
      const d = unit(aside);
      const least = Math.min((W / 2) / (Math.abs(d[0]) || 1e-9), (H / 2) / (Math.abs(d[1]) || 1e-9), look === "scope" ? Infinity : R) + size * 3;
      if (len(aside) < least) for (let i = 0; i < 3; i++) aside[i] = d[i] * least;
    }
    const under = !tall && aside[1] < -0.5 * len(aside) - 1e-9;
    // On a map it stands a little towards the reader, or the map would cut through it in the round
    const out = n.parent?.type === "fieldmap" && !p.aside ? new Face(n.id, kit, spot, 1).m : null;
    if (out) for (let i = 0; i < 3; i++) aside[i] += out[8 + i] * R * 1.2 * (1 - kit.flat);
    const body = spot.map((x, i) => x + aside[i]) as V3;
    const face = new Face(n.id, kit, body, alpha);
    const far = len(aside) > u * 0.5;
    const back = invert(kit.m);
    const beside = (x: number, y: number) => apply(back, ...face.on(x, y));
    if (ends) {
      // From its two sockets, each in the colour that electricians use
      ends.forEach((q, i) => {
        const to = inGroup(v3(q, e), field.z);
        const x = (i ? 0.45 : -0.45) * (look === "scope" ? W * 0.5 : R);
        const from = face.on(x, -(look === "scope" || tall ? H / 2 : R * 0.86), 0);
        const c = i ? theme.tones.ink : theme.tones.hot;
        const drop = Math.max(size * 2, len(sub(to, from)) * 0.3);
        const [a, b] = [from, to].map((w) => [w[0], w[1] - (w === from ? drop : 0), w[2]] as V3);
        line(Array.from({ length: 21 }, (_, k) => [0, 1, 2].map((j) => {
          const t = k / 20;
          return (1 - t) ** 3 * from[j] + 3 * (1 - t) ** 2 * t * a[j] + 3 * (1 - t) * t * t * mix(b[j], a[j], 0.25) + t ** 3 * to[j];
        }) as V3), small ? 2 : 2.5, c);
        dot(to, u * (small ? 1.1 : 0.75), c);
      });
    } else if (far) {
      const d = unit(aside);
      const reach = tall ? 0 : Math.min(len(aside), look === "scope" ? Math.min((W / 2) / (Math.abs(d[0]) || 1e-9), (H / 2) / (Math.abs(d[1]) || 1e-9)) : R);
      line([spot, body.map((x, i) => x - d[i] * reach) as V3], small ? 2 : 2.5, theme.tones.muted);
      dot(spot, size * (small ? 1.2 : 0.8), color);
    }
    if (look === "scope") {
      scope(n, face, W, H, s, me);
      return words(beside(0, under ? -H / 2 : H / 2), under ? "bottom" : "top");
    }
    if (tall) {
      column(face, H, look, s);
      return words(beside(0, H * 1.03), "top");
    }
    dial(face, R, look, s);
    const letter = LETTER[look];
    if (letter) kit.say(beside(0, -R * 0.45), "center", letter, { tone: "ink", alpha, key: "letter", size: 0.85 });
    // Above it, unless its leader goes that way
    words(beside(0, under ? -R : R), under ? "bottom" : "top");
  }
  /** A line to another probe with the difference of the two readings. */
  function apart(): void {
    const to = kit.where((p.other as CNode).id);
    if (!to) return;
    line([spot, to], small ? 1.5 : 1.8, theme.tones.ink, 0.8, true);
    const mid = spot.map((x, i) => (x + to[i]) / 2) as V3;
    const level = Math.abs(to[0] - spot[0]) > Math.abs(to[1] - spot[1]);
    words(apply(invert(kit.m), ...mid), level ? "top" : "right", { "": [{ t: "text", s: "Δ " }, p.differs as Part] }, "apart", { tone: "ink" });
  }
}

// ------------------------------------------------------------------ hands

type Raw = { at?: unknown; slide?: string; stop?: unknown; stops?: unknown };
/** A probe that stands at parameters follows the hand: freely, along its way, or from stop to stop. */
export function pullsOf(doc: StemDoc, id: string): Pull[] {
  const n = doc.nodes[id] as (Raw & { type: string }) | undefined;
  if (n?.type !== "probe") return [];
  const one = param(doc, n.slide) ?? (n.stops ? param(doc, n.stop) : undefined);
  if (one) return [{ param: one, along: "x", gain: 1 }];
  if (!Array.isArray(n.at)) return [];
  return n.at.slice(0, 3).flatMap((v, i) => (param(doc, v) ? [{ param: param(doc, v)!, along: "xyz"[i], gain: 1 }] : [])).slice(0, 2);
}
/** How far a point lies from a line of sight. */
const off = (q: V3, o: V3, d: V3) => len(cross(sub(q, o), d)) / (len(d) || 1);

function reachOf(doc: StemDoc, n: CNode, from: V3, dir: V3, e: Env, fill?: (e: Env) => void): Record<string, number> | null {
  const raw = n.raw as Raw;
  const { p } = n;
  const here = own(p, e) ?? ident();
  const back = invert(here);
  const z = (p.risen as number | undefined) ?? 0;
  const near = (q: V3) => off(apply(back, q[0], q[1], q[2] + z), from, dir);
  const best = (n: number, f: (k: number) => number) => {
    let [k, low] = [0, Infinity];
    for (let i = 0; i <= n; i++) {
      const v = f(i);
      if (v < low) [k, low] = [i, v];
    }
    return k;
  };
  const stop = raw.stops ? param(doc, raw.stop) : undefined;
  if (stop) {
    const all = p.stops as Fn[][];
    return { [stop]: best(all.length - 1, (k) => near(v3(all[k], e))) };
  }
  const slide = param(doc, raw.slide);
  if (slide) {
    const { min = 0, max = 1 } = doc.params![slide];
    const env = new Float64Array(e) as Env;
    [env.flat, env.fields] = [e.flat, e.fields];
    const slot = n.scope.find(slide)!;
    const f = (v: number) => {
      env[slot] = v;
      fill?.(env);
      return near(v3(p.at as Fn[], env));
    };
    // The nearest of many places, and then the best one between its neighbours
    const N = 60;
    const k = best(N, (i) => f(min + ((max - min) * i) / N));
    let [a, b] = [k - 1, k + 1].map((i) => clamp(min + ((max - min) * i) / N, min, max));
    for (let i = 0; i < 24; i++) {
      const [c, d] = [a + (b - a) * 0.382, a + (b - a) * 0.618];
      if (f(c) < f(d)) b = d;
      else a = c;
    }
    return { [slide]: (a + b) / 2 };
  }
  const ways = pullsOf(doc, n.id);
  if (!ways.length) return null;
  // On the plane of its two directions through the place where it stands, or on its one line
  const axis = (a: string) => ["x", "y", "z"].map((k) => +(k === a)) as V3;
  const o: V3 = [0, 0, z];
  let q: V3;
  if (ways.length === 2) {
    const nor = cross(axis(ways[0].along), axis(ways[1].along));
    const s = dot(nor, dir);
    if (Math.abs(s) < 0.02 * len(dir)) return null;
    const t = dot(nor, sub(o, from)) / s;
    q = from.map((v, i) => v + dir[i] * t) as V3;
  } else {
    const a = axis(ways[0].along);
    const [ad, dd, w] = [dot(a, dir), dot(dir, dir), sub(o, from)];
    const s = dd - ad * ad;
    if (s < 1e-6 * dd) return null;
    const t = (ad * dot(w, dir) - dd * dot(w, a)) / s;
    q = a.map((v, i) => o[i] + v * t) as V3;
  }
  const to = apply(here, q[0], q[1], q[2] - z);
  return Object.fromEntries(ways.map((w) => [w.param, to["xyz".indexOf(w.along)]]));
}

// ------------------------------------------------------------------ the vocabulary

/** What it is called when it has no label: the name of what it reads. */
const calledBy = (doc: StemDoc, raw: Record<string, unknown>): Text | undefined => known(doc, raw.value)?.label;

export const probes: Vocab = {
  name: "Probes and sensors",
  turns: true,
  types: {
    probe: {
      doc: "An instrument that reads one place: `value` at `at`, the map it is `on`, or what the node `of` shows. Every formula can use its reading as <probe>_value(), with _ for each - in its name: in a plot, a readout, the story or a check.",
      fields: {
        label: text("Its name. The reading stands after it. With a {value} of your own in it, only your words are shown; {reading} is what it reads, and px, py and pz are its place"),
        value: expr("What it reads. px, py and pz are its place, as in `at`: \"p0 + rho*g*(h - py)\", \"T(px)\". Any value of the model will do"),
        of: node([], "Reads what this node shows in the legend, such as the size of an arrow, and stands there unless it has `at`"),
        on: node(["fieldmap"], "Reads this `fieldmap`, and lies on it. `at` is then a place on the map"),
        look: one(LOOKS, "ring: a mark with its reading, by default. thermometer: its bulb is at the place. gauge, speed: a dial. voltmeter, ammeter: a dial with two leads, `from` and `to`. force: a spring balance. scope: a screen with the last seconds"),
        from: place("Red lead: a place, a node or a port. With px, py or pz in `value` the reading is the value here less the value at `to`"), to: place("Other lead"),
        slide: expr("The parameter that a hand changes when it drags the probe. It moves along the way that `at` gives for that parameter: \"at\": [\"s\", \"height(s)\"], \"slide\": \"s\". Not needed when `at` has parameters by themselves, as in [\"qx\", \"qy\"]"),
        stops: list(place(), "The only places where it can stand, in place of `at`. Nodes and ports will do", { min: 2 }),
        stop: expr("Which of the `stops` it stands at, 0 for the first. A parameter with step 1, so that a hand can drag it from stop to stop"),
        range: f("span", "Values at both ends of its scale. Found from the whole run by default. Give it when readers move the probe or compare settings"),
        unit: f("string", "Unit of the reading, when `value` is a formula. A plain name brings its own"),
        digits: f("number", "Significant digits, 3 by default"),
        last: expr("Seconds on the screen of a scope, the whole run by default"),
        minus: node(["probe"], "Another probe. Draws a line to it with the difference of the two readings, which is also <probe>_minus()"),
        secret: f("bool", "Shows ? while a question of the story waits, so that it does not give the answer away"),
        aside: vec("From the place to the middle of the instrument, in the scene. A dial stands above the place by default. Move it to where there is room. It never comes so close that it covers the place"),
        size: expr("Size factor, 1 by default"),
        tone: one(TONES, "accent by default, and hot, force or velocity for those looks"), side: side("Where the words of a ring stand"), opacity: expr("0 to 1"),
      },
      oneOf: [["value", "of"], ["at", "stops"]],
      locals: [...PLACE, "reading"], start: { value: "20 + 5*px", unit: "°C", look: "thermometer", at: [0.1, 0.05], range: [0, 40] }, tone: "accent", sign: "dot",
      words: "sensor instrument measure read meter thermometer pressure gauge voltmeter ammeter dynamometer speedometer oscilloscope tag",
    },
  },
  gives: ["value", "minus"],
  model: (doc, scope, _compile, err) => {
    const out = new Map<string, Work>();
    const all = Object.entries(doc.nodes).filter(([, n]) => n?.type === "probe");
    for (const [id, n] of all) {
      const run: Reading = { deps: new Set() };
      out.set(id, run);
      const add = (end: string, f: Fn) => {
        const name = `${nameOf(id)}_${end}`;
        if (scope.fns.has(name) || scope.has(name)) return err(`nodes.${id}`, `Choose another name. ${name} is taken`);
        scope.fns.set(name, { args: [], slots: [], deps: run.deps, native: true, ast: { k: "sym", name: "none", pos: 0 }, body: f });
      };
      add("value", (e) => run.read?.(e) ?? NaN);
      if (n.minus !== undefined) add("minus", (e) => run.apart?.(e) ?? NaN);
    }
    // A probe can read another one, so the names come first
    const t = scope.find("t");
    for (const [id] of all) {
      const { deps } = out.get(id) as Reading;
      depsOf(doc, id, scope, deps);
      if (!deps.size && t !== undefined) deps.add(t);
    }
    for (const [id, n] of all) for (const k of ["of", "minus"]) (out.get(String(n[k])) as Reading | undefined)?.deps.forEach((d) => (out.get(id) as Reading).deps.add(d));
    return out;
  },
  carrier: (raw, c) => (c.doc.nodes[String(raw.on)]?.type === "fieldmap" ? c.make(String(raw.on)) : undefined),
  compile: (n, c) => {
    const { raw, p, scope } = n;
    const { doc, path } = c;
    const map = n.parent?.type === "fieldmap" ? (n.parent as FieldNode) : undefined;
    const look = lookOf(raw);
    c.followAll();
    p.docOf = doc;
    if (raw.value === undefined && raw.of === undefined && raw.on === undefined) c.err(path, "A probe needs something to read", 'Give it `value`, such as "T(px)", or `of` with a node, or `on` with a fieldmap');
    if (!raw.from !== !raw.to) c.err(path, "A probe has two leads or none", "Give it `from` and `to`");
    if (raw.stops && raw.stop === undefined) c.err(`${path}.stops`, "Which of the stops it stands at is not given", 'Add `stop` with a parameter: { "value": 0, "min": 0, "max": 2, "step": 1 }');
    if (!raw.stops && raw.stop !== undefined) c.err(`${path}.stop`, "`stop` counts `stops`, and there are none", "Add `stops`, a list of places");
    // An unknown name has its error already
    if (raw.slide !== undefined && !param(doc, raw.slide) && (typeof raw.slide !== "string" || c.slots([raw.slide]).length)) c.err(`${path}.slide`, `"${raw.slide}" is not a parameter`, `Parameters: ${Object.keys(doc.params ?? {}).join(", ") || "none yet"}`);
    if (raw.slide !== undefined && !raw.at) c.err(`${path}.slide`, "The probe has no way to slide along", `Give \`at\` with the parameter in it: ["${raw.slide}", 0]`);
    if (look === "scope" && !doc.time) c.err(`${path}.look`, "A scope shows how a value changes in time, and this document has none", "Add `time`, or use the look gauge");
    // Where it stands
    if (p.stops) {
      const [all, k] = [p.stops as Fn[][], p.stop as Fn | undefined];
      const which = (e: Env) => all[clamp(Math.round(k?.(e) ?? 0), 0, all.length - 1) || 0];
      p.at = [0, 1, 2].map((i) => (e: Env) => {
        const q = which(e);
        // The place of a node is worked out with its first number
        return i ? (q[0](e), q[i](e)) : q[0](e);
      });
    }
    p.set = !!p.at;
    if (p.from && p.to) {
      const ends = [p.from, p.to] as [Fn[], Fn[]];
      p.leads = ends;
      p.at ??= [0, 1, 2].map((i) => (e: Env) => (v3(ends[0], e)[i] + v3(ends[1], e)[i]) / 2);
    } else if (raw.of !== undefined && !p.at) p.at = c.place(String(raw.of), `${path}.of`);
    delete p.from;
    delete p.to;
    // What it reads
    const of = raw.of !== undefined && String(raw.of) !== n.id ? c.follow(String(raw.of)) : undefined;
    let shown = of && (of.type === "probe" ? { src: `${nameOf(of.id)}_value()`, unit: of.p.unitOf as string | undefined } : shownBy(of, doc));
    if (of && !shown) {
      c.err(`${path}.of`, `"${of.id}" shows no value`, "Give that node a `legend` with the value, or give the probe `value` in place of `of`");
      shown = { src: "0" };
    }
    const own = raw.value !== undefined ? (p.value as Fn) : shown && c.formula(shown.src, `${path}.of`);
    const [sx, sy] = [scope.slots.get("px")!, scope.slots.get("py")!];
    p.gives = own ?? (map ? (e: Env) => {
      const [x, y] = [map.scope.slots.get("px")!, map.scope.slots.get("py")!];
      [e[x], e[y]] = [e[sx], e[sy]];
      const w = map.p.where as Fn | undefined;
      return w && !(w(e) > 0) ? NaN : (map.p.value as Fn)(e);
    } : () => NaN);
    p.placed = !own || c.slots([raw.value]).some((s) => PLACE.some((k) => scope.slots.get(k) === s));
    p.unitOf = raw.unit ?? (raw.value !== undefined ? known(doc, raw.value)?.unit : (shown?.unit ?? map?.raw.unit));
    const slot = scope.slots.get("reading")!;
    p.says = { t: "value", src: "reading", f: (e) => e[slot], unit: p.unitOf, digits: (raw.digits as number | undefined) ?? 3, deps: new Set() } satisfies Part;
    const run = c.program.runs.get(n.id) as Reading;
    run.read = (e) => read(n, e);
    run.deps.forEach((d) => c.deps.add(d));
    if (raw.minus !== undefined && raw.minus !== n.id) {
      const other = c.follow(String(raw.minus));
      if (other?.type === "probe") {
        p.other = other;
        other.p.rival ??= n;
        run.apart = (e) => read(n, e) - read(other, e);
        p.differs = { t: "value", src: `${nameOf(n.id)}_minus()`, f: run.apart, unit: p.unitOf, ...(isTemperature(p.unitOf as string | undefined) && { gap: true }), digits: (raw.digits as number | undefined) ?? 3, deps: new Set() } satisfies Part;
      }
    }
    // The hand takes hold of it where it stands
    const [pull] = pullsOf(doc, n.id);
    if (pull) p.drag ??= { param: pull.param };
  },
  screen: (n) => lookOf(n.raw) !== "ring" || !!n.p.leads,
  draw: drawProbe,
  legend: (n, name) => {
    const { raw, p } = n;
    const doc = n.p.docOf as StemDoc | undefined;
    const label = name ?? (doc && calledBy(doc, raw));
    const id = nameOf(n.id);
    const unit = p.unitOf as string | undefined;
    // A bare mark on a map has the scale of the map beside it
    if (n.parent?.type === "fieldmap" && !label && raw.value === undefined) return [];
    return [{ src: [`${id}_value()`], label, unit, signed: true, tone: toneOf(raw) }, ...(p.other ? [{ src: [`${id}_minus()`], label: typeof label === "string" ? `Δ ${label}` : "Difference", unit, signed: true, tone: "ink" as const }] : [])];
  },
  reads: (n) => [{ src: `${nameOf(n.id)}_value()`, unit: n.p.unitOf as string | undefined, secret: !!n.raw.secret }, ...(n.p.other ? [{ src: `${nameOf(n.id)}_minus()`, unit: n.p.unitOf as string | undefined, secret: !!n.raw.secret }] : [])],
  // It rises with its map
  hold: (n) => [0, 0, (n.p.risen as number | undefined) ?? 0],
  pulls: pullsOf,
  reach: reachOf,
};
