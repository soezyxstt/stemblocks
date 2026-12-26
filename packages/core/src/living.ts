/**
 * Living cells: a whole cell that is cut open, with its organelles and their names, the ions on both sides of a
 * membrane, a nerve cell (nerve.ts), and a vessel with red and white blood cells in its stream.
 * The membrane with channels and pumps, the simple vessel and the heart are in compartment.ts.
 */
import { rand, type Env, type Fn } from "./expr.ts";
import { clamp, compose, cross, len, mul, sub, unit, type V3 } from "./math.ts";
import { ENDS, expr, f, list, map, MAPS, obj, one, place, req, side, text, TONES } from "./form.ts";
import * as G from "./geo.ts";
import { painted, type RGB, type Tone } from "./look.ts";
import { axonOf, drawNeuron, nervePort, nerves, pale, pebble, type NerveWork } from "./nerve.ts";
import type { CNode, Draw, Props, Vocab, Words } from "./vocab.ts";

type P2 = readonly [number, number];
const num = (f: Fn | undefined, e: Env, d: number) => {
  const v = f ? f(e) : d;
  return Number.isFinite(v) ? v : d;
};
const wordsOf = (x: unknown, or: string): Words => (x === undefined ? { "": [{ t: "text", s: or }] } : (x as Words));

// ------------------------------------------------------------------ the whole cell

export const KINDS = ["animal", "plant", "bacterium"] as const;
export const ORGANELLES = ["nucleus", "roughER", "smoothER", "golgi", "mitochondrion", "lysosome", "centriole", "ribosome", "vacuole", "chloroplast", "nucleoid", "plasmid", "flagellum", "membrane", "cytoplasm", "wall"] as const;
type Organelle = (typeof ORGANELLES)[number];
const NAMES: Record<Organelle, string> = {
  nucleus: "Nucleus", roughER: "Rough ER", smoothER: "Smooth ER", golgi: "Golgi apparatus", mitochondrion: "Mitochondrion", lysosome: "Lysosome", centriole: "Centrioles", ribosome: "Ribosomes",
  vacuole: "Vacuole", chloroplast: "Chloroplast", nucleoid: "DNA", plasmid: "Plasmid", flagellum: "Flagellum", membrane: "Cell membrane", cytoplasm: "Cytoplasm", wall: "Cell wall",
};
const TONE: Record<Organelle, Tone> = {
  nucleus: "acceleration", roughER: "velocity", smoothER: "reaction", golgi: "moment", mitochondrion: "hot", lysosome: "force", centriole: "ink", ribosome: "ink",
  vacuole: "cold", chloroplast: "ok", nucleoid: "acceleration", plasmid: "force", flagellum: "muted", membrane: "current", cytoplasm: "muted", wall: "ok",
};
/** Where everything lies, as shares of the half width and half height: across, up, turn and size. The first one gets the name. */
type Spot = readonly [number, number, number?, number?];
const PLAN: Record<(typeof KINDS)[number], Partial<Record<Organelle, readonly Spot[]>>> = {
  animal: {
    ribosome: [[0.44, 0.34], [-0.36, 0.64], [-0.72, 0.18], [-0.24, -0.62], [0.5, -0.62], [0.72, 0.44], [0.14, 0.78], [-0.58, -0.24], [0.83, 0.06], [-0.07, -0.82], [-0.86, 0.02], [0.3, 0.52]],
    roughER: [[-0.12, 0.08]], smoothER: [[-0.62, -0.1, 0.2]], nucleus: [[-0.12, 0.08]], golgi: [[0.66, -0.2, 0.15]],
    mitochondrion: [[0.52, 0.6, -0.5], [-0.56, 0.48, 0.55], [-0.4, -0.62, -0.35], [0.2, -0.7, 0.2]], lysosome: [[-0.68, -0.4], [0.75, 0.24], [-0.1, 0.8]], centriole: [[0.18, 0.62, 0.4]],
  },
  plant: {
    vacuole: [[0.2, -0.06]], ribosome: [[-0.42, 0.18], [-0.7, 0.02], [-0.46, -0.3], [-0.9, 0.04], [-0.78, -0.42]],
    roughER: [[-0.66, 0.4, 0, 0.8]], nucleus: [[-0.66, 0.4, 0, 0.8]], golgi: [[-0.62, -0.18, 0.4, 0.8]],
    chloroplast: [[0.1, 0.8, 0.04], [0.62, 0.79, -0.06], [0.88, 0.24, 1.55], [0.4, -0.82, 0.05], [-0.62, -0.72, -0.35]], mitochondrion: [[-0.1, -0.83, 0.1, 0.85], [0.87, -0.5, 1.3, 0.85], [-0.2, 0.83, 0, 0.8]],
  },
  bacterium: {
    flagellum: [[-1, 0.12], [-1, -0.2]], nucleoid: [[0.02, 0.02]], plasmid: [[0.68, -0.2], [-0.66, 0.3, 0, 0.8]],
    ribosome: [[-0.4, 0.62], [-0.62, -0.22], [-0.2, -0.66], [0.12, 0.7], [0.4, -0.62], [0.56, 0.46], [0.84, 0.2], [-0.84, -0.12], [-0.78, 0.52], [0.7, -0.66], [0.3, 0.6], [-0.5, -0.6], [0.05, -0.74], [0.8, -0.1]],
  },
};
const SIZE: Record<(typeof KINDS)[number], P2> = { animal: [4.2, 3.2], plant: [4.4, 3.2], bacterium: [3.6, 1.6] };
const kindOf = (raw: Props) => (raw.kind ?? "animal") as (typeof KINDS)[number];
export function halfOf(n: CNode, e: Env): P2 {
  const d = SIZE[kindOf(n.raw)];
  return n.p.size ? [Math.max(0.01, n.p.size[0](e) / 2), Math.max(0.01, n.p.size[1](e) / 2)] : [d[0] / 2, d[1] / 2];
}
function evenly(p: readonly P2[], n: number): P2[] {
  const at = [0];
  for (let i = 0; i < p.length; i++) at.push(at[i] + Math.hypot(p[(i + 1) % p.length][0] - p[i][0], p[(i + 1) % p.length][1] - p[i][1]));
  let i = 0;
  return Array.from({ length: n }, (_, k): P2 => {
    const s = (k / n) * at.at(-1)!;
    while (at[i + 1] < s) i++;
    const f = (s - at[i]) / (at[i + 1] - at[i] || 1);
    const [a, b] = [p[i], p[(i + 1) % p.length]];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  });
}
/**
 * The outline as a share of the half size. `v` is the volume of the living part: an animal cell gets spikes
 * when it loses water, and a plant cell comes off its wall at the sides first.
 */
