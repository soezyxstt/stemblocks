/**
 * Renames things and lets everything that uses them follow: formulas, live values in texts, links to
 * parts, equations, and the lists of the story. The walk follows the format table, so a new field
 * with a formula in it is covered without a change here.
 */
import { BINDERS, BUILTINS, COMMON, CONSTANTS, DOC, liveIn, NODES, parse, READS, VOCABS, type Ast, type Field, type Fields, type StemDoc } from "./core.ts";
import { isObj, rekey, type Obj } from "./paths.ts";

type Visit = {
  /** A formula, and the names that mean something of their own there */
  expr: (src: string, bound: ReadonlySet<string>) => string;
  text: (src: string, bound: ReadonlySet<string>) => string;
  /** The name of a part that stands for a place: "pump" or "pump.out" */
  place?: (src: string) => string;
};
const none: ReadonlySet<string> = new Set();
const plus = (a: ReadonlySet<string>, names: Iterable<string>): ReadonlySet<string> => new Set([...a, ...names]);
const keys = (v: unknown) => (isObj(v) ? Object.keys(v) : []);
const WHEN = DOC.events.of!.fields!.when;
const TEX = DOC.equations.of!.fields!.tex;

function visit(v: unknown, f: Field, bound: ReadonlySet<string>, h: Visit): unknown {
  if (f === WHEN) return typeof v === "string" ? h.expr(v, bound) : v;
  if (f === TEX) return typeof v === "string" ? h.text(v, bound) : v;
  if (f.or) {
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
const inside = (v: Obj, fs: Fields, bound: ReadonlySet<string>, h: Visit): Obj =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Object.hasOwn(fs, k) ? visit(x, fs[k], bound, h) : x]));

/** Names that a node counts or runs with. What is in a group knows those of the group. */
export function localsOf(nodes: Obj, id: string): Set<string> {
  const out = new Set<string>();
  const seen = new Set<string>();
  for (let at: string | undefined = id; at !== undefined && !seen.has(at); ) {
    seen.add(at);
    const n: unknown = Object.hasOwn(nodes, at) ? nodes[at] : undefined;
    if (!isObj(n)) break;
    for (const m of [n.repeat, n.let, n.over, ...[n.curve, n.profile, n.path].map((c) => (isObj(c) ? c.over : undefined))]) keys(m).forEach((k) => out.add(k));
    const type = Object.hasOwn(NODES, String(n.type)) ? NODES[String(n.type)] : undefined;
    for (const k of [...(type?.locals ?? []), ...(type?.counts ?? [])]) out.add(k);
    at = typeof n.in === "string" ? n.in : undefined;
  }
  return out;
}

/** Goes through every formula and text of a document. */
export function walk(doc: StemDoc, h: Visit, params: object = doc.params ?? {}): StemDoc {
  const out: Obj = {};
  for (const [k, v] of Object.entries(doc as unknown as Obj)) {
    const f = Object.hasOwn(DOC, k) ? DOC[k] : undefined;
    if (!f) out[k] = v;
    else if (k === "nodes" && isObj(v)) {
      out[k] = Object.fromEntries(Object.entries(v).map(([id, n]) => {
        const type = isObj(n) ? String(n.type) : "";
        return [id, isObj(n) ? inside(n, { ...COMMON, ...(Object.hasOwn(NODES, type) ? NODES[type].fields : {}) }, localsOf(v, id), h) : n];
      }));
    } else if (["fns", "states", "lists", "fields", "plots"].includes(k) && isObj(v)) {
      out[k] = Object.fromEntries(Object.entries(v).map(([id, x]) => {
        const own = !isObj(x) ? [] : k === "fns" ? (Array.isArray(x.args) ? x.args.map(String) : []) : k === "states" ? (x.count === undefined ? [] : [String(x.index ?? "i")]) : k === "lists" ? [String(x.index ?? "i")] : keys(x.over).filter((n) => !(k === "plots" && Object.hasOwn(params, n)));
        return [id, visit(x, f.of!, plus(none, own), h)];
      }));
    } else out[k] = visit(v, f, none, h);
  }
  return out as unknown as StemDoc;
}

