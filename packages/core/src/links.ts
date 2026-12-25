/**
 * Bidirectional links between scene parts, plot curves, and equation symbols or terms,
 * plus live numerical readings and sum checks for equation terms.
 */
import { nearest, parse, Scope, type Env, type Fn } from "./expr.ts";
import { ownerOf } from "./parts.ts";
import type { CPlot } from "./plot.ts";
import type { Program, Sim } from "./model.ts";
import { tryCompile } from "./model.ts";
import type { SceneProgram } from "./scene.ts";
import { parseTex, pick, unitText, type Part, type Tex } from "./text.ts";
import { tidy } from "./tidy.ts";
import type { Equation, Issue, StemDoc, Text } from "./types.ts";
import { dimName, infer, parseUnit, sameDim, UnitError, type Known } from "./units.ts";

export type Words = Record<string, Part[]>;

export type CTerm = {
  id: string;
  /** Unique key across the document: `${eq}.${id}` */
  key: string;
  eq: string;
  src?: string;
  f?: Fn;
  deps: number[];
  syms: string[];
  label?: Text;
  unit?: string;
  digits: number;
  /** Estimated character width for "Show numbers" so digits do not shift the equation line */
  ch: number;
  explicitNodes?: string[];
  explicitSeries?: string[];
};

export type CEquation = {
  id: string;
  raw: Equation;
  words: Words;
  terms: CTerm[];
  sum?: { src: string; f: Fn };
  /** Standalone \sym{name} references outside \term{...} */
  syms: string[];
  /** All \sym{name} references anywhere in the equation */
  allSyms: string[];
};

export type LinkTarget =
  | { kind: "node"; id: string }
  | { kind: "series"; id: string }
  | { kind: "term"; id: string }
  | { kind: "sym"; id: string };

export type LinkSet = {
  target: LinkTarget;
  nodes: ReadonlySet<string>;
  series: ReadonlySet<string>;
  terms: ReadonlySet<string>;
  syms: ReadonlySet<string>;
  term?: CTerm;
  sym?: string;
};

export type LinkSummary = {
  kind: "term" | "sym";
  id: string;
  label?: Text;
  nodes: string[];
  series: string[];
};

export type LinkGraph = {
  equations: readonly CEquation[];
  termByKey: ReadonlyMap<string, CTerm>;
  resolve: (target: LinkTarget | null) => LinkSet | null;
  hasNode: (id: string) => boolean;
  hasSeries: (id: string) => boolean;
  resolveLook: (look: string) => LinkTarget | null;
  summaries: () => LinkSummary[];
};

export type TermReading = {
  term: CTerm;
  value: number;
  top: number;
  /** Signed fraction in [-1, 1] relative to the largest term in the equation */
  ratio: number;
  /** True for the largest term(s) at this instant */
  lead: boolean;
};

export const sameTarget = (a: LinkTarget | null, b: LinkTarget | null): boolean =>
  a === b || (a !== null && b !== null && a.kind === b.kind && a.id === b.id);

export const seriesKey = (plotId: string, index: number): string => `${plotId}:${index}`;

type KnownInfo = (name: string) => { label?: Text; tex?: string; unit?: string; digits?: number } | undefined;

/** Extracts \term and \sym usages from a TeX AST without altering parseTex. */
function scanTex(tree: Tex): { termSyms: Map<string, string[]>; standaloneSyms: string[]; allSyms: string[]; termOrder: string[] } {
  const termSyms = new Map<string, string[]>();
  const standaloneSyms: string[] = [];
  const allSyms: string[] = [];
  const termOrder: string[] = [];
  const push = (list: string[], s: string) => {
    if (!list.includes(s)) list.push(s);
  };
  const walk = (x: Tex, inTerm: string | null): void => {
    switch (x.t) {
      case "row": x.c.forEach((c) => walk(c, inTerm)); return;
      case "frac": walk(x.a, inTerm); walk(x.b, inTerm); return;
      case "root": case "over": walk(x.a, inTerm); return;
      case "script": walk(x.a, inTerm); if (x.sub) walk(x.sub, inTerm); if (x.sup) walk(x.sup, inTerm); return;
      case "sym":
        push(allSyms, x.name);
        if (inTerm) {
          const list = termSyms.get(inTerm) ?? [];
          push(list, x.name);
          termSyms.set(inTerm, list);
        } else push(standaloneSyms, x.name);
        walk(x.a, inTerm);
        return;
      case "term":
        if (!termOrder.includes(x.id)) termOrder.push(x.id);
        if (!termSyms.has(x.id)) termSyms.set(x.id, []);
        walk(x.a, x.id);
        return;
    }
  };
  walk(tree, null);
  return { termSyms, standaloneSyms, allSyms, termOrder };
}

