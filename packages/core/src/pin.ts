/**
 * A setting that is held fast, to compare another one with. It has the same model at the same time t,
 * and shows only what differs: pale in the scene, dashed in the charts, and as a difference beside a value.
 * Nothing here runs while nothing is pinned.
 */
import type { Block } from "./block.ts";
import type { Env } from "./expr.ts";
import type { Frame } from "./frame.ts";
import { apply, type V3 } from "./math.ts";
import { Sim } from "./model.ts";
import { markerOf, samplePlot, type CPlot, type Curves } from "./plot.ts";
import { compileScene, SceneRunner, type Item, type LineItem, type MeshItem, type SceneOptions, type SceneProgram } from "./scene.ts";
import { showIn, type ShownUnits } from "./shown.ts";
import type { Text } from "./types.ts";

/** What is pinned, for the interface. */
export type Pinned = {
  /** Every parameter with its pinned value */
  params: Readonly<Record<string, number>>;
  label?: Text;
  /** Who pinned it. A pin of the reader stays when the story is closed */
  by: "reader" | "document";
  /** Whether the document wants it in the scene. By default the scene decides: see `crowded` */
  scene?: boolean;
};
type Sampled = Omit<Curves, "now">;

/** How much of its colour a pinned part keeps */
const PALE = 0.34;
const PALE_LINE = 0.5;
/** Dots that flow or drift are at other places all the time, and tell nothing twice */
const DOTS = 10;
/** From so many small copies on they are a crowd, and no part of its own */
const FEW = 5;
/** Changed parts that can still be told apart, in a space and in a flat drawing */
const DEEP = 16;
const FLAT = 90;

/**
 * The nodes of a scene keep values for each point until a setting changes. Two settings in turn would
 * throw them away in every frame, so the pinned one has nodes of its own, made once for a block.
 */
const twins = new WeakMap<Block, SceneProgram>();
const twinOf = (b: Block): SceneProgram => {
  let s = twins.get(b);
  if (!s) twins.set(b, (s = compileScene(b.program)));
  return s;
};

export class Pin {
  readonly of: Pinned;
  /** Too much would be drawn twice, so only charts and values show the pin */
  crowded = false;
  private readonly block: Block;
  private model: Sim | null = null;
  private runner: SceneRunner | null = null;
  private when = NaN;
  private scratch: Env | null = null;
  private readonly kept = new Map<CPlot, { key: string; curves: Sampled }>();
  private readonly units: { now: ShownUnits };
  constructor(block: Block, of: Pinned, units: { now: ShownUnits } = { now: {} }) {
    this.block = block;
    this.units = units;
    this.of = of;
  }
  /** Solutions are shared between models, so the setting that was just on the screen is not solved again. */
  get sim(): Sim {
    if (!this.model) {
      const s = this.of.scene === false ? null : twinOf(this.block);
      this.model = new Sim(this.block.program, typeof requestAnimationFrame === "undefined" ? 0 : 1);
      showIn(this.model.e, this.units);
      for (const n in this.of.params) this.model.set(n, this.of.params[n]);
      if (s) this.runner = new SceneRunner(s, this.model);
    }
    return this.model;
  }
  /** The pinned model at the same time. A run that is shorter waits at its end. */
  at(t: number): Env {
    const { sim } = this;
    const to = Math.min(t, sim.duration);
    if (to !== this.when || sim.live || sim.known < Infinity) sim.at(to);
    this.when = to;
    return sim.e;
  }
  /** Whether these are the pinned settings, so that there is nothing to compare. */
  same(params: Readonly<Record<string, number>>): boolean {
    return Object.keys(this.of.params).every((n) => this.of.params[n] === params[n]);
  }

  // ---------------------------------------------------------------- scene

