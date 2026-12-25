/**
 * Units as a reader sees them: what a unit is made of, which others it can be shown in, and the change
 * of a value on its way to the screen. The model, the checks, patches, trials and pins keep the units of
 * the document. Only what is written changes, so nothing here ever writes a value back but `typed`.
 *
 * All factors come from units.ts. The two tables below hold names alone.
 */
import { parse, type Ast, type Env } from "./expr.ts";
import { fmt, unitText, valuesOf, withUnit, type Part } from "./text.ts";
import type { Issue, StemDoc } from "./types.ts";
import { convert, parseUnit, sameDim, type Dim } from "./units.ts";

/** The unit that stands for another one on the screen. The keys are written as `unitText` writes them, so degC and °C are one. */
export type ShownUnits = Readonly<Record<string, string>>;
/** Whether a value is a difference between two temperatures. Nobody knows of an "unsure" one, so it keeps its unit */
export type Gap = boolean | "unsure";
/** A value to write, with its unit in the document */
export type Quantity = { unit?: string; gap?: Gap };

/** What a reader is offered when the document says nothing. Only where people really use both. */
const CHOICES: Record<string, readonly string[]> = {
  degC: ["K", "degF"], degF: ["degC", "K"],
  "m/s": ["km/h", "mph"], "km/h": ["m/s", "mph"], mph: ["km/h", "m/s"],
  Pa: ["kPa", "mmHg"], kPa: ["bar", "atm", "psi"], MPa: ["bar", "psi"], bar: ["kPa", "atm", "psi"], atm: ["kPa", "bar"], psi: ["kPa", "bar"], mmHg: ["kPa"],
  kJ: ["kWh", "kcal"], MJ: ["kWh"], kWh: ["MJ"], kW: ["hp"], hp: ["kW"],
  deg: ["rad"], rad: ["deg"], rpm: ["rad/s"], "m^3": ["L"], "kg/m^3": ["g/cm^3"], "g/cm^3": ["kg/m^3"],
};
/** Made at its first use, because text.ts reads this file too */
let table: Map<string, readonly string[]> | undefined;
const chosen = () => (table ??= new Map(Object.entries(CHOICES).map(([u, all]) => [unitText(u), all])));
/** The words that define a unit with a name of its own. */
export const MADE: Readonly<Record<string, string>> = {
  N: "", Hz: "", Pa: "N/m^2", J: "N*m", W: "J/s", C: "A*s", V: "J/C", ohm: "V/A", S: "A/V", F: "C/V", Wb: "V*s", T: "Wb/m^2", H: "Wb/A",
};
const SI = ["m", "kg", "s", "A", "K", "mol", "cd"];
/** Units of temperature, whose zero lies elsewhere */
const HOT = new Set(["°C", "°F", "K"]);
export const isTemperature = (unit: string | undefined): boolean => unit !== undefined && HOT.has(unitText(unit));

// ------------------------------------------------------------------ the change of a value

