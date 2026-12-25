/**
 * A nerve cell and its spike. The voltage is a known shape that travels: a push that reaches the threshold
 * gives one full spike, a weaker one fades, and one that comes too soon after a spike gives nothing.
 * Who wants the equations of the channels solves them in the model, and hands the voltage over as `v`.
 */
import { Scope, type Compiled, type Env, type Fn } from "./expr.ts";
import { bent } from "./circuit.ts";
import { along, clamp, compose, cross, dot, ease, len, mul, sub, unit, type M4, type V3 } from "./math.ts";
import * as G from "./geo.ts";
import { colorAt, painted, type MapName, type RGB } from "./look.ts";
import { lengthOf, onWay } from "./place.ts";
import type { CNode, Draw, Work } from "./vocab.ts";
import type { StemDoc } from "./types.ts";

export type Nerve = {
  rest: number; threshold: number; peak: number; low: number;
  /** Lengths of the axon in one unit of time, and how long the spike lasts at one place */
  speed: number; width: number;
  /** Sleeves of myelin, 0 for a bare axon */
  sleeves: number;
  /** When a push came, how strong it was in mV, and whether it gave a spike */
  shots: { at: number; push: number; spike: boolean; /** Came while the membrane still rested */ early: boolean }[];
};
const MOST = 2000;
/** The parts of a spike, as shares of its length: up to the threshold, to the peak, below rest, and back */
const [FOOT, TOP, DIP] = [0.15, 0.32, 0.62];

/** What each push does. After a spike the membrane rests for the length of one spike. */
export function shotsOf(times: readonly number[], pushes: readonly number[], needed: number, width: number): Nerve["shots"] {
  let last = -Infinity;
  return times.map((at, i) => {
    const push = pushes[i] ?? pushes.at(-1) ?? needed * 1.5;
    const early = at - last < width - 1e-9;
    const spike = push >= needed - 1e-9 && !early;
    if (spike) last = at;
    return { at, push, spike, early };
  });
}
/** When a spike that starts at 0 comes to the place s. Under a sleeve it hurries, and it waits at each gap. */
export function arrival(n: Pick<Nerve, "speed" | "sleeves">, s: number): number {
  if (!n.sleeves) return s / n.speed;
  const k = Math.min(n.sleeves - 1e-9, Math.max(0, s * n.sleeves));
  const i = Math.floor(k);
  const f = k - i;
  return (i + (f < 0.85 ? 0.2 * f : 0.17 + (f - 0.85) * (0.83 / 0.15))) / n.sleeves / n.speed;
}
/** The spike above rest at one place, x of its length after it began there. */
function spike(n: Nerve, x: number): number {
  if (x <= 0 || x >= 1) return 0;
  const [th, up, dn] = [n.threshold - n.rest, n.peak - n.rest, n.low - n.rest];
  if (x < FOOT) return th * (x / FOOT) ** 2;
  if (x < TOP) return th + (up - th) * Math.sin(((x - FOOT) / (TOP - FOOT)) * (Math.PI / 2));
  if (x < DIP) return up + (dn - up) * ease((x - TOP) / (DIP - TOP));
  return dn * (1 - ease((x - DIP) / (1 - DIP)));
}
/** Voltage at the place s, 0 at the cell body and 1 at the far end, at the time t. */
export function voltage(n: Nerve, s: number, t: number): number {
  let v = n.rest;
  const late = arrival(n, clamp(s, 0, 1));
  for (let i = n.shots.length - 1; i >= 0; i--) {
    const q = n.shots[i];
    const x = (t - q.at) / n.width;
    if (x <= 0) continue;
    if (x > late / n.width + 6) break;
    if (q.spike) v += spike(n, x - late / n.width);
    // Too weak, or too early: it fades on the way and with time
    else v += Math.min(q.push, (n.threshold - n.rest) * 0.98) * Math.exp(-s / 0.12) * (x / 0.2) * Math.exp(1 - x / 0.2) * (q.early ? 0.25 : 1);
  }
  return v;
}
/** Where in its course the spike is at a place, 0 to 1, or -1 when there is none. */
function course(n: Nerve, s: number, t: number): number {
  const late = arrival(n, s);
  for (let i = n.shots.length - 1; i >= 0; i--) {
    const x = (t - n.shots[i].at - late) / n.width;
    if (n.shots[i].spike && x > 0) return x < 1 ? x : -1;
  }
  return -1;
}

