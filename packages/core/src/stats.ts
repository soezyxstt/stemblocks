/**
 * General elements for collections, piles and spring-held fits: `springFit` (a rigid rod or sliding
 * trolley pulled by springs to measured points), `crowd` (discrete items across rooms that can move,
 * colour and sort) and `pile` (falling stacked balls or blocks with a threshold and density curve).
 * Every hot path reuses typed arrays via `home` so 1,000 items draw in well under 1 ms with zero
 * per-frame allocations.
 */
import { compile as compileExpr, Scope, spend, type Ast, type Compiled, type Env, type Fn } from "./expr.ts";
import { expr, f, list, obj, one, req, text, TONES, vec } from "./form.ts";
import * as G from "./geo.ts";
import { materials, onDark, painted, type RGB, type Surface, type Tone } from "./look.ts";
import { along, clamp, compose, ease, mix, mul, type M4, type V3 } from "./math.ts";
import type { StemDoc } from "./types.ts";
import type { CNode, Draw, Props, Vocab, Words, Work } from "./vocab.ts";

const MOST_ITEMS = 2000;
const MOST_POINTS = 200;
const GOLDEN = 2.399963229728653;

const num = (g: Fn | undefined, e: Env, d: number) => {
  const v = g ? g(e) : d;
  return Number.isFinite(v) ? v : d;
};
const pale = (c: RGB, dark: boolean, k: number): RGB => [
  c[0] + ((dark ? 0.04 : 0.94) - c[0]) * k,
  c[1] + ((dark ? 0.04 : 0.94) - c[1]) * k,
  c[2] + ((dark ? 0.04 : 0.94) - c[2]) * k,
];
const words = (p: Props, s: string): Words => {
  const kept: Map<string, Words> = (p.kept ??= new Map());
  let w = kept.get(s);
  if (!w) {
    if (kept.size > 400) kept.clear();
    kept.set(s, (w = { "": [{ t: "text", s }] }));
  }
  return w;
};
const textOf = (t: unknown, locale: string): string => {
  if (typeof t === "string") return t;
  if (t && typeof t === "object") {
    const o = t as Record<string, string>;
    return o[locale] ?? o.en ?? Object.values(o)[0] ?? "";
  }
  return "";
};

// ------------------------------------------------------------------ reusable instanced batch

/** Many copies of one mesh, written directly into reused typed arrays (zero per-frame allocation). */
class Many {
  n = 0;
  m = new Float32Array(16 * 256);
  c = new Float32Array(4 * 256);
  b = new Float32Array(256);
  add(M: M4, x: number, y: number, z: number, sx: number, sy: number, sz: number, col: ArrayLike<number>, alpha: number, edge = 0) {
    if (this.n === this.b.length) {
      const grow = (v: Float32Array) => {
        const o = new Float32Array(v.length * 2);
        o.set(v);
        return o;
      };
      [this.m, this.c, this.b] = [grow(this.m), grow(this.c), grow(this.b)];
    }
    const { m } = this;
    const o = this.n * 16;
    for (let r = 0; r < 3; r++) {
      const a = M[r];
      const b = M[4 + r];
      const d = M[8 + r];
      m[o + r] = a * sx;
      m[o + 4 + r] = b * sy;
      m[o + 8 + r] = d * sz;
      m[o + 12 + r] = a * x + b * y + d * z + M[12 + r];
    }
    m[o + 3] = m[o + 7] = m[o + 11] = 0;
    m[o + 15] = 1;
    const k = this.n * 4;
    this.c[k] = col[0];
    this.c[k + 1] = col[1];
    this.c[k + 2] = col[2];
    this.c[k + 3] = alpha;
    this.b[this.n++] = edge;
  }
}

// ------------------------------------------------------------------ series reader (list, array, or formula of i)

type Series = {
  /** Direct list row fast path when expression is `rowName[i]` */
  row?: { slot: number; n: number };
  /** Explicit JSON list of compiled formulas */
  items?: Fn[];
  /** Formula evaluated with `e[iSlot] = i` */
  fn?: Fn;
  iSlot?: number;
  /** Length hint (e.g. JSON array length or row length) */
  len?: number;
  deps: number[];
};

function compileSeries(raw: unknown, scope: Scope, iSlot: number, inner: Scope, err: (msg: string) => void): Series | null {
  if (raw === undefined) return null;
  if (Array.isArray(raw)) {
    const items: Fn[] = [];
    const deps = new Set<number>();
    for (const x of raw) {
      try {
        const c = compileExpr(x as string | number, scope);
        c.deps.forEach((d) => deps.add(d));
        items.push(c.f);
      } catch {
        items.push(() => NaN);
      }
    }
    return { items, len: items.length, deps: [...deps] };
  }
  let c: Compiled;
  try {
    c = compileExpr(raw as string | number, inner);
  } catch (e) {
    err(e instanceof Error ? e.message : String(e));
    return null;
  }
  const deps = new Set<number>();
  c.deps.forEach((d) => {
    if (d !== iSlot) deps.add(d);
  });
  // Detect `rowName[i]` for zero-overhead Float64Array read
  const ast: Ast = c.ast;
  if (ast.k === "at" && ast.i.k === "sym" && ast.i.name === "i") {
    const row = scope.rows.get(ast.name);
    if (row) return { row: { slot: row.slot, n: row.n }, len: row.n, deps: [...deps] };
  }
  return { fn: c.f, iSlot, deps: [...deps] };
}

function evalSeries(s: Series, e: Env, n: number, out: Float64Array): void {
  if (s.row) {
    const { slot, n: cap } = s.row;
    const lim = Math.min(n, cap);
    for (let i = 0; i < lim; i++) out[i] = e[slot + i];
    for (let i = lim; i < n; i++) out[i] = NaN;
    return;
  }
  if (s.items) {
    const lim = Math.min(n, s.items.length);
    for (let i = 0; i < lim; i++) out[i] = s.items[i](e);
    for (let i = lim; i < n; i++) out[i] = NaN;
    return;
  }
  const fn = s.fn!;
  const slot = s.iSlot!;
  const prev = e[slot];
  for (let i = 0; i < n; i++) {
    e[slot] = i;
    out[i] = fn(e);
  }
  e[slot] = prev;
}

const sameKey = (key: Float64Array, deps: readonly number[], e: Env): boolean => {
  for (let i = 0; i < deps.length; i++) if (!Object.is(key[i], e[deps[i]])) return false;
  return true;
};
const saveKey = (key: Float64Array, deps: readonly number[], e: Env): void => {
  for (let i = 0; i < deps.length; i++) key[i] = e[deps[i]];
};

// ------------------------------------------------------------------ springFit solver

type FitState = {
  n: number;
  xs: Float64Array;
  ys: Float64Array;
  lev: Float64Array;
  resid: Float64Array;
  /** Exact equilibrium (a*, b*) for rod, or (c*, 0) for trolley */
  aStar: number;
  bStar: number;
  /** Current state after `settle` relaxation */
  a: number;
  b: number;
  /** Ghost fit without marked point */
  ghostA: number;
  ghostB: number;
  hasGhost: boolean;
  xMean: number;
  yMean: number;
  sxx: number;
  syy: number;
  sse: number;
  r2: number;
  xLo: number;
  xHi: number;
  yLo: number;
  yHi: number;
  mark: number;
  clamped: boolean;
  clampVal: number;
  hasAnchor: boolean;
  anchorVal: number;
  isRod: boolean;
  isL1: boolean;
};

type FitWork = Work & { deps: Set<number>; eval: (e: Env) => FitState };

