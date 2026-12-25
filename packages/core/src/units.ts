/**
 * Units as seven SI exponents and a factor. The checker walks every formula with them, so
 * "force = mass * velocity" is caught before anyone sees it move.
 */
import { BINDERS, BUILTINS, type Ast } from "./expr.ts";

/** Exponents of m, kg, s, A, K, mol, cd */
export type Dim = readonly number[];
export type Unit = { d: Dim; f: number };

const dim = (...v: number[]): Dim => [0, 1, 2, 3, 4, 5, 6].map((i) => v[i] ?? 0);
export const ONE: Unit = { d: dim(), f: 1 };

const BASE: Record<string, Unit> = Object.assign(Object.create(null), {
  m: { d: dim(1), f: 1 }, g: { d: dim(0, 1), f: 1e-3 }, s: { d: dim(0, 0, 1), f: 1 }, A: { d: dim(0, 0, 0, 1), f: 1 },
  K: { d: dim(0, 0, 0, 0, 1), f: 1 }, mol: { d: dim(0, 0, 0, 0, 0, 1), f: 1 }, cd: { d: dim(0, 0, 0, 0, 0, 0, 1), f: 1 },
  N: { d: dim(1, 1, -2), f: 1 }, Pa: { d: dim(-1, 1, -2), f: 1 }, J: { d: dim(2, 1, -2), f: 1 }, W: { d: dim(2, 1, -3), f: 1 },
  Hz: { d: dim(0, 0, -1), f: 1 }, C: { d: dim(0, 0, 1, 1), f: 1 }, V: { d: dim(2, 1, -3, -1), f: 1 }, F: { d: dim(-2, -1, 4, 2), f: 1 },
  "Ω": { d: dim(2, 1, -3, -2), f: 1 }, ohm: { d: dim(2, 1, -3, -2), f: 1 }, S: { d: dim(-2, -1, 3, 2), f: 1 },
  Wb: { d: dim(2, 1, -2, -1), f: 1 }, T: { d: dim(0, 1, -2, -1), f: 1 }, H: { d: dim(2, 1, -2, -2), f: 1 },
  L: { d: dim(3), f: 1e-3 }, bar: { d: dim(-1, 1, -2), f: 1e5 }, atm: { d: dim(-1, 1, -2), f: 101325 }, eV: { d: dim(2, 1, -2), f: 1.602176634e-19 },
  t: { d: dim(0, 1), f: 1e3 }, min: { d: dim(0, 0, 1), f: 60 }, h: { d: dim(0, 0, 1), f: 3600 },
  rad: ONE, sr: ONE, "1": ONE, "%": { d: dim(), f: 0.01 }, deg: { d: dim(), f: Math.PI / 180 }, "°": { d: dim(), f: Math.PI / 180 },
  rev: { d: dim(), f: Math.PI * 2 }, rpm: { d: dim(0, 0, -1), f: (Math.PI * 2) / 60 },
  // A temperature in degrees Celsius is checked as a difference; the offset stays with the author
  "°C": { d: dim(0, 0, 0, 0, 1), f: 1 }, degC: { d: dim(0, 0, 0, 0, 1), f: 1 },
} satisfies Record<string, Unit>);
const PREFIX: Record<string, number> = Object.assign(Object.create(null), { f: 1e-15, p: 1e-12, n: 1e-9, "µ": 1e-6, "μ": 1e-6, u: 1e-6, m: 1e-3, c: 1e-2, d: 1e-1, k: 1e3, M: 1e6, G: 1e9, T: 1e12 });
const PLAIN = new Set(["rad", "sr", "1", "%", "deg", "°", "rev", "rpm", "°C", "degC", "min", "h", "atm"]);

function one(name: string): Unit | null {
  if (name in BASE) return BASE[name];
  const rest = name.slice(1);
  if (name[0] in PREFIX && rest in BASE && !PLAIN.has(rest)) return { d: BASE[rest].d, f: BASE[rest].f * PREFIX[name[0]] };
  return null;
}
const times = (a: Unit, b: Unit, p = 1): Unit => ({ d: a.d.map((v, i) => v + b.d[i] * p), f: a.f * b.f ** p });

