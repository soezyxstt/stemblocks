/**
 * Work that is done once. In `beam(x)*cos(k*x - 5*t)` only the cosine changes from frame to frame;
 * `beam(x)` and `k*x` belong to a point and stay the same until a parameter changes. The parts of
 * a formula that stand still are found here, and their values are kept for each point.
 */
import { BINDERS, symbols, type Ast, type Env, type Fn, type Scope } from "./expr.ts";

/** The most points for which values are kept, for one part of one formula. */
const CAP = 40000;
/** The most values that are kept for one block: 8 MB. What does not fit is worked out each time. */
export const ROOM = 1 << 20;

export class Keep {
  /** The point that is being evaluated, or -1 when nobody counts */
  at = -1;
  private readonly held: { v: Float64Array }[] = [];
  private slots: number[] = [];
  private vals: Float64Array | null = null;
  private mode = 0;
  private tick = 0;
  private readonly room: { left: number };
  private readonly last = new Map<string, { tick: number; at: number; v: number }>();
  /** `room` is what the nodes of one scene share */
  constructor(room = { left: ROOM }) {
    this.room = room;
  }
  watch(slots: number[]): void {
    this.slots = slots;
  }
  /** Forgets everything if a setting has changed since the last time. */
  begin(e: Env, mode = this.mode): void {
    this.tick++;
    if (!this.held.length) return;
    const { slots, vals } = this;
    if (vals && mode === this.mode) {
      let i = 0;
      while (i < slots.length && vals[i] === e[slots[i]]) i++;
      if (i === slots.length) return;
    }
    this.mode = mode;
    this.vals = Float64Array.from(slots, (s) => e[s]);
    for (const h of this.held) h.v.fill(NaN);
  }
  /** The height and the colour of a point often ask for the same thing: the second one gets it for free. */
  once(name: string, f: Fn): Fn {
    let h = this.last.get(name);
    if (!h) this.last.set(name, (h = { tick: -1, at: -1, v: 0 }));
    const m = h;
    return (e) => {
      if (this.at < 0) return f(e);
      if (m.at !== this.at || m.tick !== this.tick) {
        m.v = f(e);
        m.at = this.at;
        m.tick = this.tick;
      }
      return m.v;
    };
  }
  hold(f: Fn): Fn {
    const h = { v: new Float64Array(0) };
    this.held.push(h);
    return (e) => {
      const i = this.at;
      if (i < 0 || i >= CAP) return f(e);
      if (i >= h.v.length) {
        const size = Math.min(CAP, Math.max(16, i + 1, h.v.length * 2));
        if (size - h.v.length > this.room.left) return f(e);
        this.room.left -= size - h.v.length;
        const v = new Float64Array(size).fill(NaN);
        v.set(h.v);
        h.v = v;
      }
      const old = h.v[i];
      return old === old ? old : (h.v[i] = f(e));
    };
  }
}

/** Whether a slot can change while a run is played. */
export type Moves = (slot: number) => boolean;

export function moving(n: Ast, scope: Scope, moves: Moves, own: ReadonlySet<string> = new Set()): boolean {
  switch (n.k) {
    case "num": return false;
    case "sym": {
      if (own.has(n.name)) return false;
      const s = scope.find(n.name);
      return s !== undefined && moves(s);
    }
    case "at": return scope.rows.get(n.name)?.mark === undefined || moving(n.i, scope, moves, own);
    case "un": case "keep": return moving(n.a, scope, moves, own);
    case "bin": return moving(n.a, scope, moves, own) || moving(n.b, scope, moves, own);
    case "cond": return [n.c, n.a, n.b].some((a) => moving(a, scope, moves, own));
    case "call": {
      if (n.fn in BINDERS && n.args[0]?.k === "sym") {
        const inner = new Set(own).add(n.args[0].name);
        return n.args.slice(1).some((a, i) => moving(a, scope, moves, i === 2 ? inner : own));
      }
      const u = scope.fns.get(n.fn);
      return (!!u && [...u.deps].some(moves)) || n.args.some((a) => moving(a, scope, moves, own));
    }
  }
}

const MOST = 3000;
/** Below this a value is as quick to work out as to look up */
const WORTH = 3;

