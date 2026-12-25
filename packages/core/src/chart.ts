/**
 * Where everything in a chart stands: axes, numbers, curves and names, in pixels. The page and the
 * preview both draw what is worked out here, so they cannot disagree.
 */
import { infoOf } from "./block.ts";
import type { Env } from "./expr.ts";
import type { StemDoc, Text } from "./types.ts";
import { lap, spokes, type Round } from "./polar.ts";
import { gapOf, ticks, ticksAcross, ticksLog, type CPlot, type Curves, type Name, type Way } from "./plot.ts";
import { changeOf, type Gap } from "./shown.ts";
import type { Side } from "./side.ts";
import { through } from "./math.ts";
import { fmt, plain, plainMaths, rawPick, unitText } from "./text.ts";

type P2 = [number, number];
type Box = [x0: number, y0: number, x1: number, y1: number];
export type Tick = { v: number; at: number; s: string; end?: boolean };
export type PointName = { id: string; x: number; y: number; s: string; side: Side; tx: number; ty: number; anchor: "start" | "middle" | "end" };
export type Chart = {
  plot: CPlot; curves: Omit<Curves, "now">;
  w: number; h: number;
  /** The field of the chart */
  l: number; r: number; t: number; b: number;
  X: (v: number) => number; Y: (v: number) => number;
  /** From a place back to a value of the x axis */
  xAt: (px: number) => number;
  xt: Tick[]; yt: Tick[];
  /** Short marks between the powers of ten */
  small: { x: number[]; y: number[] };
  xName: string; /** Raw x-axis name before `$...$` is flattened, when it contains maths */ xNameRaw?: string; yName: string;
  /** Where areas, stems and bars begin */
  base: number;
  points: PointName[];
  /** The second axis, on the right */
  y2?: { Y: (v: number) => number; ticks: Tick[]; name: string; base: number };
  /** A round chart */
  round?: Round;
};
/** The place of a value on the axis of its curve. Without a curve it is the axis on the left. */
export const upOf = (c: Chart, i?: number): ((v: number) => number) => (c.y2 && i !== undefined && c.plot.y[i].right ? c.y2.Y : c.Y);
/** Where an area, a stem or a bar of this curve begins. */
export const baseOf = (c: Chart, i: number): number => (c.y2 && c.plot.y[i].right ? c.y2.base : c.base);
/** A point of a chart in pixels, or NaN when it lies outside. */
export const spot = (c: Chart, x: number, y: number, i?: number): P2 => (c.round ? c.round.at(x, y) : [c.X(x), seen(c, y, i)]);
/** What the marker is at when a hand is there: the running variable at a place of the chart. */
export const under = (c: Chart, px: number, py: number, near: number): number => (c.round ? c.round.angle(px, py, near) : c.xAt(px));
/** `sides` remembers the side each name had, so that it does not jump */
export type Sheet = { plot: CPlot; curves: Omit<Curves, "now">; sides?: Map<string, Side> };
export type Measure = (s: string, size: number, bold?: boolean) => number;

