/**
 * Named moments on the time bar, and automatic slow motion around solver events and moments.
 * A document that says nothing gets marks for its named events and keeps constant speed.
 */
import type { Env, Fn, Scope } from "./expr.ts";
import { clamp } from "./math.ts";
import type { Program, Run, Sim } from "./model.ts";
import type { Issue, StemDoc, StemEvent, Text, TimeMoment, TimeSlow } from "./types.ts";

/** One crossing of a solver event, recorded during solving. */
export type EventHit = {
  /** Index in doc.events */
  event: number;
  /** Exact time of the crossing */
  t: number;
};

/** A compiled entry of time.moments. */
export type CMoment = {
  raw: TimeMoment;
  at: Fn;
  deps: number[];
};

/** One mark shown on the time bar, with an optional slow-motion window. */
export type Moment = {
  t: number;
  label: Text;
  kind: "event" | "moment";
  index: number;
  slow?: { from: number; to: number; factor: number };
};

/** Speed multiplier applied during automatic slow motion. */
export type SlowState = {
  /** Speed share in (0, 1]; 1 means normal speed */
  factor: number;
  /** Moment causing the slowdown, or null at normal speed */
  moment: Moment | null;
};

const DEFAULT_FACTOR = 0.2;
const MAX_MARKS = 12;
const MAX_EVENT_MARKS = 6;
const MAX_EVENT_SLOWS = 3;
const MAX_SLOW_SHARE = 0.45;
const BEFORE_SHARE = 0.25;

const firstSentence = (s: string): string => {
  const m = /^[^.!?\n]+/.exec(s.trim());
  return (m ? m[0] : s).trim();
};

/** Short name of an event for the time bar, or undefined when the event is unnamed. */
export function eventLabel(ev: StemEvent): Text | undefined {
  if (ev.label !== undefined) {
    if (typeof ev.label === "string") return ev.label.trim() || undefined;
    return Object.values(ev.label).some((s) => s.trim()) ? ev.label : undefined;
  }
  if (ev.about === undefined) return undefined;
  if (typeof ev.about === "string") return firstSentence(ev.about) || undefined;
  const out = Object.fromEntries(Object.entries(ev.about).map(([k, v]) => [k, firstSentence(v)]));
  return Object.values(out).some(Boolean) ? out : undefined;
}

const badFactor = (v: number) => !(v >= 0.05 && v < 1);

/** Compiles `time.moments` and validates slow-motion settings on `time` and `events`. */
export function compileMoments(
  doc: StemDoc,
  scope: Scope,
  moving: ReadonlySet<number>,
  varMoves: (slot: number) => boolean,
  tryCompile: (src: unknown, scope: Scope, path: string, issues: Issue[]) => { f: Fn; deps: Set<number> } | null,
  issues: Issue[],
): CMoment[] {
  const err = (path: string, message: string, hint?: string) => issues.push({ level: "error", path, message, hint });
  const checkWindow = (o: { factor?: number; span?: number; before?: number; after?: number }, path: string) => {
    if (o.factor !== undefined && badFactor(o.factor)) err(`${path}.factor`, "Must be between 0.05 and 1", "Try 0.15 or 0.2");
    if (o.span !== undefined && !(o.span > 0)) err(`${path}.span`, "Must be above 0");
    if (o.before !== undefined && !(o.before >= 0)) err(`${path}.before`, "Must be 0 or above");
    if (o.after !== undefined && !(o.after >= 0)) err(`${path}.after`, "Must be 0 or above");
    if (o.before !== undefined && o.after !== undefined && o.before + o.after <= 0) err(`${path}.after`, "The window has no length", "Give before or after a value above 0");
  };
  const checkSlow = (s: boolean | number | TimeSlow | undefined, path: string) => {
    if (typeof s === "number" && badFactor(s)) err(path, "Must be between 0.05 and 1", "Try 0.15 or 0.2");
    else if (typeof s === "object" && s !== null) checkWindow(s, path);
  };
  checkSlow(doc.time?.slow, "time.slow");
  (doc.events ?? []).forEach((ev, i) => checkSlow(ev.slow, `events.${i}.slow`));
  return (doc.time?.moments ?? []).flatMap((m, i) => {
    const path = `time.moments.${i}`;
    checkSlow(m.slow, `${path}.slow`);
    checkWindow(m, path);
    const c = tryCompile(m.at, scope, `${path}.at`, issues);
    if (!c) return [];
    if ([...c.deps].some((s) => moving.has(s) || varMoves(s))) {
      err(`${path}.at`, "A moment cannot depend on t or on a state", "Use parameters and formulas made of them");
      return [];
    }
    return [{ raw: m, at: c.f, deps: [...c.deps] }];
  });
}

type GlobalSlow = {
  off: boolean;
  on: boolean;
  events: boolean;
  factor: number;
  span?: number;
  before?: number;
  after?: number;
};

