/**
 * Renames things and lets everything that uses them follow: formulas, live values in texts, links to
 * parts, equations, and the lists of the story. The walk follows the format table, so a new field
 * with a formula in it is covered without a change here.
 */
import { BINDERS, BUILTINS, COMMON, CONSTANTS, DOC, inputKind, inside, KINDS, liveIn, localsOf, MAPS, MATHS, NODES, plus, READS, renameIn, slotOf, styleFields, TAKEN, TONES, typeIn, visit, VOCABS, type StemDoc, type Visit } from "./core.ts";
import { isObj, rekey, type Obj } from "./paths.ts";

export { localsOf, renameIn };
const none: ReadonlySet<string> = new Set();
const keys = (v: unknown) => (isObj(v) ? Object.keys(v) : []);
const each = (v: Obj, f: (x: unknown, k: string) => unknown): Obj => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, f(x, k)]));

const nodesOf = (doc: StemDoc, nodes: Obj, own: ReadonlySet<string>, h: Visit): Obj =>
  each(nodes, (n, id) => (isObj(n) ? inside(n, { ...COMMON, ...typeIn(doc, n.type)?.fields }, plus(own, localsOf(nodes, id)), h) : n));
/** The names that the formulas inside an own part have for themselves. */
const innerOf = (def: unknown) => new Set(isObj(def) ? [...keys(def.inputs), ...keys(def.vars)] : []);
function partOf(doc: StemDoc, def: Obj, own: ReadonlySet<string>, h: Visit): Obj {
  const fs = DOC.parts.of!.fields!;
  const out = { ...def };
  // What an input is without a value from outside, so its own names mean nothing there
  if (isObj(def.inputs)) out.inputs = each(def.inputs, (x) => (isObj(x) && x.value !== undefined ? { ...x, value: visit(x.value, KINDS[inputKind(x)] ?? KINDS.word, none, h) } : x));
  if (isObj(def.nodes)) out.nodes = nodesOf(doc, def.nodes, own, h);
  for (const k of ["about", "vars", "ports", "legend"]) if (def[k] !== undefined) out[k] = visit(def[k], fs[k], own, h);
  return out;
}

/** Goes through every formula and text of a document. */
export function walk(doc: StemDoc, h: Visit, params: object = doc.params ?? {}): StemDoc {
  const out: Obj = {};
  for (const [k, v] of Object.entries(doc as unknown as Obj)) {
    const f = Object.hasOwn(DOC, k) ? DOC[k] : undefined;
    if (!f) out[k] = v;
    else if (k === "nodes" && isObj(v)) out[k] = nodesOf(doc, v, none, h);
    else if (k === "parts" && isObj(v)) out[k] = each(v, (def) => (isObj(def) ? partOf(doc, def, innerOf(def), h) : def));
    else if (k === "styles" && isObj(v)) out[k] = each(v, (x, name) => (isObj(x) ? inside(x, styleFields(doc, name), none, h) : x));
    // Colours hold no names
    else if (k === "tones" || k === "maps") out[k] = v;
    else if (["fns", "states", "lists", "fields", "plots"].includes(k) && isObj(v)) {
      out[k] = Object.fromEntries(Object.entries(v).map(([id, x]) => {
        const own = !isObj(x) ? [] : k === "fns" ? (Array.isArray(x.args) ? x.args.map(String) : []) : k === "states" ? (x.count === undefined ? [] : [String(x.index ?? "i")]) : k === "lists" ? [String(x.index ?? "i")] : [...keys(x.over).filter((n) => !(k === "plots" && Object.hasOwn(params, n))), ...(k === "plots" ? samples(x) : [])];
        return [id, visit(x, f.of!, plus(none, own), h)];
      }));
    } else out[k] = visit(v, f, none, h);
  }
  return out as unknown as StemDoc;
}

/** What the boxes of a chart count with. */
const samples = (x: object): string[] => ("y" in x && Array.isArray(x.y) ? x.y.flatMap((s) => (isObj(s) ? keys(s.sample) : [])) : []);

