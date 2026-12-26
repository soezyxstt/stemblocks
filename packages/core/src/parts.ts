/**
 * Own parts and styles. A document may define parts of its own and use them like the types of the
 * format. Before anything is compiled they are written out here, once: `expand` gives the flat document
 * that the scene, the legend and the checker read, and `trace` leads what is said about it back to what
 * the author wrote. A document without parts, styles and maps of its own passes through untouched.
 *
 * An own part `c1` becomes a group with that name, and what is in it becomes `c1/plate`. A number that
 * it is given is put where it is used. A formula gets a name of its own, `c1__V`, bound with `let` on
 * just the nodes that read it, so that what stands still is not worked out again.
 */
import { BINDERS, BUILTINS, CONSTANTS, nearest } from "./expr.ts";
import type { Field, Fields } from "./form.ts";
import { mapText } from "./look.ts";
import { documentLimit } from "./patch.ts";
import { COMMON, DOC, inputKind, KINDS, NODES, ownType, PLACE, TAKEN, typeIn, validate, validateNode } from "./spec.ts";
import { checkStyles, styled } from "./style.ts";
import { liveIn, MATHS } from "./text.ts";
import type { Issue, Part as Def, PartInput, SceneNode, StemDoc, Text } from "./types.ts";
import { vocabOf, VOCABS } from "./vocabularies.ts";
import { given, inside, plus, renameIn, runs, slotOf, visit, type Visit } from "./walk.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const WORD = /^[A-Za-z_]\w*$/;
const NUMBER = /^\s*[-+]?(\d+(?:\.\d*)?|\.\d+)(e[-+]?\d+)?\s*$/i;
/** Characters and nodes that the parts of a document may grow to */
const CHARS = 512_000;
const NODES_MOST = 512;

/** What a name inside a part stands for: an input or a variable of the part. */
export type Inner = {
  /** As the author wrote it, and where */
  name: string; path: string;
  src: string | number;
  label?: Text; tex?: string; unit?: string; about?: Text;
  /** Names of this kind that its formula reads */
  needs: Set<string>;
};
export type Flat = {
  doc: StemDoc;
  issues: Issue[];
  /** What a finding about the flat document means for the author */
  trace: (i: Issue) => Issue;
  /** Formulas and numbers that parts are given, and the unit that each is wanted in */
  given: { node: string; name: string; src: string | number; unit?: string; path: string }[];
};

const inners = new WeakMap<object, ReadonlyMap<string, Inner>>();
/** The names inside own parts, for a flat document. */
export const innerOf = (doc: object): ReadonlyMap<string, Inner> | undefined => inners.get(doc);
/** What can stand in a text: maths, a value, or the end of a link */
const TEXT = new RegExp(`${MATHS}|\\{([^{}]+)\\}|\\]\\(([^)\\s]+)\\)`, "g");
/** The node of the document that a node of the scene belongs to: `cell1` for `cell1/plate`. */
export const ownerOf = (id: string): string => id.split("/", 1)[0];

class TooMuch extends Error {}

type Value = { kind: string; v: unknown; at: string; needs: Set<string>; info: PartInput };
/** One use of a part, or the document itself. */
type Body = {
  id: string; part?: string; def?: Def; nodes: Record<string, SceneNode>;
  values: Map<string, Value>;
};

const flats = new WeakMap<object, Flat>();
export function expand(doc: StemDoc): Flat {
  let q = flats.get(doc);
  if (!q) flats.set(doc, (q = build(doc)));
  return q;
}

