/** Curves of the model: over time, over a place, or over a parameter ("what if"). */
import { nearest, Scope, type Env, type Fn } from "./expr.ts";
import { compileSide, type Side } from "./side.ts";
import { counts, Sim, tryCompile, type Program } from "./model.ts";
import type { Tone } from "./look.ts";
import type { Issue, Plot, Series, Text } from "./types.ts";

export type Way = "line" | "stems" | "bars" | "dots";
export type CSeries = { f: Fn; src: string; label?: Text;
  /** The author gave this curve its own name, which is then shown next to the symbol */
  named?: boolean;
  tex?: string; unit?: string; tone: Tone; fill: boolean; dash: boolean;
  /** Its own horizontal value */
  x?: Fn; inside: boolean; mark: boolean;
  /** How it is drawn, and how wide: pixels, or the unit of the axis for bars */
  as: Way; width?: Fn };
export type CPoint = { id: string; x: Fn; y: Fn; label: Text; side: ReturnType<typeof compileSide> };
export type CPlot = {
  id: string; raw: Plot; slot: number; name: string;
  /** What has to be worked out again for each point */
  kind: "time" | "param" | "local";
  from: Fn; to: Fn; x: Fn; y: CSeries[]; now?: Fn; range?: [Fn, Fn]; deps: number[];
  /** How many steps the author wants */
  steps?: Fn;
  /** Runs over something that is counted: only whole steps exist, so only those are worked out */
  whole?: { step: number; from: number };
  xUnit?: string; yUnit?: string;
  log: { x: boolean; y: boolean };
  /** The plot it stands below */
  under?: string;
  points: CPoint[];
  /** Height in pixels */
  high: number;
};
const TONES: Tone[] = ["velocity", "force", "reaction", "acceleration", "moment", "muted"];

