/**
 * The legend: what the arrows and parts of the scene stand for, each with its value now. Most rows make
 * themselves, from arrows and machines that show a quantity with a unit. `legend` on a node adds or
 * changes its row, and `legend` of the document adds rows.
 */
import { infoOf } from "./block.ts";
import { parse, type Ast, type Env, type Fn, type Scope } from "./expr.ts";
import { tryCompile, type Program } from "./model.ts";
import { tidy } from "./tidy.ts";
import type { SceneProgram } from "./scene.ts";
import { isGap, type Gap } from "./shown.ts";
import { NODES } from "./spec.ts";
import type { Text, Tone, Issue, LegendRow, SceneNode, StemDoc } from "./types.ts";
import { dimName, infer, parseUnit, sameDim, UnitError, type Known } from "./units.ts";
import type { CNode, Row } from "./vocab.ts";

export type Sign = "arrow" | "line" | "dot" | "area";
export type CLegend = {
  /** The node it belongs to, if there is one */
  node?: string;
  sign: Sign; tone: Tone;
  label: Text; tex?: string; unit?: string; gap?: Gap; digits: number;
  f: Fn;
  /** Whether what it names is in the picture now */
  on: (e: Env, flat: boolean) => boolean;
  /** Settings, and time, that decide about that. None when it is always there */
  needs?: ReadonlySet<number>;
  /** One row for many copies: `f` gives the largest, and writes here whether the others differ */
  most?: { now: boolean };
};

/** Rows that make themselves. More would be a table, and not a legend. */
const FEW = 6;
const first = (t: Text | undefined, max = 44): Text | undefined => {
  if (t === undefined) return undefined;
  const cut = (s: string) => /^[^.:!?\n]+/.exec(s)?.[0].trim() ?? "";
  const out = typeof t === "string" ? cut(t) : Object.fromEntries(Object.entries(t).map(([l, s]) => [l, cut(s)]));
  return Object.values(typeof out === "string" ? { out } : out).every((s) => s && s.length <= max) ? out : undefined;
};
/** A name starts a row here, and stands in the middle of nothing: "weight" is written "Weight". */
const cap = (t: Text): Text => typeof t === "string" ? (/^[a-z]{2}/.test(t) ? t[0].toUpperCase() + t.slice(1) : t) : Object.fromEntries(Object.entries(t).map(([l, s]) => [l, cap(s) as string]));
/** More copies than this are not looked at for one number. */
const COPIES = 12_000;
/** Runs through the copies of a node that are in the picture, until `f` says stop. */
function copies(node: CNode, e: Env, f: () => boolean): boolean {
  const { chain } = node;
  let left = COPIES;
  const walk = (d: number, k: number): boolean => {
    if (d === chain.length) return --left < 0 || f();
    const c = chain[d];
    if (k < c.loops.length) {
      const n = Math.min(COPIES, Math.round(c.loops[k].count(e)));
      for (let i = 0; i < n; i++) {
        e[c.loops[k].slot] = i;
        if (walk(d, k + 1)) return true;
      }
      return false;
    }
    for (const l of c.lets) e[l.slot] = l.f(e);
    return !(c.p.show && !((c.p.show as Fn)(e) > 0.05)) && walk(d + 1, 0);
  };
  return walk(0, 0);
}
/** The value for all copies together: the largest, by its size. */
function largest(node: CNode, f: Fn, most: { now: boolean }): Fn {
  let [top, low] = [0, 0];
  let e: Env;
  const look = () => {
    const v = f(e);
    if (!Number.isFinite(v)) return false;
    if (Number.isNaN(top) || Math.abs(v) > Math.abs(top)) top = v;
    if (Number.isNaN(low) || Math.abs(v) < Math.abs(low)) low = v;
    return false;
  };
  return (env) => {
    e = env;
    top = low = NaN;
    copies(node, e, look);
    most.now = Math.abs(top - low) > Math.abs(top) * 1e-6;
    return Number.isNaN(top) ? 0 : top;
  };
}

