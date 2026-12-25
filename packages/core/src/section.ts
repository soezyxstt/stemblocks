/**
 * Cross-sections: curves of x that are sampled where they bend, and slabs between two of them. Layers,
 * water and the slices of a slope are drawn with these.
 */
import type { Env, Fn } from "./expr.ts";
import * as G from "./geo.ts";
import { clamp, unit, type V3 } from "./math.ts";
import type { CNode } from "./vocab.ts";

/** Evaluates a node formula with local variable x bound (saving and restoring its previous value). */
export function evalX(node: CNode, f: Fn, e: Env, x: number): number {
  const sx = node.scope.slots.get("x");
  if (sx === undefined) return f(e);
  const old = e[sx];
  e[sx] = x;
  const v = f(e);
  e[sx] = old;
  return v;
}

/** Writes the upper and the lower height at x. */
export type Heights = (x: number, out: Float64Array) => void;
export type Samples = { xs: number[]; top: number[]; bot: number[] };
export type Segment = Samples;

const two = new Float64Array(2);
/** Steeper than this from one sample to the next may be a fault */
const STEEP = 3.5;

/** The two sides of a jump between two samples, or null when the curve only is steep there. */
function faultIn(at: Heights, dx: number, x0: number, t0: number, b0: number, x1: number, t1: number, b1: number): number[] | null {
  if (!(Math.max(Math.abs(t1 - t0), Math.abs(b1 - b0)) > Math.max(dx * STEEP, 0.22))) return null;
  let [a, ta, ba, b, tb, bb] = [x0, t0, b0, x1, t1, b1];
  for (let k = 0; k < 7; k++) {
    const mid = (a + b) / 2;
    at(mid, two);
    const [tm, bm] = two;
    const left = Math.max(Math.abs(tm - ta), Math.abs(bm - ba));
    const right = Math.max(Math.abs(tb - tm), Math.abs(bb - bm));
    if (left >= right) [b, tb, bb] = [mid, tm, bm];
    else [a, ta, ba] = [mid, tm, bm];
  }
  return Math.max(Math.abs(tb - ta), Math.abs(bb - ba)) > 0.14 ? [a, ta, ba, b, tb, bb] : null;
}

/**
 * Even steps, and more of them only beside a bend that these cannot show: the crest of a slope, the end
 * of a layer, the point of a cone of depression. A curve without such a bend costs nothing more.
 */
export function sampled(lo: number, hi: number, n: number, at: Heights): Samples {
  const dx = (hi - lo) / n;
  const [xs, top, bot]: number[][] = [[], [], []];
  for (let i = 0; i <= n; i++) {
    const x = lo + dx * i;
    at(x, two);
    xs.push(x);
    top.push(two[0]);
    bot.push(two[1]);
  }
  /** About half a pixel of a picture that shows all of it */
  const tol = (hi - lo) * 0.0008;
  const bends = (i: number) => i > 0 && i < n && (Math.abs(top[i - 1] - 2 * top[i] + top[i + 1]) > 4 * tol || Math.abs(bot[i - 1] - 2 * bot[i] + bot[i + 1]) > 4 * tol);
  let any = false;
  for (let i = 1; i < n && !any; i++) any = bends(i);
  if (!any) return { xs, top, bot };
  const out: Samples = { xs: [xs[0]], top: [top[0]], bot: [bot[0]] };
  const split = (x0: number, t0: number, b0: number, x1: number, t1: number, b1: number, deep: number) => {
    if (deep > 0) {
      const x = (x0 + x1) / 2;
      at(x, two);
      const [t, b] = two;
      if (Math.abs(t - (t0 + t1) / 2) > tol || Math.abs(b - (b0 + b1) / 2) > tol) {
        split(x0, t0, b0, x, t, b, deep - 1);
        split(x, t, b, x1, t1, b1, deep - 1);
        return;
      }
    }
    out.xs.push(x1);
    out.top.push(t1);
    out.bot.push(b1);
  };
  for (let i = 1; i <= n; i++) {
    const deep = (bends(i - 1) || bends(i)) && !faultIn(at, dx, xs[i - 1], top[i - 1], bot[i - 1], xs[i], top[i], bot[i]) ? 6 : 0;
    split(xs[i - 1], top[i - 1], bot[i - 1], xs[i], top[i], bot[i], deep);
  }
  return out;
}

/**
 * Samples a layer into contiguous segments, splitting cleanly at pinch-outs (zero thickness)
 * and at mathematical discontinuities (faults).
 */
