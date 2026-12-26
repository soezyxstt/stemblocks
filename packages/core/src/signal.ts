/**
 * Electronics, logic and control: parts with named ports, the way of the wires between them, and a layout
 * that runs from left to right. In the round the parts are things on a bench, in the flat view their symbols.
 */
import type { Env, Fn } from "./expr.ts";
import { bent, drawPart, HERE, leadOf, PART, PARTS, route, type Kit } from "./circuit.ts";
import { expr, f, list, MATERIALS, obj, one, place, req, side, text, TONES, type Fields } from "./form.ts";
import * as G from "./geo.ts";
import { materials, onDark, painted, rgb, type RGB, type Surface, type Tone } from "./look.ts";
import { along, clamp, cross, dot, len, mix, mul, scaled, sub, unit, type M4, type V3 } from "./math.ts";
import { endOf, lengthOf, onWay, placeOf } from "./place.ts";
import type { SceneNode, StemDoc, Text } from "./types.ts";
import type { CNode, End, Vocab, Words } from "./vocab.ts";

type P2 = [number, number];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;
type Raw = { type?: unknown; dir?: unknown; kind?: unknown; top?: unknown; inputs?: unknown; size?: unknown };

/** Parts between two ends, like a resistor */
export const TWO = new Set(["diode", "led", "ammeter", "voltmeter"]);
/** Parts with a place and ports. Half of the body and the default size are for the layout and for the wires. */
const HALF: Record<string, P2> = Object.assign(Object.create(null), {
  transistor: [0.36, 0.38], opamp: [0.4, 0.44], transformer: [0.36, 0.42], gate: [0.42, 0.34],
  transfer: [0.66, 0.42], sum: [0.2, 0.2], takeoff: [0, 0], terminal: [0.05, 0.05],
} satisfies Record<string, P2>);
export const CHIPS: ReadonlySet<string> = new Set(Object.keys(HALF));
/** Lines that find their own way */
export const LINKS: ReadonlySet<string> = new Set(["wire", "signal"]);
/** The size of a part that does not say it */
export const SIZE = 1.5;

const TURN: Record<string, readonly [P2, P2]> = { right: [[1, 0], [0, 1]], left: [[-1, 0], [0, 1]], up: [[0, 1], [-1, 0]], down: [[0, -1], [1, 0]] };
/** Its own two axes. A part that looks to the left is mirrored, so what was on top stays there. */
const axes = (raw: Raw) => TURN[raw.dir as string] ?? TURN.right;
const spun = (raw: Raw, [a, b]: P2): P2 => {
  const [x, y] = axes(raw);
  return [x[0] * a + y[0] * b, x[1] * a + y[1] * b];
};
const inputsOf = (raw: Raw) => (raw.kind === "not" || raw.kind === "buffer" ? 1 : clamp(Math.round(Number(raw.inputs ?? 2)) || 2, 2, 4));
/** The names of the ports of a part, each with its place for a size of 1 and the way out of the part. */
export function portsOf(type: string, raw: Raw): Record<string, [P2, P2]> {
  const [l, r, u, d]: P2[] = [[-1, 0], [1, 0], [0, 1], [0, -1]];
  switch (type) {
    case "transistor": {
      const kind = (raw.kind as string) ?? "npn";
      const [gate, high, low] = kind.endsWith("mos") ? ["gate", "drain", "source"] : ["base", "collector", "emitter"];
      // Current runs downwards in all four, so the two p kinds stand on their head
      const p = kind[0] === "p";
      return { [gate]: [[-0.5, 0], l], [high]: [[0.2, p ? -0.5 : 0.5], p ? d : u], [low]: [[0.2, p ? 0.5 : -0.5], p ? u : d] };
    }
    case "opamp": {
      const y = raw.top === "plus" ? -0.22 : 0.22;
      return { minus: [[-0.5, y], l], plus: [[-0.5, -y], l], out: [[0.5, 0], r] };
    }
    case "transformer": return { p1: [[-0.5, 0.4], l], p2: [[-0.5, -0.4], l], s1: [[0.5, 0.4], r], s2: [[0.5, -0.4], r] };
    case "gate": {
      const n = inputsOf(raw);
      return { ...Object.fromEntries(Array.from({ length: n }, (_, k) => ["abcd"[k], [[-0.48, inputAt(k, n)], l]])), out: [[0.52, 0], r] } as Record<string, [P2, P2]>;
    }
    case "transfer": case "sum": case "takeoff": case "terminal": {
      const [a, b] = HALF[type];
      return { in: [[-a, 0], l], out: [[a, 0], r], top: [[0, b], u], bottom: [[0, -b], d] };
    }
  }
  return {};
}
const inputAt = (k: number, n: number) => (n === 1 ? 0 : 0.18 * (n > 2 ? 1.25 : 1) * (1 - (2 * k) / (n - 1)));
export function chipPort(type: string, raw: Raw, size: number, port: string): { at: V3; out: V3 } | null {
  const all = portsOf(type, raw);
  if (!Object.hasOwn(all, port)) return null;
  const [at, out] = all[port];
  return { at: [...spun(raw, [at[0] * size, at[1] * size]), 0], out: [...spun(raw, out), 0] };
}
/** Half of the width and height that the body of a part takes up. */
export function chipHalf(type: string, raw: Raw, size: number): P2 {
  const [a, b] = HALF[type];
  return raw.dir === "up" || raw.dir === "down" ? [b * size, a * size] : [a * size, b * size];
}

// ------------------------------------------------------------------ layout from left to right

export type Spot = { at: V3; dir?: string; side?: string };
/** Parts of any kind that have been measured: half of the width and height, the height of a port, and the size that the gaps go by. */
export type Real = { half: (id: string) => P2; port: (id: string, name: string) => number; unit: number };
/**
 * Places parts by what they are connected to. The signal runs from left to right. What only leads back
 * goes below the main line, or above it when it ends in a port on top, and looks to the left.
 */
