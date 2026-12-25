/**
 * What stands around the values of a chart: shaded regions, error bars, residual lines and boxes. It is
 * worked out here as a few areas, lines and dots, so that the page and the preview draw the same.
 */
import { bars, baseOf, inside, spot, upOf, type Chart } from "./chart.ts";
import type { More } from "./plot.ts";

type P2 = [number, number];
/** `n` is the sample it belongs to. */
export type ChartMark = { n: number } & (
  | { t: "area"; p: P2[]; alpha: number }
  | { t: "line"; p: P2[]; w: number }
  | { t: "dot"; p: P2; r: number; /** Only its edge */ open?: boolean });

/** Box and whiskers. Quartiles lie between two values where they have to, as spreadsheets do it. */
export function fiveOf(values: readonly number[]): NonNullable<More["box"]>[number] {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return { five: new Float64Array(5).fill(NaN), out: [] };
  const at = (q: number) => {
    const k = q * (v.length - 1);
    const i = Math.floor(k);
    return v[i] + ((v[i + 1] ?? v[i]) - v[i]) * (k - i);
  };
  const [a, m, b] = [at(0.25), at(0.5), at(0.75)];
  const [lo, hi] = [a - 1.5 * (b - a), b + 1.5 * (b - a)];
  const near = v.filter((x) => x >= lo && x <= hi);
  // A whisker never ends inside the box
  return { five: Float64Array.of(Math.min(a, near[0]), a, m, b, Math.max(b, near.at(-1)!)), out: v.filter((x) => x < lo || x > hi) };
}

/** Shades a region, in place of a line or behind one. */
export const isBand = (c: Chart, i: number): boolean => c.plot.y[i].as === "line" && (c.plot.y[i].band || !!c.curves.more[i]?.err);
/** The outlines of a shaded region. `most` is the last sample that counts. */
export function bandOf(c: Chart, i: number, most = Infinity): P2[][] {
  const m = c.curves.more[i];
  const [xs, ys] = [c.curves.xss[i], c.curves.ys[i]];
  const [a, b] = m?.to ? [ys, m.to] : (m?.err ?? []);
  if (!a || !b) return [];
  const out: P2[][] = [];
  let [up, down]: [P2[], P2[]] = [[], []];
  const close = () => {
    if (up.length > 1) out.push([...up, ...down.reverse()]);
    [up, down] = [[], []];
  };
  const edge = (x: number, v: number): P2 => {
    if (!c.round) return [c.X(x), inside(c, v, i)];
    const [lo, hi] = c.curves.y;
    return c.round.at(x, Math.min(Math.max(v, lo === 0 ? -hi : lo), hi));
  };
  for (let n = 0; n < xs.length && n <= most; n++) {
    const [p, q] = [edge(xs[n], a[n]), edge(xs[n], b[n])];
    if (!Number.isFinite(p[0] + p[1] + q[0] + q[1])) close();
    else {
      up.push(p);
      down.push(q);
    }
  }
  close();
  return out;
}

const CAP = 4;
/** Boxes, error bars and residual lines of one curve, in the order in which they are drawn. */
export function marksOf(c: Chart, i: number, env: Float64Array): ChartMark[] {
  const s = c.plot.y[i];
  const m = c.curves.more[i];
  const out: ChartMark[] = [];
  if (!m || s.as === "line") return out;
  const [xs, ys] = [c.curves.xss[i], c.curves.ys[i]];
  const up = upOf(c, i);
  // Two series of bars stand beside each other, and so do their error bars
  const spread = s.as === "bars" || s.as === "boxes" ? bars(c, i, env) : undefined;
  let k = -1;
  const line = (n: number, ...p: P2[]) => {
    if (p.every((q) => Number.isFinite(q[0] + q[1]))) out.push({ t: "line", n, p, w: 1.5 });
  };
  for (let n = 0; n < xs.length; n++) {
    const real = Number.isFinite(xs[n]) && Number.isFinite(ys[n]);
    if (real) k++;
    if (!real) continue;
    const box = spread?.[k];
    const x = box ? (box[0] + box[2]) / 2 : c.X(xs[n]);
    if (m.to && s.as === "dots") {
      if (c.round) line(n, spot(c, xs[n], ys[n]), spot(c, xs[n], m.to[n]));
      else line(n, [x, inside(c, ys[n], i)], [x, inside(c, m.to[n], i)]);
    }
    const bar = (lo: number, hi: number) => {
      if (c.round) return line(n, spot(c, xs[n], lo), spot(c, xs[n], hi));
      const [a, b] = [inside(c, lo, i), inside(c, hi, i)];
      line(n, [x, a], [x, b]);
      // Where it is cut by the edge of the chart it has no end
      if (up(lo) <= c.b + 0.5) line(n, [x - CAP, a], [x + CAP, a]);
      if (up(hi) >= c.t - 0.5) line(n, [x - CAP, b], [x + CAP, b]);
    };
    if (m.err) bar(m.err[0][n], m.err[1][n]);
    if (m.errX) {
      const y = inside(c, ys[n], i);
      const [a, b] = [m.errX[0][n], m.errX[1][n]].map((v) => Math.min(Math.max(c.X(v), c.l), c.r));
      line(n, [a, y], [b, y]);
      line(n, [a, y - CAP], [a, y + CAP]);
      line(n, [b, y - CAP], [b, y + CAP]);
    }
    if (m.box?.[n] && box) {
      const { five, out: far } = m.box[n];
      const [w0, q1, q2, q3, w1] = [...five].map((v) => inside(c, v, i));
      const [a, b] = [Math.max(box[0], x - 26), Math.min(box[2], x + 26)];
      const cap = (b - a) / 4;
      out.push({ t: "area", n, p: [[a, q1], [b, q1], [b, q3], [a, q3]], alpha: 0.2 });
      line(n, [x, w0], [x, q1]);
      line(n, [x, q3], [x, w1]);
      line(n, [x - cap, w0], [x + cap, w0]);
      line(n, [x - cap, w1], [x + cap, w1]);
      line(n, [a, q1], [b, q1], [b, q3], [a, q3], [a, q1]);
      out.push({ t: "line", n, p: [[a, q2], [b, q2]], w: 3 });
      for (const v of far) if (up(v) >= c.t && up(v) <= c.b) out.push({ t: "dot", n, p: [x, up(v)], r: 2.4 });
    }
  }
  return out;
}
/** Where a stem ends, with its foot. What goes on outside the chart is cut at its edge. */
export function stemOf(c: Chart, i: number, n: number): { foot: P2; tip: P2 } {
  const [x, v, to] = [c.curves.xss[i][n], c.curves.ys[i][n], c.curves.more[i]?.to?.[n]];
  if (c.round) {
    const [lo, hi] = c.curves.y;
    const at = (w: number) => c.round!.at(x, Math.min(Math.max(w, lo === 0 ? -hi : lo), hi));
    return { foot: to === undefined ? [c.round.cx, c.round.cy] : at(to), tip: at(v) };
  }
  const px = c.X(x);
  return { foot: [px, to === undefined ? baseOf(c, i) : inside(c, to, i)], tip: [px, inside(c, v, i)] };
}