export function outlineOf(kind: (typeof KINDS)[number], v: number, [w, h]: P2, seg: number): P2[] {
  const g = Math.cbrt(Math.max(0.05, v));
  // A box with round corners, or a capsule, with its points at equal distances
  const ring = kind === "animal" ? undefined : evenly(G.rect(2 * w, 2 * h, Math.min(w, h) * (kind === "plant" ? 0.3 : 0.98), 12), seg);
  return Array.from({ length: seg }, (_, k): P2 => {
    const a = (k / seg) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    if (kind === "animal") {
      const r = g * (1 + (v > 1 ? 0.3 : 1) * (0.022 * Math.sin(3 * a + 1) + 0.016 * Math.sin(5 * a)) + Math.max(0, 1 - v) * 0.11 * Math.cos(16 * a));
      return [r * c, r * s];
    }
    const out = ring![k];
    const pull = Math.min(1, g) * (1 - Math.max(0, 1 - Math.min(1, g)) * (0.5 + 0.5 * Math.cos(6 * Math.atan2(out[1] / h, out[0] / w))) * 0.5);
    return [(out[0] / w) * pull, (out[1] / h) * pull];
  });
}
const shrunk = (p: readonly P2[], [w, h]: P2, d: number): P2[] => p.map(([x, y]) => [x * (1 - d / w), y * (1 - d / h)]);
/** The back of a cell: a bowl behind any outline that the middle can see. */
function bowl(p: readonly P2[], boxy: boolean): G.Geo {
  const [nu, nv] = [p.length, 8];
  const c = new Float32Array((nu + 1) * (nv + 1) * 3);
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const a = (j / nv) * (Math.PI / 2);
    const r = Math.cos(a) ** (boxy ? 0.35 : 1);
    const q = p[i % nu];
    c.set([q[0] * r, q[1] * r, -(Math.sin(a) ** (boxy ? 0.35 : 1))], (j * (nu + 1) + i) * 3);
  }
  return { ...G.sheet(c, nu, nv), brief: false };
}
/** A band of one width along points. */
export function band(pts: readonly P2[], w: number): P2[] {
  const [l, r]: [P2[], P2[]] = [[], []];
  pts.forEach((q, i) => {
    const [a, b] = [pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)]];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n: P2 = [(-(b[1] - a[1]) / d) * (w / 2), ((b[0] - a[0]) / d) * (w / 2)];
    l.push([q[0] + n[0], q[1] + n[1]]);
    r.push([q[0] - n[0], q[1] - n[1]]);
  });
  return [...l, ...r.reverse()];
}
const arc = (r: number, a: number, b: number, n = 14): P2[] => Array.from({ length: n + 1 }, (_, k): P2 => [r * Math.cos(a + ((b - a) * k) / n), r * Math.sin(a + ((b - a) * k) / n)]);
const capsule = (long: number, r: number): P2[] => G.link(long, r, r, 8).map(([x, y]): P2 => [x - long / 2, y]);

const CRESCENTS = [0.44, 0.53, 0.62].map((r, k) => band(arc(r, -1.25 + 0.12 * k, 0.75 - 0.16 * k), 0.045));
const STACKS = [0.2, 0.28, 0.36, 0.44].map((r, k) => band(arc(r, 2.35 - 0.04 * k, 3.95 + 0.04 * k, 10).map(([x, y]): P2 => [x + 0.3, y]), 0.05));
const TUBES = [-0.13, 0, 0.13].map((y, k) => band(Array.from({ length: 15 }, (_, i): P2 => [-0.22 + (0.44 * i) / 14, y + 0.045 * Math.sin(i * 0.9 + k * 2)]), 0.05));
const LONG = capsule(0.2, 0.105);
const INNER = capsule(0.2, 0.078);
const LEAF = Array.from({ length: 28 }, (_, k): P2 => [0.24 * Math.cos((k / 28) * 2 * Math.PI), 0.125 * Math.sin((k / 28) * 2 * Math.PI)]);
const TANGLE = band(Array.from({ length: 91 }, (_, k): P2 => { const a = (k / 90) * Math.PI * 2; return [0.62 * Math.cos(a) + 0.24 * Math.cos(5 * a + 1), 0.24 * Math.sin(a) + 0.2 * Math.sin(7 * a)]; }), 0.045);