function build(doc: StemDoc): Flat {
  const issues: Issue[] = [];
  const same: Flat = { doc, issues, trace: (i) => i, given: [] };
  if (!doc.parts && !doc.styles && !doc.maps && !Object.values(doc.nodes).some((n) => n.style !== undefined)) return same;
  checkParts(doc, issues);
  checkStyles(doc, issues);
  if (issues.length) return same;
  const work = new Work(doc);
  try {
    work.all();
  } catch (e) {
    if (!(e instanceof TooMuch)) throw e;
    issues.push({ level: "error", path: "parts", message: e.message, hint: "Use fewer parts, or parts with fewer nodes in them" });
    return same;
  }
  const { parts: _p, styles: _s, maps, ...rest } = doc;
  const nodes = styled(doc, work.nodes, work.origin, (id) => work.partOf(id), work.issues);
  // An own map travels with the node, as one word that holds its colours
  if (maps) for (const id in nodes) {
    const name = nodes[id].map;
    if (typeof name === "string" && Object.hasOwn(maps, name)) nodes[id] = { ...nodes[id], map: mapText(maps[name]) };
  }
  const flat = { ...rest, nodes } as StemDoc;
  inners.set(flat, work.names);
  const trace = work.trace;
  const found = work.issues;
  const plain = { ...flat, maps, parts: undefined };
  for (const id in nodes) if (nodes[id] !== doc.nodes[id]) {
    const own = maps && typeof nodes[id].map === "string" && nodes[id].map.startsWith("@") ? { ...nodes[id], map: Object.keys(maps)[0] } : nodes[id];
    validateNode(own, `nodes.${id}`, found, plain);
  }
  // A part that is nowhere used is written out as well, so that its mistakes show before it is
  const used = new Set(work.used);
  for (const name in doc.parts) if (!used.has(name)) {
    const type = ownType(doc, name)!;
    const node: SceneNode = { type: name, ...Object.fromEntries(Object.entries(type.fields).filter(([, f]) => f.req).map(([k, f]) => [k, SAMPLE[inputKind(doc.parts![name].inputs![k])] ?? (f.t === "expr" ? 1 : "")])) };
    const probe = new Work({ ...doc, nodes: { ...doc.nodes, sample: node } }, ["sample"]);
    try {
      probe.all();
    } catch (e) {
      if (!(e instanceof TooMuch)) throw e;
      issues.push({ level: "error", path: `parts.${name}`, message: e.message, hint: "Use fewer parts, or parts with fewer nodes in them" });
      continue;
    }
    const seen: Issue[] = [...probe.issues];
    for (const id in probe.nodes) if (id.startsWith("sample/")) validateNode(probe.nodes[id], `nodes.${id}`, seen, { ...plain, nodes: probe.nodes });
    issues.push(...seen.map(probe.trace));
    probe.used.forEach((u) => used.add(u));
  }
  const limit = documentLimit(flat);
  if (limit) issues.push({ level: "error", path: doc.parts ? "parts" : "", message: `With its own parts written out: ${limit}`, hint: "Use fewer parts, or parts with fewer nodes in them" });
  issues.push(...found.map(trace));
  return { doc: flat, issues: once(issues), trace, given: work.given };
}
const endings = () => VOCABS.flatMap((v) => v.gives ?? []);
const SAMPLE: Record<string, unknown> = { number: 1, place: [0, 0, 0], text: "A", tone: "ink", material: "steel", word: "left" };
/** Many copies of a part say the same thing about the same place. */
export function once(issues: readonly Issue[]): Issue[] {
  const seen = new Set<string>();
  return issues.filter((i) => !seen.has(i.path + "|" + i.message) && seen.add(i.path + "|" + i.message));
}

// ------------------------------------------------------------------ what a part may be