export function flowPlaces(parts: Record<string, Raw>, links: readonly { from: string; to: string }[], size?: readonly number[], real?: Real): Record<string, Spot> {
  const ids = Object.keys(parts);
  const cut = (s: string): [string, string] => [s.split(".")[0], s.split(".")[1] ?? ""];
  const all = links.map((l) => ({ a: cut(l.from), b: cut(l.to), back: false })).filter((l) => l.a[0] in parts && l.b[0] in parts && l.a[0] !== l.b[0]);
  const outs = (id: string) => all.filter((l) => l.a[0] === id);
  const ins = (id: string) => all.filter((l) => l.b[0] === id);
  const S = (id: string) => real?.unit ?? (Number(parts[id].size ?? SIZE) || SIZE);
  const half = (id: string, dir?: string) => real?.half(id) ?? chipHalf(String(parts[id].type), { ...parts[id], dir: parts[id].dir ?? dir }, S(id));

  // An edge that meets a part which is still open closes a loop
  const mark = new Map<string, number>();
  const visit = (id: string) => {
    mark.set(id, 1);
    for (const l of outs(id)) {
      const m = mark.get(l.b[0]);
      if (m === 1) l.back = true;
      else if (!m) visit(l.b[0]);
    }
    mark.set(id, 2);
  };
  [...ids.filter((id) => !ins(id).length), ...ids].forEach((id) => mark.has(id) || visit(id));

  // Feedback parts branch off and lead nowhere but back
  const returns = new Set<string>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const id of ids) {
      const next = outs(id);
      if (returns.has(id) || !next.length || !next.every((l) => l.back || returns.has(l.b[0]))) continue;
      if (!ins(id).some((l) => returns.has(l.a[0]) || outs(l.a[0]).some((q) => q.b[0] !== id && !q.back && !returns.has(q.b[0])))) continue;
      returns.add(id);
      grew = true;
    }
  }
  // An input that ends in the top or the bottom of a part stands right there
  const hung = new Map<string, { on: string; up: number }>();
  for (const id of ids) {
    const [l, more] = outs(id);
    if (l && !more && !ins(id).length && /^(top|bottom)$/.test(l.b[1])) hung.set(id, { on: l.b[0], up: l.b[1] === "top" ? 1 : -1 });
  }

  const main = ids.filter((id) => !returns.has(id) && !hung.has(id));
  const col = new Map(main.map((id) => [id, 0]));
  for (let k = 0; k < main.length; k++) for (const l of all) if (!l.back && col.has(l.a[0]) && col.has(l.b[0])) col.set(l.b[0], Math.max(col.get(l.b[0])!, col.get(l.a[0])! + 1));
  const last = Math.max(0, ...col.values());
  for (const id of main) if (parts[id].type === "terminal" && ins(id).length && !outs(id).length) col.set(id, last);

  const mean = ids.reduce((s, id) => s + S(id), 0) / (ids.length || 1);
  const x = new Map<string, number>();
  const y = new Map<string, number>(main.map((id) => [id, 0]));
  const rows = Array.from({ length: last + 1 }, (_, c) => main.filter((id) => col.get(id) === c));
  let edge = 0;
  rows.forEach((row, c) => {
    const w = Math.max(0, ...row.map((id) => half(id)[0]));
    const dots = row.every((id) => parts[id].type === "takeoff");
    if (c) edge += mean * (dots ? 0.5 : row.length + rows[c - 1].length > 2 ? 0.9 : 0.7);
    row.forEach((id) => x.set(id, edge + w));
    edge += 2 * w;
  });
  // Each part moves to the height of what it is connected to, and pushes its neighbours aside
  const port = (e: [string, string]) => real?.port(...e) ?? chipPort(String(parts[e[0]].type), parts[e[0]], S(e[0]), e[1])?.at[1] ?? 0;
  const settle = (row: string[], links: (id: string) => typeof all, start: boolean) => {
    const want = new Map(row.map((id, k) => {
      const near = links(id).filter((l) => !l.back && y.has(l.a[0]) && y.has(l.b[0]));
      const v = near.map((l) => (l.b[0] === id ? y.get(l.a[0])! + port(l.a) - port(l.b) : y.get(l.b[0])! + port(l.b) - port(l.a)));
      return [id, v.length ? middle(v) : start ? -k * mean : y.get(id)!];
    }));
    const order = row.map((id, k) => ({ id, k, w: want.get(id)! })).sort((a, b) => (row === rows[0] ? 0 : b.w - a.w) || a.k - b.k);
    const room = (a: string, b: string) => half(a)[1] + half(b)[1] + mean * (parts[a].type === "terminal" && parts[b].type === "terminal" ? 0.4 : 0.28);
    // Groups that touch share the shift
    const packs: { ids: string[]; at: number[]; w: number }[] = [];
    for (const o of order) {
      let pack = { ids: [o.id], at: [0], w: o.w };
      for (let up = packs.at(-1); up; up = packs.at(-1)) {
        const gap = room(up.ids.at(-1)!, pack.ids[0]);
        const low = up.w + up.at.at(-1)!;
        if (low - gap >= pack.w + pack.at[0] - 1e-9) break;
        packs.pop();
        const ids = [...up.ids, ...pack.ids];
        const at = [...up.at, ...pack.at.map((v) => v + up.at.at(-1)! - gap - pack.at[0])];
        pack = { ids, at, w: middle(ids.map((id, k) => want.get(id)! - at[k])) };
      }
      packs.push(pack);
    }
    for (const p of packs) p.ids.forEach((id, k) => y.set(id, p.w + p.at[k]));
  };
  if (rows.some((r) => r.length > 1)) {
    rows[0].forEach((id, k) => y.set(id, -k * mean * 0.8));
    rows.slice(1).forEach((r) => settle(r, ins, true));
    for (let k = 0; k < 4; k++) {
      [...rows].reverse().forEach((r) => settle(r, outs, false));
      rows.forEach((r) => settle(r, ins, false));
    }
  }

  const spots: Record<string, Spot> = {};
  for (const id of main) spots[id] = { at: [x.get(id)!, y.get(id)!, 0], ...(parts[id].type === "terminal" && { side: ins(id).length ? (outs(id).length ? "top" : "right") : "left" }) };
  for (const [id, h] of hung) {
    const on = spots[h.on];
    if (!on) continue;
    spots[id] = { at: [on.at[0], on.at[1] + h.up * (half(h.on)[1] + mean * 0.55), 0], dir: h.up > 0 ? "down" : "up", side: h.up > 0 ? "top" : "bottom" };
  }

  // Chains of feedback, the shortest next to the main line
  const seen = new Set<string>();
  const chains = [...returns].flatMap((id) => {
    if (seen.has(id) || ins(id).some((l) => returns.has(l.a[0]))) return [];
    const chain: string[] = [];
    for (let q: string | undefined = id; q && !seen.has(q); q = outs(q).find((l) => returns.has(l.b[0]))?.b[0]) {
      seen.add(q);
      chain.push(q);
    }
    const from = ins(id).map((l) => x.get(l.a[0])).find((v) => v !== undefined) ?? edge;
    const end = outs(chain.at(-1)!).find((l) => x.has(l.b[0]));
    return [{ chain, from, to: end ? x.get(end.b[0])! : 0, up: end?.b[1] === "top" }];
  }).sort((a, b) => a.from - a.to - (b.from - b.to));
  const free = [main, main].map((m, i) => (m.length ? (i ? Math.max(...m.map((id) => y.get(id)! + half(id)[1])) : Math.min(...m.map((id) => y.get(id)! - half(id)[1]))) : 0));
  for (const [id, h] of hung) if (spots[id]) free[+(h.up > 0)] = h.up > 0 ? Math.max(free[1], spots[id].at[1]) : Math.min(free[0], spots[id].at[1]);
  for (const c of chains) {
    const tall = Math.max(...c.chain.map((id) => half(id, "left")[1]));
    const s = c.up ? 1 : -1;
    const at = free[+c.up] + s * (tall + mean * 0.35);
    c.chain.forEach((id, k) => (spots[id] = { at: [c.from + ((c.to - c.from) * (k + 1)) / (c.chain.length + 1), at, 0], dir: "left" }));
    free[+c.up] = at + s * tall;
  }
  for (const id of ids) spots[id] ??= { at: [0, 0, 0] };

  const box = [0, 1].map((i) => [Math.min(...ids.map((id) => spots[id].at[i])), Math.max(...ids.map((id) => spots[id].at[i]))]);
  for (const id of ids) spots[id].at = spots[id].at.map((v, i) => {
    if (i > 1) return 0;
    const [lo, hi] = box[i];
    return (v - (lo + hi) / 2) * (size && hi > lo && Number(size[i]) > 0 ? Number(size[i]) / (hi - lo) : 1);
  }) as V3;
  return spots;
}

/** The places that a flow of gates and blocks gives, which follow from the document alone. */
export function flowOf(doc: StemDoc, group: string | undefined): Record<string, Partial<SceneNode>> {
  const own = Object.entries(doc.nodes).filter(([, n]) => n.in === group);
  const size = group === undefined ? undefined : doc.nodes[group].size;
  const spots = flowPlaces(
    Object.fromEntries(own.filter(([, n]) => CHIPS.has(n.type) && n.at === undefined)),
    own.filter(([, n]) => LINKS.has(n.type) && typeof n.from === "string" && typeof n.to === "string").map(([, n]) => ({ from: String(n.from), to: String(n.to) })),
    Array.isArray(size) ? size.map(Number) : undefined,
  );
  // What the author says goes first
  return Object.fromEntries(Object.entries(spots).map(([id, s]) => [id, Object.fromEntries(Object.entries(s).filter(([k]) => doc.nodes[id][k] === undefined)) as Partial<SceneNode>]));
}

/** The one that is closest to the mean, so that at least one wire runs straight. */
const middle = (v: number[]) => {
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return v.reduce((a, b) => (Math.abs(b - m) < Math.abs(a - m) - 1e-9 ? b : a));
};

// ------------------------------------------------------------------ the way of the wires

/** The body of a part, which no wire may cross. The last two say whether wires also keep clear of its ends in x and in y, 1 by default. */
export type Body = readonly [x0: number, y0: number, x1: number, y1: number, x?: number, y?: number];
export type Job = { a: End; b: End; /** A signal comes straight out of a part and straight into the next */ straight?: boolean };
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];
const wayOut = (e: End) => (e.out ? [0, 1, 2, 3].find((d) => DX[d] * e.out![0] + DY[d] * e.out![1] > 0.9) ?? -1 : -1);
const same = (p: V3, q: V3) => Math.abs(p[0] - q[0]) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6;

/**
 * Finds a way for each wire over a grid of lanes beside the bodies. It goes round the bodies, prefers few bends,
 * crosses other wires only when it must and never runs on top of one. Wires that share an end are one net:
 * they run together as far as they can, and get a dot where they part.
 */
