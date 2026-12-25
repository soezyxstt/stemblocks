/**
 * Saved trials: snapshots of settings, moment, readouts, parameter-plot points and pale time curves
 * that the reader records on demand. Nothing here runs automatically or per frame.
 */
import type { Block, CReadout } from "./block.ts";
import { Scope, type Env } from "./expr.ts";
import { alike } from "./pin.ts";
import { markerOf, samplePlot, type CPlot, type Curves } from "./plot.ts";
import { Sim, tryCompile } from "./model.ts";
import { isGap, told, toldStep, type Gap } from "./shown.ts";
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

/** Cached time-plot curves for one saved trial, sampled once on save. */
export type TrialCurve = {
  x: readonly [number, number];
  y: readonly [number, number];
  y2?: readonly [number, number];
  xss: readonly Float64Array[];
  ys: readonly Float64Array[];
};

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
  /** Cached pale curves for time-axis line plots, keyed by plot id. */
  curves: Readonly<Record<string, TrialCurve>>;
};

/** One column shown in the Trials table or the "Same in all" summary line. */
export type TrialColumn = {
  key: string;
  kind: "param" | "time" | "value";
  param?: string;
  label?: Text;
  tex?: string;
  unit?: string;
  gap?: Gap;
  digits: number;
};

/** Table columns (differing columns first) plus constant parameters/time lifted above the table. */
export type TrialLayout = {
  columns: TrialColumn[];
  same: TrialColumn[];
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
      gap: isGap(src, q.unit ?? about?.unit, known),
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
    out.push({ id: `legend:${out.length}`, f: r.f, src: `legend:${out.length}`, label: r.label, tex: r.tex, unit: r.unit, gap: r.gap, digits: r.digits });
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
  const curves: Record<string, TrialCurve> = {};
  const scratch = new Float64Array(e.length);
  const logSrcs = block.log ? new Set(block.log.map((c) => c.src)) : null;
  const solvedAll = !sim.duration || sim.known >= sim.duration * 0.99;
  for (const plot of block.plots) {
    if (plotParam(plot, doc)) {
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
      continue;
    }
    // Cheap pale curves for time-axis line plots (uses already-solved sim run, zero per-frame work)
    if (plot.kind === "time" && !plot.polar && solvedAll && plot.y.some((s) => s.as === "line" && !s.band)) {
      const c = samplePlot(plot, sim, scratch);
      sim.at(t);
      curves[plot.id] = { x: c.x, y: c.y, ...(c.y2 && { y2: c.y2 }), xss: c.xss, ys: c.ys };
    }
  }
  return { id, t, params, changed, values, points, curves };
}

/** Formats one parameter value using its option label or step precision. With the values of a running block it is in the unit that the reader chose. */
export function formatTrialParam(p: Param, v: number, locale: string, e?: Env): string {
  if (p.options) return pick(p.options.find((o) => o.value === v)?.label, locale) || String(v);
  if (p.min === undefined || p.max === undefined) return told(v, 3, p, e, locale);
  const step = p.step ?? (p.max - p.min) / 100;
  return toldStep(v, step, p, e, locale);
}

/** Reads the value of one column from a saved trial. */
export function trialCellValue(trial: Trial, col: TrialColumn): number {
  if (col.kind === "param" && col.param !== undefined) return trial.params[col.param];
  if (col.kind === "time") return trial.t;
  return trial.values[col.key];
}

/** Formats one cell of a saved trial as shown to the reader. */
export function formatTrialCell(block: Block, trial: Trial, col: TrialColumn, locale = "en", e?: Env): string {
  const v = trialCellValue(trial, col);
  if (col.kind === "param" && col.param) {
    const p = block.doc.params?.[col.param];
    if (p) return formatTrialParam(p, v, locale, e);
  }
  return told(v, col.digits, col, e, locale);
}

/**
 * Separates trial columns into table columns (differing columns first) and constant parameters/time
 * lifted into a single "Same in all" line above the table.
 */
