/** Curves of the model: over time, over a place, or over a parameter ("what if"). */
import type { Env, Fn } from "./expr.ts";
import { Scope } from "./expr.ts";
import { counts, Sim, tryCompile, type Program } from "./model.ts";
import type { Tone } from "./look.ts";
import type { Issue, Plot, Series, Text } from "./types.ts";

export type CSeries = { f: Fn; src: string; label?: Text;
  /** The author gave this curve its own name, which is then shown next to the symbol */
  named?: boolean;
  tex?: string; unit?: string; tone: Tone; fill: boolean; dash: boolean;
  /** Its own horizontal value */
  x?: Fn; inside: boolean; mark: boolean };
export type CPoint = { id: string; x: Fn; y: Fn; label: Text; side: "left" | "right" | "top" | "bottom" };
export type CPlot = {
  id: string; raw: Plot; slot: number; name: string;
  /** What has to be worked out again for each point */
  kind: "time" | "param" | "local";
  from: Fn; to: Fn; x: Fn; y: CSeries[]; now?: Fn; range?: [Fn, Fn]; deps: number[];
  /** Runs over something that is counted: only whole steps exist, so only those are worked out */
  whole?: { step: number; from: number };
  xUnit?: string; yUnit?: string;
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
    return doc.params?.[name] ?? doc.states?.[name] ?? (typeof v === "object" ? v : undefined);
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
      return { f: c(q.expr, `y.${i}${typeof s === "string" ? "" : ".expr"}`), src, label: q.label ?? known?.label, named: !!q.label, tex: q.tex ?? known?.tex, unit: q.unit ?? known?.unit, tone: (q.tone as Tone) ?? TONES[i % TONES.length], fill: !!q.fill, dash: !!q.dash, x: q.x === undefined ? undefined : c(q.x, `y.${i}.x`), inside: !!q.inside, mark: q.mark !== false };
    });
    const run = kind === "param" ? doc.params?.[name] : undefined;
    const out: CPlot = {
      id, raw, slot, name, kind, whole: run && counts(run) ? { step: run.step!, from: run.min ?? 0 } : undefined,
      from: ends ? c(ends[0], `over.${name}.0`) : () => 0,
      to: ends ? c(ends[1], `over.${name}.1`) : () => doc.time?.duration ?? 1,
      x: raw.x === undefined ? (e) => e[slot] : c(raw.x, "x"),
      y, now: raw.now === undefined ? undefined : c(raw.now, "now"),
      range: raw.range && [c(raw.range[0], "range.0"), c(raw.range[1], "range.1")],
      deps: [], xUnit: raw.xUnit ?? (raw.x === undefined ? (name === "t" ? (doc.time?.unit ?? "s") : info(name)?.unit) : info(String(raw.x))?.unit),
      yUnit: raw.yUnit ?? y[0]?.unit,
      points: Object.entries(raw.points ?? {}).map(([k, q]) => ({ id: k, x: c(q.x, `points.${k}.x`), y: c(q.y, `points.${k}.y`), label: q.label ?? k, side: q.side ?? "top" })),
      high: Math.min(400, Math.max(80, raw.high ?? 148)),
    };
    // A curve over time already holds every moment, so time itself does not change it
    const moving = new Set([p.t, ...p.states.map((s) => s.slot), ...p.vars.filter((v) => v.moves).map((v) => v.slot)]);
    const inputs = new Set(p.params.map((s) => s.slot));
    if (kind === "time" || kind === "param") out.deps = [...inputs];
    else out.deps = [...deps].filter((d) => d !== slot && (moving.has(d) || inputs.has(d) || p.vars.some((v) => v.slot === d)));
    return out;
  });
  return { plots, issues };
}

export type Curves = {
  /** Horizontal values, for the curves that have none of their own */
  xs: Float64Array;
  /** The horizontal values of each curve */
  xss: Float64Array[]; ys: Float64Array[]; x: [number, number]; y: [number, number];
  points: { id: string; x: number; y: number; label: Text; side: CPoint["side"] }[];
  now: { x: number; /** The place of the marker on each curve */ xs: number[]; y: number[] } | null;
};