/** `runs` are names that a drawing sets by itself, many times for one point: x along a layer, px along a member. */
export function hoist(src: Ast, scope: Scope, moves: Moves, keep: Keep, runs?: ReadonlySet<string>): Ast {
  let size = 0;
  let fresh = 0;
  // Substitution shares subtrees, but the next walk visits every copy.
  let copies = 1;
  const uses = (n: Ast, name: string): number => {
    switch (n.k) {
      case "num": return 0;
      case "sym": return n.name === name ? 1 : 0;
      case "at": return uses(n.i, name);
      case "un": case "keep": return uses(n.a, name);
      case "bin": return uses(n.a, name) + uses(n.b, name);
      case "cond": return uses(n.c, name) + uses(n.a, name) + uses(n.b, name);
      // In a loop it is read many times
      case "call": return n.args.reduce((s, a) => s + uses(a, name), 0) * (n.fn in BINDERS ? 8 : 1);
    }
  };
  /** Writes the bodies of the document's functions into the formula, so their parts can be told apart. */
  const inline = (n: Ast, given: ReadonlyMap<string, Ast>): Ast => {
    if (++size > MOST) throw MOST;
    switch (n.k) {
      case "num": return n;
      case "sym": return given.get(n.name) ?? n;
      case "at": return { ...n, i: inline(n.i, given) };
      case "un": case "keep": return { ...n, a: inline(n.a, given) };
      case "bin": return { ...n, a: inline(n.a, given), b: inline(n.b, given) };
      case "cond": return { ...n, c: inline(n.c, given), a: inline(n.a, given), b: inline(n.b, given) };
      case "call": {
        if (n.fn in BINDERS && n.args[0]?.k === "sym") {
          const v: Ast = { ...n.args[0], name: `${n.args[0].name}'${++fresh}` };
          const inner = new Map(given).set(n.args[0].name, v);
          return { ...n, args: [v, ...n.args.slice(1).map((a, i) => inline(a, i === 2 ? inner : given))] };
        }
        const args = n.args.map((a) => inline(a, given));
        const u = scope.fns.get(n.fn);
        if (!u || u.native || u.args.length !== args.length) return { ...n, args };
        // An argument that changes all the time and is read twice would be worked out twice
        if (args.some((a, i) => a.k !== "num" && a.k !== "sym" && moving(a, scope, moves) && uses(u.ast, u.args[i]) > 1)) return { ...n, args };
        for (let i = 0; i < args.length; i++) {
          if (args[i].k === "sym" || args[i].k === "num") continue;
          copies *= Math.max(1, uses(u.ast, u.args[i]));
          if (copies > 128) throw MOST;
        }
        const body = inline(u.ast, new Map(u.args.map((a, i) => [a, args[i]])));
        return n.fn.length && !loose(args) && moving(body, scope, moves) ? { k: "keep", a: body, keep, same: `${n.fn}(${JSON.stringify(args, (k, v) => (k === "keep" || k === "pos" ? undefined : v))})` } : body;
      }
    }
  };
  /** Uses something that changes without a new point: the number of a sum, or a place on a field line */
  const loose = (args: Ast[]) => args.some((a) => [...symbols(a)].some((s) => s.includes("'") || s === "px" || s === "py" || s === "pz" || runs?.has(s)));
  type Part = { a: Ast; still: boolean; free: readonly string[]; w: number };
  const wrap = (p: Part): Ast => (p.still && !p.free.length && p.w >= WORTH ? { k: "keep", a: p.a, keep } : p.a);
  const mark = (n: Ast, bound: ReadonlySet<string>): Part => {
    const join = (kids: Ast[], w: number, make: (a: Ast[]) => Ast, self = true, minus?: string, inner = bound): Part => {
      const parts = kids.map((k, i) => mark(k, minus && i === 2 ? inner : bound));
      const still = self && parts.every((p) => p.still);
      const free = [...new Set(parts.flatMap((p) => p.free))].filter((v) => v !== minus);
      return { a: make(still && !free.length ? parts.map((p) => p.a) : parts.map(wrap)), still, free, w: parts.reduce((s, p) => s + p.w, w) };
    };
    switch (n.k) {
      case "num": return { a: n, still: true, free: [], w: 0 };
      case "sym": {
        if (bound.has(n.name)) return { a: n, still: true, free: [n.name], w: 0 };
        return { a: n, still: !moving(n, scope, moves), free: [], w: 0 };
      }
      case "at": return join([n.i], 2, ([i]) => ({ ...n, i }), scope.rows.get(n.name)?.mark !== undefined);
      case "un": return join([n.a], 0.5, ([a]) => ({ ...n, a }));
      case "keep": return n.same === undefined ? mark(n.a, bound) : join([n.a], 0, ([a]) => ({ ...n, a }));
      case "bin": return join([n.a, n.b], n.op === "^" ? 3 : 1, ([a, b]) => ({ ...n, a, b }));
      case "cond": return join([n.c, n.a, n.b], 1, ([c, a, b]) => ({ ...n, c, a, b }));
      case "call": {
        if (n.fn in BINDERS && n.args[0]?.k === "sym") {
          const v = n.args[0];
          return join(n.args.slice(1), 200, (a) => ({ ...n, args: [v, ...a] }), true, v.name, new Set(bound).add(v.name));
        }
        const u = scope.fns.get(n.fn);
        return join(n.args, u ? 20 : 3, (args) => ({ ...n, args }), !(u && [...u.deps].some(moves)));
      }
    }
  };
  let whole = src;
  try {
    whole = inline(src, new Map());
  } catch (x) {
    // Too long when written out: it still works, function by function
    if (x !== MOST) throw x;
  }
  return wrap(mark(whole, new Set()));
}