/** Exact OLS on (xs, ys), skipping index `skip` if >= 0. */
function ols(xs: Float64Array, ys: Float64Array, n: number, skip: number) {
  let [m, sx, sy] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    if (i === skip) continue;
    const x = xs[i], y = ys[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    sx += x;
    sy += y;
    m++;
  }
  if (!m) return { a: 0, b: 0, xMean: 0, yMean: 0, sxx: 0, syy: 0, m: 0 };
  const [xMean, yMean] = [sx / m, sy / m];
  let [sxx, sxy, syy] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    if (i === skip) continue;
    const x = xs[i], y = ys[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const dx = x - xMean;
    const dy = y - yMean;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  const b = sxx > 1e-18 ? sxy / sxx : 0;
  return { a: yMean - b * xMean, b, xMean, yMean, sxx, syy, m };
}

/** Weighted median of vals[0..m-1] with nonnegative weights w[0..m-1] using scratch arrays. */
function weightedMedian(vals: Float64Array, w: Float64Array, ord: Int32Array, m: number): number {
  if (!m) return 0;
  let total = 0;
  for (let i = 0; i < m; i++) {
    ord[i] = i;
    total += w[i];
  }
  // Insertion sort (m <= 200, zero allocations)
  for (let i = 1; i < m; i++) {
    const key = ord[i];
    const kv = vals[key];
    let j = i - 1;
    while (j >= 0 && vals[ord[j]] > kv) {
      ord[j + 1] = ord[j];
      j--;
    }
    ord[j + 1] = key;
  }
  const half = total * 0.5;
  let acc = 0;
  for (let i = 0; i < m; i++) {
    acc += w[ord[i]];
    if (acc >= half - 1e-12) {
      if (Math.abs(acc - half) < 1e-12 && i + 1 < m) return 0.5 * (vals[ord[i]] + vals[ord[i + 1]]);
      return vals[ord[i]];
    }
  }
  return vals[ord[m - 1]];
}

/** Exact L1 (constant-tension / LAD) line fit via IRLS + coordinate weighted-median polish. */
function fitL1(xs: Float64Array, ys: Float64Array, n: number, skip: number, sVals: Float64Array, sW: Float64Array, sOrd: Int32Array) {
  const base = ols(xs, ys, n, skip);
  let { a, b } = base;
  const eps = 1e-6 * Math.max(1, Math.sqrt(base.syy / Math.max(1, base.m)));
  for (let iter = 0; iter < 28; iter++) {
    let [sw, sx, sy, sxx, sxy] = [0, 0, 0, 0, 0];
    for (let i = 0; i < n; i++) {
      if (i === skip) continue;
      const x = xs[i], y = ys[i];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const w = 1 / Math.max(eps, Math.abs(y - (a + b * x)));
      sw += w;
      sx += w * x;
      sy += w * y;
    }
    if (!(sw > 0)) break;
    const [xm, ym] = [sx / sw, sy / sw];
    for (let i = 0; i < n; i++) {
      if (i === skip) continue;
      const x = xs[i], y = ys[i];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const w = 1 / Math.max(eps, Math.abs(y - (a + b * x)));
      const dx = x - xm;
      sxx += w * dx * dx;
      sxy += w * dx * (y - ym);
    }
    b = sxx > 1e-18 ? sxy / sxx : 0;
    a = ym - b * xm;
  }
  // Exact coordinate median polish
  for (let iter = 0; iter < 4; iter++) {
    let m = 0;
    for (let i = 0; i < n; i++) {
      if (i === skip) continue;
      const x = xs[i], y = ys[i];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      sVals[m] = y - b * x;
      sW[m] = 1;
      m++;
    }
    a = weightedMedian(sVals, sW, sOrd, m);
    m = 0;
    for (let i = 0; i < n; i++) {
      if (i === skip) continue;
      const x = xs[i], y = ys[i];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const dx = x - base.xMean;
      if (Math.abs(dx) < 1e-12) continue;
      sVals[m] = (y - (a + b * base.xMean)) / dx;
      sW[m] = Math.abs(dx);
      m++;
    }
    if (m) {
      const yc = a + b * base.xMean;
      b = weightedMedian(sVals, sW, sOrd, m);
      a = yc - b * base.xMean;
    }
  }
  return { a, b };
}

/** Damped relaxation factor from 0 (at s = 0) toward 1 (as s grows), with optional spring bounce. */
function relax(s: number, bounce: number): number {
  if (!(s > 0)) return 0;
  const k = 2.6;
  const decay = Math.exp(-k * s);
  if (decay < 1e-7) return 1;
  if (!(bounce > 0.005)) return 1 - decay;
  const w = 4.2 + 5 * bounce;
  return 1 - decay * (Math.cos(w * s) + (k / w) * (1 - bounce * 0.7) * Math.sin(w * s));
}

function makeSpringFit(id: string, raw: Props, scope: Scope, compile: (x: unknown, path: string) => Compiled | null, err: (path: string, msg: string) => void): FitWork {
  const path = `nodes.${id}`;
  const inner = new Scope(scope);
  const iSlot = inner.add("i");
  const isRod = raw.mode !== "trolley";
  const isL1 = raw.loss === "l1";
  const xsS = compileSeries(raw.x, scope, iSlot, inner, (m) => err(`${path}.x`, m));
  const ysS = isRod ? compileSeries(raw.y, scope, iSlot, inner, (m) => err(`${path}.y`, m)) : null;
  if (isRod && !ysS) err(path, "`springFit` in rod mode needs `y`");
  const deps = new Set<number>([...(xsS?.deps ?? []), ...(ysS?.deps ?? [])]);
  const staticDepsSet = new Set<number>([...(xsS?.deps ?? []), ...(ysS?.deps ?? [])]);
  const opt = (key: string, isDynamic = false): Fn | undefined => {
    if (raw[key] === undefined) return undefined;
    const c = compile(raw[key], `${path}.${key}`);
    c?.deps.forEach((d) => {
      deps.add(d);
      if (!isDynamic) staticDepsSet.add(d);
    });
    return c?.f;
  };
  const fCount = opt("count");
  const fClamp = opt("clamp");
  const fAnchor = opt("anchor");
  const fMark = opt("mark");
  const fSettle = opt("settle", true);
  const fBounce = opt("bounce", true);
  const spanOf = (key: string, isDynamic = false): [Fn, Fn] | undefined => {
    if (!Array.isArray(raw[key]) || raw[key].length !== 2) return undefined;
    const a = compile(raw[key][0], `${path}.${key}.0`);
    const b = compile(raw[key][1], `${path}.${key}.1`);
    a?.deps.forEach((d) => { deps.add(d); if (!isDynamic) staticDepsSet.add(d); });
    b?.deps.forEach((d) => { deps.add(d); if (!isDynamic) staticDepsSet.add(d); });
    return a && b ? [a.f, b.f] : undefined;
  };
  const fXRange = spanOf("xRange");
  const fYRange = spanOf("yRange");
  const fStart = spanOf("start", true);
  if (!fCount && xsS?.len === undefined) err(path, "Give `count`, or pass a list for `x`");

  // Keep static point deps separate from `settle` so relaxing in time never recomputes OLS/L1
  const pointDeps = [...staticDepsSet];
  const key = new Float64Array(pointDeps.length).fill(NaN);
  const xs = new Float64Array(MOST_POINTS);
  const ys = new Float64Array(MOST_POINTS);
  const lev = new Float64Array(MOST_POINTS);
  const resid = new Float64Array(MOST_POINTS);
  const sVals = new Float64Array(MOST_POINTS);
  const sW = new Float64Array(MOST_POINTS);
  const sOrd = new Int32Array(MOST_POINTS);
  let lastSettle = NaN;
  let ready = false;
  let lastEnv: Env | null = null;

  const state: FitState = {
    n: 0, xs, ys, lev, resid,
    aStar: 0, bStar: 0, a: 0, b: 0, ghostA: 0, ghostB: 0, hasGhost: false,
    xMean: 0, yMean: 0, sxx: 0, syy: 0, sse: 0, r2: 0,
    xLo: -1, xHi: 1, yLo: -1, yHi: 1, mark: -1, clamped: false, clampVal: 0,
    hasAnchor: false, anchorVal: 0, isRod, isL1,
  };

  const evaluate = (e: Env): FitState => {
    const settleVal = fSettle ? num(fSettle, e, 0) : Infinity;
    if (ready && e === lastEnv && sameKey(key, pointDeps, e) && Object.is(lastSettle, settleVal)) return state;
    const dirty = !ready || e !== lastEnv || !sameKey(key, pointDeps, e);
    lastEnv = e;
    if (dirty) {
      saveKey(key, pointDeps, e);
      ready = true;
      const n = clamp(Math.round(fCount ? num(fCount, e, xsS?.len ?? 0) : (xsS?.len ?? 0)), 0, MOST_POINTS);
      state.n = n;
      if (xsS) evalSeries(xsS, e, n, xs);
      if (ysS) evalSeries(ysS, e, n, ys);
      else ys.fill(0, 0, n);
      spend(e, n * 4 + 16);

      const mark = fMark ? Math.round(num(fMark, e, -1)) : -1;
      state.mark = mark >= 0 && mark < n ? mark : -1;
      state.clamped = fClamp !== undefined;
      state.clampVal = fClamp ? num(fClamp, e, 0) : 0;
      state.hasAnchor = fAnchor !== undefined;
      state.anchorVal = fAnchor ? num(fAnchor, e, 0) : 0;

      if (isRod) {
        const fit = ols(xs, ys, n, -1);
        state.xMean = fit.xMean;
        state.yMean = fit.yMean;
        state.sxx = fit.sxx;
        state.syy = fit.syy;
        if (isL1) {
          const l1 = fitL1(xs, ys, n, -1, sVals, sW, sOrd);
          state.aStar = l1.a;
          state.bStar = l1.b;
        } else {
          state.aStar = fit.a;
          state.bStar = fit.b;
        }
        // Leverage h_ii = 1/m + (x_i - xMean)^2 / Sxx
        for (let i = 0; i < n; i++) {
          const dx = xs[i] - fit.xMean;
          lev[i] = fit.m > 0 ? 1 / fit.m + (fit.sxx > 1e-18 ? (dx * dx) / fit.sxx : 0) : 0;
        }
        if (raw.ghost && state.mark >= 0 && n > 2) {
          const g = isL1 ? fitL1(xs, ys, n, state.mark, sVals, sW, sOrd) : ols(xs, ys, n, state.mark);
          state.ghostA = g.a;
          state.ghostB = g.b;
          state.hasGhost = true;
        } else state.hasGhost = false;
      } else {
        // 1D trolley mode: x values only
        let [m, sx] = [0, 0];
        for (let i = 0; i < n; i++) if (Number.isFinite(xs[i])) { sx += xs[i]; m++; }
        const xMean = m ? sx / m : 0;
        let sxx = 0;
        for (let i = 0; i < n; i++) if (Number.isFinite(xs[i])) { const dx = xs[i] - xMean; sxx += dx * dx; }
        state.xMean = xMean;
        state.yMean = 0;
        state.sxx = sxx;
        state.syy = sxx;
        let cStar = xMean;
        if (state.clamped) cStar = state.clampVal;
        else if (isL1 && m) {
          let k = 0;
          for (let i = 0; i < n; i++) if (Number.isFinite(xs[i])) { sVals[k] = xs[i]; sW[k] = 1; k++; }
          cStar = weightedMedian(sVals, sW, sOrd, k);
        }
        state.aStar = cStar;
        state.bStar = 0;
        state.hasGhost = false;
        for (let i = 0; i < n; i++) lev[i] = m > 0 ? 1 / m : 0;
      }

      // Data bounds
      let [xLo, xHi, yLo, yHi] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = 0; i < n; i++) {
        if (Number.isFinite(xs[i])) {
          if (xs[i] < xLo) xLo = xs[i];
          if (xs[i] > xHi) xHi = xs[i];
        }
        if (isRod && Number.isFinite(ys[i])) {
          if (ys[i] < yLo) yLo = ys[i];
          if (ys[i] > yHi) yHi = ys[i];
        }
      }
      if (!isRod) {
        if (state.clamped) { xLo = Math.min(xLo, state.clampVal); xHi = Math.max(xHi, state.clampVal); }
        if (state.hasAnchor) { xLo = Math.min(xLo, state.anchorVal); xHi = Math.max(xHi, state.anchorVal); }
      }
      if (!Number.isFinite(xLo)) [xLo, xHi] = [-1, 1];
      if (!Number.isFinite(yLo)) [yLo, yHi] = [-1, 1];
      const padX = Math.max(0.5, (xHi - xLo) * 0.12);
      const padY = Math.max(0.5, (yHi - yLo) * 0.18);
      state.xLo = fXRange ? num(fXRange[0], e, xLo - padX) : xLo - padX;
      state.xHi = fXRange ? num(fXRange[1], e, xHi + padX) : xHi + padX;
      state.yLo = fYRange ? num(fYRange[0], e, yLo - padY) : yLo - padY;
      state.yHi = fYRange ? num(fYRange[1], e, yHi + padY) : yHi + padY;
      if (!(state.xHi > state.xLo)) { state.xLo -= 1; state.xHi += 1; }
      if (!(state.yHi > state.yLo)) { state.yLo -= 1; state.yHi += 1; }
    }

    lastSettle = settleVal;
    const bounce = clamp(fBounce ? num(fBounce, e, isL1 ? 0 : 0.18) : (isL1 ? 0 : 0.18), 0, 0.6);
    if (fSettle && Number.isFinite(settleVal)) {
      const f = relax(settleVal, bounce);
      if (isRod) {
        const a0 = fStart ? num(fStart[0], e, state.yMean) : state.yMean;
        const b0 = fStart ? num(fStart[1], e, 0) : 0;
        // Relax centroid height and slope independently, matching decoupled vertical-spring dynamics
        const yc0 = a0 + b0 * state.xMean;
        const ycStar = state.aStar + state.bStar * state.xMean;
        const yc = yc0 + (ycStar - yc0) * f;
        state.b = b0 + (state.bStar - b0) * f;
        state.a = yc - state.b * state.xMean;
      } else {
        const c0 = fStart ? num(fStart[0], e, state.hasAnchor ? state.anchorVal : state.xLo) : (state.hasAnchor ? state.anchorVal : state.xMean);
        state.a = state.clamped ? state.clampVal : c0 + (state.aStar - c0) * f;
        state.b = 0;
      }
    } else {
      state.a = state.aStar;
      state.b = state.bStar;
    }

    let sse = 0;
    for (let i = 0; i < state.n; i++) {
      const r = isRod ? ys[i] - (state.a + state.b * xs[i]) : xs[i] - state.a;
      resid[i] = r;
      if (Number.isFinite(r)) sse += r * r;
    }
    state.sse = sse;
    state.r2 = state.syy > 1e-18 ? 1 - sse / state.syy : 1;
    return state;
  };

  return { deps, eval: evaluate };
}

// ------------------------------------------------------------------ pile solver

type PileState = {
  n: number;
  shown: number;
  vals: Float64Array;
  born: Float64Array;
  hasBorn: boolean;
  binIdx: Int32Array;
  stackRow: Int32Array;
  binCounts: Int32Array;
  bins: number;
  maxRow: number;
  lo: number;
  hi: number;
  step: number;
  cut: number;
  hasCut: boolean;
  clip: boolean;
  mean: number;
  sd: number;
  above: number;
  below: number;
  over: number;
  under: number;
  liveCount: number;
};

type PileWork = Work & { deps: Set<number>; eval: (e: Env) => PileState; summary: (e: Env) => PileState };

