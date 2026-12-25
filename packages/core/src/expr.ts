/**
 * The expression language. A document carries formulas as strings; this file turns them into
 * closures over one Float64Array. Nothing is ever passed to eval, so a document from a model
 * or a stranger can run under a strict content security policy.
 */
import type { Solved } from "./field.ts";
import { FLUIDS } from "./fluids.ts";
import type { Keep } from "./hoist.ts";
import { svdOf, type Pieces } from "./svd.ts";
import { besselJ0, besselJ1, erf, erfc, expint, gamma, hash01, normCdf, normInv, rnorm } from "./special.ts";

export type Ast =
  | { k: "num"; v: number }
  | { k: "sym"; name: string; pos: number }
  | { k: "un"; op: "-" | "!"; a: Ast }
  | { k: "bin"; op: BinOp; a: Ast; b: Ast }
  | { k: "cond"; c: Ast; a: Ast; b: Ast }
  | { k: "call"; fn: string; args: Ast[]; pos: number }
  /** One value of a row, as in T[i - 1] */
  | { k: "at"; name: string; i: Ast; pos: number }
  /** A part whose value is kept for each point; put in by the compiler, never written */
  | { k: "keep"; a: Ast; keep: Keep; /** Asked for more than once at a point: a name for it */ same?: string };
export type BinOp = "+" | "-" | "*" | "/" | "%" | "^" | "<" | ">" | "<=" | ">=" | "==" | "!=" | "&&" | "||";

/** The values of every symbol, addressed by slot, and the fields that go with them. */
export type Env = Float64Array & { fields?: Solved[]; work?: number; /** The largest size of each state in this run, by slot */ reach?: ReadonlyMap<number, number>; /** What each list in it was worked out from, by its mark */ lists?: Map<number, Float64Array>; /** How far the view is a flat drawing */ flat?: number;
  /** Nobody waits for a slow run. 1: a page shows what is known by now. 2: only the outline is measured, before anything is solved */ soon?: number };
export type Fn = (e: Env) => number;
/** The values as they are now, for words that are read later. */
export function copyEnv(e: Env): Env {
  const out: Env = e.slice();
  out.fields = e.fields;
  out.reach = e.reach;
  out.soon = e.soon;
  return out;
}

export class ExprError extends Error {
  pos: number;
  hint?: string;
  constructor(message: string, pos: number, hint?: string) {
    super(message);
    this.pos = pos;
    this.hint = hint;
  }
}

// A standalone expression, a solver run and a drawing each have a finite allowance.
export const LIMIT = 1_000_000;
export function spend(e: Env, n: number) {
  e.work = (e.work ?? LIMIT) - n;
  if (!(e.work >= 0)) throw new ExprError("Work limit exceeded. Reduce the number of samples or repetitions", 0);
}

function literal(n: Ast): number | undefined {
  const v = n.k === "num" ? n.v : n.k === "un" && n.op === "-" && n.a.k === "num" ? -n.a.v : undefined;
  if (v !== undefined && !Number.isSafeInteger(v)) throw new ExprError("sum limits must be safe integers", 0);
  return v;
}

function terms(from: number, to: number) {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) throw new ExprError("sum limits must be safe integers", 0);
  return Math.max(0, to - from + 1);
}

