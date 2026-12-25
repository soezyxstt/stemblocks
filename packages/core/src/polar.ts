/** Round charts: where an angle and a distance from the middle stand, the rings, and the numbers on them. */
import { through } from "./math.ts";
import type { Stretch } from "./chart.ts";
import type { CPlot } from "./plot.ts";

type P2 = [number, number];
type Word = { x: number; y: number; s: string; anchor: "start" | "middle" | "end" };
export type Round = {
  cx: number; cy: number; R: number;
  /** A value in pixels, NaN outside the rim */
  at: (angle: number, v: number) => P2;
  /** The angle at a place in pixels, on the turn that lies nearest to another one */
  angle: (px: number, py: number, near: number) => number;
  /** How far the ray at this angle is turned on the screen, in degrees */
  turn: (angle: number) => number;
  /** The radius of each ring */
  rings: number[];
  /** The ends of the lines from the middle to the rim */
  rays: P2[];
  /** Numbers around the rim, and those on the rings */
  rim: Word[]; words: Word[];
  /** Puts the numbers of the rings where the curves leave room */
  write: (curves: readonly (readonly P2[])[], wide: (s: string) => number) => void;
};
const PARTS = ["0", "π/6", "π/3", "π/2", "2π/3", "5π/6", "π", "7π/6", "4π/3", "3π/2", "5π/3", "11π/6"];

export function spokes(p: NonNullable<CPlot["polar"]>, cx: number, cy: number, R: number, [lo, hi]: [number, number], ticks: readonly { v: number; s: string }[]): Round {
  const on = (a: number) => p.zero + p.turn * a;
  const far = (v: number) => ((v - lo) / (hi - lo)) * R;
  const to = (a: number, r: number): P2 => [cx + r * Math.cos(on(a)), cy - r * Math.sin(on(a))];
  const twelve = Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6);
  const round: Round = {
    cx, cy, R,
    at: (a, v) => {
      let r = far(v);
      // Below a middle that is not zero there is nothing. Below zero it is the other side
      if (r < 0 && lo !== 0) r = 0;
      return Math.abs(r) <= R * (1 + 1e-6) ? to(a, r) : [NaN, NaN];
    },
    angle: (px, py, near) => {
      const a = p.turn * (Math.atan2(cy - py, px - cx) - p.zero);
      return a + 2 * Math.PI * Math.round((near - a) / (2 * Math.PI));
    },
    turn: (a) => (-on(a) * 180) / Math.PI,
    rings: ticks.map((q) => far(q.v)).filter((r) => r > 1 && r < R - 0.5),
    rays: twelve.map((a) => to(a, R)),
    rim: p.angles === "none" ? [] : twelve.map((a, i) => {
      const [x, y] = to(a, R + 6);
      const c = Math.cos(on(a));
      const s = Math.sin(on(a));
      return { x, y: y + 4.3 - s * 4.6, s: p.angles === "degrees" ? `${i * 30}°` : PARTS[i], anchor: Math.abs(c) < 0.2 ? "middle" : c > 0 ? "start" : "end" };
    }),
    words: [],
    write: (curves, wide) => {
      const rows = ticks.filter((q) => far(q.v) > R * 0.12 && far(q.v) < R * 1.001);
      const stand = (a: number) => rows.map((q): Word => {
        const r = far(q.v) - 1;
        return { x: cx + r * Math.cos(a), y: cy - r * Math.sin(a) + 4.3, s: q.s, anchor: "middle" };
      });
      let low = Infinity;
      // Between two rays, where no line goes
      for (const deg of [75, 105, 15, 165, 285, 255, 345, 195]) {
        const all = stand((deg * Math.PI) / 180);
        let n = 0;
        for (const w of all) for (const c of curves) for (let k = 1; k < c.length; k++) n += through([w.x - wide(w.s) / 2 - 2, w.y - 11, w.x + wide(w.s) / 2 + 2, w.y + 2], c[k - 1], c[k]);
        if (n < low - 4) {
          low = n;
          round.words = all;
        }
        if (!n) break;
      }
    },
  };
  return round;
}

/** A curve around the middle. Where it leaves the rim it ends on it. */
export function lap(c: Round, xs: Float64Array, ys: Float64Array): Stretch[] {
  const out: Stretch[] = [];
  let run: Stretch | undefined;
  const add = (p: P2, at: number) => {
    if (!run) out.push((run = { p: [], at: [] }));
    run.p.push(p);
    run.at.push(at);
  };
  const inside = (n: number) => Number.isFinite(c.at(xs[n], ys[n])[0]);
  /** The place between two samples where the curve is on the rim */
  const edge = (a: number, b: number) => {
    let [s, z] = [0, 1];
    const p = (q: number) => c.at(xs[a] + (xs[b] - xs[a]) * q, ys[a] + (ys[b] - ys[a]) * q);
    for (let k = 0; k < 30; k++) {
      const m = (s + z) / 2;
      if (Number.isFinite(p(m)[0])) s = m;
      else z = m;
    }
    return { p: p(s), s };
  };
  for (let n = 0; n < ys.length; n++) {
    const [now, was] = [inside(n), n > 0 && inside(n - 1)];
    const real = Number.isFinite(xs[n] + ys[n]);
    if (now && !was && n > 0 && Number.isFinite(xs[n - 1] + ys[n - 1])) {
      const e = edge(n, n - 1);
      add(e.p, n - e.s);
    }
    if (now) add(c.at(xs[n], ys[n]), n);
    else {
      if (was && real) {
        const e = edge(n - 1, n);
        add(e.p, n - 1 + e.s);
      }
      run = undefined;
    }
  }
  return out;
}