export function compilePlots(p: Program): { plots: CPlot[]; issues: Issue[] } {
  const { doc } = p;
  const issues: Issue[] = [];
  const info = (name: string) => {
    const v = doc.vars?.[name];
    return doc.params?.[name] ?? doc.states?.[name] ?? doc.lists?.[name] ?? (typeof v === "object" ? v : undefined);
  };
  const plots = Object.entries(doc.plots ?? {}).map(([id, raw]): CPlot => {
    const path = `plots.${id}`;
    const names = Object.keys(raw.over ?? {});
    if (names.length > 1) issues.push({ level: "error", path: `${path}.over`, message: "A plot runs over one variable" });
    const name = names[0] ?? "t";
    if (name === "t" && !doc.time) issues.push({ level: "error", path: `${path}.over`, message: "There is no time to plot over", hint: 'Add "time", or run over another variable: { "s": [0, "L"] }' });
    if (doc.states?.[name] || doc.vars?.[name] !== undefined) issues.push({ level: "error", path: `${path}.over`, message: `"${name}" is worked out by the model and cannot run freely`, hint: "Run over t, a parameter, or a new name" });
    const own = new Scope(p.scope);
    const known = p.scope.find(name);
    const slot = known ?? own.add(name);
    const kind = name === "t" ? "time" : known === undefined ? "local" : "param";
    const deps = new Set<number>();
    const c = (src: unknown, at: string): Fn => {
      const x = tryCompile(src, own, `${path}.${at}`, issues);
      x?.deps.forEach((d) => deps.add(d));
      return x?.f ?? (() => NaN);
    };
    const ends = raw.over?.[name];
    const y = raw.y.map((s, i): CSeries => {
      const q: Series = typeof s === "string" ? { expr: s } : s;
      const src = String(q.expr);
      const known = info(src);
      return { f: c(q.expr, `y.${i}${typeof s === "string" ? "" : ".expr"}`), src, label: q.label ?? known?.label, named: !!q.label, tex: q.tex ?? known?.tex, unit: q.unit ?? known?.unit, tone: (q.tone as Tone) ?? TONES[i % TONES.length], fill: !!q.fill, dash: !!q.dash, as: q.as ?? "line", width: q.width === undefined ? undefined : c(q.width, `y.${i}.width`), x: q.x === undefined ? undefined : c(q.x, `y.${i}.x`), inside: !!q.inside, mark: q.mark !== false };
    });
    const run = kind === "param" ? doc.params?.[name] : undefined;
    const out: CPlot = {
      id, raw, slot, name, kind, whole: run && counts(run) ? { step: run.step!, from: run.min ?? 0 } : undefined,
      from: ends ? c(ends[0], `over.${name}.0`) : () => 0,
      to: ends ? c(ends[1], `over.${name}.1`) : p.duration,
      steps: ends?.[2] === undefined ? undefined : c(ends[2], `over.${name}.2`),
      log: { x: raw.log === "x" || raw.log === "both", y: raw.log === "y" || raw.log === "both" }, under: raw.under,
      x: raw.x === undefined ? (e) => e[slot] : c(raw.x, "x"),
      y, now: raw.now === undefined ? undefined : c(raw.now, "now"),
      range: raw.range && [c(raw.range[0], "range.0"), c(raw.range[1], "range.1")],
      deps: [], xUnit: raw.xUnit ?? (raw.x === undefined ? (name === "t" ? (doc.time?.unit ?? "s") : info(name)?.unit) : info(String(raw.x))?.unit),
      yUnit: raw.yUnit ?? y[0]?.unit,
      points: Object.entries(raw.points ?? {}).map(([k, q]) => ({ id: k, x: c(q.x, `points.${k}.x`), y: c(q.y, `points.${k}.y`), label: q.label ?? k, side: compileSide(q.side, own, `${path}.points.${k}.side`, issues, deps) })),
      high: Math.min(400, Math.max(80, raw.high ?? 148)),
    };
    // A curve over time already holds every moment, so time itself does not change it
    const moving = new Set([p.t, ...p.states.map((s) => s.slot), ...p.vars.filter((v) => v.moves).map((v) => v.slot)]);
    const inputs = new Set(p.params.map((s) => s.slot));
    if (kind === "time" || kind === "param") out.deps = [...inputs];
    else out.deps = [...deps].filter((d) => d !== slot && (moving.has(d) || inputs.has(d) || p.vars.some((v) => v.slot === d)));
    return out;
  });
  for (const c of plots) {
    if (c.under === undefined) continue;
    const path = `plots.${c.id}.under`;
    const top = plots.find((q) => q.id === c.under);
    if (!top) {
      const near = nearest(c.under, plots.map((q) => q.id));
      issues.push({ level: "error", path, message: `There is no plot "${c.under}"`, hint: near && `Did you mean "${near}"?` });
      continue;
    }
    const seen = new Set([c.id]);
    for (let q: CPlot | undefined = top; q; q = plots.find((w) => w.id === q!.under)) {
      if (seen.has(q.id)) {
        issues.push({ level: "error", path, message: `"${c.id}" and "${c.under}" stand below each other`, hint: "Leave `under` out of the upper one" });
        break;
      }
      seen.add(q.id);
    }
    if (top.name !== c.name) issues.push({ level: "error", path, message: `"${c.under}" runs over ${top.name} and this plot over ${c.name}, so they cannot share an axis`, hint: "Give both the same `over`" });
    else if (top.log.x !== c.log.x) issues.push({ level: "error", path, message: "One of the two has a log axis along x", hint: "Give both the same `log`" });
  }
  return { plots, issues };
}
/** Plots that share an x axis, each group from the top down. One whose partner is not here stands alone. */
export function stacks(plots: readonly CPlot[]): CPlot[][] {
  const here = new Map(plots.map((p) => [p.id, p]));
  const top = (p: CPlot): CPlot => {
    let q = p;
    for (let k = 0; k < plots.length && q.under !== undefined && here.has(q.under); k++) q = here.get(q.under)!;
    return q;
  };
  const out = new Map<string, CPlot[]>();
  for (const p of plots) if (top(p) === p) out.set(p.id, [p]);
  for (const p of plots) if (top(p) !== p) out.get(top(p).id)?.push(p);
  return [...out.values()];
}