export type NerveWork = Work & { deps: Set<number>; trace: (e: Env) => Nerve };
/** Reads each neuron of the document, and gives its voltage to the formulas. */
export function nerves(doc: StemDoc, scope: Scope, compile: (x: unknown, path: string) => Compiled | null, error: (path: string, message: string) => void): Map<string, NerveWork> {
  const out = new Map<string, NerveWork>();
  for (const [id, n] of Object.entries(doc.nodes)) {
    if (n.type !== "neuron" || n.v !== undefined) continue;
    const path = `nodes.${id}`;
    const deps = new Set<number>();
    const input = (x: unknown, key: string): Fn => {
      const c = compile(x, `${path}.${key}`);
      c?.deps.forEach((d) => deps.add(d));
      return c?.f ?? (() => NaN);
    };
    const listed = Array.isArray(n.fire);
    const count = listed ? (n.fire as unknown[]).length : 0;
    const pushes = n.push === undefined ? [] : Array.isArray(n.push) ? (n.push as unknown[]) : [n.push];
    const fs: Fn[] = [
      input(n.rest ?? -70, "rest"), input(n.threshold ?? -55, "threshold"), input(n.peak ?? 30, "peak"), input(n.low ?? -80, "low"),
      input(n.speed ?? 0.5, "speed"), input(n.width ?? 1, "width"), input(n.myelin ?? 0, "myelin"), input(doc.time?.duration ?? 100, "fire"),
      ...(listed ? (n.fire as unknown[]).map((x, i) => input(x, `fire.${i}`)) : [input(n.fire ?? 0.4, "fire")]),
      ...pushes.map((x, i) => input(x, Array.isArray(n.push) ? `push.${i}` : "push")),
    ];
    const valid = (e: Env): string | undefined => {
      const v = fs.map((f) => f(e));
      if (v.some(Number.isNaN)) return "One of its settings is not a number";
      if (!(v[0] < v[1] && v[1] < v[2])) return "`rest`, `threshold` and `peak` must go up in this order, in mV";
      if (v[3] > v[0]) return "`low` is the dip after the spike. It must not be above `rest`";
      if (!(v[4] > 0) || !(v[5] > 0)) return "`speed` and `width` must be above 0";
      if (!listed && !(v[8] >= 0)) return "`fire` is a rate, spikes in one unit of time, or a list of times. It must not be below 0";
      return undefined;
    };
    if (listed) {
      const times = (n.fire as unknown[]).filter((x): x is number => typeof x === "number");
      if (times.length === count && times.some((x, i) => i && x < times[i - 1])) error(`${path}.fire`, "Write the times in order");
    }
    const key = new Float64Array(fs.length).fill(NaN);
    let kept: Nerve | undefined;
    const trace = (e: Env): Nerve => {
      let same = !!kept;
      for (let i = 0; i < fs.length; i++) {
        const v = fs[i](e);
        if (!Object.is(v, key[i])) [key[i], same] = [v, false];
      }
      if (same) return kept!;
      const [rest, threshold, peak, low, speed, width, myelin, until] = key;
      const times = listed ? [...key.subarray(8, 8 + count)] : key[8] > 0 ? Array.from({ length: Math.min(MOST, Math.floor(until * key[8] + 1e-9) + 1) }, (_, i) => i / key[8]) : [];
      const strong = [...key.subarray(listed ? 8 + count : 9)];
      return (kept = { rest, threshold, peak, low, speed: Math.max(1e-9, speed), width: Math.max(1e-9, width), sleeves: clamp(Math.round(myelin) || 0, 0, 24), shots: shotsOf(times, strong, threshold - rest, width) });
    };
    out.set(id, { deps, trace, valid, at: "" });
    const give = (ending: string, args: string[], body: (n: Nerve, a: number, b: number) => number) => {
      const name = `${id.replace(/\W/g, "_")}_${ending}`;
      if (scope.fns.has(name) || scope.has(name)) return error(path, `Choose another name. ${name} is taken`);
      const inner = new Scope(scope);
      const slots = args.map((a) => inner.add(a));
      scope.fns.set(name, { args, slots, deps, native: true, ast: { k: "sym", name: "none", pos: 0 }, body: (e) => body(trace(e), e[slots[0]], e[slots[1] ?? slots[0]]) });
    };
    give("v", ["s", "t"], voltage);
    give("spikes", ["t"], (q, t) => q.shots.reduce((k, x) => k + (x.spike && x.at <= t ? 1 : 0), 0));
  }
  return out;
}