const RESERVED = new Set(["t", "px", "py", "pz", ...Object.keys(CONSTANTS), ...Object.keys(BUILTINS), ...Object.keys(BINDERS)]);
function checkParts(doc: StemDoc, out: Issue[]) {
  const err = (path: string, message: string, hint?: string) => void out.push({ level: "error", path, message, hint });
  const parts = doc.parts ?? {};
  for (const [name, def] of Object.entries(parts)) {
    const at = `parts.${name}`;
    if (Object.hasOwn(NODES, name)) err(at, `"${name}" is a type of the format already`, `Give your part another name, such as "my-${name}"`);
    const names = new Set<string>();
    for (const [k, x] of Object.entries(def.inputs ?? {})) {
      const path = `${at}.inputs.${k}`;
      names.add(k);
      if (TAKEN.has(k)) err(path, `Every node has a field "${k}" already, so an input cannot be named that`, "Pick another name");
      else if (!WORD.test(k)) err(path, `"${k}" cannot stand in a formula`, "Use letters, digits and _");
      else if (RESERVED.has(k)) err(path, `"${k}" already means something in formulas`, "Pick another name");
      const kind = inputKind(x);
      if (k === "label" && kind !== "text") err(path, 'An input "label" holds the words of the part', 'Give it "kind": "text"');
      const v = isObj(x) ? x.value : x;
      if (v !== undefined && !fits(v, KINDS[kind], doc)) err(`${path}.value`, `Is not ${ARTICLE[kind]}`, KINDS[kind].doc);
    }
    for (const k of Object.keys(def.vars ?? {})) {
      const path = `${at}.vars.${k}`;
      if (!WORD.test(k)) err(path, `"${k}" cannot stand in a formula`, "Use letters, digits and _");
      else if (RESERVED.has(k)) err(path, `"${k}" already means something in formulas`, "Pick another name");
      else if (names.has(k)) err(path, `"${k}" is an input of this part already`, "Pick another name");
    }
    for (const [id, n] of Object.entries(def.nodes)) {
      const path = `${at}.nodes.${id}`;
      const type = isObj(n) ? n.type : undefined;
      if (!typeIn(doc, type)) {
        const all = [...Object.keys(parts), ...Object.keys(NODES)];
        const near = typeof type === "string" ? nearest(type, all) : undefined;
        err(`${path}.type`, isObj(n) ? `Unknown node type "${String(type)}"` : "Expected an object with a type", near && `Did you mean "${near}"?`);
      }
    }
  }
  // A part that holds itself has no end
  const done = new Set<string>();
  const walk = (name: string, chain: string[]): boolean => {
    if (chain.includes(name)) {
      err(`parts.${name}`, `Holds itself: ${[...chain.slice(chain.indexOf(name)), name].join(" > ")}`, "Take one of these out of the other");
      return true;
    }
    if (done.has(name)) return false;
    done.add(name);
    for (const n of Object.values(parts[name].nodes)) if (isObj(n) && Object.hasOwn(parts, String(n.type)) && walk(String(n.type), [...chain, name])) return true;
    return false;
  };
  for (const name in parts) if (walk(name, [])) break;
}
const ARTICLE: Record<string, string> = { number: "a number or a formula", place: "a place", text: "text", tone: "a tone", material: "a material", word: "a plain value" };
function fits(v: unknown, f: Field, doc: StemDoc): boolean {
  const out: Issue[] = [];
  if (f.t === "any") return typeof v !== "object";
  validate(v, f, "", out, doc);
  return !out.length;
}

// ------------------------------------------------------------------ writing out

const ROW = DOC.legend.of!.fields!;

class Work {
  readonly nodes: Record<string, SceneNode> = {};
  readonly names = new Map<string, Inner>();
  readonly issues: Issue[] = [];
  readonly given: Flat["given"] = [];
  readonly used = new Set<string>();
  /** Where each field of a flat node was written. "" is the node itself */
  readonly origin = new Map<string, Record<string, string>>();
  private readonly doc: StemDoc;
  private readonly only?: readonly string[];
  private readonly bodies = new Map<string, Body>();
  private readonly taken: Set<string>;
  private readonly made = new Map<string, string>();
  private readonly needs = new Map<string, Set<string>>();
  private left = CHARS;
  private count = 0;

  constructor(doc: StemDoc, only?: readonly string[]) {
    this.doc = doc;
    this.only = only;
    this.taken = new Set([doc.params, doc.vars, doc.states, doc.lists, doc.fields, doc.fns].flatMap((s) => Object.keys(s ?? {})));
  }

  all(): void {
    const top: Body = { id: "", nodes: this.doc.nodes, values: new Map() };
    for (const id of this.only ?? Object.keys(this.doc.nodes)) this.node(top, id, `nodes.${id}`);
    this.ports();
    // Each node gets the names that its formulas read, those of a name before the name itself
    for (const [id, needs] of this.needs) {
      if (!needs.size) continue;
      const order: string[] = [];
      const go = (n: string) => {
        if (order.includes(n)) return;
        this.names.get(n)!.needs.forEach(go);
        order.push(n);
      };
      needs.forEach(go);
      this.nodes[id] = { ...this.nodes[id], let: { ...Object.fromEntries(order.map((n) => [n, this.names.get(n)!.src])), ...(this.nodes[id].let as Obj | undefined) } };
    }
  }

