/**
 * What an agent sees and does. A block tells about itself in words and numbers, answers "what
 * if" from its own equations, points at its parts, and takes edits that are checked first.
 */
import { infoOf, inLocale, type Block } from "./block.ts";
import { compile, ExprError, Scope } from "./expr.ts";
import { READS } from "./field.ts";
import { describeLinks } from "./links.ts";
import { scaleOf } from "./measure.ts";
import { Sim, varOf } from "./model.ts";
import type { Patch } from "./patch.ts";
import { stems } from "./registry.ts";
import type { Stem } from "./stem.ts";
import { wayOf } from "./guess.ts";
import { askLine } from "./story.ts";
import { pick, plain, sourceOf, unitText } from "./text.ts";
import { describeTrials } from "./trials.ts";
import { darkOf, lightOf } from "./style.ts";
import type { Issue } from "./types.ts";

const line = (i: Issue) => `${i.level} at ${i.path || "the document"}: ${i.message}${i.hint ? `. ${i.hint}` : ""}`;
const num = (v: number) => (Number.isFinite(v) ? String(+v.toPrecision(5)) : "not a number");

/** The document in words: what it is, what can change, what is in the picture. */
export function describe(b: Block, locale = "en"): string {
  const { doc } = b;
  const out: string[] = [`# ${pick(doc.title, locale)} (${doc.id})`, pick(doc.about, locale)];
  const list = (head: string, rows: string[]) => rows.length && out.push("", `${head}:`, ...rows.map((r) => `- ${r}`));
  const say = (x: { label?: unknown; about?: unknown } | undefined) => [pick(x?.label as string, locale), pick(x?.about as string, locale)].filter(Boolean).join(". ");
  list("Parameters", Object.entries(doc.params ?? {}).map(([n, p]) => `${n} = ${p.value}${p.unit ? " " + p.unit : ""}${p.options ? ` one of ${p.options.map((o) => `${o.value} (${pick(o.label, locale)})`).join(", ")}` : p.hidden ? " fixed" : ` from ${p.min} to ${p.max}`}. ${say(p)}`));
  list("Follow from equations over time", Object.entries(doc.states ?? {}).map(([n, s]) => `d(${n})/dt = ${s.rate}, starts at ${s.init}${s.unit ? `, in ${s.unit}` : ""}. ${say(s)}`));
  list("Lists, worked out once for each setting", Object.entries(doc.lists ?? {}).map(([n, l]) => `${n}[${l.index ?? "i"}] = ${l.expr} for ${l.index ?? "i"} from 0 to ${l.count - 1}${l.unit ? `, in ${l.unit}` : ""}. ${say(l)}`));
  list("Fields along a line", Object.entries(doc.fields ?? {}).map(([n, f]) => `${n}, ${f.kind} over ${Object.entries(f.over).map(([x, [a, z]]) => `${x} from ${a} to ${z}`)}${f.unit ? `, in ${f.unit}` : ""}, read as ${READS[f.kind].map((r) => `${n}${r.end}(x)`).join(", ")}. ${say(f)}`));
  list("Formulas", Object.entries(doc.vars ?? {}).map(([n, v]) => `${n} = ${varOf(v).expr}${varOf(v).unit ? ` in ${varOf(v).unit}` : ""}. ${say(varOf(v))}`));
  if (doc.time) out.push("", `Time runs from 0 to ${doc.time.duration} ${doc.time.unit ?? "s"}.`);
  const scale = scaleOf(doc);
  if (scale) out.push("", `Scene scale: 1 scene unit = ${num(scale.per)} ${scale.unit} in the ${scale.plane} plane${scale.at ? ` at ${num(scale.at)}` : ""}. Ruler and protractor are available.`);
  list("Its own parts, used below like types", Object.entries(doc.parts ?? {}).map(([n, p]) => {
    const inputs = Object.entries(p.inputs ?? {}).map(([k, x]) => (typeof x === "number" ? `${k} = ${x}` : `${k}${x.value === undefined ? " (needed)" : ` = ${JSON.stringify(x.value)}`}${x.unit ? ` ${x.unit}` : ""}${x.kind && x.kind !== "number" ? `, ${x.kind}` : ""}`));
    return `${n}(${inputs.join("; ")}) is made of ${Object.keys(p.nodes).join(", ")}${p.ports ? `, with ports ${Object.keys(p.ports).join(", ")}` : ""}. ${pick(p.about, locale)}`.trim();
  }));
  list("Its own styles", Object.entries(doc.styles ?? {}).map(([n, { about, ...x }]) => `${n}: ${JSON.stringify(x)}${about ? `. ${pick(about as string, locale)}` : ""}`));
  list("Its own colours", [...Object.entries(doc.tones ?? {}).map(([n, x]) => `tone ${n}: ${lightOf(x)} on light, ${darkOf(x)} on dark${typeof x === "object" && x.about ? `. ${pick(x.about, locale)}` : ""}`), ...Object.entries(doc.maps ?? {}).map(([n, x]) => `map ${n}: ${JSON.stringify(x)}`)]);
  list("Parts in the scene", Object.entries(doc.nodes).map(([id, n]) => `${id} (${n.type}${n.in ? ` in ${n.in}` : ""}) ${pick(n.about, locale)}`.trim()));
  list("Legend under the picture", b.legend.map((r) => `${pick(r.label, locale)}${r.node ? ` (${r.node})` : ""}${r.unit ? `, in ${r.unit}` : ""}`));
  list("Probes that read a value", b.scene.nodes.flatMap((n) => (n.vocab?.reads?.(n) ?? []).map((r) => `${n.id} reads ${r.src}${r.unit ? `, in ${r.unit}` : ""}. ${pick(n.raw.label as string, locale)}`.trim())));
  list("Plots", Object.entries(doc.plots ?? {}).map(([id, p]) => `${id}: ${p.y.map((y) => (typeof y === "string" ? y : y.expr)).join(", ")} over ${Object.keys(p.over ?? { t: 0 })[0]}. ${pick(p.title, locale)}`));
  list("Trials log columns", (b.log ?? []).map((c) => `${c.src}${c.unit ? ` in ${c.unit}` : ""}${c.label ? ` (${pick(c.label, locale)})` : ""}`));
  list("Links between equations, scene and plots", describeLinks(b.links, b.plots, locale));
  list("Story", b.say.map(({ beat, words }, i) => `${beat.id}: ${pick(beat.title, locale)}. ${inLocale(words, locale).map(sourceOf).join("")}${beat.ask ? ` Asks first: ${pick(beat.ask.question, locale)} ${beat.ask.options ? beat.ask.options.map((o) => `"${pick(o.text, locale)}"${o.right ? " (right)" : ""}`).join(", ") : wayOf(b, i, locale)}` : ""}`));
  return out.join("\n");
}

