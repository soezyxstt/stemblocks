/**
 * The legend: what the arrows and parts of the scene stand for, each with its value now. Most rows make
 * themselves, from arrows and machines that show a quantity with a unit. `legend` on a node adds or
 * changes its row, and `legend` of the document adds rows.
 */
import { infoOf } from "./block.ts";
import { parse, type Ast, type Fn, type Scope } from "./expr.ts";
import { tryCompile } from "./model.ts";
import { PLANT } from "./plant.ts";
import type { CNode, SceneProgram } from "./scene.ts";
import type { Text, Tone, Issue, LegendRow, SceneNode, StemDoc } from "./types.ts";
import { dimName, infer, parseUnit, sameDim, UnitError, type Known } from "./units.ts";

export type Sign = "arrow" | "line" | "dot" | "area";
export type CLegend = {
  /** The node it belongs to, if there is one */
  node?: string;
  sign: Sign; tone: Tone;
  label: Text; tex?: string; unit?: string; digits: number;
  f: Fn;
  /** Whether what it names is in the picture now */
  on: (e: Float64Array, flat: boolean) => boolean;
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
/** `$x_1$` alone is a symbol, other words are a name. */
const symbol = (t: Text | undefined) => (typeof t === "string" ? /^\$([^$]+)\$$/.exec(t.trim())?.[1] : undefined);
const live = (t: Text) => Object.values(typeof t === "string" ? { t } : t).some((s) => /[{$[]/.test(s));

export function compileLegend(doc: StemDoc, scope: Scope, scene: SceneProgram, issues: Issue[]): CLegend[] {
  const unit = unitsOf(doc, scope);
  const shows = (node?: CNode) => (e: Float64Array, flat: boolean) => !node || node.chain.every((c) => (!c.only || (c.only === "2d") === flat) && (!c.p.show || (c.p.show as Fn)(e) > 0.05));
  const own: CLegend[] = [];
  const auto: CLegend[] = [];
  const row = (r: LegendRow, path: string, base: Omit<CLegend, "f" | "digits" | "label"> & { label?: Text }) => {
    if (r.value === "none") return;
    const c = tryCompile(r.value, scope, `${path}.value`, issues);
    if (!c) return;
    const known = infoOf(doc, String(r.value).replace(/^\s*-|\s/g, ""));
    const label = r.label ?? known?.label ?? base.label ?? String(r.value);
    own.push({ ...base, sign: r.sign ?? base.sign, tone: r.tone ?? base.tone, label: cap(label), tex: r.tex ?? known?.tex ?? base.tex, unit: r.unit ?? known?.unit ?? unit(String(r.value)), digits: r.digits ?? 3, f: c.f });
  };
  for (const node of scene.nodes) {
    const raw = node.raw as SceneNode & { label?: Text; legend?: LegendRow | string | number; vec?: unknown[]; tone?: Tone; energy?: string | number; about?: Text };
    const kind = PLANT[node.type];
    const sign: Sign = node.type === "arrow" || node.type === "angle" || kind ? "arrow" : ["line", "trail", "stream", "wire", "pipe"].includes(node.type) ? "line" : ["sphere", "tracer", "flow"].includes(node.type) ? "dot" : "area";
    const tone: Tone = raw.tone ?? (kind ? (kind.energy === "work" ? "accent" : kind.into ? "hot" : "cold") : node.type === "arrow" ? "force" : "accent");
    const base = { node: node.id, sign, tone, on: shows(node) };
    const plain = raw.label !== undefined && !live(raw.label) ? raw.label : undefined;
    const tex = symbol(raw.label);
    if (raw.legend !== undefined) {
      row(typeof raw.legend === "object" ? raw.legend : { value: raw.legend }, `nodes.${node.id}.legend`, { ...base, tex, label: plain ?? first(raw.about) });
      continue;
    }
    // A copy has a value of its own, so a row cannot speak for all of them
    if (node.chain.some((c) => c.loops.length)) continue;
    const add = (src: string[], label: Text | undefined) => {
      const names = src.map((s) => infoOf(doc, s.replace(/^\s*-|\s/g, "")));
      const one = names.length === 1 ? names[0] : undefined;
      const said = label ?? one?.label ?? first(raw.about);
      const u = one?.unit ?? unit(src.length === 1 ? src[0] : `hypot(${src.join(", ")})`);
      if (said === undefined || !u || u === "1") return;
      const c = tryCompile(src.length === 1 ? `abs(${src[0]})` : `hypot(${src.join(", ")})`, scope, "", []);
      if (c) auto.push({ ...base, label: cap(said), tex: tex ?? one?.tex, unit: u, digits: 3, f: c.f });
    };
    if (node.type === "arrow" && Array.isArray(raw.vec)) {
      const src = raw.vec.map(String).filter((s) => !/^\s*-?0*\.?0*\s*$/.test(s));
      if (src.some((s) => Number.isNaN(+s))) add(src, plain);
    } else if (kind?.energy && raw.energy !== undefined) {
      const words = `${kind.energy === "work" ? "Work" : "Heat"} ${kind.into ? "in" : "out"}`;
      add([String(raw.energy)], typeof plain === "string" ? `${plain}: ${words.toLowerCase()}` : words);
    }
  }
  const list = doc.legend ?? [];
  list.forEach((r, i) => row(typeof r === "object" ? r : { value: r }, `legend.${i}`, { sign: "area", tone: "ink", on: shows() }));
  const seen = new Set<string>();
  return [...own, ...auto.slice(0, Math.max(0, FEW - own.length))].filter((r) => {
    const key = `${JSON.stringify(r.label)}|${r.tone}`;
    return !seen.has(key) && seen.add(key);
  });
}

/** The unit of a formula, written as the document writes it where it can. */
function unitsOf(doc: StemDoc, scope: Scope): (src: string) => string | undefined {
  const all = { ...doc.params, ...doc.states, ...doc.fields, ...doc.vars } as Record<string, unknown>;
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
  const look = (n: Ast): Known => {
    try {
      const k = infer(n, sym, fn);
      return k && !k.lit ? k : null;
    } catch (e) {
      if (e instanceof UnitError) return null;
      throw e;
    }
  };
  return (src) => {
    try {
      const k = look(parse(src));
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