export function routeAll(bodies: readonly Body[], jobs: readonly Job[], m: number): { ways: V3[][]; dots: { at: V3; job: number }[]; nets: number[] } {
  const net = jobs.map((_, k) => k);
  const find = (k: number): number => (net[k] === k ? k : (net[k] = find(net[k])));
  jobs.forEach((j, k) => jobs.slice(0, k).forEach((i, q) => {
    if ([j.a, j.b].some((p) => same(p.at, i.a.at) || same(p.at, i.b.at))) net[find(k)] = find(q);
  }));
  const nets = jobs.map((_, k) => find(k));

  const ends = jobs.map((j) => {
    const far = sub(j.b.at, j.a.at);
    const facing = j.a.out && j.b.out && dot(j.a.out, j.b.out) < -0.9 && dot(far, j.a.out) > 0 ? dot(far, j.a.out) / 2 : Infinity;
    return [j.a, j.b].map((e) => {
      const d = wayOut(e);
      const stub = e.loose ? 0 : Math.min((j.straight ? 1.5 : 0.8) * m, facing);
      return { at: e.at, d, stub: d < 0 ? 0 : stub, p: [e.at[0] + (d < 0 ? 0 : DX[d] * stub), e.at[1] + (d < 0 ? 0 : DY[d] * stub)] as P2 };
    });
  });
  const lanes = (i: 0 | 1): number[] => {
    const out: number[] = [];
    const add = (v: number, room: number) => Number.isFinite(v) && !out.some((q) => Math.abs(q - v) < room) && out.push(v);
    for (const e of ends.flat()) add(e.at[i], 1e-7), add(e.p[i], 1e-7);
    for (const k of [1, 2]) for (const b of bodies) add(b[i] - k * m, m * 0.55), add(b[i + 2]! + k * m, m * 0.55);
    for (const [a, b] of ends) add((a.p[i] + b.p[i]) / 2, m * 0.55);
    return out.sort((a, b) => a - b);
  };
  const [xs, ys] = [lanes(0), lanes(1)];
  const [nx, ny] = [xs.length, ys.length];
  const N = nx * ny;
  // Price of one unit of length on each piece of the grid, to the right [0] and up [1]
  const price = [new Float64Array(N).fill(1), new Float64Array(N).fill(1)];
  const over = (a: number, b: number, lo: number, hi: number) => Math.max(0, Math.min(b, hi) - Math.max(a, lo)) / (b - a || 1);
  for (const b of bodies) for (const [grow, cost] of [[0, 400], [m * 0.9, 2]]) {
    const [gx, gy] = [grow * (b[4] ?? 1), grow * (b[5] ?? 1)];
    const [x0, y0, x1, y1] = [b[0] - gx, b[1] - gy, b[2] + gx, b[3] + gy];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (i + 1 < nx && ys[j] > y0 && ys[j] < y1) price[0][j * nx + i] += cost * over(xs[i], xs[i + 1], x0, x1);
      if (j + 1 < ny && xs[i] > x0 && xs[i] < x1) price[1][j * nx + i] += cost * over(ys[j], ys[j + 1], y0, y1);
    }
  }
  // Whose wire lies on a piece, and whose end stands on a corner
  const used = [new Int32Array(N).fill(-1), new Int32Array(N).fill(-1)];
  const owner = new Int32Array(N).fill(-1);
  const near = (v: number[], q: number) => v.reduce((k, w, i) => (Math.abs(w - q) < Math.abs(v[k] - q) ? i : k), 0);
  const nodeOf = (p: readonly number[]) => near(ys, p[1]) * nx + near(xs, p[0]);
  jobs.forEach((_, k) => ends[k].forEach((e) => (owner[nodeOf(e.at)] = nets[k])));

  const cost = new Float64Array(N * 4);
  const from = new Int32Array(N * 4);
  const ways: V3[][] = jobs.map((j) => [j.a.at, j.b.at]);
  const long = (k: number) => Math.abs(ends[k][0].at[0] - ends[k][1].at[0]) + Math.abs(ends[k][0].at[1] - ends[k][1].at[1]);
  // Short ones first: they are the ones a reader expects to be straight
  for (const k of jobs.map((_, i) => i).sort((a, b) => long(a) - long(b) || a - b)) {
    const [a, b] = ends[k];
    if (![...a.p, ...b.p].every(Number.isFinite)) continue;
    const me = nets[k];
    const [start, goal] = [nodeOf(a.p), nodeOf(b.p)];
    const foreign = (n: number) => {
      for (const u of used) for (const q of [n, u === used[0] ? (n % nx ? n - 1 : -1) : n - nx]) if (q >= 0 && u[q] >= 0 && u[q] !== me) return true;
      return owner[n] >= 0 && owner[n] !== me;
    };
    cost.fill(Infinity);
    const heap = new Heap();
    const push = (s: number, c: number, f: number) => {
      if (c >= cost[s] - 1e-12) return;
      cost[s] = c;
      from[s] = f;
      heap.push(s, c);
    };
    for (let d = 0; d < 4; d++) if (a.d < 0 || (a.stub ? d === a.d : d !== (a.d + 2) % 4)) push(start * 4 + d, a.d < 0 || d === a.d ? 0 : m, -1);
    let end = -1;
    let best = Infinity;
    for (let s = heap.pop(); s >= 0; s = heap.pop()) {
      const c = cost[s];
      if (c >= best) break;
      const [n, d] = [s >> 2, s & 3];
      if (n === goal) {
        // It must not come out of the part it goes to
        const last = b.d < 0 || d === (b.d + 2) % 4 ? 0 : d === b.d ? 1e4 : 2 * m;
        if (c + last < best) [best, end] = [c + last, s];
      }
      const alien = n !== start && foreign(n);
      for (let q = 0; q < 4; q++) {
        if (q === (d + 2) % 4) continue;
        const [i, j] = [(n % nx) + DX[q], Math.floor(n / nx) + DY[q]];
        if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
        const to = j * nx + i;
        const piece = Math.min(n, to);
        const u = used[q & 1][piece];
        const l = q & 1 ? Math.abs(ys[j] - ys[Math.floor(n / nx)]) : Math.abs(xs[i] - xs[n % nx]);
        push(to * 4 + q, c + l * (u === me ? 0.4 : price[q & 1][piece]) + (u >= 0 && u !== me ? 1e3 + l : 0) + (q === d ? (alien ? 3 * m : 0) : 2 * m + (alien ? 1e3 : 0)), s);
      }
    }
    if (end < 0) continue;
    const back: number[] = [];
    for (let s = end; s >= 0; s = from[s]) back.unshift(s >> 2);
    back.slice(1).forEach((n, i) => (used[+(Math.abs(n - back[i]) >= nx && nx > 1)][Math.min(n, back[i])] = me));
    for (const e of [a, b]) if (e.stub) {
      let [n, to] = [nodeOf(e.at), nodeOf(e.p)];
      if (n > to) [n, to] = [to, n];
      for (const step = e.d & 1 ? nx : 1; n < to; n += step) used[e.d & 1][n] = me;
    }
    const z = jobs[k].a.at[2];
    const way: V3[] = [];
    for (const q of [[...a.at] as V3, ...back.map((n): V3 => [xs[n % nx], ys[Math.floor(n / nx)], z]), [b.at[0], b.at[1], z] as V3, [...b.at] as V3]) {
      if (way.length && len(sub(q, way.at(-1)!)) < 1e-9) continue;
      if (way.length > 1 && dot(unit(sub(way.at(-1)!, way.at(-2)!)), unit(sub(q, way.at(-1)!))) > 1 - 1e-9) way.pop();
      way.push(q);
    }
    if (way.length > 1) ways[k] = way;
  }

  // A dot where three or more pieces of one net meet
  const dots: { at: V3; job: number }[] = [];
  for (const me of new Set(nets)) {
    const own = jobs.map((_, k) => k).filter((k) => nets[k] === me);
    if (own.length < 2) continue;
    for (const k of own) for (const p of ways[k]) {
      if (dots.some((d) => same(d.at, p))) continue;
      const dirs = new Set<number>();
      for (const q of own) ways[q].forEach((v, i, w) => {
        if (!i) return;
        const u = w[i - 1];
        const d = sub(v, u);
        if (len(d) < 1e-9) return;
        const s = dot(sub(p, u), unit(d));
        if (s < -1e-6 || s > len(d) + 1e-6 || len(sub(sub(p, u), unit(d).map((x) => x * s) as V3)) > 1e-6) return;
        const turn = Math.round(Math.atan2(d[1], d[0]) / (Math.PI / 2)) & 3;
        if (s > 1e-6) dirs.add((turn + 2) & 3);
        if (s < len(d) - 1e-6) dirs.add(turn);
      });
      for (const q of own) for (const e of ends[q]) if (e.d >= 0 && same(e.at, p)) dirs.add((e.d + 2) & 3);
      if (dirs.size > 2) dots.push({ at: p, job: k });
    }
  }
  return { ways, dots, nets };
}
class Heap {
  private readonly s: number[] = [];
  private readonly c: number[] = [];
  push(s: number, c: number) {
    let i = this.s.length;
    for (; i; ) {
      const p = (i - 1) >> 1;
      if (this.c[p] <= c) break;
      this.s[i] = this.s[p];
      this.c[i] = this.c[p];
      i = p;
    }
    this.s[i] = s;
    this.c[i] = c;
  }
  /** The cheapest entry, or -1. One that was improved later comes twice, which does no harm. */
  pop(): number {
    const { s, c } = this;
    if (!s.length) return -1;
    const top = s[0];
    const [ls, lc] = [s.pop()!, c.pop()!];
    const n = s.length;
    if (n) {
      let i = 0;
      for (let k = 1; k < n; k = 2 * i + 1) {
        if (k + 1 < n && c[k + 1] < c[k]) k++;
        if (c[k] >= lc) break;
        s[i] = s[k];
        c[i] = c[k];
        i = k;
      }
      s[i] = ls;
      c[i] = lc;
    }
    return top;
  }
}
/** The way inside a part from one port to another, for charge that runs through it: along the coil of a transformer. */
export function throughPart(type: string, raw: Raw, size: number, a: string, b: string, flat: number): V3[] {
  if (type !== "transformer" || a[0] !== b[0] || a === b) return [];
  // In the round the coil lies further out, around its limb
  const x = (a[0] === "p" ? -1 : 1) * mix(0.42, 0.17, flat);
  return [a, b].map((q): V3 => [...spun(raw, [x * size, (q[1] === "1" ? 0.4 : -0.4) * size]), 0]);
}

