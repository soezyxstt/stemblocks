/**
 * Two ways to predict besides choosing: the reader draws how a curve goes on, or puts a mark where something
 * will end. Both become a few plain numbers, and a reply is picked by formulas over them.
 */
import type { Block, Words } from "./block.ts";
import { ray, project, type Camera } from "./camera.ts";
import { inside, open, type Chart } from "./chart.ts";
import { copyEnv, nearest, Scope, type Env, type Fn } from "./expr.ts";
import { framesOf } from "./frame.ts";
import { hold, pick, plain, sourceOf } from "./text.ts";
import type { V3 } from "./math.ts";
import { Sim, tryCompile, type Program } from "./model.ts";
import { samplePlot, type CPlot, type Curves } from "./plot.ts";
import { SceneRunner, type SceneProgram } from "./scene.ts";
import type { Stem } from "./stem.ts";
import type { Beat, Issue, StemDoc, Text } from "./types.ts";

/** What the reader drew: moments and values from left to right. Or the place of the mark. */
export type Drawn = { sketch: readonly (readonly [number, number])[] };
export type Put = { place: V3 };
export type Guess = Drawn | Put;
type Axis = 0 | 1 | 2;
export type CGuess = { env: number; slots: Map<string, number>; replies: { when?: Fn; text: Words; right: boolean }[] } & (
  | { kind: "sketch"; plot: CPlot; curve: number }
  | { kind: "place"; node?: string; at: Fn[]; start: Fn[]; over: Axis[] }
);
export const isDrawn = (g: unknown): g is Drawn => typeof g === "object" && g !== null && "sketch" in g;

/** A drawing is kept as so many steps, and the keyboard moves five of them. */
export const STEPS = 48;
const KNOTS = [10, 19, 29, 38, 48] as const;
const FREE = [0, 12, 24, 36, 48] as const;
/** Where those five stand. The first point of a curve over time is known, any other is the reader's too. */
export const knotsOf = (s: Span): readonly number[] => (Number.isFinite(s.start) ? KNOTS : FREE);

const SKETCH = ["start", "end", "max", "max_at", "min", "min_at", "mean", "slope"] as const;
const PLACE = ["x", "y", "z"] as const;
const namesOf = (kind: CGuess["kind"]) => [...(kind === "sketch" ? SKETCH : PLACE).flatMap((n) => [`my_${n}`, `true_${n}`]), "miss"];
/** The units of the numbers that a reply can read. */
export function guessUnits(g: CGuess, time: string): Map<string, string | undefined> {
  if (g.kind === "place") return new Map(namesOf("place").map((n) => [n, undefined]));
  const unit = g.plot.y[g.curve].unit;
  const along = g.plot.kind === "time" ? time : g.plot.xUnit;
  return new Map(namesOf("sketch").map((n) => [n, n.endsWith("_at") ? along : n.endsWith("slope") ? unit && along && `${unit === "1" ? "1" : `(${unit})`}/(${along})` : unit]));
}

// ------------------------------------------------------------------ reading the document

const wordless = (w: Words) => Object.values(w).some((ps) => !ps.map(sourceOf).join("").trim());
type With = { doc: StemDoc; program: Program; scene: SceneProgram; plots: readonly CPlot[]; still: boolean; out: Issue[]; words: (x: Text | undefined, path: string, scope: Scope, units: ReadonlyMap<string, string | undefined>) => Words };

