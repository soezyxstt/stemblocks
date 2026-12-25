/** A document, compiled as a whole, with everything that is wrong with it. */
import { nearest, Scope, type Fn } from "./expr.ts";
import { compileEnsemble, type CEnsemble } from "./ensemble.ts";
import { compileGuess } from "./guess.ts";
import { compileLegend, type CLegend } from "./legend.ts";
import { buildLinks, checkBeatLook, compileEquations, type CEquation, type LinkGraph } from "./links.ts";
import { gradientOf, type MapName } from "./look.ts";
import { expand, innerOf, once, type Flat } from "./parts.ts";
import { documentLimit } from "./patch.ts";
import { compileModel, counts, Sim, tryCompile, type Program } from "./model.ts";
import { compilePlots, type CPlot } from "./plot.ts";
import { compileScene, type SceneProgram } from "./scene.ts";
import { DOC, fields, validateNode } from "./spec.ts";
import { checkUnits, isGap, type Gap } from "./shown.ts";
import { compileAsk, compileShow, type CAsk, type Shown } from "./story.ts";
import { checkTex, richText, unitText, type Part } from "./text.ts";
import { tidy } from "./tidy.ts";
import { compileLog, type CLogCol } from "./trials.ts";
import type { Beat, Equation, Issue, Param, Readout, StemDoc, Text } from "./types.ts";

export type Words = Record<string, Part[]>;
export type CReadout = { id: string; f: Fn; src: string; label?: Text; tex?: string; unit?: string; gap?: Gap; digits: number };
export type Block = {
  /** As the author wrote it */
  doc: StemDoc;
  /** The same with its own parts and styles written out, which is what is drawn. Without any it is `doc` itself */
  flat: StemDoc;
  /** Leads a finding about `flat` back to `doc` */
  trace: Flat["trace"];
  given: Flat["given"];
  program: Program;
  scene: SceneProgram;
  plots: CPlot[];
  readouts: CReadout[];
  log?: CLogCol[];
  say: { beat: Beat; words: Words; ask?: CAsk; show: Shown }[];
  about: Words;
  equations: CEquation[];
  links: LinkGraph;
  /** What the colours in the scene mean */
  legend: CLegend[];
  keys: { id: string; paint: string; ends: Words[] }[];
  /** Many runs of the model: those of the document, and those of each beat by its number */
  ensembles?: { doc?: CEnsemble; beats: (CEnsemble | undefined)[] };
  issues: Issue[];
};
export type Info = { name: string; kind: "param" | "var" | "state" | "list" | "field" | "time"; label?: Text; tex?: string; unit?: string; about?: Text; /** What only comes whole needs no decimals */ digits?: number };

/** Digits that show a counted number as it is. It says 20, not 20.0. */
const wholeDigits = (p: Param): number | undefined => {
  if (!(p.options ? (!p.unit || p.unit === "1") && p.options.every((o) => Number.isInteger(o.value)) : counts(p) && Number.isInteger(p.min ?? 0) && Number.isInteger(p.value))) return undefined;
  return Math.max(Math.abs(p.max ?? 0), Math.abs(p.value)) >= 1e6 ? 9 : 1;
};
/** What the document says about a name, or about one value of a row, as in T[3]. */
export function infoOf(doc: StemDoc, full: string): Info | undefined {
  const name = /^([A-Za-z_]\w*)\[[^\]]*\]$/.exec(full)?.[1] ?? full;
  const pick = (kind: Info["kind"], x: Omit<Info, "name" | "kind"> | undefined): Info => ({ name, kind, label: x?.label, tex: x?.tex, unit: x?.unit, about: x?.about });
  if (name === "t") return { ...pick("time", doc.time), tex: doc.time?.tex ?? "t", unit: doc.time?.unit ?? "s", label: doc.time?.label ?? "Time" };
  const has = <T,>(m: Record<string, T> | undefined) => (m && Object.hasOwn(m, name) ? m[name] : undefined);
  const [p, s, l, f, v] = [has(doc.params), has(doc.states), has(doc.lists), has(doc.fields), has(doc.vars)];
  if (p) return { ...pick("param", p), digits: wholeDigits(p) };
  if (s) return pick("state", s);
  if (l) return pick("list", l);
  if (f) return pick("field", f);
  if (v !== undefined) return pick("var", typeof v === "object" ? v : undefined);
  // A name inside an own part
  const q = innerOf(doc)?.get(name);
  return q && { ...pick("var", q), name: q.name };
}

export class StemError extends Error {
  readonly issues: Issue[];
  constructor(issues: Issue[]) {
    super(issues.map((i) => `${i.path}: ${i.message}${i.hint ? ` (${i.hint})` : ""}`).join("\n"));
    this.issues = issues;
  }
}

/** Nothing plays in such a beat: it ends where it starts */
export const isStill = (b: Beat | undefined): boolean => b?.until !== undefined && b.until === (b.at ?? 0);