function makePile(id: string, raw: Props, scope: Scope, compile: (x: unknown, path: string) => Compiled | null, err: (path: string, msg: string) => void): PileWork {
  const path = `nodes.${id}`;
  const inner = new Scope(scope);
  const iSlot = inner.add("i");
  const valS = compileSeries(raw.values, scope, iSlot, inner, (m) => err(`${path}.values`, m));
  const bornS = compileSeries(raw.born, scope, iSlot, inner, (m) => err(`${path}.born`, m));
  const deps = new Set<number>([...(valS?.deps ?? []), ...(bornS?.deps ?? [])]);
  const opt = (key: string): Fn | undefined => {
    if (raw[key] === undefined) return undefined;
    const c = compile(raw[key], `${path}.${key}`);
    c?.deps.forEach((d) => deps.add(d));
    return c?.f;
  };
  const fCount = opt("count");
  const fShown = opt("shown");
  const fStep = opt("step");
  const fCut = opt("cut");
  const fClock = opt("clock");
  const tSlot = scope.find("t");
  if (bornS && !fClock && tSlot !== undefined) deps.add(tSlot);
  let fRange: [Fn, Fn] | undefined;
  if (Array.isArray(raw.range) && raw.range.length === 2) {
    const a = compile(raw.range[0], `${path}.range.0`);
    const b = compile(raw.range[1], `${path}.range.1`);
    a?.deps.forEach((d) => deps.add(d));
    b?.deps.forEach((d) => deps.add(d));
    if (a && b) fRange = [a.f, b.f];
  }
  if (!fCount && valS?.len === undefined) err(path, "Give `count`, or pass a list for `values`");

  const dataDeps = [...new Set([...(valS?.deps ?? []), ...(bornS?.deps ?? []), ...deps])];
  // Static-data key excludes clock/t unless values themselves depend on t
  const valDeps = [...new Set([...(valS?.deps ?? []), ...(bornS?.deps ?? [])])];
  const valKey = new Float64Array(valDeps.length).fill(NaN);
  const allKey = new Float64Array(dataDeps.length).fill(NaN);
  const vals = new Float64Array(MOST_ITEMS);
  const born = new Float64Array(MOST_ITEMS);
  const binIdx = new Int32Array(MOST_ITEMS);
  const stackRow = new Int32Array(MOST_ITEMS);
  let binCounts = new Int32Array(128);
  let valReady = false;
  let allReady = false;
  let lastEnv: Env | null = null;
  let cachedCount = -1;
  let cachedLo = NaN;
  let cachedHi = NaN;
  let cachedStep = NaN;
  const clip = raw.clip === true;

  const state: PileState = {
    n: 0, shown: 0, vals, born, hasBorn: !!bornS,
    binIdx, stackRow, binCounts, bins: 1, maxRow: 1,
    lo: 0, hi: 1, step: 0.1, cut: 0, hasCut: fCut !== undefined, clip,
    mean: 0, sd: 0, above: 0, below: 0, over: 0, under: 0, liveCount: 0,
  };

  const evaluate = (e: Env): PileState => {
    if (allReady && e === lastEnv && sameKey(allKey, dataDeps, e)) return state;
    saveKey(allKey, dataDeps, e);
    allReady = true;

    const n = clamp(Math.round(fCount ? num(fCount, e, valS?.len ?? 0) : (valS?.len ?? 0)), 0, MOST_ITEMS);
    const needVals = !valReady || e !== lastEnv || n !== cachedCount || !sameKey(valKey, valDeps, e);
    lastEnv = e;
    if (needVals) {
      saveKey(valKey, valDeps, e);
      valReady = true;
      cachedCount = n;
      state.n = n;
      if (valS) evalSeries(valS, e, n, vals);
      if (bornS) evalSeries(bornS, e, n, born);
      spend(e, n * 2 + 16);
    }

    let [lo, hi] = [Infinity, -Infinity];
    if (fRange) {
      lo = num(fRange[0], e, 0);
      hi = num(fRange[1], e, 1);
    } else {
      for (let i = 0; i < n; i++) {
        const v = vals[i];
        if (!Number.isFinite(v)) continue;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (!Number.isFinite(lo)) [lo, hi] = [0, 1];
      if (!(hi > lo)) { lo -= 0.5; hi += 0.5; }
    }
    if (!(hi > lo)) hi = lo + 1;
    const step = fStep ? Math.max(1e-9, num(fStep, e, (hi - lo) / 20)) : (hi - lo) / clamp(Math.round(Math.sqrt(Math.max(16, n))), 8, 32);

    if (needVals || lo !== cachedLo || hi !== cachedHi || step !== cachedStep) {
      cachedLo = lo;
      cachedHi = hi;
      cachedStep = step;
      state.lo = lo;
      state.hi = hi;
      state.step = step;
      const bins = clamp(Math.ceil((hi - lo) / step), 1, 200);
      state.bins = bins;
      if (binCounts.length < bins) binCounts = new Int32Array(bins);
      binCounts.fill(0, 0, bins);
      state.binCounts = binCounts;
      let maxRow = 1;
      for (let i = 0; i < n; i++) {
        const v = vals[i];
        if (!Number.isFinite(v) || (clip && (v < lo || v > hi))) {
          binIdx[i] = -1;
          stackRow[i] = 0;
          continue;
        }
        const b = clamp(Math.floor((v - lo) / step), 0, bins - 1);
        binIdx[i] = b;
        const r = binCounts[b]++;
        stackRow[i] = r;
        if (r + 1 > maxRow) maxRow = r + 1;
      }
      state.maxRow = maxRow;
    }

    const shown = clamp(fShown ? num(fShown, e, n) : n, 0, n);
    state.shown = shown;
    const cut = fCut ? num(fCut, e, 0) : 0;
    state.cut = cut;
    const clock = bornS ? (fClock ? num(fClock, e, 0) : tSlot !== undefined ? e[tSlot] : 0) : 0;
    state.liveCount = -1; // Computed lazily by summary() when readouts ask for mean/sd/counts
    lastClock = clock;
    return state;
  };

  let lastClock = 0;
  const summary = (e: Env): PileState => {
    const s = evaluate(e);
    if (s.liveCount >= 0) return s;
    const lim = Math.min(s.n, Math.ceil(s.shown));
    let [cnt, sum, above, below, over, under] = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < lim; i++) {
      if (bornS && !(lastClock >= born[i])) continue;
      if (!bornS && i >= Math.floor(s.shown + 1e-9)) continue;
      const v = vals[i];
      if (!Number.isFinite(v)) continue;
      cnt++;
      sum += v;
      if (v > s.hi) over++;
      else if (v < s.lo) under++;
      if (s.hasCut) {
        if (v > s.cut) above++;
        else below++;
      }
    }
    const mean = cnt ? sum / cnt : 0;
    let sq = 0;
    if (cnt > 1) {
      for (let i = 0; i < lim; i++) {
        if (bornS && !(lastClock >= born[i])) continue;
        if (!bornS && i >= Math.floor(s.shown + 1e-9)) continue;
        const v = vals[i];
        if (!Number.isFinite(v)) continue;
        const d = v - mean;
        sq += d * d;
      }
    }
    s.liveCount = cnt;
    s.mean = mean;
    s.sd = cnt > 1 ? Math.sqrt(sq / (cnt - 1)) : 0;
    s.above = above;
    s.below = below;
    s.over = over;
    s.under = under;
    return s;
  };

  return { deps, eval: evaluate, summary };
}

// ------------------------------------------------------------------ crowd solver

const MOST_ROOMS = 24;
const MOST_KINDS = 8;

type CrowdState = {
  n: number;
  live: number;
  rooms: number;
  kinds: number;
  curRoom: Int32Array;
  prevRoom: Int32Array;
  kindArr: Int32Array;
  progArr: Float64Array;
  hasFrom: boolean;
  /** Number of visible items assigned to each destination room */
  roomCounts: Int32Array;
  /** Number of items currently present in each room (accounts for `from` and `progress`) */
  presentCounts: Int32Array;
  /** Number of visible items of kind k in destination room r: roomKindCounts[r * MOST_KINDS + k] */
  roomKindCounts: Int32Array;
  /** Number of items of kind k currently present in room r */
  presentKindCounts: Int32Array;
  /** Starting sorted slot for (r, k) */
  roomKindOffset: Int32Array;
  /** Unsorted and sorted index of item i inside its destination room */
  slotU: Int32Array;
  slotS: Int32Array;
  /** Unsorted and sorted index inside its `from` room when moving */
  fromSlotU: Int32Array;
  fromSlotS: Int32Array;
  fromCounts: Int32Array;
};

type CrowdWork = Work & { deps: Set<number>; eval: (e: Env) => CrowdState };