  /** What of the pinned scene is not where the live one is, pale. */
  items(t: number, live: readonly Item[], o: SceneOptions): Item[] {
    this.at(t);
    if (!this.runner || this.crowded) return [];
    this.drifts ??= this.wander(o);
    const all = this.runner.items(o);
    const near = o.width * 2e-3;
    const at = new Map<string, Item[]>();
    for (const it of live) if (it.t !== "label" && it.t !== "loupe") {
      const l = at.get(it.t + it.node);
      if (l) l.push(it);
      else at.set(it.t + it.node, [it]);
    }
    const next = new Map<string, number>();
    const { drifts } = this;
    const out: Item[] = [];
    // On the way from 3D to 2D both looks are there. Each is counted by itself, as when it is alone
    const parts = { solid: 0, drawn: 0 };
    for (const it of all) {
      if (it.t === "label" || it.t === "loupe") continue;
      const key = it.t + it.node;
      const k = next.get(key) ?? 0;
      next.set(key, k + 1);
      const was = at.get(key)?.[k];
      const alone = drifts.has(it.node) ? beads(it, o.width) : null;
      if (it.t === "line" && alone?.[0]) continue;
      const pale = it.t === "line" ? paleLine(it, was as LineItem | undefined, near) : paleMesh(it, was as MeshItem | undefined, near, alone);
      if (!pale) continue;
      if (pale.t === "mesh" && pale.geo.round === "sphere" && pale.n > DOTS) continue;
      const n = pale.t === "mesh" ? pale.n : 1;
      if (!pale.turn?.drawn) parts.solid += n;
      if (!pale.turn || pale.turn.drawn) parts.drawn += n;
      out.push(pale);
    }
    if (this.of.scene === true) return out;
    const flat = o.flat ?? 0;
    const full = { solid: parts.solid > DEEP, drawn: parts.drawn > FLAT };
    // Only a view that stands still settles it. Until then a look with too many parts does not come in
    if (flat > 0 && flat < 1) return out.filter((i) => i.t !== "label" && i.t !== "loupe" && (i.turn ? !full[i.turn.drawn ? "drawn" : "solid"] : !full.solid || !full.drawn));
    if (flat ? full.drawn : full.solid) {
      this.crowded = true;
      return [];
    }
    return out;
  }

  private drifts: Set<string> | null = null;
  /**
   * Nodes with small copies that move on by themselves: ions, beads of a current, drops. A second one beside each
   * tells nothing. Copies that stand still, as in a strobe picture, do tell something. Looked up once for a pin.
   */
  private wander(o: SceneOptions): Set<string> {
    const { sim } = this;
    const t = this.when;
    const { live } = sim;
    const places = () => {
      const out = new Map<string, number[]>();
      for (const it of this.runner!.items(o)) {
        if (it.t === "label" || it.t === "loupe") continue;
        const l = out.get(it.node) ?? [];
        // A copy that is large in one picture and small in the other keeps its place in the row
        for (const c of beads(it, o.width)) l.push(...(c ?? [0, 0, 0]));
        out.set(it.node, l);
      }
      return out;
    };
    // Flows that go on by themselves stand still for a model that nobody plays, unless it works them out from the time
    sim.live = null;
    const end = Math.min(sim.duration, sim.known);
    const [a, b] = [t, t + end * 0.03 > end ? t - end * 0.03 : t + end * 0.03].map((u) => {
      sim.at(Math.max(0, u));
      return places();
    });
    sim.live = live;
    sim.at(t);
    const out = new Set<string>();
    for (const [node, p] of a) {
      const q = b.get(node);
      if (p.length < FEW * 3) continue;
      let moved = 0;
      for (let k = 0; k < p.length; k += 3) moved += +(!q || q.length <= k || Math.hypot(p[k] - q[k], p[k + 1] - q[k + 1], p[k + 2] - q[k + 2]) > o.width * 2e-4);
      if (moved >= FEW) out.add(node);
    }
    return out;
  }

  // ---------------------------------------------------------------- charts

  /** The pinned curves of a chart. `now` are those of the live model, when it has the same settings. */
  curves(c: CPlot, t: number, now?: Sampled): Sampled {
    const e = this.at(t);
    const key = c.lively ? c.deps.map((d) => e[d]).join() : "";
    const old = this.kept.get(c);
    if (old && old.key === key) return old.curves;
    const curves = now ?? samplePlot(c, this.sim, this.room());
    this.when = NaN;
    this.kept.set(c, { key, curves });
    return curves;
  }
  /** Where the pinned model is on its curves. */
  marker(c: CPlot, t: number): Curves["now"] {
    this.at(t);
    const m = markerOf(c, this.sim, this.room());
    this.when = NaN;
    return m;
  }
  private room(): Env {
    if (this.scratch?.length !== this.sim.e.length) this.scratch = new Float64Array(this.sim.e.length);
    return this.scratch!;
  }
}