// ------------------------------------------------------------------ drawing

export type SignalKit = Kit & {
  /** Words inside a block */
  inner: (at: V3) => void;
};
type Skin = Surface & { color: RGB };
const plain = (color: string, rough: number, metal = 0): Skin => ({ color: rgb(color), rough, metal, glow: 0 });
const CASE = plain("#26282a", 0.45);
const PRINT = plain("#f1f1ed", 0.5);
const LIGHTS: Record<string, RGB> = Object.fromEntries(Object.entries({ red: "#ff3b2f", green: "#35c759", blue: "#3b82ff", yellow: "#ffc21a", white: "#fff1cf" }).map(([k, v]) => [k, rgb(v)]));

/** The line of a wire or a signal, with its dots, its arrowhead and its value. */
export function drawLink(type: string, way: V3[], dots: readonly V3[], spot: Spot | null, p: Props, raw: Props, kit: Kit, head: number): void {
  const { theme, u, sides } = kit;
  if (way.length < 2 || !way.flat().every(Number.isFinite)) return;
  const bit = p.bit ? +((p.bit as Fn)(kit.e) > 0.5) : -1;
  const tone: Tone = (raw.tone as Tone | undefined) ?? (bit > 0 ? "current" : bit === 0 ? "muted" : "ink");
  const [solid, drawn] = [kit.alpha * (1 - kit.flat), kit.alpha * kit.flat];
  const r = p.r ? (p.r as Fn)(kit.e) : u * 0.42;
  const mat = materials[(raw.material as keyof typeof materials) ?? "steel"];
  const c = raw.tone || bit >= 0 ? theme.tones[tone] : type === "signal" ? theme.tones.ink : theme.dark ? onDark(mat.color) : mat.color;
  const look = type === "signal" || bit >= 0 ? painted : mat;
  const line = head ? [...way.slice(0, -1), onWay(way, Math.max(0, lengthOf(way) - head * 0.9)).at] : way;
  if (solid > 0 && r > 0) {
    // Short bends, so that a dot sits where the wires part
    const key = `link${sides(6, 14)},${r.toFixed(4)}|${line.map((q) => q.map((x) => x.toFixed(4)).join()).join(";")}`;
    kit.put(G.shape(key, () => G.wire(bent(line, r * 3, sides(2, 5)), sides(6, 14), r, false)), kit.m, solid * mat.alpha, 0, look, c);
  }
  kit.line(line.flat(), drawn, bit > 0 ? 3 : 2, tone);
  if (head) {
    const d = unit(sub(way.at(-1)!, way.at(-2)!));
    kit.put(G.cone(sides(10, 28)), mul(kit.m, along(way.at(-1)!.map((v, i) => v - d[i] * head) as V3, d, 1, [head * 0.8, head, head * (0.8 - 0.75 * kit.flat)])), kit.alpha, 0, { ...painted, glow: 0.3 + 0.7 * kit.flat }, c);
  }
  for (const q of dots) kit.put(G.ball(sides(10, 20)), scaled(mul(kit.m, at(q)), u * 1.5, u * 1.5, u * 1.5), kit.alpha, 0, { ...painted, glow: 0.3 + 0.7 * kit.flat }, c.map((v, i) => mix(v, theme.tones[tone][i], kit.flat)) as RGB);
  if (!spot) return;
  const side = (raw.side as string) ?? spot.side!;
  const o = OFF[side] ?? [0, 0];
  kit.words([spot.at[0] + o[0] * u * 0.8, spot.at[1] + o[1] * u * 0.4, spot.at[2] + r], side);
}
/** Where the words of a wire stand clear of parts and other wires: above a piece that lies, or beside one that stands. */
export function wordSpot(way: readonly V3[], side: string | undefined, bodies: readonly Body[], others: readonly (readonly V3[])[], m: number): Spot {
  let best: Spot = { at: way[0], side: side ?? "top" };
  let low = Infinity;
  const whole = lengthOf(way) || 1;
  let s = 0;
  for (let k = 1; k < way.length; k++) {
    const [a, b] = [way[k - 1], way[k]];
    const l = len(sub(b, a));
    const lies = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
    for (const f of [0.5, 0.3, 0.7]) for (const q of side ? [side] : lies ? ["top", "bottom"] : ["right", "left"]) {
      const o = OFF[q] ?? [0, 0];
      const p = a.map((v, i) => v + (b[i] - v) * f) as V3;
      const [w, h] = [0.9 * m, 0.7 * m];
      const [x, y] = [p[0] + o[0] * (w + 0.3 * m), p[1] + o[1] * (h + 0.3 * m)];
      const box: Body = [x - w, y - h, x + w, y + h];
      const meets = (c: Body) => c[0] < box[2] && c[2] > box[0] && c[1] < box[3] && c[3] > box[1];
      // A short piece near the start is better than one far away
      let cost = ((s + f * l) / whole) * 2 + (lies ? 0 : 3) + (q === "bottom" || q === "left" ? 0.7 : 0) + Math.max(0, 1 - l / (4 * m)) * 3 + Math.abs(f - 0.5);
      for (const c of bodies) if (meets(c)) cost += 12;
      for (const w of others) for (let i = 1; i < w.length; i++) if (meets([Math.min(w[i][0], w[i - 1][0]), Math.min(w[i][1], w[i - 1][1]), Math.max(w[i][0], w[i - 1][0]) + 1e-9, Math.max(w[i][1], w[i - 1][1]) + 1e-9])) cost += 6;
      if (cost < low - 1e-9) [low, best] = [cost, { at: p, side: q }];
    }
    s += l;
  }
  return best;
}
const OFF: Record<string, P2> = { left: [-1, 0], right: [1, 0], top: [0, 1], bottom: [0, -1] };
/** A part, solid and as a symbol. Its own x runs from one end to the other, or from the inputs to the output. */
export function drawSignal(type: string, p: Props, raw: Props, kit: SignalKit): void {
  const { e, theme, u, sides, flat } = kit;
  const num = (f: Fn | undefined, d: number) => (f ? f(e) : d);
  const [solid, drawn] = [kit.alpha * (1 - flat), kit.alpha * flat];
  const { ink } = theme.tones;
  const tone = (raw.tone as Tone | undefined) ?? "ink";
  const page: RGB = theme.dark ? (ink.map((v) => v + (0.02 - v) * 0.9) as RGB) : [0.93, 0.94, 0.94];
  const hot = theme.tones.current;
  const two = TWO.has(type);
  let [x, y, z, mid]: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]];
  let E = 0;
  if (two) {
    const [a, b] = [p.from, p.to].map((q: Fn[]) => q.map((f) => f(e)) as V3);
    E = len(sub(b, a)) / 2;
    if (!(E > 5e-7)) return;
    x = unit(sub(b, a));
    const up: V3 = Math.abs(x[2]) > 0.99 ? [1, 0, 0] : [0, 0, 1];
    z = unit(up.map((v, i) => v - x[i] * dot(up, x)) as V3);
    y = cross(z, x);
    mid = a.map((v, i) => (v + b[i]) / 2) as V3;
  } else [x, y] = axes(raw).map((q) => [...q, 0]) as V3[];
  const T = mul(kit.m, Float64Array.of(...x, 0, ...y, 0, ...z, 0, ...mid, 1));
  const S = num(p.size, two ? u * (type.endsWith("meter") ? 11 : 7) : SIZE);
  if (!(S > 0)) return;

  const skin = (s: Skin): RGB => (theme.dark ? onDark(s.color) : s.color);
  const put = (geo: G.Geo, m: M4, s: Surface, color: RGB, edge = 0, a = solid) => a > 0.004 && kit.put(geo, mul(T, m), a, edge, s, color, a < 0.5 * kit.alpha);
  const rod = (a: V3, b: V3, r: number, s: Skin, color = skin(s)) => {
    const h = len(sub(b, a));
    if (h > 1e-6) put(G.rod(sides(12, r > u ? 40 : 18)), along(a.map((v, i) => (v + b[i]) / 2) as V3, sub(b, a), 1, [2 * r, h, 2 * r]), s, color, Math.min(r, h) * 0.08);
  };
  const box = (c: V3, s: V3, k: Skin, color = skin(k)) => put(G.box(), scaled(at(c), ...s), k, color, Math.min(...s) * 0.12);
  const draw = (pts: P2[], w = 2, t: Tone = tone, a = 1) => drawn > 0 && kit.line(pts.flatMap(([a, b]) => mid.map((v, i) => v + x[i] * a + y[i] * b + z[i] * 0.02 * S)), drawn * a, w, t);
  const thin = (pts: V3[], r: number, s: Skin, color = skin(s)) => solid > 0 && put(G.shape(`thin${sides(5, 8)},${r.toFixed(4)}|${pts.map((q) => q.map((v) => v.toFixed(4)).join()).join(";")}`, () => G.wire(pts, sides(5, 8), r, false)), at([0, 0, 0]), s, color);
  const area = (pts: P2[], color: RGB, a = 1, lift = 0) => put(G.extrude(pts, [], 0.004 * S), at([0, 0, lift * S]), { ...painted, glow: 1 }, color, 0, drawn * a);
  /** A line of the symbol, which is also printed on the case */
  const print = (pts: P2[], h: number, w = 2, s: Skin = PRINT) => {
    draw(pts, w);
    thin(pts.map(([a, b]): V3 => [a, b, h]), 0.011 * S * (w > 2.5 ? 1.5 : 1), s, s.color);
  };
  /** From upright on the page to the directions of the part */
  const stand = (cx: number, cy: number, pts: P2[]): P2[] => pts.map(([a, b]) => [cx + x[0] * a + x[1] * b, cy + y[0] * a + y[1] * b]);
  const circle = (cx: number, cy: number, r: number) => G.circle(cx, cy, r, sides(28, 56)) as P2[];
  const closed = (pts: P2[]): P2[] => [...pts, pts[0]];
  /** A filled arrowhead with its tip at q */
  const tip = (q: P2, d: P2, s: number, color = theme.tones[tone]) => {
    const l = Math.hypot(...d) || 1;
    const [a, b] = [d[0] / l, d[1] / l];
    const pts: P2[] = [q, [q[0] - a * s - b * s * 0.45, q[1] - b * s + a * s * 0.45], [q[0] - a * s + b * s * 0.45, q[1] - b * s - a * s * 0.45]];
    area(pts, color, 1, 0.03);
    return pts;
  };
  const glow = (r: number, color: RGB, light: number, c: V3) => light > 0.01 && solid > 0 && [[1.45, 0.16]].forEach(([q, a]) => kit.put(G.ball(sides(10, 32)), mul(T, scaled(at(c), 2 * r * q, 2 * r * q, 2 * r * q)), solid * light * a, 0, { ...painted, glow: 1 }, color, true));
  const words = (hx: number, hy = hx) => {
    const own = raw.side as string | undefined;
    const side = own ?? (two && Math.abs(x[1]) > 0.7 ? "right" : "top");
    const o = OFF[side] ?? [0, 0];
    // Half of its width and height on the page
    const turned = Math.abs(x[1]) > 0.7;
    const [a, b] = turned ? [hy, hx] : [hx, hy];
    kit.words([mid[0] + o[0] * a, mid[1] + o[1] * b, mid[2]], side);
  };

  switch (type) {
    case "diode": case "led": {
      const led = type === "led";
      const h = Math.min(S / 2, E * 0.62);
      const on = clamp(num(led ? p.light : p.on, 0), 0, 1);
      const shine = led ? LIGHTS[(raw.glow as string) ?? "red"] : hot;
      const tri: P2[] = [[-h * 0.9, h], [h * 0.9, 0], [-h * 0.9, -h]];
      area(tri, page);
      if (on > 0.01) area(tri, shine, on, 0.005);
      draw(closed(tri));
      draw([[h * 0.9, h], [h * 0.9, -h]], 3.5);
      draw([[-E, 0], [-h * 0.9, 0]]);
      draw([[h * 0.9, 0], [E, 0]]);
      if (led) {
        for (const k of [0, 1]) {
          const a: P2 = [h * (-0.25 + 0.75 * k), h * (1.05 - 0.2 * k)];
          const b: P2 = [a[0] + h * 0.62, a[1] + h * 0.72];
          draw([a, b], 2);
          tip(b, [0.62, 0.72], h * 0.42);
        }
        const r = Math.min(S * 0.36, E * 0.5);
        const body: Skin = { rough: 0.15, metal: 0, glow: 0.12 + 0.88 * on, color: shine.map((v) => mix(v * 0.55, v, on)) as RGB };
        rod([0, 0, -r * 0.5], [0, 0, -r * 0.25], r * 1.18, body, body.color);
        rod([0, 0, -r * 0.3], [0, 0, r * 0.7], r, body, body.color);
        put(G.ball(sides(12, 40)), scaled(at([0, 0, r * 0.7]), 2 * r, 2 * r, 2 * r), body, body.color);
        glow(r, shine, on, [0, 0, r * 0.5]);
        for (const s of [-1, 1]) thin([[s * E, 0, 0], [s * r * 0.45, 0, 0], [s * r * 0.45, 0, -r * 0.6]], u * 0.42, { ...materials.steel }, theme.dark ? onDark(materials.steel.color) : materials.steel.color);
        return words(E * 0.6, h * 2.1);
      }
      const r = h * 0.62;
      const body: Skin = { ...CASE, glow: 0.7 * on };
      rod([-h * 1.1, 0, 0], [h * 1.1, 0, 0], r, body, skin(CASE).map((v, i) => mix(v, hot[i], on * 0.85)) as RGB);
      rod([h * 0.5, 0, 0], [h * 0.8, 0, 0], r * 1.03, PRINT);
      for (const s of [-1, 1]) rod([s * E, 0, 0], [s * h, 0, 0], u * 0.42, { ...materials.steel });
      return words(E * 0.6, h);
    }
    case "ammeter": case "voltmeter": {
      const r = Math.min(S / 2, E * 0.8);
      area(circle(0, 0, r), page);
      draw(closed(circle(0, 0, r)));
      for (const s of [-1, 1]) {
        rod([s * E, 0, 0], [s * r * 0.9, 0, 0], u * 0.42, { ...materials.steel });
        draw([[s * E, 0], [s * r, 0]]);
      }
      rod([0, 0, -r * 0.5], [0, 0, r * 0.3], r, CASE);
      rod([0, 0, r * 0.3], [0, 0, r * 0.34], r * 0.88, PRINT);
      const letter: P2[][] = type === "ammeter" ? [[[-0.3, -0.38], [0, 0.42], [0.3, -0.38]], [[-0.19, -0.1], [0.19, -0.1]]] : [[[-0.3, 0.4], [0, -0.4], [0.3, 0.4]]];
      for (const l of letter) draw(stand(0, 0, l.map(([a, b]) => [a * r, b * r])), 2.5);
      if (solid > 0) {
        const face = (q: P2[], w: number, color?: RGB) => thin(stand(0, 0, q).map(([a, b]): V3 => [a, b, r * 0.36]), r * w, CASE, color ?? CASE.color);
        for (const l of letter) face(l.map(([a, b]) => [a * r * 0.55, b * r * 0.55 - r * 0.45]), 0.03);
        const on = (k: number, q: number): P2 => [Math.cos(k) * r * q, Math.sin(k) * r * q - r * 0.12];
        face(Array.from({ length: 13 }, (_, k) => on(Math.PI * (0.18 + (0.64 * k) / 12), 0.74)), 0.018);
        // The needle rests on the left, or in the middle when it goes both ways
        const full = num(p.max, 1) || 1;
        const v = clamp(num(p.value, 0) / full, -1, 1);
        const s = raw.both ? (v + 1) / 2 : Math.max(0, v);
        face([on(0, 0), on(Math.PI * (0.82 - 0.64 * s), 0.74)], 0.028, theme.tones.accent);
      }
      return words(r);
    }
    case "transistor": {
      const kind = (raw.kind as string) ?? "npn";
      const [mos, pnp] = [kind.endsWith("mos"), kind[0] === "p"];
      const on = clamp(num(p.on, 0), 0, 1);
      const q = (a: number, b: number): P2 => [a * S, b * S];
      area(circle(0.05 * S, 0, 0.36 * S), page);
      draw(closed(circle(0.05 * S, 0, 0.36 * S)));
      const w = 2 + 1.5 * on;
      const t: Tone = on > 0.05 ? "current" : tone;
      const flip = pnp ? -1 : 1;
      if (mos) {
        draw([q(-0.5, 0), q(-0.13, 0)]);
        draw([q(-0.13, -0.2), q(-0.13, 0.2)], 2.5);
        for (const k of [-1, 0, 1]) draw([q(-0.05, k * 0.165 - 0.055), q(-0.05, k * 0.165 + 0.055)], 3);
        if (on > 0.05) draw([q(-0.05, -0.165), q(-0.05, 0.165)], 3, "current", on);
        for (const s of [-1, 1]) draw([q(-0.05, s * 0.165), q(0.2, s * 0.165), q(0.2, s * 0.5)], w, t);
        draw([q(-0.05, 0), q(0.2, 0), q(0.2, -0.165 * flip)]);
        tip(pnp ? q(0.14, 0) : q(-0.04, 0), [pnp ? 1 : -1, 0], 0.12 * S);
      } else {
        draw([q(-0.5, 0), q(-0.08, 0)]);
        draw([q(-0.08, -0.2), q(-0.08, 0.2)], 4);
        for (const s of [-1, 1]) draw([q(-0.08, s * 0.07), q(0.2, s * 0.25), q(0.2, s * 0.5)], w, t);
        const out: P2 = [0.28, -0.18 * flip];
        tip(pnp ? q(-0.03, 0.102) : q(0.17, -0.231), pnp ? [-0.28, -0.18] : out, 0.13 * S, theme.tones[t]);
      }
      const color = skin(CASE).map((v, i) => mix(v, hot[i], on * 0.5)) as RGB;
      const steel = { ...materials.steel };
      if (mos) {
        // A flat package with a metal tab
        box([0.05 * S, 0, 0.02 * S], [0.5 * S, 0.5 * S, 0.16 * S], CASE, color);
        box([0.05 * S, 0.1 * S, -0.07 * S], [0.42 * S, 0.62 * S, 0.03 * S], steel);
      } else {
        rod([0.05 * S, 0, -0.1 * S], [0.05 * S, 0, -0.06 * S], 0.35 * S, steel);
        rod([0.05 * S, 0, -0.06 * S], [0.05 * S, 0, 0.16 * S], 0.29 * S, { ...materials.aluminium, glow: 0.4 * on }, on > 0 ? (skin({ ...materials.aluminium }).map((v, i) => mix(v, hot[i], on * 0.6)) as RGB) : undefined);
      }
      if (solid > 0) for (const [a, b] of [[[-0.5, 0], [-0.1, 0]], [[0.2, 0.5], [0.2, 0.1]], [[0.2, -0.5], [0.2, -0.1]]] as [P2, P2][]) rod([a[0] * S, a[1] * S, 0], [b[0] * S, b[1] * S, -0.03 * S], u * 0.42, steel);
      return kit.words(labelAt(raw, S, [0.41, 0.36], "right"), (raw.side as string) ?? "right");
    }
    case "opamp": case "gate": {
      const top = 0.13 * S;
      const kind = (raw.kind as string) ?? "and";
      const k = (pts: P2[]): P2[] => pts.map(([a, b]) => [a * S, b * S]);
      const pins = Object.values(portsOf(type, raw));
      const amp = type === "opamp";
      box([0, 0, 0.02 * S], [0.86 * S, (amp ? 0.96 : 0.76) * S, 0.2 * S], CASE);
      const shape = amp ? { body: k([[-0.4, 0.44], [0.4, 0], [-0.4, -0.44]]), nose: 0.4, inlet: () => -0.4 } : gateShape(kind, S, sides(10, 20));
      const not = !amp && /^(not|nand|nor|xnor)$/.test(kind);
      area(shape.body, page);
      print(closed(shape.body), top);
      if ("more" in shape && shape.more) print(shape.more as P2[], top);
      const nose = shape.nose + (not ? 0.1 : 0);
      if (not) {
        const c = circle((shape.nose + 0.05) * S, 0, 0.05 * S);
        area(c, page, 1, 0.005);
        print(closed(c), top);
      }
      for (const [at_, out] of pins) {
        const right = out[0] > 0;
        const [a, b] = [at_[0] * S, at_[1] * S];
        draw([[a, b], [right ? nose * S : shape.inlet(at_[1]) * S, b]]);
        rod([a, b, 0], [(right ? 0.42 : -0.42) * S, b, 0], u * 0.42, { ...materials.steel });
      }
      if (amp) for (const [s, plus] of [[raw.top === "plus" ? -1 : 1, false], [raw.top === "plus" ? 1 : -1, true]] as const) {
        const c: P2 = [-0.29 * S, s * 0.22 * S];
        print([[c[0] - 0.06 * S, c[1]], [c[0] + 0.06 * S, c[1]]], top);
        if (plus) print([[c[0], c[1] - 0.06 * S], [c[0], c[1] + 0.06 * S]], top);
      }
      return kit.words(labelAt(raw, S, amp ? [0.44, 0.48] : [0.45, 0.38], "top"), (raw.side as string) ?? "top");
    }
    case "transformer": {
      const n = (p.turns as Fn[] | undefined)?.map((f) => clamp(Math.round(f(e)) || 1, 1, 14)) ?? [6, 6];
      const most = Math.max(...n);
      for (const [i, s] of [[0, -1], [1, 1]] as const) {
        // Bumps of one size, so that the number of turns can be compared
        const r = Math.min(0.4 / most, 0.1);
        const tall = r * n[i];
        const X = 0.17;
        const arcs = Array.from({ length: n[i] }, (_, k) => Array.from({ length: sides(7, 13) }, (_, j, l = sides(6, 12)): P2 => {
          const q = Math.PI / 2 - (Math.PI * j) / l;
          return [s * (X - Math.min(r, 0.1) * Math.cos(q)) * S, (tall - r * (2 * k + 1) + r * Math.sin(q)) * S];
        })).flat();
        draw([[s * 0.5 * S, 0.4 * S], [s * X * S, 0.4 * S], ...arcs, [s * X * S, -0.4 * S], [s * 0.5 * S, -0.4 * S]], 2.25);
        area(circle(s * 0.27 * S, Math.min(0.31, tall - 0.02) * S, 0.022 * S), theme.tones[tone]);
        if (solid > 0) {
          const h = 0.56 * S;
          put(G.coil(n[i] * 2, sides(4, 9), sides(10, 24)), along([s * 0.27 * S, 0, 0], [0, 1, 0], 1, [0.3 * S, h, 0.3 * S]), materials.copper, materials.copper.color, Math.min(0.02 * S, h / n[i] / 5));
          for (const q of [-1, 1]) thin([[s * 0.5 * S, q * 0.4 * S, 0], [s * 0.42 * S, q * 0.4 * S, 0], [s * 0.42 * S, q * 0.2 * S, 0]], u * 0.42, { ...materials.steel }, theme.dark ? onDark(materials.steel.color) : materials.steel.color);
          box([s * 0.27 * S, 0, 0], [0.13 * S, 0.7 * S, 0.13 * S], { ...materials.iron });
        }
      }
      for (const s of [-1, 1]) {
        draw([[s * 0.025 * S, 0.38 * S], [s * 0.025 * S, -0.38 * S]], 2.5);
        box([0, s * 0.35 * S, 0], [0.67 * S, 0.13 * S, 0.13 * S], { ...materials.iron });
      }
      return kit.words(labelAt(raw, S, [0.5, 0.46], "top"), (raw.side as string) ?? "top");
    }
    case "transfer": {
      const [a, b] = [HALF.transfer[0] * S, HALF.transfer[1] * S];
      const r: P2[] = [[-a, -b], [a, -b], [a, b], [-a, b]];
      area(r, page);
      draw(closed(r), 2.25);
      box([0, 0, 0], [2 * a, 2 * b, 0.3 * S], PRINT, theme.dark ? page : undefined);
      kit.inner([0, 0, 0.17 * S * (1 - flat)]);
      return kit.words(labelAt(raw, S, [0.68, 0.45], raw.dir === "left" ? "bottom" : "top"), (raw.side as string) ?? (raw.dir === "left" ? "bottom" : "top"));
    }
    case "sum": {
      const r = HALF.sum[0] * S;
      area(circle(0, 0, r), page);
      draw(closed(circle(0, 0, r)), 2.25);
      rod([0, 0, -0.1 * S], [0, 0, 0.1 * S], r, PRINT, theme.dark ? page : PRINT.color);
      const signs = (raw.signs ?? { in: "+", bottom: "-" }) as Record<string, string>;
      for (const [port, [, out]] of Object.entries(portsOf("sum", raw))) if (signs[port]) {
        const [cx, cy, l] = [out[0] * r * 0.58, out[1] * r * 0.58, r * 0.2];
        for (const bar of signs[port] === "+" ? [0, 1] : [0]) print(stand(cx, cy, bar ? [[0, -l], [0, l]] : [[-l, 0], [l, 0]]), 0.105 * S, 2, theme.dark ? PRINT : CASE);
      }
      return kit.words(labelAt(raw, S, [0.22, 0.22], "top"), (raw.side as string) ?? "top");
    }
    case "takeoff": case "terminal": {
      const r = type === "takeoff" ? u * 0.75 : 0.05 * S;
      const c = theme.tones[tone];
      put(G.ball(sides(12, 28)), scaled(at([0, 0, 0]), 2 * r, 2 * r, 2 * r), { ...painted, glow: 0.3 + 0.7 * flat }, c, 0, type === "takeoff" ? kit.alpha : solid);
      if (type === "terminal") {
        area(circle(0, 0, r), page, 1, 0.005);
        draw(closed(circle(0, 0, r)));
      }
      const side = (raw.side as string) ?? "top";
      const o = OFF[side] ?? [0, 0];
      return kit.words([o[0] * r * 1.8, o[1] * r * 1.8, 0], side);
    }
  }
}
function labelAt(raw: Props, S: number, half: P2, side: string): V3 {
  const o = OFF[(raw.side as string) ?? side] ?? [0, 0];
  const [a, b] = raw.dir === "up" || raw.dir === "down" ? [half[1], half[0]] : half;
  return [o[0] * a * S, o[1] * b * S, 0];
}
/** The outline of a gate, where its nose is, and where a line from an input meets its back. */
function gateShape(kind: string, S: number, n: number): { body: P2[]; more?: P2[]; nose: number; inlet: (y: number) => number } {
  const h = 0.34;
  const step = Array.from({ length: n + 1 }, (_, k) => k / n);
  const big = (pts: P2[]): P2[] => pts.map(([a, b]) => [a * S, b * S]);
  if (kind === "not" || kind === "buffer") return { body: big([[-0.32, 0.3], [0.3, 0], [-0.32, -0.3]]), nose: 0.3, inlet: () => -0.32 };
  if (kind === "and" || kind === "nand") return { body: big([[-0.38, h], ...step.map((f): P2 => [0.02 + h * Math.sin(f * Math.PI), h * Math.cos(f * Math.PI)]), [-0.38, -h]]), nose: 0.36, inlet: () => -0.38 };
  // The back is hollow, the front runs to a point
  const back = (y: number) => -0.38 + 0.13 * (1 - (y / h) ** 2);
  const front = step.map((f): P2 => [-0.1 + 0.48 * Math.sin((f * Math.PI) / 2), h * Math.cos((f * Math.PI) / 2)]);
  const x = kind.startsWith("x") ? 0.07 : 0;
  const hollow = step.map((f): P2 => [back(h * (2 * f - 1)), h * (2 * f - 1)]);
  return {
    body: big([[-0.38 + x, h], ...front, ...[...front].reverse().slice(1).map(([a, b]): P2 => [a, -b]), ...hollow.slice(0, -1).map(([a, b]): P2 => [a + x, b])]),
    more: x ? big(hollow) : undefined, nose: 0.38, inlet: back,
  };
}
const at = (q: V3): M4 => Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...q, 1);