/** Where the reader is now, with the numbers of this moment. */
export function moment(s: Stem): string {
  const { block: b, snap, locale } = s;
  s.sim.at(s.t);
  const { doc } = b;
  const row = (n: string) => {
    const i = infoOf(doc, n);
    const label = pick(i?.label, locale);
    return `${n} = ${num(s.sim.get(n))}${i?.unit ? " " + i.unit : ""}${label ? ` (${label})` : ""}`;
  };
  const out = [`The reader looks at "${pick(doc.title, locale)}" at ${s.cite()}, ${snap.playing ? "playing" : "paused"}, in the ${snap.mode} view${snap.face ? `, straight from the ${snap.face}` : ""}.`];
  const units = Object.entries(snap.units);
  if (units.length) out.push(`The reader has the values shown in other units: ${units.map(([u, to]) => `${u} as ${unitText(to)}`).join(", ")}. The numbers below are in the units of the document, but for the words of the story.`);
  const beat = b.say.find((x) => x.beat.id === snap.beat);
  if (beat) out.push(`Story beat "${pick(beat.beat.title, locale)}": ${plain(inLocale(beat.words, locale), s.env, locale)}`);
  const ask = askLine(s);
  if (ask) out.push(ask);
  if (snap.selected) {
    const n = doc.nodes[snap.selected];
    out.push(`Selected part: ${snap.selected} (${n.type}). ${pick(n.about, locale)} Definition: ${JSON.stringify(n)}`);
    if (doc.parts && Object.hasOwn(doc.parts, n.type)) out.push(`It is one of the parts "${n.type}" of this document: ${JSON.stringify(doc.parts[n.type])}`);
  }
  const active = s.linked;
  if (active) {
    const name = active.term?.label ? ` (${pick(active.term.label, locale)})` : "";
    out.push(`Highlighted link: ${active.target.kind} ${active.target.id}${name}${active.nodes.size ? `; scene: ${[...active.nodes].join(", ")}` : ""}${active.terms.size ? `; terms: ${[...active.terms].join(", ")}` : ""}${active.series.size ? `; plots: ${[...active.series].join(", ")}` : ""}.`);
  }
  out.push(...(s.duration ? [`t = ${num(s.t)} ${doc.time?.unit ?? "s"}`] : []), ...[...Object.keys(doc.params ?? {}), ...Object.keys(doc.states ?? {}), ...Object.keys(doc.vars ?? {})].map(row));
  const { pinned } = s;
  if (pinned) {
    const e = pinned.at(s.t);
    const of = (n: string) => {
      const i = b.program.scope.find(n);
      return i === undefined ? NaN : e[i];
    };
    const set = Object.keys(doc.params ?? {}).filter((n) => pinned.of.params[n] !== snap.params[n]);
    const went = [...Object.keys(doc.states ?? {}), ...Object.keys(doc.vars ?? {})].filter((n) => num(of(n)) !== num(s.sim.get(n)));
    const both = (n: string) => `${n} = ${num(of(n))} there, ${num(s.sim.get(n))} now${infoOf(doc, n)?.unit ? `, in ${infoOf(doc, n)!.unit}` : ""}`;
    out.push(`${pinned.of.by === "reader" ? "The reader has pinned a setting" : "The document has pinned a setting"}${pinned.of.label ? ` called "${pick(pinned.of.label, locale)}"` : ""}, to compare it with the one of now${pinned.crowded || pinned.of.scene === false ? ". It is shown in the charts and beside the values only" : ""}. ${set.length || went.length ? `At this time: ${[...set, ...went].map(both).join("; ")}.` : "Both are the same so far."}`);
  }
  const many = s.ensemble;
  if (many) out.push(`The document runs the model ${many.of.runs} more times with other values of ${many.of.vary.map((v) => v.name).join(", ")}${many.of.label ? `, called "${pick(many.of.label, locale)}"` : ""}. They are pale in the ${many.of.nodes.length ? "scene and the charts over time" : "charts over time"}.`);
  const logged = describeTrials(b, s.snap.trials, locale, !!s.asking);
  if (logged) out.push(logged);
  if (snap.measure) out.push(`The reader has the ${snap.measure} measuring tool out on the scene.`);
  const read = b.scene.nodes.flatMap((n) => (n.vocab?.reads?.(n) ?? []).map((r) => ({ ...r, id: n.id })));
  for (const r of read) {
    const v = r.secret && s.asking ? "hidden until the reader has answered" : `${num(compile(r.src, new Scope(b.program.scope, true)).f(s.sim.e))}${r.unit ? ` ${r.unit}` : ""}`;
    out.push(`Probe ${r.id}: ${r.src} = ${v}`);
  }
  return out.join("\n");
}