export function finish<T>(steps: Generator<void, T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const unmix = (a: number, b: number, x: number) => clamp((x - a) / (b - a || 1e-12), 0, 1);
const step = (a: number, b: number, x: number) => {
  const t = unmix(a, b, x);
  return t * t * (3 - 2 * t);
};
/** Repeatable noise from 0 to 1: the same pair always gives the same number. */
export const rand = (i: number, k: number) => {
  const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

type Builtin = { n: readonly [number, number]; f: (...a: number[]) => number; doc: string; /** Units it takes, and the one it gives. Only for properties of fluids */ units?: readonly [readonly string[], string]; /** Its first value is the name of a list */ row?: true };
/** Without a prototype, so that names like "constructor" are not found by accident. */
const table = <T>(o: Record<string, T>): Record<string, T> => Object.assign(Object.create(null), o);
export const BUILTINS = table<Builtin>({
  sin: { n: [1, 1], f: Math.sin, doc: "sine, radians" },
  cos: { n: [1, 1], f: Math.cos, doc: "cosine, radians" },
  tan: { n: [1, 1], f: Math.tan, doc: "tangent, radians" },
  asin: { n: [1, 1], f: Math.asin, doc: "inverse sine" },
  acos: { n: [1, 1], f: Math.acos, doc: "inverse cosine" },
  atan: { n: [1, 1], f: Math.atan, doc: "inverse tangent" },
  atan2: { n: [2, 2], f: Math.atan2, doc: "angle of the point (x, y), called as atan2(y, x)" },
  sinh: { n: [1, 1], f: Math.sinh, doc: "hyperbolic sine" },
  cosh: { n: [1, 1], f: Math.cosh, doc: "hyperbolic cosine" },
  tanh: { n: [1, 1], f: Math.tanh, doc: "hyperbolic tangent" },
  exp: { n: [1, 1], f: Math.exp, doc: "e to the power x" },
  ln: { n: [1, 1], f: Math.log, doc: "natural logarithm" },
  log10: { n: [1, 1], f: Math.log10, doc: "base 10 logarithm" },
  sqrt: { n: [1, 1], f: Math.sqrt, doc: "square root" },
  cbrt: { n: [1, 1], f: Math.cbrt, doc: "cube root" },
  abs: { n: [1, 1], f: Math.abs, doc: "absolute value" },
  sign: { n: [1, 1], f: Math.sign, doc: "-1, 0 or 1" },
  floor: { n: [1, 1], f: Math.floor, doc: "round down" },
  ceil: { n: [1, 1], f: Math.ceil, doc: "round up" },
  round: { n: [1, 1], f: Math.round, doc: "nearest integer" },
  fract: { n: [1, 1], f: (x) => x - Math.floor(x), doc: "x minus floor(x)" },
  min: { n: [2, 8], f: Math.min, doc: "smallest" },
  max: { n: [2, 8], f: Math.max, doc: "largest" },
  hypot: { n: [2, 3], f: Math.hypot, doc: "length of a vector" },
  clamp: { n: [3, 3], f: clamp, doc: "clamp(x, low, high)" },
  mix: { n: [3, 3], f: (a, b, s) => a + (b - a) * s, doc: "mix(a, b, s): a at s = 0, b at s = 1" },
  unmix: { n: [3, 3], f: unmix, doc: "unmix(a, b, x): linear progress from 0 at a to 1 at b, clamped" },
  remap: { n: [5, 5], f: (x, a, b, c, d) => c + (d - c) * unmix(a, b, x), doc: "remap(x, a, b, c, d): maps x from [a, b] to [c, d], clamped" },
  smooth: { n: [3, 3], f: step, doc: "smooth(a, b, x): eases from 0 at a to 1 at b" },
  pulse: { n: [5, 5], f: (a, b, c, d, x) => step(a, b, x) * (1 - step(c, d, x)), doc: "pulse(a, b, c, d, x): smooth window rising a..b, holding 1, falling c..d" },
  bounce: { n: [1, 1], f: (x) => 1 - Math.abs(x - 2 * Math.floor(x / 2) - 1), doc: "bounce(x): triangle wave 0 to 1 to 0 over period 2" },
  even: { n: [4, 4], f: (i, n, a, b) => (n <= 1 ? (a + b) / 2 : a + ((b - a) * i) / (n - 1)), doc: "even(i, n, a, b): i-th of n evenly spaced points from a to b" },
  slot: { n: [4, 4], f: (i, n, a, b) => a + ((b - a) * (i + 0.5)) / (n || 1), doc: "slot(i, n, a, b): center of the i-th of n equal cells from a to b" },
  pick: {
    n: [3, 32],
    f: (k, ...v) => {
      if (!Number.isFinite(k)) return NaN;
      const i = Math.round(k);
      return v[i < 0 ? 0 : i >= v.length ? v.length - 1 : i];
    },
    doc: "pick(k, a, b, ...): picks the k-th choice from 0, clamped at both ends",
  },
  wrap: { n: [2, 2], f: (x, m) => x - m * Math.floor(x / m), doc: "wrap(x, m): x modulo m, never negative" },
  rand: { n: [1, 2], f: (i, k = 0) => rand(i, k), doc: "rand(i, k): repeatable noise from 0 to 1" },
  hash01: { n: [1, 2], f: (i, k = 0) => hash01(i, k), doc: "hash01(i, k): repeatable uniform hash strictly between 0 and 1" },
  rnorm: { n: [1, 2], f: (i, k = 0) => rnorm(i, k), doc: "rnorm(i, k): repeatable standard normal draw (mean 0, SD 1)" },
  norm_cdf: { n: [1, 1], f: normCdf, doc: "standard normal cumulative probability up to x" },
  norm_inv: { n: [1, 1], f: normInv, doc: "standard normal quantile for probability p in (0, 1)" },
  passed: { n: [1, 1], f: (s) => Math.floor(s) + clamp((s - Math.floor(s) - 0.2) / 0.6, 0, 1), doc: "passed(s): how far the process is while a tracer goes round a plant. It rests at a whole number while the tracer is in a pipe" },
  expint: { n: [1, 1], f: expint, doc: "exponential integral E1(x) for x > 0: the integral of exp(-s)/s from x to infinity. The well function W(u) of Theis" },
  erf: { n: [1, 1], f: erf, doc: "error function, from -1 to 1" },
  erfc: { n: [1, 1], f: erfc, doc: "1 - erf(x), exact also where it is tiny" },
  gamma_fn: { n: [1, 1], f: gamma, doc: "gamma function. gamma_fn(n + 1) is n factorial" },
  bessel_J0: { n: [1, 1], f: besselJ0, doc: "Bessel function of the first kind, order 0" },
  bessel_J1: { n: [1, 1], f: besselJ1, doc: "Bessel function of the first kind, order 1" },
  svd_size: { n: [3, 3], f: () => NaN, row: true, doc: "svd_size(A, rows, k): the list A holds a table, row by row. It is a sum of pieces, and this is the size of piece k, from 0, the largest first" },
  svd_left: { n: [4, 4], f: () => NaN, row: true, doc: "svd_left(A, rows, i, k): the column of piece k, at row i. Piece k of the table is svd_size(A, rows, k)*svd_left(A, rows, i, k)*svd_right(A, rows, j, k)" },
  svd_right: { n: [4, 4], f: () => NaN, row: true, doc: "svd_right(A, rows, j, k): the row of piece k, at column j" },
  ...FLUIDS,
});
/** What people call them elsewhere */
const ALIAS = table<string>({
  log: "Use ln for the natural logarithm or log10 for base 10", E1: "The exponential integral is expint(x)", W: "The well function of Theis is expint(u)",
  gamma: "The gamma function is gamma_fn(x)", Gamma: "The gamma function is gamma_fn(x)", factorial: "Use gamma_fn(n + 1)", J0: "The Bessel function is bessel_J0(x)", J1: "The Bessel function is bessel_J1(x)",
});
/** Bind a variable: name(variable, from, to, expression) */
export const BINDERS = table<string>({
  sum: "sum(n, 1, N, f(n)): adds f over whole numbers",
  integral: "integral(s, a, b, f(s)): adds up f along s, with 64 samples (Gauss)",
  quantile: "quantile(x, a, b, density(x), u): the x between a and b that has the share u of the density before it; with u = rand(i) it draws at random from that density. The density is read at 400 places, so a peak has to be wider than a 400th of the way from a to b",
});
/** Eight panels with eight Gauss points each, on 0 to 1. Far closer than Simpson's rule for waves, at the same cost. */
const GAUSS_AT = new Float64Array(64);
const GAUSS_WEIGHT = new Float64Array(64);
[
  [0.1834346424956498, 0.362683783378362],
  [0.525532409916329, 0.3137066458778873],
  [0.7966664774136267, 0.2223810344533745],
  [0.9602898564975363, 0.1012285362903763],
].forEach(([x, w], k) => {
  for (let p = 0; p < 8; p++)
    for (const side of [0, 1]) {
      const i = p * 8 + k * 2 + side;
      GAUSS_AT[i] = (p + 0.5 + (side ? x : -x) / 2) / 8;
      GAUSS_WEIGHT[i] = w / 16;
    }
});

/** `none` is a value that does not exist, such as the angle between two paths when one body stands still. */
export const CONSTANTS = table<number>({ pi: Math.PI, tau: TAU, none: NaN });

// ------------------------------------------------------------------ parsing

type Tok = { t: "num" | "id" | "op" | "end"; v: string; pos: number };
const OPS = ["<=", ">=", "==", "!=", "&&", "||", "+", "-", "*", "/", "%", "^", "<", ">", "!", "?", ":", "(", ")", "[", "]", ","];
const MAX_LENGTH = 2000;

function lex(src: string): Tok[] {
  if (src.length > MAX_LENGTH) throw new ExprError(`Expression is longer than ${MAX_LENGTH} characters`, 0, "Move parts into vars or fns");
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    if (/\s/.test(src[i])) {
      i++;
      continue;
    }
    const rest = src.slice(i);
    const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(rest);
    if (num) {
      const next = rest[num[0].length];
      if (next && /[A-Za-z_(]/.test(next)) {
        throw new ExprError(`Missing operator after ${num[0]}`, i, `Write ${num[0]}*${/^[A-Za-z_0-9]*/.exec(rest.slice(num[0].length))![0] || "(...)"}`);
      }
      out.push({ t: "num", v: num[0], pos: i });
      i += num[0].length;
      continue;
    }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
    if (id) {
      out.push({ t: "id", v: id[0], pos: i });
      i += id[0].length;
      continue;
    }
    if (rest.startsWith("**")) throw new ExprError("** is not an operator", i, "Use ^ for powers");
    const op = OPS.find((o) => rest.startsWith(o));
    if (!op) throw new ExprError(`Unexpected character "${src[i]}"`, i, src[i] === "=" ? "Use == to compare" : undefined);
    out.push({ t: "op", v: op, pos: i });
    i += op.length;
  }
  out.push({ t: "end", v: "end of expression", pos: src.length });
  return out;
}

const LEVEL: Record<string, number> = {
  "||": 1, "&&": 2, "==": 3, "!=": 3, "<": 4, ">": 4, "<=": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6, "^": 8,
};

export function parse(src: string | number): Ast {
  if (typeof src === "number") return { k: "num", v: src };
  const toks = lex(src);
  if (toks.length > 1024) throw new ExprError("Too many terms", 0);
  let p = 0;
  let depth = 0;
  const fail = (want: string): never => {
    throw new ExprError(`Expected ${want} but found "${toks[p].v}"`, toks[p].pos);
  };
  const eat = (v: string) => (toks[p].t === "op" && toks[p].v === v ? (p++, true) : false);
  const need = (v: string) => eat(v) || fail(`"${v}"`);

  const ternary = (): Ast => {
    if (++depth > 120) throw new ExprError("Expression is nested too deeply", toks[p].pos);
    const c = binary(1);
    let out = c;
    if (eat("?")) {
      const a = ternary();
      need(":");
      out = { k: "cond", c, a, b: ternary() };
    }
    depth--;
    return out;
  };
  const binary = (min: number): Ast => {
    let a = unary();
    for (;;) {
      const o = toks[p];
      const l = o.t === "op" ? LEVEL[o.v] : undefined;
      if (l === undefined || l < min) return a;
      p++;
      // Powers group to the right: 2^3^2 is 2^9
      a = { k: "bin", op: o.v as BinOp, a, b: binary(o.v === "^" ? l : l + 1) };
    }
  };
  const unary = (): Ast => {
    if (++depth > 120) throw new ExprError("Expression is nested too deeply", toks[p].pos);
    let out: Ast;
    if (eat("-")) out = { k: "un", op: "-", a: binary(7) };
    else if (eat("+")) out = binary(7);
    else if (eat("!")) out = { k: "un", op: "!", a: binary(7) };
    else out = atom();
    depth--;
    return out;
  };
  const atom = (): Ast => {
    const o = toks[p];
    if (o.t === "num") {
      p++;
      return { k: "num", v: Number(o.v) };
    }
    if (o.t === "id") {
      p++;
      if (eat("[")) {
        const i = ternary();
        need("]");
        return { k: "at", name: o.v, i, pos: o.pos };
      }
      if (!eat("(")) return { k: "sym", name: o.v, pos: o.pos };
      const args: Ast[] = [];
      if (!eat(")")) {
        do args.push(ternary());
        while (eat(","));
        need(")");
      }
      return { k: "call", fn: o.v, args, pos: o.pos };
    }
    if (eat("(")) {
      const a = ternary();
      need(")");
      return a;
    }
    return fail("a value");
  };
  const out = ternary();
  if (toks[p].t !== "end") fail("an operator");
  return out;
}

// ------------------------------------------------------------------ compiling

/** A function the document defines. Its arguments have slots of their own. */
export type UserFn = { args: string[]; slots: number[]; body: Fn; cost?: number; ast: Ast; deps: Set<number>; /** Not a formula: it reads a field or a table */ native?: boolean; /** The last argument that lay outside a table */ missed?: { at: number } };

export class Scope {
  readonly slots: Map<string, number>;
  readonly fns: Map<string, UserFn>;
  /** Rows of values: where they start, and how many there are. A list stands still while the block plays, and one slot tells when it changes */
  readonly rows: Map<string, { slot: number; n: number; mark?: number }>;
  /** Where the value of a slot comes from, for those that are not settings */
  readonly made: Map<number, Ast | "state">;
  readonly parent?: Scope;
  /** Shared by the whole document, so that every symbol has a slot of its own */
  readonly size: { n: number; left: number };
  constructor(parent?: Scope, separate = false) {
    this.parent = parent;
    this.slots = new Map();
    this.fns = parent ? parent.fns : new Map();
    this.rows = parent ? parent.rows : new Map();
    this.made = parent ? parent.made : new Map();
    this.size = parent && !separate ? parent.size : { n: parent?.size.n ?? 0, left: 4 * LIMIT };
  }
  add(name: string): number {
    const slot = this.size.n++;
    this.slots.set(name, slot);
    return slot;
  }
  addRow(name: string, n: number, marked = false): number {
    const slot = this.size.n;
    this.size.n += n;
    this.rows.set(name, marked ? { slot, n, mark: this.size.n++ } : { slot, n });
    return slot;
  }
  has(name: string): boolean {
    return this.find(name) !== undefined || this.rows.has(name);
  }
  find(name: string): number | undefined {
    return this.slots.get(name) ?? this.parent?.find(name);
  }
  names(): string[] {
    return [...this.slots.keys(), ...(this.parent?.names() ?? this.rows.keys())];
  }
}

/** The closest known name, for "did you mean". */
export function nearest(name: string, all: Iterable<string>): string | undefined {
  let best: string | undefined;
  let low = Math.max(1, Math.floor(name.length / 3)) + 1;
  for (const c of all) {
    const d = distance(name.toLowerCase(), c.toLowerCase());
    if (d < low) [low, best] = [d, c];
  }
  return best;
}
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 4 || a.length > 128) return 99;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

export type Compiled = { f: Fn; deps: Set<number>; ast: Ast; cost: number; constant: boolean };

export function compile(src: string | number | Ast, scope: Scope): Compiled {
  const ast = typeof src === "object" ? src : parse(src);
  const deps = new Set<number>();
  let pure = true;
  let cost = 0;
  let nodes = 0;
  let loops = false;
  /** The parts of a loop that get a row of values */
  const rows = new Map<Ast, Row>();

  const go = (n: Ast, s: Scope, bound: ReadonlySet<number>): Fn => {
    const row = rows.get(n);
    if (!row) return plain(n, s, bound);
    rows.delete(n);
    return row.of(plain(n, s, bound));
  };
  const plain = (n: Ast, s: Scope, bound: ReadonlySet<number>): Fn => {
    cost++;
    nodes++;
    switch (n.k) {
      case "num": {
        const v = n.v;
        return () => v;
      }
      case "sym": {
        const slot = s.find(n.name);
        if (slot !== undefined) {
          if (!bound.has(slot)) {
            deps.add(slot);
            pure = false;
          }
          return (e) => e[slot];
        }
        if (n.name in CONSTANTS) {
          const v = CONSTANTS[n.name];
          return () => v;
        }
        const row = s.rows.get(n.name);
        if (row) throw new ExprError(`"${n.name}" is a row of ${row.n} values`, n.pos, `Pick one, as in ${n.name}[0], or run over it with sum(j, 0, ${row.n - 1}, ${n.name}[j])`);
        const near = nearest(n.name, [...s.names(), ...Object.keys(CONSTANTS)]);
        const isFn = n.name in BUILTINS || s.fns.has(n.name);
        throw new ExprError(`Unknown name "${n.name}"`, n.pos, isFn ? `${n.name} is a function; call it as ${n.name}(...)` : near ? `Did you mean "${near}"?` : "Declare it in params, vars or states");
      }
      case "keep": return n.same === undefined ? n.keep.hold(go(n.a, s, bound)) : n.keep.once(n.same, go(n.a, s, bound));
      case "at": {
        const row = s.rows.get(n.name);
        if (!row) {
          const near = nearest(n.name, s.rows.keys());
          throw new ExprError(s.has(n.name) ? `"${n.name}" is a single value, not a row` : `Unknown row "${n.name}"`, n.pos, near ? `Did you mean "${near}"?` : "Give the state a count to make it a row, or add it to lists");
        }
        const { slot, n: size, mark } = row;
        if (mark !== undefined) deps.add(mark);
        else for (let k = 0; k < size; k++) deps.add(slot + k);
        pure = false;
        const at = go(n.i, s, bound);
        const own = slotOf(n.i, s);
        // Between two values it goes straight from one to the other, so a curve can run over a row
        return (e) => {
          const x = own === undefined ? at(e) : e[own];
          if (x >= 0 && x < size && x === (x | 0)) return e[slot + x];
          const k = Math.floor(x + 1e-9);
          const f = x - k;
          if (!(k >= 0 && x <= size - 1 + 1e-9)) return NaN;
          return f < 1e-9 || k === size - 1 ? e[slot + k] : e[slot + k] + (e[slot + k + 1] - e[slot + k]) * f;
        };
      }
      case "un": {
        const a = go(n.a, s, bound);
        return n.op === "-" ? (e) => -a(e) : (e) => (a(e) ? 0 : 1);
      }
      case "cond": {
        const [c, a, b] = [go(n.c, s, bound), go(n.a, s, bound), go(n.b, s, bound)];
        return (e) => (c(e) ? a(e) : b(e));
      }
      case "bin":
        return binary(n.op, go(n.a, s, bound), go(n.b, s, bound), n.b, slotOf(n.a, s), slotOf(n.b, s));
      case "call":
        return call(n, s, bound);
    }
  };

  /** A part of the pieces that a list is made of. The work is done once for each version of the list. */
  const pieces = (n: Ast & { k: "call" }, s: Scope, bound: ReadonlySet<number>): Fn => {
    const { doc, n: [want] } = BUILTINS[n.fn];
    if (n.args.length !== want) throw new ExprError(`${n.fn} takes ${want} arguments, not ${n.args.length}`, n.pos, doc);
    const name = n.args[0].k === "keep" ? n.args[0].a : n.args[0];
    const row = name.k === "sym" ? s.rows.get(name.name) : undefined;
    if (row?.mark === undefined) throw new ExprError(`${n.fn} needs the name of a list first`, n.pos, doc);
    const { slot, n: count, mark } = row;
    deps.add(mark);
    pure = false;
    const [rows, i, k] = n.args.slice(1).map((a) => go(a, s, bound));
    const side = n.fn === "svd_size" ? "size" : n.fn === "svd_left" ? "left" : "right";
    let [version, tall, held] = [NaN, NaN, null as Pieces | null];
    return (e) => {
      const r = rows(e);
      if (e[mark] !== version || r !== tall) {
        held = svdOf(e, slot, count, e[mark], r, (w) => spend(e, w));
        [version, tall] = [e[mark], r];
      }
      const a = i(e);
      const b = k ? k(e) : 0;
      if (!held || !Number.isInteger(a) || !Number.isInteger(b)) return NaN;
      const long = side === "size" ? held.size.length : side === "left" ? held.rows : held.columns;
      return a >= 0 && a < long && b >= 0 && b < held.size.length ? held[side][a + long * b] : NaN;
    };
  };
  const call = (n: Ast & { k: "call" }, s: Scope, bound: ReadonlySet<number>): Fn => {
    if (n.fn in BINDERS) {
      const [v, a, b, body, share] = n.args;
      const five = n.fn === "quantile";
      if (n.args.length !== (five ? 5 : 4) || v.k !== "sym") throw new ExprError(`${n.fn} needs a variable, two limits${five ? "," : " and"} an expression${five ? " and a share" : ""}`, n.pos, BINDERS[n.fn]);
      const [lo, hi] = [go(a, s, bound), go(b, s, bound)];
      const inner = new Scope(s);
      const slot = inner.add(v.name);
      loops = true;
      const before = cost;
      const start = nodes;
      const loop = five ? null : rowsOf(body, inner, v.name, rows);
      const f = go(body, inner, new Set([...bound, slot]));
      const weight = nodes - start;
      let count = five ? CELLS : 64;
      if (n.fn === "sum") {
        const from = literal(a), to = literal(b);
        count = from !== undefined && to !== undefined ? terms(from, to) : 1;
      }
      cost += Math.max(0, count - 1) * (cost - before);
      if (n.fn === "sum") {
        return (e) => {
          const from = lo(e);
          const to = hi(e);
          // A page does not know yet how far it goes
          if (e.soon && (from !== from || to !== to)) return NaN;
          const n = terms(from, to);
          spend(e, n * weight);
          let total = 0;
          if (!loop) {
            for (let i = 0; i < n; i++) {
              e[slot] = from + i;
              total += f(e);
            }
            return total;
          }
          loop.begin(e, n, from, to);
          for (let i = 0; i < n; i++) {
            e[slot] = from + i;
            loop.at = i;
            total += f(e);
          }
          return total;
        };
      }
      if (five) return draw(slot, weight, lo, hi, f, go(share, s, bound), [...reads([a, b], s), ...reads([body], inner).filter((q) => q !== slot)]);
      return (e) => {
        const from = lo(e);
        spend(e, 64 * weight);
        const width = hi(e) - from;
        let total = 0;
        loop?.begin(e, 64, from, width);
        for (let i = 0; i < 64; i++) {
          if (loop) loop.at = i;
          e[slot] = from + width * GAUSS_AT[i];
          total += f(e) * GAUSS_WEIGHT[i];
        }
        return total * width;
      };
    }
    if (BUILTINS[n.fn]?.row) return pieces(n, s, bound);
    const args = n.args.map((a) => go(a, s, bound));
    const user = s.fns.get(n.fn);
    if (user) {
      if (args.length !== user.args.length) throw new ExprError(`${n.fn} takes ${user.args.length} argument${user.args.length === 1 ? "" : "s"}, not ${args.length}`, n.pos, `${n.fn}(${user.args.join(", ")})`);
      cost += user.cost ?? 1;
      loops ||= !user.native;
      user.deps.forEach((d) => deps.add(d));
      if (user.deps.size) pure = false;
      const { slots, body } = user;
      if (args.length === 1) {
        const [a] = args;
        const [s0] = slots;
        return (e) => {
          e[s0] = a(e);
          return body(e);
        };
      }
      if (args.length === 2) {
        const [a, b] = args;
        const [s0, s1] = slots;
        return (e) => {
          const x = a(e), y = b(e);
          e[s0] = x;
          e[s1] = y;
          return body(e);
        };
      }
      const v = new Float64Array(args.length);
      return (e) => {
        // All arguments first: one of them may call the same function
        for (let i = 0; i < v.length; i++) v[i] = args[i](e);
        for (let i = 0; i < v.length; i++) e[slots[i]] = v[i];
        return body(e);
      };
    }
    const b = BUILTINS[n.fn];
    if (!b) {
      const near = nearest(n.fn, [...Object.keys(BUILTINS), ...Object.keys(BINDERS), ...s.fns.keys()]);
      throw new ExprError(`Unknown function "${n.fn}"`, n.pos, scope.rows?.has(n.fn) ? `It is a list. Read one value as ${n.fn}[i]` : ALIAS[n.fn] ?? (near ? `Did you mean "${near}"?` : "Define it in fns"));
    }
    if (args.length < b.n[0] || args.length > b.n[1]) throw new ExprError(`${n.fn} takes ${b.n[0] === b.n[1] ? b.n[0] : b.n.join(" to ")} arguments, not ${args.length}`, n.pos, b.doc);
    if (n.fn === "pick") {
      const k = args[0];
      const last = args.length - 2;
      return (e) => {
        const v = k(e);
        if (!Number.isFinite(v)) return NaN;
        const i = Math.round(v);
        return args[1 + (i < 0 ? 0 : i > last ? last : i)](e);
      };
    }
    const f = b.f;
    const [x, y, z, w, q] = args;
    if (args.length === 1) return (e) => f(x(e));
    if (args.length === 2) return (e) => f(x(e), y(e));
    if (args.length === 3) return (e) => f(x(e), y(e), z(e));
    if (args.length === 4) return (e) => f(x(e), y(e), z(e), w(e));
    if (args.length === 5) return (e) => f(x(e), y(e), z(e), w(e), q(e));
    return (e) => f(...args.map((a) => a(e)));
  };

  const raw = go(ast, scope, new Set());
  if (cost > LIMIT) throw new ExprError("Formula exceeds the work limit", 0);
  const charge = Math.ceil(nodes / 32);
  const f: Fn = !loops && nodes < 64 ? raw : (e) => {
    const own = e.work === undefined;
    if (!own) {
      spend(e, charge);
      return raw(e);
    }
    e.work = LIMIT;
    try {
      return raw(e);
    } finally {
      e.work = undefined;
    }
  };
  if (!pure) return { f, deps, ast, cost, constant: false };
  const allowance = Math.min(LIMIT, scope.size.left);
  if (cost > allowance) throw new ExprError("Constant formulas exceed the work limit", 0);
  const scratch: Env = new Float64Array(scope.size.n + 8);
  scratch.work = allowance;
  try {
    const v = f(scratch);
    return { f: () => v, deps, ast, cost: 1, constant: true };
  } finally {
    scope.size.left -= Math.max(cost, allowance - scratch.work);
  }
}

/** Below this a term is as quick to work out as to look up, and more inputs than this are as slow to compare */
const [WORTH, INPUTS, LONG] = [4, 12, 4096];
/**
 * A sum is often asked for again with only a part of it changed: `sum(j, 0, n, round(walk(j)) == i)` for
 * each bar i has the same walks. Such a part has a row with a value for each turn of the loop, for as
 * long as what it reads stays the same.
 */
class Loop {
  at = 0;
  readonly rows: Row[] = [];
  private from = NaN;
  private to = NaN;
  begin(e: Env, n: number, from: number, to: number): void {
    const same = from === this.from && to === this.to;
    this.from = from;
    this.to = to;
    for (const r of this.rows) r.begin(e, n, same);
  }
}
class Row {
  private v = new Float64Array(0);
  private on = false;
  private readonly seen: Float64Array;
  private readonly loop: Loop;
  private readonly needs: readonly number[];
  constructor(loop: Loop, needs: readonly number[]) {
    this.loop = loop;
    this.needs = needs;
    this.seen = new Float64Array(needs.length).fill(NaN);
  }
  begin(e: Env, n: number, same: boolean): void {
    const { needs, seen } = this;
    for (let i = 0; i < needs.length; i++) if (seen[i] !== e[needs[i]]) {
      seen[i] = e[needs[i]];
      same = false;
    }
    this.on = n <= LONG;
    if (!this.on) return;
    if (this.v.length < n) this.v = new Float64Array(n).fill(NaN);
    else if (!same) this.v.fill(NaN, 0, n);
  }
  of(f: Fn): Fn {
    return (e) => {
      if (!this.on) return f(e);
      const { at } = this.loop;
      const old = this.v[at];
      return old === old ? old : (this.v[at] = f(e));
    };
  }
}
/** Finds the largest parts of the body of a loop that read less than all of it does. */
function rowsOf(body: Ast, s: Scope, name: string, out: Map<Ast, Row>): Loop | null {
  const loop = new Loop();
  const all = reads([body], s).length;
  const visit = (n: Ast) => {
    const names = symbols(n);
    if (!names.has(name) || weigh(n, s) < WORTH) return;
    const slot = s.find(name);
    const needs = reads([n], s).filter((q) => q !== slot);
    if (needs.length + 1 < all && needs.length <= INPUTS && ![...names].some((q) => q.endsWith("()") && opaque(q.slice(0, -2), s))) {
      const row = new Row(loop, needs);
      loop.rows.push(row);
      out.set(n, row);
      return;
    }
    if (n.k === "un" || n.k === "keep") visit(n.a);
    else if (n.k === "at") visit(n.i);
    else if (n.k === "bin") [n.a, n.b].forEach(visit);
    else if (n.k === "cond") [n.c, n.a, n.b].forEach(visit);
    // The rows of a loop inside this one are its own
    else if (n.k === "call" && !(n.fn in BINDERS)) n.args.forEach(visit);
  };
  visit(body);
  return loop.rows.length ? loop : null;
}
/** Reads more than its slots say, such as a run that is still being solved. */
const opaque = (fn: string, s: Scope): boolean => {
  const u = s.fns.get(fn);
  return !!u && (!!u.native || [...symbols(u.ast)].some((q) => q.endsWith("()") && opaque(q.slice(0, -2), s)));
};
function weigh(n: Ast, s: Scope): number {
  switch (n.k) {
    case "num": case "sym": return 0;
    case "at": return 1 + weigh(n.i, s);
    case "un": case "keep": return weigh(n.a, s);
    case "bin": return (n.op === "^" ? 3 : 1) + weigh(n.a, s) + weigh(n.b, s);
    case "cond": return 1 + weigh(n.c, s) + weigh(n.a, s) + weigh(n.b, s);
    case "call": return (n.fn in BINDERS ? 100 : 3) + (s.fns.get(n.fn)?.cost ?? 0) + n.args.reduce((w, a) => w + weigh(a, s), 0);
  }
}

/** Every slot that some formulas read. */
function reads(asts: Ast[], s: Scope): number[] {
  const out = new Set<number>();
  for (const a of asts)
    for (const name of symbols(a)) {
      if (name.endsWith("()")) s.fns.get(name.slice(0, -2))?.deps.forEach((d) => out.add(d));
      const slot = s.find(name);
      if (slot !== undefined) out.add(slot);
      const row = s.rows.get(name);
      if (row?.mark !== undefined) out.add(row.mark);
      else for (let k = 0; row && k < row.n; k++) out.add(row.slot + k);
    }
  return [...out];
}
const slotOf = (n: Ast, s: Scope) => (n.k === "sym" ? s.find(n.name) : undefined);
const CELLS = 400;
/** The running sum of a density is worked out once, and again only when something in it changes. */
function draw(slot: number, weight: number, lo: Fn, hi: Fn, f: Fn, share: Fn, needs: number[]): Fn {
  const total = new Float64Array(CELLS + 1);
  const seen = new Float64Array(needs.length).fill(NaN);
  let [from, cell] = [0, 0];
  return (e) => {
    const u = share(e);
    let fresh = true;
    for (let i = 0; i < needs.length; i++) if (seen[i] !== e[needs[i]]) {
      seen[i] = e[needs[i]];
      fresh = false;
    }
    if (!fresh || !cell) {
      cell = 0;
      spend(e, CELLS * weight);
      from = lo(e);
      const width = (hi(e) - from) / CELLS;
      for (let i = 0; i < CELLS; i++) {
        e[slot] = from + (i + 0.5) * width;
        total[i + 1] = total[i] + Math.max(0, f(e));
      }
      cell = width;
    }
    const want = u * total[CELLS];
    if (!(total[CELLS] > 0) || !(u >= 0 && u <= 1)) return NaN;
    let [a, b] = [0, CELLS];
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (total[m] <= want) a = m;
      else b = m;
    }
    return from + (a + (want - total[a]) / (total[a + 1] - total[a] || 1)) * cell;
  };
}