// ------------------------------------------------------------------ wires of a group

/** All wires of a group that find their own way, and the parts they go round. Worked out again when one of these moves. */
type Net = { group?: CNode; parts: CNode[]; wires: CNode[]; slots: number[]; vals?: Float64Array; way: V3[][]; dots: { at: V3; job: number }[]; spots: (Spot | null)[]; head: number };
const sizeOf = (n: CNode, e: Env): number => (n.p.size ? (n.p.size as Fn)(e) : SIZE);

/** Finds the wires that go round the parts of their group, and lets them follow these parts. */
function weave(nodes: readonly CNode[], uses: ReadonlyMap<string, ReadonlySet<string>>): void {
  const free = (n: CNode) => !n.loops.length;
  const nets = new Map<CNode | undefined, Net>();
  for (const n of nodes) if (LINKS.has(n.type) && n.p.from && n.p.to && free(n)) {
    let net = nets.get(n.parent);
    if (!net) {
      const parts = nodes.filter((q) => q.parent === n.parent && free(q) && (CHIPS.has(q.type) || TWO.has(q.type) || (PARTS.has(q.type) && q.type !== "wire")));
      nets.set(n.parent, (net = { group: n.parent, parts, wires: [], slots: [], way: [], dots: [], spots: [], head: 0 }));
      net.slots = [...new Set(parts.flatMap((q) => q.deps))];
    }
    net.wires.push(n);
    n.p.net = net;
  }
  for (const net of nets.values()) {
    net.slots = [...new Set([...net.slots, ...net.wires.flatMap((w) => w.deps)])];
    for (const w of net.wires) w.deps = net.slots;
  }
  // What follows a wire has to know all of this too
  for (let grew = nets.size > 0; grew; ) {
    grew = false;
    for (const n of nodes) for (const id of uses.get(n.id) ?? []) {
      const to = nodes.find((q) => q.id === id);
      const more = to && (to.p.net || uses.has(id)) ? to.deps.filter((d) => !n.deps.includes(d)) : [];
      if (more.length) [n.deps, grew] = [[...n.deps, ...more], true];
    }
  }
}
/** The size that the lanes and the arrowheads of a group go by. */
function laneOf(net: Net, e: Env): number {
  const all = net.parts.filter((q) => CHIPS.has(q.type)).map((q) => sizeOf(q, e));
  const ends = net.parts.filter((q) => !CHIPS.has(q.type)).map((q) => len(sub(endOf(q.p.to, e).at, endOf(q.p.from, e).at))).filter((l) => l > 0);
  return Math.min(...all, ends.length ? ends.reduce((a, b) => a + b, 0) / ends.length : all.length ? Infinity : SIZE);
}
/** The way of a wire or a signal, in its own group. Null for a part. */
function linkWay(node: CNode, e: Env): V3[] | null {
  const { p } = node;
  if (!LINKS.has(node.type)) return null;
  if (p.points) return route((p.points as Fn[][]).map((q) => [q[0](e), q[1](e), q[2](e)] as V3));
  if (!p.from || !p.to) return null;
  const net = p.net as Net | undefined;
  if (!net) return route([endOf(p.from, e).at, endOf(p.to, e).at]);
  if (!net.vals || !net.slots.every((s, i) => net.vals![i] === e[s])) {
    const size = laneOf(net, e);
    const m = size * 0.16;
    const bodies = net.parts.map((q): Body => {
      if (CHIPS.has(q.type)) {
        const [a, b] = chipHalf(q.type, q.raw, sizeOf(q, e));
        const [x, y] = placeOf(q, undefined, e, net.group).at;
        return [x - a, y - b, x + a, y + b];
      }
      // Its ends stick out of the body, and its thickness is not known before it is drawn
      const [a, b] = [placeOf(q, "from", e, net.group).at, placeOf(q, "to", e, net.group).at];
      const l = len(sub(b, a));
      const thick = Math.min(q.p.size ? (q.p.size as Fn)(e) / 2 : Infinity, l * 0.3);
      const [ex, ey] = [0, 1].map((i) => Math.abs(b[i] - a[i]) * 0.4 + thick * Math.abs(b[1 - i] - a[1 - i]) / (l || 1));
      return [(a[0] + b[0]) / 2 - ex, (a[1] + b[1]) / 2 - ey, (a[0] + b[0]) / 2 + ex, (a[1] + b[1]) / 2 + ey, Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? 0 : 1, Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? 1 : 0];
    }).filter((b) => b.every(Number.isFinite) && b[2] > b[0]);
    const r = routeAll(bodies, net.wires.map((w) => ({ a: endOf(w.p.from, e), b: endOf(w.p.to, e), straight: w.type === "signal" })), m);
    net.way = r.ways;
    net.dots = r.dots;
    net.head = size * 0.17;
    // One bit is enough for all wires that hang together
    const first = r.nets.map((n, k) => !net.wires[k].p.inner || net.wires.findIndex((w, i) => r.nets[i] === n && w.p.inner) === k);
    net.spots = net.wires.map((w, k) => (first[k] ? wordSpot(r.ways[k], w.raw.side as string | undefined, bodies, r.ways.filter((_, i) => i !== k), m) : null));
    net.vals = Float64Array.from(net.slots, (s) => e[s]);
  }
  return net.way[net.wires.indexOf(node)];
}
const pickWords = (w: Words, locale: string) => w[""] ?? w[locale] ?? w.en ?? Object.values(w)[0];

