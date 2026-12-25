/** Curves of the model: over time, over a place, or over a parameter ("what if"). */
import { nearest, Scope, type Env, type Fn } from "./expr.ts";
import { isGap, type Gap } from "./shown.ts";
import { compileSide, type Side } from "./side.ts";
import { counts, Sim, tryCompile, type Program } from "./model.ts";
import type { Tone } from "./look.ts";
import { fiveOf } from "./marking.ts";
import { checkTex, hold, mathSpans, richText, valuesOf, type Known, type Part } from "./text.ts";
import type { Issue, Plot, Series, Text } from "./types.ts";

export type Way = "line" | "stems" | "bars" | "dots" | "boxes";
export type CSeries = { f: Fn; src: string; label?: Text;
  /** The author gave this curve its own name, which is then shown next to the symbol */
  named?: boolean;
  tex?: string; unit?: string; /** A difference between two temperatures */ gap?: Gap; tone: Tone; fill: boolean; dash: boolean;
  /** Its own horizontal value */
  x?: Fn; inside: boolean; mark: boolean;
  /** How it is drawn, and how wide: pixels, or the unit of the axis for bars */
  as: Way; width?: Fn;
  /** The other end of a band, a bar, a stem or a residual line */
  to?: Fn; between?: [Fn, Fn]; err?: [Fn, Fn]; errX?: [Fn, Fn];
  /** The values of one box */
  sample?: { slot: number; count: Fn };
  /** Only a shaded region, without a line */
  band: boolean;
  /** Against the second axis */
  right: boolean;
  /** Model slots this curve reads directly, for linking */
  deps: number[] };
/** The words of a name in each language, or under "" when there is only one */
export type Name = Record<string, readonly Part[]>;
export type CPoint = { id: string; x: Fn; y: Fn; label: Name; side: ReturnType<typeof compileSide> };
export type CPlot = {
  id: string; raw: Plot; slot: number; name: string;
  /** What has to be worked out again for each point */
  kind: "time" | "param" | "local";
  from: Fn; to: Fn; x: Fn; y: CSeries[]; now?: Fn; range?: [Fn, Fn]; deps: number[];
  /** Over a parameter that changes the motion, and a curve that shows it: the equations are solved again for each point */
  solve: boolean;
  /** How many steps the author wants */
  steps?: Fn;
  /** Runs over something that is counted: only whole steps exist, so only those are worked out */
  whole?: { step: number; from: number };
  xUnit?: string; yUnit?: string;
  log: { x: boolean; y: boolean };
  /** The plot it stands below */
  under?: string;
  points: CPoint[];
  /** Has to be worked out again while time runs */
  lively: boolean;
  /** The formulas of the model that its curves read and that change along its axis, in order */
  along: Program["vars"];
  /** Height in pixels */
  high: number;
  /** The second axis, when a curve uses it */
  right?: { unit?: string; range?: [Fn, Fn]; log: boolean };
  polar?: { zero: number; turn: 1 | -1; angles: "degrees" | "radians" | "none" };
};
const TONES: Tone[] = ["velocity", "force", "reaction", "acceleration", "moment", "muted"];