/** Reads "kg·m/s^2", "W/(m^2 K)", "m²", "1/s". Returns null when a part is unknown. */
export function parseUnit(src: string): Unit | null {
  const sup: Record<string, string> = { "⁻": "-", "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6" };
  const s = src.trim().replace(/[⁻⁰¹²³⁴⁵⁶]+/g, (m) => "^" + [...m].map((c) => sup[c]).join(""));
  if (!s) return ONE;
  let i = 0;
  const skip = () => {
    while (/[\s·*.]/.test(s[i] ?? "")) i++;
  };
  const product = (): Unit | null => {
    let out: Unit = ONE;
    let sign = 1;
    for (;;) {
      skip();
      if (i >= s.length || s[i] === ")") return out;
      if (s[i] === "/") {
        i++;
        sign = -1;
        skip();
      }
      let u: Unit | null;
      if (s[i] === "(") {
        i++;
        u = product();
        if (s[i] !== ")") return null;
        i++;
      } else {
        const m = /^(°C|[A-Za-zΩµμ°%]+|1)/.exec(s.slice(i));
        if (!m) return null;
        i += m[0].length;
        u = one(m[0]);
      }
      if (!u) return null;
      const p = /^\^\(?(-?\d+(?:\.\d+)?)\)?/.exec(s.slice(i));
      if (p) i += p[0].length;
      out = times(out, u, sign * (p ? Number(p[1]) : 1));
      sign = 1;
    }
  };
  const out = product();
  return i < s.length ? null : out;
}

export const sameDim = (a: Dim, b: Dim) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
const NAMES = ["m", "kg", "s", "A", "K", "mol", "cd"];
export function dimName(d: Dim): string {
  const known = Object.entries(BASE).find(([n, u]) => ["N", "Pa", "J", "W", "V", "Ω", "T"].includes(n) && sameDim(u.d, d));
  if (known) return known[0];
  const parts = d.map((p, i) => (Math.abs(p) < 1e-9 ? "" : NAMES[i] + (p === 1 ? "" : "^" + +p.toFixed(3)))).filter(Boolean);
  return parts.join("·") || "no unit";
}

/** What the checker knows about a value. `lit`: a bare number, which fits any unit in a sum. */
export type Known = { d: Dim; f: number | null; lit?: boolean; v?: number } | null;
export class UnitError extends Error {}

type Lookup = (name: string) => Known | undefined;
type FnLookup = (name: string) => { args: string[]; ast: Ast; table?: { input: string; output: string } } | undefined;

const ANGLE = new Set(["sin", "cos", "tan"]);
const PURE = new Set(["exp", "ln", "log10", "sinh", "cosh", "tanh", "asin", "acos", "atan"]);
const KEEP = new Set(["abs", "floor", "ceil", "round", "fract", "passed"]);
const turns = (n: Ast) => n.k === "sym" && (n.name === "pi" || n.name === "tau");
const SAME = new Set(["min", "max", "hypot", "wrap"]);