function makeCrowd(id: string, raw: Props, scope: Scope, compile: (x: unknown, path: string) => Compiled | null, err: (path: string, msg: string) => void): CrowdWork {
  const path = `nodes.${id}`;
  const inner = new Scope(scope);
  const iSlot = inner.add("i");
  const roomList = Array.isArray(raw.rooms) ? (raw.rooms as Props[]) : [];
  const R = clamp(roomList.length, 1, MOST_ROOMS);
  const whereS = compileSeries(raw.where ?? 0, scope, iSlot, inner, (m) => err(`${path}.where`, m));
  const fromS = raw.from !== undefined ? compileSeries(raw.from, scope, iSlot, inner, (m) => err(`${path}.from`, m)) : null;
  const kindS = compileSeries(raw.kind ?? 0, scope, iSlot, inner, (m) => err(`${path}.kind`, m));
  const progS = raw.progress !== undefined ? compileSeries(raw.progress, scope, iSlot, inner, (m) => err(`${path}.progress`, m)) : null;
  const assignSet = new Set<number>([...(whereS?.deps ?? []), ...(fromS?.deps ?? []), ...(kindS?.deps ?? [])]);
  const deps = new Set<number>([...assignSet, ...(progS?.deps ?? [])]);
  const opt = (key: string): Fn | undefined => {
    if (raw[key] === undefined) return undefined;
    const c = compile(raw[key], `${path}.${key}`);
    c?.deps.forEach((d) => { deps.add(d); assignSet.add(d); });
    return c?.f;
  };
  const fCount = opt("count");
  const fShown = opt("shown");

  const assignDeps = [...assignSet];
  const allDeps = [...deps];
  const assignKey = new Float64Array(assignDeps.length).fill(NaN);
  const allKey = new Float64Array(allDeps.length).fill(NaN);
  const progUsesI = !!(progS && (progS.row || progS.items || (progS.fn && /\bi\b/.test(String(raw.progress)))));
  const tmpW = new Float64Array(MOST_ITEMS);
  const tmpF = new Float64Array(MOST_ITEMS);
  const tmpK = new Float64Array(MOST_ITEMS);
  const curRoom = new Int32Array(MOST_ITEMS);
  const prevRoom = new Int32Array(MOST_ITEMS);
  const kindArr = new Int32Array(MOST_ITEMS);
  const progArr = new Float64Array(MOST_ITEMS);
  const roomCounts = new Int32Array(MOST_ROOMS);
  const presentCounts = new Int32Array(MOST_ROOMS);
  const fromCounts = new Int32Array(MOST_ROOMS);
  const roomKindCounts = new Int32Array(MOST_ROOMS * MOST_KINDS);
  const presentKindCounts = new Int32Array(MOST_ROOMS * MOST_KINDS);
  const fromKindCounts = new Int32Array(MOST_ROOMS * MOST_KINDS);
  const roomKindOffset = new Int32Array(MOST_ROOMS * MOST_KINDS);
  const fromKindOffset = new Int32Array(MOST_ROOMS * MOST_KINDS);
  const cursor = new Int32Array(MOST_ROOMS * MOST_KINDS);
  const fromCursor = new Int32Array(MOST_ROOMS * MOST_KINDS);
  const slotU = new Int32Array(MOST_ITEMS);
  const slotS = new Int32Array(MOST_ITEMS);
  const fromSlotU = new Int32Array(MOST_ITEMS);
  const fromSlotS = new Int32Array(MOST_ITEMS);
  let ready = false;
  let lastEnv: Env | null = null;

  const state: CrowdState = {
    n: 0, live: 0, rooms: R, kinds: 1,
    curRoom, prevRoom, kindArr, progArr, hasFrom: !!fromS,
    roomCounts, presentCounts, roomKindCounts, presentKindCounts, roomKindOffset, slotU, slotS, fromSlotU, fromSlotS, fromCounts,
  };

  const evaluate = (e: Env): CrowdState => {
    if (ready && e === lastEnv && sameKey(allKey, allDeps, e)) return state;
    saveKey(allKey, allDeps, e);
    const needAssign = !ready || e !== lastEnv || !sameKey(assignKey, assignDeps, e);
    lastEnv = e;
    ready = true;

    if (needAssign) {
      saveKey(assignKey, assignDeps, e);
      const n = clamp(Math.round(fCount ? num(fCount, e, 0) : 0), 0, MOST_ITEMS);
      const live = clamp(Math.floor(fShown ? num(fShown, e, n) : n), 0, n);
      state.n = n;
      state.live = live;
      if (whereS) evalSeries(whereS, e, live, tmpW);
      if (fromS) evalSeries(fromS, e, live, tmpF);
      if (kindS) evalSeries(kindS, e, live, tmpK);
      spend(e, live * 2 + 16);

      roomCounts.fill(0, 0, R);
      fromCounts.fill(0, 0, R);
      roomKindCounts.fill(0, 0, R * MOST_KINDS);
      fromKindCounts.fill(0, 0, R * MOST_KINDS);
      let maxK = 0;

      for (let i = 0; i < live; i++) {
        const r = clamp(Math.round(tmpW[i] || 0), 0, R - 1);
        const fr = fromS ? clamp(Math.round(tmpF[i] || 0), 0, R - 1) : r;
        const k = clamp(Math.round(tmpK[i] || 0), 0, MOST_KINDS - 1);
        if (k > maxK) maxK = k;
        curRoom[i] = r;
        prevRoom[i] = fr;
        kindArr[i] = k;
        slotU[i] = roomCounts[r]++;
        roomKindCounts[r * MOST_KINDS + k]++;
        if (fromS) {
          fromSlotU[i] = fromCounts[fr]++;
          fromKindCounts[fr * MOST_KINDS + k]++;
        }
      }
      state.kinds = maxK + 1;

      for (let r = 0; r < R; r++) {
        let [off, fOff] = [0, 0];
        for (let k = 0; k < state.kinds; k++) {
          const idx = r * MOST_KINDS + k;
          roomKindOffset[idx] = off;
          cursor[idx] = off;
          off += roomKindCounts[idx];
          if (fromS) {
            fromKindOffset[idx] = fOff;
            fromCursor[idx] = fOff;
            fOff += fromKindCounts[idx];
          }
        }
      }
      for (let i = 0; i < live; i++) {
        const idx = curRoom[i] * MOST_KINDS + kindArr[i];
        slotS[i] = cursor[idx]++;
        if (fromS) {
          const fIdx = prevRoom[i] * MOST_KINDS + kindArr[i];
          fromSlotS[i] = fromCursor[fIdx]++;
        }
      }
    }

    if (progS) {
      if (progUsesI) evalSeries(progS, e, state.live, progArr);
      else progArr.fill(progS.fn ? progS.fn(e) : 1, 0, state.live);
    } else if (needAssign) {
      progArr.fill(1, 0, state.live);
    }

    presentCounts.fill(0, 0, R);
    presentKindCounts.fill(0, 0, R * MOST_KINDS);
    for (let i = 0; i < state.live; i++) {
      const rm = fromS && progArr[i] < 0.5 ? prevRoom[i] : curRoom[i];
      presentCounts[rm]++;
      presentKindCounts[rm * MOST_KINDS + kindArr[i]]++;
    }
    return state;
  };

  return { deps, eval: evaluate };
}

// ------------------------------------------------------------------ model registration

function statsModel(doc: StemDoc, scope: Scope, compile: (x: unknown, path: string) => Compiled | null, err: (path: string, msg: string) => void): Map<string, Work> {
  const out = new Map<string, Work>();
  const reg0 = (id: string, suffix: string, deps: Set<number>, body: Fn) => {
    const name = `${id.replace(/\W/g, "_")}_${suffix}`;
    if (scope.fns.has(name) || scope.has(name)) return;
    scope.fns.set(name, { args: [], slots: [], deps, native: true, ast: { k: "sym", name: "none", pos: 0 }, body });
  };
  const reg1 = (id: string, suffix: string, arg: string, deps: Set<number>, body: (e: Env, a: number) => number) => {
    const name = `${id.replace(/\W/g, "_")}_${suffix}`;
    if (scope.fns.has(name) || scope.has(name)) return;
    const inner = new Scope(scope);
    const s0 = inner.add(arg);
    scope.fns.set(name, { args: [arg], slots: [s0], deps, native: true, ast: { k: "sym", name: "none", pos: 0 }, body: (e) => body(e, e[s0]) });
  };
  const reg2 = (id: string, suffix: string, a0: string, a1: string, deps: Set<number>, body: (e: Env, x: number, y: number) => number) => {
    const name = `${id.replace(/\W/g, "_")}_${suffix}`;
    if (scope.fns.has(name) || scope.has(name)) return;
    const inner = new Scope(scope);
    const s0 = inner.add(a0);
    const s1 = inner.add(a1);
    scope.fns.set(name, { args: [a0, a1], slots: [s0, s1], deps, native: true, ast: { k: "sym", name: "none", pos: 0 }, body: (e) => body(e, e[s0], e[s1]) });
  };

  for (const [id, n] of Object.entries(doc.nodes)) {
    if (n.type === "springFit") {
      const w = makeSpringFit(id, n as Props, scope, compile, err);
      out.set(id, w);
      reg0(id, "intercept", w.deps, (e) => w.eval(e).a);
      reg0(id, "slope", w.deps, (e) => w.eval(e).b);
      reg0(id, "sse", w.deps, (e) => w.eval(e).sse);
      reg0(id, "energy", w.deps, (e) => 0.5 * w.eval(e).sse);
      reg0(id, "r2", w.deps, (e) => w.eval(e).r2);
      reg0(id, "center", w.deps, (e) => { const s = w.eval(e); return s.isRod ? s.xMean : s.a; });
      reg0(id, "ghostSlope", w.deps, (e) => w.eval(e).ghostB);
      reg0(id, "ghostIntercept", w.deps, (e) => w.eval(e).ghostA);
      reg1(id, "leverage", "i", w.deps, (e, i) => { const s = w.eval(e); const k = Math.round(i); return k >= 0 && k < s.n ? s.lev[k] : NaN; });
      reg1(id, "resid", "i", w.deps, (e, i) => { const s = w.eval(e); const k = Math.round(i); return k >= 0 && k < s.n ? s.resid[k] : NaN; });
    } else if (n.type === "pile") {
      const w = makePile(id, n as Props, scope, compile, err);
      out.set(id, w);
      reg0(id, "count", w.deps, (e) => w.summary(e).liveCount);
      reg0(id, "mean", w.deps, (e) => w.summary(e).mean);
      reg0(id, "sd", w.deps, (e) => w.summary(e).sd);
      reg0(id, "above", w.deps, (e) => w.summary(e).above);
      reg0(id, "below", w.deps, (e) => w.summary(e).below);
      reg0(id, "over", w.deps, (e) => w.summary(e).over);
      reg0(id, "under", w.deps, (e) => w.summary(e).under);
      reg1(id, "value", "i", w.deps, (e, i) => { const s = w.eval(e); const k = Math.round(i); return k >= 0 && k < s.n ? s.vals[k] : NaN; });
    } else if (n.type === "crowd") {
      const w = makeCrowd(id, n as Props, scope, compile, err);
      out.set(id, w);
      reg0(id, "total", w.deps, (e) => w.eval(e).live);
      reg1(id, "in", "r", w.deps, (e, r) => { const s = w.eval(e); const k = Math.round(r); return k >= 0 && k < s.rooms ? s.presentCounts[k] : 0; });
      reg2(id, "kind_in", "r", "k", w.deps, (e, r, k) => {
        const s = w.eval(e);
        const ri = Math.round(r), ki = Math.round(k);
        return ri >= 0 && ri < s.rooms && ki >= 0 && ki < MOST_KINDS ? s.presentKindCounts[ri * MOST_KINDS + ki] : 0;
      });
      reg2(id, "share", "r", "k", w.deps, (e, r, k) => {
        const s = w.eval(e);
        const ri = Math.round(r), ki = Math.round(k);
        if (ri < 0 || ri >= s.rooms || ki < 0 || ki >= MOST_KINDS) return 0;
        const tot = s.presentCounts[ri];
        return tot > 0 ? s.presentKindCounts[ri * MOST_KINDS + ki] / tot : 0;
      });
    }
  }
  return out;
}

// ------------------------------------------------------------------ drawing: springFit

const fitDims = (n: CNode, e: Env, count = 5): [number, number] => {
  const isRod = n.raw.mode !== "trolley";
  if (n.p.size) return [Math.max(0.5, num(n.p.size[0], e, 6)), Math.max(0.3, num(n.p.size[1], e, isRod ? 3.6 : 1.8))];
  return isRod ? [6, 3.6] : [6, Math.max(1.4, 0.55 + Math.min(count, 16) * 0.26)];
};

