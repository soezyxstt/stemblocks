/**
 * Goes through the formulas, texts and names in a document, by the table of the format. A new field with
 * a formula in it is covered without a change here. Own parts are expanded with it, and the Studio
 * renames with it.
 */
import { BINDERS, BUILTINS, parse, type Ast } from "./expr.ts";
import type { Field, Fields } from "./form.ts";
import { DOC, NODES, VARY } from "./spec.ts";
import type { NodeType } from "./vocab.ts";

export type Visit = {
  /** A formula, and the names that mean something of their own there */
  expr: (src: string, bound: ReadonlySet<string>) => unknown;
  text: (src: string, bound: ReadonlySet<string>) => unknown;
  /** The name of a part that stands for a place: "pump" or "pump.out" */
  place?: (src: string) => unknown;
  /** Looked at before the others. What it gives stands for the whole value */
  whole?: (v: unknown, f: Field) => unknown;
};
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const none: ReadonlySet<string> = new Set();
export const plus = (a: ReadonlySet<string>, names: Iterable<string>): ReadonlySet<string> => new Set([...a, ...names]);
const keys = (v: unknown) => (isObj(v) ? Object.keys(v) : []);
const WHEN = DOC.events.of!.fields!.when;
const TEX = DOC.equations.of!.fields!.tex;
/** `req` makes a copy of a field, with the same inside */
const isVary = (f: Field) => f.t === "map" && f.of === VARY.of;

export function visit(v: unknown, f: Field, bound: ReadonlySet<string>, h: Visit): unknown {
  if (h.whole) {
    const w = h.whole(v, f);
    if (w !== undefined) return w;
  }
  if (f === WHEN) return typeof v === "string" ? h.expr(v, bound) : v;
  if (isVary(f)) return isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, visit(x, f.of!, plus(bound, ["k"]), h)])) : v;
  if (f === TEX) return typeof v === "string" ? h.text(v, bound) : v;
  if (f.or) {
    // A side is a word, or a formula that chooses between the words
    if (f.t === "enum" && f.or.t === "expr" && typeof v === "string") return f.values!.includes(v) ? v : h.expr(v, plus(bound, f.values!));
    const main = Array.isArray(v) ? f.t === "list" || f.t === "vec" : isObj(v) ? f.t === "object" || f.t === "map" : typeof v === "string" ? f.t === "expr" || f.t === "enum" || f.t === "string" || !!f.place : f.t === "expr";
    if (main) return visit(v, { ...f, or: undefined }, bound, h);
    // A curve or a readout may be given by its formula alone
    return typeof v === "string" ? h.expr(v, bound) : visit(v, f.or, bound, h);
  }
  switch (f.t) {
    case "expr": return typeof v === "string" ? h.expr(v, bound) : v;
    case "vec": case "point": case "span": return Array.isArray(v) ? v.map((x) => (typeof x === "string" ? h.expr(x, bound) : x)) : typeof v === "string" && f.place && h.place ? h.place(v) : v;
    case "text": return typeof v === "string" ? h.text(v, bound) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([l, s]) => [l, typeof s === "string" ? h.text(s, bound) : s])) : v;
    case "string": return typeof v === "string" && f.node && h.place ? h.place(v) : v;
    case "list": return Array.isArray(v) ? v.map((x) => visit(x, f.of!, bound, h)) : v;
    case "map": return isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, visit(x, f.of!, bound, h)])) : v;
    case "object": return isObj(v) ? inside(v, f.fields!, bound, h) : v;
    default: return v;
  }
}
export const inside = (v: Obj, fs: Fields, bound: ReadonlySet<string>, h: Visit): Obj =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Object.hasOwn(fs, k) ? visit(x, fs[k], bound, h) : x]));

/** The names that a node counts or runs with itself. */
export function runs(n: Obj): string[] {
  return [n.repeat, n.let, n.over, ...[n.curve, n.profile, n.path].map((c) => (isObj(c) ? c.over : undefined))].flatMap(keys);
}
/** The names that its type gives to its formulas. */
export const given = (type: NodeType | undefined): string[] => [...(type?.locals ?? []), ...(type?.counts ?? [])];

/** Names that a node counts or runs with. What is in a group knows those of the group. */
export function localsOf(nodes: Obj, id: string): Set<string> {
  const out = new Set<string>();
  const seen = new Set<string>();
  for (let at: string | undefined = id; at !== undefined && !seen.has(at); ) {
    seen.add(at);
    const n: unknown = Object.hasOwn(nodes, at) ? nodes[at] : undefined;
    if (!isObj(n)) break;
    for (const k of [...runs(n), ...given(Object.hasOwn(NODES, String(n.type)) ? NODES[String(n.type)] : undefined)]) out.add(k);
    at = typeof n.in === "string" ? n.in : undefined;
  }
  return out;
}

/** How a name stands in a formula: alone, as a row in `T[i]`, or as a function. */
export type Use = "sym" | "at" | "call";
type Spot = { at: number; name: string; use: Use };
/** Where names stand in a formula, without the ones that a sum or an integral brings itself. */
function spots(n: Ast, out: Spot[], bound: ReadonlySet<string>): void {
  const go = (a: Ast, b = bound) => spots(a, out, b);
  switch (n.k) {
    case "sym": if (!bound.has(n.name)) out.push({ at: n.pos, name: n.name, use: "sym" }); return;
    case "at": if (!bound.has(n.name)) out.push({ at: n.pos, name: n.name, use: "at" }); return go(n.i);
    case "un": return go(n.a);
    case "bin": go(n.a); return go(n.b);
    case "cond": go(n.c); go(n.a); return go(n.b);
    case "call": {
      const first = n.args[0];
      const binds = n.fn in BINDERS && first?.k === "sym" ? first.name : undefined;
      if (!(n.fn in BINDERS) && !(n.fn in BUILTINS)) out.push({ at: n.pos, name: n.fn, use: "call" });
      return n.args.forEach((a, i) => (binds !== undefined && i === 0 ? undefined : go(a, binds !== undefined && i === 3 ? plus(bound, [binds]) : bound)));
    }
  }
}
export function renameIn(src: string, to: (name: string, use: Use) => string | undefined, bound: ReadonlySet<string> = none): string {
  const found: Spot[] = [];
  try {
    spots(parse(src), found, bound);
  } catch {
    // A formula that is not finished yet: every whole word counts
    return src.replace(/(?<![\w.])[A-Za-z_]\w*/g, (w) => (bound.has(w) ? w : (to(w, "sym") ?? w)));
  }
  let out = src;
  for (const s of found.sort((a, b) => b.at - a.at)) {
    const next = to(s.name, s.use);
    if (next !== undefined) out = out.slice(0, s.at) + next + out.slice(s.at + s.name.length);
  }
  return out;
}

/** A value between braces: its formula, and the `:digits|unit` after it. */
export function slotOf(value: string): [body: string, tail: string] {
  const [, body, tail] = /^(.*?)((?::\s*\d\s*)?(?:\|(?!\|)[^|]*)?)$/.exec(value) ?? [value, value, ""];
  return [body, tail];
}