/** About as wide as the letters of most fonts. */
export const about: Measure = (s, size, bold = false) => {
  let w = 0;
  for (const ch of s) w += /[.,:;'|il\u202f ]/.test(ch) ? 0.3 : /[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]/.test(ch) ? 0.4 : /[A-ZMWmw−×]/.test(ch) ? 0.72 : 0.57;
  return w * size * (bold ? 1.07 : 1);
};
export const SMALL = 12.5;
export const BOLD = 13;
const PAD = { l: 44, r: 10, t: 8, b: 24 };
const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const power = (p: number) => `10${[...String(p)].map((c) => (c === "-" ? "⁻" : SUP[+c])).join("")}`;

/** The numbers of an axis, and the power of ten that they have in common. */
function numbers(all: readonly number[], log: boolean, locale: string): { s: string[]; p: number } {
  const top = Math.max(0, ...all.map(Math.abs));
  if (log) {
    const far = all.some((v) => v && (Math.abs(v) >= 1e5 || Math.abs(v) < 1e-3));
    return { p: 0, s: all.map((v) => (far && Math.abs(Math.log10(v) - Math.round(Math.log10(v))) < 1e-9 ? power(Math.round(Math.log10(v))) : far ? fmt(v, 1, locale) : v.toLocaleString(locale, { maximumFractionDigits: 6 }))) };
  }
  const p = top >= 1e5 || (top > 0 && top < 1e-3) ? Math.floor(Math.log10(top * 1.0000001)) : 0;
  const k = 10 ** p;
  const step = Math.abs((all[1] ?? k) - (all[0] ?? 0)) / k || 1;
  const digits = Math.max(0, Math.min(6, 1 - Math.floor(Math.log10(step))));
  return { p, s: all.map((v) => (v / k).toLocaleString(locale, { maximumFractionDigits: digits }).replace("-", "−")) };
}
/** "Pressure (10⁵ Pa)" */
const named = (name: string, unit: string | undefined, p: number) => {
  const u = [p ? power(p) : "", unit && unit !== "1" ? unitText(unit) : ""].filter(Boolean).join(" ");
  return u ? `${name}${name ? " " : ""}(${u})` : name;
};

/**
 * Before the answer a chart over time shows only the past, and its scale must not tell the rest. So it
 * ends at a round number, well above what will come, and goes to both sides as soon as the run does.
 */
export function open(c: CPlot, q: Omit<Curves, "now">): Omit<Curves, "now"> {
  const wide = ([lo, hi]: [number, number], values: readonly ArrayLike<number>[], log: boolean): [number, number] => {
    let [a, b] = [Infinity, -Infinity];
    for (const vs of values) for (let i = 0; i < vs.length; i++) if (Number.isFinite(vs[i])) [a, b] = [Math.min(a, vs[i]), Math.max(b, vs[i])];
    if (!(b >= a)) return [lo, hi];
    if (log) return [10 ** Math.floor(Math.log10(lo) - 0.3), 10 ** Math.ceil(Math.log10(hi) + 0.3)];
    const round = (v: number) => {
      const p = 10 ** Math.floor(Math.log10(v));
      return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((k) => k * p >= v * 0.9999)! * p;
    };
    const top = Math.max(Math.abs(a), Math.abs(b));
    if (!top) return [-1, 1];
    // Far from zero, as a temperature in kelvin: round numbers around it, with room for as much again
    if (a * b > 0 && b - a < 0.3 * top) {
      const s = round(Math.max(b - a, top * 1e-3));
      return [Math.floor((a - s / 2) / s) * s, Math.ceil((b + s / 2) / s) * s];
    }
    const m = round(top * 1.2);
    return a < -1e-6 * top ? (b > 1e-6 * top ? [-m, m] : [-m, 0]) : [0, m];
  };
  if (c.kind !== "time") return q;
  const free = c.raw.x !== undefined || (c.y.length > 0 && c.y.every((s) => s.x));
  const of = (right: boolean) => q.ys.filter((_, i) => c.y[i].right === right);
  if (c.polar) return { ...q, y: c.range ? q.y : [0, q.y[1] * 1.6] };
  return { ...q, y2: !q.y2 || c.right?.range ? q.y2 : wide(q.y2, of(true), !!c.right?.log), y: c.range ? q.y : wide(q.y, [...of(false), q.points.map((p) => p.y)], c.log.y), x: free ? wide(q.x, q.xss, c.log.x) : q.x };
}

/** Only whole numbers stand along the x axis. Bars that stand a little beside theirs still count from 1 to 2 */
const counted = ({ plot, curves }: Sheet) => {
  const whole = (xs: Float64Array) => xs.every((v) => !(v % 1));
  return curves.xss.every(whole) || (plot.raw.x === undefined && plot.y.every((s, k) => s.as === "bars" && curves.xss[k].every((v, i) => Math.abs(v - curves.run[i]) < 0.5)) && whole(curves.run));
};
/** One number alone gives no scale. */
const few = (lo: number, hi: number) => [3, 4, 5, 6].map((n) => ticks(lo, hi, n)).find((at) => at.length > 1) ?? ticks(lo, hi, 3);

export type ChartLook = { doc: StemDoc; locale: string; measure?: Measure; /** The values of the running block, which know the units that the reader chose */ env?: Env };
/** The unit of an axis on the screen. Curves stay as they are, and only the round numbers beside them are worked out in this unit. */
type Scale = { to: (v: number) => number; from: (v: number) => number; unit?: string };
const plainScale = (unit?: string): Scale => ({ to: (v) => v, from: (v) => v, unit });
function scaleOf(unit: string | undefined, gap: Gap, log: boolean, env: Env | undefined): Scale {
  const c = changeOf({ unit, gap }, env);
  // Powers of ten need a zero that stays where it is
  return !c || (log && c.b) ? plainScale(unit) : { to: (v) => v * c.k + c.b, from: (v) => (v - c.b) / c.k, unit: c.unit };
}
const gaps = (c: CPlot, right: boolean): Gap => {
  const all = c.y.filter((s) => s.right === right);
  return all.some((s) => s.gap === "unsure") ? "unsure" : all.length > 0 && all.every((s) => s.gap);
};
/** Lays out charts that share an x axis, from the top down. Most often it is one. */
export function layout(all: readonly Sheet[], w: number, o: ChartLook): Chart[] {
  const { locale, measure = about } = o;
  if (all[0].plot.polar) return all.map((q) => ring(q, w, o));
  const symTex = (n: string) => infoOf(o.doc, n)?.tex;
  const text = (t: Text | undefined) => plainMaths(rawPick(t, locale), symTex);
  const log = all[0].plot.log.x;
  const sx = scaleOf(all[0].plot.xUnit, false, log, o.env);
  const x: [number, number] = [Math.min(...all.map((q) => q.curves.x[0])), Math.max(...all.map((q) => q.curves.x[1]))];
  const rows = all.map(({ plot, curves, sides }, i) => {
    const last = i === all.length - 1;
    const round = (s: Scale, ends: readonly [number, number], log: boolean) => {
      const [lo, hi] = [s.to(ends[0]), s.to(ends[1])];
      return log ? ticksLog(lo, hi, Math.max(3, Math.round(plot.high / 50))) : few(lo, hi);
    };
    const sy = scaleOf(plot.yUnit, gaps(plot, false), plot.log.y, o.env);
    const yShown = round(sy, curves.y, plot.log.y);
    const yAt = yShown.map(sy.from);
    const n = numbers(yShown, plot.log.y, locale);
    // Its name is only written where it says more than the title and the name of the curve
    const said = text(plot.raw.yLabel);
    const known = [text(plot.raw.title), ...(plot.y.length === 1 ? [text(plot.y[0].label)] : [])].map((s) => s.toLowerCase());
    const name = known.includes(said.toLowerCase()) ? "" : said;
    const yName = name || n.p ? named(name, name || plot.y.length === 1 || plot.raw.yUnit ? sy.unit : undefined, n.p) : "";
    const { right } = plot;
    const s2 = scaleOf(right?.unit, gaps(plot, true), !!right?.log, o.env);
    const shown2 = !right || !curves.y2 ? [] : round(s2, curves.y2, right.log);
    const at2 = shown2.map(s2.from);
    const n2 = numbers(shown2, !!right?.log, locale);
    const name2 = right ? named(text(plot.raw.right?.label), s2.unit, n2.p) : "";
    return { plot, curves, sides, last, sy, yAt, n, yName, at2, n2, name2, need2: right ? Math.max(0, ...n2.s.map((s) => measure(s, SMALL))) + 12 : 0, need: Math.max(0, ...n.s.map((s) => measure(s, SMALL))) + 12 };
  });
  const l = Math.round(Math.min(w * 0.4, Math.max(PAD.l, ...rows.map((q) => q.need))));
  const r = w - Math.round(Math.min(w * 0.3, Math.max(PAD.r, ...rows.map((q) => q.need2))));
  const flat = Math.log10;
  const xr: [number, number] = log ? [flat(x[0]), flat(x[1])] : x;
  const X = (v: number) => l + (((log ? (v > 0 ? flat(v) : NaN) : v) - xr[0]) / (xr[1] - xr[0])) * (r - l);
  const xAt = (px: number) => {
    const v = xr[0] + ((px - l) / (r - l)) * (xr[1] - xr[0]);
    return log ? 10 ** v : v;
  };
  // A power of ten in the name leaves short numbers, and room for more of them
  const u: [number, number] = [sx.to(x[0]), sx.to(x[1])];
  const far = Math.max(Math.abs(u[0]), Math.abs(u[1]));
  const k = !log && (far >= 1e5 || far < 1e-3) ? 10 ** Math.floor(flat(far)) : 1;
  const tags = tagged(all[0], x, X, locale, measure);
  const xShown = log ? ticksLog(...u, w < 300 ? 4 : 6) : k === 1 ? ticksAcross(...u, w, all.every(counted)) : ticksAcross(u[0] / k, u[1] / k, w).map((v) => v * k);
  const xAll = tags ? tags.map((q) => q.v) : xShown.map(sx.from);
  const xn = tags ? { p: 0, s: tags.map((q) => q.s) } : numbers(xShown, log, locale);
  return rows.map(({ plot, curves, sides, last, sy, yAt, n, yName, at2, n2, name2 }) => {
    const { raw } = plot;
    const t = PAD.t + (yName || name2 ? 16 : 0);
    const under = last ? PAD.b : 8;
    const h = raw.equal ? Math.min(300, (r - l) * ((curves.y[1] - curves.y[0]) / (x[1] - x[0])) + t + under) : plot.high + t - PAD.t - (PAD.b - under);
    const b = h - under;
    const yr: [number, number] = plot.log.y ? [flat(curves.y[0]), flat(curves.y[1])] : curves.y;
    const Y = (v: number) => b - (((plot.log.y ? (v > 0 ? flat(v) : NaN) : v) - yr[0]) / (yr[1] - yr[0])) * (b - t);
    const own = infoOf(o.doc, raw.x === undefined ? plot.name : String(raw.x));
    const minor = (from: number, to: number, on: boolean, s: Scale, at: (v: number) => number) => {
      const out: number[] = [];
      const [lo, hi] = [s.to(from), s.to(to)];
      if (on && hi / lo < 1e5) for (let d = Math.floor(flat(lo)); d <= flat(hi); d++) for (let m = 2; m < 10; m++) if (m * 10 ** d > lo && m * 10 ** d < hi) out.push(at(s.from(m * 10 ** d)));
      return out;
    };
    const base = plot.log.y ? b : Y(Math.min(Math.max(0, curves.y[0]), curves.y[1]));
    let y2: Chart["y2"];
    if (curves.y2 && plot.right) {
      const { log } = plot.right;
      const [lo, hi] = log ? [flat(curves.y2[0]), flat(curves.y2[1])] : curves.y2;
      const Y2 = (v: number) => b - (((log ? (v > 0 ? flat(v) : NaN) : v) - lo) / (hi - lo)) * (b - t);
      y2 = { Y: Y2, ticks: at2.map((v, i) => ({ v, at: Y2(v), s: n2.s[i] })), name: name2, base: log ? b : Y2(Math.min(Math.max(0, curves.y2[0]), curves.y2[1])) };
    }
    const rawX = last ? (rawPick(raw.xLabel, locale) || rawPick(own?.label, locale)) : "";
    const xName = last ? named(plainMaths(rawX, symTex), sx.unit, xn.p) : "";
    const xNameRaw = rawX.includes("$") ? named(rawX, sx.unit, xn.p) : undefined;
    const chart: Chart = {
      plot, curves, w, h, l, r, t, b, X, Y, xAt, base,
      xt: last ? xAll.map((v, i) => ({ v, at: X(v), s: xn.s[i], end: !tags && X(v) > w - 22 && X(v) > r - 12 })) : xAll.map((v) => ({ v, at: X(v), s: "" })),
      yt: yAt.map((v, i) => ({ v, at: Y(v), s: n.s[i] })),
      small: { x: minor(...x, log, sx, X), y: minor(...curves.y, plot.log.y, sy, Y) },
      xName, ...(xNameRaw && { xNameRaw }), yName,
      points: [], y2,
    };
    chart.points = place(chart, o, sides);
    return chart;
  });
}

/** A round chart: the angle goes around, and the value is the distance from the middle. */
function ring({ plot, curves, sides }: Sheet, w: number, o: ChartLook): Chart {
  const { locale, measure = about } = o;
  const polar = plot.polar!;
  // Without a range the rim is a round number
  const s = scaleOf(plot.yUnit, gaps(plot, false), true, o.env);
  const ends: [number, number] = [s.to(curves.y[0]), s.to(curves.y[1])];
  const said = ticks(...ends, 3);
  const step = said.length > 1 ? said[1] - said[0] : ends[1] - ends[0];
  const out: [number, number] = plot.range ? ends : [ends[0], Math.ceil(ends[1] / step - 1e-6) * step];
  const shown = plot.range ? few(...out) : Array.from({ length: Math.round(out[1] / step) + 1 }, (_, i) => i * step);
  const n = numbers(shown, false, locale);
  const at = shown.map(s.from);
  const rim: [number, number] = [s.from(out[0]), s.from(out[1])];
  const name = plainMaths(rawPick(plot.raw.yLabel, locale), (q) => infoOf(o.doc, q)?.tex);
  const yName = name || n.p ? named(name, s.unit, n.p) : "";
  const t = yName ? 18 : 2;
  const side = polar.angles === "none" ? 6 : Math.ceil(measure(polar.angles === "degrees" ? "180°" : "3π/2", SMALL)) + 9;
  const R = Math.max(30, Math.min(plot.high / 2 - 18, w / 2 - side));
  const [cx, cy, lip] = [w / 2, t + R + (polar.angles === "none" ? 6 : 18), polar.angles === "none" ? 6 : 18];
  const h = cy + R + lip;
  const round = spokes(polar, cx, cy, R, rim, at.map((v, i) => ({ v, s: n.s[i] })));
  const chart: Chart = {
    plot, curves: { ...curves, y: rim }, w, h, l: cx - R, r: cx + R, t: cy - R, b: cy + R, round, base: cy,
    X: (v) => round.at(v, rim[1])[0], Y: (v) => round.at(0, v)[1], xAt: () => NaN, xt: [], yt: [], small: { x: [], y: [] }, xName: "", yName, points: [],
  };
  round.write(plot.y.flatMap((_, i) => stretches(chart, i).map((q) => q.p)), (s) => measure(s, SMALL));
  chart.points = place(chart, o, sides);
  return chart;
}
/** Names in place of whole numbers. One that has no room is cut, never written over the next. */
function tagged({ plot, curves }: Sheet, x: [number, number], X: (v: number) => number, locale: string, measure: Measure): { v: number; s: string }[] | undefined {
  const { names } = plot.raw;
  if (!names?.length) return undefined;
  const first = Math.round(plot.whole ? curves.xs[0] : Math.min(...curves.xss.map((q) => q[0]).filter(Number.isFinite)));
  const room = X(first + 1) - X(first) - 8;
  return names.flatMap((q, i) => {
    let s = plainMaths(rawPick(q, locale));
    if (measure(s, SMALL) > room) {
      while (s.length > 1 && measure(`${s}…`, SMALL) > room) s = s.slice(0, -1);
      s = `${s.trimEnd()}…`;
    }
    return first + i >= x[0] - 1e-9 && first + i <= x[1] + 1e-9 ? [{ v: first + i, s }] : [];
  });
}

/** A value kept inside the field: where an area, a bar or a stem that goes on is cut. */
export const inside = (c: Chart, v: number, i?: number): number => Math.min(Math.max(upOf(c, i)(v), c.t), c.b);
/** The place of a value, or NaN when it lies outside a fixed range. A dot at the edge would be a lie. */
export function seen(c: Chart, v: number, i?: number): number {
  const y = upOf(c, i)(v);
  return y >= c.t - 0.5 && y <= c.b + 0.5 ? y : NaN;
}
/** A piece of a curve in pixels. `at` is the sample each point belongs to; between two samples it is no whole number. */
export type Stretch = { p: P2[]; at: number[] };
/**
 * A curve as it is drawn. A value that does not exist leaves a gap. Where the curve leaves a fixed range it
 * ends exactly on the edge, and starts again where it comes back.
 */
export const stretches = (c: Chart, i: number): Stretch[] => trace(c, i, true);
/** The same for an area, which goes along the edge while the curve is outside. */
export const edges = (c: Chart, i: number): Stretch[] => trace(c, i, false);
function trace(c: Chart, i: number, cut: boolean): Stretch[] {
  const [xs, ys] = [c.curves.xss[i], c.curves.ys[i]];
  if (c.round) return lap(c.round, xs, ys);
  const { t, b } = c;
  const Y = upOf(c, i);
  const out: Stretch[] = [];
  let run: Stretch | null = null;
  const add = (x: number, y: number, at: number) => {
    if (!run) out.push((run = { p: [], at: [] }));
    run.p.push([x, y]);
    run.at.push(at);
  };
  const zone = (y: number) => (y < t - 1e-6 ? -1 : y > b + 1e-6 ? 1 : 0);
  let [px, py, was, on] = [0, 0, 0, false];
  for (let n = 0; n < ys.length; n++) {
    const [x, y] = [c.X(xs[n]), Y(ys[n])];
    if (!Number.isFinite(x + y)) {
      run = null;
      on = false;
      continue;
    }
    const now = zone(y);
    if (on && now !== was) {
      // Both edges when it goes right through the field
      const cross = (edge: number) => {
        const s = (edge - py) / (y - py);
        add(px + (x - px) * s, edge, n - 1 + s);
      };
      if (was) cross(was < 0 ? t : b);
      if (now) cross(now < 0 ? t : b);
      if (now && cut) run = null;
    }
    if (!now) add(x, y, n);
    else if (!cut) add(x, now < 0 ? t : b, n);
    [px, py, was, on] = [x, y, now, true];
  }
  return out;
}

/** The bars of one series: left, right, top and bottom of each. For a box plot these are the places of the medians. */
export function bars(c: Chart, k: number, env: Float64Array): Box[] {
  const { plot, curves } = c;
  const group = plot.y.flatMap((s, i) => (s.as === "bars" || s.as === "boxes" ? [i] : []));
  const xs = curves.xss[k];
  const s = plot.y[k];
  const width = s.width?.(env);
  const all = width ?? gapOf(xs) * 0.8;
  // Several series stand beside each other. A width of their own puts them where they are
  const [part, off] = width === undefined ? [all / group.length, group.indexOf(k) * (all / group.length) - all / 2] : [all, -all / 2];
  const out: Box[] = [];
  const log = s.right ? plot.right?.log : plot.log.y;
  const from = curves.more[k]?.to;
  xs.forEach((x, i) => {
    const y = curves.ys[k][i];
    const base = from ? inside(c, from[i], k) : baseOf(c, k);
    if (!Number.isFinite(y) || !Number.isFinite(x)) return;
    const [a, z] = plot.log.x ? [c.X(x) - 5, c.X(x) + 5] : [c.X(x + off), c.X(x + off + part)];
    const top = log && !(y > 0) ? base : inside(c, y, k);
    if (!Number.isFinite(a + base)) return;
    const slim = z - a > 3 ? 0.5 : 0;
    out.push([a + slim, Math.min(top, base), z - slim, Math.max(top, base)]);
  });
  return out;
}
/** The size of a mark in pixels. */
export const sizeOf = (way: Way, width: number | undefined): number => Math.min(40, Math.max(0.25, way === "boxes" ? 2 : width ?? (way === "line" ? 2 : way === "stems" ? 2 : 2.8)));

// ------------------------------------------------------------------ names of points

const SIDES: Side[] = ["top", "right", "left", "bottom"];
/** Where the words start, and the box they fill. Along the diagonal they sit a little closer. */
function stand(x: number, y: number, side: Side, w: number, dx = 0): { tx: number; ty: number; anchor: PointName["anchor"]; box: Box } {
  const [tx, ty, anchor] = side === "left" ? [x - 8, y + 4.5, "end" as const] : side === "right" ? [x + 8, y + 4.5, "start" as const] : [x + dx, y + (side === "top" ? -8 : side === "bottom" ? 17 : 4.5), "middle" as const];
  const left = anchor === "end" ? tx - w : anchor === "start" ? tx : tx - w / 2;
  return { tx, ty, anchor, box: [left, ty - BOLD * 0.8, left + w, ty + BOLD * 0.25] };
}
const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const nameOf = (x: Name, locale: string, env: Env) => plain(x[locale] ?? x[locale.split("-")[0]] ?? x.en ?? Object.values(x)[0] ?? [], env, locale);
/** Its values are held already */
const NOTHING = new Float64Array(0);
function place(c: Chart, { locale, measure = about, env = NOTHING }: ChartLook, sides?: Map<string, Side>): PointName[] {
  const { curves, plot } = c;
  const pts = curves.points.flatMap((q) => {
    const [x, y] = spot(c, q.x, q.y);
    const s = nameOf(q.label, locale, env);
    return Number.isFinite(x + y) && s ? [{ q, x, y, s, w: measure(s, BOLD, true) }] : Number.isFinite(x + y) ? [{ q, x, y, s, w: 0 }] : [];
  });
  if (!pts.length) return [];
  // The curves as short lines in pixels, without the pieces that nobody could tell apart
  const lines: [P2, P2][] = [];
  plot.y.forEach((s, k) => {
    if (s.as === "bars" || s.as === "boxes" || s.band) return;
    if (s.as !== "line") return curves.ys[k].forEach((v, i) => {
      const p: P2 = c.round ? c.round.at(curves.xss[k][i], v) : [c.X(curves.xss[k][i]), inside(c, v, k)];
      if (!Number.isFinite(p[0] + p[1])) return;
      if (s.as === "stems") lines.push([c.round ? [c.round.cx, c.round.cy] : [p[0], baseOf(c, k)], p]);
      lines.push([[p[0] - 4, p[1]], [p[0] + 4, p[1]]]);
    });
    for (const { p: run } of stretches(c, k)) {
      let last = run[0];
      for (const p of run) if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 2.5) {
        lines.push([last, p]);
        last = p;
      }
    }
  });
  const field: Box = c.round ? [1, c.t, c.w - 1, c.b] : [c.l + 2, 1, c.y2 ? c.r : c.w - 1, c.b - 1];
  /** A name moves along until it is inside the chart */
  const keep = (at: ReturnType<typeof stand>) => {
    const [x0, y0, x1, y1] = at.box;
    const dx = x0 < field[0] ? Math.min(field[0] - x0, Math.max(0, field[2] - x1)) : x1 > field[2] ? field[2] - x1 : 0;
    const dy = y0 < field[1] ? field[1] - y0 : y1 > field[3] ? field[3] - y1 : 0;
    return { ...at, tx: at.tx + dx, ty: at.ty + dy, box: [x0 + dx, y0 + dy, x1 + dx, y1 + dy] as Box, moved: Math.abs(dx) + Math.abs(dy) };
  };
  const done: (PointName & { box: Box })[] = [];
  const cost = (at: ReturnType<typeof keep>, x: number, y: number) => {
    let n = at.moved * 0.4;
    const box: Box = [at.box[0] - 2, at.box[1] - 1, at.box[2] + 2, at.box[3] + 1];
    for (const d of done) if (d.s) n += overlap(box, d.box) * 0.6;
    for (const p of pts) n += overlap(box, [p.x - 5, p.y - 5, p.x + 5, p.y + 5]) * (p.x === x && p.y === y ? 1 : 0.6);
    for (const [a, b] of lines) n += through(box, a, b);
    return n;
  };
  // Those with a side of their own come first, so that the others keep off them
  for (const p of [...pts.filter((p) => p.q.side), ...pts.filter((p) => !p.q.side)]) {
    let best = keep(stand(p.x, p.y, p.q.side ?? "top", p.w));
    let side: Side = p.q.side ?? "top";
    if (!p.q.side && p.w) {
      const was = sides?.get(p.q.id);
      let low = Infinity;
      for (const [i, one] of SIDES.entries()) for (const dx of one === "top" || one === "bottom" ? [0, p.w / 2 + 4, -p.w / 2 - 4] : [0]) {
        const at = keep(stand(p.x, p.y, one, p.w, dx));
        const n = cost(at, p.x, p.y) + i * 1.5 + (dx ? 5 : 0) - (was === one ? 8 : 0);
        if (n < low - 1e-6) [low, best, side] = [n, at, one];
      }
      sides?.set(p.q.id, side);
    }
    done.push({ id: p.q.id, x: p.x, y: p.y, s: p.s, side, tx: best.tx, ty: best.ty, anchor: best.anchor, box: best.box });
  }
  return done;
}