export function compileGuess(beat: Beat, path: string, o: With): CGuess | undefined {
  const ask = beat.ask!;
  const { doc, program, plots } = o;
  const err = (at: string, message: string, hint?: string) => void o.out.push({ level: "error", path: at ? `${path}.${at}` : path, message, hint });
  const ways = (["options", "sketch", "place"] as const).filter((k) => ask[k] !== undefined);
  if (ways.length !== 1) return err(ways[1] ?? "options", ways.length ? `Has ${ways.join(" and ")}, and a reader answers in one way` : "There is no way to answer", "Give one of options, sketch and place");
  if (ways[0] === "options") {
    if (ask.replies) err("replies", "Each option has a reply of its own", "Leave `replies` out. They belong to sketch and place");
    return undefined;
  }
  const kind = ways[0];
  const names = namesOf(kind);
  const taken = names.find((n) => program.scope.has(n));
  if (taken) return err(kind, `The model has a "${taken}", which here is a number of the answer`, "Give the one in the model another name");
  // Names of the answer stand behind those of the model, and only the replies know them
  const scope = new Scope(program.scope, true);
  const slots = new Map(names.map((n) => [n, scope.add(n)]));
  const c = (src: unknown, at: string, sc: Scope): Fn => tryCompile(src, sc, `${path}.${at}`, o.out)?.f ?? (() => NaN);
  const model = new Scope(program.scope, true);

  let own: ({ kind: "sketch"; plot: CPlot; curve: number } | { kind: "place"; node?: string; at: Fn[]; start: Fn[]; over: Axis[] }) | undefined;
  if (kind === "sketch") {
    const { plot: id, curve } = ask.sketch!;
    const plot = plots.find((p) => p.id === id);
    if (!plot) {
      const near = nearest(id, plots.map((p) => p.id));
      return err("sketch.plot", `There is no plot "${id}"`, near ? `Did you mean "${near}"?` : `There is ${plots.map((p) => p.id).join(", ") || "no plot"}`);
    }
    const time = plot.kind === "time";
    if (plot.raw.x !== undefined || plot.polar || plot.log.x || plot.whole) return err("sketch.plot", `"${id}" is not a chart that a line can be drawn in from left to right`, "Give a plot over t, a place or a parameter, without `x`, `polar`, a log axis along x or whole steps");
    // Over a place the whole curve is blank, and a scale made for it would tell its height
    if (!time && !plot.range) return err("sketch.plot", `The scale of "${id}" follows its curve, and so tells the answer`, `Give plots.${id} a \`range\` with room for the wrong ideas too`);
    if (plot.raw.future) return err("sketch.plot", `"${id}" shows the whole run from the start, and so the answer`, `Leave \`future\` out of plots.${id}`);
    const i = curve === undefined ? 0 : plot.y.findIndex((s) => s.src === String(curve));
    if (i < 0) return err("sketch.curve", `"${id}" has no curve "${curve}"`, `It has ${plot.y.map((s) => s.src).join(", ")}`);
    const s = plot.y[i];
    if (s.as !== "line" || s.band || s.x || s.between) return err("sketch.curve", `"${s.src}" is not a plain line over time`, "A reader can draw a curve without `as`, `to`, `x` and `between`");
    if (time && (o.still || beat.play === false)) return err("", "Nothing plays after the drawing, so there is no real curve beside it", "Give the beat an `at` and a later `until`");
    own = { kind, plot, curve: i };
  } else {
    const { of, start, over = "xy" } = ask.place!;
    if (typeof of === "string") {
      const n = o.scene.byId.get(of);
      if (!n) {
        const near = nearest(of, Object.keys(doc.nodes));
        return err("place.of", `There is no node "${of}"`, near ? `Did you mean "${near}"?` : "Name a node, or give the place as [x, y, z]");
      }
      if (n.chain.some((q) => q.loops.length)) return err("place.of", `"${of}" is repeated and has no single place`, "Give the place as [x, y, z]");
    }
    const three = (v: unknown, at: string) => (v as unknown[]).concat(0, 0).slice(0, 3).map((x, i) => c(x, `${at}.${i}`, model));
    own = { kind, node: typeof of === "string" ? of : undefined, at: typeof of === "string" ? [] : three(of, "place.of"), start: three(start, "place.start"), over: [...over].map((a) => "xyz".indexOf(a) as Axis) };
  }
  if (!ask.replies) return err("replies", "Nothing answers the reader", 'Give `replies`: [{ "when": "my_end < my_start", "text": "..." }, { "text": "..." }]');
  const shape = { ...own, env: 0, slots, replies: [] } as CGuess;
  const units = guessUnits(shape, doc.time?.unit ?? "s");
  shape.replies = ask.replies.map((r, i) => {
    const at = `replies.${i}`;
    const last = i === ask.replies!.length - 1;
    if (last && r.when !== undefined) err(`${at}.when`, "The last reply is for all who fit none of the others", "Leave its `when` out");
    if (!last && r.when === undefined) err(at, "Is always true, so the replies after it are never read", "Give it a `when`, or put it last");
    const text = o.words(r.text, `${path}.${at}.text`, scope, units);
    if (wordless(text)) err(`${at}.text`, "Is empty", "Say which idea this drawing comes from, and what the scene shows");
    return { when: r.when === undefined ? undefined : c(r.when, `${at}.when`, scope), text, right: !!r.right };
  });
  if (!shape.replies.some((r) => r.right)) err("replies", "None of the replies is for the right answer", 'Give it "right": true');
  shape.env = scope.size.n;
  return shape;
}

