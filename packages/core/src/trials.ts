/**
 * Saved trials: snapshots of settings, moment and readouts that the reader records on demand.
 * Nothing here runs automatically or per frame: work happens only when a trial is saved, applied or drawn.
 */
import type { Block, CReadout } from "./block.ts";
import { Scope, type Env } from "./expr.ts";
import { markerOf, type CPlot, type Curves } from "./plot.ts";
import { Sim, tryCompile } from "./model.ts";
import { fmt, pick, withUnit } from "./text.ts";
import { tidy } from "./tidy.ts";
import type { Issue, Param, Readout, StemDoc, Text } from "./types.ts";

/** Maximum number of trials kept for one block. */
export const MAX_TRIALS = 12;

/** Compiled column from the optional `log` list of a document. */
export type CLogCol = CReadout & {
  /** Set when this column directly names a parameter of the document. */
  param?: string;
  /** True when this column is time `t`. */
  time?: boolean;
  /** True when the formula depends on time, a state, or a time-varying variable. */
  moves?: boolean;
};

/** Where a saved trial sits on a parameter-axis plot. */
export type TrialPoint = { x: number; y: number; series: number };

/** One saved trial of a block. */
export type Trial = {
  /** Unique id for keys, applying and removing. Display numbers are 1..N. */
  id: number;
  /** Model time when this trial was saved. */
  t: number;
  /** Every parameter value when this trial was saved. */
  params: Readonly<Record<string, number>>;
  /** Names of parameters that differed from the document defaults when saved. */
  changed: readonly string[];
  /** Evaluated values of the log or default output columns, keyed by column key. */
  values: Readonly<Record<string, number>>;
  /** Cached (x, y) point on each parameter-axis plot, keyed by plot id. */
  points: Readonly<Record<string, TrialPoint>>;
};

/** One column shown in the Trials table. */
export type TrialColumn = {
  key: string;
  kind: "param" | "time" | "value";
  param?: string;
  label?: Text;
  tex?: string;
  unit?: string;
  digits: number;
};

/** A numbered dot placed on a parameter-axis plot for a saved trial. */
export type TrialDot = { num: number; id: number; x: number; y: number; series: number };

type Sampled = Omit<Curves, "now">;

/** Compiles the optional `log` column list of a document. */
export function compileLog(
  doc: StemDoc,
  scope: Scope,
  known: (n: string) => { label?: Text; tex?: string; unit?: string; digits?: number } | undefined,
  issues: Issue[],
  moving?: ReadonlySet<number>,
): CLogCol[] | undefined {
  if (!doc.log) return undefined;
  return doc.log.flatMap((entry, i): CLogCol[] => {
    const q: Readout = typeof entry === "string" ? { expr: entry } : entry;
    const src = String(q.expr).trim();
    const about = known(src);
    const c = tryCompile(q.expr, new Scope(scope), `log.${i}`, issues);
    if (!c) return [];
    const param = doc.params && Object.hasOwn(doc.params, src) ? src : undefined;
    const time = src === "t" && !!doc.time;
    const moves = time || (moving ? [...c.deps].some((d) => moving.has(d)) : false);
    return [{
      id: src,
      f: tidy(c, scope),
      src,
      param,
      time,
      moves,
      label: q.label ?? about?.label,
      tex: q.tex ?? about?.tex,
      unit: q.unit ?? about?.unit,
      digits: q.digits ?? about?.digits ?? 3,
    }];
  });
}

/**
 * The parameter that runs along the horizontal axis of a plot, or null when the plot is over time,
 * polar, or over a local coordinate with no parameter marker.
 */
export function plotParam(plot: CPlot, doc: StemDoc): string | null {
  if (plot.kind === "time" || plot.polar) return null;
  const params = doc.params;
  if (!params) return null;
  if (plot.kind === "param") {
    if (plot.raw.x === undefined || String(plot.raw.x).trim() === plot.name) {
      return Object.hasOwn(params, plot.name) ? plot.name : null;
    }
    const x = String(plot.raw.x).trim();
    return Object.hasOwn(params, x) ? x : null;
  }
  if (plot.kind === "local" && plot.raw.x === undefined && typeof plot.raw.now === "string") {
    const now = plot.raw.now.trim();
    return Object.hasOwn(params, now) ? now : null;
  }
  return null;
}

/** All candidate output columns when the document has no `log`: every readout, or up to 2 legend/model outputs. */
function defaultOutputs(block: Block): CLogCol[] {
  if (block.readouts.length) {
    return block.readouts.map((r) => ({
      ...r,
      param: block.doc.params && Object.hasOwn(block.doc.params, r.src) ? r.src : undefined,
      time: r.src === "t" && !!block.doc.time,
    }));
  }
  const out: CLogCol[] = [];
  for (const r of block.legend) {
    if (out.length >= 2) break;
    out.push({ id: `legend:${out.length}`, f: r.f, src: `legend:${out.length}`, label: r.label, tex: r.tex, unit: r.unit, digits: r.digits });
  }
  if (out.length) return out;
  const { scope } = block.program;
  const fallbacks = [...Object.entries(block.doc.states ?? {}), ...Object.entries(block.doc.vars ?? {})];
  for (const [name, raw] of fallbacks) {
    if (out.length >= 2) break;
    const slot = scope.find(name);
    if (slot === undefined) continue;
    const info = typeof raw === "object" ? raw : undefined;
    out.push({ id: name, f: (e: Env) => e[slot], src: name, label: info?.label ?? name, tex: info?.tex, unit: info?.unit, digits: 3 });
  }
  return out;
}