function globalSlow(doc: StemDoc): GlobalSlow {
  const s = doc.time?.slow;
  if (s === false) return { off: true, on: false, events: false, factor: DEFAULT_FACTOR };
  if (s === undefined) return { off: false, on: false, events: false, factor: DEFAULT_FACTOR };
  if (s === true) return { off: false, on: true, events: true, factor: DEFAULT_FACTOR };
  if (typeof s === "number") return { off: false, on: true, events: true, factor: clamp(s, 0.05, 0.95) };
  return {
    off: false,
    on: true,
    events: s.events !== false,
    factor: s.factor === undefined ? DEFAULT_FACTOR : clamp(s.factor, 0.05, 0.95),
    span: s.span,
    before: s.before,
    after: s.after,
  };
}

/** True when the document can slow down automatically at some event or moment. */
export function hasAutoSlow(doc: StemDoc): boolean {
  const g = globalSlow(doc);
  if (g.off) return false;
  if (g.on) return true;
  if ((doc.events ?? []).some((e) => e.slow !== undefined && e.slow !== false)) return true;
  if ((doc.time?.moments ?? []).some((m) => m.slow !== undefined && m.slow !== false)) return true;
  return false;
}

type RawCandidate = {
  t: number;
  label: Text;
  kind: "event" | "moment";
  index: number;
  factor: number | null;
  span?: number;
  before?: number;
  after?: number;
};

function resolveFactor(own: boolean | number | undefined, g: GlobalSlow, allowGlobal: boolean): number | null {
  if (g.off || own === false) return null;
  if (typeof own === "number") return clamp(own, 0.05, 0.95);
  if (own === true) return g.factor;
  return allowGlobal ? g.factor : null;
}

function windowFor(
  t: number,
  duration: number,
  rate: number,
  factor: number,
  own: { span?: number; before?: number; after?: number },
  g: GlobalSlow,
): { from: number; to: number; factor: number } | undefined {
  const defSpan = clamp(0.4 * Math.abs(rate || 1), duration * 0.02, duration * 0.14);
  const span = own.span ?? g.span ?? defSpan;
  const before = own.before ?? g.before ?? span * BEFORE_SHARE;
  const after = own.after ?? g.after ?? (own.before !== undefined && own.span !== undefined ? Math.max(0, own.span - own.before) : span * (1 - BEFORE_SHARE));
  const from = clamp(t - before, 0, duration);
  const to = clamp(t + after, 0, duration);
  return to - from > duration * 1e-6 ? { from, to, factor } : undefined;
}

function buildMoments(p: Program, e: Env, run: Run | null, duration: number): readonly Moment[] {
  if (!(duration > 0)) return [];
  const { doc } = p;
  const g = globalSlow(doc);
  const rate = doc.time?.rate ?? 1;
  const raw: RawCandidate[] = [];

  for (let i = 0; i < p.moments.length; i++) {
    const cm = p.moments[i];
    const t = cm.at(e);
    if (!Number.isFinite(t) || t < 0 || t > duration) continue;
    raw.push({
      t,
      label: cm.raw.label,
      kind: "moment",
      index: i,
      factor: resolveFactor(cm.raw.slow, g, g.on),
      span: cm.raw.span,
      before: cm.raw.before,
      after: cm.raw.after,
    });
  }

  const events = doc.events ?? [];
  for (const hit of run?.hits ?? []) {
    if (!(hit.t >= 0 && hit.t <= duration)) continue;
    const ev = events[hit.event];
    if (!ev) continue;
    const label = eventLabel(ev);
    if (!label) continue;
    raw.push({
      t: hit.t,
      label,
      kind: "event",
      index: hit.event,
      factor: resolveFactor(ev.slow, g, g.on && g.events),
    });
  }

  if (!raw.length) return [];
  // Authored moments win ties against solver events at the same instant.
  raw.sort((a, b) => a.t - b.t || (a.kind === b.kind ? a.index - b.index : a.kind === "moment" ? -1 : 1));

  // Merge simultaneous or nearly simultaneous hits (e.g. two crates slipping together).
  const sameTime = Math.max(duration * 0.015, 1e-4);
  const merged: RawCandidate[] = [];
  for (const c of raw) {
    const prev = merged.at(-1);
    if (prev && c.t - prev.t <= sameTime) {
      if (c.factor !== null && (prev.factor === null || c.factor < prev.factor)) {
        prev.factor = c.factor;
        prev.span ??= c.span;
        prev.before ??= c.before;
        prev.after ??= c.after;
      }
      continue;
    }
    merged.push({ ...c });
  }

  // Thin dense rows of the same event (such as a bouncing ball) so marks stay readable.
  const minGap = duration * 0.035;
  const perEvent = new Map<number, { count: number; lastT: number; slows: number; lastSlowTo: number }>();
  const kept: Moment[] = [];
  let totalSlow = 0;

  for (const c of merged) {
    if (kept.length >= MAX_MARKS && c.kind === "event") continue;
    let state = c.kind === "event" ? perEvent.get(c.index) : undefined;
    if (c.kind === "event") {
      if (!state) perEvent.set(c.index, (state = { count: 0, lastT: -Infinity, slows: 0, lastSlowTo: -Infinity }));
      if (state.count >= MAX_EVENT_MARKS || c.t - state.lastT < minGap) continue;
      state.count++;
      state.lastT = c.t;
    }

    let slow: Moment["slow"];
    if (c.factor !== null) {
      const win = windowFor(c.t, duration, rate, c.factor, c, g);
      if (win) {
        const len = win.to - win.from;
        const denseEvent = state && (state.slows >= MAX_EVENT_SLOWS || win.from < state.lastSlowTo + len * 0.5);
        const withinBudget = totalSlow === 0 ? len <= duration * 0.5 : totalSlow + len <= duration * MAX_SLOW_SHARE;
        if (!denseEvent && withinBudget) {
          slow = win;
          totalSlow += len;
          if (state) {
            state.slows++;
            state.lastSlowTo = win.to;
          }
        }
      }
    }

    kept.push({ t: c.t, label: c.label, kind: c.kind, index: c.index, ...(slow && { slow }) });
  }

  return kept;
}