/** Resolves a series selector ("Ec", "energy.Ec", "energy:2", or single-curve plot id "current") to plotId:index keys. */
function resolveSeriesSelector(ref: string, plots: readonly CPlot[]): string[] {
  const colon = /^([^:]+):(\d+)$/.exec(ref);
  if (colon) {
    const p = plots.find((q) => q.id === colon[1]);
    const idx = +colon[2];
    return p && p.y[idx] ? [seriesKey(p.id, idx)] : [];
  }
  const dot = /^([^.]+)\.(.+)$/.exec(ref);
  if (dot) {
    const p = plots.find((q) => q.id === dot[1]);
    if (!p) return [];
    return p.y.flatMap((s, i) => (s.src.trim() === dot[2].trim() ? [seriesKey(p.id, i)] : []));
  }
  const exact: string[] = [];
  for (const p of plots) p.y.forEach((s, i) => { if (s.src.trim() === ref.trim()) exact.push(seriesKey(p.id, i)); });
  if (exact.length) return exact;
  const plot = plots.find((q) => q.id === ref && q.y.length === 1);
  return plot ? [seriesKey(plot.id, 0)] : [];
}

/** Compiles equations, their terms, and optional sum formulas. */
export function compileEquations(
  doc: StemDoc,
  flat: StemDoc,
  program: Program,
  plots: readonly CPlot[],
  known: KnownInfo,
  words: (x: Text | undefined, path: string) => Words,
  issues: Issue[],
): CEquation[] {
  const { scope } = program;
  const { nodes } = flat;
  const nodeIds = Object.keys(nodes).filter((n) => !n.includes("/@"));
  const seriesChoices = [
    ...plots.flatMap((p) => p.y.map((s) => `${p.id}.${s.src}`)),
    ...plots.flatMap((p) => p.y.map((s) => s.src)),
    ...plots.filter((p) => p.y.length === 1).map((p) => p.id),
  ];
  const err = (path: string, message: string, hint?: string) => issues.push({ level: "error", path, message, hint });

  return Object.entries(doc.equations ?? {}).map(([id, raw]): CEquation => {
    const tree = parseTex(raw.tex);
    const { termSyms, standaloneSyms, allSyms, termOrder } = scanTex(tree);
    for (const name of allSyms) {
      if (known(name) || nodes[name]) continue;
      const near = nearest(name, scope.names());
      err(`equations.${id}.tex`, `\\sym{${name}} is not in the model`, near && `Did you mean "${near}"?`);
    }
    const rawTerms = raw.terms ?? {};
    for (const tid of termOrder) {
      if (Object.hasOwn(rawTerms, tid) || known(tid) || nodes[tid]) continue;
      const near = nearest(tid, [...Object.keys(rawTerms), ...scope.names()]);
      err(`equations.${id}.tex`, `\\term{${tid}}{...} is not declared in terms or the model`, near ? `Did you mean "${near}"?` : `Add "${tid}" to equations.${id}.terms`);
    }
    for (const tid of Object.keys(rawTerms)) {
      if (!termOrder.includes(tid)) {
        issues.push({ level: "warning", path: `equations.${id}.terms.${tid}`, message: `Term "${tid}" is listed in terms, but \\term{${tid}}{...} does not appear in tex` });
      }
    }
    const orderedIds = [...termOrder, ...Object.keys(rawTerms).filter((k) => !termOrder.includes(k))];
    const terms: CTerm[] = [];
    for (const tid of orderedIds) {
      const def = Object.hasOwn(rawTerms, tid) ? rawTerms[tid] : undefined;
      const tPath = `equations.${id}.terms.${tid}`;
      const exprSrc = def?.expr !== undefined ? String(def.expr) : scope.find(tid) !== undefined ? tid : undefined;
      let compiled: ReturnType<typeof tryCompile> = null;
      if (exprSrc !== undefined) compiled = tryCompile(exprSrc, new Scope(scope), `${tPath}.expr`, issues);
      let explicitNodes: string[] | undefined;
      if (def?.nodes !== undefined) {
        explicitNodes = [];
        for (const [k, nId] of def.nodes.entries()) {
          if (nodes[nId]) explicitNodes.push(nId);
          else {
            const near = nearest(nId, nodeIds);
            err(`${tPath}.nodes.${k}`, `There is no node "${nId}"`, near && `Did you mean "${near}"?`);
          }
        }
      }
      let explicitSeries: string[] | undefined;
      if (def?.series !== undefined) {
        explicitSeries = [];
        for (const [k, sRef] of def.series.entries()) {
          const matched = resolveSeriesSelector(sRef, plots);
          if (matched.length) explicitSeries.push(...matched);
          else {
            const near = nearest(sRef, seriesChoices);
            err(`${tPath}.series.${k}`, `There is no plot curve "${sRef}"`, near ? `Did you mean "${near}"?` : "Name a curve by its formula, plot.formula, or a single-curve plot id");
          }
        }
      }
      const about = exprSrc ? known(exprSrc) : known(tid);
      const unit = def?.unit ?? about?.unit;
      const digits = def?.digits ?? about?.digits ?? 3;
      const uLen = unit && unit !== "1" ? unitText(unit).length + (unit === "°" || unit === "deg" ? 0 : 1) : 0;
      const ch = Math.max(6, digits + 3 + uLen);
      const deps = compiled
        ? [...compiled.deps]
        : (termSyms.get(tid) ?? []).flatMap((s) => {
            const sl = scope.find(s);
            return sl === undefined ? [] : [sl];
          });
      terms.push({
        id: tid,
        key: `${id}.${tid}`,
        eq: id,
        src: exprSrc,
        f: compiled ? tidy(compiled, scope) : undefined,
        deps,
        syms: termSyms.get(tid) ?? [],
        label: def?.label ?? about?.label,
        unit,
        digits,
        ch,
        explicitNodes,
        explicitSeries,
      });
    }
    let sum: CEquation["sum"];
    if (raw.sum !== undefined) {
      if (!terms.some((t) => t.f)) err(`equations.${id}.sum`, "Cannot check `sum` without terms that have formulas", "Add `terms` with `expr` formulas");
      const c = tryCompile(raw.sum, new Scope(scope), `equations.${id}.sum`, issues);
      if (c) sum = { src: String(raw.sum), f: tidy(c, scope) };
    }
    return { id, raw, words: words(raw.about, `equations.${id}.about`), terms, sum, syms: standaloneSyms, allSyms };
  });
}