  /** The part that a group of the scene is one of. */
  partOf = (id: string): string | undefined => this.bodies.get(id)?.part;

  private spend(s: string): string {
    if ((this.left -= s.length) < 0) throw new TooMuch("With its own parts written out the document is too large");
    return s;
  }
  private put(id: string, n: SceneNode, from: Record<string, string>, needs: Set<string>): void {
    if (++this.count > NODES_MOST) throw new TooMuch(`With its own parts written out the scene has more than ${NODES_MOST} nodes`);
    this.nodes[id] = n;
    this.origin.set(id, from);
    this.needs.set(id, needs);
  }
  /** A name for formulas that nothing else in the document has. */
  private fresh(body: Body, name: string, run = false): string {
    const key = `${body.id}|${run ? "run" : ""}|${name}`;
    let out = this.made.get(key);
    if (!out) {
      out = `${body.id.replace(/\W/g, "_")}${run ? "_run" : ""}__${name}`;
      while (this.taken.has(out)) out += "_";
      this.taken.add(out);
      this.made.set(key, out);
      this.back.set(out, name);
    }
    return out;
  }
  private readonly back = new Map<string, string>();

  /** One node of the document or of a part. */
  private node(body: Body, name: string, path: string): void {
    const raw = body.nodes[name];
    const id = body.id ? `${body.id}/${name}` : name;
    const own = ownType(this.doc, raw?.type);
    if (!body.part && !own) {
      // Written by the author, so it stays as it is, but for places at the ports of parts
      this.put(id, raw, { "": path }, new Set());
      return;
    }
    const type = own ?? NODES[String(raw.type)];
    const running = body.part ? this.running(body, name) : new Map<string, string>();
    const fields: Fields = { ...COMMON, ...type.fields };
    const locals = new Set(own ? [] : given(type));
    // Groups are looked at by others, and some vocabularies work before the scene has any names
    const plainly = !!own || raw.type === "group" || !!vocabOf(String(raw.type))?.model;
    /** The names of the part around it that each field reads */
    const needs = new Map<string, Set<string>>();
    const done: Obj = { ...raw };
    if (body.part) for (const [k, v] of Object.entries(raw)) if (Object.hasOwn(fields, k)) {
      const own = new Set<string>();
      done[k] = visit(v, fields[k], new Set(), this.reader(body, running, own, locals, plainly));
      needs.set(k, own);
    }
    if (body.part) {
      // Counts come before the names of `let`, so theirs are written out
      if (isObj(raw.repeat)) needs.delete("repeat");
      if (isObj(raw.repeat)) done.repeat = Object.fromEntries(Object.entries(raw.repeat).map(([k, v]) => [running.get(k) ?? k, typeof v === "string" ? this.numberOr(this.spelt(body, v, running)) : v]));
      if (isObj(done.let)) done.let = this.rekey(done.let, running);
      if (isObj(done.over)) done.over = this.rekey(done.over, running);
      for (const k of ["curve", "profile", "path"]) if (isObj(done[k]) && isObj((done[k] as Obj).over)) done[k] = { ...(done[k] as Obj), over: this.rekey((done[k] as { over: Obj }).over, running) };
      done.in = typeof raw.in === "string" ? `${body.id}/${raw.in}` : body.id;
    }
    if (own) this.use(body, name, id, done as SceneNode, path, needs);
    else this.put(id, done as SceneNode, { "": path }, new Set([...needs.values()].flatMap((s) => [...s])));
  }