export type Question = { exprs: string[]; set?: Record<string, number>; t?: number; over?: { name: string; from: number; to: number; steps?: number } };
/** Works out formulas of the model for any setting, without touching what the reader sees. */
export function compute(s: Stem, q: Question): { columns: string[]; rows: number[][]; units: (string | undefined)[] } {
  const { program: p, doc } = s.block;
  // Names inside a question are the names of the model, nothing is declared
  if (q.exprs.length > 64) throw new ExprError("Ask for at most 64 formulas at once", 0);
  const scope = new Scope(p.scope, true);
  const fs = q.exprs.map((e) => compile(e, scope).f);
  const sim = new Sim(p);
  for (const [n, v] of Object.entries({ ...s.snap.params, ...q.set })) sim.set(n, v);
  const at = q.t ?? s.t;
  const rows: number[][] = [];
  if (q.over) {
    const { name, from, to } = q.over;
    if (name !== "t" && !doc.params?.[name]) throw new ExprError(`"${name}" is not a parameter or t`, 0);
    const n = Math.max(1, Math.min(200, Math.round(q.over.steps ?? 10)));
    for (let i = 0; i <= n; i++) {
      const v = from + ((to - from) * i) / n;
      if (name !== "t") sim.set(name, v);
      const e = sim.at(name === "t" ? v : at);
      rows.push([v, ...fs.map((f) => f(e))]);
    }
  } else {
    const e = sim.at(at);
    rows.push(fs.map((f) => f(e)));
  }
  return { columns: [...(q.over ? [q.over.name] : []), ...q.exprs], rows, units: [...(q.over ? [infoOf(doc, q.over.name)?.unit] : []), ...q.exprs.map((e) => infoOf(doc, e)?.unit)] };
}

export type StemTool = { name: string; description: string; inputSchema: Record<string, unknown>; execute: (args: Record<string, unknown>) => Promise<string> };
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const BLOCK = { type: "string", description: "Id of the block. Not needed when the page has one" };
const NUMBERS = { type: "object", additionalProperties: { type: "number" } };