/** Names that formulas share. The same name may not stand in two of these. */
export const SHARED = ["params", "vars", "fns", "states", "lists", "fields"] as const;
const locals = (doc: StemDoc): Set<string> => {
  const out = new Set<string>();
  for (const id in doc.nodes) localsOf(doc.nodes as Obj, id).forEach((n) => out.add(n));
  for (const x of Object.values(doc.fns ?? {})) x.args?.forEach?.((a) => out.add(a));
  for (const x of Object.values(doc.states ?? {})) if (x.count !== undefined) out.add(x.index ?? "i");
  for (const x of Object.values(doc.lists ?? {})) out.add(x.index ?? "i");
  for (const x of [...Object.values(doc.fields ?? {}), ...Object.values(doc.plots ?? {})]) [...keys(x.over), ...samples(x)].forEach((k) => out.add(k));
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
  if (section === "parts" && Object.hasOwn(NODES, name)) return `"${name}" is a type of the format already. Pick another name`;
  if (inFormulas && locals(doc).has(name)) return `"${name}" already runs or counts inside another part`;
  return null;
}

/** Functions that a part gives to formulas, such as `row_steps()` */
const GIVEN = new Set(VOCABS.flatMap((v) => v.gives ?? []));
const linked = (s: string, from: string, to: string) => s.replace(/(\[[^\]]+\]\()([^)\s]+)(\))/g, (m, a, id, z) => (id === from ? a + to + z : m));
const placed = (from: string, to: string) => (s: string) => (s === from || s.startsWith(`${from}.`) || s.startsWith(`${from}/`) ? to + s.slice(from.length) : s);
/** Texts with other names in the values between braces, the symbols and the links. */
const wording = (next: (n: string) => string | undefined, link: (id: string) => boolean) => (s: string, bound: ReadonlySet<string>): string => {
  const live = (value: string) => {
    const [body, tail] = slotOf(value);
    return `{${renameIn(body, next, bound)}${tail}}`;
  };
  // In maths the braces that belong to a command (or \term{id}{body}) are not a live {value} slot
  return s.replace(new RegExp(MATHS, "g"), (_, tex: string) => `$${liveIn(tex, live)}$`).replace(/\\term\{[^{}]*\}(?:\{[^{}]*\})?|\{([^{}]+)\}|\\sym\{([^{}]*)\}|\]\(([^)\s]+)\)/g, (m, value?: string, sym?: string, ref?: string, at?: number, all?: string) => {
    if (value !== undefined) {
      // Maths is done already
      if ((all!.slice(0, at).match(/(?<!\\)\$/g)?.length ?? 0) % 2) return m;
      return live(value);
    }
    if (sym !== undefined) return next(sym) !== undefined ? `\\sym{${next(sym)}}` : m;
    if (ref !== undefined) return next(ref) !== undefined && link(ref) ? `](${next(ref)})` : m;
    return m;
  });
};
/** Does something to the nodes of the document and to those inside its own parts. */
const everywhere = (doc: StemDoc, f: (nodes: Obj) => Obj): StemDoc => ({
  ...doc, nodes: f(doc.nodes as Obj) as StemDoc["nodes"],
  ...(doc.parts && { parts: each(doc.parts as Obj, (def) => (isObj(def) && isObj(def.nodes) ? { ...def, nodes: f(def.nodes) } : def)) as StemDoc["parts"] }),
});

