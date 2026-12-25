/**
 * An ensemble: the same model run many times with other values of a few parameters, at the same time t.
 * Each run is a pin without a scene of its own. Charts over time show all runs as thin pale curves, and the
 * scene shows the nodes that the document names. Nothing here runs in a block without an ensemble.
 */
import type { Block } from "./block.ts";
import { copyEnv, nearest, Scope, type Env, type Fn } from "./expr.ts";
import { DRAWN } from "./form.ts";
import { snapped, tryCompile, type Program } from "./model.ts";
import { alike, Pin, wide } from "./pin.ts";
import type { CPlot, Curves } from "./plot.ts";
import { compileScene, SceneRunner, type Item, type SceneOptions, type SceneProgram } from "./scene.ts";
import type { EnsembleSpec, Issue, StemDoc, Text } from "./types.ts";

type Sampled = Omit<Curves, "now">;
type Values = Readonly<Record<string, number>>;
export const MOST_RUNS = 24;
/** How much of its colour one run keeps, in the scene and in a chart */
export const PALE_RUN = 0.32;
export const PALE_CURVE = 0.42;

export type CEnsemble = { runs: number; k: number; vary: { name: string; f: Fn }[]; nodes: readonly string[]; label?: Text };

export function compileEnsemble(spec: EnsembleSpec | undefined, path: string, doc: StemDoc, p: Program, scene: SceneProgram, issues: Issue[]): CEnsemble | undefined {
  if (!spec) return undefined;
  const before = issues.length;
  const err = (at: string, message: string, hint?: string) => issues.push({ level: "error", path: `${path}.${at}`, message, hint });
  if (!Number.isInteger(spec.runs) || spec.runs < 2 || spec.runs > MOST_RUNS) err("runs", `Must be a whole number from 2 to ${MOST_RUNS}`, "About ten show a spread");
  const own = new Scope(p.scope);
  const k = own.add("k");
  const still = new Set([k, ...p.params.map((q) => q.slot), ...p.vars.filter((v) => !v.moves).map((v) => v.slot)]);
  const vary = Object.entries(spec.vary).flatMap(([name, src]) => {
    if (!doc.params?.[name]) {
      const near = nearest(name, Object.keys(doc.params ?? {}));
      err(`vary.${name}`, `"${name}" is not a parameter`, near && `Did you mean "${near}"?`);
      return [];
    }
    const c = tryCompile(src, own, `${path}.vary.${name}`, issues);
    if (!c) return [];
    if ([...c.deps].some((d) => !still.has(d))) err(`vary.${name}`, "A run keeps its settings from start to end, so this cannot change with time", "Use k, the number of the run, and parameters");
    return [{ name, f: c.f }];
  });
  for (const [i, id] of (spec.nodes ?? []).entries()) {
    const n = scene.byId.get(id);
    if (!n) {
      const near = nearest(id, [...scene.byId.keys()]);
      err(`nodes.${i}`, `There is no node "${id}"`, near && `Did you mean "${near}"?`);
    } else if (!(DRAWN as readonly string[]).includes(n.type)) err(`nodes.${i}`, `"${id}" is a ${n.type}, and many of those on each other cannot be read`, `Name one of these: ${DRAWN.join(", ")}`);
  }
  if ([...p.runs.values()].some((r) => r.slow)) err("runs", "This model takes too long to be solved many times", "Leave the ensemble out of a block with grains");
  return issues.length > before ? undefined : { runs: spec.runs, k, vary, nodes: spec.nodes ?? [], label: spec.label };
}

/** The settings of every run, from those of now. */
export function valuesOf(c: CEnsemble, doc: StemDoc, e: Env, params: Values, raw = false): Record<string, number>[] {
  const q = copyEnv(e);
  return Array.from({ length: c.runs }, (_, k) => {
    q[c.k] = k;
    q.work = 1e5;
    return { ...params, ...Object.fromEntries(c.vary.map(({ name, f }) => {
      const v = f(q);
      return [name, raw ? v : Number.isFinite(v) ? snapped(doc.params![name], v) : params[name]];
    })) };
  });
}

/** Nodes keep buffers, so every run draws with nodes of its own. Made once for a block. */
const twins = new WeakMap<Block, SceneProgram[]>();
const twinOf = (b: Block, i: number): SceneProgram => {
  let all = twins.get(b);
  if (!all) twins.set(b, (all = []));
  return (all[i] ??= compileScene(b.program));
};

export class Ensemble {
  readonly of: CEnsemble;
  readonly key: string;
  readonly values: readonly Values[];
  private readonly block: Block;
  private readonly runs: { pin: Pin; draw?: SceneRunner }[] = [];
  constructor(block: Block, of: CEnsemble, values: readonly Values[]) {
    this.block = block;
    this.of = of;
    this.values = values;
    this.key = JSON.stringify(values);
  }
  /** How many runs are solved. */
  get ready(): number {
    return this.runs.length;
  }
  get whole(): boolean {
    return this.runs.length === this.of.runs;
  }
  /** Solves the next run. True while there are more. */
  next(): boolean {
    if (this.whole) return false;
    const i = this.runs.length;
    const { block, of } = this;
    // Its scene comes first: it adds slots that the model has to have room for
    const scene = of.nodes.length ? twinOf(block, i) : null;
    const pin = new Pin(block, { params: this.values[i], by: "document", scene: false });
    pin.at(0);
    let draw: SceneRunner | undefined;
    if (scene) {
      draw = new SceneRunner(scene, pin.sim, true);
      draw.only = new Set(of.nodes.map((n) => scene.byId.get(n)!));
    }
    this.runs.push({ pin, draw });
    return !this.whole;
  }
  all(): this {
    while (this.next());
    return this;
  }
  /** The named nodes of all runs that are solved, pale. `live` holds the places that the layout found. */
  items(t: number, live: Env, o: SceneOptions, one?: number): Item[] {
    const out: Item[] = [];
    const places = this.block.scene.arranger?.slots;
    for (const [i, { pin, draw }] of this.runs.entries()) {
      if (!draw || (one !== undefined && i !== one)) continue;
      const e = pin.at(t);
      if (places) for (const [id, s] of draw.s.arranger!.slots) for (const d of [0, 1]) e[s + d] = live[places.get(id)! + d];
      for (const it of draw.items(o)) {
        if (it.t === "line") out.push({ ...it, c: [it.c[0], it.c[1], it.c[2], it.c[3] * PALE_RUN], width: Math.min(it.width, 1.75), pale: true });
        else if (it.t === "mesh") {
          const c = it.c.slice();
          for (let a = 3; a < c.length; a += 4) c[a] *= PALE_RUN * 1.4;
          // One geometry at one place in the buffers of the painter: a run keeps its own
          out.push({ ...it, c, glass: false, pale: true });
        }
      }
    }
    return out;
  }
  /** The curves of all runs in a chart over time, once all are solved. */
  curves(c: CPlot, t: number): Sampled[] {
    return this.whole && c.kind === "time" && c.y.some((s) => s.as === "line" && !s.band) ? this.runs.map(({ pin }) => pin.curves(c, t)) : [];
  }
}

/** The axes of a chart that holds the live curves and those of every run. */
export const spread = (a: Sampled, all: readonly Sampled[]): Sampled => all.reduce((s, b) => ({ ...s, ...wide(s, b) }), a);
/** The curves of the runs that are drawn for curve i: lines that are not where the live one is. */
export const strands = (c: CPlot, live: Sampled, all: readonly Sampled[], i: number): Sampled[] => (c.y[i].as === "line" && !c.y[i].band ? all.filter((q) => !alike(live, q, i)) : []);