// ------------------------------------------------------------------ the numbers of an answer

/** The settings that the story has brought up to a beat. */
export const settingsAt = (doc: StemDoc, at: number): Record<string, number> =>
  Object.assign(Object.fromEntries(Object.entries(doc.params ?? {}).map(([n, p]) => [n, p.value])), ...(doc.story ?? []).slice(0, at + 1).map((b) => b.set));

function measures(ts: readonly number[], ys: readonly number[]): Record<(typeof SKETCH)[number], number> {
  const real = [...ys.keys()].filter((i) => Number.isFinite(ys[i]));
  if (!real.length) return Object.fromEntries(SKETCH.map((n) => [n, NaN])) as ReturnType<typeof measures>;
  const [a, z] = [real[0], real[real.length - 1]];
  const top = real.reduce((m, i) => (ys[i] > ys[m] ? i : m), a);
  const low = real.reduce((m, i) => (ys[i] < ys[m] ? i : m), a);
  return { start: ys[a], end: ys[z], max: ys[top], max_at: ts[top], min: ys[low], min_at: ts[low], mean: real.reduce((s, i) => s + ys[i], 0) / real.length, slope: z > a ? (ys[z] - ys[a]) / (ts[z] - ts[a]) : 0 };
}
/** The value of a drawing at a moment. Beyond its ends it stays where it is. */
export function valueOf({ sketch: p }: Drawn, t: number): number {
  if (t <= p[0][0]) return p[0][1];
  const i = p.findIndex((q) => q[0] >= t);
  if (i < 0) return p[p.length - 1][1];
  const [[t0, a], [t1, b]] = [p[i - 1], p[i]];
  return t1 > t0 ? a + ((b - a) * (t - t0)) / (t1 - t0) : b;
}