/** True when saving at t = 0 would capture starting values of a time-varying model. */
export function trialUsesTime(block: Block): boolean {
  if (!block.doc.time) return false;
  if (block.log && block.log.length) return block.log.some((c) => !!c.moves);
  return true;
}

/** Records the current state of `sim` at moment `t` as a trial. */
export function captureTrial(id: number, block: Block, sim: Sim, t: number): Trial {
  const { doc } = block;
  sim.at(t);
  const e = sim.e;
  const params: Record<string, number> = {};
  const changed: string[] = [];
  for (const [n, p] of Object.entries(doc.params ?? {})) {
    const v = sim.get(n);
    params[n] = v;
    if (v !== p.value) changed.push(n);
  }
  const cols = block.log && block.log.length ? block.log : defaultOutputs(block);
  const values: Record<string, number> = {};
  for (const col of cols) values[col.id] = col.f(e);

  const points: Record<string, TrialPoint> = {};
  const scratch = new Float64Array(e.length);
  const logSrcs = block.log ? new Set(block.log.map((c) => c.src)) : null;
  for (const plot of block.plots) {
    if (!plotParam(plot, doc)) continue;
    const m = markerOf(plot, sim, scratch);
    sim.at(t);
    if (!m) continue;
    let pickIdx = -1;
    if (logSrcs) {
      pickIdx = plot.y.findIndex((s, i) => s.mark && !s.band && logSrcs.has(s.src.trim()) && Number.isFinite(m.xs[i]) && Number.isFinite(m.y[i]));
    }
    if (pickIdx < 0) {
      pickIdx = plot.y.findIndex((s, i) => s.mark && !s.band && Number.isFinite(m.xs[i]) && Number.isFinite(m.y[i]));
    }
    if (pickIdx >= 0) points[plot.id] = { x: m.xs[pickIdx], y: m.y[pickIdx], series: pickIdx };
  }
  return { id, t, params, changed, values, points };
}

/** Columns to show in the Trials table for the currently saved trials. */
export function trialColumns(block: Block, trials: readonly Trial[]): TrialColumn[] {
  const { doc } = block;
  if (block.log && block.log.length) {
    return block.log.map((c) => ({
      key: c.id,
      kind: c.param ? "param" : c.time ? "time" : "value",
      param: c.param,
      label: c.label ?? (c.param ? doc.params?.[c.param]?.label : undefined),
      tex: c.tex,
      unit: c.unit,
      digits: c.digits,
    }));
  }
  const cols: TrialColumn[] = [];
  const params = doc.params ?? {};
  const paramNames = Object.keys(params);
  // Parameters changed from default in any trial, or differing across trials
  const shownParams = paramNames.filter((n) => {
    const p = params[n];
    if (p.hidden && !p.label) return false;
    return trials.some((tr) => tr.params[n] !== p.value) || (trials.length > 1 && trials.some((tr) => tr.params[n] !== trials[0].params[n]));
  });
  if (!shownParams.length && trials.length) {
    // Nothing moved from defaults yet: show the parameter of a parameter plot if any, else the first visible parameter
    const plotted = block.plots.map((pl) => plotParam(pl, doc)).find((n): n is string => !!n && !params[n]?.hidden);
    const first = plotted ?? paramNames.find((n) => !params[n].hidden);
    if (first) shownParams.push(first);
  }
  const seen = new Set<string>();
  for (const n of shownParams) {
    const p = params[n];
    seen.add(n);
    cols.push({ key: n, kind: "param", param: n, label: p.label ?? n, tex: p.tex, unit: p.unit, digits: 3 });
  }
  // Show time only when the block has time and at least one trial was saved after t = 0
  if (doc.time && trials.some((tr) => tr.t > 1e-9)) {
    cols.push({ key: "t", kind: "time", label: doc.time.label ?? "Time", tex: doc.time.tex ?? "t", unit: doc.time.unit ?? "s", digits: 3 });
  }
  const candidates = defaultOutputs(block).filter((r) => !(r.param && seen.has(r.param)) && !(r.time && cols.some((c) => c.kind === "time")));
  let chosen: CLogCol[];
  if (trials.length >= 2 && candidates.length > 0) {
    const varies = (r: CLogCol) => {
      const first = fmt(trials[0].values[r.id], r.digits);
      return trials.some((tr) => fmt(tr.values[r.id], r.digits) !== first);
    };
    const diff = candidates.filter(varies);
    chosen = diff.length ? diff.slice(0, 3) : candidates.slice(0, 1);
  } else {
    chosen = candidates.slice(0, 3);
  }
  for (const r of chosen) {
    cols.push({ key: r.id, kind: r.param ? "param" : r.time ? "time" : "value", param: r.param, label: r.label ?? r.src, tex: r.tex, unit: r.unit, digits: r.digits });
  }
  return cols;
}