export function trialLayout(block: Block, trials: readonly Trial[]): TrialLayout {
  const { doc } = block;
  const varies = (col: TrialColumn): boolean => {
    if (trials.length < 2) return true;
    const first = formatTrialCell(block, trials[0], col, "en");
    return trials.some((tr) => formatTrialCell(block, tr, col, "en") !== first);
  };

  if (block.log && block.log.length) {
    const all: TrialColumn[] = block.log.map((c) => ({
      key: c.id,
      kind: c.param ? "param" : c.time ? "time" : "value",
      param: c.param,
      label: c.label ?? (c.param ? doc.params?.[c.param]?.label : undefined),
      tex: c.tex,
      unit: c.unit,
      gap: c.gap,
      digits: c.digits,
    }));
    if (trials.length < 2) return { columns: all, same: [] };
    const same: TrialColumn[] = [];
    const diff: TrialColumn[] = [];
    const steadyVals: TrialColumn[] = [];
    for (const col of all) {
      if (varies(col)) diff.push(col);
      else if (col.kind === "param" || col.kind === "time") same.push(col);
      else steadyVals.push(col);
    }
    // Differing columns always come first; constant parameters go to "Same in all"
    const columns = [...diff, ...steadyVals];
    return columns.length ? { columns, same } : { columns: all.slice(0, 1), same: all.slice(1) };
  }

  const params = doc.params ?? {};
  const paramNames = Object.keys(params);
  const shownParams = paramNames.filter((n) => {
    const p = params[n];
    if (p.hidden && !p.label) return false;
    return trials.some((tr) => tr.params[n] !== p.value) || (trials.length > 1 && trials.some((tr) => tr.params[n] !== trials[0].params[n]));
  });
  if (!shownParams.length && trials.length) {
    const plotted = block.plots.map((pl) => plotParam(pl, doc)).find((n): n is string => !!n && !params[n]?.hidden);
    const first = plotted ?? paramNames.find((n) => !params[n].hidden);
    if (first) shownParams.push(first);
  }
  const seen = new Set<string>();
  const paramCols: TrialColumn[] = [];
  for (const n of shownParams) {
    const p = params[n];
    seen.add(n);
    paramCols.push({ key: n, kind: "param", param: n, label: p.label ?? n, tex: p.tex, unit: p.unit, digits: 3 });
  }
  const timeCol: TrialColumn | null = doc.time && trials.some((tr) => tr.t > 1e-9)
    ? { key: "t", kind: "time", label: doc.time.label ?? "Time", tex: doc.time.tex ?? "t", unit: doc.time.unit ?? "s", digits: 3 }
    : null;
  const outputCols: TrialColumn[] = defaultOutputs(block)
    .filter((r) => !(r.param && seen.has(r.param)) && !(r.time && timeCol))
    .map((r) => ({ key: r.id, kind: r.param ? "param" : r.time ? "time" : "value", param: r.param, label: r.label ?? r.src, tex: r.tex, unit: r.unit, gap: r.gap, digits: r.digits }));

  if (trials.length < 2) {
    return { columns: [...paramCols, ...(timeCol ? [timeCol] : []), ...outputCols.slice(0, 3)], same: [] };
  }

  const same: TrialColumn[] = [];
  const diffParams: TrialColumn[] = [];
  for (const col of paramCols) {
    if (varies(col)) diffParams.push(col);
    else same.push(col);
  }
  const diffTime: TrialColumn[] = [];
  if (timeCol) {
    if (varies(timeCol)) diffTime.push(timeCol);
    else same.push(timeCol);
  }
  const diffOutputs = outputCols.filter(varies);
  const chosenOutputs = diffOutputs.length ? diffOutputs.slice(0, 3) : outputCols.slice(0, 1);
  const columns = [...diffParams, ...diffTime, ...chosenOutputs];
  if (!columns.length && same.length) columns.push(same.shift()!);
  return { columns, same };
}