type Real = { e: Env; ts: number[]; ys: number[]; at: V3 };
const known = new WeakMap<Block, Map<number, Real>>();
/** What really happens in a beat: the curve, or the place at its end. Worked out once, beside what the reader sees. */
function real(b: Block, i: number): Real {
  let all = known.get(b);
  if (!all) known.set(b, (all = new Map()));
  const had = all.get(i);
  if (had) return had;
  const { beat, ask } = b.say[i];
  const g = ask!.guess!;
  const sim = new Sim(b.program);
  const set = settingsAt(b.doc, i);
  for (const n in set) sim.set(n, set[n]);
  const flat = g.kind === "sketch" && g.plot.kind !== "time";
  const [from, to] = [beat.at ?? 0, beat.until ?? (flat ? (beat.at ?? 0) : sim.duration)];
  const out: Real = { e: sim.e, ts: [], ys: [], at: [NaN, NaN, NaN] };
  if (g.kind === "sketch" && flat) {
    const e = sim.at(to);
    const [a, z] = [g.plot.from(e), g.plot.to(e)];
    const { xss, ys } = samplePlot(g.plot, sim, copyEnv(e), STEPS);
    const all: Drawn = { sketch: [...xss[g.curve]].map((x, k) => [x, ys[g.curve][k]] as const) };
    for (let k = 0; k <= STEPS; k++) {
      out.ts.push(a + ((z - a) * k) / STEPS);
      out.ys.push(valueOf(all, out.ts[k]));
    }
  } else if (g.kind === "sketch") for (let k = 0; k <= STEPS; k++) {
    out.ts.push(from + ((to - from) * k) / STEPS);
    out.ys.push(g.plot.y[g.curve].f(sim.at(out.ts[k])));
  }
  sim.at(to);
  if (g.kind === "place") {
    if (g.node === undefined) out.at = g.at.map((f) => f(sim.e)) as V3;
    else {
      b.scene.arranger?.fill(sim.e, false, {});
      out.at = new SceneRunner(b.scene, sim).placeOf(g.node) ?? out.at;
    }
  }
  out.e = copyEnv(sim.e);
  all.set(i, out);
  return out;
}
/** What really happens, in the shape of an answer. */
export function truthOf(b: Block, i: number): Guess {
  const r = real(b, i);
  return b.say[i].ask!.guess!.kind === "place" ? { place: r.at } : { sketch: r.ts.flatMap((t, k) => (Number.isFinite(r.ys[k]) ? [[t, r.ys[k]] as const] : [])) };
}
export type Reply = { index: number; right: boolean; words: Words; numbers: Record<string, number> };
const read = new WeakMap<Guess, { b: Block; i: number; out: Reply }>();
/** The first reply that is true for this answer. Its values are those at the end of the beat, and stay. */
export function replyTo(b: Block, i: number, guess: Guess): Reply {
  const had = read.get(guess);
  if (had && had.b === b && had.i === i) return had.out;
  const g = b.say[i].ask!.guess!;
  const r = real(b, i);
  const numbers: Record<string, number> = {};
  if (isDrawn(guess)) {
    const mine = r.ts.map((t) => valueOf(guess, t));
    for (const [who, ys] of [["my", mine], ["true", r.ys]] as const) for (const [n, v] of Object.entries(measures(r.ts, ys))) numbers[`${who}_${n}`] = v;
    const off = mine.map((v, k) => Math.abs(v - r.ys[k])).filter(Number.isFinite);
    numbers.miss = off.reduce((s, v) => s + v, 0) / off.length;
  } else {
    PLACE.forEach((n, k) => ([numbers[`my_${n}`], numbers[`true_${n}`]] = [guess.place[k], r.at[k]]));
    numbers.miss = Math.hypot(...guess.place.map((v, k) => v - r.at[k]));
  }
  const e: Env = Object.assign(new Float64Array(Math.max(r.e.length, g.env)), { fields: r.e.fields, reach: r.e.reach, soon: r.e.soon });
  e.set(r.e);
  for (const [n, slot] of g.slots) e[slot] = numbers[n];
  const index = g.replies.findIndex((q) => !q.when || q.when(e) > 0);
  const own = g.replies[index < 0 ? g.replies.length - 1 : index];
  const out: Reply = { index, right: own.right, numbers, words: Object.fromEntries(Object.entries(own.text).map(([l, ps]) => [l, hold(ps, e)])) };
  read.set(guess, { b, i, out });
  return out;
}

// ------------------------------------------------------------------ drawing

export type Span = { from: number; to: number; /** Where the curve is now, and the drawing begins. NaN where all of it is to draw */ start: number };
const stepOf = (s: Span, t: number) => Math.min(STEPS, Math.max(0, Math.round(((t - s.from) / (s.to - s.from)) * STEPS)));
const spread = (g: Drawn | null, s: Span): number[] => (g ? Array.from({ length: stepOf(s, g.sketch[g.sketch.length - 1][0]) + 1 }, (_, i) => valueOf(g, s.from + ((s.to - s.from) * i) / STEPS)) : Number.isFinite(s.start) ? [s.start] : []);
const packed = (ys: readonly number[], s: Span): Drawn => ({ sketch: ys.map((v, i) => [+(s.from + ((s.to - s.from) * i) / STEPS).toPrecision(7), +v.toPrecision(5)] as const) });
/** Has the drawing reached the end? */
export const whole = (g: Guess, s: Span): boolean => !isDrawn(g) || stepOf(s, g.sketch[g.sketch.length - 1][0]) === STEPS;

