/**
 * Queues, worked out from one event to the next. The random numbers come from a seed, so a run is always
 * the same, and a change of one rate keeps the luck of every customer. Nothing here knows how it is drawn.
 */
import { rand, Scope, spend, type Compiled, type Env, type Fn } from "./expr.ts";
import type { StemDoc } from "./types.ts";

export type Order = "first" | "last" | "shortest" | "priority";
/** One turn of a customer: into the line, to a server, and away. Most have one, and several when servers share their time. */
export type Visit = { who: number; join: number; start: number; end: number; server: number; line: number; /** The turn before this one */ last: number; /** Comes back for another */ again: boolean };
export type Load = {
  arrive: number[]; work: number[]; rank?: number[]; until: number;
  servers: number; order: Order; slice: number; change: number; room: number;
  /** Every server has a line of its own. Which one a customer takes */
  own: boolean; seed: number;
};
export type Run = {
  visits: Visit[];
  /** The first and the last turn of each customer, -1 for one that is turned away */
  first: number[]; final: number[]; arrive: number[]; work: number[];
  /** Moments at which something changes, and what is true from then on */
  at: number[]; waiting: number[]; busy: number[];
  /** Integrals of both up to that moment */
  sumWaiting: number[]; sumBusy: number[];
  servers: number; until: number; lanes: number;
};

export function simulate(q: Load): Run {
  const { arrive, work, until, servers, slice, change, room } = q;
  const lanes = q.own ? servers : 1;
  const run: Run = { visits: [], first: arrive.map(() => -1), final: arrive.map(() => -1), arrive, work, at: [0], waiting: [0], busy: [0], sumWaiting: [0], sumBusy: [0], servers, until, lanes };
  const { visits } = run;
  const left = work.slice();
  const lines: number[][] = Array.from({ length: lanes }, () => []);
  /** The turn at each server */
  const on = Array.from({ length: servers }, () => -1);
  /** Whom it had before */
  const had = Array.from({ length: servers }, () => -1);
  const join = (who: number, t: number, last: number, line: number) => {
    const v = visits.push({ who, join: t, start: Infinity, end: Infinity, server: -1, line, last, again: false }) - 1;
    if (last < 0) run.first[who] = v;
    else visits[last].again = true;
    run.final[who] = v;
    lines[line].push(v);
  };
  /** Which of a line goes next */
  const next = (line: number[]) => {
    let best = 0;
    if (q.order === "last") best = line.length - 1;
    else if (q.order !== "first") for (let i = 1; i < line.length; i++) {
      const [a, b] = [visits[line[i]].who, visits[line[best]].who];
      if (q.order === "shortest" ? left[a] < left[b] - 1e-12 : (q.rank?.[a] ?? 0) > (q.rank?.[b] ?? 0)) best = i;
    }
    return line.splice(best, 1)[0];
  };
  const note = (t: number) => {
    const k = run.at.length - 1;
    const [w, b] = [lines.reduce((n, l) => n + l.length, 0), on.reduce((n, v) => n + +(v >= 0), 0)];
    if (t > run.at[k]) {
      run.sumWaiting.push(run.sumWaiting[k] + run.waiting[k] * (t - run.at[k]));
      run.sumBusy.push(run.sumBusy[k] + run.busy[k] * (t - run.at[k]));
      run.at.push(t);
      run.waiting.push(w);
      run.busy.push(b);
    } else [run.waiting[k], run.busy[k]] = [w, b];
  };
  for (let i = 0; ; ) {
    let t = i < arrive.length ? arrive[i] : Infinity;
    for (const v of on) if (v >= 0) t = Math.min(t, visits[v].end);
    if (!(t <= until)) break;
    // Who is done makes room first, then come the new ones, and then those who need another turn
    const back: number[] = [];
    on.forEach((v, s) => {
      if (v < 0 || visits[v].end > t) return;
      const { who } = visits[v];
      // Late in a run a short job is lost in rounding, so what is left is never the difference of two moments
      if (left[who] > slice * (1 + 1e-9)) {
        left[who] -= slice;
        back.push(v);
      } else left[who] = 0;
      on[s] = -1;
    });
    for (; i < arrive.length && arrive[i] <= t; i++) {
      const line = q.own ? Math.min(lanes - 1, Math.floor(rand(i, q.seed + 7) * lanes)) : 0;
      const free = q.own ? +(on[line] < 0) : on.reduce((n, v) => n + +(v < 0), 0);
      if (lines[line].length < room + free) join(i, t, -1, line);
    }
    for (const v of back) join(visits[v].who, t, v, visits[v].line);
    for (let s = 0; s < servers; s++) {
      const line = lines[q.own ? s : 0];
      if (on[s] >= 0 || !line.length) continue;
      const v = next(line);
      const c = visits[v];
      // A server needs a moment to turn to somebody else
      const swap = had[s] >= 0 && had[s] !== c.who ? change : 0;
      had[s] = c.who;
      c.server = s;
      c.start = t + swap;
      c.end = c.start + (left[c.who] > slice * (1 + 1e-9) ? slice : left[c.who]);
      on[s] = v;
    }
    note(t);
  }
  note(until);
  return run;
}