type Spot = { at: number; name: string };
/** Where names stand in a formula, without the ones that a sum or an integral brings itself. */
function spots(n: Ast, out: Spot[], bound: ReadonlySet<string>): void {
  const go = (a: Ast, b = bound) => spots(a, out, b);
  switch (n.k) {
    case "sym": if (!bound.has(n.name)) out.push({ at: n.pos, name: n.name }); return;
    case "at": if (!bound.has(n.name)) out.push({ at: n.pos, name: n.name }); return go(n.i);
    case "un": return go(n.a);
    case "bin": go(n.a); return go(n.b);
    case "cond": go(n.c); go(n.a); return go(n.b);
    case "call": {
      const first = n.args[0];
      const binds = n.fn in BINDERS && first?.k === "sym" ? first.name : undefined;
      if (!(n.fn in BINDERS) && !(n.fn in BUILTINS)) out.push({ at: n.pos, name: n.fn });
      return n.args.forEach((a, i) => (binds !== undefined && i === 0 ? undefined : go(a, binds !== undefined && i === 3 ? plus(bound, [binds]) : bound)));
    }
  }
}
export function renameIn(src: string, to: (name: string) => string | undefined, bound: ReadonlySet<string> = none): string {
  const found: Spot[] = [];
  try {
    spots(parse(src), found, bound);
  } catch {
    // A formula that is not finished yet: every whole word counts
    return src.replace(/(?<![\w.])[A-Za-z_]\w*/g, (w) => (bound.has(w) ? w : (to(w) ?? w)));
  }
  let out = src;
  for (const s of found.sort((a, b) => b.at - a.at)) {
    const next = to(s.name);
    if (next !== undefined) out = out.slice(0, s.at) + next + out.slice(s.at + s.name.length);
  }
  return out;
}

