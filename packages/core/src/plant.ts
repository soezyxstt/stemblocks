/**
 * Machines that a fluid runs through, the pipes between them, and where they stand.
 * A part has a direction: the fluid goes in at one end and out at the other. What it takes in or gives off
 * crosses its left side, seen along the flow. In a loop that runs clockwise this is the outside.
 */
import { rand, type Env, type Fn } from "./expr.ts";
import { bent, route, type Kit } from "./circuit.ts";
import { ENDS, expr, f, list, node, one, place, req, SHADE, side, text, TONES, type Fields } from "./form.ts";
import * as G from "./geo.ts";
import { materials, onDark, painted, type RGB, type Surface, type Tone } from "./look.ts";
import { along, apply, clamp, compose, dot, len, mul, scaled, sub, unit, type M4, type V3 } from "./math.ts";
import { endOf, lengthOf, loopPlaces, matrixOf, onWay, placeOf, wayOf } from "./place.ts";
import { valuesOf, type Part } from "./text.ts";
import { drawFlowline, drawTank, drawValve, TANKS, VALVES } from "./fittings.ts";
import type { Text } from "./types.ts";
import type { CNode, Draw, End, Vocab, Words } from "./vocab.ts";

type P2 = [number, number];
type Kind = {
  /** Half of its length along the flow, and half of its height, for a size of 1 */
  half: P2;
  /** What crosses its side, and which way */
  energy?: "work" | "heat"; into?: boolean;
};
export const PLANT: Record<string, Kind> = Object.assign(Object.create(null), {
  pump: { half: [0.34, 0.34], energy: "work", into: true },
  compressor: { half: [0.42, 0.46], energy: "work", into: true },
  turbine: { half: [0.42, 0.46], energy: "work" },
  boiler: { half: [0.72, 0.46], energy: "heat", into: true },
  evaporator: { half: [0.72, 0.46], energy: "heat", into: true },
  condenser: { half: [0.72, 0.46], energy: "heat" },
  valve: { half: [0.24, 0.2] },
  tank: { half: [0.45, 0.45] },
} satisfies Record<string, Kind>);
export const DIRS = ["right", "up", "left", "down"] as const;
const turnOf = (raw: { dir?: unknown }) => Math.max(0, DIRS.indexOf(raw.dir as "right"));
const TURN: P2[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
/** From along and across the flow to x and y */
const spun = (k: number, [a, b]: P2): P2 => [TURN[k][0] * a - TURN[k][1] * b, TURN[k][1] * a + TURN[k][0] * b];

export const PORTS = ["in", "out", "side"] as const;
/** A place where something can be connected, and the way out of the part there. */
export function portOf(type: string, raw: { dir?: unknown }, size: number, port: string): { at: V3; out: V3 } | null {
  const kind = PLANT[type];
  if (!kind) return null;
  const k = turnOf(raw);
  const way: P2 | undefined = { in: [-1, 0], out: [1, 0], side: [0, 1] }[port] as P2 | undefined;
  if (!way) return null;
  const at = spun(k, [way[0] * kind.half[0] * size, way[1] * kind.half[1] * size]);
  return { at: [...at, 0], out: [...spun(k, way), 0] };
}
/** The box around a part, half its width and height. */
export function halfOf(type: string, raw: { dir?: unknown }, size: number): P2 {
  const [a, b] = PLANT[type].half;
  return turnOf(raw) % 2 ? [b * size, a * size] : [a * size, b * size];
}

/** The way of a pipe, at right angles. It leaves and enters along the directions of its two ends. */
export function pipeWay(a: End, b: End, via: V3[], stub: number): V3[] {
  if (via.length) return route([a.at, ...via, b.at]);
  const [p, q] = [a.at, b.at];
  const off = (e: End): V3 => (e.out ? (e.at.map((v, i) => v + e.out![i] * stub) as V3) : e.at);
  const [p1, q1] = [off(a), off(b)];
  const mid = p.map((v, i) => (v + q[i]) / 2) as V3;
  const tries: V3[][] = [
    [p, q], [p, [q[0], p[1], p[2]], q], [p, [p[0], q[1], p[2]], q],
    [p, [mid[0], p[1], p[2]], [mid[0], q[1], p[2]], q], [p, [p[0], mid[1], p[2]], [q[0], mid[1], p[2]], q],
    [p, p1, [q1[0], p1[1], p[2]], q1, q], [p, p1, [p1[0], q1[1], p[2]], q1, q],
  ];
  let best = tries[0];
  let low = Infinity;
  for (const t of tries) {
    const w = t.filter((v, i) => !i || len(sub(v, t[i - 1])) > 1e-6);
    if (w.length < 2) continue;
    let cost = w.length * stub * 2;
    w.slice(1).forEach((v, i) => {
      const d = sub(v, w[i]);
      cost += len(d);
      // Slanted pieces and pieces that run back into a part are the last choice
      if (Math.min(Math.abs(d[0]), Math.abs(d[1])) > 1e-6) cost += 1e4;
    });
    if (a.out && dot(unit(sub(w[1], w[0])), a.out) < 0.99) cost += 1e3;
    if (b.out && dot(unit(sub(w.at(-2)!, w.at(-1)!)), b.out) < 0.99) cost += 1e3;
    if (cost < low) [low, best] = [cost, w];
  }
  return best;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;
export type PlantKit = Kit & {
  /** The largest energy among the parts of the same plant: its arrow gets the full width */
  most: number;
  /** On a phone, and the height of a line of words in units of the scene */
  small: boolean; row: number;
  /** Words of the energy arrow */
  tell: (at: V3, side: string, tone: Tone, part?: "head" | "value") => void;
  home?: () => object;
};
const flatly = (color: RGB): Surface & { color: RGB } => ({ ...painted, glow: 1, color });
const pale = (c: RGB, dark: boolean, k: number): RGB => c.map((v) => v + ((dark ? 0.02 : 0.95) - v) * k) as RGB;

export function drawPipe(way: V3[], p: Props, raw: Props, kit: Kit, size: number): void {
  const { e, theme, sides } = kit;
  const num = (f: Fn | undefined, d: number) => (f ? f(e) : d);
  const thin = raw.look === "line";
  const r = num(p.r, size * (thin ? 0.02 : 0.062));
  if (!(r > 0) || way.length < 2 || !way.flat().every(Number.isFinite)) return;
  const tone = (raw.tone as Tone | undefined) ?? "cold";
  if (thin) {
    drawFlowline(way, num, p, (raw.tone as Tone | undefined) ?? "ink", size, kit);
    return nameOf(way, raw, r * 4, kit);
  }
  const c = kit.shade ?? theme.tones[tone];
  const path = bent(way, r * 2.4, sides(3, 8));
  const dry = clamp(num(p.dry, 0), 0, 1);
  const key = `pipe${sides(8, 16)},${r.toFixed(4)}|${path.map((q) => q.map((x) => x.toFixed(3)).join()).join(";")}`;
  // Liquid fills the pipe. Steam leaves it light, with the liquid that is left as slugs
  const wet = dry < 0.02;
  const skin = wet ? c : pale(c, theme.dark, 0.72);
  kit.put(G.shape(key, () => G.wire(path, sides(8, 16), r, false)), kit.m, kit.alpha, 0, { ...painted, glow: 0.3 + 0.7 * kit.flat }, skin);
  const S = lengthOf(path);
  const gap = r * (wet ? 7 : 5);
  const n = Math.max(1, Math.min(200, Math.round(S / gap)));
  const run = num(p.moved, 0);
  const front = (q: V3): V3 => [q[0], q[1], q[2] + r * 0.95];
  const light: RGB = theme.dark ? [0.03, 0.03, 0.03] : [1, 1, 1];
  for (let k = 0; k < n; k++) {
    let s = (k / n) * S + run;
    s -= Math.floor(s / S) * S;
    const edge = clamp(Math.min(s, S - s) / r, 0, 1);
    if (edge < 0.05) continue;
    if (wet) {
      const { at, dir } = onWay(path, s);
      const q = front(at);
      const h = r * 1.1;
      kit.put(G.cone(sides(8, 16)), mul(kit.m, along(q.map((v, i) => v - (dir[i] * h) / 2) as V3, dir, 1, [r * 0.95 * edge, h * edge, r * 0.4])), kit.alpha, 0, flatly(light), light);
      continue;
    }
    // The share of liquid is the share of the pipe that a slug takes up
    const long = Math.max(0, (1 - dry) * (S / n) - r);
    const m = Math.max(1, Math.ceil(long / (r * 0.7)) + 1);
    for (let j = 0; j < m; j++) {
      const w = s - (m > 1 ? (j / (m - 1)) * long : 0);
      if (w < 0) continue;
      const q = front(onWay(path, w).at);
      const d = r * (dry > 0.98 ? 0.8 : 1.15) * edge;
      kit.put(G.ball(sides(10, 16)), scaled(mul(kit.m, at(q)), d, d, d), kit.alpha, 0, flatly(c), c);
    }
  }
  nameOf(way, raw, r * 2, kit);
}
/** Words stand outside, at the middle of the longest straight piece. */
function nameOf(way: V3[], raw: Props, gap: number, kit: Kit): void {
  let k = 1;
  way.forEach((q, i) => i && len(sub(q, way[i - 1])) > len(sub(way[k], way[k - 1])) + 1e-6 && (k = i));
  const mid = way[k].map((v, i) => (v + way[k - 1][i]) / 2) as V3;
  const lies = Math.abs(way[k][0] - way[k - 1][0]) > Math.abs(way[k][1] - way[k - 1][1]);
  const side = (raw.side as string) ?? (lies ? (mid[1] < 0 ? "bottom" : "top") : mid[0] < 0 ? "left" : "right");
  const o = { left: [-1, 0], right: [1, 0], top: [0, 1], bottom: [0, -1] }[side] ?? [0, 0];
  kit.words([mid[0] + o[0] * gap, mid[1] + o[1] * gap, mid[2] + gap / 2], side);
}

export function drawPlant(type: string, p: Props, raw: Props, kit: PlantKit): void {
  const { e, theme, sides, flat, u } = kit;
  const num = (f: Fn | undefined, d: number) => (f ? f(e) : d);
  const S = num(p.size, 2);
  if (!(S > 0)) return;
  const kind = PLANT[type];
  const turn = turnOf(raw);
  const [solid, drawn] = [kit.alpha * (1 - flat), kit.alpha * flat];
  const run = num(p.run, 0);
  const [cx, sx] = TURN[turn];
  // x along the flow, y to its left, z towards the reader
  const T = mul(kit.m, Float64Array.of(cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
  const { ink, cold, hot } = theme.tones;
  const metal = theme.dark ? onDark(materials.steel.color) : materials.steel.color;
  const [A, B] = [kind.half[0] * S, kind.half[1] * S];

  const stroke = (pts: P2[], w = 2, tone: Tone = "ink", a = 1, z = 0.05) => drawn > 0 && kit.line(pts.flatMap((q) => [...spun(turn, q), z * S]), drawn * a, w, tone);
  const area = (pts: P2[], color: RGB, a = 1, z = 0) => drawn * a > 0.004 && kit.put(G.extrude(pts, [], 0.004 * S), mul(T, at([0, 0, z * S])), drawn * a, 0, flatly(color), color, a < 0.95);
  const box = (m: M4, c: V3, s: V3, color: RGB, k: Surface = materials.steel, a = 1) => solid > 0 && kit.put(G.box(), scaled(mul(m, at(c)), ...s), solid * a, Math.min(...s) * 0.1, k, color, a < 0.5);
  const lathe = (prof: P2[], axis: V3, a: number, k: Surface, color: RGB) => solid > 0 && kit.put(G.lathe(prof, 0, Math.PI * 2, sides(20, 56)), mul(T, along([0, 0, 0], axis, 1, [1, 1, 1])), solid * a, 0, k, color, a < 0.5);
  const page: RGB = theme.dark ? pale(ink, true, 0.9) : [0.93, 0.94, 0.94];
  const glass = theme.dark ? 0.16 : 0.2;

  if (type === "turbine" || type === "compressor") {
    const out = type === "turbine";
    const wall = (x: number) => B * (0.42 + 0.58 * (out ? (x / A + 1) / 2 : (1 - x / A) / 2));
    const shell: P2[] = [[-A, -wall(-A)], [A, -wall(A)], [A, wall(A)], [-A, wall(-A)]];
    area(shell, page);
    lathe([[0, -A], [wall(-A), -A], [wall(A), A], [0, A]], [1, 0, 0], glass, materials.glass, materials.glass.color);
    if (solid > 0) kit.put(G.rod(sides(16, 40)), mul(T, along([0, 0, 0], [1, 0, 0], 1, [B * 0.36, A * 2.05, B * 0.36])), solid, B * 0.02, materials.steel, metal);
    area([[-A, -B * 0.13], [A, -B * 0.13], [A, B * 0.13], [-A, B * 0.13]], pale(ink, theme.dark, 0.55), 1, 0.01);
    const rows = 4;
    for (let k = 0; k < rows; k++) {
      const x = A * (-0.72 + (1.44 * k) / (rows - 1));
      const R = wall(x) * 0.93;
      const m = 14;
      for (let b = 0; b < m; b++) {
        const q = run * Math.PI * 2 + (b / m) * Math.PI * 2 + k * 0.2;
        // Seen from the side only the blades in front show, and they crowd at the rims
        if (Math.sin(q) > 0.05 && drawn > 0) stroke([[x - A * 0.09, R * Math.cos(q + 0.1)], [x + A * 0.09, R * Math.cos(q - 0.1)]], 2.25, "ink", 0.35 + 0.65 * Math.sin(q), 0.03);
        if (solid > 0) {
          const f = mul(T, Float64Array.of(1, 0, 0, 0, 0, Math.cos(q), Math.sin(q), 0, 0, -Math.sin(q), Math.cos(q), 0, x, 0, 0, 1));
          const y = B * 0.17;
          box(mul(f, along([0, 0, 0], [1, 0, 0.7], 0, [1, 1, 1])), [0, (y + R) / 2, 0], [A * 0.2, R - y, B * 0.05], metal);
        }
      }
    }
    stroke([...shell, shell[0]], 2.25);
  } else if (type === "pump") {
    const ring = G.circle(0, 0, A, sides(28, 64)) as P2[];
    area(ring, page);
    lathe([[0, -S * 0.13], [A, -S * 0.13], [A, S * 0.13], [0, S * 0.13]], [0, 0, 1], glass, materials.glass, materials.glass.color);
    if (solid > 0) kit.put(G.rod(sides(16, 32)), mul(T, along([0, 0, 0], [0, 0, 1], 1, [A * 0.4, S * 0.32, A * 0.4])), solid, S * 0.01, materials.steel, metal);
    for (let b = 0; b < 6; b++) {
      // The blades bend backwards, against the turn
      const q = -run * Math.PI * 2 + (b / 6) * Math.PI * 2;
      const at_ = (f: number): P2 => [A * (0.2 + 0.64 * f) * Math.cos(q + f * 0.9), A * (0.2 + 0.64 * f) * Math.sin(q + f * 0.9)];
      const pts = Array.from({ length: 7 }, (_, k) => at_(k / 6));
      stroke(pts, 2.75);
      if (solid > 0) pts.slice(1).forEach((v, k) => {
        const w = pts[k];
        const d: V3 = [v[0] - w[0], v[1] - w[1], 0];
        kit.put(G.box(), mul(T, along([(v[0] + w[0]) / 2, (v[1] + w[1]) / 2, 0], d, 0, [len(d) * 1.1, S * 0.02, S * 0.2])), solid, 0, materials.steel, metal);
      });
    }
    area(G.circle(0, 0, A * 0.2, sides(16, 32)) as P2[], ink, 1, 0.06);
    stroke([...ring, ring[0]], 2.25);
  } else if (type === "valve" && raw.kind) {
    drawValve(raw.kind as string, A, B, num(p.open, 1), S, kit, Float64Array.of(cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
  } else if (type === "valve") {
    for (const s of [-1, 1]) {
      area([[0, 0], [s * A, B], [s * A, -B]], page);
      stroke([[0, 0], [s * A, B], [s * A, -B], [0, 0]], 2.25);
      if (solid > 0) kit.put(G.cone(sides(16, 40)), mul(T, along([s * A, 0, 0], [-s, 0, 0], 1, [2 * B, A, 2 * B])), solid, 0, materials.brass, materials.brass.color);
    }
    if (solid > 0) kit.put(G.rod(sides(10, 20)), mul(T, along([0, B * 0.6, 0], [0, 1, 0], 1, [B * 0.24, B * 1.2, B * 0.24])), solid, 0, materials.steel, metal);
    stroke([[0, 0], [0, B * 1.2]]);
    stroke([[-A * 0.45, B * 1.2], [A * 0.45, B * 1.2]], 3);
  } else if (type === "tank" && raw.kind && raw.kind !== "closed") {
    const [w, h] = turn % 2 ? [B, A] : [A, B];
    drawTank(raw.kind as string, w, h, num(p.level, 0.6), S, kit, kit.home!(), (raw.tone as Tone | undefined) ?? "cold");
  } else {
    // Vessels stand upright whatever way the fluid goes, because liquid does
    const [w, h] = turn % 2 ? [B, A] : [A, B];
    const m0 = kit.m;
    const line = (pts: P2[], wd: number, tone: Tone, a = 1, z = 0.05) => drawn > 0 && kit.line(pts.flatMap((q) => [...q, z * S]), drawn * a, wd, tone);
    const fill = (pts: P2[], color: RGB, a = 1, z = 0) => drawn * a > 0.004 && kit.put(G.extrude(pts, [], 0.004 * S), mul(m0, at([0, 0, z * S])), drawn * a, 0, flatly(color), color, a < 0.95);
    const shell = G.rect(2 * w, 2 * h, S * 0.12, sides(4, 8)) as P2[];
    const cools = type === "condenser";
    const level = type === "tank" ? clamp(num(p.level, 0.6), 0, 1) : cools ? 0.26 : 0.56;
    const top = -h + 2 * h * level;
    const inset = S * 0.03;
    fill(shell, type === "tank" ? page : pale(cools ? cold : hot, theme.dark, 0.82));
    if (solid > 0) kit.put(G.box(), scaled(m0, 2 * w, 2 * h, S * 0.8), solid * glass, S * 0.08, materials.glass, materials.glass.color, true);
    if (level > 0.01) {
      const water = pale(cold, theme.dark, 0.45);
      const pool = G.rect(2 * (w - inset), top + h - inset, Math.min(S * 0.09, (top + h) * 0.4), sides(4, 8)).map(([x, y]): P2 => [x, y + (top - h + inset) / 2]);
      fill(pool, water, 1, 0.01);
      if (solid > 0) kit.put(G.box(), scaled(mul(m0, at([0, (top - h) / 2, 0])), 2 * (w - inset), Math.max(1e-4, top + h - inset), S * 0.72), solid * 0.5, S * 0.03, materials.water, water, true);
      line([[-w + inset, top], [w - inset, top]], 1.5, "cold", 0.8, 0.02);
    }
    if (type !== "tank") {
      // The tube that brings the heat lies in the liquid; the one that takes it away hangs in the steam
      const y0 = cools ? h * 0.42 : -h + 2 * h * level * 0.42;
      const amp = h * (cools ? 0.24 : 0.2);
      const coil = Array.from({ length: 73 }, (_, k): P2 => [w * (-0.8 + (1.6 * k) / 72), y0 + amp * Math.sin((k / 72) * Math.PI * 10)]);
      line(coil, 4, cools ? "cold" : "hot", 1, 0.04);
      if (solid > 0) {
        const r = S * 0.028;
        const pts = coil.map(([x, y]): V3 => [x, y, 0]);
        kit.put(G.shape(`coil${sides(6, 10)}|${S}|${type}|${turn}`, () => G.wire(pts, sides(6, 10), r, false)), m0, solid, 0, materials.copper, theme.tones[cools ? "cold" : "hot"]);
      }
      const n = 14;
      for (let k = 0; k < n; k++) {
        const q = run * (0.8 + 0.4 * rand(k, 3)) + rand(k, 1);
        const f = q - Math.floor(q);
        const x = w * 0.78 * (2 * rand(k + Math.floor(q) * 31, 2) - 1);
        const z = solid > 0 ? S * 0.3 * (2 * rand(k, 5) - 1) * (1 - flat) : 0;
        // Bubbles grow as they rise to the surface. Drops fall from the tube into the pool
        const y = cools ? y0 - amp + (top - y0 + amp) * f * f : y0 + amp * 0.5 + (top - y0 - amp * 0.5) * f;
        const d = S * (cools ? 0.05 : 0.035 + 0.06 * f) * clamp(Math.min(f, 1 - f) * 12, 0, 1);
        if (d < S * 0.004) continue;
        const c: RGB = cools ? cold : theme.dark ? [0.75, 0.8, 0.82] : [1, 1, 1];
        kit.put(G.ball(sides(10, 20)), scaled(mul(m0, at([x, y, z + S * 0.045 * flat])), d, d, d), kit.alpha, 0, { ...painted, glow: 0.4 + 0.6 * flat }, c);
      }
    }
    line([...shell, shell[0]], 2.25, "ink");
  }

  // The name stands on the inside, the energy on the outside
  const put = (q: P2): { side: string; o: P2 } => {
    const o = spun(turn, q);
    return { o, side: Math.abs(o[0]) > 0.5 ? (o[0] > 0 ? "right" : "left") : o[1] > 0 ? "top" : "bottom" };
  };
  const inner = put([0, -1]);
  const lift = S * 0.07;
  const own = raw.side as string | undefined;
  const box_ = turn % 2 ? [B, A] : [A, B];
  const o = own ? (({ left: [-1, 0], right: [1, 0], top: [0, 1], bottom: [0, -1] })[own] ?? [0, 0]) : inner.o;
  const E = p.energy && kind.energy ? num(p.energy, 0) : NaN;
  const lies = turn % 2 === 1;
  // On a phone a loop has no room for the names of both sides, so there they join the energy on the outside
  const outside = kit.small && lies && !own && Number.isFinite(E);
  if (!outside) kit.words([o[0] * (box_[0] + lift), o[1] * (box_[1] + lift), S * 0.06], own ?? inner.side);
  if (!Number.isFinite(E)) return;
  const into = !!kind.into === E >= 0;
  const share = clamp(Math.abs(E) / (kit.most || 1), 0, 1);
  const long = S * 0.62;
  const wide = Math.max(S * 0.3 * share, S * 0.016);
  const head = Math.min(long * 0.45, Math.max(wide * 0.9, S * 0.1));
  const tone: Tone = kind.energy === "work" ? "accent" : kind.into ? "hot" : "cold";
  const near = B + S * 0.06;
  const [a, b] = into ? [near + long, near] : [near, near + long];
  const s = Math.sign(b - a);
  const c = theme.tones[tone];
  const wing = Math.max(wide * 0.95, S * 0.06);
  const look: Surface = { ...painted, glow: 0.3 + 0.7 * flat };
  // A flat ribbon in the drawing, so that its width can be compared
  const arrow: P2[] = [[-wide / 2, a], [-wide / 2, b - s * head], [-wing, b - s * head], [0, b], [wing, b - s * head], [wide / 2, b - s * head], [wide / 2, a]];
  kit.put(G.extrude(s > 0 ? [...arrow].reverse() : arrow, [], S * (0.004 + 0.05 * (1 - flat))), T, kit.alpha, 0, look, c);
  const tip = spun(turn, [0, near + long / 2]);
  // Beside the part and above the arrow, so that long words grow away from the plant
  if (lies) {
    // The value stands on the other side of the arrow. On one line the two would push the plant together
    const lift = wing + kit.row * 0.65;
    kit.tell([Math.sign(tip[0]) * near, tip[1] + lift, S * 0.06], tip[0] < 0 ? "left" : "right", tone, "head");
    kit.tell([Math.sign(tip[0]) * near, tip[1] - lift, S * 0.06], tip[0] < 0 ? "left" : "right", tone, "value");
    if (outside) kit.words([Math.sign(tip[0]) * near, tip[1] + lift + kit.row, S * 0.06], tip[0] < 0 ? "left" : "right");
  }
  // At the far end of the arrow, clear of the numbers on the pipes
  else kit.tell([tip[0] + wing + u * 0.8, tip[1] + Math.sign(tip[1]) * (kit.small ? long / 2 : 0), S * 0.06], "right", tone);
}
const at = (q: V3): M4 => Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...q, 1);

// ------------------------------------------------------------------ the vocabulary

const roleOf = (n: CNode) => n.vocab?.types[n.type].role;
/** The way of a pipe or a vessel, in its own group. */
export const pipeOf = ({ p }: CNode, e: Env): V3[] => pipeWay(endOf(p.from, e), endOf(p.to, e), ((p.via ?? []) as Fn[][]).map((q) => [q[0](e), q[1](e), q[2](e)] as V3), 0.4);

/** Where a tracer is: half of a pipe, then a machine, then half of the next pipe. */
function onLoop(n: CNode, s: number, e: Env, kit: Draw): V3 | null {
  const loop = n.all.get(String(n.raw.loop));
  const all = kit.scene.nodes.filter((q) => q.parent === loop && roleOf(q) === "machine");
  if (!loop || !all.length || !Number.isFinite(s)) return null;
  // In the order of the document, whatever order they were compiled in
  const order = Object.keys(kit.sim.p.doc.nodes);
  all.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const count = all.length;
  const k = ((Math.floor(s) % count) + count) % count;
  const rest = s - Math.floor(s);
  const between = (a: CNode, b: CNode, w: number): V3 => {
    const pipe = kit.scene.nodes.find((q) => roleOf(q) === "pipe" && q.parent === loop && q.raw.from === `${a.id}.out` && q.raw.to === `${b.id}.in`);
    const way = (pipe && wayOf(pipe, e)) ?? pipeWay(placeOf(a, "out", e, loop), placeOf(b, "in", e, loop), [], 0.4);
    return onWay(way, lengthOf(way) * w).at;
  };
  const m = matrixOf(loop, e);
  let q: V3;
  if (rest < 0.2) q = between(all[(k - 1 + count) % count], all[k], 0.5 + rest * 2.5);
  else if (rest > 0.8) q = between(all[k], all[(k + 1) % count], (rest - 0.8) * 2.5);
  else {
    const [a, b] = [placeOf(all[k], "in", e, loop).at, placeOf(all[k], "out", e, loop).at];
    q = a.map((v, i) => v + ((b[i] - v) * (rest - 0.2)) / 0.6) as V3;
  }
  return apply(m, ...q);
}
function drawTracer(n: CNode, kit: Draw): void {
  const { e, theme, sides } = kit;
  const q = onLoop(n, (n.p.s as Fn)(e), e, kit);
  if (!q) return;
  const r = n.p.r ? (n.p.r as Fn)(e) : kit.u * 1.5;
  const w = apply(kit.m, q[0], q[1], q[2] + r + 0.12);
  kit.put(G.rod(sides(20, 40)), along(w, [0, 0, 1], 1, [2.7 * r, r * 0.02, 2.7 * r]), kit.alpha, 0, { ...painted, glow: 1 }, theme.dark ? [0.02, 0.02, 0.02] : [1, 1, 1]);
  kit.put(G.ball(sides(16, 32)), compose(w, [0, 0, 0], [2 * r, 2 * r, 2 * r]), kit.alpha, 0, { ...painted, glow: 0.5 }, theme.tones[(n.raw.tone as Tone | undefined) ?? "accent"]);
  kit.words([q[0] + r * 1.4, q[1], q[2] + r], "right");
}
/** Words before the first value, and from there on. */
function halves(all: Words) {
  const cut = (from: boolean) => {
    const rows = Object.entries(all).flatMap(([l, ps]) => {
      const k = ps.findIndex((q) => valuesOf([q]).length > 0);
      const own: Part[] = k < 0 ? (from ? [] : ps) : from ? ps.slice(k) : ps.slice(0, k);
      return own.length ? [[l, own] as const] : [];
    });
    return rows.length ? Object.fromEntries(rows) : undefined;
  };
  return { head: cut(false), value: cut(true) };
}
const energyWords = (k: Kind) => `${k.energy === "work" ? "Work" : "Heat"} ${k.into ? "in" : "out"}`;

const MACHINE: Fields = {
  size: expr("2 by default"),
  dir: one(["right", "up", "left", "down"], "The way the fluid goes through it. right by default; a loop sets it"),
  run: expr("How far it has run, in turns. Moves the rotor, the bubbles and the drops. t by default"),
  side: side("Where its name stands. On the inside of a loop by default"),
  opacity: expr("0 to 1"),
};
const WORK: Fields = {
  energy: expr("Work or heat that crosses its side. Draws an arrow with its value. In one plant all these arrows share a scale, so their widths compare"),
  energyLabel: text("Words of that arrow, instead of the usual \"Work out {value}\""),
};
const HAS = "Its ports are in, out and side.";

export const plants: Vocab = {
  name: "Plant",
  turns: ["pipe", "tracer"],
  types: {
    pump: { doc: `A pump: raises the pressure of a liquid. ${HAS}`, fields: { ...MACHINE, ...WORK }, sign: "arrow", tone: "accent", role: "machine", start: { size: 0.4 } },
    compressor: { doc: `A compressor for gas: wide at the inlet, narrow at the outlet. ${HAS}`, fields: { ...MACHINE, ...WORK }, tone: "accent", role: "machine", sign: "arrow", start: { size: 0.4 } },
    turbine: { doc: `A turbine: narrow at the inlet, wide at the outlet. ${HAS}`, fields: { ...MACHINE, ...WORK }, sign: "arrow", tone: "accent", role: "machine", start: { size: 0.4 } },
    boiler: { doc: `A vessel where liquid boils on a hot tube. ${HAS}`, fields: { ...MACHINE, ...WORK }, tone: "hot", role: "machine", sign: "arrow", start: { size: 0.4 }, words: "steam heat" },
    evaporator: { doc: `A vessel where cold liquid boils and takes in heat, as in a refrigerator. ${HAS}`, fields: { ...MACHINE, ...WORK }, tone: "hot", role: "machine", sign: "arrow", start: { size: 0.4 }, words: "refrigerator heat exchanger" },
    condenser: { doc: `A vessel where vapour turns to liquid on a cooled tube. ${HAS}`, fields: { ...MACHINE, ...WORK }, sign: "arrow", tone: "cold", role: "machine", start: { size: 0.4 } },
    valve: { doc: `A valve, or anything else that throttles. ${HAS}`, fields: { ...MACHINE, kind: one(VALVES, "The general sign by default. gate, globe, ball, check (one way), control (with a drive) and relief (with a spring) have a sign of their own, and in 3D a body that is cut open"), open: expr("How far it is open, 0 to 1. For a valve with a `kind`. Shut valves are dark on a flow sheet. 1 by default") }, sign: "arrow", tone: "cold", role: "machine", start: { size: 0.4 }, words: "throttle expansion" },
    tank: { doc: `A tank with liquid: closed, with a roof for storage, open, or a sphere. ${HAS}`, fields: { ...MACHINE, level: expr("How full it is, 0 to 1"), kind: one(TANKS, "closed by default. storage has a roof, open has none, sphere is for gas under pressure"), tone: one(TONES, "Of the liquid, when it has a `kind`. cold by default") }, sign: "arrow", tone: "cold", role: "machine", start: { size: 0.4 }, words: "vessel reservoir" },
    pipe: {
      doc: "A pipe with the fluid that moves in it. Between two ports it finds its own way at right angles.",
      fields: {
        ...ENDS, via: list(place(), "Corners it has to pass"), r: expr("Radius"),
        moved: expr("How far the fluid has gone. t by default"), dry: expr("Share of vapour: 0 liquid, 1 vapour. In between, slugs of liquid move with the vapour"),
        look: one(["pipe", "line"], "line: the thin line of a flow sheet, with an arrow head at its end. pipe by default"),
        tone: one(TONES, "cold by default, and ink for a line"), ...SHADE, side: side("Where its label stands"), opacity: expr("0 to 1"),
      },
      sign: "line", role: "pipe", start: { r: 0.02, dry: 0 }, words: "tube duct",
    },
    tracer: {
      doc: "A marked bit of fluid that goes round a loop. Give a chart the same place with passed(s), and both move together.",
      fields: { loop: req(node(["group"], "The group with `layout`")), s: req(expr("Its place. From k to k + 1 it passes machine number k, counted from 0; at whole numbers it is in the middle of a pipe")), r: expr("Radius"), tone: one(TONES, "accent by default"), opacity: expr("0 to 1") },
      sign: "dot", start: { loop: "loop", s: "t" },
      with: { loop: { type: "group", layout: "loop", size: [1.6, 1] }, ...Object.fromEntries(["pump", "boiler", "turbine", "condenser"].map((type) => [type, { type, in: "loop", size: 0.4 }])) }, words: "drop particle follow",
    },
  },
  layouts: {
    loop: {
      doc: "loop: the machines in it stand around a rectangle, clockwise from the left, in the order of the document.",
      place: (doc, group, typeOf) => {
        const all = Object.entries(doc.nodes).filter(([, n]) => n.in === group && n.at === undefined && typeOf(n)?.role === "machine");
        const { size } = doc.nodes[group];
        const [w, h] = Array.isArray(size) ? size.map(Number) : [9, 6];
        const spots = loopPlaces(all.length, w, h);
        return Object.fromEntries(all.map(([id], k) => [id, spots[k]]));
      },
    },
  },
  group: { size: f("point", "Width and height of the loop, [9, 6] by default.") },
  // Rotors and fluid move with the clock when nobody says how far they are
  plan: () => (_, raw) => (PLANT[raw.type] && raw.run === undefined ? { ...raw, run: "t" } : raw.type === "pipe" && raw.moved === undefined ? { ...raw, moved: "t" } : raw),
  compile: (n, c) => {
    const { type, raw } = n;
    const kind = PLANT[type];
    if (raw.energy !== undefined && kind?.energy) {
      n.p.tells = c.say((raw.energyLabel as Text | undefined) ?? `${energyWords(kind)} {${raw.energy}:3}`, "energyLabel");
      n.p.split = halves(n.p.tells);
    }
    if (type !== "tracer") return;
    const loop = String(raw.loop);
    if (c.doc.nodes[loop]?.layout !== "loop") c.err(`${c.path}.loop`, `"${loop}" is not a group with a layout`, 'Give a group "layout": "loop" and put the machines in it');
    else for (const [id, q] of Object.entries(c.doc.nodes)) if (id === loop || (q.in === loop && c.typeOf(q)?.role)) c.follow(id);
  },
  link: (nodes) => {
    // One scale for all energies of a plant, so each arrow depends on all of them
    const powered = nodes.filter((n) => n.p.tells);
    const own = new Map(powered.map((n) => [n, n.deps]));
    for (const n of powered) n.deps = [...new Set(powered.filter((q) => q.parent === n.parent).flatMap((q) => own.get(q)!))];
  },
  ports: (n) => (PLANT[n.type] ? PORTS : n.type === "pipe" ? ["from", "to", "mid"] : undefined),
  place: (n, port, e) => (port && PLANT[n.type] ? portOf(n.type, n.raw as { dir?: unknown }, n.p.size ? (n.p.size as Fn)(e) : 2, port) : undefined),
  way: (n, e) => (n.type === "pipe" ? pipeOf(n, e) : null),
  draw: (n, kit) => {
    const { type, p, raw } = n;
    if (type === "tracer") return drawTracer(n, kit);
    if (type === "pipe") return drawPipe(pipeOf(n, kit.e), p, raw, { ...kit, words: (at, side) => kit.say(at, side, undefined, { tone: "ink" }) }, 2);
    const all = p.tells ? kit.scene.nodes.filter((q) => q.p.tells && q.parent === n.parent) : [];
    drawPlant(type, p, raw, {
      ...kit, row: kit.width * (kit.small ? 17 / 360 : 20 / 720), most: Math.max(...all.map((q) => Math.abs((q.p.energy as Fn)(kit.e))).filter(Number.isFinite), 0),
      tell: (at, side, tone, part) => {
        const own = part ? p.split[part] : p.tells;
        if (own) kit.say(at, side, own, { tone, key: part ?? "e" });
      },
    });
  },
  legend: (n, name) => {
    const kind = PLANT[n.type];
    if (!kind?.energy || n.raw.energy === undefined) return [];
    const words = energyWords(kind);
    return [{ src: [String(n.raw.energy)], label: typeof name === "string" ? `${name}: ${words.toLowerCase()}` : words }];
  },
};