/** Shapes lose a share of their depth at each edge. A thin ring is made thin, so that the loss is less than its width, and stretched */
const THIN = 0.05;
function drawCell(n: CNode, kit: Draw): void {
  const p = n.p;
  const raw = n.raw as Props;
  const { e, m, theme, alpha, flat, sides } = kit;
  const kind = kindOf(raw);
  const half = halfOf(n, e);
  const [w, h] = half;
  const base = Math.min(w, h);
  const vol = clamp(num(p.volume, e, 1), 0.2, 3);
  const seg = sides(48, 96);
  const deep = base * clamp(num(p.depth, e, 0.75), 0.02, 2);
  const look = { ...painted, glow: 0.25 + 0.45 * flat };
  const walled = kind !== "animal";
  const plan = PLAN[kind];
  const wanted = (raw.organelles as Organelle[] | undefined) ?? (Object.keys(plan) as Organelle[]);
  const marked = typeof raw.mark === "string" && (ORGANELLES as readonly string[]).includes(raw.mark) ? raw.mark : typeof p.mark === "function" ? wanted[Math.round(p.mark(e))] : undefined;
  const tone = (k: Organelle, own?: unknown): RGB => theme.tones[(own ?? raw.tones?.[k] ?? TONE[k]) as Tone];
  const seen = (k: Organelle) => alpha * (marked && marked !== k ? 0.22 : 1);
  const put = (geo: G.Geo, at: V3, s: V3, turn: number, c: RGB, a: number, o = m, glass = false) => kit.put(geo, mul(o, compose(at, [0, 0, turn], s)), a, 0, look, c, glass);

  // The living part, and the wall around it
  const thick = base * 0.045;
  const keep = kit.stay("shell") as { key?: string; skin?: P2[]; inner?: P2[]; back?: G.Geo; wall?: P2[]; room?: P2[]; wallBack?: G.Geo };
  const key = `${kind} ${vol} ${w} ${h} ${seg}`;
  if (keep.key !== key) {
    const wall = walled ? outlineOf(kind, 1, half, seg) : undefined;
    const room = wall && shrunk(wall, half, base * 0.09);
    const inside: P2 = [w - (walled ? base * 0.09 : 0), h - (walled ? base * 0.09 : 0)];
    const skin = outlineOf(kind, walled ? Math.min(vol, 1) : vol, inside, seg).map(([x, y]): P2 => [(x * inside[0]) / w, (y * inside[1]) / h]);
    const inner = shrunk(skin, half, thick);
    Object.assign(keep, { key, wall, room, skin, inner, back: bowl(skin, kind === "plant"), wallBack: wall && bowl(wall, kind === "plant") });
  }
  const size: V3 = [w, h, deep];
  if (keep.wall) {
    put(keep.wallBack!, [0, 0, -0.02 * base], size, 0, tone("wall"), seen("wall"));
    kit.put(G.extrude(keep.wall, [keep.room!], THIN), mul(m, compose([0, 0, -0.03 * base], [0, 0, 0], [w, h, (0.07 * base) / THIN])), seen("wall"), 0, look, tone("wall"));
    // What fills the gap when the cell has come off its wall
    put(G.extrude(keep.room!, [], 1), [0, 0, -0.05 * base], [w, h, 0.02 * base], 0, pale(tone("vacuole"), theme.dark, 0.88), alpha);
  }
  const skin = tone("membrane", raw.tone);
  if (!keep.wall) put(keep.back!, [0, 0, -0.015 * base], size, 0, skin, seen("membrane"));
  put(G.extrude(keep.skin!, [keep.inner!], THIN), [0, 0, -0.01 * base], [w, h, (0.07 * base) / THIN], 0, skin, seen("membrane"));
  put(G.extrude(keep.inner!, [], 1), [0, 0, -0.025 * base], [w, h, 0.03 * base], 0, pale(walled ? tone("chloroplast") : skin, theme.dark, 0.86), alpha * (marked && marked !== "cytoplasm" ? 0.6 : 1));

  // Organelles, in units of the shorter half
  const g = kind === "animal" ? Math.cbrt(vol) : Math.min(1, Math.cbrt(vol));
  const t = num(p.clock, e, e[kit.sim.p.t]);
  const anchors = new Map<Organelle, P2>();
  const labels: { kind: Organelle; at: P2; label?: Words }[] = [];
  const [round, stone] = [G.ball(sides(14, 26)), pebble(sides(16, 28))];
  const paint = (k: Organelle, [u, v, turn = 0, s = 1]: Spot, own?: unknown) => {
    const c = tone(k, own);
    const a = seen(k);
    const [x, y] = [u * w * g, v * h * g];
    const o = mul(m, compose([x, y, 0], [0, 0, turn], [base * g * s, base * g * s, base * g * s]));
    const flatly = (shape: P2[], z: number, d: number, col: RGB, holes: P2[][] = []) => put(G.extrude(shape, holes, 1), [0, 0, z], [1, 1, d], 0, col, a, o);
    const dot = (q: V3, r: number, col: RGB, high = r) => put(high === r ? round : stone, q, [2 * r, 2 * r, 2 * high], 0, col, a, o);
    let tip: P2 = [0, 0];
    if (k === "nucleus") {
      dot([0, 0, 0], 0.37, c, 0.2);
      dot([0, 0, 0.035], 0.345, pale(c, theme.dark, 0.5), 0.19);
      for (let i = 0; i < 9; i++) dot([0.24 * Math.cos(i * 2.4) * (0.55 + 0.45 * rand(i, 3)), 0.24 * Math.sin(i * 2.4) * (0.55 + 0.45 * rand(i, 3)), 0.19], 0.036, c, 0.02);
      dot([-0.07, 0.06, 0.2], 0.1, c, 0.06);
      tip = [0, 0.2];
    } else if (k === "roughER") {
      CRESCENTS.forEach((q, i) => {
        flatly(q, 0.03, 0.09, c);
        const r = [0.44, 0.53, 0.62][i] + 0.042;
        for (let j = 0; j < 9; j++) { const b = -1.15 + 0.12 * i + j * (0.21 - 0.02 * i); dot([r * Math.cos(b), r * Math.sin(b), 0.06], 0.017, tone("ribosome")); }
      });
      tip = [0.6 * Math.cos(-0.1), 0.6 * Math.sin(-0.1)];
    } else if (k === "smoothER") TUBES.forEach((q) => flatly(q, 0.03, 0.08, c));
    else if (k === "golgi") {
      STACKS.forEach((q) => flatly(q, 0.03, 0.1, c));
      for (const [i, j, r] of [[0.2, 0.17, 0.035], [0.24, -0.15, 0.03], [0.3, 0.03, 0.036], [-0.2, 0.2, 0.028]]) dot([i, j, 0.04], r, c);
    } else if (k === "mitochondrion") {
      flatly(LONG, 0.03, 0.12, c);
      flatly(INNER, 0.07, 0.06, pale(c, theme.dark, 0.62));
      for (let i = 0; i < 6; i++) put(G.box(), [-0.125 + i * 0.05, i % 2 ? 0.022 : -0.022, 0.09], [0.018, 0.105, 0.04], 0, c, a, o);
    } else if (k === "lysosome") {
      dot([0, 0, 0.03], 0.085, pale(c, theme.dark, 0.35));
      for (let i = 0; i < 4; i++) dot([0.04 * Math.cos(i * 1.7), 0.04 * Math.sin(i * 1.7), 0.1], 0.016, c);
    } else if (k === "centriole") {
      const rod = G.rod(sides(9, 9));
      put(rod, [-0.05, 0, 0.04], [0.07, 0.16, 0.07], 0, c, a, o);
      put(rod, [0.07, 0.02, 0.04], [0.07, 0.16, 0.07], Math.PI / 2, c, a, o);
    } else if (k === "ribosome") dot([0, 0, 0.03], 0.022, c);
    else if (k === "vacuole") {
      const [a1, b1] = [(0.52 * w) / base, (0.6 * h) / base];
      const q = G.rect(2 * a1, 2 * b1, 0.32, 8);
      flatly(q, 0, 0.1, c);
      flatly(G.rect(2 * a1 - 0.05, 2 * b1 - 0.05, 0.3, 8), 0.03, 0.08, pale(c, theme.dark, 0.72));
    } else if (k === "chloroplast") {
      flatly(LEAF, 0.03, 0.12, c);
      flatly(LEAF.map(([x1, y1]): P2 => [x1 * 0.88, y1 * 0.8]), 0.07, 0.06, pale(c, theme.dark, 0.5));
      for (const [i, j] of [[-0.12, 0], [-0.03, 0.035], [0.05, -0.035], [0.13, 0.01]]) for (let d = -1; d < 2; d++) put(G.box(), [i, j + d * 0.024, 0.09], [0.062, 0.015, 0.04], 0, c, a, o);
    } else if (k === "nucleoid") flatly(TANGLE, 0.03, 0.06, c);
    else if (k === "plasmid") flatly(G.circle(0, 0, 0.13, 24), 0.03, 0.05, c, [G.circle(0, 0, 0.1, 24)]);
    else if (k === "flagellum") {
      const pts: number[] = [];
      for (let i = 0; i <= 40; i++) { const f1 = i / 40; pts.push(x - f1 * 1.7 * base, y + base * 0.13 * Math.min(1, 6 * f1) * Math.sin(f1 * 12 - t * 5 + v * 9), -0.05 * base); }
      kit.stroke(pts, a, 3, (own as Tone) ?? raw.tones?.flagellum ?? TONE.flagellum);
      tip = [-0.6, 0];
    }
    const [cs, sn] = [Math.cos(turn) * base * g * s, Math.sin(turn) * base * g * s];
    return [x + tip[0] * cs - tip[1] * sn, y + tip[0] * sn + tip[1] * cs] as P2;
  };
  for (const k of wanted) for (const [i, q] of (plan[k] ?? []).entries()) {
    const at = paint(k, q);
    if (!i) anchors.set(k, at);
  }
  ((p.parts ?? []) as Props[]).forEach((q, i) => {
    const r = (raw.parts as Props[])[i];
    const at = paint(r.kind, [q.at[0](e), q.at[1](e), num(q.turn, e, 0), num(q.size, e, 1)], r.tone);
    if (r.label !== undefined) labels.push({ kind: r.kind, at, label: q.label });
    else if (!anchors.has(r.kind)) anchors.set(r.kind, at);
  });
  const on = (a: number, q: P2[]): P2 => { const x = q[Math.round((a / 360) * q.length) % q.length]; return [x[0] * w, x[1] * h]; };
  anchors.set("membrane", on(kind === "bacterium" ? 40 : 322, keep.skin!.map((q, i): P2 => [(q[0] + keep.inner![i][0]) / 2, (q[1] + keep.inner![i][1]) / 2])));
  anchors.set("cytoplasm", kind === "animal" ? [0.4 * w * g, -0.45 * h * g] : kind === "plant" ? [-0.36 * w * g, -0.48 * h * g] : [0.34 * w, -0.38 * h]);
  if (keep.wall) anchors.set("wall", on(kind === "bacterium" ? 320 : 38, keep.wall.map((q, i): P2 => [(q[0] + keep.room![i][0]) / 2, (q[1] + keep.room![i][1]) / 2])));

  // Names stand in a column on each side, in the order of their parts, so that no two leaders cross
  const names = raw.names as true | Record<string, unknown> | undefined;
  if (names) for (const [k, at] of anchors) if (names === true || Object.hasOwn(names, k)) labels.push({ kind: k, at, label: names === true ? undefined : p.names?.[k] });
  const gap = kit.u * 4.4;
  // Each on its own side, as long as the two columns are about equally long
  const sorted = [...labels].sort((a, b) => a.at[0] - b.at[0]);
  const zero = sorted.filter((q) => q.at[0] < 0).length;
  const middle = clamp(zero, Math.ceil(sorted.length / 2) - 1, Math.floor(sorted.length / 2) + 1);
  const z = (k: Organelle) => base * (k === "nucleus" ? 0.27 : k === "membrane" || k === "wall" || k === "cytoplasm" ? 0.05 : 0.14);
  [sorted.slice(0, middle), sorted.slice(middle)].forEach((col, r) => {
    const s = r ? 1 : -1;
    col.sort((a, b) => b.at[1] - a.at[1]);
    // As near to their own height as the others allow
    const ys = col.map((q) => q.at[1] * 1.12);
    for (let pass = 0; pass < 60; pass++) for (let i = 1; i < ys.length; i++) {
      const d = gap - (ys[i - 1] - ys[i]);
      if (d > 0) [ys[i - 1], ys[i]] = [ys[i - 1] + d / 2, ys[i] - d / 2];
    }
    const x = s * (w * Math.max(1, kind === "animal" ? g : 1) + base * 0.14) - (r || !wanted.includes("flagellum") || kind !== "bacterium" ? 0 : base * 1.75);
    col.forEach((q, i) => {
      const a = marked && marked !== q.kind ? 0.35 : 1;
      kit.stroke([q.at[0], q.at[1], z(q.kind), x, ys[i], z(q.kind)], alpha * a, 1.2, "ink");
      put(round, [q.at[0], q.at[1], z(q.kind)], [0.03 * base, 0.03 * base, 0.03 * base], 0, theme.tones.ink, alpha * a);
      kit.say([x + s * kit.u * 0.6, ys[i], z(q.kind)], r ? "right" : "left", wordsOf(q.label, NAMES[q.kind]), { tone: "ink", key: `n${q.kind}${r}${i}`, alpha: alpha * a });
    });
  });
  const under = raw.side === "bottom";
  kit.words([0, (under ? -1 : 1) * (h * Math.max(1, kind === "animal" ? g : 1) + kit.u), 0], under ? "bottom" : "top");
}