// ------------------------------------------------------------------ the vocabulary

const CHIP: Fields = {
  size: expr("1.5 by default. The body is a little smaller"),
  dir: one(["right", "up", "left", "down"], "The way the signal goes through it, right by default. left mirrors it, so what is on top stays there. A flow layout sets it"),
  side: side("Where its label stands"),
  tone: one(TONES, "Of the label and of the symbol in the flat view"),
  opacity: expr("0 to 1"),
};
const LINK: Fields = {
  from: place('Where it starts, such as "amp.out"'), to: place('Where it ends, such as "load.from". It finds its own way at right angles, round the parts in the same group'),
};

export const signals: Vocab = {
  name: "Logic and control",
  turns: ["wire", "signal"],
  types: {
    wire: {
      doc: "A wire of a circuit. With `from` and `to` it finds its own way round the parts, and gets a dot where it leaves another wire. With `points` it goes along x first, then y, then z.",
      fields: { ...LINK, points: list(place(), "Where it starts, passes and ends, instead of from and to", { min: 2 }), bit: expr("A logic value. Writes 0 or 1 at the wire and colours it when it is 1"), side: side("Where its label or its bit stands"), r: expr("Radius"), dots: one(["start", "end", "both"], "A dot where it meets another wire"), material: one(MATERIALS, "steel by default"), tone: one(TONES, "Of the line in the flat view, and of the wire itself"), opacity: expr("0 to 1") },
      sign: "line", group: "Circuit", oneOf: [["points", "from"]], start: { from: [-0.2, 0, 0], to: [0.2, 0, 0] },
    },
    diode: { doc: "A diode. Current goes from `from` to `to` only.", fields: { ...PART, size: expr("Its height"), on: expr("How strongly it conducts, 0 to 1. Fills the symbol and the body with the colour of current") }, group: "Electronics", start: { ...HERE, on: 1 }, words: "rectifier" },
    led: { doc: "A light emitting diode. Current goes from `from` to `to`.", fields: { ...PART, size: expr("Its height"), light: expr("How bright it is, 0 to 1"), glow: one(["red", "green", "blue", "yellow", "white"], "The colour of its light, red by default") }, group: "Electronics", start: { ...HERE, light: 1 }, words: "light" },
    ammeter: { doc: "Measures the current through it, so it stands in the line. Give the reading in its label: \"{i:2}\".", fields: { ...PART, size: expr("Its diameter"), value: expr("The reading. Moves the needle in 3d"), max: expr("The reading at full scale, 1 by default"), both: f("bool", "Zero is in the middle, for a value that changes sign") }, group: "Electronics", start: HERE },
    voltmeter: { doc: "Measures the voltage between its two ends, so it stands beside a part. Give the reading in its label: \"{v:2}\".", fields: { ...PART, size: expr("Its diameter"), value: expr("The reading. Moves the needle in 3d"), max: expr("The reading at full scale, 1 by default"), both: f("bool", "Zero is in the middle, for a value that changes sign") }, group: "Electronics", start: HERE },
    transistor: { doc: "A transistor at `at`. Ports of npn and pnp: base, collector, emitter. Ports of nmos and pmos: gate, drain, source. The control port is on the left and current runs downwards, so pnp and pmos have their emitter or source on top.", fields: { ...CHIP, kind: one(["npn", "pnp", "nmos", "pmos"], "npn by default"), on: expr("How strongly it conducts, 0 to 1. Colours the way of the current") }, group: "Electronics", start: { size: 0.4 }, words: "bjt mosfet npn pnp nmos" },
    opamp: { doc: "An operational amplifier. Its ports are plus, minus and out.", fields: { ...CHIP, top: one(["minus", "plus"], "Which input is on top, minus by default") }, group: "Electronics", start: { size: 0.4 }, words: "operational amplifier" },
    transformer: { doc: "Two coils on one core. Its ports are p1 (top) and p2 of the primary coil on the left, s1 (top) and s2 of the secondary coil on the right.", fields: { ...CHIP, turns: f("point", "Turns of both coils as they are drawn, [6, 6] by default. [8, 4] halves the voltage") }, group: "Electronics", start: { size: 0.4 } },
    gate: { doc: "A logic gate. Its inputs are the ports a, b, c and d from the top, its output is out. Work out its output in `vars`, such as \"a && b\", and show it with `bit` on the wires.", fields: { ...CHIP, kind: req(one(["and", "or", "not", "nand", "nor", "xor", "xnor", "buffer"])), inputs: f("number", "2 to 4, 2 by default. not and buffer have one, a") }, start: { size: 0.4, kind: "and" }, words: "logic and or not nand xor" },
    transfer: { doc: "A block of a block diagram, with its transfer function in it. Its ports are in, out, top and bottom.", fields: { ...CHIP, text: req(text("What the block does to its signal, short: \"$K$\", \"$1/(s+1)$\"")) }, start: { size: 0.4, text: "$G$" }, words: "block diagram control" },
    sum: { doc: "A summing point of a block diagram. Its ports are in, out, top and bottom.", fields: { ...CHIP, signs: obj({ in: one(["+", "-"]), top: one(["+", "-"]), bottom: one(["+", "-"]) }, "The sign of each input. in is + and bottom is - by default") }, start: { size: 0.4 }, words: "summing point" },
    takeoff: { doc: "A point where a signal splits. Its ports are in, out, top and bottom, all at the dot.", fields: { ...CHIP }, start: { size: 0.4 }, words: "branch" },
    terminal: { doc: "Where a signal or a wire comes in or goes out: an input, an output, a supply. Its label names it. Its ports are in, out, top and bottom.", fields: { ...CHIP }, start: { size: 0.4 }, words: "input output pin" },
    signal: { doc: "A line with an arrowhead between two blocks. It finds its own way round the parts of its group.", fields: { from: req(LINK.from), to: req(LINK.to), side: side("Where its label stands"), r: expr("Radius in 3d"), tone: one(TONES, "ink by default"), opacity: expr("0 to 1") }, sign: "line", words: "block diagram arrow" },
  },
  layouts: {
    flow: {
      doc: "flow: gates, blocks and op-amps stand from left to right, as the wires and signals between them say, and feedback goes below. Leave out their `at` and `dir`.",
      place: flowOf,
    },
  },
  group: { size: f("point", "For a flow: from the middle of the first part to that of the last. It follows from the parts by default.") },
  plan: (doc: StemDoc) => {
    const ends = new Set(Object.values(doc.nodes).flatMap((n) => (LINKS.has(n.type) ? [String(n.to)] : [])));
    return (id, raw) => {
      if (raw.type !== "sum") return raw;
      // Only the inputs that are connected get a sign
      const own = Object.entries({ in: "+", top: "+", bottom: "-" }).filter(([k]) => ends.has(`${id}.${k}`));
      return own.length ? { ...raw, signs: { ...Object.fromEntries(own), ...(raw.signs as object) } } : raw;
    };
  },
  compile: (n, c) => {
    const { type, raw } = n;
    // Words inside a block, or the bit of a wire
    if (type === "transfer") n.p.inner = c.say(raw.text as Text, "text");
    if (type === "wire" && raw.bit !== undefined) n.p.inner = c.say(`{(${raw.bit}) > 0.5 ? 1 : 0:1}`, "bit");
    if (type === "wire" && !raw.points && !(raw.from && raw.to)) c.err(c.path, "A wire needs two ends", 'Give it from and to, such as "from": "battery.to", "to": "lamp.from", or points');
  },
  link: (nodes, c) => weave(nodes, c.uses),
  ports: (n) => (CHIPS.has(n.type) ? Object.keys(portsOf(n.type, n.raw)) : LINKS.has(n.type) && n.p.from && n.p.to ? ["from", "to", "mid"] : undefined),
  place: (n, port, e) => (!port ? undefined : CHIPS.has(n.type) ? chipPort(n.type, n.raw, sizeOf(n, e), port) : TWO.has(n.type) || n.type === "wire" ? leadOf(n, port, e) : undefined),
  way: linkWay,
  through: (n, a, b, e, flat) => throughPart(n.type, n.raw, sizeOf(n, e), a, b, flat),
  draw: (n, kit) => {
    const { type, p, raw } = n;
    const { e } = kit;
    if (!LINKS.has(type)) return drawSignal(type, p, raw, { ...kit, inner: (at) => kit.say(at, "center", p.inner, { tone: "ink", key: "in" }) });
    if (p.points) return drawPart(type, p, raw, kit);
    const net = p.net as Net | undefined;
    const way = linkWay(n, e)!;
    const k = net?.wires.indexOf(n) ?? -1;
    const dots = net ? net.dots.filter((d) => d.job === k).map((d) => d.at) : [];
    if (raw.dots === "start" || raw.dots === "both") dots.push(way[0]);
    if (raw.dots === "end" || raw.dots === "both") dots.push(way.at(-1)!);
    const head = type === "signal" && n.all.get(String(raw.to).split(".")[0])?.type !== "takeoff" ? (net?.head ?? 0.17 * SIZE) : 0;
    const spot = net ? net.spots[k] : wordSpot(way, raw.side as string | undefined, [], [], 0.16 * SIZE);
    const bit = p.inner as Words | undefined;
    drawLink(type, way, dots, spot, p, raw, !bit ? kit : {
      ...kit, words: (at, side) => kit.say(at, side, n.label ? { "": [...pickWords(n.label, kit.locale), { t: "text", s: " = " }, ...bit[""]] } : bit, { tone: (p.bit as Fn)(e) > 0.5 ? "current" : "muted" }),
    }, head);
  },
  legend: (n) => (n.raw.value === undefined || !/^(am|volt)meter$/.test(n.type) ? [] : [{ src: [String(n.raw.value)], or: n.type === "ammeter" ? "Current" : "Voltage", signed: true }]),
};