export type Inner = "inputs" | "vars" | "nodes" | "ports";
/** Gives something inside an own part another name. The part itself and all who use it follow. */
export function renameInner(doc: StemDoc, part: string, group: Inner, from: string, to: string): StemDoc {
  if (from === to) return doc;
  const def = doc.parts![part] as unknown as Obj;
  const nodes = (def.nodes ?? {}) as Obj;
  const formulas = group === "inputs" || group === "vars";
  if (!(formulas ? /^[A-Za-z_]\w*$/ : /^[A-Za-z_][\w-]*$/).test(to)) throw new Error(formulas ? "Use letters, digits and _" : "Use letters, digits, _ and -");
  if (formulas ? innerOf(def).has(to) : Object.hasOwn(def[group] as Obj, to)) throw new Error(`"${to}" is already used`);
  if (group === "inputs" && TAKEN.has(to)) throw new Error(`Every node has a field "${to}" already. Pick another name`);
  if (formulas && (to in BUILTINS || to in BINDERS || to in CONSTANTS || ["t", "px", "py", "pz"].includes(to))) throw new Error(`"${to}" is reserved. Pick another name`);
  if (formulas && Object.keys(nodes).some((id) => localsOf(nodes, id).has(to))) throw new Error(`"${to}" already runs or counts inside this part`);
  const next = (n: string) => (n === from ? to : undefined);
  const same: Visit = { expr: (s) => s, text: (s) => s };
  const keep = (now: Obj): StemDoc => ({ ...doc, parts: { ...doc.parts, [part]: { ...now, [group]: rekey(now[group] as Obj, from, to) } } }) as unknown as StemDoc;
  const uses = (n: unknown): n is Obj => isObj(n) && n.type === part;
  if (group === "nodes") return keep(partOf(doc, def, none, { ...same, text: (s) => linked(s, from, to), place: placed(from, to) }));
  if (group === "ports") return everywhere(keep(def), (ns) => nodesOf(doc, ns, none, { ...same, place: (s) => (s.endsWith(`.${from}`) && uses(ns[s.slice(0, -from.length - 1)]) ? s.slice(0, -from.length) + to : s) }));
  const kind = group === "inputs" ? inputKind((def.inputs as Obj)[from]) : "number";
  const d = keep(partOf(doc, def, none, {
    expr: (s, bound) => renameIn(s, next, bound), text: wording(next, () => false), place: kind === "place" ? placed(from, to) : undefined,
    whole: (v, f) => (v === from && (kind === "number" ? f.t === "number" || f === COMMON.drag.fields!.param : f.t !== "text" && f.t !== "expr") ? to : undefined),
  }));
  if (group === "vars") return d;
  const styles = d.styles as Obj | undefined;
  const given = (n: Obj) => (Object.hasOwn(n, from) ? rekey(n, from, to) : n);
  return everywhere({ ...d, ...(isObj(styles?.[part]) && { styles: { ...styles, [part]: given(styles![part] as Obj) } as StemDoc["styles"] }) }, (ns) => each(ns, (n) => (uses(n) ? given(n) : n)));
}