function drawSpringFit(n: CNode, kit: Draw): void {
  const { p, raw } = n;
  const { e, m, theme, alpha, flat, sides, put, out } = kit;
  const w = p.run as FitWork | undefined;
  if (!w || alpha < 0.004) return;
  const s = w.eval(e);
  const [W, H] = fitDims(n, e, s.n);
  const [hw, hh] = [W / 2, H / 2];
  const X = (v: number) => -hw + ((v - s.xLo) / (s.xHi - s.xLo)) * W;
  const Y = (v: number) => -hh + ((v - s.yLo) / (s.yHi - s.yLo)) * H;
  const look: Surface = { ...painted, glow: flat * 0.7 };
  const steel = theme.dark ? onDark(materials.steel.color) : materials.steel.color;
  const brass = theme.dark ? onDark(materials.brass.color) : materials.brass.color;
  const ink = theme.tones.ink;
  const rodTone = (raw.tone as Tone | undefined) ?? "velocity";
  const springTone = (raw.springTone as Tone | undefined) ?? "accent";
  const ptTone = (raw.pointTone as Tone | undefined) ?? "ink";
  const rodCol = theme.tones[rodTone];
  const sprCol = theme.tones[springTone];
  const ptCol = theme.tones[ptTone];
  const accCol = theme.tones.accent;
  const turns = clamp(Math.round((raw.turns as number | undefined) ?? 7), 3, 16);
  const coilGeo = G.coil(turns, sides(4, 8), sides(8, 18));
  const rodGeo = G.rod(sides(10, 20));
  const ballGeo = G.ball(sides(10, 18));

  const home = kit.home() as { studs?: Many; weights?: Many; linePts?: Float32Array };
  const studs = (home.studs ??= new Many());
  studs.n = 0;

  if (s.isRod) {
    // Subtle workbench backplate + two steel guide posts on left and right
    const bg = pale(ink, theme.dark, 0.92);
    const zBack = -0.14 * (1 - flat) - 0.04;
    put(G.box(), mul(m, compose([0, 0, zBack], [0, 0, 0], [W + 0.3, H + 0.3, 0.04])), alpha * 0.85, 0.01, { ...painted, glow: flat }, bg);
    const postR = 0.045;
    for (const sx of [-1, 1]) {
      const px = sx * (hw + 0.06);
      put(rodGeo, mul(m, compose([px, 0, -0.04], [0, 0, 0], [2 * postR, H + 0.2, 2 * postR])), alpha, 0, materials.steel, steel);
      // Top and bottom guide brackets
      for (const sy of [-1, 1]) put(G.box(), mul(m, compose([px, sy * (hh + 0.1), -0.04], [0, 0, 0], [0.22, 0.08, 0.16 - 0.12 * flat])), alpha, 0.01, materials.steel, steel);
    }

    // Ghost reference rod without marked stud
    if (s.hasGhost) {
      const gx0 = -hw - 0.06;
      const gx1 = hw + 0.06;
      const gy0 = clamp(Y(s.ghostA + s.ghostB * s.xLo), -hh - 0.15, hh + 0.15);
      const gy1 = clamp(Y(s.ghostA + s.ghostB * s.xHi), -hh - 0.15, hh + 0.15);
      kit.stroke([gx0, gy0, 0.02, gx1, gy1, 0.02], alpha * 0.65, 2, "muted", true);
    }

    // Springs (L2) or taut cords + weights (L1) from each stud to the rod
    const sprR = clamp(W / Math.max(24, s.n * 3.5), 0.05, 0.1);
    const weights = s.isL1 ? (home.weights ??= new Many()) : undefined;
    if (weights) weights.n = 0;

    for (let i = 0; i < s.n; i++) {
      const xv = s.xs[i], yv = s.ys[i];
      if (!Number.isFinite(xv) || !Number.isFinite(yv)) continue;
      const px = X(xv);
      const py = Y(yv);
      const ry = clamp(Y(s.a + s.b * xv), -hh - 0.12, hh + 0.12);
      const dy = ry - py;
      const L = Math.abs(dy);
      const marked = i === s.mark;
      if (L > 0.04) {
        if (s.isL1) {
          kit.stroke([px, py, 0.03, px, ry, 0.03], alpha * 0.9, marked ? 2.6 : 1.8, marked ? "accent" : springTone);
          // Small constant-tension brass weight hung beside the stud
          const dir = dy >= 0 ? -1 : 1;
          weights!.add(m, px, py + dir * 0.14, 0.04, 0.13, 0.13, 0.12 - 0.08 * flat, marked ? accCol : brass, alpha, 0.015);
        } else {
          put(coilGeo, mul(m, along([px, (py + ry) / 2, 0.02], [0, dy, 0], 1, [2 * sprR, L, 2 * sprR])), alpha * (marked ? 1 : 0.85), sprR * 0.22, look, marked ? accCol : sprCol);
        }
      }
      const sr = marked ? 0.135 : 0.095;
      studs.add(m, px, py, 0.06, 2 * sr, 2 * sr, 2 * sr, marked ? accCol : ptCol, alpha);
    }
    if (weights?.n) out.push({ t: "mesh", node: n.id, geo: G.box(), n: weights.n, m: weights.m, c: weights.c, b: weights.b, look, glass: false });

    // The rigid rod + brass sliding collars on the two posts
    const yL = clamp(Y(s.a + s.b * s.xLo), -hh - 0.12, hh + 0.12);
    const yR = clamp(Y(s.a + s.b * s.xHi), -hh - 0.12, hh + 0.12);
    const rodLen = Math.hypot(W + 0.12, yR - yL);
    const rodRad = 0.062;
    put(rodGeo, mul(m, along([0, (yL + yR) / 2, 0.05], [W + 0.12, yR - yL, 0], 1, [2 * rodRad, rodLen, 2 * rodRad])), alpha, 0, look, rodCol);
    put(G.box(), mul(m, compose([-hw - 0.06, yL, 0.04], [0, 0, 0], [0.16, 0.18, 0.16 - 0.1 * flat])), alpha, 0.015, materials.brass, brass);
    put(G.box(), mul(m, compose([hw + 0.06, yR, 0.04], [0, 0, 0], [0.16, 0.18, 0.16 - 0.1 * flat])), alpha, 0.015, materials.brass, brass);

    // Centroid fulcrum mark on the rod
    if (raw.fulcrum !== false && s.n > 0) {
      const cx = X(s.xMean);
      const cy = clamp(Y(s.a + s.b * s.xMean), -hh - 0.12, hh + 0.12);
      const tri = G.shape("sf-fulcrum", () => G.extrude([[-0.14, -0.22], [0.14, -0.22], [0, 0]], [], 0.12));
      put(tri, mul(m, compose([cx, cy - 0.04, 0.08], [0, 0, 0], [1, 1, 1 - 0.8 * flat])), alpha, 0, materials.brass, brass);
    }

    if (studs.n) out.push({ t: "mesh", node: n.id, geo: ballGeo, n: studs.n, m: studs.m, c: studs.c, b: studs.b, look, glass: false });
    // Optional fulcrum triangle under the floor at the sample mean
  if (raw.fulcrum === true) {
    const sumS = w.summary(e);
    if (sumS.liveCount > 0 && Number.isFinite(sumS.mean)) {
      const fx = clamp(X(sumS.mean), -hw, hw);
      const tri = G.shape("pile-fulcrum", () => G.extrude([[-0.15, -0.24], [0.15, -0.24], [0, 0]], [], 0.12));
      kit.put(tri, mul(m, compose([fx, yFloor - 0.02, 0.08], [0, 0, 0], [1, 1, 1 - 0.8 * flat])), alpha, 0, look, baseCol);
    }
  }

  kit.words([0, hh + 0.24, 0.06], "top");
    return;
  }

  // ---------------------------------------------------------------- trolley mode (1D horizontal rail)
  // Every ball gets its own horizontal row at equal vertical spacing; springs stay strictly parallel with zero overlap
  const belowRoom = s.hasAnchor && !s.clamped ? 0.36 : 0.14;
  const railY = -hh + belowRoom;
  const topRoom = Math.max(0.4, H - belowRoom - 0.16);
  const rowGap = topRoom / Math.max(1, s.n);
  const baseR = clamp(rowGap * 0.3, 0.042, 0.1);
  const sprR = clamp(rowGap * 0.19, 0.026, 0.062);
  const postTop = railY + 0.12 + s.n * rowGap + 0.04;

  put(rodGeo, mul(m, along([0, railY, 0], [W + 0.2, 0, 0], 1, [0.068, W + 0.2, 0.068])), alpha, 0, materials.steel, steel);
  for (const sx of [-1, 1]) put(G.box(), mul(m, compose([sx * (hw + 0.1), railY, 0], [0, 0, 0], [0.1, 0.28, 0.16 - 0.1 * flat])), alpha, 0.01, materials.steel, steel);

  const cx = clamp(X(s.a), -hw, hw);

  // Optional anchor post cleanly below the rail + subtle dashed reference wire + copper difference spring
  if (s.hasAnchor && !s.clamped) {
    const ax = clamp(X(s.anchorVal), -hw, hw);
    const diffY = railY - 0.22;
    kit.stroke([ax, diffY - 0.06, -0.02, ax, postTop, -0.02], alpha * 0.45, 1.5, "muted", true);
    put(G.box(), mul(m, compose([ax, diffY, 0.02], [0, 0, 0], [0.12, 0.18, 0.16 - 0.1 * flat])), alpha, 0.01, materials.steel, steel);
    put(G.box(), mul(m, compose([cx, diffY, 0.02], [0, 0, 0], [0.09, 0.18, 0.14 - 0.08 * flat])), alpha, 0.01, materials.brass, brass);
    const dx = cx - ax;
    if (Math.abs(dx) > 0.05) {
      put(coilGeo, mul(m, along([(ax + cx) / 2, diffY, 0.05], [dx, 0, 0], 1, [2 * 0.062, Math.abs(dx), 2 * 0.062])), alpha, 0.018, look, accCol);
    }
  }

  // Trolley (brass slider) or clamped steel post rising as high as all rows
  if (s.clamped) {
    put(G.box(), mul(m, compose([cx, railY - 0.02, 0.03], [0, 0, 0], [0.32, 0.16, 0.22 - 0.14 * flat])), alpha, 0.015, materials.steel, steel);
    put(rodGeo, mul(m, compose([cx, (railY + postTop) / 2, 0.03], [0, 0, 0], [0.078, postTop - railY + 0.06, 0.078])), alpha, 0, materials.steel, steel);
  } else {
    put(G.box(), mul(m, compose([cx, railY, 0.04], [0, 0, 0], [0.28, 0.18, 0.22 - 0.14 * flat])), alpha, 0.02, materials.brass, brass);
    put(rodGeo, mul(m, compose([cx, (railY + postTop) / 2, 0.04], [0, 0, 0], [0.066, postTop - railY + 0.04, 0.066])), alpha, 0, look, rodCol);
  }

  // Marbles and strictly parallel horizontal springs, one clean row per marble
  for (let i = 0; i < s.n; i++) {
    const xv = s.xs[i];
    if (!Number.isFinite(xv)) continue;
    const px = clamp(X(xv), -hw, hw);
    const py = railY + 0.12 + (i + 0.5) * rowGap;
    const dx = cx - px;
    const marked = i === s.mark;
    if (Math.abs(dx) > 0.04) {
      if (s.isL1) kit.stroke([px, py, 0.05, cx, py, 0.05], alpha * 0.9, 2, marked ? "accent" : springTone);
      else put(coilGeo, mul(m, along([(px + cx) / 2, py, 0.04], [dx, 0, 0], 1, [2 * sprR, Math.abs(dx), 2 * sprR])), alpha * 0.9, sprR * 0.22, look, marked ? accCol : sprCol);
    }
    const mr = marked ? baseR * 1.2 : baseR;
    studs.add(m, px, py, 0.07, 2 * mr, 2 * mr, 2 * mr, marked ? accCol : ptCol, alpha);
  }
  if (studs.n) out.push({ t: "mesh", node: n.id, geo: ballGeo, n: studs.n, m: studs.m, c: studs.c, b: studs.b, look, glass: false });
  kit.words([0, postTop + 0.18, 0.06], "top");
}

// ------------------------------------------------------------------ drawing: pile

const pileDims = (n: CNode, e: Env): [number, number] =>
  n.p.size ? [Math.max(0.5, num(n.p.size[0], e, 6)), Math.max(0.4, num(n.p.size[1], e, 3.2))] : [6, 3.2];