/** The last entry that is not after t. */
export function placeIn(at: ArrayLike<number>, t: number): number {
  let [lo, hi] = [0, at.length - 1];
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (at[m] <= t) lo = m;
    else hi = m - 1;
  }
  return lo;
}
const integral = (r: Run, of: "waiting" | "busy", t: number) => {
  const k = placeIn(r.at, t);
  return (of === "waiting" ? r.sumWaiting : r.sumBusy)[k] + r[of][k] * Math.max(0, Math.min(t, r.until) - r.at[k]);
};
/** Everyone who has left by t, or not (`done` false): the sum over them of a value. */
const over = (r: Run, t: number, f: (who: number, end: number) => number) => {
  let [n, s] = [0, 0];
  for (let i = 0; i < r.arrive.length && r.arrive[i] <= t; i++) {
    const v = r.final[i];
    if (v < 0 || r.visits[v].again || !(r.visits[v].end <= t)) continue;
    n++;
    s += f(i, r.visits[v].end);
  }
  return n ? s / n : 0;
};
const stay = (r: Run, i: number) => {
  const v = r.visits[r.final[i]];
  return v && !v.again && v.end < Infinity ? v.end - r.arrive[i] : NaN;
};
const inHalf = (r: Run, t: number) => {
  let n = 0;
  for (let i = 0; i < r.arrive.length && r.arrive[i] <= t; i++) if (r.first[i] >= 0) n++;
  return n;
};
/** What formulas can read, after the name of the queue. */
export const READS: Record<string, { args: string[]; f: (r: Run, a: number) => number }> = {
  waiting: { args: ["t"], f: (r, t) => r.waiting[placeIn(r.at, t)] },
  busy: { args: ["t"], f: (r, t) => r.busy[placeIn(r.at, t)] },
  inside: { args: ["t"], f: (r, t) => { const k = placeIn(r.at, t); return r.waiting[k] + r.busy[k]; } },
  arrived: { args: ["t"], f: inHalf },
  served: { args: ["t"], f: (r, t) => inHalf(r, t) - READS.inside.f(r, t) },
  lost: { args: ["t"], f: (r, t) => { let n = 0; for (let i = 0; i < r.arrive.length && r.arrive[i] <= t; i++) n += +(r.first[i] < 0); return n; } },
  mean_waiting: { args: ["t"], f: (r, t) => (t > 0 ? integral(r, "waiting", t) / Math.min(t, r.until) : 0) },
  mean_inside: { args: ["t"], f: (r, t) => (t > 0 ? (integral(r, "waiting", t) + integral(r, "busy", t)) / Math.min(t, r.until) : 0) },
  use: { args: ["t"], f: (r, t) => (t > 0 ? integral(r, "busy", t) / Math.min(t, r.until) / r.servers : 0) },
  mean_wait: { args: ["t"], f: (r, t) => over(r, t, (i, end) => end - r.arrive[i] - r.work[i]) },
  mean_stay: { args: ["t"], f: (r, t) => over(r, t, (i, end) => end - r.arrive[i]) },
  arrive: { args: ["i"], f: (r, i) => r.arrive[i] ?? NaN },
  start: { args: ["i"], f: (r, i) => r.visits[r.first[i]]?.start ?? NaN },
  leave: { args: ["i"], f: (r, i) => r.arrive[i] + stay(r, i) },
  wait: { args: ["i"], f: (r, i) => stay(r, i) - r.work[i] },
};

