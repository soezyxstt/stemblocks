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

/** The inch in m, the pound in kg and standard gravity in m/s^2. All three are exact. */
const INCH = 0.0254, POUND = 0.45359237, STANDARD = 9.80665;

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
  "°F": { d: dim(0, 0, 0, 0, 1), f: 5 / 9 }, degF: { d: dim(0, 0, 0, 0, 1), f: 5 / 9 }, "°R": { d: dim(0, 0, 0, 0, 1), f: 5 / 9 }, degR: { d: dim(0, 0, 0, 0, 1), f: 5 / 9 },
  // Units of single fields
  Bq: { d: dim(0, 0, -1), f: 1 }, Ci: { d: dim(0, 0, -1), f: 3.7e10 }, Gy: { d: dim(2, 0, -2), f: 1 }, Sv: { d: dim(2, 0, -2), f: 1 }, kat: { d: dim(0, 0, -1, 0, 0, 1), f: 1 },
  lm: { d: dim(0, 0, 0, 0, 0, 0, 1), f: 1 }, lx: { d: dim(-2, 0, 0, 0, 0, 0, 1), f: 1 }, M: { d: dim(-3, 0, 0, 0, 0, 1), f: 1e3 }, u: { d: dim(0, 1), f: 1.66053906892e-27 }, Da: { d: dim(0, 1), f: 1.66053906892e-27 },
  VA: { d: dim(2, 1, -3), f: 1 }, var: { d: dim(2, 1, -3), f: 1 }, Wh: { d: dim(2, 1, -2), f: 3600 }, Ah: { d: dim(0, 0, 1, 1), f: 3600 },
  "Å": { d: dim(1), f: 1e-10 }, barn: { d: dim(2), f: 1e-28 }, D: { d: dim(1, 0, 1, 1), f: 1e-21 / 299792458 }, G: { d: dim(0, 1, -2, -1), f: 1e-4 },
  P: { d: dim(-1, 1, -1), f: 0.1 }, St: { d: dim(2, 0, -1), f: 1e-4 }, dyn: { d: dim(1, 1, -2), f: 1e-5 }, erg: { d: dim(2, 1, -2), f: 1e-7 }, darcy: { d: dim(2), f: 1e-7 / 101325 },
  au: { d: dim(1), f: 149597870700 }, ly: { d: dim(1), f: 9460730472580800 }, pc: { d: dim(1), f: 149597870700 * 648000 / Math.PI },
  d: { d: dim(0, 0, 1), f: 86400 }, wk: { d: dim(0, 0, 1), f: 604800 }, yr: { d: dim(0, 0, 1), f: 31557600 }, ha: { d: dim(2), f: 1e4 }, ppm: { d: dim(), f: 1e-6 },
  arcmin: { d: dim(), f: Math.PI / 10800 }, arcsec: { d: dim(), f: Math.PI / 648000 },
  cal: { d: dim(2, 1, -2), f: 4.184 }, kgf: { d: dim(1, 1, -2), f: STANDARD }, mmHg: { d: dim(-1, 1, -2), f: 133.322387415 }, Torr: { d: dim(-1, 1, -2), f: 101325 / 760 }, PS: { d: dim(2, 1, -3), f: 75 * STANDARD },
  // Inch and pound, from the exact definitions of 1959
  in: { d: dim(1), f: INCH }, mil: { d: dim(1), f: INCH / 1000 }, ft: { d: dim(1), f: 12 * INCH }, yd: { d: dim(1), f: 36 * INCH }, mi: { d: dim(1), f: 63360 * INCH }, nmi: { d: dim(1), f: 1852 },
  acre: { d: dim(2), f: 43560 * (12 * INCH) ** 2 }, gal: { d: dim(3), f: 231 * INCH ** 3 }, galUK: { d: dim(3), f: 4.54609e-3 }, bbl: { d: dim(3), f: 42 * 231 * INCH ** 3 },
  mph: { d: dim(1, 0, -1), f: 63360 * INCH / 3600 }, kn: { d: dim(1, 0, -1), f: 1852 / 3600 }, gpm: { d: dim(3, 0, -1), f: 231 * INCH ** 3 / 60 }, cfm: { d: dim(3, 0, -1), f: (12 * INCH) ** 3 / 60 },
  lb: { d: dim(0, 1), f: POUND }, lbm: { d: dim(0, 1), f: POUND }, oz: { d: dim(0, 1), f: POUND / 16 }, slug: { d: dim(0, 1), f: POUND * STANDARD / (12 * INCH) }, tonUS: { d: dim(0, 1), f: 2000 * POUND }, lbmol: { d: dim(0, 0, 0, 0, 0, 1), f: POUND * 1000 },
  lbf: { d: dim(1, 1, -2), f: POUND * STANDARD }, kip: { d: dim(1, 1, -2), f: 1000 * POUND * STANDARD }, psi: { d: dim(-1, 1, -2), f: POUND * STANDARD / INCH ** 2 }, ksi: { d: dim(-1, 1, -2), f: 1000 * POUND * STANDARD / INCH ** 2 }, inHg: { d: dim(-1, 1, -2), f: 25.4 * 133.322387415 },
  Btu: { d: dim(2, 1, -2), f: 1055.05585262 }, BTU: { d: dim(2, 1, -2), f: 1055.05585262 }, hp: { d: dim(2, 1, -3), f: 550 * 12 * INCH * POUND * STANDARD }, TR: { d: dim(2, 1, -3), f: 12000 * 1055.05585262 / 3600 },
} satisfies Record<string, Unit>);
const PREFIX: Record<string, number> = Object.assign(Object.create(null), { f: 1e-15, p: 1e-12, n: 1e-9, "µ": 1e-6, "μ": 1e-6, u: 1e-6, m: 1e-3, c: 1e-2, d: 1e-1, h: 1e2, k: 1e3, M: 1e6, G: 1e9, T: 1e12 });
const PLAIN = new Set(["rad", "sr", "1", "%", "deg", "°", "rev", "rpm", "°C", "degC", "min", "h", "atm", "°F", "degF", "°R", "degR", "d", "wk", "yr", "u", "ha", "ppm", "arcmin", "arcsec", "acre", "kn", "mph", "gpm", "cfm", "hp", "PS", "TR"]);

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
        const m = /^(°[CFR]|[A-Za-zΩµμÅ°%]+|1)/.exec(s.slice(i));
        if (!m) return null;
        i += m[0].length;
        u = one(m[0]);
      }
      if (!u) return null;
      const p = /^\^(?:\((-?\d+(?:\.\d+)?)\)|(-?\d+(?:\.\d+)?))/.exec(s.slice(i));
      if (p) i += p[0].length;
      out = times(out, u, sign * (p ? Number(p[1] ?? p[2]) : 1));
      sign = 1;
    }
  };
  const out = product();
  return i < s.length ? null : out;
}