const N = 240;
/** Works out the curves of a plot, and where the marker is now. */
export function samplePlot(c: CPlot, sim: Sim, scratch: Env, n = N): Omit<Curves, "now"> {
  const { e, p } = sim;
  scratch.set(e);
  const t = e[p.t];
  const [a, b] = [c.from(e), c.to(e)];
  const { whole } = c;
  const first = whole ? whole.from + Math.ceil((a - whole.from) / whole.step - 1e-9) * whole.step : a;
  // Never more than the curve can show
  const jump = whole && whole.step * Math.max(1, Math.ceil((b - first) / whole.step / n));
  if (jump) n = Math.max(0, Math.floor((b - first) / jump + 1e-9));
  const xs = new Float64Array(n + 1);
  const ys = c.y.map(() => new Float64Array(n + 1));
  const xss = c.y.map((s) => (s.x ? new Float64Array(n + 1) : xs));
  // A parameter that runs changes the solution of the equations too, so they are solved again
  const other = c.kind === "param" && p.states.length ? sweep(sim) : null;
  for (let i = 0; i <= n; i++) {
    const v = jump ? first + i * jump : a + ((b - a) * i) / n;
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
    c.y.forEach((s, k) => {
      ys[k][i] = s.f(q);
      if (s.x) xss[k][i] = s.x(q);
    });
  }
  const points = c.points.map((q) => ({ id: q.id, x: q.x(e), y: q.y(e), label: q.label, side: q.side }));
  let [lo, hi] = [Infinity, -Infinity];
  if (c.range) [lo, hi] = [c.range[0](e), c.range[1](e)];
  else {
    for (const y of [...ys, points.map((q) => q.y)]) for (const v of y) if (Number.isFinite(v)) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
    if (c.y.some((s) => s.fill)) [lo, hi] = [Math.min(lo, 0), Math.max(hi, 0)];
    if (!Number.isFinite(lo)) [lo, hi] = [0, 1];
    const pad = (hi - lo) * 0.06 || Math.abs(hi) * 0.1 || 1;
    if (Math.abs(lo) > 1e-12 || lo < 0) lo -= pad;
    hi += pad;
  }
  let [x0, x1] = [Infinity, -Infinity];
  // A place that no curve uses, such as the running number of a cycle, does not stretch the axis
  for (const q of c.y.length && c.y.every((s) => s.x) ? xss : [xs, ...xss]) for (const v of q) if (Number.isFinite(v)) [x0, x1] = [Math.min(x0, v), Math.max(x1, v)];
  if (!(x1 > x0)) [x0, x1] = [x0 - 1, x0 + 1];
  return { xs, xss, ys, points, x: [x0, x1], y: [lo, hi] };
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
/** Round values for an axis. */
/** Ticks along the bottom of a chart `w` pixels wide, few enough that long numbers keep apart. */
export function ticksAcross(lo: number, hi: number, w: number): number[] {
  for (let n = w < 300 ? 3 : 5; ; n--) {
    const at = ticks(lo, hi, n);
    const long = Math.max(...at.map((v) => (+v.toPrecision(4)).toLocaleString("en").length));
    if (n < 3 || (at.length * (long * 7.5 + 10)) <= w * 0.85) return at;
  }
}
export function ticks(lo: number, hi: number, n = 4): number[] {
  const raw = (hi - lo) / n;
  if (!(raw > 0) || !Number.isFinite(raw)) return [lo];
  const p = 10 ** Math.floor(Math.log10(raw));
  const s = [1, 2, 2.5, 5, 10].find((k) => k * p >= raw * 0.999)! * p;
  const out: number[] = [];
  for (let v = Math.ceil(lo / s - 1e-9) * s; v <= hi + s * 1e-9; v += s) out.push(Math.abs(v) < s * 1e-9 ? 0 : v);
  return out;
}