/** `p` and `q` are the slots of sides that are a name alone: those are read without a call, which is most of the time of a long sum. */
function binary(op: BinOp, a: Fn, b: Fn, right: Ast, p?: number, q?: number): Fn {
  switch (op) {
    case "+": return p !== undefined ? (q !== undefined ? (e) => e[p] + e[q] : (e) => e[p] + b(e)) : q !== undefined ? (e) => a(e) + e[q] : (e) => a(e) + b(e);
    case "-": return p !== undefined ? (q !== undefined ? (e) => e[p] - e[q] : (e) => e[p] - b(e)) : q !== undefined ? (e) => a(e) - e[q] : (e) => a(e) - b(e);
    case "*": return p !== undefined ? (q !== undefined ? (e) => e[p] * e[q] : (e) => e[p] * b(e)) : q !== undefined ? (e) => a(e) * e[q] : (e) => a(e) * b(e);
    case "/": return p !== undefined ? (q !== undefined ? (e) => e[p] / e[q] : (e) => e[p] / b(e)) : q !== undefined ? (e) => a(e) / e[q] : (e) => a(e) / b(e);
    case "%": return (e) => a(e) % b(e);
    case "^":
      if (right.k === "num" && right.v === 2) {
        return (e) => {
          const v = a(e);
          return v * v;
        };
      }
      return (e) => Math.pow(a(e), b(e));
    case "<": return (e) => (a(e) < b(e) ? 1 : 0);
    case ">": return (e) => (a(e) > b(e) ? 1 : 0);
    case "<=": return (e) => (a(e) <= b(e) ? 1 : 0);
    case ">=": return (e) => (a(e) >= b(e) ? 1 : 0);
    case "==": return (e) => (a(e) === b(e) ? 1 : 0);
    case "!=": return (e) => (a(e) !== b(e) ? 1 : 0);
    case "&&": return (e) => (a(e) && b(e) ? 1 : 0);
    case "||": return (e) => (a(e) || b(e) ? 1 : 0);
  }
}

/** Names used in an expression, without the ones it binds itself. */
export function symbols(n: Ast, out = new Set<string>(), bound: readonly string[] = []): Set<string> {
  if (n.k === "sym") {
    if (!bound.includes(n.name)) out.add(n.name);
  } else if (n.k === "at") {
    out.add(n.name);
    symbols(n.i, out, bound);
  } else if (n.k === "un" || n.k === "keep") symbols(n.a, out, bound);
  else if (n.k === "bin") {
    symbols(n.a, out, bound);
    symbols(n.b, out, bound);
  } else if (n.k === "cond") [n.c, n.a, n.b].forEach((a) => symbols(a, out, bound));
  else if (n.k === "call") {
    const inner = n.fn in BINDERS && n.args[0]?.k === "sym" ? [...bound, n.args[0].name] : bound;
    n.args.forEach((a, i) => (n.fn in BINDERS && i === 0 ? null : symbols(a, out, i === 3 ? inner : bound)));
    if (!(n.fn in BUILTINS) && !(n.fn in BINDERS)) out.add(n.fn + "()");
  }
  return out;
}