// ------------------------------------------------------------------ the drawing

const num = (f: Fn | undefined, e: Env, d: number) => {
  const v = f ? f(e) : d;
  return Number.isFinite(v) ? v : d;
};
export const pale = (c: RGB, dark: boolean, k: number): RGB => c.map((v) => v + ((dark ? 0.03 : 0.93) - v) * k) as RGB;
/** A ball that may be flattened. G.ball is quicker, and every painter draws it only as a true sphere. */
export const pebble = (seg: number) => G.lathe(Array.from({ length: 11 }, (_, k): [number, number] => [k % 10 ? Math.sin((k / 10) * Math.PI) / 2 : 0, -Math.cos((k / 10) * Math.PI) / 2]), 0, Math.PI * 2, seg);
const at3 = (f: Fn[], e: Env): V3 => [f[0](e), f[1](e), f[2](e)];
const PIECES = 64;
export const sizesOf = (n: CNode, e: Env) => {
  const [a, b] = [at3(n.p.from, e), at3(n.p.to, e)];
  const L = len(sub(b, a));
  const soma = clamp(num(n.p.size, e, Math.min(0.42, L * 0.12)), 0.01, L * 0.4);
  return { a, b, L, soma, thin: clamp(num(n.p.thick, e, soma * 0.17), 0.002, soma) };
};
/** The way of the axon, from the middle of the cell body to where it branches. */
export function axonOf(n: CNode, e: Env): V3[] {
  const { a, b, soma } = sizesOf(n, e);
  const via = (n.p.via as Fn[][] | undefined)?.map((f) => at3(f, e)) ?? [];
  return via.length ? bent([a, ...via, b], soma * 2.5, 8) : [a, b];
}
type Body = { key: number[]; still: { geo: G.Geo; s: number }[]; tips: V3[]; spots: { q: V3; dir: V3 }[]; frame: M4; hill: number };
function bodyOf(way: V3[], soma: number, thin: number, sides: number): Omit<Body, "key"> {
  const x = unit(sub(way[1], way[0]));
  const up: V3 = Math.abs(x[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1];
  const y = unit(cross(up, x));
  const z = cross(x, y);
  const a = way[0];
  const frame = Float64Array.of(...x, 0, ...y, 0, ...z, 0, ...a, 1);
  const world = (u: number, v: number, w: number, o = a): V3 => [0, 1, 2].map((i) => o[i] + x[i] * u + y[i] * v + z[i] * w) as V3;
  const ring = G.circle(0, 0, 1, sides);
  const still: Body["still"] = [];
  const limb = (pts: V3[], from: number, to: number, s: number) => {
    const m = 9;
    const L = lengthOf(pts);
    const path = Array.from({ length: m }, (_, k) => onWay(pts, (k / (m - 1)) * L).at);
    still.push({ s, geo: { ...G.sweep(ring, path, path.map(() => 0), path.map((_, k) => from + (to - from) * Math.sqrt(k / (m - 1)))), brief: false } });
  };
  // Dendrites all round but where the axon leaves, each with two arms
  [62, 105, 148, 200, 248, 296].forEach((deg, k) => {
    const t = (deg / 180) * Math.PI;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    const w = k % 2 ? 0.28 : -0.22;
    const long = k % 2 ? 1.95 : 2.3;
    const out = (r: number, turn: number, d = w): V3 => world(soma * r * Math.cos(t + turn), soma * r * Math.sin(t + turn), soma * d * (r - 0.6));
    const fork = out(long * 0.68, 0.05);
    limb([world(soma * 0.55 * c, soma * 0.55 * s, 0), out(1.15, -0.06), fork], soma * 0.3, soma * 0.085, 0);
    limb([fork, out(long * 0.86, 0.2), out(long, 0.26)], soma * 0.085, soma * 0.03, 0);
    limb([fork, out(long * 0.84, -0.16), out(long * 0.93, -0.3, -w)], soma * 0.075, soma * 0.03, 0);
  });
  const S = lengthOf(way);
  const hill = soma * 1.5;
  // The hillock, where the axon begins
  limb([onWay(way, soma * 0.6).at, onWay(way, hill).at], soma * 0.52, thin, 0);
  const spots = Array.from({ length: PIECES }, (_, k) => {
    const { at, dir } = onWay(way, hill + ((k + 0.5) / PIECES) * (S - hill));
    return { q: at, dir };
  });
  // The far end, with its small knobs
  const end = way.at(-1)!;
  const last = onWay(way, S).dir;
  const across = unit(cross(up, last));
  const tips = [-1, -0.35, 0.35, 1].map((k): V3 => end.map((v, i) => v + last[i] * soma * (1.15 - 0.3 * Math.abs(k)) + across[i] * soma * k * 0.95 + up[i] * soma * (Math.abs(k) < 0.5 ? 0.25 * Math.sign(k) : 0)) as V3);
  for (const q of tips) limb([end, end.map((v, i) => v + (q[i] - v) * 0.5 + last[i] * soma * 0.14) as V3, q], thin * 0.8, thin * 0.5, 1);
  return { still, tips, spots, frame, hill };
}

export function drawNeuron(n: CNode, kit: Draw): void {
  const { p, raw } = n;
  const { e, m, theme, alpha, flat, sides, put } = kit;
  const { a, L, soma, thin } = sizesOf(n, e);
  if (!(L > 1e-6)) return;
  const way = axonOf(n, e);
  const kept = kit.stay("body") as Partial<Body>;
  const quality = sides(8, 14);
  const key = [soma, thin, quality, ...way.flat()];
  if (kept.key?.length !== key.length || key.some((v, i) => v !== kept.key![i])) Object.assign(kept, bodyOf(way, soma, thin, quality), { key });
  const { still, tips, spots, frame, hill } = kept as Body;

  const run = (p.run as NerveWork | undefined)?.trace(e);
  const t = num(p.clock, e, e[kit.sim.p.t]);
  const slot = n.scope.slots.get("px");
  const old = slot === undefined ? 0 : e[slot];
  const volt = (s: number) => {
    if (run) return voltage(run, s, t);
    if (slot !== undefined) e[slot] = s;
    return num(p.v, e, 0);
  };
  const [lo, hi] = p.range ? [p.range[0](e), p.range[1](e)] : [run?.low ?? -80, run?.peak ?? 30];
  const map = (raw.map as MapName | undefined) ?? "thermal";
  const tint = (s: number): RGB => colorAt(map, (volt(s) - lo) / (hi - lo || 1), [0, 0, 0]);
  const look = { ...painted, glow: 0.3 + 0.45 * flat };
  const [first, end] = [tint(0), tint(1)];
  for (const q of still) put(q.geo, m, alpha, 0, look, q.s ? end : first);
  const round = sides(16, 30);
  const stone = pebble(round);
  const ball = (o: M4, q: V3, r: number, c: RGB, high = r, k = alpha) => put(high === r ? G.ball(round) : stone, mul(o, compose(q, [0, 0, 0], [2 * r, 2 * r, 2 * high])), k, 0, look, c);
  ball(mul(m, frame), [0, 0, 0], soma, first, soma * 0.8);
  // The nucleus shows on the side of the reader
  const near = mul(m, Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...a, 1));
  ball(near, [0, 0, soma * 0.62], soma * 0.4, pale(theme.tones.acceleration, theme.dark, 0.25), soma * 0.26);
  ball(near, [soma * 0.08, soma * 0.06, soma * 0.84], soma * 0.13, theme.tones.acceleration, soma * 0.08);
  for (const q of tips) ball(m, q, thin * 1.35, end);

  const S = lengthOf(way) - hill;
  const piece = (S / PIECES) * 1.06;
  const rod = G.rod(sides(10, 18));
  spots.forEach(({ q, dir }, k) => put(rod, mul(m, along(q, dir, 1, [2 * thin, piece, 2 * thin])), alpha, 0, look, tint((k + 0.5) / PIECES)));
  if (slot !== undefined) e[slot] = old;

  const sleeves = run ? run.sleeves : clamp(Math.round(num(p.myelin, e, 0)), 0, 24);
  const coat = pale(theme.tones.moment, theme.dark, theme.dark ? 0.35 : 0.62);
  const gap = Math.min(0.15, (thin * 3.2 * Math.max(1, sleeves)) / S);
  for (let k = 0; k < sleeves; k++) {
    const { at, dir } = onWay(way, hill + ((k + 0.5) / sleeves) * S);
    const long = (S / sleeves) * (1 - gap);
    const r = thin * 2.3;
    // Open at the front, so that the axon stays in sight
    const coatAt = mul(m, along(at, dir, 1, [1, 1, 1]));
    for (const s of [-1, 1]) {
      const side = unit(cross(dir, Math.abs(dir[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1]));
      const w = r - thin;
      put(rod, mul(m, along(at.map((v, i) => v + side[i] * s * (thin + w / 2 + thin * 0.08)) as V3, dir, 1, [w, long, w * 1.7])), alpha, w * 0.45, look, coat);
    }
    put(rod, mul(coatAt, compose([0, 0, 0], [0, 0, 0], [2 * r, long, 2 * r])), alpha * 0.16, 0, look, coat, true);
  }

  if (raw.ions && run) {
    const places = sleeves ? sleeves - 1 : 12;
    const reach = soma * 0.75;
    for (let k = 0; k < places; k++) {
      const s = sleeves ? (k + 1) / sleeves : (k + 0.5) / places;
      const x = course(run, s, t);
      if (x < 0) continue;
      const { at, dir } = onWay(way, hill + s * S);
      const side = unit(cross(Math.abs(dir[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1], dir));
      // Sodium comes in while the voltage goes up, potassium leaves while it comes down
      for (const [from, to, sign, tone] of [[FOOT * 0.6, TOP + 0.06, -1, "accent"], [TOP, DIP + 0.2, 1, "velocity"]] as const) {
        const f = (x - from) / (to - from);
        if (f <= 0 || f >= 1) continue;
        const d = thin + reach * (sign > 0 ? f : 1 - f);
        const seen = Math.min(1, 5 * f, 5 * (1 - f));
        for (const u of [-1, 1]) for (const h of [-0.5, 0.5]) ball(m, at.map((v, i) => v + side[i] * u * d + dir[i] * h * thin * 1.7 * (sleeves ? 0.9 : 1.6)) as V3, thin * 0.42, theme.tones[tone], thin * 0.42, alpha * seen);
      }
    }
  }
  const mid = onWay(way, hill + S / 2);
  const below = raw.side === "bottom";
  const lift = Math.max(thin * 3, soma * 0.35) + kit.u;
  const out = unit(cross([0, 0, 1], mid.dir));
  const flip = dot(out, [0, 1, 0]) < 0 !== below ? -1 : 1;
  const side = (raw.side as string | undefined) ?? (Math.abs(mid.dir[0]) >= Math.abs(mid.dir[1]) ? "top" : "right");
  kit.words(mid.at.map((v, i) => v + (side === "right" ? [1, 0, 0] : side === "left" ? [-1, 0, 0] : out.map((c) => c * flip))[i] * lift) as V3, side);
}
/** Ports: the middle of the body, the place where the axon starts, the middle of the axon, and the far end. */
export function nervePort(n: CNode, port: string | undefined, e: Env): { at: V3; out?: V3 } | null {
  const { a, soma } = sizesOf(n, e);
  const way = axonOf(n, e);
  const S = lengthOf(way);
  if (port === "soma") return { at: a };
  if (port === "hillock") return { at: onWay(way, soma * 1.5).at };
  if (port === "axon" || port === undefined) return { at: onWay(way, soma * 1.5 + (S - soma * 1.5) / 2).at };
  if (port === "end") return { at: onWay(way, S).at, out: onWay(way, S).dir };
  return null;
}