function drawPile(n: CNode, kit: Draw): void {
  const { p, raw } = n;
  const { e, m, theme, alpha, flat, sides, out } = kit;
  const w = p.run as PileWork | undefined;
  if (!w || alpha < 0.004) return;
  const s = w.eval(e);
  const [W, H] = pileDims(n, e);
  const [hw, hh] = [W / 2, H / 2];
  const X = (v: number) => -hw + ((v - s.lo) / (s.hi - s.lo)) * W;
  const yFloor = -hh;
  const look: Surface = { ...painted, glow: flat * 0.55 };

  // Floor baseline (and subtle 3D tray edge)
  if (raw.floor !== false) {
    kit.stroke([-hw, yFloor, 0, hw, yFloor, 0], alpha, 2.2, "ink");
    if (flat < 0.95) kit.put(G.box(), mul(m, compose([0, yFloor - 0.04, 0], [0, 0, 0], [W + 0.12, 0.06, 0.36 * (1 - flat) + 0.02])), alpha * (1 - flat), 0.01, materials.steel, theme.dark ? onDark(materials.steel.color) : materials.steel.color);
  }

  // Ball radius and sub-columns per bin: neighbouring columns nearly touch by default (`gap` = 0.06),
  // packing 2+ balls per row inside tall bins instead of shrinking balls into separated thin stacks
  const colW = W / s.bins;
  const gap = clamp(p.gap ? num(p.gap, e, 0.06) : 0.06, 0, 0.6);
  const usableCol = colW * (1 - gap);
  const peak = p.cap ? Math.max(1, num(p.cap, e, s.maxRow)) : s.maxRow;
  let sub = 1;
  let r: number;
  if (p.r) {
    r = clamp(num(p.r, e, colW * 0.4), 0.015, colW * 0.495);
    sub = clamp(Math.floor(usableCol / (2 * r)), 1, 8);
  } else {
    while (sub < 6 && Math.ceil(peak / sub) * (usableCol / sub) > H * 1.05) sub++;
    r = clamp(usableCol / (2 * sub), 0.018, Math.min(colW * 0.495, H * 0.22));
  }
  const rowsMax = Math.ceil(peak / sub);
  const naturalH = rowsMax * 2 * r;
  const pitch = naturalH <= H ? 2 * r : (H - 2 * r) / Math.max(1, rowsMax - 1);

  const home = kit.home() as { many?: Many; densBuf?: Float32Array; densN?: number };
  const many = (home.many ??= new Many());
  many.n = 0;

  const baseTone = (raw.tone as Tone | undefined) ?? "velocity";
  const aboveTone = (raw.aboveTone as Tone | undefined) ?? "force";
  const baseCol = theme.tones[baseTone];
  const aboveCol = theme.tones[aboveTone];
  const clock = s.hasBorn ? (p.clock ? num(p.clock, e, 0) : e[kit.sim.p.t]) : 0;
  const lim = Math.min(s.n, Math.ceil(s.shown));
  const dropH = Math.min(H * 0.7, 2.2);
  const isBox = raw.look === "blocks";
  const d = 2 * r;
  const dz = isBox ? d * (1 - 0.7 * flat) : d;

  for (let i = 0; i < lim; i++) {
    const b = s.binIdx[i];
    if (b < 0) continue;
    let yOff = 0;
    let a = alpha;
    if (s.hasBorn) {
      const age = clock - s.born[i];
      if (age < 0) continue;
      if (age < 0.45) {
        const q = 1 - age / 0.45;
        yOff = dropH * q * q;
        a = alpha * clamp(age * 8, 0, 1);
      }
    } else {
      const rem = s.shown - i;
      if (rem <= 0) continue;
      if (rem < 1) {
        const q = 1 - rem;
        yOff = Math.min(dropH, 0.8) * q * q;
        a = alpha * clamp(rem * 2.5, 0, 1);
      }
    }
    const slot = s.stackRow[i];
    const subCol = slot % sub;
    const row = Math.floor(slot / sub);
    const bx = -hw + b * colW + (colW - usableCol) * 0.5 + (subCol + 0.5) * (usableCol / sub);
    const by = yFloor + r + row * pitch + yOff;
    // Colour every ball strictly by its own value against `cut`, matching `_above()` even inside a split bin
    const col = s.hasCut && s.vals[i] > s.cut ? aboveCol : baseCol;
    many.add(m, bx, by, 0.04, d, d, dz, col, a, isBox ? r * 0.18 : 0);
  }

  if (many.n) {
    const seg = sides(8, many.n > 400 ? 10 : 14);
    out.push({ t: "mesh", node: n.id, geo: isBox ? G.box() : G.ball(seg), n: many.n, m: many.m, c: many.c, b: many.b, look, glass: false });
  }

  // Optional theoretical density curve scaled to exact pile area: N * f(x) * step * (pitch / sub)
  if (p.density) {
    const pxSlot = n.scope.slots.get("px")!;
    const steps = sides(48, 96);
    const ptsN = (steps + 1) * 3;
    if (!home.densBuf || home.densBuf.length !== ptsN) home.densBuf = new Float32Array(ptsN);
    const buf = home.densBuf;
    const scale = p.densityScale ? num(p.densityScale, e, 1) : (Math.max(1, s.n) * s.step * pitch) / sub;
    const prevPx = e[pxSlot];
    const fn = p.density as Fn;
    let valid = true;
    for (let k = 0; k <= steps; k++) {
      const frac = k / steps;
      const vx = s.lo + (s.hi - s.lo) * frac;
      e[pxSlot] = vx;
      const fv = fn(e);
      if (!Number.isFinite(fv)) { valid = false; break; }
      const lx = -hw + W * frac;
      const ly = yFloor + clamp(fv * scale, 0, H * 1.15);
      // Transform local point by node matrix m
      buf[k * 3] = m[0] * lx + m[4] * ly + m[8] * 0.08 + m[12];
      buf[k * 3 + 1] = m[1] * lx + m[5] * ly + m[9] * 0.08 + m[13];
      buf[k * 3 + 2] = m[2] * lx + m[6] * ly + m[10] * 0.08 + m[14];
    }
    e[pxSlot] = prevPx;
    if (valid) {
      const inkC = theme.tones.ink;
      out.push({ t: "line", node: n.id, p: buf, c: [inkC[0], inkC[1], inkC[2], alpha * 0.85], width: 2.2, dash: true });
    }
  }

  // Optional vertical mark line (e.g. true mean)
  if (p.mark !== undefined) {
    const mv = num(p.mark, e, NaN);
    if (Number.isFinite(mv)) {
      const mx = clamp(X(mv), -hw, hw);
      kit.stroke([mx, yFloor - 0.08, 0.06, mx, hh + 0.08, 0.06], alpha * 0.85, 1.8, (raw.markTone as Tone | undefined) ?? "muted", true);
    }
  }

  // Optional cut gate line
  if (s.hasCut && Number.isFinite(s.cut)) {
    const gx = clamp(X(s.cut), -hw, hw);
    const ct = (raw.cutTone as Tone | undefined) ?? "accent";
    kit.stroke([gx, yFloor - 0.1, 0.08, gx, hh + 0.12, 0.08], alpha, 2.8, ct);
    kit.put(G.ball(sides(10, 18)), mul(m, compose([gx, hh + 0.14, 0.09], [0, 0, 0], [0.16, 0.16, 0.16])), alpha, 0, look, theme.tones[ct]);
  }

  // Optional fulcrum triangle under the floor at the sample mean
  if (raw.fulcrum === true) {
    const sumS = w.summary(e);
    if (sumS.liveCount > 0 && Number.isFinite(sumS.mean)) {
      const fx = clamp(X(sumS.mean), -hw, hw);
      const tri = G.shape("pile-fulcrum", () => G.extrude([[-0.15, -0.24], [0.15, -0.24], [0, 0]], [], 0.12));
      kit.put(tri, mul(m, compose([fx, yFloor - 0.02, 0.08], [0, 0, 0], [1, 1, 1 - 0.8 * flat])), alpha, 0, look, baseCol);
    }
  }

  kit.words([0, hh + 0.24, 0.06], "top");
}

// ------------------------------------------------------------------ drawing: crowd

const DEFAULT_TONES: readonly Tone[] = ["velocity", "accent", "reaction", "force", "moment", "hot", "cold", "muted"];

type RoomBox = { cx: number; cy: number; cz: number; w: number; h: number; circle: boolean; hide: number };

/** Local (x, y) of slot `slot` inside a room of capacity `cap`, written into `out[0..1]` (zero alloc). */
function slotInRoom(rb: RoomBox, slot: number, cap: number, r: number, out: Float64Array, tall = false, fixedCols = 0): void {
  if (rb.circle) {
    const R = Math.max(0.1, Math.min(rb.w, rb.h) * 0.5 - r * (tall ? 1.55 : 1.25));
    const rr = R * Math.sqrt((slot + 0.5) / Math.max(1, cap));
    const a = slot * GOLDEN;
    out[0] = rb.cx + rr * Math.cos(a);
    out[1] = rb.cy + rr * Math.sin(a);
    return;
  }
  const padX = r * 1.25;
  const padY = r * (tall ? 1.55 : 1.25);
  const usableW = Math.max(0.05, rb.w - 2 * padX);
  const usableH = Math.max(0.05, rb.h - 2 * padY);
  const pitchX = r * 2.25;
  const pitchY = r * (tall ? 2.85 : 2.2);
  const cols = fixedCols > 0 ? fixedCols : Math.max(1, Math.floor(usableW / pitchX) + 1);
  const rows = Math.max(1, Math.ceil(cap / cols));
  const stepX = cols > 1 ? Math.min(pitchX, usableW / (cols - 1)) : 0;
  const stepY = rows > 1 ? Math.min(pitchY, usableH / (rows - 1)) : 0;
  const col = slot % cols;
  const row = Math.floor(slot / cols);
  if (fixedCols > 0) {
    const x0 = rb.cx - ((cols - 1) * stepX) * 0.5;
    const y0 = rb.cy - ((rows - 1) * stepY) * 0.5;
    out[0] = x0 + col * stepX;
    out[1] = y0 + row * stepY;
  } else {
    out[0] = rb.cx - usableW / 2 + col * stepX;
    out[1] = rb.cy - usableH / 2 + row * stepY;
  }
}

/** Sorted slot position: splits box rooms cleanly into side-by-side kind columns using shared vertical pitch. */
function sortedSlotInRoom(rb: RoomBox, slotInKind: number, kindCap: number, maxKindCap: number, kind: number, kinds: number, r: number, out: Float64Array, tall = false): void {
  if (rb.circle || kinds <= 1) {
    slotInRoom(rb, slotInKind, Math.max(1, kindCap), r, out, tall);
    return;
  }
  const padX = r * 1.25;
  const padY = r * (tall ? 1.55 : 1.25);
  const gap = Math.min(0.24, rb.w * 0.08);
  const bandW = Math.max(0.1, (rb.w - 2 * padX - gap * (kinds - 1)) / kinds);
  const usableH = Math.max(0.05, rb.h - 2 * padY);
  const pitchX = r * 2.25;
  const pitchY = r * (tall ? 2.85 : 2.2);
  const cols = Math.max(1, Math.floor(bandW / pitchX) + 1);
  const refRows = Math.max(1, Math.ceil(Math.max(1, maxKindCap, kindCap) / cols));
  const stepX = cols > 1 ? Math.min(pitchX, bandW / (cols - 1)) : 0;
  const stepY = refRows > 1 ? Math.min(pitchY, usableH / (refRows - 1)) : 0;
  const col = slotInKind % cols;
  const row = Math.floor(slotInKind / cols);
  const x0 = rb.cx - rb.w / 2 + padX + kind * (bandW + gap);
  out[0] = x0 + (cols > 1 ? col * stepX : bandW * 0.5);
  out[1] = rb.cy - usableH / 2 + row * stepY;
}

const circleGeo = (seg: number) => G.shape(`crowd-disc${seg}`, () => G.extrude(G.circle(0, 0, 0.5, seg), [], 0.02));
const personBodyGeo = (seg: number) => G.shape(`crowd-body2-${seg}`, () => G.extrude(G.link(0.28, 0.38, 0.28, seg).map(([u, v]): [number, number] => [v, u - 0.14]), [], 0.3));