export function sampleSegments(lo: number, hi: number, n: number, at: Heights): Segment[] {
  const dx = (hi - lo) / n;
  const { xs, top, bot } = sampled(lo, hi, n, at);
  const segs: Segment[] = [];
  let cur: Segment | null = null;
  const close = () => {
    if (cur && cur.xs.length >= 2) segs.push(cur);
    cur = null;
  };
  const push = (x: number, t: number, b: number) => {
    if (!cur) cur = { xs: [], top: [], bot: [] };
    cur.xs.push(x);
    cur.top.push(t);
    cur.bot.push(b);
  };
  const eps = 1e-4;
  for (let i = 0; i < xs.length; i++) {
    const thick = top[i] - bot[i];
    if (i > 0) {
      const prevThick = top[i - 1] - bot[i - 1];
      const fault = thick > eps || prevThick > eps ? faultIn(at, dx, xs[i - 1], top[i - 1], bot[i - 1], xs[i], top[i], bot[i]) : null;
      if (fault) {
        const [a, ta, ba, b, tb, bb] = fault;
        if (prevThick > eps) push(a, ta, ba);
        close();
        if (thick > eps) {
          push(b, tb, bb);
          push(xs[i], top[i], bot[i]);
        }
        continue;
      }
      // Pinch-out transitions
      if (prevThick <= eps !== thick <= eps) {
        const f = prevThick <= eps ? -prevThick / (thick - prevThick) : prevThick / (prevThick - thick);
        const x0 = xs[i - 1] + (xs[i] - xs[i - 1]) * clamp(f, 0, 1);
        at(x0, two);
        push(x0, two[0], two[0]);
        if (thick > eps) push(xs[i], top[i], bot[i]);
        else close();
        continue;
      }
    }
    if (thick > eps) push(xs[i], top[i], bot[i]);
  }
  close();
  return segs;
}

/** Builds a clean 3D slab (or flat 2D strip) between top(x) and bot(x) without earcut edge cases. */
export function slabGeo(seg: Segment, depth: number): G.Geo {
  const { xs, top, bot } = seg;
  const m = xs.length;
  const hz = depth / 2;
  const b = new G.Builder();
  const frontTop: number[] = [];
  const frontBot: number[] = [];
  const backTop: number[] = [];
  const backBot: number[] = [];
  for (let i = 0; i < m; i++) {
    frontTop.push(b.add([xs[i], top[i], hz], [0, 0, 1]));
    frontBot.push(b.add([xs[i], bot[i], hz], [0, 0, 1]));
    backTop.push(b.add([xs[i], top[i], -hz], [0, 0, -1]));
    backBot.push(b.add([xs[i], bot[i], -hz], [0, 0, -1]));
  }
  for (let i = 0; i + 1 < m; i++) {
    b.quad(frontBot[i], frontBot[i + 1], frontTop[i + 1], frontTop[i], false);
    b.quad(backBot[i + 1], backBot[i], backTop[i], backTop[i + 1], false);
  }
  // Single clean front/back face polygon for vector & CPU flat painters
  const frontLoop = [...frontBot, ...[...frontTop].reverse()];
  const backLoop = [...backTop, ...[...backBot].reverse()];
  b.faces.push([frontLoop], [backLoop]);

  if (depth > 0.01) {
    // Top ribbon
    const tF: number[] = [];
    const tB: number[] = [];
    const bF: number[] = [];
    const bB: number[] = [];
    for (let i = 0; i < m; i++) {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(m - 1, i + 1);
      const ddx = xs[i1] - xs[i0] || 1;
      const nt = unit([-(top[i1] - top[i0]) / ddx, 1, 0]);
      const nb = unit([(bot[i1] - bot[i0]) / ddx, -1, 0]);
      tF.push(b.add([xs[i], top[i], hz], nt));
      tB.push(b.add([xs[i], top[i], -hz], nt));
      bF.push(b.add([xs[i], bot[i], hz], nb));
      bB.push(b.add([xs[i], bot[i], -hz], nb));
    }
    b.skin([tF, tB], () => true);
    b.skin([bB, bF], () => true);
    // Left and right end caps
    for (const [idx, dir] of [[0, -1], [m - 1, 1]] as const) {
      if (top[idx] - bot[idx] <= 1e-4) continue;
      const n: V3 = [dir, 0, 0];
      const v0 = b.add([xs[idx], bot[idx], -hz], n);
      const v1 = b.add([xs[idx], bot[idx], hz], n);
      const v2 = b.add([xs[idx], top[idx], hz], n);
      const v3 = b.add([xs[idx], top[idx], -hz], n);
      if (dir > 0) b.quad(v1, v0, v3, v2, true);
      else b.quad(v0, v1, v2, v3, true);
    }
  }
  // A flat strip is only a front and a back
  return b.done({ brief: true, solid: depth > 0.01 });
}