type Change = { k: number; b: number; unit: string };
const changes = new Map<string, Change>();
function change(from: string, to: string): Change {
  const key = `${from}|${to}`;
  let c = changes.get(key);
  if (!c) changes.set(key, (c = { k: +(parseUnit(from)!.f / parseUnit(to)!.f).toPrecision(12), b: convert(0, from, to), unit: to }));
  return c;
}
const holders = new WeakMap<Env, { now: ShownUnits }>();
/** The values of a running block know in which units they are shown, so every painter that has them writes the same. */
export const showIn = (e: Env, units: { now: ShownUnits }): void => void holders.set(e, units);
/** The units that these values are shown in now. A new object after each change. */
export const shownBy = (e: Env): ShownUnits | undefined => holders.get(e)?.now;
/** A copy of the values is shown as they are. */
export const showLike = <T extends Env>(copy: T, e: Env): T => {
  const h = holders.get(e);
  if (h) holders.set(copy, h);
  return copy;
};
/** How a value is changed for the screen: `k` times it, and `b` more. Null when it is shown as it is. */
export function changeOf(q: Quantity, e: Env | undefined): Change | null {
  if (!q.unit || !e || q.gap === "unsure") return null;
  const now = holders.get(e)?.now;
  if (!now) return null;
  const to = now[unitText(q.unit)];
  if (!to) return null;
  const c = change(q.unit, to);
  return q.gap && c.b ? { ...c, b: 0 } : c;
}
/** The unit that stands beside a value. */
export const unitNow = (q: Quantity, e: Env | undefined): string | undefined => changeOf(q, e)?.unit ?? q.unit;
/** A value and its unit as the reader wants them. `top` is the largest it has been, in the unit of the document. */
export function told(v: number, digits: number, q: Quantity, e: Env | undefined, locale = "en", top = 0): string {
  const c = changeOf(q, e);
  if (!c) return withUnit(fmt(v, digits, locale, top), q.unit);
  return withUnit(fmt(+(v * c.k + c.b).toPrecision(12), digits, locale, top && Math.abs(top * c.k + c.b)), c.unit);
}
/** Decimals for a setting that moves in steps. A step of 1 m/s is 3.6 km/h, and needs one. */
export const decimals = (step: number): number => {
  const d = Math.max(0, Math.min(6, -Math.floor(Math.log10(step) + 1e-9)));
  return Math.min(6, Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) > 1e-6 * step * 10 ** d ? d + 1 : d);
};
/** A setting that moves in steps, written with as many decimals as they need. */
export function toldStep(v: number, step: number, q: Quantity, e: Env | undefined, locale = "en"): string {
  const c = changeOf(q, e);
  const digits = c ? decimals(+(step * c.k).toPrecision(9)) : Math.max(0, Math.min(6, -Math.floor(Math.log10(step) + 1e-9)));
  const s = new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(c ? +(v * c.k + c.b).toPrecision(12) : v);
  return withUnit(s, c ? c.unit : q.unit);
}
/** A value that a reader typed in the shown unit, in the unit of the document again. An end that is typed is that end exactly. */
export function typed(v: number, q: Quantity, e: Env, ends: readonly number[]): number {
  const c = changeOf(q, e);
  if (!c) return v;
  const own = +((v - c.b) / c.k).toPrecision(12);
  const near = ends.find((x) => Math.abs(+(x * c.k + c.b).toPrecision(12) - v) <= 1e-9 * Math.max(1, Math.abs(v)));
  return near ?? own;
}

// ------------------------------------------------------------------ readings and differences

/**
 * 20 °C is 293 K, but 20 degrees more are 20 K more. A name says with its unit which one it is: a reading
 * in °C, a difference in K. A formula that takes one temperature from another is a difference in any unit.
 * Where a text writes °C behind a value in K it can be either, and "unsure" leaves it as it is: 43 °C
 * apart must never become 109 °F apart.
 */
export function isGap(src: string, unit: string | undefined, known: (name: string) => { unit?: string } | undefined): Gap {
  if (!isTemperature(unit)) return false;
  const kelvin = unitText(unit) === "K";
  type Kind = "at" | "gap" | "unsure" | null;
  const go = (n: Ast): Kind => {
    if (n.k === "sym" || n.k === "at") {
      const own = known(n.name)?.unit;
      return !isTemperature(own) ? null : kelvin || unitText(own) !== "K" ? "at" : "unsure";
    }
    if (n.k === "un") return n.op === "-" ? go(n.a) : null;
    if (n.k === "keep") return go(n.a);
    if (n.k === "cond") return go(n.a) ?? go(n.b);
    if (n.k === "call") return ["abs", "max", "min", "clamp"].includes(n.fn) && n.args.length ? go(n.args[0]) : null;
    if (n.k !== "bin") return null;
    const [a, b] = [go(n.a), go(n.b)];
    if (n.op === "-") return a === "at" && b === "at" ? "gap" : a === "at" || !b ? a : "unsure";
    if (n.op === "+") return a === "at" || b === "at" ? "at" : (a ?? b);
    // T/K is a plain number, and the author says what it stands for
    if (n.op === "/" && b) return null;
    if (n.op === "*" || n.op === "/") return a === "gap" || b === "gap" ? "gap" : (a ?? b);
    return null;
  };
  try {
    const kind = go(parse(src));
    return kind === "gap" ? true : kind === "unsure" && "unsure";
  } catch {
    return "unsure";
  }
}