/**
 * Numbered dots for a plot: present only when the plot's x axis is a parameter that appears
 * in the trials row. Plots over time never get dots.
 */
export function trialDots(block: Block, plot: CPlot, trials: readonly Trial[]): TrialDot[] {
  if (!trials.length) return [];
  const xParam = plotParam(plot, block.doc);
  if (!xParam) return [];
  const cols = trialColumns(block, trials);
  if (!cols.some((c) => c.kind === "param" && c.param === xParam)) return [];
  const out: TrialDot[] = [];
  for (let i = 0; i < trials.length; i++) {
    const pt = trials[i].points[plot.id];
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    if (plot.log.x && !(pt.x > 0)) continue;
    const right = !!plot.y[pt.series]?.right;
    const logY = right ? !!plot.right?.log : plot.log.y;
    if (logY && !(pt.y > 0)) continue;
    out.push({ num: i + 1, id: trials[i].id, x: pt.x, y: pt.y, series: pt.series });
  }
  return out;
}

/** Expands an auto-scaled vertical axis slightly so saved trial dots stay inside the chart. */
export function withTrialRange(curves: Sampled, plot: CPlot, dots: readonly TrialDot[]): Sampled {
  if (!dots.length || plot.polar) return curves;
  let [y0, y1] = curves.y;
  let y2 = curves.y2 ? ([...curves.y2] as [number, number]) : undefined;
  let changed = false;
  for (const d of dots) {
    const right = !!plot.y[d.series]?.right;
    if (right) {
      if (!y2 || plot.right?.range) continue;
      if (d.y < y2[0]) { y2[0] = d.y; changed = true; }
      if (d.y > y2[1]) { y2[1] = d.y; changed = true; }
    } else {
      if (plot.range) continue;
      if (d.y < y0) { y0 = d.y; changed = true; }
      if (d.y > y1) { y1 = d.y; changed = true; }
    }
  }
  if (!changed) return curves;
  const pad = (lo: number, hi: number, base: readonly [number, number], log: boolean): [number, number] => {
    if (log) return [lo === base[0] ? lo : lo / 1.08, hi === base[1] ? hi : hi * 1.08];
    const span = (hi - lo) * 0.06 || 1;
    return [lo === base[0] ? lo : lo - span, hi === base[1] ? hi : hi + span];
  };
  return {
    ...curves,
    y: y0 !== curves.y[0] || y1 !== curves.y[1] ? pad(y0, y1, curves.y, plot.log.y) : curves.y,
    y2: y2 && curves.y2 && (y2[0] !== curves.y2[0] || y2[1] !== curves.y2[1]) ? pad(y2[0], y2[1], curves.y2, !!plot.right?.log) : curves.y2,
  };
}

/** Formats one parameter value using its option label or step precision. */
export function formatTrialParam(p: Param, v: number, locale: string): string {
  if (p.options) return pick(p.options.find((o) => o.value === v)?.label, locale) || String(v);
  if (p.min === undefined || p.max === undefined) return withUnit(fmt(v, 3, locale), p.unit);
  const step = p.step ?? (p.max - p.min) / 100;
  const digits = Math.max(0, Math.min(6, -Math.floor(Math.log10(step) + 1e-9)));
  return withUnit(new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v), p.unit);
}

/** Reads the value of one column from a saved trial. */
export function trialCellValue(trial: Trial, col: TrialColumn): number {
  if (col.kind === "param" && col.param !== undefined) return trial.params[col.param];
  if (col.kind === "time") return trial.t;
  return trial.values[col.key];
}

/** Formats saved trials for an assistant reading the current moment. */
export function describeTrials(block: Block, trials: readonly Trial[], locale: string, asking: boolean): string | null {
  if (!trials.length) return null;
  if (asking) return "Saved trials are hidden while a question waits.";
  const cols = trialColumns(block, trials);
  const lines = [`Saved trials (${trials.length} of ${MAX_TRIALS}):`];
  trials.forEach((tr, i) => {
    const cells = cols.map((col) => {
      const v = trialCellValue(tr, col);
      const name = pick(col.label, locale) || col.key;
      const p = col.kind === "param" && col.param ? block.doc.params?.[col.param] : undefined;
      const s = p ? formatTrialParam(p, v, locale) : withUnit(fmt(v, col.digits, locale), col.unit);
      return `${name} = ${s}`;
    });
    if (block.doc.time && !cols.some((c) => c.kind === "time") && tr.t > 1e-9) {
      cells.push(`t = ${withUnit(fmt(tr.t, 3, locale), block.doc.time.unit ?? "s")}`);
    }
    lines.push(`- Trial ${i + 1}: ${cells.join(", ")}`);
  });
  return lines.join("\n");
}