/** Builds the bidirectional link graph between scene nodes, plot series, equation terms, and symbols. */
export function buildLinks(
  doc: StemDoc,
  flat: StemDoc,
  program: Program,
  scene: SceneProgram,
  plots: readonly CPlot[],
  equations: readonly CEquation[],
): LinkGraph {
  const { scope } = program;
  const visibleNodes = scene.nodes.filter((n) => n.type !== "group");
  const totalVisible = visibleNodes.length;
  // Pure unit-helper hidden constants (e.g. `met = 1 m` with no label/tex) should not link unrelated formulas
  const helperSlots = new Set<number>([program.t]);
  for (const [n, p] of Object.entries(doc.params ?? {})) {
    if (p.hidden && !p.label && !p.tex && p.min === undefined && !p.options) {
      const sl = scope.find(n);
      if (sl !== undefined) helperSlots.add(sl);
    }
  }
  const termByKey = new Map<string, CTerm>();
  for (const eq of equations) for (const t of eq.terms) termByKey.set(t.key, t);

  // Direct var deps (1-step only, so V = I*R + q/C keeps R on I and q/C on vC without bleeding)
  const varDirectDeps = new Map<number, ReadonlySet<number>>();
  for (const v of program.vars) varDirectDeps.set(v.slot, v.deps);

  /** Expands a list of node ids (groups and own parts) to concrete non-group scene node ids. */
  const expandNodes = (ids: readonly string[]): Set<string> => {
    const out = new Set<string>();
    for (const id of ids) {
      const n = scene.byId.get(id);
      if (n) {
        if (n.type === "group") {
          for (const c of visibleNodes) if (c.chain.some((p) => p.id === id)) out.add(c.id);
        } else out.add(id);
      } else {
        // An own part expands into `${id}/...` children in flat.nodes
        const prefix = `${id}/`;
        for (const c of visibleNodes) if (c.id.startsWith(prefix)) out.add(c.id);
      }
    }
    return out;
  };

  /** Scene nodes derived purely from a model slot's direct appearance in node formulas. */
  const nodesBySlot = new Map<number, Set<string>>();
  const derivedNodesForSlot = (slot: number): ReadonlySet<string> => {
    if (helperSlots.has(slot)) return EMPTY;
    let out = nodesBySlot.get(slot);
    if (out) return out;
    out = new Set<string>();
    for (const n of visibleNodes) if (n.deps.includes(slot)) out.add(n.id);
    if (out.size >= totalVisible) out.clear();
    nodesBySlot.set(slot, out);
    return out;
  };

  /** Plot series derived from a model slot via direct deps or 1-step single-var deps. */
  const seriesBySlot = new Map<number, Set<string>>();
  const derivedSeriesForSlot = (slot: number): ReadonlySet<string> => {
    if (helperSlots.has(slot)) return EMPTY;
    let out = seriesBySlot.get(slot);
    if (out) return out;
    out = new Set<string>();
    for (const plot of plots) {
      const direct: string[] = [];
      const viaVar: string[] = [];
      plot.y.forEach((s, i) => {
        if (s.deps.includes(slot)) direct.push(seriesKey(plot.id, i));
        else if (s.deps.length === 1 && varDirectDeps.get(s.deps[0])?.has(slot)) viaVar.push(seriesKey(plot.id, i));
      });
      const keep = (list: string[]) => list.length > 0 && (plot.y.length === 1 || list.length < plot.y.length);
      if (keep(direct)) direct.forEach((k) => out!.add(k));
      else if (keep(viaVar)) viaVar.forEach((k) => out!.add(k));
    }
    seriesBySlot.set(slot, out);
    return out;
  };

  /** Intersects non-empty candidate sets when possible (picking the exact shared part/curve), else unions. */
  const combine = (sets: readonly ReadonlySet<string>[], limit = Infinity): Set<string> => {
    const nonEmpty = sets.filter((s) => s.size > 0);
    if (!nonEmpty.length) return new Set();
    let inter = new Set(nonEmpty[0]);
    for (let i = 1; i < nonEmpty.length && inter.size > 0; i++) {
      inter = new Set([...inter].filter((x) => nonEmpty[i].has(x)));
    }
    if (inter.size > 0) return inter;
    const union = new Set<string>();
    for (const s of nonEmpty) for (const x of s) union.add(x);
    return union.size < limit ? union : new Set();
  };

  // Precompute each term's resolved scene nodes and plot series
  const termNodes = new Map<string, Set<string>>();
  const termSeries = new Map<string, Set<string>>();
  for (const eq of equations) {
    for (const t of eq.terms) {
      const nodes = t.explicitNodes !== undefined
        ? expandNodes(t.explicitNodes)
        : flat.nodes[t.id] || doc.nodes[t.id]
          ? expandNodes([t.id])
          : combine(t.deps.map(derivedNodesForSlot), totalVisible);
      const series = t.explicitSeries !== undefined
        ? new Set(t.explicitSeries)
        : combine(t.deps.map(derivedSeriesForSlot));
      termNodes.set(t.key, nodes);
      termSeries.set(t.key, series);
    }
  }

  // Standalone \sym{name} outside \term{...}
  const standaloneSyms = new Set<string>();
  for (const eq of equations) for (const s of eq.syms) standaloneSyms.add(s);

  const symNodes = new Map<string, Set<string>>();
  const symSeries = new Map<string, Set<string>>();
  const ensureSym = (name: string) => {
    if (symNodes.has(name)) return;
    if (flat.nodes[name] || doc.nodes[name]) {
      symNodes.set(name, expandNodes([name]));
      symSeries.set(name, new Set());
      return;
    }
    const slot = scope.find(name);
    symNodes.set(name, slot === undefined ? new Set() : new Set(derivedNodesForSlot(slot)));
    symSeries.set(name, slot === undefined ? new Set() : new Set(derivedSeriesForSlot(slot)));
  };
  for (const s of standaloneSyms) ensureSym(s);
  for (const eq of equations) for (const s of eq.allSyms) ensureSym(s);

  const cache = new Map<string, LinkSet | null>();

  const resolve = (target: LinkTarget | null): LinkSet | null => {
    if (!target) return null;
    const key = `${target.kind}:${target.id}`;
    if (cache.has(key)) return cache.get(key)!;
    const res = compute(target);
    cache.set(key, res);
    return res;
  };

  const compute = (target: LinkTarget): LinkSet | null => {
    if (target.kind === "term") {
      const term = termByKey.get(target.id);
      if (!term) return null;
      const nodes = termNodes.get(term.key) ?? new Set<string>();
      const series = termSeries.get(term.key) ?? new Set<string>();
      const terms = new Set<string>([term.key]);
      const syms = new Set<string>();
      // Co-highlight standalone \sym{s} whose derived nodes are a non-empty subset of this term's nodes (e.g. \sym{kc} in modes)
      if (nodes.size) {
        for (const s of standaloneSyms) {
          const sn = symNodes.get(s)!;
          if (sn.size > 0 && sn.size <= nodes.size && [...sn].every((id) => nodes.has(id))) syms.add(s);
        }
      }
      return { target, nodes, series, terms, syms, term };
    }

    if (target.kind === "sym") {
      ensureSym(target.id);
      const nodes = new Set(symNodes.get(target.id) ?? []);
      const series = new Set(symSeries.get(target.id) ?? []);
      const syms = new Set<string>([target.id]);
      const terms = new Set<string>();
      // If this symbol's exact scene part matches specific terms (e.g. \sym{kc} -> springC -> left.link, right.link), link them
      if (nodes.size) {
        for (const [k, tn] of termNodes) {
          if (tn.size > 0 && tn.size === nodes.size && [...tn].every((id) => nodes.has(id))) terms.add(k);
        }
      }
      return { target, nodes, series, terms, syms, sym: target.id };
    }

    if (target.kind === "node") {
      const expanded = expandNodes([target.id]);
      const owner = ownerOf(target.id);
      if (!expanded.size && owner) expandNodes([owner]).forEach((id) => expanded.add(id));
      if (!expanded.size) return null;
      const matchedTerms: CTerm[] = [];
      for (const eq of equations) {
        for (const t of eq.terms) {
          const tn = termNodes.get(t.key)!;
          if ([...expanded].some((id) => tn.has(id))) matchedTerms.push(t);
        }
      }
      if (matchedTerms.length) {
        const nodes = new Set<string>(expanded);
        const series = new Set<string>();
        const terms = new Set<string>();
        const syms = new Set<string>();
        for (const t of matchedTerms) {
          terms.add(t.key);
          termNodes.get(t.key)!.forEach((n) => nodes.add(n));
          termSeries.get(t.key)!.forEach((s) => series.add(s));
        }
        for (const s of standaloneSyms) {
          const sn = symNodes.get(s)!;
          if (sn.size > 0 && sn.size <= nodes.size && [...sn].every((id) => nodes.has(id))) syms.add(s);
        }
        return { target, nodes, series, terms, syms, term: matchedTerms[0] };
      }
      // No term owns this node: derive from standalone \sym{...} (preferring the most specific symbol)
      const candSyms = [...standaloneSyms].filter((s) => {
        const sn = symNodes.get(s)!;
        return sn.size > 0 && [...expanded].some((id) => sn.has(id));
      });
      if (candSyms.length) {
        const minSize = Math.min(...candSyms.map((s) => symNodes.get(s)!.size));
        const best = candSyms.filter((s) => symNodes.get(s)!.size === minSize);
        const syms = new Set(best);
        const series = new Set<string>();
        for (const s of best) symSeries.get(s)!.forEach((k) => series.add(k));
        return { target, nodes: expanded, series, terms: EMPTY, syms, sym: best[0] };
      }
      // No equation symbol matches either: check if this node links directly to a plot series via its most specific dep
      const rawNode = scene.byId.get(target.id);
      if (rawNode && rawNode.deps.length) {
        const depSeries = rawNode.deps
          .filter((d) => d !== program.t)
          .map((d) => ({ n: derivedNodesForSlot(d).size || Infinity, s: derivedSeriesForSlot(d) }))
          .filter((x) => x.s.size > 0)
          .sort((a, b) => a.n - b.n);
        if (depSeries.length) {
          const bestN = depSeries[0].n;
          const series = new Set<string>();
          for (const d of depSeries) if (d.n === bestN) d.s.forEach((k) => series.add(k));
          return { target, nodes: expanded, series, terms: EMPTY, syms: EMPTY };
        }
      }
      return null;
    }

    if (target.kind === "series") {
      const [plotId, idxStr] = target.id.split(":");
      const plot = plots.find((p) => p.id === plotId);
      const s = plot?.y[+idxStr];
      if (!plot || !s) return null;
      const matchedTerms: CTerm[] = [];
      for (const eq of equations) {
        for (const t of eq.terms) {
          if (termSeries.get(t.key)!.has(target.id)) matchedTerms.push(t);
        }
      }
      if (matchedTerms.length) {
        const nodes = new Set<string>();
        const terms = new Set<string>();
        const series = new Set<string>([target.id]);
        const syms = new Set<string>();
        for (const t of matchedTerms) {
          terms.add(t.key);
          termNodes.get(t.key)!.forEach((n) => nodes.add(n));
        }
        for (const sym of standaloneSyms) {
          if (symSeries.get(sym)!.has(target.id)) syms.add(sym);
        }
        return { target, nodes, series, terms, syms, term: matchedTerms[0] };
      }
      // Derive from standalone symbols matching this series, or directly from this series's deps
      const syms = new Set<string>();
      for (const sym of standaloneSyms) {
        if (symSeries.get(sym)!.has(target.id)) syms.add(sym);
      }
      const nodes = new Set<string>();
      if (syms.size) {
        for (const sym of syms) symNodes.get(sym)!.forEach((n) => nodes.add(n));
      } else {
        const direct = combine(s.deps.map(derivedNodesForSlot), totalVisible);
        if (direct.size) direct.forEach((n) => nodes.add(n));
        else if (s.deps.length === 1) {
          const vd = varDirectDeps.get(s.deps[0]);
          if (vd) combine([...vd].map(derivedNodesForSlot), totalVisible).forEach((n) => nodes.add(n));
        }
      }
      if (!syms.size && !nodes.size && plot.y.length < 2) return null;
      return { target, nodes, series: new Set([target.id]), terms: EMPTY, syms, sym: [...syms][0] };
    }

    return null;
  };

  const resolveLook = (look: string): LinkTarget | null => {
    if (termByKey.has(look)) return { kind: "term", id: look };
    const bare = [...termByKey.values()].filter((t) => t.id === look);
    if (bare.length === 1) return { kind: "term", id: bare[0].key };
    if (standaloneSyms.has(look) || scope.find(look) !== undefined) return { kind: "sym", id: look };
    if (flat.nodes[look] || doc.nodes[look]) return { kind: "node", id: look };
    return null;
  };

  const summaries = (): LinkSummary[] => {
    const out: LinkSummary[] = [];
    for (const eq of equations) {
      for (const t of eq.terms) {
        const nodes = [...(termNodes.get(t.key) ?? [])];
        const series = [...(termSeries.get(t.key) ?? [])];
        if (nodes.length || series.length || t.src) out.push({ kind: "term", id: t.key, label: t.label, nodes, series });
      }
    }
    for (const s of standaloneSyms) {
      const nodes = [...(symNodes.get(s) ?? [])];
      const series = [...(symSeries.get(s) ?? [])];
      if (nodes.length || series.length) out.push({ kind: "sym", id: s, nodes, series });
    }
    return out;
  };

  return {
    equations,
    termByKey,
    resolve,
    hasNode: (id) => resolve({ kind: "node", id }) !== null,
    hasSeries: (id) => resolve({ kind: "series", id }) !== null,
    resolveLook,
    summaries,
  };
}