/** One move of the hand, from a to b. It replaces what was drawn there and joins what is on the left. */
export function stroke(g: Drawn | null, s: Span, a: readonly [number, number], b: readonly [number, number]): Drawn {
  const ys = spread(g, s);
  const [p, q] = a[0] <= b[0] ? [a, b] : [b, a];
  const [i, j] = [stepOf(s, p[0]), stepOf(s, q[0])];
  if (!ys.length) ys.push(p[1]);
  for (let n = ys.length, from = n - 1, v = ys[from]; n < i; n++) ys.push(v + ((p[1] - v) * (n - from)) / (i - from));
  for (let n = i; n <= j; n++) if (n > 0 || !Number.isFinite(s.start)) ys[n] = i === j ? b[1] : p[1] + ((q[1] - p[1]) * (n - i)) / (j - i);
  return packed(ys, s);
}
/** The hand lets go: the shake goes out of the line, and one that nearly reaches the end goes on to it. */
export function lift(g: Drawn, s: Span): Drawn {
  const ys = spread(g, s);
  const out = ys.map((v, i) => (i && i < ys.length - 1 ? (ys[i - 1] + 2 * v + ys[i + 1]) / 4 : v));
  if (out.length > STEPS * 0.93) while (out.length <= STEPS) out.push(out[out.length - 1]);
  return packed(out, s);
}
/** Moves one of the KNOTS to a value. What is drawn on both sides of it bends along. */
export function bend(g: Drawn | null, s: Span, knot: number, v: number): Drawn {
  const knots = knotsOf(s);
  const at = knots[knot];
  const ys = spread(g, s);
  if (at >= ys.length) return stroke(g, s, [s.from + ((s.to - s.from) * at) / STEPS, v], [s.from + ((s.to - s.from) * at) / STEPS, v]);
  const [lo, hi] = [knots[knot - 1] ?? (Number.isFinite(s.start) ? 0 : -1), knots[knot + 1] ?? STEPS + 1];
  const by = v - ys[at];
  return packed(ys.map((y, i) => (i <= lo || i >= hi ? y : y + by * (i <= at ? (i - lo) / (at - lo) : (hi - i) / (hi - at)))), s);
}

/** A choice of this kind that can be kept: in order, inside the beat, and to its end. Null for anything else. */
export function fitting(g: CGuess, x: unknown, s: Span): Guess | null {
  const o = x as { sketch?: unknown; place?: unknown } | null;
  if (typeof o !== "object" || !o) return null;
  if (g.kind === "place") return Array.isArray(o.place) && o.place.length === 3 && o.place.every(Number.isFinite) ? { place: [...o.place] as V3 } : null;
  if (!Array.isArray(o.sketch) || o.sketch.length < 2 || o.sketch.length > 500 || !o.sketch.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) return null;
  const own: Drawn = { sketch: (o.sketch as [number, number][]).toSorted((a, b) => a[0] - b[0]) };
  const ys = Array.from({ length: STEPS + 1 }, (_, i) => valueOf(own, s.from + ((s.to - s.from) * i) / STEPS));
  if (Number.isFinite(s.start)) ys[0] = s.start;
  return packed(ys, s);
}

// ------------------------------------------------------------------ the block that runs