export function validateDoc(doc: unknown): Issue[] {
  const out: Issue[] = [];
  if (typeof doc !== "object" || doc === null || Array.isArray(doc)) return [{ level: "error", path: "", message: "A document is a JSON object" }];
  const limit = documentLimit(doc as StemDoc);
  if (limit) return [{ level: "error", path: "", message: limit }];
  fields(doc as Record<string, unknown>, DOC, "", out, doc);
  const d = doc as StemDoc;
  if (d.stem !== undefined && d.stem !== 1) out.push({ level: "error", path: "stem", message: `Version ${d.stem} is not known`, hint: "This library reads version 1" });
  if (typeof d.nodes === "object" && d.nodes) for (const id in d.nodes) validateNode(d.nodes[id], `nodes.${id}`, out, d);
  return out.length ? out : expand(d).issues.filter((i) => i.level === "error");
}

/** Compiles a document. Check `issues`: with an error in it, the block cannot run. */
export function compileBlock(doc: StemDoc): Block | { issues: Issue[]; doc: StemDoc } {
  const shape = validateDoc(doc);
  if (shape.length) return { issues: shape, doc };
  const { doc: flat, trace, given } = expand(doc);
  const program = compileModel(flat);
  const scene = compileScene(program);
  const known = (n: string) => infoOf(doc, n);
  const { plots, issues: plotIssues } = compilePlots(program, known);
  const issues = [...program.issues, ...scene.issues, ...plotIssues];
  const { scope } = program;
  const err = (path: string, message: string, hint?: string) => issues.push({ level: "error", path, message, hint });
  const { nodes } = flat;
  const nodeIds = Object.keys(nodes).filter((n) => !n.includes("/@"));
  const refs = (ps: Part[], path: string) => {
    for (const p of ps) {
      if (p.t !== "ref" || nodes[p.to] || infoOf(doc, p.to)) continue;
      const near = nearest(p.to, [...nodeIds, ...scope.names()]);
      err(path, `[${p.s}](${p.to}) points at nothing`, near ? `Did you mean "${near}"?` : "Use the id of a node, or the name of a parameter or variable");
    }
    return ps;
  };
  const wordsIn = (own: Scope, about: typeof known) => (x: Text | undefined, path: string): Words => Object.fromEntries(Object.entries(typeof x === "object" ? x : { "": x ?? "" }).map(([l, s]) => [l, refs(richText(s, own, about, path, issues), path)]));
  const words = wordsIn(scope, known);

  const about = words(doc.about, "about");
  const readouts = (doc.readouts ?? []).flatMap((r, i): CReadout[] => {
    const q: Readout = typeof r === "string" ? { expr: r } : r;
    const about = known(String(q.expr));
    const c = tryCompile(q.expr, new Scope(scope), `readouts.${i}`, issues);
    return c ? [{ id: String(q.expr), f: tidy(c, scope), src: String(q.expr), label: q.label ?? about?.label, tex: q.tex ?? about?.tex, unit: q.unit ?? about?.unit, gap: isGap(String(q.expr), q.unit ?? about?.unit, known), digits: q.digits ?? about?.digits ?? 3 }] : [];
  });
  const moving = new Set([program.t, ...program.states.map((s) => s.slot), ...program.vars.filter((v) => v.moves).map((v) => v.slot)]);
  const log = compileLog(doc, scope, known, issues, moving);
  const equations = compileEquations(doc, flat, program, plots, known, words, issues);
  const links = buildLinks(doc, flat, program, scene, plots, equations);
  // Symbols are maths too, wherever they stand
  const symbols = (of: Record<string, unknown> | readonly unknown[] | undefined, path: string) => {
    for (const [k, x] of Object.entries(of ?? {})) if (x && typeof x === "object" && typeof (x as { tex?: unknown }).tex === "string") checkTex((x as { tex: string }).tex, `${path}.${k}.tex`, issues);
  };
  for (const k of ["params", "vars", "states", "lists", "fields", "equations", "readouts", "log", "legend"] as const) symbols(doc[k] as Record<string, unknown> | undefined, k);
  if (doc.time?.tex) checkTex(doc.time.tex, "time.tex", issues);
  for (const [id, q] of Object.entries(doc.plots ?? {})) symbols(q.y, `plots.${id}.y`);
  if (doc.units) {
    // Whatever has a unit in the document says it as `unit`, or behind a stroke in a text
    const written = new Set([...JSON.stringify({ ...doc, units: undefined }).matchAll(/"[a-zA-Z]*[uU]nit":"([^"]+)"|\|([^|{}"]+)\}/g)].map((m) => unitText(m[1] ?? m[2])));
    checkUnits(doc, issues, (u) => written.has(unitText(u)), () => Object.entries(doc.vars ?? {}).filter(([, v]) => typeof v === "object" && isGap(String(v.expr), v.unit, known) === true).map(([n]) => n));
  }
  const keys = Object.entries(nodes).flatMap(([id, n]) => (n.key ? [{ id, paint: gradientOf((n.map as MapName | undefined) ?? "thermal"), ends: (n.key as Text[]).map((k, i) => words(k, `nodes.${id}.key.${i}`)) }] : []))
    // Parts that share their colours and words share one key
    .filter((k, i, all) => all.findIndex((o) => o.paint === k.paint && String(nodes[o.id].key) === String(nodes[k.id].key)) === i);
  const legend = compileLegend(flat, program, scene, issues);
  const seen = new Set<string>();
  // The length of the run may follow the settings, and each beat has its own
  const run = new Sim(program, 2);
  const lasts = (values: Readonly<Record<string, number>> | undefined) => {
    for (const n in values) run.set(n, values[n]);
    return issues.some((i) => i.level === "error") ? Infinity : run.duration;
  };
  const fits = (set: Readonly<Record<string, number>> | undefined, path: string) => {
    for (const [k, v] of Object.entries(set ?? {})) {
      const p = doc.params?.[k];
      if (!p) {
        const near = nearest(k, Object.keys(doc.params ?? {}));
        err(`${path}.${k}`, `"${k}" is not a parameter`, near && `Did you mean "${near}"?`);
      } else if (p.options ? !p.options.some((o) => o.value === v) : v < (p.min ?? -Infinity) || v > (p.max ?? Infinity)) err(`${path}.${k}`, p.options ? `${v} is not one of the options` : `${v} is outside ${p.min} to ${p.max}`);
    }
  };
  fits(doc.pin?.set, "pin.set");
  const say = (doc.story ?? []).map((beat, i) => {
    const path = `story.${i}`;
    if (seen.has(beat.id)) err(`${path}.id`, `There are two beats with the id "${beat.id}"`);
    seen.add(beat.id);
    fits(beat.set, `${path}.set`);
    fits(beat.ask?.set, `${path}.ask.set`);
    fits(beat.pin?.set, `${path}.pin.set`);
    for (const id of beat.focus ?? []) {
      if (nodes[id]) continue;
      const near = nearest(id, nodeIds);
      err(`${path}.focus`, `There is no node "${id}"`, near && `Did you mean "${near}"?`);
    }
    if (beat.look !== undefined) checkBeatLook(beat.look, `${path}.look`, links, doc, issues);
    const at = beat.view?.at;
    if (at !== undefined && !nodes[at]) {
      const near = nearest(at, nodeIds);
      err(`${path}.view.at`, `There is no node "${at}"`, near && `Did you mean "${near}"?`);
    }
    if ((beat.at !== undefined || beat.until !== undefined) && !doc.time) err(`${path}.at`, "There is no time in this document");
    if (doc.time) {
      const long = lasts(beat.set);
      for (const k of ["at", "until"] as const) if (beat[k] !== undefined && (beat[k]! < 0 || beat[k]! > long * (1 + 1e-9))) err(`${path}.${k}`, `${beat[k]} is outside the run of ${+long.toPrecision(5)}${typeof doc.time.duration === "string" ? " with the settings of this beat" : ""}`);
    }
    if (beat.until !== undefined && beat.at !== undefined && beat.until < beat.at) err(`${path}.until`, "Cannot come before `at`", "The same moment as `at` makes a still beat");
    const still = !doc.time || isStill(beat);
    const guess = beat.ask && compileGuess(beat, `${path}.ask`, { doc: flat, program, scene, plots, still, out: issues, words: (x, at, own, units) => wordsIn(own, (n) => (units.has(n) ? { name: n, kind: "var", unit: units.get(n) } : known(n)))(x, at) });
    return { beat, words: words(beat.say, `${path}.say`), ask: compileAsk(beat, `${path}.ask`, !still, words, issues, guess), show: compileShow(doc, readouts, i, `${path}.show`, issues) };
  });
  for (const [i, c] of (doc.checks ?? []).entries()) for (const k in c.with) if (!doc.params?.[k]) err(`checks.${i}.with.${k}`, `"${k}" is not a parameter`);
  const many = (spec: Beat["ensemble"], path: string) => compileEnsemble(spec, path, doc, program, scene, issues);
  const ensembles = doc.ensemble || doc.story?.some((b) => b.ensemble) ? { doc: many(doc.ensemble, "ensemble"), beats: (doc.story ?? []).map((b, i) => many(b.ensemble, `story.${i}.ensemble`)) } : undefined;
  // What a part is given is tested where it is given, also when nothing in the part reads it
  for (const g of given) {
    const own = scene.byId.get(g.node);
    const bad: Issue[] = [];
    if (own) {
      const scope = new Scope(own.scope, true);
      for (const n of innerOf(flat)?.keys() ?? []) scope.add(n);
      tryCompile(g.src, scope, g.path, bad);
    }
    if (!bad.length) continue;
    for (let k = issues.length - 1; k >= 0; k--) if (issues[k].path.startsWith(`nodes.${g.node}`) && bad.some((i) => i.message === issues[k].message)) issues.splice(k, 1);
    issues.push(...bad);
  }
  return { doc, flat, trace, given, program, scene, plots, readouts, log, say, about, equations, links, legend, keys, ensembles, issues: flat === doc ? issues : once(issues.map(trace)) };
}
export const compiled = (b: ReturnType<typeof compileBlock>): b is Block => "program" in b && !b.issues.some((i) => i.level === "error");

export const inLocale = (w: Words, locale: string): Part[] => w[""] ?? w[locale] ?? w[locale.split("-")[0]] ?? w.en ?? Object.values(w)[0] ?? [];