const EMPTY: ReadonlySet<string> = new Set();

/** Validates `beat.look` against equations, symbols and scene nodes. */
export function checkBeatLook(look: string, path: string, graph: LinkGraph, doc: StemDoc, issues: Issue[]): void {
  if (graph.resolveLook(look)) return;
  const bareTerms = [...graph.termByKey.values()].filter((t) => t.id === look);
  if (bareTerms.length > 1) {
    issues.push({
      level: "error",
      path,
      message: `"${look}" matches terms in more than one equation`,
      hint: `Write one of ${bareTerms.map((t) => `"${t.key}"`).join(", ")}`,
    });
    return;
  }
  const choices = [...graph.termByKey.keys(), ...Object.keys(doc.params ?? {}), ...Object.keys(doc.vars ?? {}), ...Object.keys(doc.states ?? {})];
  const near = nearest(look, choices);
  issues.push({ level: "error", path, message: `There is no term or symbol "${look}"`, hint: near && `Did you mean "${near}"?` });
}

/** Checks units of every equation term formula and sum formula. */
export function checkEquationUnits(
  equations: readonly CEquation[],
  sym: (name: string) => Known | undefined,
  fn: (name: string) => { args: string[]; ast: ReturnType<typeof parse>; table?: { input: string; output: string } } | undefined,
  say: (path: string, message: string, hint?: string) => void,
): void {
  const test = (src: string, want: Known | undefined, path: string, what: string): Known => {
    try {
      const k = infer(parse(src), sym, fn);
      if (!want || !k || k.lit) return k;
      if (!sameDim(k.d, want.d)) say(path, `${what} is in ${dimName(want.d)}, but the formula gives ${dimName(k.d)}`);
      else if (k.f !== null && want.f !== null && ![1, Math.PI * 2, 0.5 / Math.PI].some((x) => Math.abs(k.f! / want.f! / x - 1) < 1e-6)) {
        say(path, `The formula is off by a factor of ${+(k.f / want.f).toPrecision(4)}: its units are scaled differently`, "Convert in the formula");
      }
      return k;
    } catch (e) {
      if (!(e instanceof UnitError)) throw e;
      say(path, e.message);
      return null;
    }
  };
  for (const eq of equations) {
    let sumDim: Known = null;
    if (eq.sum) sumDim = test(eq.sum.src, undefined, `equations.${eq.id}.sum`, `The sum of "${eq.id}"`);
    for (const term of eq.terms) {
      const path = `equations.${eq.id}.terms.${term.id}`;
      let want: Known | undefined;
      if (term.unit !== undefined) {
        const u = parseUnit(term.unit);
        if (!u) say(`${path}.unit`, `The unit "${term.unit}" is not known`, "Write it like N, V, W, K*m/W, or leave it out");
        else want = { d: u.d, f: u.f };
      }
      if (term.src !== undefined) {
        const k = test(term.src, want, `${path}.expr`, `Term "${term.id}"`);
        const actual = want ?? k;
        if (sumDim && !sumDim.lit && actual && !actual.lit && !sameDim(actual.d, sumDim.d)) {
          say(`${path}.expr`, `Term "${term.id}" is in ${dimName(actual.d)}, but equations.${eq.id}.sum is in ${dimName(sumDim.d)}`);
        }
      }
    }
  }
}