export type Asked = { index: number; guess: CGuess; span: Span; /** Nobody has answered yet */ waits: boolean; /** What is there to see: the draft, or the answer */ shown: Guess | null };
const last = new WeakMap<Stem, { snap: Stem["snap"]; out: Asked | null }>();
/** The sketch or the mark of the beat that is open. It changes only with a click, so frames ask for free. */
export function askedOf(s: Stem): Asked | null {
  const had = last.get(s);
  if (had?.snap === s.snap) return had.out;
  const index = s.snap.beat === null ? -1 : s.block.say.findIndex((x) => x.beat.id === s.snap.beat);
  const guess = s.block.say[index]?.ask?.guess;
  let out: Asked | null = null;
  if (guess) {
    const { beat } = s.block.say[index];
    const chosen = s.snap.answers[beat.id];
    const waits = chosen === undefined;
    const from = beat.at ?? 0;
    // The drawing starts at the curve as it stands, whose settings may still glide to their place
    const e = guess.kind === "sketch" ? startOf(s, index, from) : null;
    const span = guess.kind === "sketch" && guess.plot.kind !== "time" ? { from: guess.plot.from(e!), to: guess.plot.to(e!), start: NaN } : { from, to: beat.until ?? s.duration, start: guess.kind === "sketch" ? guess.plot.y[guess.curve].f(e!) : NaN };
    out = { index, guess, waits, span, shown: waits ? s.snap.draft : typeof chosen === "object" ? chosen : null };
  }
  last.set(s, { snap: s.snap, out });
  return out;
}
const starts = new WeakMap<Block, Map<number, Env>>();
function startOf(s: Stem, i: number, t: number): Env {
  const { block: b } = s;
  let all = starts.get(b);
  if (!all) starts.set(b, (all = new Map()));
  let e = all.get(i);
  if (!e) {
    const sim = new Sim(b.program);
    const set = { ...settingsAt(b.doc, i), ...b.doc.story![i].ask!.set };
    for (const n in set) sim.set(n, set[n]);
    all.set(i, (e = copyEnv(sim.at(t))));
  }
  return e;
}
/** Where the mark is now, if this beat has one. */
export function markAt(s: Stem): { at: V3; over: readonly Axis[]; waits: boolean; moved: boolean; end: V3 | null } | null {
  const q = askedOf(s);
  if (q?.guess.kind !== "place" || (!q.waits && !q.shown)) return null;
  const g = q.guess;
  const e = q.shown ? null : startOf(s, q.index, q.span.from);
  return { at: e ? (g.start.map((f) => f(e)) as V3) : (q.shown as Put).place, over: g.over, waits: q.waits, moved: !!q.shown, end: q.waits ? null : (truthOf(s.block, q.index) as Put).place };
}
/** Where a mark goes when a hand holds it over a point of the picture: along its line or in its plane, and never out of sight. */
export function carried(cam: Camera, at: V3, over: readonly Axis[], x: number, y: number): V3 | null {
  const { from, dir } = ray(cam, Math.min(0.97, Math.max(0.03, x)), Math.min(0.96, Math.max(0.04, y)));
  const to = [...at] as V3;
  if (over.length === 1) {
    // The point of the line that is closest to the line of sight
    const [k] = over;
    const slope = dir[k];
    const w = from.map((v, i) => v - at[i]);
    const d = 1 - slope * slope;
    if (d < 1e-3) return null;
    to[k] += w[k] - slope * w.reduce((s, v, i) => s + v * dir[i], 0);
    to[k] = at[k] + (to[k] - at[k]) / d;
  } else {
    const n = ([0, 1, 2] as const).find((k) => !over.includes(k))!;
    if (Math.abs(dir[n]) < 0.03) return null;
    const s = (at[n] - from[n]) / dir[n];
    if (s <= 0) return null;
    for (const k of over) to[k] = from[k] + dir[k] * s;
  }
  const p = project(cam, ...to);
  return to.every(Number.isFinite) && p[2] > 0 && Math.abs(p[0] - 0.5) < 0.5 && Math.abs(p[1] - 0.5) < 0.5 ? (to.map((v) => +v.toPrecision(5)) as V3) : null;
}

// ------------------------------------------------------------------ charts