function drawCrowd(n: CNode, kit: Draw): void {
  const { p, raw } = n;
  const { e, m, theme, alpha, flat, sides, put, out, locale } = kit;
  const w = p.run as CrowdWork | undefined;
  if (!w || alpha < 0.004) return;
  const s = w.eval(e);
  const rawRooms = (raw.rooms ?? []) as Props[];
  const pRooms = (p.rooms ?? []) as Props[];
  const R = Math.min(s.rooms, rawRooms.length);
  if (!R) return;

  const home = kit.home() as {
    main?: Many; head?: Many; alt?: Many; altHead?: Many; hole?: Many;
    rbs?: RoomBox[]; p0?: Float64Array; p1?: Float64Array; p2?: Float64Array;
    toneRgb?: RGB[];
  };
  const rbs = (home.rbs ??= []);
  while (rbs.length < R) rbs.push({ cx: 0, cy: 0, cz: 0, w: 2, h: 2, circle: false, hide: 0 });
  const p0 = (home.p0 ??= new Float64Array(2));
  const p1 = (home.p1 ??= new Float64Array(2));
  const p2 = (home.p2 ??= new Float64Array(2));

  const look: Surface = { ...painted, glow: flat * 0.65 };
  const ink = theme.tones.ink;
  const showFrame = raw.frame !== false;
  const showCounts = raw.counts === true;
  let minAreaPerItem = Infinity;

  // Draw room enclosures and labels
  for (let r = 0; r < R; r++) {
    const pr = pRooms[r];
    const rr = rawRooms[r];
    const rb = rbs[r];
    rb.cx = pr.at ? pr.at[0](e) : 0;
    rb.cy = pr.at ? pr.at[1](e) : 0;
    rb.cz = pr.at ? pr.at[2](e) : 0;
    rb.w = Math.max(0.2, pr.size ? pr.size[0](e) : 2);
    rb.h = Math.max(0.2, pr.size ? pr.size[1](e) : 1.8);
    rb.circle = rr.shape === "circle";
    rb.hide = pr.hide ? clamp(num(pr.hide, e, 0), 0, 1) : 0;

    const cap = Math.max(1, s.roomCounts[r], s.hasFrom ? s.fromCounts[r] : 0);
    const area = rb.circle ? Math.PI * (Math.min(rb.w, rb.h) * 0.5) ** 2 : rb.w * rb.h;
    if (area / cap < minAreaPerItem) minAreaPerItem = area / cap;

    if (showFrame) {
      const rTone = (rr.tone as Tone | undefined) ?? "ink";
      const bg = pale(theme.tones[rTone], theme.dark, 0.9);
      const depth = 0.04 + 0.14 * (1 - flat);
      if (rb.circle) {
        const rad = Math.min(rb.w, rb.h) * 0.5;
        put(circleGeo(sides(20, 40)), mul(m, compose([rb.cx, rb.cy, rb.cz - depth * 0.5], [0, 0, 0], [2 * rad, 2 * rad, depth * 8])), alpha * 0.85, 0, { ...painted, glow: flat }, bg);
        const segs = sides(24, 48);
        const rim: number[] = [];
        for (let k = 0; k <= segs; k++) {
          const a = (k / segs) * Math.PI * 2;
          rim.push(rb.cx + rad * Math.cos(a), rb.cy + rad * Math.sin(a), rb.cz + 0.01);
        }
        kit.stroke(rim, alpha * 0.7, 1.8, rTone);
      } else {
        put(G.box(), mul(m, compose([rb.cx, rb.cy, rb.cz - depth * 0.5], [0, 0, 0], [rb.w, rb.h, depth])), alpha * 0.85, 0.02, { ...painted, glow: flat }, bg);
        const [x0, x1, y0, y1] = [rb.cx - rb.w / 2, rb.cx + rb.w / 2, rb.cy - rb.h / 2, rb.cy + rb.h / 2];
        kit.stroke([x0, y0, rb.cz + 0.01, x1, y0, rb.cz + 0.01, x1, y1, rb.cz + 0.01, x0, y1, rb.cz + 0.01, x0, y0, rb.cz + 0.01], alpha * 0.7, 1.8, rTone);
      }
      if (rb.hide > 0.04) {
        const fog = pale(ink, theme.dark, 0.72);
        put(G.box(), mul(m, compose([rb.cx, rb.cy, rb.cz + 0.18], [0, 0, 0], [rb.w + 0.06, rb.h + 0.06, 0.04])), alpha * rb.hide * 0.92, 0.02, { ...painted, glow: 1 }, fog);
      }
    }

    const compiledLab = (p.roomLabels as (Words | undefined)[] | undefined)?.[r];
    if (compiledLab && !showCounts) {
      kit.say([rb.cx, rb.cy + rb.h * 0.5 + 0.12, rb.cz + 0.06], "top", compiledLab, { tone: "ink", key: `rm${r}` });
    } else {
      const baseName = textOf(rr.label, locale);
      if (baseName || showCounts) {
        const capText = baseName && showCounts ? `${baseName}: ${s.presentCounts[r]}` : baseName || String(s.presentCounts[r]);
        kit.say([rb.cx, rb.cy + rb.h * 0.5 + 0.12, rb.cz + 0.06], "top", words(p, capText), { tone: "ink", key: `rm${r}` });
      }
    }
  }

  // Resolve colour palette for kinds (reused array, zero per-frame alloc)
  const rawTones = (raw.tones as Tone[] | undefined) ?? DEFAULT_TONES;
  const toneRgb = (home.toneRgb ??= Array.from<RGB>({ length: MOST_KINDS }));
  for (let k = 0; k < MOST_KINDS; k++) toneRgb[k] = theme.tones[rawTones[k % rawTones.length] ?? DEFAULT_TONES[k % DEFAULT_TONES.length]];

  const autoR = clamp(Math.sqrt(minAreaPerItem) * 0.36, 0.032, 0.16);
  const r = p.r ? clamp(num(p.r, e, autoR), 0.02, 0.3) : autoR;
  const fixedCols = p.cols ? clamp(Math.round(num(p.cols, e, 0)), 0, 200) : 0;
  const sort = clamp(num(p.sort, e, 0), 0, 1);
  const showTrace = raw.trace === true;
  const lookKind = (raw.look as string | undefined) ?? "dots";
  const isPeople = lookKind === "people";
  const isBox = lookKind === "boxes";
  const isPart = lookKind === "parts";

  // Shared max kind capacity across rooms so side-by-side sorted rooms share the exact same vertical row spacing
  let maxKindCap = 1;
  if (sort > 1e-4) {
    for (let rm = 0; rm < R; rm++) {
      for (let k = 0; k < s.kinds; k++) {
        const kc = s.roomKindCounts[rm * MOST_KINDS + k];
        if (kc > maxKindCap) maxKindCap = kc;
      }
    }
  }

  const main = (home.main ??= new Many());
  const head = isPeople ? (home.head ??= new Many()) : undefined;
  // Secondary shape / hollow cutout batches so kind 1+ differs from kind 0 by shape/outline, not only colour
  const alt = (home.alt ??= new Many());
  const hole = (home.hole ??= new Many());
  const altHead = isPeople ? (home.altHead ??= new Many()) : undefined;
  main.n = 0;
  alt.n = 0;
  hole.n = 0;
  if (head) head.n = 0;
  if (altHead) altHead.n = 0;

  const d = 2 * r;
  const dz = isPart ? d * 0.25 : isBox ? d * (1 - 0.65 * flat) : d;
  const pageCol: RGB = theme.dark ? [0.15, 0.155, 0.165] : [0.94, 0.945, 0.95];

  const emitItem = (x: number, y: number, z: number, col: RGB, a: number, isAlt: boolean): void => {
    if (a < 0.01) return;
    if (isPeople) {
      main.add(m, x, y - r * 0.34, z, d * 0.92, d * 0.85, d * (0.6 - 0.42 * flat), col, a);
      head!.add(m, x, y + r * 0.56, z, d * 0.52, d * 0.52, d * 0.52, col, a);
      if (isAlt) {
        hole.add(m, x, y - r * 0.34, z + d * 0.22, d * 0.46, d * 0.44, d * 0.26, pageCol, a);
        altHead!.add(m, x, y + r * 0.56, z + d * 0.26, d * 0.25, d * 0.25, d * 0.25, pageCol, a);
      }
    } else if (isAlt && !isBox && !isPart) {
      alt.add(m, x, y, z, d * 0.86, d * 0.86, dz * 0.86, col, a, r * 0.2);
    } else {
      main.add(m, x, y, z, d, d, dz, col, a, isBox ? r * 0.16 : 0);
      if (isAlt) hole.add(m, x, y, z + dz * 0.45, d * 0.48, d * 0.48, dz * 0.25, pageCol, a);
    }
  };

  for (let i = 0; i < s.live; i++) {
    const rm = s.curRoom[i];
    const rb = rbs[rm];
    const k = s.kindArr[i];
    const col = toneRgb[k];
    const cap = Math.max(1, s.roomCounts[rm]);

    // Destination slot (interpolated between unsorted and sorted)
    slotInRoom(rb, s.slotU[i], cap, r, p0, isPeople, fixedCols);
    if (sort > 1e-4) {
      const kIdx = rm * MOST_KINDS + k;
      const kCap = Math.max(1, s.roomKindCounts[kIdx]);
      const inKind = s.slotS[i] - s.roomKindOffset[kIdx];
      sortedSlotInRoom(rb, inKind, kCap, maxKindCap, k, s.kinds, r, p1, isPeople);
      p0[0] = mix(p0[0], p1[0], sort);
      p0[1] = mix(p0[1], p1[1], sort);
    }

    let x = p0[0];
    let y = p0[1];
    let z = rb.cz + 0.05;
    let vis = 1 - rb.hide;
    const isAlt = k % 2 === 1;

    // Smooth arc when moving from another room (+ optional pale trace left behind in starting room)
    if (s.hasFrom && s.prevRoom[i] !== rm) {
      const rawP = clamp(s.progArr[i], 0, 1);
      const g = ease(rawP);
      const fr = rbs[s.prevRoom[i]];
      slotInRoom(fr, s.fromSlotU[i], Math.max(1, s.fromCounts[s.prevRoom[i]]), r, p2, isPeople, fixedCols);
      if (showTrace && rawP > 0.02) {
        emitItem(p2[0], p2[1], fr.cz + 0.03, col, alpha * 0.28 * (1 - fr.hide), isAlt);
      }
      const lift = Math.sin(Math.PI * g);
      x = mix(p2[0], x, g);
      y = mix(p2[1], y, g) + 0.45 * lift;
      z = mix(fr.cz, rb.cz, g) + 0.05 + 0.22 * lift;
      vis = mix(1 - fr.hide, 1 - rb.hide, g);
    }

    emitItem(x, y, z, col, alpha * vis, isAlt);
  }

  const seg = sides(8, s.live > 400 ? 10 : 14);
  if (main.n) {
    const geo = isPeople ? personBodyGeo(sides(6, 10)) : isBox ? G.box() : isPart ? circleGeo(seg) : G.ball(seg);
    out.push({ t: "mesh", node: n.id, geo, n: main.n, m: main.m, c: main.c, b: main.b, look, glass: false });
  }
  if (head?.n) {
    out.push({ t: "mesh", node: n.id, geo: G.ball(seg), n: head.n, m: head.m, c: head.c, b: head.b, look, glass: false });
  }
  if (alt.n) {
    out.push({ t: "mesh", node: n.id, geo: G.box(), n: alt.n, m: alt.m, c: alt.c, b: alt.b, look, glass: false });
  }
  if (hole.n) {
    const holeGeo = isPeople ? personBodyGeo(sides(6, 10)) : isBox ? G.box() : circleGeo(seg);
    out.push({ t: "mesh", node: n.id, geo: holeGeo, n: hole.n, m: hole.m, c: hole.c, b: hole.b, look: { ...painted, glow: 1 }, glass: false });
  }
  if (altHead?.n) {
    out.push({ t: "mesh", node: n.id, geo: G.ball(seg), n: altHead.n, m: altHead.m, c: altHead.c, b: altHead.b, look: { ...painted, glow: 1 }, glass: false });
  }

  // Node-level label above the first room
  if (n.label) kit.words([rbs[0].cx, rbs[0].cy + rbs[0].h * 0.5 + 0.4, rbs[0].cz + 0.08], "top");
}

// ------------------------------------------------------------------ vocabulary export

const SERIES = (what: string) => ({ ...expr(what), or: list(expr(), what, { min: 1, max: MOST_ITEMS }) });

