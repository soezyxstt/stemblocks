/**
 * Zero, but for rounding. `sin(2*pi)` gives -2.4e-16 and a reader should see 0, while a charge of
 * 1.6e-19 C is no zero at all. So the size of a value says nothing. What says something is how far it
 * can be off: this walks through the formula once more and adds up what each step may lose.
 */
import { BINDERS, BUILTINS, CONSTANTS, type Ast, type Compiled, type Env, type Fn, type Scope } from "./expr.ts";

/** What one step loses at most, with room to spare */
const EPS = 4.5e-16;
/** The solver of a run is a little less exact than that */
const SOLVED = 1e-9;
/** Larger values are never looked at */
const SMALL = 1e-3;
const MOST = 1500;

let left = 0;
/** What the last value may be off by */
let off = 0;

type Own = Map<string, [v: number, off: number]>;

function walk(n: Ast, e: Env, s: Scope, own: Own | null, vars: Map<number, number>): number {
  if (--left < 0) throw MOST;
  const go = (a: Ast) => walk(a, e, s, own, vars);
  switch (n.k) {
    case "num":
      off = Number.isInteger(n.v) ? 0 : Math.abs(n.v) * EPS;
      return n.v;
    case "keep": return go(n.a);
    case "sym": {
      const mine = own?.get(n.name);
      if (mine) return (off = mine[1]), mine[0];
      const slot = s.find(n.name);
      if (slot === undefined) {
        const v = CONSTANTS[n.name] ?? NaN;
        off = Math.abs(v) * EPS;
        return v;
      }
      const v = e[slot];
      const from = s.made.get(slot);
      if (from === undefined) off = Number.isInteger(v) ? 0 : Math.abs(v) * EPS;
      else if (from === "state") off = Math.max(e.reach?.get(slot) ?? 0, Math.abs(v)) * SOLVED;
      else {
        const known = vars.get(slot);
        if (known === undefined) {
          walk(from, e, s, null, vars);
          vars.set(slot, off);
        } else off = known;
      }
      return v;
    }
    case "at": {
      const row = s.rows.get(n.name);
      const at = go(n.i);
      const v = row ? e[row.slot + Math.min(row.n - 1, Math.max(0, Math.round(at)))] : NaN;
      off = (row && s.made.get(row.slot) === "state" ? SOLVED * Math.max(e.reach?.get(row.slot) ?? 0, Math.abs(v)) : EPS * Math.abs(v));
      return v;
    }
    case "un": {
      const a = go(n.a);
      if (n.op === "-") return -a;
      off = 0;
      return a ? 0 : 1;
    }
    case "cond": return go(n.c) ? go(n.a) : go(n.b);
    case "bin": {
      const a = go(n.a), da = off;
      const b = go(n.b), db = off;
      const x = Math.abs(a), y = Math.abs(b);
      let v: number;
      switch (n.op) {
        case "+": case "-":
          v = n.op === "+" ? a + b : a - b;
          off = da + db + Math.abs(v) * EPS;
          return v;
        case "*":
          v = a * b;
          off = x * db + y * da + Math.abs(v) * EPS;
          return v;
        case "/":
          v = a / b;
          off = y > db ? (da + Math.abs(v) * db) / (y - db) + Math.abs(v) * EPS : 0;
          return v;
        case "^":
          v = Math.pow(a, b);
          off = Math.max(Math.abs(Math.pow(x + da, b) - Math.pow(x, b)), x > 0 ? Math.abs(v * Math.log(x)) * db : 0) + Math.abs(v) * EPS;
          return v;
        case "%":
          off = da;
          return a % b;
      }
      off = 0;
      switch (n.op) {
        case "<": return +(a < b);
        case ">": return +(a > b);
        case "<=": return +(a <= b);
        case ">=": return +(a >= b);
        case "==": return +(a === b);
        case "!=": return +(a !== b);
        case "&&": return a && b ? 1 : 0;
        default: return a || b ? 1 : 0;
      }
    }
    case "call": {
      if (n.fn in BINDERS) {
        // The draw from a density is not looked into, a sum is added up again
        if (n.fn !== "sum" || n.args[0].k !== "sym") throw MOST;
        const [from, to] = [go(n.args[1]), go(n.args[2])];
        const mine: Own = new Map(own);
        let total = 0, sum = 0;
        for (let i = from; i <= to; i++) {
          mine.set(n.args[0].name, [i, 0]);
          total += walk(n.args[3], e, s, mine, vars);
          sum += off + Math.abs(total) * EPS;
        }
        off = sum;
        return total;
      }
      if (BUILTINS[n.fn]?.row) throw MOST;
      const args: [number, number][] = n.args.map((a) => [go(a), off]);
      const user = s.fns.get(n.fn);
      if (user) {
        // A field or a table: nothing is known about how exact it is
        if (user.native) throw MOST;
        return walk(user.ast, e, s, new Map(user.args.map((a, i) => [a, args[i]])), vars);
      }
      const { f } = BUILTINS[n.fn];
      const vs = args.map((a) => a[0]);
      const v = f(...vs);
      let sum = Math.abs(v) * EPS;
      args.forEach(([a, d], i) => {
        if (!d) return;
        const near = (x: number) => {
          const w = f(...vs.map((q, k) => (k === i ? x : q)));
          return Number.isFinite(w) ? Math.abs(w - v) : 0;
        };
        sum += Math.max(near(a + d), near(a - d));
      });
      off = ["floor", "ceil", "round", "sign"].includes(n.fn) ? 0 : sum;
      return v;
    }
  }
}

/** Whether v, the value of this formula, can be told from zero. */
function nil(v: number, ast: Ast, scope: Scope, e: Env): boolean {
  left = MOST;
  try {
    walk(ast, e, scope, null, new Map());
    return Math.abs(v) <= off;
  } catch (x) {
    if (x !== MOST) throw x;
    return Math.abs(v) < 1e-12;
  }
}

/** A formula for a number that people read: it gives 0 where only rounding is left. */
export function tidy(c: Compiled, scope: Scope): Fn {
  const { f, ast } = c;
  if (ast.k === "num") return f;
  return (e) => {
    const v = f(e);
    return v !== 0 && Math.abs(v) < SMALL && nil(v, ast, scope, e) ? 0 : v;
  };
}