/** Does this chart keep the future to itself? While a question lies ahead, in the beat that lets the reader draw in it, and with `future: false` before the story too. */
export const shutIn = (s: Stem, p: CPlot): boolean => {
  if (p.kind !== "time" || p.raw.future) return false;
  const g = askedOf(s)?.guess;
  return s.ahead || (p.raw.future === false && s.snap.beat === null) || (g?.kind === "sketch" && g.plot.id === p.id);
};
/** The curves that a chart over a place keeps to itself while the reader draws in it. Only a level line stays, as a measure. */
export function coveredIn(s: Stem, p: CPlot, ys: readonly ArrayLike<number>[]): boolean[] | null {
  const q = askedOf(s);
  if (!q?.waits || q.guess.kind !== "sketch" || q.guess.plot.id !== p.id || p.kind === "time") return null;
  const { curve } = q.guess;
  return ys.map((v, i) => i === curve || p.y[i].band || Array.from(v).some((x) => !(Math.abs(x - v[0]) <= 1e-9 * Math.abs(v[0]))));
}
/** The end of the part of a chart that the reader draws in, while time has not gone past it. The chart ends a little after it. */
export function windowOf(s: Stem, plots: readonly CPlot[]): number | undefined {
  const q = askedOf(s);
  return q?.guess.kind === "sketch" && q.guess.plot.kind === "time" && plots.some((p) => p.id === (q.guess as { plot: CPlot }).plot.id) && s.t <= q.span.to * (1 + 1e-6) ? q.span.to : undefined;
}
export function shownTo(s: Stem, p: CPlot, c: Omit<Curves, "now">, end: number | undefined): Omit<Curves, "now"> {
  const shut = shutIn(s, p);
  if (end === undefined) return shut ? open(p, c) : c;
  const x: [number, number] = [c.x[0], Math.min(c.x[1], c.x[0] + (end - c.x[0]) * 1.04)];
  if (!shut) return { ...c, x };
  // What comes after the drawing does not press it flat
  const { y, y2 } = open(p, { ...c, ys: c.ys.map((ys, i) => ys.map((v, k) => (c.xss[i][k] > end ? NaN : v))), points: c.points.filter((q) => q.x <= end) });
  return { ...c, x, y, y2 };
}
/** A line in the pixels of a chart, kept inside its field. */
export const lineIn = (c: Chart, i: number, g: Drawn): [number, number][] => g.sketch.map(([t, v]) => [c.X(t), inside(c, v, i)]);
/** The value at a height in the chart. */
export function valueAt(c: Chart, i: number, py: number): number {
  const right = !!c.y2 && c.plot.y[i].right;
  const [lo, hi] = right ? c.curves.y2! : c.curves.y;
  const s = Math.min(1, Math.max(0, (c.b - py) / (c.b - c.t)));
  return (right ? c.plot.right!.log : c.plot.log.y) ? lo * (hi / lo) ** s : lo + (hi - lo) * s;
}

// ------------------------------------------------------------------ for assistants and the checker

const short = (v: number) => (Number.isFinite(v) ? String(+v.toPrecision(3)) : "nothing");
/** How an answer of this kind is given, in one line. */
export function wayOf(b: Block, i: number, locale: string): string {
  const { ask, beat } = b.say[i];
  const g = ask!.guess!;
  if (g.kind === "place") return `The reader drags a mark along ${g.over.map((k) => "xyz"[k]).join(" and ")} to where ${g.node ?? "it"} will be at the end of the beat.`;
  const s = g.plot.y[g.curve];
  const what = `The reader draws the curve "${pick(s.label, locale) || s.src}"${s.unit && s.unit !== "1" ? ` in ${s.unit}` : ""} in the chart "${g.plot.id}"`;
  if (g.plot.kind === "time") return `${what} from t = ${short(beat.at ?? 0)} to ${beat.until === undefined ? "the end" : short(beat.until)}.`;
  const e = real(b, i).e;
  return `${what} from ${g.plot.name} = ${short(g.plot.from(e))} to ${short(g.plot.to(e))}${g.plot.xUnit ? ` ${g.plot.xUnit}` : ""}.`;
}
/** What the reader answered, with the numbers that the replies read. */
export function guessLine(b: Block, i: number, guess: Guess, locale: string): string {
  const { numbers: n, words, right } = replyTo(b, i, guess);
  const said = words[""] ?? words[locale] ?? Object.values(words)[0] ?? [];
  const g = b.say[i].ask!.guess!;
  const x = g.kind === "sketch" ? g.plot.name : "";
  const what = isDrawn(guess)
    ? `drew a line from ${short(n.my_start)} to ${short(n.my_end)}, highest ${short(n.my_max)} at ${x} = ${short(n.my_max_at)}, lowest ${short(n.my_min)} at ${x} = ${short(n.my_min_at)}. The real one goes from ${short(n.true_start)} to ${short(n.true_end)}, and the drawing is off by ${short(n.miss)} on average`
    : `put the mark at (${guess.place.map(short).join(", ")}). It really ends at (${[n.true_x, n.true_y, n.true_z].map(short).join(", ")}), ${short(n.miss)} away`;
  return `The reader ${what}. The reply ${right ? "for a right answer " : ""}was: ${plain(said, new Float64Array(0), locale)}`;
}