// ------------------------------------------------------------------ what a reader is offered

/** The units that a value in `unit` can be shown in besides its own. */
export function choicesOf(doc: StemDoc, unit: string): readonly string[] {
  const own = Object.entries(doc.units ?? {}).find(([u]) => unitText(u) === unitText(unit));
  return own ? own[1] : (chosen().get(unitText(unit)) ?? []);
}
export type UnitRow = { /** As the document writes it */ unit: string; /** What it is made of: "1 kPa = 1000 N/m² = 1000 kg/(m·s²)" */ made: string; choices: readonly string[] };

const HIGH = "⁰¹²³⁴⁵⁶⁷⁸⁹";
/** 1000, 0.2778 or 10⁶ in front of a unit. */
function factor(f: number, locale: string): string {
  if (Math.abs(f - 1) < 1e-9) return "1\u202f";
  const p = Math.round(Math.log10(f));
  if (Math.abs(p) > 3 && Math.abs(f / 10 ** p - 1) < 1e-9) return `10${[...String(p)].map((c) => (c === "-" ? "⁻" : HIGH[+c])).join("")}\u202f`;
  if (f >= 1e7 || f < 1e-3) return `${fmt(f, 4, locale)}\u202f`;
  const v = Math.abs(f - Math.round(f)) < 1e-6 * f ? Math.round(f) : +f.toPrecision(4);
  return `${v.toLocaleString(locale, { maximumFractionDigits: 6, useGrouping: v >= 1e4 })}\u202f`;
}
/** Exponents as people write them, the mass first: kg*m/s^2 */
function inBase(d: Dim): string {
  const part = (sign: number) => [1, 0, 2, 3, 4, 5, 6].filter((i) => d[i] * sign > 1e-9).map((i) => {
    const p = +Math.abs(d[i]).toFixed(3);
    return SI[i] + (p === 1 ? "" : `^${p}`);
  });
  const [up, down] = [part(1), part(-1)];
  return `${up.join("*") || "1"}${down.length ? `/${down.length > 1 ? `(${down.join("*")})` : down[0]}` : ""}`;
}
/**
 * What a unit is made of, for a reader: "1 kPa = 1000 N/m² = 1000 kg/(m·s²)". First in the words that
 * define it, then in the seven base units. Nothing where it would say nothing new, as for cm, L or rad/s.
 */
export function madeOf(unit: string, locale = "en"): string {
  const u = parseUnit(unit);
  if (!u || u.d.every((p) => Math.abs(p) < 1e-9)) return "";
  if (isTemperature(unit)) return unitText(unit) === "K" ? "" : `0\u202f${unitText(unit)} = ${fmt(convert(0, unit, "K"), 5, locale)}\u202fK`;
  const steps: string[] = [];
  const names = unit.match(/[A-Za-zΩ]+/g) ?? [];
  // N, kPa and mΩ, with at most one letter in front
  const named = (n: string) => Object.keys(MADE).find((k) => n.length <= k.length + 1 && n.endsWith(k) && sameDim(parseUnit(k)!.d, parseUnit(n)?.d ?? []));
  const alone = names.length === 1 && !/[\^/]/.test(unit);
  const own = alone ? named(unitName(unit)) : undefined;
  if (own) MADE[own] && steps.push(factor(u.f, locale) + MADE[own]);
  else if (alone) {
    // psi, atm and hp: how many of the SI unit
    const si = Object.keys(MADE).find((k) => k !== "Hz" && sameDim(parseUnit(k)!.d, u.d));
    if (!si) return "";
    steps.push(factor(u.f, locale) + si);
  } else if (Math.abs(u.f - 1) > 1e-9 ? !chosen().has(unitText(unit)) : !names.some((n) => named(n))) return "";
  const base = inBase(u.d);
  // 1 Hz is 1/s, and not 1 1/s
  if (unitText(base) !== unitText(unit)) steps.push(base.startsWith("1/") ? factor(u.f, locale).replace(/^1\u202f$/, "") + base : factor(u.f, locale) + base);
  return steps.length ? [`1\u202f${unitText(unit)}`, ...steps.map(unitText)].join(" = ") : "";
}
const unitName = (unit: string) => (unit.trim() === "Ω" ? "ohm" : unit.trim().replace(/Ω$/, "ohm"));