/** Verifies that additive terms of every equation with `sum` add up to `sum` at this setting and times. */
export function checkEquationSums(
  equations: readonly CEquation[],
  sim: Sim,
  times: readonly number[],
  settingText: string,
  bad: Set<string>,
  out: Issue[],
): void {
  const checked = equations.filter((e) => e.sum && !bad.has(`eqsum:${e.id}`));
  if (!checked.length) return;
  for (const t of times) {
    sim.at(t);
    for (const eq of checked) {
      const key = `eqsum:${eq.id}`;
      if (bad.has(key)) continue;
      const expected = eq.sum!.f(sim.e);
      let total = 0;
      let mag = Math.abs(expected);
      for (const term of eq.terms) {
        if (!term.f) continue;
        const v = term.f(sim.e);
        total += v;
        mag += Math.abs(v);
      }
      const scale = Math.max(mag, 1e-12);
      const err = Math.abs(total - expected) / scale;
      if (Number.isFinite(err) && err <= 1e-3) continue;
      bad.add(key);
      out.push({
        level: "error",
        path: `equations.${eq.id}.sum`,
        message: `The terms of "${eq.id}" add up to ${Number.isFinite(total) ? +total.toPrecision(6) : "not a number"}, not ${Number.isFinite(expected) ? +expected.toPrecision(6) : "not a number"} at t = ${+t.toPrecision(3)}`,
        hint: `Check the signs and formulas in equations.${eq.id}.terms. With ${settingText}`,
      });
    }
  }
}