/** Whether the replies fit what really happens, and whether something has told it before. */
export function* checkGuesses(b: Block, out: Issue[]): Generator<void> {
  for (const [i, { beat, ask }] of b.say.entries()) {
    const g = ask?.guess;
    if (!g) continue;
    yield;
    const path = `story.${i}.ask`;
    const r = real(b, i);
    if (g.kind === "sketch" ? r.ys.some((v) => !Number.isFinite(v)) : !r.at.every(Number.isFinite)) {
      out.push({ level: "error", path: `${path}.${g.kind}`, message: "What really happens has no value there", hint: g.kind === "sketch" ? (g.plot.kind === "time" ? "Let the curve exist from `at` to `until`" : "Let the curve exist over the whole axis") : "Look at `of` at the end of the beat" });
      continue;
    }
    const right = replyTo(b, i, truthOf(b, i));
    if (!right.right) out.push({ level: "error", path: `${path}.replies.${right.index}`, message: `The exact answer gets this reply, which is not marked as right`, hint: `Its numbers are ${Object.entries(right.numbers).filter(([n]) => !n.startsWith("true_")).map(([n, v]) => `${n} = ${short(v)}`).join(", ")}` });
    if (g.kind === "place") {
      const set = { ...settingsAt(b.doc, i), ...beat.ask!.set };
      const sim = new Sim(b.program);
      for (const n in set) sim.set(n, set[n]);
      const e = sim.at(beat.at ?? 0);
      const near = Math.hypot(...g.start.map((f, k) => f(e) - r.at[k]));
      const wide = framesOf(b, false, {}, false)[beat.view?.mode ?? b.doc.view?.mode ?? "3d"].width;
      if (near < wide * 0.06) out.push({ level: "error", path: `${path}.place.start`, message: "The mark starts where the answer is", hint: "Start it where the thing itself is before it moves, or to one side" });
      // Across its directions a mark can never reach it
      const off = Math.hypot(...([0, 1, 2] as const).filter((k) => !g.over.includes(k)).map((k) => g.start[k](e) - r.at[k]));
      if (off > wide * 0.02) out.push({ level: "error", path: `${path}.place`, message: `The mark cannot get there: it moves along ${g.over.map((k) => "xyz"[k]).join(" and ")} only and stays ${short(off)} away`, hint: "Change `over`, or give `start` the same height" });
      continue;
    }
    const mine = JSON.stringify(settingsAt(b.doc, i));
    const [from, to] = [r.ts[0], r.ts[STEPS]];
    if (g.plot.kind !== "time") {
      const e = new Sim(b.program);
      const set = { ...settingsAt(b.doc, i), ...beat.ask!.set };
      for (const n in set) e.set(n, set[n]);
      const now = e.at(beat.at ?? 0);
      if (Math.abs(g.plot.from(now) - from) + Math.abs(g.plot.to(now) - to) > 1e-6 * Math.abs(to - from)) out.push({ level: "error", path: `${path}.sketch.plot`, message: `The axis of "${g.plot.id}" has other ends after the answer, so the drawing would not fit`, hint: "Keep what `over` depends on the same in `ask.set` and `set`" });
      const last = (x: Beat) => x.until ?? x.at ?? 0;
      const seen = b.say.findIndex((x, k) => k < i && x.show.plots.includes(g.plot.id) && JSON.stringify(settingsAt(b.doc, k)) === mine && (!g.plot.lively || last(x.beat) === last(beat)));
      if (seen >= 0) out.push({ level: "error", path: `${path}.sketch.plot`, message: `The beat "${b.say[seen].beat.id}" has shown "${g.plot.id}" already`, hint: "Take the chart out of its `show`, or ask with other settings" });
      continue;
    }
    const seen = b.say.findIndex((x, k) => k < i && x.show.plots.includes(g.plot.id) && JSON.stringify(settingsAt(b.doc, k)) === mine && (x.beat.at ?? 0) <= from + (to - from) / 2 && (x.beat.until ?? (x.beat.at === undefined ? Infinity : 0)) > from + (to - from) / 2);
    if (seen >= 0) out.push({ level: "error", path: `${path}.sketch.plot`, message: `The beat "${b.say[seen].beat.id}" has shown this part of "${g.plot.id}" already`, hint: "Take the chart out of its `show`, stop it earlier, or ask with other settings" });
  }
}