type Named = { unit?: string };
/** The units of a block that a reader can ask about, in the order in which they meet them. */
export function unitsOf(b: {
  doc: StemDoc; readouts: readonly Named[]; legend: readonly Named[]; plots: readonly { xUnit?: string; yUnit?: string; right?: Named; y: readonly Named[] }[];
  say: readonly { words: Record<string, Part[]> }[]; about: Record<string, Part[]>;
}, locale = "en"): UnitRow[] {
  const values = (w: Record<string, Part[]>) => Object.values(w).flatMap((ps) => valuesOf(ps));
  const all = [
    ...Object.values(b.doc.params ?? {}).filter((p) => !p.hidden && !p.options), ...b.legend, ...b.readouts,
    ...b.plots.flatMap((p) => [{ unit: p.yUnit }, ...p.y, ...(p.right ? [p.right] : []), { unit: p.xUnit }]), ...values(b.about), ...b.say.flatMap((s) => values(s.words)),
  ];
  const seen = new Set<string>();
  const out: UnitRow[] = [];
  for (const { unit } of all) {
    if (!unit || unit === "1" || seen.has(unitText(unit))) continue;
    seen.add(unitText(unit));
    const row = { unit, made: madeOf(unit, locale), choices: choicesOf(b.doc, unit) };
    if (row.made || row.choices.length) out.push(row);
  }
  // What can be changed goes first
  return [...out.filter((r) => r.choices.length), ...out.filter((r) => !r.choices.length)];
}

/** What is wrong with `units` of a document. */
export function checkUnits(doc: StemDoc, issues: Issue[], used: (unit: string) => boolean, gaps: () => string[]): void {
  for (const [unit, all] of Object.entries(doc.units ?? {})) {
    const path = `units.${unit}`;
    const u = parseUnit(unit);
    if (!u) {
      issues.push({ level: "error", path, message: `"${unit}" is not a unit`, hint: "Write it as the document does, such as kPa or m/s" });
      continue;
    }
    if (!used(unit)) issues.push({ level: "warning", path, message: `Nothing in this document has the unit ${unit}` });
    for (const [i, to] of all.entries()) {
      const v = parseUnit(to);
      if (!v) issues.push({ level: "error", path: `${path}.${i}`, message: `"${to}" is not a unit`, hint: "Write it like bar, km/h or degF" });
      else if (!sameDim(u.d, v.d)) issues.push({ level: "error", path: `${path}.${i}`, message: `${unit} cannot be shown in ${to}. They measure different things` });
      else if (unitText(to) === unitText(unit)) issues.push({ level: "warning", path: `${path}.${i}`, message: `${to} is the unit it has already`, hint: "List only the others" });
    }
    if (unitText(unit) === "K" && all.some((to) => unitText(to) !== "K" && isTemperature(to))) for (const name of gaps()) issues.push({ level: "warning", path, message: `${name} is a difference in K, and would be shown as if it were a temperature`, hint: "Leave out this list, or write the temperatures in degC and only the differences in K" });
  }
}