export type Curves = {
  /** Horizontal values, for the curves that have none of their own */
  xs: Float64Array;
  /** The running variable at each of them */
  run: Float64Array;
  /** The horizontal values of each curve */
  xss: Float64Array[]; ys: Float64Array[]; x: [number, number]; y: [number, number];
  points: { id: string; x: number; y: number; label: Text; side?: Side }[];
  now: { x: number; /** The place of the marker on each curve */ xs: number[]; y: number[] } | null;
};

const N = 240;
/** Stems and bars where nothing says how many */
const FEW = 24;
const single = (s: CSeries) => s.as !== "line";
/** Works out the curves of a plot, and where the marker is now. */
export function samplePlot(c: CPlot, sim: Sim, scratch: Env, n = N): Omit<Curves, "now"> {
  const { e, p } = sim;
  scratch.set(e);
  const t = e[p.t];
  const [from, b] = [c.from(e), c.to(e)];
  // An axis in powers of ten has no zero
  const even = c.log.x && c.raw.x === undefined;
  const a = even && !(from > 0) ? b * 1e-4 : from;
  const { whole } = c;
  const said = c.steps && Math.max(1, Math.min(2000, Math.round(c.steps(e)) || 1));
  const lone = c.y.some(single);
  // A parameter that runs changes the solution of the equations too, so they are solved again
  const other = c.kind === "param" && p.states.length ? sweep(sim) : null;
  const xss: Float64Array[] = [];
  const ys: Float64Array[] = [];
  let main: { xs: Float64Array; run: Float64Array } | undefined;
  const pass = (n: number, at: (i: number) => number, of: (s: CSeries) => boolean) => {
    const run = new Float64Array(n + 1);
    const xs = new Float64Array(n + 1);
    c.y.forEach((s, k) => {
      if (!of(s)) return;
      ys[k] = new Float64Array(n + 1);
      xss[k] = s.x ? new Float64Array(n + 1) : xs;
    });
    for (let i = 0; i <= n; i++) {
      const v = (run[i] = at(i));
      let q = scratch;
      if (c.kind === "time") sim.fill(scratch, v);
      else if (other) {
        other.set(c.name, v);
        q = other.at(t);
      } else {
        scratch[c.slot] = v;
        if (c.kind === "param") for (const w of p.vars) scratch[w.slot] = w.f(scratch);
      }
      xs[i] = c.x(q);
      for (let k = 0; k < c.y.length; k++) {
        const s = c.y[k];
        if (!of(s)) continue;
        ys[k][i] = s.f(q);
        if (s.x) xss[k][i] = s.x(q);
      }
    }
    main ??= { xs, run };
  };
  /** Steps of a fixed size from the first one that lies in the range */
  const steps = (first: number, step: number, most: number, of: (s: CSeries) => boolean) => {
    const jump = step * Math.max(1, Math.ceil((b - first) / step / most));
    pass(Math.max(0, Math.floor((b - first) / jump + 1e-9)), (i) => first + i * jump, of);
  };
  const all = () => true;
  const curve = (s: CSeries) => !single(s);
  if (whole) steps(whole.from + Math.ceil((a - whole.from) / whole.step - 1e-9) * whole.step, whole.step, n, all);
  else {
    const m = said && !lone ? said : n;
    if (c.y.some(curve) || !lone) pass(m, even ? (i) => a * (b / a) ** (i / m) : (i) => a + ((b - a) * i) / m, curve);
    if (lone) {
      const step = c.kind === "param" ? p.doc.params?.[c.name]?.step : c.kind === "local" ? 1 : undefined;
      if (said) pass(said, (i) => a + ((b - a) * i) / said, single);
      else if (step && (b - a) / step >= 1 && (b - a) / step <= 400) steps(Math.ceil(a / step - 1e-9) * step, step, 400, single);
      else pass(FEW, (i) => a + ((b - a) * i) / FEW, single);
    }
  }
  const { xs, run } = main!;
  const points = c.points.map((q) => ({ id: q.id, x: q.x(e), y: q.y(e), label: q.label, side: q.side(e) }));
  const good = (v: number, log: boolean) => Number.isFinite(v) && (!log || v > 0);
  let [lo, hi] = [Infinity, -Infinity];
  if (c.range) [lo, hi] = [c.range[0](e), c.range[1](e)];
  else {
    for (const y of [...ys, points.map((q) => q.y)]) for (const v of y) if (good(v, c.log.y)) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
    if (!c.log.y && c.y.some((s) => s.fill || s.as === "stems" || s.as === "bars")) [lo, hi] = [Math.min(lo, 0), Math.max(hi, 0)];
    if (!Number.isFinite(lo)) [lo, hi] = c.log.y ? [1, 10] : [0, 1];
    if (c.log.y) {
      // What is a million million times smaller says nothing more
      lo = Math.max(lo, hi * 1e-12);
      const pad = Math.max(1.12, (hi / lo) ** 0.05);
      [lo, hi] = [lo / pad, hi * pad];
    } else {
      const pad = (hi - lo) * 0.06 || Math.abs(hi) * 0.1 || 1;
      if (Math.abs(lo) > 1e-12 * Math.max(1, Math.abs(hi)) || lo < 0) lo -= pad;
      hi += pad;
    }
  }
  // The name of a point at the top needs room above it, and one that has to stand below needs room there
  if (!c.range && hi > lo && (!c.log.y || lo > 0)) for (const q of points) {
    if (Number.isFinite(q.y) && (!c.log.y || q.y > 0) && (typeof q.label === "string" ? q.label : Object.values(q.label).some(Boolean)) && q.side !== "left" && q.side !== "right") {
      const share = 20 / Math.max(60, c.high - 40);
      if (c.log.y) {
        const by = (hi / lo) ** share;
        if (q.side !== "bottom") hi = Math.max(hi, q.y * by);
        else lo = Math.min(lo, q.y / by);
        continue;
      }
      const room = (hi - lo) * share;
      if (q.side !== "bottom") hi = Math.max(hi, q.y + room);
      // An axis that starts at zero stays there
      if (q.side === "bottom" || (!q.side && q.y < 0)) lo = Math.min(lo, q.y - room);
    }
  }
  if (c.log.y && !(lo > 0)) lo = hi > 0 ? hi * 1e-4 : ((hi = 10), 1);
  let [x0, x1] = [Infinity, -Infinity];
  // A place that no curve uses, such as the running number of a cycle, does not stretch the axis
  for (const q of c.y.length && c.y.every((s) => s.x) ? xss : [xs, ...xss]) for (const v of q) if (good(v, c.log.x)) [x0, x1] = [Math.min(x0, v), Math.max(x1, v)];
  // The first and the last bar have a half that sticks out, and a stem at the edge looks like the axis
  if (!c.log.x) {
    let room = 0;
    c.y.forEach((s, k) => {
      if (s.as === "bars") room = Math.max(room, 0.5 * Math.max(s.width?.(e) || 0, gapOf(xss[k])));
      else if (s.as === "stems" && c.kind !== "time") room = Math.max(room, (x1 - x0) * 0.03);
    });
    [x0, x1] = [x0 - room, x1 + room];
  }
  if (!Number.isFinite(x0)) [x0, x1] = c.log.x ? [1, 10] : [0, 1];
  if (!(x1 > x0)) [x0, x1] = c.log.x ? [x0 / 2, x0 * 2] : [x0 - 1, x0 + 1];
  return { xs, run, xss, ys, points, x: [x0, x1], y: [lo, hi] };
}
/** The smallest distance between two neighbours. */
export function gapOf(xs: ArrayLike<number>): number {
  let g = Infinity;
  for (let i = 1; i < xs.length; i++) {
    const d = Math.abs(xs[i] - xs[i - 1]);
    if (d > 0) g = Math.min(g, d);
  }
  return Number.isFinite(g) ? g : 1;
}
function sweep(sim: Sim): Sim {
  const s = new Sim(sim.p);
  for (const { name, slot } of sim.p.params) s.set(name, sim.e[slot]);
  return s;
}
const place = (c: CPlot, q: Env) => {
  const x = c.x(q);
  return { x, xs: c.y.map((s) => (s.x ? s.x(q) : x)), y: c.y.map((s) => (s.mark ? s.f(q) : NaN)) };
};
/** The marker: the state of the model right now, on its own curve. */
export function markerOf(c: CPlot, sim: Sim, scratch: Env): Curves["now"] {
  const { e, p } = sim;
  if (c.kind === "local" && !c.now) return null;
  if (c.now && c.kind === "param" && p.states.length) {
    const other = sweep(sim);
    other.set(c.name, c.now(e));
    const q = other.at(e[p.t]);
    return place(c, q);
  }
  scratch.set(e);
  if (c.now) {
    scratch[c.slot] = c.now(e);
    if (c.kind === "time") sim.fill(scratch, scratch[c.slot]);
    else if (c.kind === "param") for (const w of p.vars) scratch[w.slot] = w.f(scratch);
  }
  return place(c, scratch);
}
/** Ticks along the bottom of a chart `w` pixels wide, few enough that long numbers keep apart. */
export function ticksAcross(lo: number, hi: number, w: number, whole = false): number[] {
  for (let n = w < 300 ? 3 : 5; ; n--) {
    let at = ticks(lo, hi, n);
    // Between the third and the fourth there is nothing to point at
    if (whole && at.some((v) => v % 1)) at = at.filter((v) => !(v % 1));
    const long = Math.max(...at.map((v) => (+v.toPrecision(4)).toLocaleString("en").length)) * 7.5;
    // A number at the end of the axis stands left of its mark, so it comes closer to the one before
    const last = at.at(-1)! > hi - (hi - lo) * 0.03 ? 1.5 : 1;
    const gap = at.length > 1 ? ((at[1] - at[0]) / (hi - lo)) * w * 0.85 : Infinity;
    if (n < 2 || (at.length * (long + 10) <= w * 0.85 && gap >= long * last + 5)) return at;
  }
}
/** Round values for an axis. */
export function ticks(lo: number, hi: number, n = 4): number[] {
  const raw = (hi - lo) / n;
  if (!(raw > 0) || !Number.isFinite(raw)) return [lo];
  const p = 10 ** Math.floor(Math.log10(raw));
  const s = [1, 2, 2.5, 5, 10].find((k) => k * p >= raw * 0.999)! * p;
  const out: number[] = [];
  for (let v = Math.ceil(lo / s - 1e-9) * s; v <= hi + s * 1e-9; v += s) out.push(Math.abs(v) < s * 1e-9 ? 0 : v);
  return out;
}
/** Round values for an axis in powers of ten: the powers, or 1, 2 and 5 of each where it is short. */
export function ticksLog(lo: number, hi: number, n = 4): number[] {
  const [a, b] = [Math.ceil(Math.log10(lo) - 1e-9), Math.floor(Math.log10(hi) + 1e-9)];
  const out: number[] = [];
  if (b - a >= 2 || Math.log10(hi / lo) >= 2.3) {
    const jump = Math.max(1, Math.ceil((b - a + 1) / n));
    for (let k = Math.ceil(a / jump) * jump; k <= b; k += jump) out.push(+`1e${k}`);
    return out;
  }
  for (let k = a - 1; k <= b; k++) for (const m of [1, 2, 5]) {
    const v = m * 10 ** k;
    if (v >= lo * (1 - 1e-9) && v <= hi * (1 + 1e-9)) out.push(+v.toPrecision(12));
  }
  return out.length > 1 ? out : ticks(lo, hi, n);
}