export function compilePlots(p: Program, about: Known = () => undefined): { plots: CPlot[]; issues: Issue[] } {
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
    const c = (src: unknown, at: string, scope = own): Fn => {
      const x = tryCompile(src, scope, `${path}.${at}`, issues);
      x?.deps.forEach((d) => deps.add(d));
      return x?.f ?? (() => NaN);
    };
    // The name of a point may hold values. One that moves is written again as it goes
    const told = new Set<number>();
    const named = (x: Text, at: string): Name => Object.fromEntries(Object.entries(typeof x === "string" ? { "": x } : x).map(([l, s]) => {
      const words = richText(s, p.scope, about, at, issues);
      for (const v of valuesOf(words)) for (const d of v.deps) told.add(d);
      return [l, words];
    }));
    const checkWords = (x: Text | undefined, at: string) => {
      if (x === undefined) return;
      for (const s of typeof x === "string" ? [x] : Object.values(x)) for (const q of mathSpans(s)) if (q.t === "tex") checkTex(q.s, at, issues);
    };
    checkWords(raw.title, `${path}.title`);
    checkWords(raw.xLabel, `${path}.xLabel`);
    checkWords(raw.yLabel, `${path}.yLabel`);
    checkWords(raw.right?.label, `${path}.right.label`);
    raw.names?.forEach((n, i) => checkWords(n, `${path}.names.${i}`));
    const ends = raw.over?.[name];
    const y = raw.y.map((s, i): CSeries => {
      const q: Series = typeof s === "string" ? { expr: s } : s;
      checkWords(q.label, `${path}.y.${i}.label`);
      const src = String(q.expr);
      const known = info(src);
      const err = (message: string, hint: string, key: string) => issues.push({ level: "error", path: `${path}.y.${i}.${key}`, message, hint });
      const as = q.as ?? "line";
      const pair = (v: Series["err"], key: string): [Fn, Fn] | undefined => {
        if (v === undefined) return undefined;
        if (Array.isArray(v)) return [c(v[0], `y.${i}.${key}.0`), c(v[1], `y.${i}.${key}.1`)];
        const one = c(v, `y.${i}.${key}`);
        return [one, one];
      };
      const [index] = Object.keys(q.sample ?? {});
      const inner = index === undefined ? own : new Scope(own);
      const sample = index === undefined ? undefined : { slot: inner.add(index), count: c(q.sample![index], `y.${i}.sample.${index}`) };
      if (as === "boxes" && !sample) err("A box needs the values it stands for", 'Add "sample": { "i": 20 } and use i in `expr`, such as "score[i + 20*k]"', "as");
      if (sample && as !== "boxes") err("`sample` is only for boxes", 'Add "as": "boxes"', "sample");
      if (sample && (index === name || index === "t" || doc.params?.[index] || doc.vars?.[index] !== undefined || doc.states?.[index])) err(`"${index}" already means something`, "Count with another name", "sample");
      if (as === "boxes" && (q.to !== undefined || q.err !== undefined)) err("A box shows its spread already", "Leave `to` and `err` out", q.to === undefined ? "err" : "to");
      if (as === "line" && q.errX !== undefined) err("Error bars along x are for dots", 'Add "as": "dots", and put a plain curve beside them', "errX");
      if (as === "line" && q.to !== undefined && q.err !== undefined) err("`to` and `err` both shade a region", "Keep one. Give each region a curve of its own", "err");
      if (q.axis === "right" && raw.polar) err("A round chart has one scale", "Leave `axis` out", "axis");
      if (raw.polar && (as === "bars" || as === "boxes" || q.errX !== undefined)) err("A round chart draws lines, dots and stems", "Leave `polar` out for this one", q.errX === undefined ? "as" : "errX");
      const band = as === "line" && q.to !== undefined;
      const yCompiled = tryCompile(q.expr, inner, `${path}.y.${i}${typeof s === "string" ? "" : ".expr"}`, issues);
      yCompiled?.deps.forEach((d) => deps.add(d));
      const sDeps = [...(yCompiled?.deps ?? [])].filter((d) => d !== slot && d !== sample?.slot);
      return { band, right: q.axis === "right", sample, to: q.to === undefined ? undefined : c(q.to, `y.${i}.to`), between: q.between && [c(q.between[0], `y.${i}.between.0`), c(q.between[1], `y.${i}.between.1`)], err: pair(q.err, "err"), errX: pair(q.errX, "errX"),
        f: yCompiled?.f ?? (() => NaN), deps: sDeps, src, label: q.label ?? known?.label, named: !!q.label, tex: q.tex ?? known?.tex, unit: q.unit ?? known?.unit, gap: isGap(src, q.unit ?? known?.unit, info), tone: (q.tone as Tone) ?? TONES[i % TONES.length], fill: !!q.fill, dash: !!q.dash, as, width: q.width === undefined ? undefined : c(q.width, `y.${i}.width`), x: q.x === undefined ? undefined : c(q.x, `y.${i}.x`), inside: !!q.inside, mark: as !== "boxes" && (q.mark ?? !band) };
    });
    const second = y.find((s) => s.right);
    if (second && y.every((s) => s.right)) issues.push({ level: "error", path: `${path}.y`, message: "Every curve stands on the right axis", hint: "Leave `axis` out for the first one" });
    if (raw.right && !second) issues.push({ level: "error", path: `${path}.right`, message: "No curve uses the right axis", hint: 'Add "axis": "right" to one of `y`' });
    if (raw.polar && raw.under !== undefined) issues.push({ level: "error", path: `${path}.under`, message: "A round chart shares no axis", hint: "Leave `under` out" });
    if (raw.polar && (raw.log === "y" || raw.log === "both")) issues.push({ level: "error", path: `${path}.log`, message: "The distance from the middle does not go in powers of ten", hint: 'Plot decibels, "20*log10(abs(y))", with a `range` such as [-40, 0]' });
    const round = typeof raw.polar === "object" ? raw.polar : {};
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
      deps: [], solve: false, along: [], lively: kind === "local", xUnit: raw.xUnit ?? (raw.x === undefined ? (name === "t" ? (doc.time?.unit ?? "s") : info(name)?.unit) : info(String(raw.x))?.unit),
      yUnit: raw.yUnit ?? y[0]?.unit,
      points: Object.entries(raw.points ?? {}).map(([k, q]) => ({ id: k, x: c(q.x, `points.${k}.x`), y: c(q.y, `points.${k}.y`), label: named(q.label ?? k, `${path}.points.${k}.label`), side: compileSide(q.side, own, `${path}.points.${k}.side`, issues, deps) })),
      high: Math.min(400, Math.max(80, raw.high ?? (raw.polar ? 260 : 148))),
      right: second && { unit: raw.right?.unit ?? second.unit, range: raw.right?.range && [c(raw.right.range[0], "right.range.0"), c(raw.right.range[1], "right.range.1")], log: !!raw.right?.log },
      polar: raw.polar ? { zero: round.zero === "top" ? Math.PI / 2 : 0, turn: round.clockwise ? -1 : 1, angles: round.angles ?? "degrees" } : undefined,
    };
    // A curve over time already holds every moment, so time itself does not change it
    const moving = new Set([p.t, ...p.states.map((s) => s.slot), ...p.vars.filter((v) => v.moves).map((v) => v.slot)]);
    const inputs = new Set(p.params.map((s) => s.slot));
    out.solve = kind === "param" && (p.states.length > 0 || p.fields.length > 0) && [...deps].some((d) => moving.has(d));
    const read = new Set(deps);
    for (const v of [...p.vars].reverse()) if (read.has(v.slot)) v.deps.forEach((d) => read.add(d));
    const runs = new Set(kind === "time" ? [p.t, ...p.states.map((s) => s.slot)] : [slot]);
    for (const v of p.vars) if ([...v.deps].some((d) => runs.has(d))) runs.add(v.slot);
    // A flow that nobody plays works out its phase from the formulas too
    out.along = kind === "time" && p.states.some((s) => s.live) ? p.vars : p.vars.filter((v) => runs.has(v.slot) && read.has(v.slot));
    const slow = [...p.runs.values()].flatMap((r) => (r.slow && deps.has(r.slow.slot) ? [r.slow.slot] : []));
    if (slow.length && kind === "param") issues.push({ level: "error", path: `${path}.over`, message: "Grains cannot be solved again for each point of a chart over a parameter", hint: "Let the chart run over t, and let the reader move the slider" });
    const goes = [...told].filter((d) => moving.has(d));
    // A slow run fills its curves in as more of it is known
    if (goes.length || slow.length) out.lively = true;
    if (kind === "time" || kind === "param") out.deps = [...inputs, ...goes, ...slow];
    else out.deps = [...new Set([...deps, ...told])].filter((d) => d !== slot && (moving.has(d) || inputs.has(d) || slow.includes(d) || p.vars.some((v) => v.slot === d)));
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
    if (top.polar) issues.push({ level: "error", path, message: `"${c.under}" is a round chart and shares no axis`, hint: "Leave `under` out" });
    else if (top.name !== c.name) issues.push({ level: "error", path, message: `"${c.under}" runs over ${top.name} and this plot over ${c.name}, so they cannot share an axis`, hint: "Give both the same `over`" });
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
  points: { id: string; x: number; y: number; label: Name; side?: Side }[];
  /** What else stands at each sample of a curve: the other end, the ends of error bars, and boxes */
  more: (More | undefined)[];
  /** The second vertical axis */
  y2?: [number, number];
  now: { x: number; /** The place of the marker on each curve */ xs: number[]; y: number[] } | null;
};