/** The middle of a part, and its size along each of its own axes. A shape may be drawn far from its own origin. */
function boxOf(p: ArrayLike<number>): [V3, V3] | null {
  if (!p.length || p.length > 6000) return null;
  const [lo, hi] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (let k = 0; k < p.length; k++) {
    const i = k % 3;
    if (p[k] < lo[i]) lo[i] = p[k];
    if (p[k] > hi[i]) hi[i] = p[k];
  }
  return [lo.map((v, i) => (v + hi[i]) / 2) as V3, lo.map((v, i) => hi[i] - v) as V3];
}
/** Where the copies are that are no larger than a bead, in a picture of this width. Others stay empty. */
function beads(it: LineItem | MeshItem, width: number): (V3 | null)[] {
  const box = boxOf(it.t === "line" ? it.p : it.geo.c);
  if (!box) return [];
  const [c, s] = box;
  const most = width * 0.07;
  if (it.t === "line") return [Math.hypot(...s) < most ? c : null];
  return Array.from({ length: it.n }, (_, k) => {
    const m = it.m.subarray(k * 16, k * 16 + 16);
    const wide = Math.hypot(...s.map((v, i) => v * Math.hypot(m[i * 4], m[i * 4 + 1], m[i * 4 + 2])));
    return wide < most ? apply(m as never, ...c) : null;
  });
}
const apart = (a: ArrayLike<number>, b: ArrayLike<number>, near: number): boolean => {
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > near) return true;
  return false;
};
function paleLine(it: LineItem, was: LineItem | undefined, near: number): LineItem | null {
  if (it.c[3] < 0.05 * (it.turn?.by ?? 1) || (was && !apart(it.p, was.p, near))) return null;
  return { ...it, c: [it.c[0], it.c[1], it.c[2], it.c[3] * PALE_LINE], pale: true };
}
/** The copies that are at another place, or have another shape. One that only has another colour stays out: it would hide the live one. */
function paleMesh(it: MeshItem, was: MeshItem | undefined, near: number, alone: readonly unknown[] | null): MeshItem | null {
  const own = !was || (it.geo !== was.geo && apart(it.geo.c, was.geo.c, near / size(it.m, 0)));
  // What fades between the two looks is as faint as it is by itself, times this
  const by = it.turn?.by ?? 1;
  const moved: number[] = [];
  for (let k = 0; k < it.n; k++) {
    if (it.c[k * 4 + 3] < 0.02 * by || alone?.[k]) continue;
    let far = own || k >= was!.n || was!.c[k * 4 + 3] < 0.02 * (was!.turn?.by ?? 1);
    for (let i = 0; i < 15 && !far; i++) far = Math.abs(it.m[k * 16 + i] - was!.m[k * 16 + i]) * (i < 12 ? it.geo.r : 1) > near;
    if (far) moved.push(k);
  }
  const n = moved.length;
  if (!n) return null;
  const [m, c, b] = [new Float32Array(n * 16), new Float32Array(n * 4), new Float32Array(n)];
  moved.forEach((k, i) => {
    m.set(it.m.subarray(k * 16, k * 16 + 16), i * 16);
    c.set(it.c.subarray(k * 4, k * 4 + 4), i * 4);
    // Water and glass are faint to begin with
    c[i * 4 + 3] = it.glass ? Math.max(PALE * 0.6 * by, c[i * 4 + 3] * PALE) : c[i * 4 + 3] * PALE;
    b[i] = it.b[k];
  });
  return { ...it, n, m, c, b, glass: false, pale: true };
}
const size = (m: ArrayLike<number>, o: number) => Math.max(Math.hypot(m[o], m[o + 1], m[o + 2]), Math.hypot(m[o + 4], m[o + 5], m[o + 6]), Math.hypot(m[o + 8], m[o + 9], m[o + 10])) || 1;

/** The axes of a chart that holds the curves of both settings. */
export function wide(a: Sampled, b: Sampled): Sampled {
  const both = (p: readonly [number, number], q: readonly [number, number]): [number, number] => [Math.min(p[0], q[0]), Math.max(p[1], q[1])];
  return { ...a, x: both(a.x, b.x), y: both(a.y, b.y), y2: a.y2 && b.y2 ? both(a.y2, b.y2) : a.y2 };
}
/** Whether a pinned curve runs along the live one, so that it need not be drawn. */
export function alike(a: Sampled, b: Sampled, i: number): boolean {
  if (a === b) return true;
  const near = (lim: readonly [number, number]) => Math.abs(lim[1] - lim[0]) * 1e-3;
  return !apart(solid(a.xss[i]), solid(b.xss[i]), near(a.x)) && !apart(solid(a.ys[i]), solid(b.ys[i]), near(a.y));
}
/** A gap is at the same place in both, or it is a difference */
const solid = (v: Float64Array) => (v.every(Number.isFinite) ? v : v.map((x) => (Number.isFinite(x) ? x : 1e300)));

const joined = new WeakMap<Frame, WeakMap<Frame, Frame>>();
/** The picture that holds two others. The same object for the same two. */
export function around(a: Frame, b: Frame): Frame {
  if (a === b) return a;
  let m = joined.get(a);
  if (!m) joined.set(a, (m = new WeakMap()));
  let f = m.get(b);
  if (f) return f;
  const d = Math.hypot(...a.center.map((v, i) => v - b.center[i]));
  const [big, small] = a.width >= b.width ? [a, b] : [b, a];
  if (2 * d + small.width <= big.width * 1.02) f = big;
  else {
    const width = d + (a.width + b.width) / 2;
    const k = d ? (width / 2 - big.width / 2) / d : 0;
    f = { center: big.center.map((v, i) => v + (small.center[i] - v) * k) as V3, width, span: Math.max(a.span, b.span) };
  }
  m.set(b, f);
  return f;
}