// ------------------------------------------------------------------ ions on both sides

const SOME = 160;
/** How many dots stand for each kind, above and below. All kinds share one scale, so the counts can be compared. */
export function dotsOf(up: readonly number[], down: readonly number[], per: number | undefined): { up: number[]; down: number[]; per: number } {
  const all = [...up, ...down].map((v) => Math.max(0, v || 0));
  const most = Math.max(...all, 0);
  // A round number for each dot, so that the fullest side has about thirty
  const raw = most / 30 || 1;
  const p10 = 10 ** Math.floor(Math.log10(raw));
  const each = per && per > 0 ? per : [1, 2, 5, 10].map((k) => k * p10).find((k) => k >= raw - 1e-12)!;
  const count = (v: number) => (v > 0 ? Math.min(SOME, Math.max(1, Math.round(v / each))) : 0);
  return { up: up.map(count), down: down.map(count), per: each };
}
function drawIons(n: CNode, kit: Draw): void {
  const p = n.p;
  const raw = n.raw as Props;
  const { e, m, theme, alpha, flat, sides } = kit;
  const v3 = (q: Fn[]): V3 => [q[0](e), q[1](e), q[2](e)];
  const [a, b] = [v3(p.from), v3(p.to)];
  const L = len(sub(b, a));
  if (!(L > 1e-6)) return;
  const x = unit(sub(b, a));
  const y = unit(cross(Math.abs(x[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1], x));
  const z = cross(x, y);
  const high = Math.max(0.01, num(p.high, e, L * 0.28));
  const gap = Math.max(0, num(p.gap, e, 0.42)) / 2;
  const deep = Math.max(0, num(p.depth, e, 0.6));
  const o = mul(m, Float64Array.of(...x, 0, ...y, 0, ...z, 0, ...a, 1));
  const kinds = p.kinds as Props[];
  const own = raw.kinds as Props[];
  const val = (f1: Fn) => Math.max(0, num(f1, e, 0));
  const count = dotsOf(kinds.map((q) => val(q.up)), kinds.map((q) => val(q.down)), p.per ? num(p.per, e, 0) : undefined);
  const t = num(p.clock, e, e[kit.sim.p.t]);
  const r = num(p.r, e, Math.min(high * 0.055, L * 0.018));
  const ball = G.ball(sides(10, 18));
  const look = { ...painted, glow: 0.3 + 0.4 * flat };
  const at = (u: number, v: number): V3 => a.map((c, i) => c + x[i] * u + y[i] * v) as V3;
  const defaults: Tone[] = ["velocity", "accent", "ok", "moment", "acceleration", "reaction"];
  for (const s of [1, -1]) {
    const list1 = s > 0 ? count.up : count.down;
    const total = list1.reduce((k, v) => k + v, 0);
    // Even places for all of them, dealt out so that each kind is spread over the whole side
    const cols = Math.max(1, Math.round(Math.sqrt((total * L) / high)));
    const rows = Math.max(1, Math.ceil(total / cols));
    const left = list1.slice();
    const done = list1.map(() => 0);
    for (let i = 0; i < total; i++) {
      // The kind that is furthest behind its share comes next
      let best = -1;
      for (let k = 0; k < left.length; k++) if (left[k] > done[k] && (best < 0 || (done[k] + 0.5) / left[k] < (done[best] + 0.5) / left[best])) best = k;
      done[best]++;
      const cell = Math.floor(((i + 0.5) / total) * cols * rows);
      const [cx, cy] = [cell % cols, Math.floor(cell / cols)];
      const [ax, ay] = [L / cols, high / rows];
      const wx = (rand(i, 5 + s) - 0.5) * 0.4 + 0.22 * Math.sin(t * (1.1 + rand(i, 7)) + i);
      const wy = (rand(i, 9 + s) - 0.5) * 0.4 + 0.22 * Math.cos(t * (0.9 + rand(i, 8)) + 2 * i);
      kit.put(ball, mul(o, compose([(cx + 0.5 + wx) * ax, s * (gap + r * 1.5 + (cy + 0.5 + wy) * (ay - (2 * r) / rows)), (rand(i, 11 + s) - 0.5) * deep], [0, 0, 0], [2 * r, 2 * r, 2 * r])), alpha, 0, look, theme.tones[(own[best].tone as Tone) ?? defaults[best % 6]]);
    }
    if (raw.names === false) continue;
    // Name and value beside each side, one below the other
    const step = kit.u * (kit.small ? 6.4 : 4.6);
    const mid = Math.max(gap + high / 2, (kinds.length * step) / 2);
    kinds.forEach((q, k) => {
      const value = s > 0 ? val(q.up) : val(q.down);
      const said = `${Number(value.toPrecision(3))}${raw.unit ? ` ${raw.unit}` : ""}`;
      const name = wordsOf(q.name, "");
      const words = Object.fromEntries(Object.entries(name).map(([lang, parts]) => [lang, [...parts, { t: "text" as const, s: ` ${said}` }]])) as Words;
      kit.say(at(L + r * 2 + kit.u, s * mid + ((kinds.length - 1) / 2 - k) * step), "right", words, { tone: (own[k].tone as Tone) ?? defaults[k % 6], key: `k${s}${k}` });
    });
  }
  kit.words(at(L / 2, gap + high + kit.u), "top");
}

// ------------------------------------------------------------------ a vessel with cells

/** A red cell from its middle to its rim: thin in the middle, 1 wide and about a quarter thick. */
const DISC: P2[] = (() => {
  const half = Array.from({ length: 13 }, (_, k): P2 => {
    const r = Math.sin((k / 12) * (Math.PI / 2));
    return [r / 2, 0.5 * Math.sqrt(Math.max(0, 1 - r * r)) * (0.1 + 1.0 * r * r - 0.56 * r ** 4) * 1.02];
  });
  return [...half.map(([r, y]): P2 => [r, -y - 0.012 * (r < 0.499 ? 1 : 0)]), ...half.slice(0, -1).reverse().map(([r, y]): P2 => [r, y + 0.012])];
})();
const STATIONS = 48;
/**
 * How far the stream has come, as volume. Where the vessel is narrow the same volume is longer, so cells
 * hurry there: with radius r(s) and the mean speed v at r0, the speed at s is v (r0 / r)^2.
 */
export function volumes(r: ArrayLike<number>, L: number): Float64Array {
  const r0 = Math.max(...Array.from(r));
  const out = new Float64Array(r.length);
  for (let k = 1; k < r.length; k++) out[k] = out[k - 1] + (((r[k] ** 2 + r[k - 1] ** 2) / 2 / (r0 * r0)) * L) / (r.length - 1);
  return out;
}
/** The share of the length at which a volume has passed. */
export function shareAt(v: Float64Array, q: number): number {
  let [a, b] = [0, v.length - 1];
  while (b - a > 1) {
    const k = (a + b) >> 1;
    if (v[k] <= q) a = k; else b = k;
  }
  return (a + (q - v[a]) / (v[b] - v[a] || 1)) / (v.length - 1);
}
/** Lines of flow, as shares of the radius: up, and towards the back */
const STREAMS: P2[] = [[0, 0], [0.36, -0.1], [-0.36, -0.1], [0.7, -0.05], [-0.7, -0.05], [0.18, -0.5], [-0.2, -0.52], [0.55, -0.5], [-0.55, -0.5]];
function drawBlood(n: CNode, kit: Draw): void {
  const p = n.p;
  const raw = n.raw as Props;
  const { e, m, theme, alpha, flat, sides } = kit;
  const v3 = (q: Fn[]): V3 => [q[0](e), q[1](e), q[2](e)];
  const [a, b] = [v3(p.from), v3(p.to)];
  const L = len(sub(b, a));
  if (!(L > 1e-6)) return;
  const x = unit(sub(b, a));
  const y = unit(cross(Math.abs(x[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1], x));
  const o = mul(m, Float64Array.of(...x, 0, ...y, 0, ...cross(x, y), 0, ...a, 1));
  const slot = n.scope.slots.get("px")!;
  const old = e[slot];
  const keep = kit.stay("wall") as { key?: Float64Array; r?: Float64Array; v?: Float64Array; geo?: G.Geo[] };
  const r = new Float64Array(STATIONS + 1);
  for (let k = 0; k <= STATIONS; k++) {
    e[slot] = k / STATIONS;
    r[k] = Math.max(0.01 * L, num(p.r, e, 0.55));
  }
  e[slot] = old;
  const wall = clamp(num(p.wall, e, 0.16), 0.02, 1);
  const nv = sides(8, 14);
  const key = Float64Array.of(...r, L, wall, nv);
  if (!keep.key || keep.key.length !== key.length || key.some((v, i) => v !== keep.key![i])) {
    const most = Math.max(...r);
    const sheet = (rows: number, at: (k: number, j: number) => V3): G.Geo => {
      const c = new Float32Array((STATIONS + 1) * (rows + 1) * 3);
      for (let j = 0; j <= rows; j++) for (let k = 0; k <= STATIONS; k++) c.set(at(k, j), (j * (STATIONS + 1) + k) * 3);
      return { ...G.sheet(c, STATIONS, rows), brief: false };
    };
    const X = (k: number) => (k / STATIONS) * L;
    // The back half: outside, the two cut faces, and the inside
    const ring = (j: number, R: number, way: number): P2 => { const q = Math.PI / 2 + way * (j / nv) * Math.PI; return [Math.sin(q) * R, -Math.abs(Math.cos(q)) * R]; };
    const thick = wall * most;
    Object.assign(keep, {
      key, r, v: volumes(r, L),
      geo: [
        sheet(nv, (k, j) => { const [u, v] = ring(j, r[k] + thick, 1); return [X(k), j === 0 ? r[k] + thick : j === nv ? -r[k] - thick : u, v]; }),
        sheet(1, (k, j) => [X(k), r[k] + j * thick, 0]),
        sheet(1, (k, j) => [X(k), -r[k] - (1 - j) * thick, 0]),
        sheet(nv, (k, j) => { const [u, v] = ring(nv - j, r[k], 1); return [X(k), u, v]; }),
      ],
    });
  }
  const tone = (raw.tone as Tone | undefined) ?? "hot";
  const c = theme.tones[tone];
  const look = { ...painted, glow: 0.2 + 0.45 * flat };
  const [outer, up, down, inside] = keep.geo!;
  kit.put(outer, o, alpha, 0, look, pale(c, theme.dark, 0.3));
  for (const q of [up, down]) kit.put(q, o, alpha, 0, look, pale(c, theme.dark, 0.25));
  kit.put(inside, o, alpha, 0, look, pale(c, theme.dark, 0.78));

  const r0 = Math.max(...r);
  const size = clamp(num(p.cell, e, r0 * 0.5), 0.01 * r0, 1.9 * r0);
  const fill = clamp(num(p.fill, e, 0.5), 0, 1);
  const white = clamp(num(p.white, e, 0.02), 0, 1);
  const plates = clamp(num(p.platelets, e, 0.06), 0, 1);
  const moved = num(p.moved, e, 0);
  const plug = raw.profile === "plug";
  const volume = keep.v!;
  const V = volume.at(-1)!;
  const each = Math.max(1, Math.min(60, Math.round((V / (size * 1.12)) * fill)));
  const red = G.lathe(DISC, 0, Math.PI * 2, sides(14, 24));
  const [ball, stone] = [G.ball(sides(12, 22)), pebble(sides(12, 20))];
  const rouge = theme.tones[(raw.cellTone as Tone | undefined) ?? "force"];
  const pearl = pale(theme.tones.velocity, theme.dark, theme.dark ? 0.3 : 0.75);
  // One stream if the cells are as wide as the vessel
  const streams = fill <= 0 ? [] : size > r0 ? STREAMS.slice(0, 1) : STREAMS;
  streams.forEach(([u, back], lane) => {
    // Fast in the middle and slow at the wall, twice the mean speed at most
    const pace = plug ? 1 : 2 * (1 - (u * u + back * back) * 0.92);
    for (let i = 0; i < each; i++) {
      let q = ((i + ((lane * 0.618) % 1) + 0.24 * rand(i, lane + 3)) / each) * V + moved * pace;
      const lap = Math.floor(q / V);
      q -= lap * V;
      const s = shareAt(volume, q);
      const id = i - lap * each;
      const here = r[Math.min(STATIONS, Math.round(s * STATIONS))];
      const seen = Math.min(1, (Math.min(s, 1 - s) * L) / (size * 0.35));
      if (seen < 0.05) continue;
      // Each cell keeps its kind and its lean for one passage
      const luck = rand(Math.abs(id), lane + 31);
      const at1: V3 = [s * L, u * here, back * here - 0.05 * r0];
      const d = size * seen;
      if (luck < white) {
        const R = Math.min(d * 1.3, here * 1.5);
        kit.put(ball, mul(o, compose(at1, [0, 0, 0], [R, R, R])), alpha, 0, look, pearl);
        for (const [f1, g1] of [[-0.17, 0.08], [0.1, 0.17], [0.12, -0.14]]) kit.put(stone, mul(o, compose([at1[0] + f1 * R, at1[1] + g1 * R, at1[2] + 0.34 * R], [0, 0, 0], [0.38 * R, 0.38 * R, 0.24 * R])), alpha, 0, look, theme.tones.acceleration);
      } else if (luck < white + plates) kit.put(stone, mul(o, compose(at1, [0, 0, luck * 40], [d * 0.34, d * 0.2, d * 0.3])), alpha, 0, look, theme.tones.moment);
      else {
        const lean = (rand(Math.abs(id), lane + 57) - 0.5) * 1.1;
        const roll = (rand(Math.abs(id), lane + 71) - 0.35) * 1.5;
        // Where it does not fit it folds: narrower and longer
        const squeeze = Math.min(1, (here * 1.7) / size);
        kit.put(red, mul(o, compose(at1, [roll, 0, lean * squeeze], [d / Math.sqrt(squeeze), d * 1.15, d * squeeze])), alpha, 0, look, rouge);
      }
    }
  });
  const under = raw.side === "bottom";
  kit.words(a.map((v, i) => (v + b[i]) / 2 + y[i] * (under ? -1 : 1) * (r0 * (1 + wall) + kit.u)) as V3, under ? "bottom" : "top");
}

// ------------------------------------------------------------------ the vocabulary

const PLACES = ORGANELLES.filter((k) => !["membrane", "cytoplasm", "wall", "flagellum"].includes(k));
export const living: Vocab = {
  name: "Living cells",
  turns: true,
  types: {
    livingCell: {
      doc: "A whole cell, cut open so that its organelles show. Ports: left, right, top, bottom, and the name of an organelle, such as cell.nucleus.",
      fields: {
        kind: one(KINDS, "animal by default"), size: f("point", "Width and height, [4.2, 3.2] by default"), depth: expr("How deep its back is in 3d, as a share of its shorter half. 0.75 by default"),
        organelles: list(one(ORGANELLES), "Only these. All that belong to its kind by default"),
        parts: list(obj({ kind: req(one(PLACES, "What it is")), at: req(f("point", "Its place as shares of the half width and half height, [0, 0] is the middle and [1, 1] the corner")), turn: expr("Radians"), size: expr("1 by default"), tone: one(TONES), label: text("Its own name, with a line to it") }), "More organelles, at places of your own", { max: 60 }),
        names: { ...f("bool", "true writes the name of each organelle beside the cell, with a line to it"), or: map(text(), 'Your own words, and only these: { "nucleus": "Control centre" }') },
        mark: { ...one(ORGANELLES, "The rest gets pale"), or: expr("The same as a number that a story can change: its place in `organelles`, from 0. Below 0 marks nothing") },
        volume: expr("Volume of its living part, 1 by default. Below 1 an animal cell shrivels and a plant cell comes off its wall. Above 1 an animal cell swells"),
        clock: expr("Moves the flagella. t by default"),
        tone: one(TONES, "Of the membrane, current by default"), tones: map(one(TONES), 'Colours of organelles: { "nucleus": "field" }'), side: side("Where its label stands, top by default"), opacity: expr("0 to 1"),
      },
      whole: true, start: { size: [0.9, 0.7] }, words: "biology organelle nucleus mitochondria animal plant bacteria eukaryote osmosis",
    },
    ions: {
      doc: "Ions or molecules on both sides of a membrane, with one dot for a fixed amount, so that a gradient can be seen and counted. Lay it over a `membrane` with the same ends.",
      fields: {
        ...ENDS,
        kinds: req(list(obj({ name: req(text("Such as K+")), up: req(expr("Concentration on the upper or left side")), down: req(expr("Concentration on the other side")), tone: one(TONES) }), 'One entry for each: { "name": "K+", "up": 4, "down": 140 }', { min: 1, max: 6 })),
        unit: f("string", 'Unit of the concentrations, such as "mM"'), per: expr("How much one dot stands for. A round number that gives about thirty on the fullest side by default. Give it when the values change"),
        high: expr("Height of each side. 0.28 of the length by default"), gap: expr("Room for the membrane, 0.42 by default"), depth: expr("Depth in 3d, 0.6 by default"), r: expr("Radius of a dot"),
        names: f("bool", "false: no names and values beside it"), clock: expr("Moves them. t by default"), opacity: expr("0 to 1"),
      },
      whole: true, start: { gap: 0.1, high: 0.25, depth: 0.1, kinds: [{ name: "K+", up: 4, down: 140 }, { name: "Na+", up: 145, down: 12 }] }, words: "gradient concentration sodium potassium diffusion electrolyte resting potential",
    },
    neuron: {
      doc: "A nerve cell from the middle of its body to the end of its axon. The colour is the voltage. A push that reaches the threshold sends one full spike along the axon, a weaker one fades, and one that comes less than `width` after a spike does nothing. For a neuron named nerve use nerve_v(s, t), the voltage in mV at the share s of the axon, and nerve_spikes(t), how many it has sent. Ports: soma, hillock, axon, end.",
      fields: {
        ...ENDS, via: list(place(), "Points that the axon curves through"),
        fire: { ...expr("How many pushes come in one unit of time, 0.4 by default"), or: list(expr(), "Or the time of each push: [1, 4]", { max: 200 }) },
        push: { ...expr("Strength of each push in mV above rest. 1.5 times what is needed by default"), or: list(expr(), "One strength for each entry of `fire`", { max: 200 }) },
        speed: expr("Lengths of the axon that a spike runs in one unit of time, 0.5 by default"), width: expr("How long a spike lasts at one place, 1 by default"),
        rest: expr("Resting voltage in mV, -70 by default"), threshold: expr("-55 by default"), peak: expr("30 by default"), low: expr("The dip after the spike, -80 by default"),
        myelin: expr("Sleeves of myelin, 0 by default. The spike then jumps from gap to gap"), ions: f("bool", "true shows sodium coming in and potassium going out"),
        v: expr("Your own voltage at the share px of the axon, 0 to 1, from the states of a model. Replaces fire, push and the shape of the spike"),
        clock: expr("The moment that is shown, t by default"),
        size: expr("Radius of the cell body"), thick: expr("Radius of the axon"), map: one(MAPS, "Colours of the voltage, thermal by default"), range: f("span", "Voltages at both ends of the colours. From low to peak by default"),
        side: side("Where its label stands"), opacity: expr("0 to 1"),
      },
      locals: ["px"], whole: true, start: { size: 0.07, myelin: 4 }, words: "nerve axon dendrite synapse action potential spike brain myelin",
    },
    blood: {
      doc: "A straight blood vessel, cut open, with red cells, white cells and platelets in its stream. Where it is narrow the cells hurry, because the same volume has to pass. Ports: from, to, mid.",
      fields: {
        ...ENDS, r: expr("Inner radius, 0.55 by default. It may change along the vessel: \"0.55 - 0.3*exp(-((px - 0.5)/0.1)^2)\", with px from 0 to 1"),
        moved: expr("How far the mean flow has come where the vessel is widest. t by default"), profile: one(["parabolic", "plug"], "parabolic, the default, is fast in the middle and slow at the wall. plug: all cells are equally fast"),
        fill: expr("How full of cells it is, 0 to 1. 0.5 by default"), cell: expr("Diameter of a red cell, half the radius of the vessel by default. As wide as the vessel, they go one after the other and fold"),
        white: expr("Share of white cells, 0.02 by default"), platelets: expr("Share of platelets, 0.06 by default"), wall: expr("Thickness of the wall as a share of the radius, 0.16 by default"),
        tone: one(TONES, "Of the wall, hot by default"), cellTone: one(TONES, "Of the red cells, force by default. velocity for blood without oxygen"), side: side("Where its label stands, top by default"), opacity: expr("0 to 1"),
      },
      locals: ["px"], start: { r: 0.12 }, words: "artery vein capillary erythrocyte leukocyte plaque stenosis circulation",
    },
  },
  model: nerves,
  gives: ["v", "spikes"],
  plan: () => (_, raw) => (raw.type === "blood" && raw.moved === undefined ? { ...raw, moved: "t" } : raw),
  compile: (n, c) => {
    const p = n.p;
  const raw = n.raw as Props;
    if (n.type === "neuron") {
      const run = c.program.runs.get(n.id) as NerveWork | undefined;
      if (raw.v !== undefined && (raw.fire !== undefined || raw.push !== undefined)) c.err(c.path, "`v` is the whole voltage, so `fire` and `push` do nothing", "Give `v`, or `fire` and `push`");
      if (run) {
        p.run = run;
        run.deps.forEach((d) => c.deps.add(d));
      }
      if (raw.clock === undefined) c.deps.add(c.program.t);
    }
    if (n.type === "ions" && raw.clock === undefined) c.deps.add(c.program.t);
    if (n.type === "livingCell" && kindOf(raw) === "bacterium" && raw.clock === undefined) c.deps.add(c.program.t);
    // Words inside lists are made here
    if (n.type === "ions") ((raw.kinds ?? []) as Props[]).forEach((q, i) => { p.kinds[i].name = c.say(q.name, `kinds.${i}.name`); });
    if (n.type === "livingCell") {
      ((raw.parts ?? []) as Props[]).forEach((q, i) => { if (q.label !== undefined) p.parts[i].label = c.say(q.label, `parts.${i}.label`); });
      if (raw.names && raw.names !== true) p.names = Object.fromEntries(Object.entries(raw.names).map(([k, v]) => [k, c.say(v as string, `names.${k}`)]));
      const known: Partial<Record<string, unknown>> = PLAN[kindOf(raw)];
      for (const [i, k] of ((raw.organelles ?? []) as Organelle[]).entries()) if (ORGANELLES.includes(k) && !known[k]) c.err(`${c.path}.organelles.${i}`, `No ${k} in this kind of cell`, `It has ${Object.keys(known).join(", ")}. Place others with \`parts\``);
      if (raw.names && raw.names !== true) for (const k of Object.keys(raw.names)) if (!ORGANELLES.includes(k as Organelle)) c.err(`${c.path}.names.${k}`, `"${k}" is no part of a cell`, `Use ${ORGANELLES.join(", ")}`);
    }
  },
  ports: (n) => (n.type === "neuron" ? ["soma", "hillock", "axon", "end"] : n.type === "livingCell" ? ["left", "right", "top", "bottom", ...(Object.keys(PLAN[kindOf(n.raw)]) as string[])] : n.type === "blood" ? ["from", "to", "mid"] : undefined),
  place: (n, port, e) => {
    if (n.type === "neuron") return nervePort(n, port, e);
    if (n.type !== "livingCell" || !port) return undefined;
    const [w, h] = halfOf(n, e);
    const sides1: Record<string, V3> = { left: [-1, 0, 0], right: [1, 0, 0], top: [0, 1, 0], bottom: [0, -1, 0] };
    if (sides1[port]) return { at: [sides1[port][0] * w, sides1[port][1] * h, 0], out: sides1[port] };
    const q = PLAN[kindOf(n.raw)][port as Organelle]?.[0];
    const g = Math.cbrt(clamp(num(n.p.volume, e, 1), 0.2, 3));
    return q ? { at: [q[0] * w * g, q[1] * h * g, 0] } : null;
  },
  way: (n, e) => (n.type === "neuron" ? axonOf(n, e) : null),
  draw: (n, kit) => (n.type === "livingCell" ? drawCell : n.type === "ions" ? drawIons : n.type === "neuron" ? drawNeuron : drawBlood)(n, kit),
};