/** All columns belonging to the current trials (table columns first, then any lifted into "Same in all"). */
export function trialColumns(block: Block, trials: readonly Trial[]): TrialColumn[] {
  const { columns, same } = trialLayout(block, trials);
  return [...columns, ...same];
}

/**
 * Numbered dots for a plot: present only when the plot's x axis is a parameter that appears
 * in the trial row (including parameters shown in "Same in all"). Plots over time never get dots.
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

/** Deduplicated pale curves for a time-axis plot (one per distinct parameter setting among saved trials). */
export function trialTimeCurves(plot: CPlot, trials: readonly Trial[]): { id: number; curve: TrialCurve }[] {
  if (plot.kind !== "time" || plot.polar || !trials.length) return [];
  const out: { id: number; curve: TrialCurve }[] = [];
  const seen = new Set<string>();
  for (const tr of trials) {
    const curve = tr.curves[plot.id];
    if (!curve) continue;
    const key = Object.entries(tr.params).map(([k, v]) => `${k}=${v}`).join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: tr.id, curve });
  }
  return out;
}

/** True when a saved trial's curve matches an already-drawn curve on series `i`. */
export function trialCurveAlike(live: Sampled, tc: TrialCurve, i: number): boolean {
  return alike(live, tc as unknown as Sampled, i);
}

/** Expands an auto-scaled axis slightly so saved trial dots or pale time curves stay inside the chart. */
export function withTrialRange(curves: Sampled, plot: CPlot, dots: readonly TrialDot[], timeCurves: readonly { curve: TrialCurve }[] = []): Sampled {
  if ((!dots.length && !timeCurves.length) || plot.polar) return curves;
  let [x0, x1] = curves.x;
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
  for (const { curve } of timeCurves) {
    if (curve.x[0] < x0) { x0 = curve.x[0]; changed = true; }
    if (curve.x[1] > x1) { x1 = curve.x[1]; changed = true; }
    if (!plot.range) {
      if (curve.y[0] < y0) { y0 = curve.y[0]; changed = true; }
      if (curve.y[1] > y1) { y1 = curve.y[1]; changed = true; }
    }
    if (y2 && curve.y2 && !plot.right?.range) {
      if (curve.y2[0] < y2[0]) { y2[0] = curve.y2[0]; changed = true; }
      if (curve.y2[1] > y2[1]) { y2[1] = curve.y2[1]; changed = true; }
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
    x: x0 !== curves.x[0] || x1 !== curves.x[1] ? [x0, x1] : curves.x,
    y: y0 !== curves.y[0] || y1 !== curves.y[1] ? pad(y0, y1, curves.y, plot.log.y) : curves.y,
    y2: y2 && curves.y2 && (y2[0] !== curves.y2[0] || y2[1] !== curves.y2[1]) ? pad(y2[0], y2[1], curves.y2, !!plot.right?.log) : curves.y2,
  };
}

/** Formats saved trials for an assistant reading the current moment. */
export function describeTrials(block: Block, trials: readonly Trial[], locale: string, asking: boolean): string | null {
  if (!trials.length) return null;
  if (asking) return "Saved trials are hidden while a question waits.";
  const cols = trialColumns(block, trials);
  const lines = [`Saved trials (${trials.length} of ${MAX_TRIALS}):`];
  trials.forEach((tr, i) => {
    const cells = cols.map((col) => {
      const name = pick(col.label, locale) || col.key;
      return `${name} = ${formatTrialCell(block, tr, col, locale)}`;
    });
    if (block.doc.time && !cols.some((c) => c.kind === "time") && tr.t > 1e-9) {
      cells.push(`t = ${withUnit(fmt(tr.t, 3, locale), block.doc.time.unit ?? "s")}`);
    }
    lines.push(`- Trial ${i + 1}: ${cells.join(", ")}`);
  });
  return lines.join("\n");
}