/** Names that formulas share. The same name may not stand in two of these. */
export const SHARED = ["params", "vars", "fns", "states", "lists", "fields"] as const;
const locals = (doc: StemDoc): Set<string> => {
  const out = new Set<string>();
  for (const id in doc.nodes) localsOf(doc.nodes as Obj, id).forEach((n) => out.add(n));
  for (const x of Object.values(doc.fns ?? {})) x.args?.forEach?.((a) => out.add(a));
  for (const x of Object.values(doc.states ?? {})) if (x.count !== undefined) out.add(x.index ?? "i");
  for (const x of Object.values(doc.lists ?? {})) out.add(x.index ?? "i");
  for (const x of [...Object.values(doc.fields ?? {}), ...Object.values(doc.plots ?? {})]) keys(x.over).forEach((k) => out.add(k));
  walk(doc, { expr: (s) => (scan(s, out), s), text: (s) => s });
  return out;
};
const scan = (src: string, out: Set<string>) => {
  for (const m of src.matchAll(/\b(?:sum|integral|quantile)\s*\(\s*([A-Za-z_]\w*)\s*,/g)) out.add(m[1]);
};

/** Why a name cannot be used, or null. */
export function badName(doc: StemDoc, section: string, name: string): string | null {
  const inFormulas = (SHARED as readonly string[]).includes(section);
  if (!name) return "Give it a name";
  if (["__proto__", "constructor", "prototype"].includes(name)) return `"${name}" is reserved. Pick another name`;
  if (!(inFormulas ? /^[A-Za-z_][A-Za-z0-9_]*$/ : /^[A-Za-z_][A-Za-z0-9_-]*$/).test(name)) return inFormulas ? "Use letters, digits and _. Start with a letter" : "Use letters, digits, _ and -. Start with a letter";
  const all = doc as unknown as Obj;
  for (const s of inFormulas ? SHARED : [section]) if (isObj(all[s]) && Object.hasOwn(all[s] as Obj, name)) return `"${name}" is already used`;
  if (inFormulas && (name in BUILTINS || name in BINDERS || name in CONSTANTS || ["t", "px", "py", "pz"].includes(name))) return `"${name}" is reserved. Pick another name`;
  if (inFormulas && locals(doc).has(name)) return `"${name}" already runs or counts inside another part`;
  return null;
}

/** Functions that a part gives to formulas, such as `row_steps()` */
const GIVEN = new RegExp(`\\b([A-Za-z_]\\w*)_(${VOCABS.flatMap((v) => v.gives ?? []).join("|")})(?=\\s*\\()`, "g");
/** Gives an entry of a section another name. Everything that uses it follows. */
export function rename(doc: StemDoc, section: string, from: string, to: string): StemDoc {
  const bad = from === to ? null : badName(doc, section, to);
  if (bad) throw new Error(bad);
  const all = doc as unknown as Obj;
  if (from === to || !isObj(all[section])) return doc;
  let d = { ...all, [section]: rekey(all[section] as Obj, from, to) } as unknown as StemDoc;
  const list = (l: string[] | undefined, was = from, next = to) => l?.map((x) => (x === was ? next : x));
  const model = (n: string) => SHARED.some((s) => isObj(all[s]) && Object.hasOwn(all[s] as Obj, n));

  if (section === "nodes") {
    const links = (s: string) => s.replace(/(\[[^\]]+\]\()([^)\s]+)(\))/g, (m, a, id, z) => (id === from ? a + to + z : m)).replace(/\\sym\{([^{}]*)\}/g, (m, n) => (n === from && !model(from) ? `\\sym{${to}}` : m));
    const calls = (s: string) => s.replace(GIVEN, (m, id, end) => (id === from.replaceAll("-", "_") && !(doc.fns && Object.hasOwn(doc.fns, m)) ? `${to.replaceAll("-", "_")}_${end}` : m));
    d = walk(d, { expr: calls, text: s => calls(links(s)), place: (s) => (s === from || s.startsWith(`${from}.`) ? to + s.slice(from.length) : s) });
    return {
      ...d,
      ...(d.story && { story: d.story.map((b) => ({ ...b, ...(b.focus && { focus: list(b.focus)! }), ...(b.view?.at === from && { view: { ...b.view, at: to } }) })) }),
    };
  }
  const shown = (was: string, next: string, also: readonly string[]) => {
    if (!d.story) return;
    // A plot may have the name of a parameter. Then the old word still points at the plot
    const still = also.some((s) => Object.hasOwn(((d as unknown as Obj)[s] ?? {}) as Obj, was) && !(s === "params" && d.params![was].hidden));
    d = { ...d, story: d.story.map((b) => (b.show?.includes(was) ? { ...b, show: still ? (doc.params?.[from]?.hidden ? b.show : [...new Set([...b.show, next])]) : [...new Set(list(b.show, was, next)!)] } : b)) };
  };
  if (section === "plots" && d.plots) d = { ...d, plots: Object.fromEntries(Object.entries(d.plots).map(([id, p]) => [id, p.under === from ? { ...p, under: to } : p])) };
  if (section === "plots" || section === "equations") {
    shown(from, to, section === "plots" ? ["params", "equations"] : ["params", "plots"]);
    return d;
  }
  if (!(SHARED as readonly string[]).includes(section)) return d;

  const map = new Map([[from, to]]);
  if (section === "fields") for (const r of READS[doc.fields![from].kind] ?? []) map.set(from + r.end, to + r.end);
  const next = (n: string) => map.get(n);
  const formula = (s: string, bound: ReadonlySet<string> = none) => renameIn(s, next, bound);
  const live = (value: string, bound: ReadonlySet<string>) => {
    const [, body, tail] = /^(.*?)((?::\s*\d\s*)?(?:\|(?!\|)[^|]*)?)$/.exec(value)!;
    return `{${formula(body, bound)}${tail}}`;
  };
  const words = (s: string, bound: ReadonlySet<string>) =>
    // In maths the braces that belong to a command are not a value
    s.replace(/\$([^$]+)\$/g, (_, tex: string) => `$${liveIn(tex, (body) => live(body, bound))}$`).replace(/\{([^{}]+)\}|\\sym\{([^{}]*)\}|\]\(([^)\s]+)\)/g, (m, value?: string, sym?: string, ref?: string, at?: number, all?: string) => {
      if (value !== undefined) {
        // Maths is done already
        if ((all!.slice(0, at).match(/\$/g)?.length ?? 0) % 2) return m;
        return live(value, bound);
      }
      if (sym !== undefined) return map.has(sym) ? `\\sym{${next(sym)}}` : m;
      return ref !== undefined && map.has(ref) && !Object.hasOwn(doc.nodes, ref) ? `](${next(ref)})` : m;
    });
  const before = (d.readouts ?? []).map((r) => String(typeof r === "object" ? r.expr : r));
  d = walk(d, { expr: formula, text: words }, doc.params);
  (d.readouts ?? []).forEach((r, i) => {
    const now = String(typeof r === "object" ? r.expr : r);
    if (now !== before[i] && before[i] !== from) shown(before[i], now, []);
  });
  // A beat can name a parameter or a readout. The same word may also be a plot, beside a function of that name
  if (section === "params" || before.includes(from)) shown(from, to, ["plots", "equations"]);
  const set = <T,>(o: Record<string, T> | undefined) => (o && Object.hasOwn(o, from) ? (rekey(o, from, to) as Record<string, T>) : o);
  if (d.events) d = { ...d, events: d.events.map((e) => ({ ...e, set: set(e.set)! })) };
  if (d.checks) d = { ...d, checks: d.checks.map((c) => (c.with ? { ...c, with: set(c.with) } : c)) };
  if (d.story) d = { ...d, story: d.story.map((b) => ({ ...b, ...(b.set && { set: set(b.set) }), ...(b.ask?.set && { ask: { ...b.ask, set: set(b.ask.set) } }) })) };
  if (section === "params") {
    d = { ...d, nodes: Object.fromEntries(Object.entries(d.nodes).map(([id, n]) => [id, isObj(n?.drag) && n.drag.param === from ? { ...n, drag: { ...n.drag, param: to } } : n])) };
    if (d.plots) d = { ...d, plots: Object.fromEntries(Object.entries(d.plots).map(([id, p]) => [id, p.over ? { ...p, over: set(p.over) } : p])) };
  }
  return d;
}