/** Tools for a model, in the shape that AI SDK, MCP and WebMCP share. */
export function stemTools(source: () => readonly Stem[] = stems): StemTool[] {
  const find = (id: unknown): Stem => {
    const all = source();
    const s = id === undefined ? (all.length === 1 ? all[0] : (all.find((x) => x.visible) ?? all[0])) : all.find((x) => x.id === id);
    if (!s) throw new Error(all.length ? `There is no block "${String(id)}". On the page: ${all.map((x) => x.id).join(", ")}` : "There is no block on the page");
    return s;
  };
  const guard = (f: (a: Record<string, unknown>) => string | Promise<string>) => async (a: Record<string, unknown>) => {
    try {
      return await f(a ?? {});
    } catch (e) {
      return `Failed: ${(e as Error).message}${e instanceof ExprError && e.hint ? `. ${e.hint}` : ""}`;
    }
  };
  return [
    {
      name: "stem_read",
      description: "Reads an interactive physics block on the page. what: moment (what the reader sees now, with all values), model (parameters, equations, parts and story in words), document (its JSON, before an edit). To point the reader at a moment or a part, link to its address in your answer: [words](stem:block-id?t=2.4&k=300&sel=part-id).",
      inputSchema: obj({ block: BLOCK, what: { type: "string", enum: ["moment", "model", "document"] } }, ["what"]),
      execute: guard((a) => {
        const s = find(a.block);
        return a.what === "document" ? JSON.stringify(s.block.doc) : a.what === "model" ? describe(s.block, s.locale) : `${moment(s)}${source().length > 1 ? `\nOther blocks on the page: ${source().filter((x) => x !== s).map((x) => x.id).join(", ")}` : ""}`;
      }),
    },
    {
      name: "stem_control",
      description: "Shows the reader something: moves parameters, goes to a time, plays, changes the view, takes the model apart, points at parts, opens a story beat, answers its question when the reader wants you to, or pins a setting to compare another one with. Everything glides there while the reader watches.",
      inputSchema: obj({
        block: BLOCK, set: { ...NUMBERS, description: "Parameters and their new values" }, t: { type: "number", description: "Time to go to" }, play: { type: "boolean" }, until: { type: "number", description: "Plays to this time and stops" }, speed: { type: "number", description: "0.25 is slow motion" },
        view: { type: "string", enum: ["2d", "iso", "3d"] }, from: { type: "string", enum: ["front", "top", "side", "own"], description: "Looks at a 3D scene straight from one side, without perspective. own goes back to the view of the author" }, explode: { type: "number", description: "0 assembled, 1 apart" }, focus: { type: "array", items: { type: "string" }, description: "Parts that stay bright. An empty list shows all" }, select: { type: "string", description: "Part to mark" }, beat: { type: "string", description: "Story beat to open" }, pin: { ...NUMBERS, description: "Holds a setting fast beside the live one: pale in the scene, dashed in the charts, as a difference beside each value. {} pins what the reader sees now, before `set` moves on; names change it first, as in {\"w\": 0.4}. Then `set` the other one" }, unpin: { type: "boolean", description: "Lets the pinned setting go" },
        answer: obj({ option: { type: "number", description: "An option, counted from 0" }, sketch: { type: "array", items: { type: "array", items: { type: "number" } }, description: "A curve to draw, as [[t, value], ...]" }, place: { type: "array", items: { type: "number" }, description: "Where to put the mark, as [x, y, z]" }, skip: { type: "boolean", description: "Shows the answer without one" } }), reset: { type: "boolean" },
      }),
      execute: guard((a) => {
        const s = find(a.block);
        const unknown = [...Object.keys({ ...(a.set as object), ...(a.pin as object) }).filter((n) => !s.block.doc.params?.[n]).map((n) => `parameter ${n}`), ...((a.focus ?? []) as string[]).concat((a.select as string) ?? []).filter((n) => !s.block.flat.nodes[n]).map((n) => `part ${n}`)];
        if (unknown.length) return `Failed: there is no ${unknown.join(", ")}. Parameters: ${Object.keys(s.block.doc.params ?? {}).join(", ")}. Parts: ${Object.keys(s.block.doc.nodes).join(", ")}`;
        if (a.reset) s.reset();
        if (a.beat !== undefined) {
          if (!s.beats.some((b) => b.id === a.beat)) return `Failed: beats are ${s.beats.map((b) => b.id).join(", ")}`;
          s.goto(a.beat as string);
        }
        if (a.unpin) s.unpin();
        if (a.pin) s.pin(a.pin as Record<string, number>);
        if (a.answer) {
          const { option, sketch, place, skip } = a.answer as { option?: number; sketch?: [number, number][]; place?: [number, number, number]; skip?: boolean };
          if (!s.asking) return "Failed: no question waits. Open its beat first";
          if (!s.answer(skip ? "skipped" : sketch ? { sketch } : place ? { place } : (option ?? -1))) return `Failed: this is no answer to the question. ${askLine(s)}`;
          return `Done. ${askLine(s)}`;
        }
        if (a.set) s.set(a.set as Record<string, number>, 700);
        if (a.view) s.look(a.view as "2d");
        if (a.from) s.from(a.from === "own" ? null : (a.from as "top"));
        if (a.explode !== undefined) s.explode(a.explode as number);
        if (a.focus) s.focus(a.focus as string[]);
        if (a.select !== undefined) s.select(a.select as string);
        if (a.speed !== undefined) s.setSpeed(Math.min(4, Math.max(0.05, a.speed as number)));
        if (a.t !== undefined) {
          s.pause();
          s.seek(a.t as number);
        }
        if (a.play || a.until !== undefined) s.play(a.until as number | undefined);
        else if (a.play === false) s.pause();
        return `Done. The reader is on the way to ${s.cite()}`;
      }),
    },
    {
      name: "stem_compute",
      description: "Works out formulas from the model of the block, for any parameters and any time, without changing what the reader sees. Use it for every number in an answer. `over` gives a table over t or over a parameter.",
      inputSchema: obj({
        block: BLOCK, exprs: { type: "array", items: { type: "string" }, minItems: 1, description: 'Names or formulas of the model, as in "x1" or "m*v^2/2"' }, set: { ...NUMBERS, description: "Parameters for this question only" }, t: { type: "number", description: "The moment the reader is at, by default" },
        over: obj({ name: { type: "string" }, from: { type: "number" }, to: { type: "number" }, steps: { type: "number" } }, ["name", "from", "to"]),
      }, ["exprs"]),
      execute: guard((a) => {
        const r = compute(find(a.block), a as unknown as Question);
        const head = r.columns.map((c, i) => (r.units[i] ? `${c} [${r.units[i]}]` : c)).join(" | ");
        return [head, ...r.rows.map((x) => x.map(num).join(" | "))].join("\n");
      }),
    },
    {
      name: "stem_patch",
      description: "Edits the block with a JSON Merge Patch: only what changes, null deletes, story beats go by id ({\"story\":{\"beat-id\":{...}}}), other lists by position. Names, units and physics are checked first; with an error nothing changes. The reader sees the old scene turn into the new one. Read the document before the first edit. undo takes back the last edit.",
      inputSchema: obj({ block: BLOCK, patch: { type: "object" }, undo: { type: "boolean" } }),
      execute: guard(async (a) => {
        const s = find(a.block);
        if (a.undo) return s.undo() ? "Undone" : "There is nothing to undo";
        if (typeof a.patch !== "object" || !a.patch) return "Failed: give a patch";
        const e = await s.patchChecked(a.patch as Patch);
        if (!e.ok) return `Nothing changed. Fix these first:\n${e.issues.map(line).join("\n")}`;
        const warn = e.issues.filter((i) => i.level === "warning");
        return `Done.${warn.length ? `\n${warn.map(line).join("\n")}` : ""}`;
      }),
    },
  ];
}

/** Gives the tools to the agent of the browser through WebMCP, where there is one. */
export function registerStemTools(tools = stemTools()): () => void {
  type Ctx = { registerTool?: (t: unknown, o?: { signal: AbortSignal }) => unknown };
  // The draft moved: window.toolManager is the newest name, the others are in older browsers
  const g = globalThis as unknown as { toolManager?: Ctx; document?: { modelContext?: Ctx }; navigator?: { modelContext?: Ctx } };
  const ctx = g.toolManager ?? g.document?.modelContext ?? g.navigator?.modelContext;
  if (!ctx?.registerTool) return () => {};
  const stop = new AbortController();
  for (const t of tools) void Promise.resolve(ctx.registerTool({ ...t, execute: async (a: Record<string, unknown>) => ({ content: [{ type: "text", text: await t.execute(a) }] }) }, { signal: stop.signal })).catch((e: unknown) => console.warn(`stemblocks: ${t.name} was not registered`, e));
  return () => stop.abort();
}
export { check, checkAsync, type Report } from "./check.ts";
export { describeLinks } from "./links.ts";