/** Infers the unit of a formula. Throws a UnitError where it cannot be right. */
export function infer(n: Ast, sym: Lookup, fn: FnLookup): Known {
  const free: Known = { d: ONE.d, f: 1 };
  const same = (a: Known, b: Known, what: string): Known => {
    if (!a || !b) return a ?? b;
    if (a.lit) return b.lit ? { ...a, v: undefined } : b;
    if (b.lit) return a;
    if (!sameDim(a.d, b.d)) throw new UnitError(`${what} ${dimName(a.d)} and ${dimName(b.d)}`);
    if (a.f !== null && b.f !== null && Math.abs(a.f / b.f - 1) > 1e-6) throw new UnitError(`${what} two scales of ${dimName(a.d)}, a factor of ${+(a.f / b.f).toPrecision(4)} apart`);
    return { d: a.d, f: a.f ?? b.f };
  };
  const pure = (a: Known, name: string) => {
    if (a && !a.lit && !sameDim(a.d, ONE.d)) throw new UnitError(`${name}() gets a value in ${dimName(a.d)}; it needs a number without a unit`);
    if (a && ANGLE.has(name) && a.f !== null && Math.abs(a.f - Math.PI / 180) < 1e-9) throw new UnitError(`${name}() gets degrees; multiply by pi/180 first`);
    return free;
  };
  const go = (n: Ast, sym: Lookup): Known => {
    switch (n.k) {
      case "num": return { d: ONE.d, f: 1, lit: true, v: n.v };
      case "sym": {
        if (n.name === "none") return null;
        const k = sym(n.name);
        return k === undefined ? { d: ONE.d, f: 1 } : k;
      }
      case "at": {
        const i = go(n.i, sym);
        if (i && !i.lit && !sameDim(i.d, ONE.d)) throw new UnitError(`${n.name}[...] is asked for in ${dimName(i.d)}; a place in a row has no unit`);
        const k = sym(n.name);
        return k === undefined ? null : k;
      }
      case "un": {
        const a = go(n.a, sym);
        return n.op === "!" ? free : a && { ...a, v: a.v === undefined ? undefined : -a.v };
      }
      case "keep":
        return go(n.a, sym);
      case "cond":
        go(n.c, sym);
        return same(go(n.a, sym), go(n.b, sym), "The two outcomes of ? : are in");
      case "bin": {
        const [a, b] = [go(n.a, sym), go(n.b, sym)];
        if (n.op === "&&" || n.op === "||") return free;
        if (n.op === "+" || n.op === "-") return same(a, b, n.op === "+" ? "Adds" : "Subtracts");
        if (n.op === "%") return same(a, b, "Takes the remainder of");
        if (n.op === "^") {
          if (!a) return null;
          if (a.lit || sameDim(a.d, ONE.d)) return a.lit && b?.lit ? { ...free, lit: true } : { d: ONE.d, f: a.f };
          if (b?.v === undefined) throw new UnitError(`A value in ${dimName(a.d)} is raised to a power that changes`);
          const p = b.v;
          return { d: a.d.map((v) => v * p), f: a.f === null ? null : a.f ** p };
        }
        if (n.op === "*" || n.op === "/") {
          if (!a || !b) return null;
          const s = n.op === "*" ? 1 : -1;
          const lit = a.lit && b.lit;
          // A bare number, pi or tau may be a conversion, so the scale is no longer certain
          const f = a.f === null || b.f === null || (!lit && (a.lit || b.lit || turns(n.a) || turns(n.b))) ? null : a.f * b.f ** s;
          return { d: a.d.map((v, i) => v + b.d[i] * s), f, lit, v: lit && a.v !== undefined && b.v !== undefined ? (s > 0 ? a.v * b.v : a.v / b.v) : undefined };
        }
        same(a, b, "Compares");
        return free;
      }
      case "call": {
        if (n.fn in BINDERS) {
          const [v, a, b, body] = n.args;
          const lim = same(go(a, sym), go(b, sym), "The limits are in");
          const name = v.k === "sym" ? v.name : "";
          const inner = go(body, (s) => (s === name ? (lim?.lit ? free : lim) : sym(s)));
          if (n.fn === "quantile") {
            pure(go(n.args[4], sym), "quantile");
            return lim;
          }
          if (n.fn === "sum" || !inner || !lim) return inner;
          return { d: inner.d.map((x, i) => x + lim.d[i]), f: inner.f === null || lim.f === null ? null : inner.f * lim.f };
        }
        const user = fn(n.fn);
        if (user && !user.table) {
          // y(0) means the start of the beam: a zero has whatever unit is asked for
          const given = n.args.map((a) => go(a, sym)).map((a) => (a?.lit && a.v === 0 ? null : a));
          return go(user.ast, (s) => {
            const at = user.args.indexOf(s);
            return at < 0 ? sym(s) : given[at];
          });
        }
        const args = n.args.map((a) => go(a, sym));
        const own = user?.table ? [[user.table.input], user.table.output] as const : BUILTINS[n.fn]?.units;
        if (own) {
          own[0].forEach((u, i) => {
            const want = parseUnit(u)!;
            const k = args[i];
            if (!k || k.lit) return;
            if (!sameDim(k.d, want.d)) throw new UnitError(`${n.fn}() takes ${u} at place ${i + 1}, not ${dimName(k.d)}`);
            if (k.f !== null && Math.abs(k.f / want.f - 1) > 1e-6) throw new UnitError(`${n.fn}() takes ${u} at place ${i + 1}; this value is off by a factor of ${+(k.f / want.f).toPrecision(4)}`);
          });
          return parseUnit(own[1])!;
        }
        const [a, b, c] = args;
        if (ANGLE.has(n.fn) || PURE.has(n.fn)) return pure(a, n.fn);
        if (KEEP.has(n.fn)) return a;
        if (SAME.has(n.fn)) return args.reduce((x, y) => same(x, y, `${n.fn}() mixes`));
        if (n.fn === "sqrt" || n.fn === "cbrt") {
          const p = n.fn === "sqrt" ? 0.5 : 1 / 3;
          return a && { d: a.d.map((v) => v * p), f: a.f === null ? null : a.f ** p, lit: a.lit };
        }
        if (n.fn === "clamp") return same(same(a, b, "clamp() mixes"), c, "clamp() mixes");
        if (n.fn === "mix") return same(a, b, "mix() mixes");
        if (n.fn === "smooth") same(same(a, b, "smooth() mixes"), c, "smooth() mixes");
        if (n.fn === "atan2") same(a, b, "atan2() mixes");
        return free;
      }
    }
  };
  return go(n, sym);
}