/** Where the scale of a temperature starts, in K */
const ZERO: Record<string, number> = { "°C": 273.15, degC: 273.15, "°F": 273.15 - 32 * 5 / 9, degF: 273.15 - 32 * 5 / 9 };

/** A value in another unit. A temperature alone is a reading, so 100 °C is 373.15 K. In a compound unit, such as W/(m^2*degC), it is a difference. */
export function convert(value: number, from: string, to: string): number {
  const [a, b] = [from, to].map((name) => parseUnit(name) ?? fail(`"${name}" is not a unit. Write it like kN, lbf*ft or W/(m^2*K)`));
  if (!sameDim(a.d, b.d)) fail(`${from} is in ${dimName(a.d)}, and ${to} in ${dimName(b.d)}. They measure different things`);
  const zero = (name: string) => ZERO[name.trim()] ?? 0;
  return Number(((value * a.f + zero(from) - zero(to)) / b.f).toPrecision(12));
}
const fail = (message: string): never => {
  throw new Error(message);
};

/** Reads "100 psi in kPa" and gives the value in the second unit, or null when the text asks for something else. */
export function conversion(text: string): { value: number; unit: string; from: string } | null {
  const asked = text.trim();
  const n = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?/i.exec(asked)?.[0];
  if (n === undefined) return null;
  // The first "in" or "to" with a word on both sides. So "5 in to cm" starts from inches
  const words = asked.slice(n.length).trim().split(/\s+/);
  const i = words.findIndex((w, k) => k > 0 && k < words.length - 1 && /^(?:in|to)$/i.test(w));
  if (i < 0) return null;
  const [from, unit] = [words.slice(0, i).join(" "), words.slice(i + 1).join(" ")];
  return { value: convert(Number(n), from, unit), unit, from: `${n} ${from}` };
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
const PURE = new Set(["exp", "ln", "log10", "sinh", "cosh", "tanh", "asin", "acos", "atan", "expint", "erf", "erfc", "gamma_fn", "bessel_J0", "bessel_J1", "norm_cdf", "norm_inv"]);
const KEEP = new Set(["abs", "floor", "ceil", "round", "fract", "passed"]);
/** Numbers such as 4, 1/2 or 4/3 come from the shape of a law, not from a change of units. 1000, 60, 3.6 or 180 may be such a change. */
const shape = (k: NonNullable<Known>) => k.v !== undefined && [1, 2, 3, 4, 6, 8].some((q) => {
  const x = Math.abs(k.v!) * q;
  const n = Math.round(x);
  return Math.abs(x - n) < 1e-9 && n > 0 && n !== 10 && (n <= 16 || n === 32 || n === 48 || n === 64);
});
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
    if (a && !a.lit && !sameDim(a.d, ONE.d)) throw new UnitError(`${name}() gets a value in ${dimName(a.d)}; it needs a number without a unit. Divide by a reference in the same unit, as in ${name}(x/x0)`);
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
          // Another bare number may be a conversion, so the scale is no longer certain
          const loose = (k: NonNullable<Known>) => k.lit && !shape(k);
          const f = a.f === null || b.f === null || (!lit && (loose(a) || loose(b))) ? null : a.f * b.f ** s;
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
        if (BUILTINS[n.fn]?.row) {
          args.slice(1).forEach((q) => pure(q, n.fn));
          return n.fn === "svd_size" ? a : free;
        }
        if (ANGLE.has(n.fn) || PURE.has(n.fn)) return pure(a, n.fn);
        if (KEEP.has(n.fn)) return a;
        if (SAME.has(n.fn)) return args.reduce((x, y) => same(x, y, `${n.fn}() mixes`));
        if (n.fn === "sqrt" || n.fn === "cbrt") {
          const p = n.fn === "sqrt" ? 0.5 : 1 / 3;
          return a && { d: a.d.map((v) => v * p), f: a.f === null ? null : a.f ** p, lit: a.lit };
        }
        if (n.fn === "clamp") return same(same(a, b, "clamp() mixes"), c, "clamp() mixes");
        if (n.fn === "mix") return same(a, b, "mix() mixes");
        if (n.fn === "smooth" || n.fn === "unmix") same(same(a, b, `${n.fn}() mixes`), c, `${n.fn}() mixes`);
        if (n.fn === "pulse") {
          args.reduce((x, y) => same(x, y, "pulse() mixes"));
          return free;
        }
        if (n.fn === "remap") {
          same(same(a, b, "remap() input mixes"), c, "remap() input mixes");
          return same(args[3], args[4], "remap() output mixes");
        }
        if (n.fn === "bounce") return pure(a, "bounce");
        if (n.fn === "even" || n.fn === "slot") {
          pure(a, n.fn);
          pure(b, n.fn);
          return same(args[2], args[3], `${n.fn}() mixes`);
        }
        if (n.fn === "pick") {
          pure(a, "pick");
          return args.slice(1).reduce((x, y) => same(x, y, "pick() mixes"));
        }
        if (n.fn === "atan2") same(a, b, "atan2() mixes");
        return free;
      }
    }
  };
  return go(n, sym);
}