const MOST = 4000;
export type Work = { deps: Set<number>; trace: (e: Env) => Run; valid: (e: Env) => string | undefined; at: string };
/** Gives each queue its functions. What it works out is shared with the drawing. */
export function queues(doc: StemDoc, scope: Scope, compile: (x: unknown, path: string) => Compiled | null, error: (path: string, message: string) => void): Map<string, Work> {
  const out = new Map<string, Work>();
  const all = Object.entries(doc.nodes).filter(([, n]) => n.type === "queue");
  for (const [id, n] of all) {
    const path = `nodes.${id}`;
    const deps = new Set<number>();
    const input = (x: unknown, key: string): Fn => {
      const c = compile(x, `${path}.${key}`);
      c?.deps.forEach((d) => deps.add(d));
      return c?.f ?? (() => NaN);
    };
    const lists = Array.isArray(n.arrive);
    if (lists !== Array.isArray(n.work)) error(path, "`arrive` and `work` go together: a time for each customer in both, or a rate in both");
    if (lists && (n.arrive as unknown[]).length !== (n.work as unknown[]).length) error(path, "`arrive` and `work` need one entry for each customer");
    if (n.until === undefined && !doc.time) error(path, "A queue needs time. Add `time` to the document, or give `until`");
    if (lists !== Array.isArray(n.work)) continue;
    const given = lists ? (n.arrive as unknown[]).length : 0;
    const fs: Fn[] = [
      input(n.until ?? doc.time?.duration ?? 0, "until"), input(n.servers ?? 1, "servers"), input(n.seed ?? 1, "seed"),
      input(n.room ?? 1e9, "room"), input(n.slice ?? 1e30, "slice"), input(n.change ?? 0, "change"),
      input(n.spread ?? 1, "spread"), input(n.workSpread ?? n.spread ?? 1, "workSpread"),
      ...(lists ? [...(n.arrive as unknown[]).map((x, i) => input(x, `arrive.${i}`)), ...(n.work as unknown[]).map((x, i) => input(x, `work.${i}`)), ...((n.rank ?? []) as unknown[]).map((x, i) => input(x, `rank.${i}`))] : [input(n.arrive, "arrive"), input(n.work, "work")]),
    ];
    const read = (e: Env) => fs.map((f) => f(e));
    const valid = (e: Env): string | undefined => {
      const v = read(e);
      if (v.slice(0, 8).some((x) => Number.isNaN(x))) return "One of its settings is not a number";
      if (!(v[1] >= 1 && v[1] <= 24)) return `Has ${v[1]} servers. It takes 1 to 24`;
      if (!(v[4] > 0)) return "`slice` must be above 0";
      if (lists) return v.slice(8 + given, 8 + 2 * given).some((x) => !(x > 0)) ? "Every `work` must be above 0" : undefined;
      if (!(v[8] >= 0 && v[9] > 0)) return "`arrive` and `work` are rates: how many come, and how many one server finishes, in one unit of time. `work` must be above 0";
      return v[8] * v[0] > MOST * 0.9 ? `About ${Math.round(v[8] * v[0])} customers would come, and it takes ${MOST}. Shorten \`time.duration\`, or give \`until\`` : undefined;
    };
    const cache: { key: number[]; run: Run }[] = [];
    const key = fs.map(() => 0);
    const trace = (e: Env): Run => {
      for (let i = 0; i < fs.length; i++) key[i] = fs[i](e);
      const at = cache.findIndex((c) => c.key.every((x, i) => Object.is(x, key[i])));
      if (at === 0) return cache[0].run;
      if (at > 0) {
        cache.unshift(...cache.splice(at, 1));
        return cache[0].run;
      }
      const [until, servers, seed, room, slice, change, spread, workSpread, rate, pace] = key;
      const c = Math.max(1, Math.min(24, Math.round(servers) || 1));
      let [arrive, work, rank]: [number[], number[], number[] | undefined] = [[], [], undefined];
      if (lists) {
        const order = Array.from({ length: given }, (_, i) => i);
        const [as, ws, rs] = [key.slice(8, 8 + given), key.slice(8 + given, 8 + 2 * given), key.slice(8 + 2 * given)];
        // The number of a customer is its place in the document, so they have to stand in order of time
        [arrive, work, rank] = [order.map((i) => as[i]), order.map((i) => Math.max(1e-9, ws[i] || 0)), rs.length ? rs : undefined];
      } else if (rate > 0 && pace > 0) {
        const luck = (i: number, k: number, s: number) => 1 - s - s * Math.log(1 - rand(i, k));
        for (let i = 0, t = 0; i < MOST; i++) {
          t += luck(i, seed + 11, spread) / rate;
          if (!(t <= until)) break;
          arrive.push(t);
          work.push(Math.max(1e-9, luck(i, seed + 53, workSpread) / pace));
        }
      }
      spend(e, arrive.length * 8 + 64);
      const run = simulate({ arrive, work, rank, until, servers: c, order: (n.order as Order) ?? "first", slice: slice > 0 ? Math.max(slice, 1e-3 * (work.reduce((a, b) => a + b, 0) || 1)) : 1e30, change: Math.max(0, change || 0), room: Math.max(0, room), own: n.lines === "each", seed });
      cache.unshift({ key: key.slice(), run });
      if (cache.length > 48) cache.pop();
      return run;
    };
    if (lists) {
      const times = (n.arrive as unknown[]).filter((x): x is number => typeof x === "number");
      if (times.length === given && times.some((x, i) => i && x < times[i - 1])) error(`${path}.arrive`, "Write the customers in the order in which they come");
      if (given > 200) error(`${path}.arrive`, "At most 200 customers one by one. Give rates for more");
    }
    out.set(id, { deps, trace, valid, at: "" });
    for (const [suffix, { args, f }] of Object.entries(READS)) {
      const name = `${id.replace(/\W/g, "_")}_${suffix}`;
      if (scope.fns.has(name) || scope.has(name)) {
        error(path, `Choose another name. ${name} is taken`);
        break;
      }
      const inner = new Scope(scope);
      const slots = args.map((a) => inner.add(a));
      scope.fns.set(name, { args, slots, deps, native: true, ast: { k: "sym", name: "none", pos: 0 }, body: (e) => f(trace(e), e[slots[0]]) });
    }
  }
  return out;
}