export const stats: Vocab = {
  name: "Chance and statistics",
  types: {
    springFit: {
      doc: "A rigid rod on posts (rod mode) or a sliding trolley on a rail (trolley mode), tethered by springs to measured points. Vertical Hooke springs rest at the exact least-squares line; constant-tension cords (loss: l1) rest at the median line. Readouts: <id>_intercept(), <id>_slope(), <id>_sse(), <id>_energy(), <id>_r2(), <id>_center(), <id>_ghostSlope(), <id>_ghostIntercept(), <id>_leverage(i), <id>_resid(i). Ports: centroid, left, right, trolley.",
      fields: {
        mode: one(["rod", "trolley"], "rod by default: 2D line fit. trolley: 1D horizontal rail with a free or clamped centre"),
        x: req(SERIES("Horizontal positions of the points: a formula of i, or a list of numbers")),
        y: SERIES("Vertical positions of the points (for rod mode): a formula of i, or a list of numbers"),
        count: expr("Number of points, up to 200 (defaults to the length of x when x is a list)"),
        loss: one(["l2", "l1"], "l2 by default (coil springs, least squares). l1: constant-tension weights (median regression)"),
        size: f("point", "Width and height in scene units, [6, 3.6] for rod and [6, 1.2] for trolley"),
        xRange: f("span", "Horizontal data range [lo, hi]; auto-fitted when omitted"),
        yRange: f("span", "Vertical data range [lo, hi]; auto-fitted when omitted"),
        clamp: expr("Fixed x position of the post in trolley mode (disables free sliding)"),
        anchor: expr("Reference x position in trolley mode; adds a copper difference spring to the free trolley"),
        mark: expr("0-based index of one point to highlight in accent colour"),
        ghost: f("bool", "Draws a dashed reference rod fitted without the marked point"),
        fulcrum: f("bool", "Draws a brass fulcrum triangle at the centroid on the rod (true by default)"),
        settle: expr("Relaxation clock (such as t) so the rod or trolley swings physically to rest; omit for immediate equilibrium"),
        start: f("span", "Starting [intercept, slope] for rod or [c0, 0] for trolley when settle is used"),
        bounce: expr("Spring overshoot while settling, 0 to 0.6"),
        turns: f("number", "Coil turns per spring, 7 by default"),
        tone: one(TONES, "Colour of the rod or trolley, velocity by default"),
        springTone: one(TONES, "Colour of the springs, accent by default"),
        pointTone: one(TONES, "Colour of the studs or marbles, ink by default"),
      },
      locals: ["i"],
      whole: true,
      sign: "line",
      tone: "velocity",
      start: { x: [0, 1, 2, 3, 4], y: [1.1, 2.0, 2.8, 4.1, 4.9], size: [1.6, 1.1] },
      words: "regression least squares leverage outlier line fit springs trolley mean median variance",
    },
    crowd: {
      doc: "A collection of discrete items (dots, people, boxes or parts) packed into named rooms. Items can move smoothly between rooms, carry a class colour, sort into sub-piles and sit behind a cover. Readouts: <id>_total(), <id>_in(room), <id>_kind_in(room, kind), <id>_share(room, kind). Ports: one port per room id (or room0, room1, ...).",
      fields: {
        count: req(expr("Number of items, up to 2000")),
        rooms: req(list(obj({
          id: f("string", "Port name for this room"),
          at: req(vec("Centre [x, y] or [x, y, z]")),
          size: req(f("point", "Width and height [w, h]")),
          shape: one(["box", "circle"], "box by default"),
          label: text("Title above this room"),
          tone: one(TONES, "Tint of this room"),
          hide: expr("0 visible, 1 covered"),
        }), "Rooms that hold the items", { min: 1, max: MOST_ROOMS })),
        where: expr("Room index (0, 1, ...) of item i; 0 by default"),
        from: expr("Previous room index of item i when moving between rooms"),
        progress: expr("Transition from `from` to `where`, 0 to 1 (may use i)"),
        kind: expr("Class index (0, 1, ...) of item i for colour and sorting"),
        sort: expr("0 keeps arrival order, 1 separates items by `kind` inside each room"),
        shown: expr("How many items have appeared so far, `count` by default"),
        look: one(["dots", "people", "boxes", "parts"], "dots by default"),
        r: expr("Item radius; chosen automatically when omitted"),
        cols: expr("Fixed columns per room for identical grid spacing across rooms"),
        tones: list(one(TONES), "Colours for each class (0, 1, ...)"),
        frame: f("bool", "Draws room outlines (true by default)"),
        counts: f("bool", "Shows live counts of items currently in each room beside room titles"),
        trace: f("bool", "Leaves a pale copy of each item in its starting room after it moves"),
      },
      locals: ["i"],
      whole: true,
      sign: "dot",
      tone: "velocity",
      start: { count: 24, rooms: [{ id: "a", at: [-0.45, 0], size: [0.75, 0.7], label: "A" }, { id: "b", at: [0.45, 0], size: [0.75, 0.7], label: "B" }], where: "i % 2", kind: "i % 3 == 0" },
      words: "population sample crowd people particles molecules rooms groups bayes simpson survivorship markov",
    },
    pile: {
      doc: "Stacked balls or blocks that fall and pile up by value into columns along a floor, with an optional threshold gate, reference line, mean fulcrum and theoretical density curve. Readouts: <id>_count(), <id>_mean(), <id>_sd(), <id>_above(), <id>_below(), <id>_over(), <id>_under(), <id>_value(i). Ports: left, right, mean, cut, mark, top.",
      fields: {
        values: req(SERIES("Value of item i: a formula of i (such as xbar[i] or rnorm(i, 1)), or a list of numbers")),
        count: expr("Total number of items, up to 2000 (defaults to the length of values when a list)"),
        shown: expr("How many items have arrived so far, `count` by default; tie to t for falling balls"),
        born: SERIES("Arrival time of item i for gravity drop"),
        clock: expr("Current time when `born` is used, `t` by default"),
        range: f("span", "Horizontal value range [lo, hi]; auto-fitted when omitted"),
        step: expr("Bin width in value units; chosen automatically when omitted"),
        size: f("point", "Width and height in scene units, [6, 3.2] by default"),
        cut: expr("Vertical threshold value; items strictly above it take `aboveTone`"),
        mark: expr("Vertical reference line value (such as a true mean)"),
        fulcrum: f("bool", "Draws a small fulcrum triangle under the floor at the sample mean"),
        clip: f("bool", "Keep out-of-range values off the floor instead of stacking them at the edge; read counts with _over() and _under()"),
        cap: expr("Shared peak bin count for vertical scaling so two piles keep identical ball size and height"),
        density: expr("Optional theoretical density curve f(px) overlaid on the pile (uses px)"),
        densityScale: expr("Manual vertical scale for `density`; auto-scaled to match pile area when omitted"),
        look: one(["balls", "blocks"], "balls by default"),
        gap: expr("Gap between neighbouring columns as a share of column width, 0.06 by default (0 touches)"),
        r: expr("Item radius; auto-sized when omitted"),
        floor: f("bool", "Draws the baseline floor (true by default)"),
        tone: one(TONES, "Colour of items, velocity by default"),
        aboveTone: one(TONES, "Colour of items above `cut`, force by default"),
        markTone: one(TONES, "Colour of the reference line, muted by default"),
        cutTone: one(TONES, "Colour of the cut gate, accent by default"),
      },
      locals: ["i", "px"],
      whole: true,
      sign: "dot",
      tone: "velocity",
      start: { values: "rnorm(i, 1)", count: 40, range: [-3, 3], step: 0.4, size: [1.6, 1.0] },
      words: "histogram dot plot distribution samples balls grains pile clt bell curve threshold",
    },
  },
  model: statsModel,
  gives: ["intercept", "slope", "sse", "energy", "r2", "center", "ghostSlope", "ghostIntercept", "leverage", "resid", "in", "share", "kind_in", "total", "count", "mean", "sd", "above", "below", "over", "under", "value"],
  compile: (n, c) => {
    const run = c.program.runs.get(n.id) as (FitWork | PileWork | CrowdWork) | undefined;
    if (!run) return;
    n.p.run = run;
    run.deps.forEach((d) => c.deps.add(d));
    if (n.type === "crowd" && Array.isArray(n.raw.rooms)) {
      n.p.roomLabels = (n.raw.rooms as Props[]).map((r, i) => (r.label !== undefined ? c.say(r.label, `rooms.${i}.label`) : undefined));
    }
  },
  ports: (n) => {
    if (n.type === "springFit") return ["centroid", "left", "right", "trolley"];
    if (n.type === "pile") return ["left", "right", "mean", "cut", "mark", "top"];
    if (n.type === "crowd") {
      const rooms = Array.isArray(n.raw.rooms) ? (n.raw.rooms as Props[]) : [];
      return rooms.map((r, i) => (typeof r.id === "string" && r.id ? r.id : `room${i}`));
    }
    return undefined;
  },
  place: (n, port, e) => {
    if (!port) return;
    if (n.type === "springFit") {
      const w = n.p.run as FitWork | undefined;
      if (!w) return;
      const s = w.eval(e);
      const [W, H] = fitDims(n, e, s.n);
      const [hw, hh] = [W / 2, H / 2];
      const railY = -hh + (s.hasAnchor && !s.clamped ? 0.36 : 0.14);
      const X = (v: number) => -hw + ((v - s.xLo) / (s.xHi - s.xLo)) * W;
      const Y = (v: number) => -hh + ((v - s.yLo) / (s.yHi - s.yLo)) * H;
      if (port === "left") return { at: [-hw, s.isRod ? clamp(Y(s.a + s.b * s.xLo), -hh, hh) : railY, 0] as V3, out: [-1, 0, 0] };
      if (port === "right") return { at: [hw, s.isRod ? clamp(Y(s.a + s.b * s.xHi), -hh, hh) : railY, 0] as V3, out: [1, 0, 0] };
      if (port === "centroid") return { at: [clamp(X(s.xMean), -hw, hw), s.isRod ? clamp(Y(s.a + s.b * s.xMean), -hh, hh) : railY, 0] as V3, out: [0, 1, 0] };
      if (port === "trolley") return { at: [clamp(X(s.isRod ? s.xMean : s.a), -hw, hw), s.isRod ? clamp(Y(s.a + s.b * s.xMean), -hh, hh) : railY, 0] as V3, out: [0, 1, 0] };
      return null;
    }
    if (n.type === "pile") {
      const w = n.p.run as PileWork | undefined;
      if (!w) return;
      const s = port === "mean" || port === "mark" ? w.summary(e) : w.eval(e);
      const [W, H] = pileDims(n, e);
      const [hw, hh] = [W / 2, H / 2];
      const X = (v: number) => -hw + ((v - s.lo) / (s.hi - s.lo)) * W;
      if (port === "left") return { at: [-hw, -hh, 0] as V3, out: [-1, 0, 0] };
      if (port === "right") return { at: [hw, -hh, 0] as V3, out: [1, 0, 0] };
      if (port === "top") return { at: [0, hh, 0] as V3, out: [0, 1, 0] };
      if (port === "mean") return { at: [clamp(X(s.mean), -hw, hw), -hh, 0] as V3, out: [0, -1, 0] };
      if (port === "cut") return { at: [clamp(X(s.cut), -hw, hw), hh + 0.14, 0] as V3, out: [0, 1, 0] };
      if (port === "mark") return { at: [clamp(X(n.p.mark ? num(n.p.mark, e, s.mean) : s.mean), -hw, hw), hh, 0] as V3, out: [0, 1, 0] };
      return null;
    }
    if (n.type === "crowd") {
      const rawRooms = (n.raw.rooms ?? []) as Props[];
      const pRooms = (n.p.rooms ?? []) as Props[];
      const idx = rawRooms.findIndex((r, i) => (typeof r.id === "string" && r.id ? r.id : `room${i}`) === port);
      if (idx < 0 || !pRooms[idx]) return null;
      const pr = pRooms[idx];
      return { at: [pr.at ? pr.at[0](e) : 0, pr.at ? pr.at[1](e) : 0, pr.at ? pr.at[2](e) : 0] as V3, out: [0, 1, 0] };
    }
    return undefined;
  },
  draw: (n, kit) => {
    if (n.type === "springFit") return drawSpringFit(n, kit);
    if (n.type === "pile") return drawPile(n, kit);
    if (n.type === "crowd") return drawCrowd(n, kit);
  },
};