  /** A part of the document where it is used: a group, with what is in it. */
  private use(outer: Body, name: string, id: string, done: SceneNode, path: string, needs: ReadonlyMap<string, ReadonlySet<string>>): void {
    const part = String(done.type);
    const def = this.doc.parts![part];
    this.used.add(part);
    const at = `parts.${part}`;
    const values = new Map<string, Value>();
    const body: Body = { id, part, def, nodes: def.nodes, values };
    this.bodies.set(id, body);
    const style = this.doc.styles?.[part] as Obj | undefined;
    const from: Record<string, string> = { "": path };
    const group: SceneNode = { type: "group" };
    for (const [k, v] of Object.entries(done)) if (k !== "type" && Object.hasOwn(COMMON, k)) group[k] = v;
    if (group.about === undefined && def.about !== undefined) {
      group.about = def.about;
      from.about = `${at}.about`;
    }
    for (const [k, x] of Object.entries(def.inputs ?? {})) {
      const info: PartInput = isObj(x) ? (x as PartInput) : { value: x };
      const kind = inputKind(x);
      const [v, where] = done[k] !== undefined ? [done[k], `${path}.${k}`] : style && Object.hasOwn(style, k) ? [style[k], `styles.${part}.${k}`] : [info.value, `${at}.inputs.${k}${isObj(x) ? ".value" : ""}`];
      if (v === undefined) {
        this.issues.push({ level: "error", path: `nodes.${id}.${k}`, message: `The part "${part}" needs "${k}"`, hint: [text(info.label), text(info.about), info.unit && `In ${info.unit}`].filter(Boolean).join(". ") || `Or give the input a value in ${at}.inputs.${k}` });
        continue;
      }
      values.set(k, { kind, v, at: where, needs: new Set(needs.get(k)), info });
      if (kind === "number" && (typeof v === "string" || typeof v === "number")) this.given.push({ node: id, name: k, src: v, unit: info.unit, path: where });
    }
    // The names that its inputs read go to who uses the inputs
    const held = new Set([...needs].flatMap(([k, s]) => (Object.hasOwn(COMMON, k) ? [...s] : [])));
    this.variables(body);
    this.put(id, group, from, held);
    for (const k of Object.keys(def.nodes)) this.node(body, k, `${at}.nodes.${k}`);
    if (done.label !== undefined && !values.has("label")) {
      const port = def.ports?.label;
      const read = new Set(needs.get("label"));
      const place = port === undefined ? undefined : typeof port === "string" ? `${id}.label` : this.anchor(body, "label", read);
      this.put(`${id}/@label`, { type: "label", in: id, text: done.label as Text, ...(place !== undefined && { at: place as string }) }, { "": `${path}.label`, text: `${path}.label`, at: `${at}.ports.label` }, read);
    }
    if (def.legend !== undefined && done.legend === undefined) this.legend(body, done, at);
  }