/** Gives an entry of a section another name. Everything that uses it follows. */
export function rename(doc: StemDoc, section: string, from: string, to: string): StemDoc {
  const bad = from === to ? null : badName(doc, section, to);
  if (bad) throw new Error(bad);
  const all = doc as unknown as Obj;
  if (from === to || !isObj(all[section])) return doc;
  let d = { ...all, [section]: rekey(all[section] as Obj, from, to) } as unknown as StemDoc;
  const list = (l: string[] | undefined, was = from, next = to) => l?.map((x) => (x === was ? next : x));
  const model = (n: string) => SHARED.some((s) => isObj(all[s]) && Object.hasOwn(all[s] as Obj, n));

  if (section === "parts" || section === "styles") {
    // The style of an own part has the name of the part
    if (section === "parts" && isObj(all.styles) && Object.hasOwn(all.styles, from) && !Object.hasOwn(all.styles, to)) d = { ...d, styles: rekey(all.styles, from, to) as StemDoc["styles"] };
    const swap = (nodes: Obj) => each(nodes, (n) => {
      if (!isObj(n)) return n;
      if (section === "parts") return n.type === from ? { ...n, type: to } : n;
      return n.style === from ? { ...n, style: to } : Array.isArray(n.style) ? { ...n, style: n.style.map((x) => (x === from ? to : x)) } : n;
    });
    return everywhere(d, swap);
  }
  if (section === "tones" || section === "maps") {
    const words = section === "tones" ? TONES : MAPS;
    const h: Visit = { expr: (x) => x, text: (x) => x, whole: (v, f) => (v === from && f.values === words ? to : undefined) };
    const next = walk(d, h);
    // Where a part has an input of that name, the word means the input
    if (next.parts) next.parts = Object.fromEntries(Object.entries(next.parts).map(([k, def]) => [k, Object.hasOwn(def.inputs ?? {}, from) ? d.parts![k] : def]));
    return next;
  }
  if (section === "nodes") {
    const links = (s: string) => linked(s, from, to).replace(/\\sym\{([^{}]*)\}/g, (m, n) => (n === from && !model(from) ? `\\sym{${to}}` : m));
    // The whole ending counts: desk_mean_wait belongs to desk, unless a node is called desk_mean.
    // water_v() of the steam tables is no function of a node called water
    const [head, next] = [`${from.replaceAll("-", "_")}_`, `${to.replaceAll("-", "_")}_`];
    const calls = (s: string) => s.replace(/\b[A-Za-z_]\w*(?=\s*\()/g, (m) => (m.startsWith(head) && !(m in BUILTINS) && GIVEN.has(m.slice(head.length)) && !(doc.fns && Object.hasOwn(doc.fns, m)) ? next + m.slice(head.length) : m));
    const parts = d.parts;
    d = walk(d, { expr: calls, text: (s) => calls(links(s)), place: placed(from, to) });
    // A part that has a node of this name means its own
    if (parts) d = { ...d, parts: Object.fromEntries(Object.entries(d.parts!).map(([k, def]) => [k, Object.hasOwn(parts[k].nodes ?? {}, from) ? parts[k] : def])) };
    return {
      ...d,
      ...(d.story && { story: d.story.map((b) => ({ ...b, ...(b.focus && { focus: list(b.focus)! }), ...(b.look === from && !model(from) && { look: to }), ...(b.view?.at === from && { view: { ...b.view, at: to } }) })) }),
    };
  }
  const shown = (was: string, next: string, also: readonly string[]) => {
    if (!d.story) return;
    // A plot may have the name of a parameter. Then the old word still points at the plot
    const still = also.some((s) => Object.hasOwn(((d as unknown as Obj)[s] ?? {}) as Obj, was) && !(s === "params" && d.params![was].hidden));
    d = { ...d, story: d.story.map((b) => (b.show?.includes(was) ? { ...b, show: still ? (doc.params?.[from]?.hidden ? b.show : [...new Set([...b.show, next])]) : [...new Set(list(b.show, was, next)!)] } : b)) };
  };
  if (section === "plots" && d.story) d = { ...d, story: d.story.map((b) => (b.ask?.sketch?.plot === from ? { ...b, ask: { ...b.ask, sketch: { ...b.ask.sketch, plot: to } } } : b)) };
  if (section === "plots" && d.plots) {
    d = { ...d, plots: Object.fromEntries(Object.entries(d.plots).map(([id, p]) => [id, p.under === from ? { ...p, under: to } : p])) };
    if (d.equations) {
      const rePlot = (s: string) => (s === from ? to : s.startsWith(`${from}.`) || s.startsWith(`${from}:`) ? to + s.slice(from.length) : s);
      d = { ...d, equations: Object.fromEntries(Object.entries(d.equations).map(([id, eq]) => [id, eq.terms ? { ...eq, terms: Object.fromEntries(Object.entries(eq.terms).map(([k, t]) => [k, t.series ? { ...t, series: t.series.map(rePlot) } : t])) } : eq])) };
    }
  }
  if (section === "equations" && d.story) {
    d = { ...d, story: d.story.map((b) => (b.look?.startsWith(`${from}.`) ? { ...b, look: to + b.look.slice(from.length) } : b)) };
  }
  if (section === "plots" || section === "equations") {
    shown(from, to, section === "plots" ? ["params", "equations"] : ["params", "plots"]);
    return d;
  }
  if (!(SHARED as readonly string[]).includes(section)) return d;

  const map = new Map([[from, to]]);
  if (section === "fields") for (const r of READS[doc.fields![from].kind] ?? []) map.set(from + r.end, to + r.end);
  const next = (n: string) => map.get(n);
  const formula = (s: string, bound: ReadonlySet<string>) => renameIn(s, next, bound);
  const words = wording(next, (id) => !Object.hasOwn(doc.nodes, id));
  const before = (d.readouts ?? []).map((r) => String(typeof r === "object" ? r.expr : r));
  const parts = d.parts;
  d = walk(d, { expr: formula, text: words }, doc.params);
  for (const k in parts) if (innerOf(parts[k]).has(to) && JSON.stringify(parts[k]) !== JSON.stringify(d.parts![k])) throw new Error(`The part "${k}" has a "${to}" of its own. Pick another name`);
  (d.readouts ?? []).forEach((r, i) => {
    const now = String(typeof r === "object" ? r.expr : r);
    if (now !== before[i] && before[i] !== from) shown(before[i], now, []);
  });
  // A beat can name a parameter or a readout. The same word may also be a plot, beside a function of that name
  if (section === "params" || before.includes(from)) shown(from, to, ["plots", "equations"]);
  const set = <T,>(o: Record<string, T> | undefined) => (o && Object.hasOwn(o, from) ? (rekey(o, from, to) as Record<string, T>) : o);
  if (d.events) d = { ...d, events: d.events.map((e) => ({ ...e, set: set(e.set)! })) };
  if (d.checks) d = { ...d, checks: d.checks.map((c) => (c.with ? { ...c, with: set(c.with) } : c)) };
  const varied = <T extends { ensemble?: StemDoc["ensemble"] }>(x: T): T => (x.ensemble && Object.hasOwn(x.ensemble.vary, from) ? { ...x, ensemble: { ...x.ensemble, vary: set(x.ensemble.vary)! } } : x);
  d = varied(d);
  if (d.story) d = { ...d, story: d.story.map(varied) };
  if (d.pin?.set) d = { ...d, pin: { ...d.pin, set: set(d.pin.set) } };
  if (d.story) d = { ...d, story: d.story.map((b) => ({ ...b, ...(b.look === from && { look: to }), ...(b.pin?.set && { pin: { ...b.pin, set: set(b.pin.set) } }), ...(b.set && { set: set(b.set) }), ...(b.ask?.set && { ask: { ...b.ask, set: set(b.ask.set) } }) })) };
  if (d.equations) {
    const reSeries = (s: string) => {
      if (s === from) return to;
      const dot = s.indexOf(".");
      return dot > 0 && s.slice(dot + 1) === from ? `${s.slice(0, dot + 1)}${to}` : s;
    };
    d = { ...d, equations: Object.fromEntries(Object.entries(d.equations).map(([id, eq]) => [id, eq.terms ? { ...eq, terms: Object.fromEntries(Object.entries(eq.terms).map(([k, t]) => [k, t.series ? { ...t, series: t.series.map(reSeries) } : t])) } : eq])) };
  }
  if (section === "params") {
    d = { ...d, nodes: Object.fromEntries(Object.entries(d.nodes).map(([id, n]) => [id, {
      ...n,
      ...(isObj(n?.drag) && { drag: { ...n.drag, ...(n.drag.param === from && { param: to }), ...(Array.isArray(n.drag.tip) && { tip: list(n.drag.tip as string[]) }) } }),
      ...(isObj(n?.magnify) && n.magnify.drag === from && { magnify: { ...n.magnify, drag: to } }),
    }])) } as StemDoc;
    if (d.plots) d = { ...d, plots: Object.fromEntries(Object.entries(d.plots).map(([id, p]) => [id, p.over ? { ...p, over: set(p.over) } : p])) };
  }
  return d;
}