/** `$x_1$` alone is a symbol, other words are a name. */
const symbol = (t: Text | undefined) => (typeof t === "string" ? /^\$([^$]+)\$$/.exec(t.trim())?.[1] : undefined);
const live = (t: Text) => Object.values(typeof t === "string" ? { t } : t).some((s) => /[{$[]/.test(s));

export function compileLegend(doc: StemDoc, program: Program, scene: SceneProgram, issues: Issue[]): CLegend[] {
  const { scope } = program;
  const unit = unitsOf(doc, scope);
  const many = (node: CNode) => node.chain.some((c) => c.loops.length);
  const shows = (node?: CNode) => {
    if (!node) return () => true;
    const side = (flat: boolean) => node.chain.every((c) => !c.only || (c.only === "2d") === flat);
    if (many(node)) return (e: Env, flat: boolean) => side(flat) && copies(node, e, () => true);
    return (e: Env, flat: boolean) => side(flat) && node.chain.every((c) => !c.p.show || (c.p.show as Fn)(e) > 0.05);
  };
  const slots = new Set([program.t, ...program.params.map((p) => p.slot)]);
  const made = new Map(program.vars.map((v) => [v.slot, v]));
  const states = new Set(program.states.map((s) => s.slot));
  /** What stands behind the names in a formula: parameters, and time for all that moves */
  const roots = (deps: Iterable<number>, out: Set<number>, seen = new Set<number>()): Set<number> => {
    for (const d of deps) {
      if (seen.has(d)) continue;
      seen.add(d);
      const v = made.get(d);
      if (slots.has(d)) out.add(d);
      else if (states.has(d)) out.add(program.t);
      if (v) {
        if (v.moves) out.add(program.t);
        roots(v.deps, out, seen);
      }
    }
    return out;
  };
  const needs = (node: CNode): ReadonlySet<number> | undefined => {
    if (!node.chain.some((c) => c.raw.show !== undefined || c.loops.length || c.only)) return undefined;
    const out = new Set<number>();
    for (const c of node.chain) for (const x of [c.raw.show, ...Object.values(c.raw.repeat ?? {}), ...(c.raw.show === undefined ? [] : Object.values(c.raw.let ?? {}))]) if (x !== undefined) roots(tryCompile(x, c.scope, "", [])?.deps ?? [], out);
    return out;
  };
  // Names of `let` are only right after they are worked out for this node
  const bound = (node: CNode) => node.chain.some((c) => c.loops.length || c.lets.length);
  const value = (f: Fn, node?: CNode): Pick<CLegend, "f" | "most"> => {
    if (!node || !bound(node)) return { f };
    const most = { now: false };
    return { f: largest(node, f, most), most };
  };
  const own: CLegend[] = [];
  const auto: CLegend[] = [];
  const row = (r: LegendRow, path: string, base: Omit<CLegend, "f" | "digits" | "label"> & { label?: Text }, node?: CNode) => {
    if (r.value === "none") return;
    const own_ = node ? node.scope : scope;
    const c = tryCompile(r.value, own_, `${path}.value`, issues);
    if (!c) return;
    const known = infoOf(doc, String(r.value).replace(/^\s*-|\s/g, ""));
    const label = r.label ?? known?.label ?? base.label ?? String(r.value);
    own.push({ ...base, sign: r.sign ?? base.sign, tone: r.tone ?? base.tone, label: cap(label), tex: r.tex ?? known?.tex ?? base.tex, unit: r.unit ?? known?.unit ?? unit(String(r.value), node), gap: isGap(String(r.value), r.unit ?? known?.unit ?? unit(String(r.value), node), (n) => infoOf(doc, n)), digits: r.digits ?? known?.digits ?? 3, ...value(tidy(c, own_), node) });
  };
  for (const node of scene.nodes) {
    const raw = node.raw as SceneNode & { label?: Text; legend?: LegendRow | string | number; vec?: unknown[]; tone?: Tone; about?: Text };
    const kind = NODES[node.type];
    const sign: Sign = kind.sign ?? (node.type === "arrow" || node.type === "angle" ? "arrow" : ["line", "trail", "stream"].includes(node.type) ? "line" : ["sphere", "flow"].includes(node.type) ? "dot" : "area");
    const tone: Tone = raw.tone ?? kind.tone ?? (node.type === "arrow" ? "force" : "accent");
    // The row of an own part belongs to the part as a whole
    const base = { node: node.id.replace(/\/@.*$/, ""), sign, tone, on: shows(node), needs: needs(node) };
    const plain = raw.label !== undefined && !live(raw.label) ? raw.label : undefined;
    const tex = symbol(raw.label);
    if (raw.legend !== undefined) {
      row(typeof raw.legend === "object" ? raw.legend : { value: raw.legend }, `nodes.${node.id}.legend`, { ...base, tex, label: plain ?? first(raw.about) }, bound(node) ? node : undefined);
      continue;
    }
    // One row speaks for all copies of an arrow. Copies of a machine are each their own
    if (many(node) && node.type !== "arrow") continue;
    const add = ({ src, label, or, signed, ...own }: Row) => {
      const names = src.map((s) => infoOf(doc, s.replace(/^\s*-|\s/g, "")));
      const one = names.length === 1 ? names[0] : undefined;
      const said = label ?? one?.label ?? or ?? first(raw.about);
      const u = one?.unit ?? unit(src.length === 1 ? src[0] : `hypot(${src.join(", ")})`, node) ?? own.unit;
      // Lengths of copies are often shares of a circle, which are no quantity
      if (said === undefined || !u || u === "1" || (u === "rad" && many(node))) return;
      const c = tryCompile(src.length > 1 ? `hypot(${src.join(", ")})` : signed ? src[0] : `abs(${src[0]})`, node.scope, "", []);
      if (c) auto.push({ ...base, tone: own.tone ?? tone, label: cap(said), tex: tex ?? one?.tex, unit: u, digits: 3, ...value(tidy(c, node.scope), node) });
    };
    if (node.type === "arrow" && Array.isArray(raw.vec)) {
      const src = raw.vec.map(String).filter((s) => !/^\s*-?0*\.?0*\s*$/.test(s));
      if (src.some((s) => Number.isNaN(+s))) add({ src, label: plain });
    } else node.vocab?.legend?.(node, plain).forEach(add);
  }
  const list = doc.legend ?? [];
  list.forEach((r, i) => row(typeof r === "object" ? r : { value: r }, `legend.${i}`, { sign: "area", tone: "ink", on: shows() }));
  const seen = new Set<string>();
  const once = [...own, ...auto].filter((r) => {
    const key = `${JSON.stringify(r.label)}|${r.tone}`;
    return !seen.has(key) && seen.add(key);
  });
  return once.slice(0, Math.max(FEW, own.length));
}

/** The unit of a formula, written as the document writes it where it can. A node knows its own names too. */
function unitsOf(doc: StemDoc, scope: Scope): (src: string, node?: CNode) => string | undefined {
  const all = { ...doc.params, ...doc.states, ...doc.lists, ...doc.fields, ...doc.vars } as Record<string, unknown>;
  const memo = new Map<string, Known>();
  const written = Object.keys(all).flatMap((n) => infoOf(doc, n)?.unit ?? []);
  let calls = 0;
  const sym = (name: string): Known | undefined => {
    const had = memo.get(name);
    if (had !== undefined) return had;
    memo.set(name, null);
    const own = infoOf(doc, name);
    let k: Known = own?.unit ? parseUnit(own.unit) : null;
    const v = doc.vars && Object.hasOwn(doc.vars, name) ? doc.vars[name] : undefined;
    if (!k && v !== undefined) k = look(parse(typeof v === "object" ? v.expr : v));
    memo.set(name, k);
    return k;
  };
  const fn = (name: string) => {
    const f = ++calls < 5000 ? scope.fns.get(name) : undefined;
    return f && doc.fns?.[name] ? { args: f.args, ast: f.ast, table: doc.fns[name].table } : undefined;
  };
  const look = (n: Ast, names: (name: string) => Known | undefined = sym): Known => {
    try {
      const k = infer(n, names, fn);
      return k && !k.lit ? k : null;
    } catch (e) {
      if (e instanceof UnitError) return null;
      throw e;
    }
  };
  /** The names of copies count, and names of `let` have the unit of their formula */
  const locals = (node: CNode) => {
    const own = new Map<string, Known>();
    const get = (name: string) => (own.has(name) ? own.get(name)! : sym(name));
    for (const c of node.chain) {
      for (const n of Object.keys(c.raw.repeat ?? {})) own.set(n, parseUnit("1"));
      for (const [n, x] of Object.entries(c.raw.let ?? {})) own.set(n, look(parse(x as string | number), get));
    }
    return get;
  };
  return (src, node) => {
    try {
      const k = look(parse(src), node && node.chain.some((c) => c.raw.repeat || c.raw.let) ? locals(node) : sym);
      if (!k || k.f === null) return undefined;
      const same = written.find((w) => {
        const u = parseUnit(w);
        return u && sameDim(u.d, k.d) && Math.abs(u.f / k.f! - 1) < 1e-6;
      });
      return same ?? (Math.abs(k.f - 1) < 1e-6 && k.d.some((d) => d) ? dimName(k.d).replace(/·/g, "*") : undefined);
    } catch {
      return undefined;
    }
  };
}