  /** The row of the part in the legend. Its name says which one it is. */
  private legend(body: Body, done: SceneNode, at: string): void {
    const raw = body.def!.legend!;
    const row: Obj = isObj(raw) ? raw : { value: raw };
    const needs = new Set<string>();
    const out = inside(row, ROW, new Set(), this.reader(body, new Map(), needs, new Set()));
    const known = typeof row.value === "string" ? (body.def!.inputs?.[row.value] ?? body.def!.vars?.[row.value]) : undefined;
    if (isObj(known)) for (const k of ["label", "tex", "unit"] as const) if (out[k] === undefined && known[k] !== undefined) out[k] = known[k];
    const paint = Object.entries(body.def!.inputs ?? {}).find(([, x]) => inputKind(x) === "tone");
    if (paint && row.tone === undefined) out.tone = body.values.get(paint[0])?.v;
    const said = done.label ?? body.values.get("label")?.v;
    const name = typeof said === "string" ? said : isObj(said) ? said : undefined;
    const plain = name !== undefined && !Object.values(isObj(name) ? name : { "": name }).some((s) => /[{$[]/.test(String(s)));
    if (plain && out.label !== undefined) out.label = both(out.label as Text, name as Text, (a, b) => `${a}, ${b}`);
    else if (plain) out.label = name;
    this.put(`${body.id}/@legend`, { type: "group", in: body.id, legend: out as SceneNode }, { "": `${at}.legend`, legend: `${at}.legend` }, needs);
  }

  /** The formulas of a part, each after those that it reads. */
  private variables(body: Body): void {
    const vars = body.def!.vars ?? {};
    const busy: string[] = [];
    const make = (k: string): void => {
      if (body.values.has(k)) return;
      const at = `parts.${body.part}.vars.${k}`;
      if (busy.includes(k)) {
        this.issues.push({ level: "error", path: at, message: `Goes round in a circle: ${[...busy.slice(busy.indexOf(k)), k].join(", ")}` });
        body.values.set(k, { kind: "number", v: 0, at, needs: new Set(), info: {} });
        return;
      }
      busy.push(k);
      const raw = vars[k];
      const info = (isObj(raw) ? raw : { expr: raw }) as { expr: string | number } & PartInput;
      const src = String(info.expr);
      renameIn(src, (n) => (Object.hasOwn(vars, n) ? make(n) : undefined, undefined));
      if (!body.values.has(k)) {
        const needs = new Set<string>();
        const v = this.formula(body, src, new Map(), needs);
        body.values.set(k, { kind: "number", v: typeof info.expr === "number" ? info.expr : this.numberOr(v), at: isObj(raw) ? `${at}.expr` : at, needs, info });
        this.given.push({ node: body.id, name: k, src: v, unit: info.unit, path: isObj(raw) ? `${at}.expr` : at });
      }
      busy.pop();
    };
    Object.keys(vars).forEach(make);
  }

  private numberOr = (s: string): string | number => (NUMBER.test(s) ? +s : s);

  /** The names that a node and the groups around it in this part count with, and what they are called outside. */
  private running(body: Body, name: string): Map<string, string> {
    const out = new Map<string, string>();
    const seen = new Set<string>();
    for (let at: string | undefined = name; at !== undefined && !seen.has(at) && body.nodes[at]; at = body.nodes[at].in) {
      seen.add(at);
      for (const k of runs(body.nodes[at])) out.set(k, this.fresh(body, k, true));
    }
    return out;
  }
  private rekey = (o: Obj, names: ReadonlyMap<string, string>): Obj => Object.fromEntries(Object.entries(o).map(([k, v]) => [names.get(k) ?? k, v]));

  private readonly calls = new Map<string, Set<string>>();
  private gives(body: Body): Set<string> {
    let s = this.calls.get(body.part!);
    if (!s) this.calls.set(body.part!, (s = new Set(Object.entries(body.nodes).flatMap(([k, n]) => (n.run !== undefined ? endings() : (vocabOf(n.type)?.gives ?? [])).map((end) => `${k.replace(/\W/g, "_")}_${end}`)))));
    return s;
  }
  /** A formula of a part, in the names of the document. */
  private formula(body: Body, src: string, running: ReadonlyMap<string, string>, needs: Set<string>, bound: ReadonlySet<string> = new Set()): string {
    return this.spend(renameIn(src, (n, use) => {
      const run = running.get(n);
      if (run) return run;
      // A probe or an algorithm gives functions with its own name in front, as in gauge_value()
      if (use === "call") return this.gives(body).has(n) ? `${body.id.replace(/\W/g, "_")}_${n}` : undefined;
      const q = body.values.get(n);
      if (!q) return undefined;
      if (q.kind !== "number") return undefined;
      const s = String(q.v);
      if (use === "at") return WORD.test(s) ? s : undefined;
      // A number, or one name, stands for itself. The names of an outer part come along
      if (NUMBER.test(s)) return s.trim().startsWith("-") && src.trim() !== n ? `(${s.trim()})` : s.trim();
      if (WORD.test(s) && !bound.has(s)) {
        if (this.names.has(s)) needs.add(s);
        return s;
      }
      const name = this.fresh(body, n);
      if (!this.names.has(name)) this.names.set(name, { name: n, path: q.at, src: q.v as string, label: q.info.label, tex: q.info.tex, unit: q.info.unit, about: q.info.about, needs: new Set([...q.needs].filter((x) => new RegExp(`\\b${x}\\b`).test(s))) });
      needs.add(name);
      return name;
    }, bound));
  }
  /** The same with every name of the part written out, for where no name can stand. */
  private spelt(body: Body, src: string, running: ReadonlyMap<string, string>, bound: ReadonlySet<string> = new Set()): string {
    const needs = new Set<string>();
    let s = this.formula(body, src, running, needs, bound);
    for (let k = 0; needs.size && k < 40; k++) {
      const now = [...needs];
      needs.clear();
      s = this.spend(renameIn(s, (n) => {
        const q = now.includes(n) ? this.names.get(n) : undefined;
        q?.needs.forEach((x) => needs.add(x));
        return q && `(${q.src})`;
      }));
      if (s.length > 4000) throw new TooMuch(`A formula in the part "${body.part}" becomes too long`);
    }
    return s;
  }

  private reader(body: Body, running: ReadonlyMap<string, string>, needs: Set<string>, locals: ReadonlySet<string>, plainly = false): Visit {
    const word = (n: string) => {
      const q = body.values.get(n);
      return q && q.kind !== "number" && !running.has(n) ? q : undefined;
    };
    const expr = (src: string, bound: ReadonlySet<string>) => this.numberOr(plainly ? this.spelt(body, src, running, plus(bound, locals)) : this.formula(body, src, running, needs, plus(bound, locals)));
    const place = (s: string): string => {
      const [n, port] = s.split(".");
      const q = word(n);
      if (q?.kind === "place" && typeof q.v === "string") return port ? `${q.v}.${port}` : q.v;
      return Object.hasOwn(body.nodes, n.split("/")[0]) ? `${body.id}/${s}` : s;
    };
    return {
      expr, place,
      text: (s, bound) => this.words(body, s, running, needs, plus(bound, locals), place),
      whole: (v, f) => {
        if (typeof v !== "string") return undefined;
        const q = body.values.get(v);
        if (!q || running.has(v)) return undefined;
        if (q.kind === "number") {
          // A plain number, or the parameter that a hand changes
          if (f.t === "number") return NUMBER.test(String(q.v)) ? +(q.v as string) : v;
          return f === DRAG && WORD.test(String(q.v)) ? q.v : undefined;
        }
        // Words come into a text as {name}
        if (f.t === "text" || f.t === "expr" || (q.kind === "text" && f.t !== "string")) return undefined;
        q.needs.forEach((x) => needs.add(x));
        return q.v;
      },
    };
  }

  /** Words with the values and the words of the part in them, in each language. */
  private words(body: Body, s: string, running: ReadonlyMap<string, string>, needs: Set<string>, bound: ReadonlySet<string>, place: (s: string) => string): Text {
    const langs = new Set<string>();
    const put = (lang: string) => {
      const live = (value: string) => {
        const [src, tail] = slotOf(value);
        const q = body.values.get(src.trim());
        if (q?.kind === "text" && !running.has(src.trim())) {
          q.needs.forEach((x) => needs.add(x));
          if (isObj(q.v)) Object.keys(q.v).forEach((l) => langs.add(l));
          return isObj(q.v) ? String(q.v[lang] ?? q.v.en ?? Object.values(q.v)[0] ?? "") : String(q.v);
        }
        const out = this.formula(body, src, running, needs, bound);
        const unit = q && !tail.includes("|") && q.info.unit;
        return `{${out}${tail}${unit ? `|${unit}` : ""}}`;
      };
      return this.spend(s.replace(TEXT, (_, tex?: string, value?: string, to?: string) =>
        // In maths the braces that belong to a command are not a value
        (tex !== undefined ? `$${liveIn(tex, live)}$` : value !== undefined ? live(value) : `](${place(to!)})`)));
    };
    const one = put("en");
    return langs.size ? Object.fromEntries([...langs].map((l) => [l, put(l)])) : one;
  }

  /** The place of a port that is given by numbers. */
  private anchor(body: Body, port: string, needs: Set<string>): unknown {
    return visit(body.def!.ports![port], COMMON.at, new Set(), this.reader(body, new Map(), needs, new Set()));
  }

  /** Turns the ports of own parts into places that the scene knows. */
  private ports(): void {
    const at = (s: string, owner: string): string => {
      const seen = new Set<string>();
      for (;;) {
        const dot = s.lastIndexOf(".");
        const [name, port] = dot < 0 ? [s, undefined] : [s.slice(0, dot), s.slice(dot + 1)];
        const body = this.bodies.get(name);
        if (!body || port === undefined || seen.has(s)) return s;
        seen.add(s);
        const to = body.def!.ports?.[port];
        if (to === undefined) {
          const all = Object.keys(body.def!.ports ?? {});
          this.issues.push({ level: "error", path: owner, message: `"${name}" has no port "${port}"`, hint: all.length ? `The part "${body.part}" has ${all.join(", ")}` : `Give the part "${body.part}" ports, or use "${name}" alone: its own position` });
          return name;
        }
        if (typeof to === "string") {
          const q = body.values.get(to.split(".")[0]);
          s = q?.kind === "place" && typeof q.v === "string" ? q.v + to.slice(to.split(".")[0].length) : `${name}/${to}`;
          continue;
        }
        const id = `${name}/@${port}`;
        if (!this.nodes[id]) {
          const needs = new Set<string>();
          const place = this.anchor(body, port, needs);
          this.put(id, { type: "group", in: name, at: place }, { "": `parts.${body.part}.ports.${port}`, at: `parts.${body.part}.ports.${port}` }, needs);
        }
        return id;
      }
    };
    if (!this.bodies.size) return;
    const read = (path: string): Visit => ({ expr: (s) => s, text: (s) => s, place: (s) => (PLACE.test(s) ? at(s, path) : s) });
    for (const id of Object.keys(this.nodes)) {
      const n = this.nodes[id];
      const kind = Object.hasOwn(NODES, n.type) ? NODES[n.type] : undefined;
      if (!kind) continue;
      const all: Fields = { ...COMMON, ...kind.fields };
      let next: SceneNode | undefined;
      for (const [k, v] of Object.entries(n)) {
        if (!Object.hasOwn(all, k) || !v || (typeof v !== "string" && typeof v !== "object")) continue;
        const now = visit(v, all[k], new Set(), read(`nodes.${id}.${k}`));
        if (JSON.stringify(now) !== JSON.stringify(v)) next = { ...(next ?? n), [k]: now };
      }
      if (next) this.nodes[id] = next;
    }
  }

  // ---------------------------------------------------------------- the way back

  readonly trace = (i: Issue): Issue => {
    const say = (s: string | undefined) => s?.replace(/[A-Za-z_]\w*__\w+/g, (n) => this.back.get(n) ?? n).replace(/([\w-]+(?:\/[\w-]+)*)\/@(\w+)/g, "$1.$2");
    const out = { ...i, message: say(i.message)!, ...(i.hint !== undefined && { hint: say(i.hint) }) };
    if (!i.path.startsWith("nodes.")) return out;
    const rest = i.path.slice(6);
    const dot = rest.indexOf(".");
    const id = dot < 0 ? rest : rest.slice(0, dot);
    const tail = dot < 0 ? [] : rest.slice(dot + 1).split(".");
    const from = this.origin.get(id);
    if (!from) return { ...out, path: say(i.path)! };
    if (tail[0] === "let" && this.names.has(tail[1])) return { ...out, path: this.names.get(tail[1])!.path };
    const field = tail.length && Object.hasOwn(from, tail[0]) ? tail[0] : "";
    // A style is one place for many nodes
    const path = [from[field], ...(field ? tail.slice(1) : tail)].join(".");
    const seen = id.includes("/") && path.startsWith("parts.") ? `Seen in "${ownerOf(id)}"` : undefined;
    return { ...out, path: say(path)!, ...(seen && { hint: out.hint ? `${out.hint}. ${seen}` : seen }) };
  };
}

const text = (t: Text | undefined): string => (t === undefined ? "" : typeof t === "string" ? t : (t.en ?? Object.values(t)[0] ?? ""));
/** Two texts as one, in every language that one of them has. */
function both(a: Text, b: Text, f: (a: string, b: string) => string): Text {
  if (typeof a === "string" && typeof b === "string") return f(a, b);
  const langs = new Set([a, b].flatMap((x) => (typeof x === "string" ? [] : Object.keys(x))));
  const say = (x: Text, l: string) => (typeof x === "string" ? x : (x[l] ?? text(x)));
  return Object.fromEntries([...langs].map((l) => [l, f(say(a, l), say(b, l))]));
}
const DRAG = COMMON.drag.fields!.param;