/** Evaluates live values and signed relative bar ratios for all numeric terms of an equation. */
export function termReadings(eq: CEquation, env: Env, tops: Map<string, number>): TermReading[] {
  const raw: { term: CTerm; value: number; top: number }[] = [];
  let maxAbs = 0;
  for (const term of eq.terms) {
    if (!term.f) continue;
    const rawVal = term.f(env);
    const value = rawVal === 0 ? 0 : rawVal;
    const abs = Number.isFinite(value) ? Math.abs(value) : 0;
    const top = Math.max(abs, tops.get(term.key) ?? 0);
    tops.set(term.key, top);
    if (abs > maxAbs) maxAbs = abs;
    raw.push({ term, value, top });
  }
  return raw.map(({ term, value, top }) => {
    const abs = Number.isFinite(value) ? Math.abs(value) : 0;
    const ratio = maxAbs > 1e-12 && Number.isFinite(value) ? Math.max(-1, Math.min(1, value / maxAbs)) : 0;
    return { term, value, top, ratio, lead: maxAbs > 1e-12 && abs >= maxAbs * (1 - 1e-6) };
  });
}

/** Computes the effective scene focus set, combining base beat/manual focus with any active link. */
export function linkFocus(link: LinkSet | null, isReader: boolean, baseFocus: readonly string[]): readonly string[] {
  if (!link || !link.nodes.size) return baseFocus;
  if (isReader || !baseFocus.length) return [...link.nodes];
  return baseFocus;
}

/** Human-readable link summary lines for agents (agent.ts). */
export function describeLinks(graph: LinkGraph, plots: readonly CPlot[], locale = "en"): string[] {
  const plotLabel = (k: string) => {
    const [pid, idxStr] = k.split(":");
    const p = plots.find((q) => q.id === pid);
    const s = p?.y[+idxStr];
    return s ? `${pid}.${s.src}` : k;
  };
  return graph.summaries().map((s) => {
    const name = s.label ? ` (${pick(s.label, locale)})` : "";
    const parts = [
      s.nodes.length ? `scene: ${s.nodes.join(", ")}` : "scene: none",
      ...(s.series.length ? [`plots: ${s.series.map(plotLabel).join(", ")}`] : []),
    ];
    return `${s.kind} ${s.id}${name} -> ${parts.join("; ")}`;
  });
}