type Cache = { run: Run | null; duration: number; vals: Float64Array; list: readonly Moment[] };
const cache = new WeakMap<Sim, Cache>();

/** All moments of a solved simulation for its current settings, cached with zero per-frame allocation. */
export function momentsOf(sim: Sim): readonly Moment[] {
  const { p, e } = sim;
  if (!p.moments.length && !p.events.length) return EMPTY;
  sim.ready();
  const duration = sim.duration;
  const run = sim.run;
  const prev = cache.get(sim);
  if (prev && prev.run === run && prev.duration === duration) {
    let same = true;
    for (let i = 0; i < p.momentDeps.length; i++) {
      if (prev.vals[i] !== e[p.momentDeps[i]]) {
        same = false;
        break;
      }
    }
    if (same) return prev.list;
  }
  const vals = prev && prev.vals.length === p.momentDeps.length ? prev.vals : new Float64Array(p.momentDeps.length);
  for (let i = 0; i < p.momentDeps.length; i++) vals[i] = e[p.momentDeps[i]];
  const list = buildMoments(p, e, run, duration);
  cache.set(sim, { run, duration, vals, list });
  return list;
}

const EMPTY: readonly Moment[] = [];
const NORMAL: SlowState = { factor: 1, moment: null };
const smoothstep = (x: number) => x * x * (3 - 2 * x);

/**
 * Speed multiplier at time `t`. Smoothly eases into and out of each slow window without allocating.
 * Overlapping windows take the slower factor rather than multiplying.
 */
export function slowAt(moments: readonly Moment[], t: number, out?: SlowState): SlowState {
  let factor = 1;
  let active: Moment | null = null;
  let bestDist = Infinity;
  for (let i = 0; i < moments.length; i++) {
    const m = moments[i];
    const s = m.slow;
    if (!s || t < s.from || t > s.to) continue;
    const span = s.to - s.from;
    if (!(span > 0)) continue;
    const u = (t - s.from) / span;
    // Ease in across the first 20%, hold steady across the event, ease out across the last 25%.
    const blend = u < 0.2 ? smoothstep(u / 0.2) : u > 0.75 ? smoothstep((1 - u) / 0.25) : 1;
    const f = 1 - (1 - s.factor) * blend;
    if (f < factor) factor = f;
    if (blend > 0.01) {
      const d = Math.abs(t - m.t);
      if (d < bestDist) {
        bestDist = d;
        active = m;
      }
    }
  }
  if (!out) return active && factor < 0.999 ? { factor, moment: active } : NORMAL;
  out.factor = active && factor < 0.999 ? factor : 1;
  out.moment = out.factor < 0.999 ? active : null;
  return out;
}

/** Moments a reader may see right now. Future marks stay hidden while a story question waits or lies ahead. */
export function visibleMoments(moments: readonly Moment[], t: number, asking: boolean, ahead: boolean): readonly Moment[] {
  if (!moments.length || asking) return EMPTY;
  if (!ahead) return moments;
  return moments.filter((m) => m.t <= t + 1e-9);
}

/** Next or previous moment relative to `t`, or null at either end. */
export function stepMoment(moments: readonly Moment[], t: number, dir: -1 | 1, duration: number): Moment | null {
  if (!moments.length) return null;
  const eps = Math.max(duration * 0.004, 1e-4);
  if (dir > 0) {
    for (let i = 0; i < moments.length; i++) if (moments[i].t > t + eps) return moments[i];
    return null;
  }
  for (let i = moments.length - 1; i >= 0; i--) if (moments[i].t < t - eps) return moments[i];
  return null;
}