export type More = {
  to?: Float64Array;
  /** Lower and upper end, as values */
  err?: [Float64Array, Float64Array]; errX?: [Float64Array, Float64Array];
  /** Whisker, quartile, median, quartile, whisker of each box, and what lies outside */
  box?: { five: Float64Array; out: number[] }[];
};

const N = 240;
/** Stems and bars where nothing says how many */
const FEW = 24;
const single = (s: CSeries) => s.as !== "line";
const copyInto = (into: Env, from: Env) => {
  into.set(from);
  into.fields = from.fields;
  into.lists = from.lists;
  into.reach = from.reach;
  into.soon = from.soon;
  into.flat = from.flat;
};
/** Works out the curves of a plot, and where the marker is now. */
export function samplePlot(c: CPlot, sim: Sim, scratch: Env, n = N): Omit<Curves, "now"> {
  sim.ready();
  const { e, p } = sim;
  copyInto(scratch, e);
  const t = e[p.t];
  const [from, b] = [c.from(e), c.to(e)];
  // An axis in powers of ten has no zero
  const even = c.log.x && (c.raw.x === undefined || !!c.polar);
  const a = even && !(from > 0) ? b * 1e-4 : from;
  const { whole } = c;
  const said = c.steps && Math.max(1, Math.min(2000, Math.round(c.steps(e)) || 1));
  const lone = c.y.some(single);
  // A parameter that runs changes the solution of the equations too, so they are solved again
  const other = c.solve ? sweep(sim) : null;
  const xss: Float64Array[] = [];
  const ys: Float64Array[] = [];
  const more: (More | undefined)[] = c.y.map((s) => (s.to || s.err || s.errX || s.sample ? {} : undefined));
  const limits = c.y.map((s) => s.between && ([s.between[0](e), s.between[1](e)] as const));
  let main: { xs: Float64Array; run: Float64Array } | undefined;
  const pass = (n: number, at: (i: number) => number, of: (s: CSeries) => boolean) => {
    const run = new Float64Array(n + 1);
    const xs = new Float64Array(n + 1);
    c.y.forEach((s, k) => {
      if (!of(s)) return;
      ys[k] = new Float64Array(n + 1);
      xss[k] = s.x ? new Float64Array(n + 1) : xs;
      const m = more[k];
      if (!m) return;
      const two = (): [Float64Array, Float64Array] => [new Float64Array(n + 1), new Float64Array(n + 1)];
      if (s.to) m.to = new Float64Array(n + 1);
      if (s.err) m.err = two();
      if (s.errX) m.errX = two();
      if (s.sample) m.box = [];
    });
    for (let i = 0; i <= n; i++) {
      const v = (run[i] = at(i));
      let q = scratch;
      if (c.kind === "time") sim.fill(scratch, v, c.along);
      else if (other) {
        other.set(c.name, v);
        q = other.at(t);
      } else {
        scratch[c.slot] = v;
        if (c.kind === "param") for (const w of c.along) scratch[w.slot] = w.f(scratch);
      }
      xs[i] = c.x(q);
      for (let k = 0; k < c.y.length; k++) {
        const s = c.y[k];
        if (!of(s)) continue;
        const [lim, m] = [limits[k], more[k]];
        const x = s.x ? (xss[k][i] = s.x(q)) : xs[i];
        // A little over the edge is still on it
        const y = lim && !(v >= lim[0] - 1e-9 * Math.abs(b - a) && v <= lim[1] + 1e-9 * Math.abs(b - a)) ? NaN : s.sample ? 0 : s.f(q);
        ys[k][i] = y;
        if (!m) continue;
        if (m.to) m.to[i] = s.to!(q);
        if (m.err) [m.err[0][i], m.err[1][i]] = [y - Math.abs(s.err![0](q)), y + Math.abs(s.err![1](q))];
        if (m.errX) [m.errX[0][i], m.errX[1][i]] = [x - Math.abs(s.errX![0](q)), x + Math.abs(s.errX![1](q))];
        if (m.box) {
          const { slot, count } = s.sample!;
          const all: number[] = [];
          const many = y === y ? Math.min(1000, Math.round(count(q))) : 0;
          for (let w = 0; w < many; w++) {
            q[slot] = w;
            all.push(s.f(q));
          }
          m.box[i] = fiveOf(all);
          ys[k][i] = m.box[i].five[2];
        }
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
  const own = (s: CSeries) => !single(s) && !!s.between;
  const curve = (s: CSeries) => !single(s) && !s.between;
  if (whole) steps(whole.from + Math.ceil((a - whole.from) / whole.step - 1e-9) * whole.step, whole.step, n, all);
  else {
    const m = said && !lone ? said : n;
    if (c.y.some(curve) || !lone) pass(m, even ? (i) => a * (b / a) ** (i / m) : (i) => a + ((b - a) * i) / m, curve);
    // A piece of a curve begins and ends exactly at its limits
    c.y.forEach((s, k) => {
      if (!own(s)) return;
      const [lo, hi] = [Math.max(a, Math.min(limits[k]![0], b)), Math.min(b, Math.max(limits[k]![1], a))];
      pass(m, !(hi > lo) ? () => NaN : even ? (i) => (i === m ? hi : lo * (hi / lo) ** (i / m)) : (i) => (i === m ? hi : lo + ((hi - lo) * i) / m), (q) => q === s);
    });
    if (lone) {
      const step = c.kind === "param" ? p.doc.params?.[c.name]?.step : c.kind === "local" ? 1 : undefined;
      if (said) pass(said, (i) => a + ((b - a) * i) / said, single);
      else if (step && (b - a) / step >= 1 && (b - a) / step <= 400) steps(Math.ceil(a / step - 1e-9) * step, step, 400, single);
      else pass(FEW, (i) => a + ((b - a) * i) / FEW, single);
    }
  }
  const { xs, run } = main!;
  const points = c.points.map((q) => ({ id: q.id, x: q.x(e), y: q.y(e), label: Object.fromEntries(Object.entries(q.label).map(([l, ps]) => [l, hold(ps, e)])), side: q.side(e) }));
  const good = (v: number, log: boolean) => Number.isFinite(v) && (!log || v > 0);
  const y2 = c.right && (c.right.range ? ([c.right.range[0](e), c.right.range[1](e)] as [number, number]) : reach(c, ys, more, true, c.right.log));
  let [lo, hi] = [Infinity, -Infinity];
  if (c.range) [lo, hi] = [c.range[0](e), c.range[1](e)];
  else [lo, hi] = reach(c, ys, more, false, c.log.y, points.map((q) => q.y));
  // The name of a point at the top needs room above it, and one that has to stand below needs room there
  if (!c.range && !c.polar && hi > lo && (!c.log.y || lo > 0)) for (const q of points) {
    if (Number.isFinite(q.y) && (!c.log.y || q.y > 0) && Object.values(q.label).some((ps) => ps.length) && q.side !== "left" && q.side !== "right") {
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
  for (const m of more) for (const vs of m?.errX ?? []) for (const v of vs) if (good(v, c.log.x)) [x0, x1] = [Math.min(x0, v), Math.max(x1, v)];
  // The first and the last bar have a half that sticks out, and a stem at the edge looks like the axis
  if (!c.log.x) {
    let room = 0;
    c.y.forEach((s, k) => {
      if (s.as === "bars" || s.as === "boxes") room = Math.max(room, 0.5 * Math.max(s.width?.(e) || 0, gapOf(xss[k])));
      else if (s.as === "stems" && c.kind !== "time") room = Math.max(room, (x1 - x0) * 0.03);
    });
    [x0, x1] = [x0 - room, x1 + room];
  }
  if (!Number.isFinite(x0)) [x0, x1] = c.log.x ? [1, 10] : [0, 1];
  if (!(x1 > x0)) [x0, x1] = c.log.x ? [x0 / 2, x0 * 2] : [x0 - 1, x0 + 1];
  return { xs, run, xss, ys, more, y2, points, x: [x0, x1], y: [lo, hi] };
}
/** The values that the curves of one axis reach, with some room, and with everything that stands around them. */
function reach(c: CPlot, ys: readonly Float64Array[], more: readonly (More | undefined)[], right: boolean, log: boolean, extra: readonly number[] = []): [number, number] {
  let [lo, hi] = [Infinity, -Infinity];
  const see = (vs: ArrayLike<number>) => {
    for (let i = 0; i < vs.length; i++) if (Number.isFinite(vs[i]) && (!log || vs[i] > 0)) [lo, hi] = [Math.min(lo, vs[i]), Math.max(hi, vs[i])];
  };
  c.y.forEach((s, k) => {
    if (s.right !== right) return;
    see(ys[k]);
    const m = more[k];
    if (m?.to) see(m.to);
    m?.err?.forEach(see);
    m?.box?.forEach((q) => (see(q.five), see(q.out)));
    if (!log && !s.to && (s.fill || s.as === "stems" || s.as === "bars")) see([0]);
  });
  see(extra);
  // A round chart begins in the middle. What is below zero lies on the other side
  if (c.polar) return [0, Math.max(Math.abs(lo), Math.abs(hi)) || 1];
  if (!Number.isFinite(lo)) return log ? [1, 10] : [0, 1];
  if (log) {
    // What is a million million times smaller says nothing more
    lo = Math.max(lo, hi * 1e-12);
    const pad = Math.max(1.12, (hi / lo) ** 0.05);
    return [lo / pad, hi * pad];
  }
  const pad = (hi - lo) * 0.06 || Math.abs(hi) * 0.1 || 1;
  return [Math.abs(lo) > 1e-12 * Math.max(1, Math.abs(hi)) || lo < 0 ? lo - pad : lo, hi + pad];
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
  const s = new Sim(sim.p, sim.e.soon);
  for (const { name, slot } of sim.p.params) s.set(name, sim.e[slot]);
  return s;
}
const place = (c: CPlot, q: Env) => {
  const x = c.x(q);
  return { x, xs: c.y.map((s) => (s.x ? s.x(q) : x)), y: c.y.map((s) => (s.mark && !(s.between && !(q[c.slot] >= s.between[0](q) && q[c.slot] <= s.between[1](q))) ? s.f(q) : NaN)) };
};
/** The marker: the state of the model right now, on its own curve. */
export function markerOf(c: CPlot, sim: Sim, scratch: Env): Curves["now"] {
  const { e, p } = sim;
  if (c.kind === "local" && !c.now) return null;
  if (c.now && c.solve) {
    const other = sweep(sim);
    other.set(c.name, c.now(e));
    const q = other.at(e[p.t]);
    return place(c, q);
  }
  sim.ready();
  copyInto(scratch, e);
  if (c.now) {
    scratch[c.slot] = c.now(e);
    if (c.kind === "time") sim.fill(scratch, scratch[c.slot], c.along);
    else if (c.kind === "param") for (const w of c.along) scratch[w.slot] = w.f(scratch);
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
