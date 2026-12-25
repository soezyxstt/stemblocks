/**
 * The checker: names, units, numbers, physics and composition. It answers what an author who
 * cannot see the picture needs to know: is it right for every setting, and can it be read?
 */
import { checkGuesses, guessUnits } from "./guess.ts";
import { compileBlock, compiled, type Block, type Words } from "./block.ts";
import { cameraOf, poseOf, project, type Camera } from "./camera.ts";
import { arrange } from "./dodge.ts";
import { CONSTANTS, copyEnv, ExprError, finish, parse, rand } from "./expr.ts";
import { aspectOf } from "./layout.ts";
import { checkEquationSums, checkEquationUnits } from "./links.ts";
import { light } from "./look.ts";
import type { Solved } from "./field.ts";
import { Sim, reuseSolutions, snapped, tryCompile, varOf } from "./model.ts";
import { samplePlot } from "./plot.ts";
import { boxOf, framesOf, frameSteps, wordBox } from "./frame.ts";
import { pick as pointed, SceneRunner, type Item, type LabelItem, type MeshItem } from "./scene.ts";
import { sayIssues } from "./saycheck.ts";
import { unseen } from "./sight.ts";
import { MAPS, NODES, TONES } from "./spec.ts";
import { cutIssues } from "./cuttab.ts";
import { ensembleIssues } from "./ensemblecheck.ts";
import { lensIssues } from "./loupecheck.ts";
import { measureIssues } from "./measure.ts";
import { tipIssues } from "./tip.ts";
import { pick, undrawn } from "./text.ts";
import { innerOf, once as dedupe } from "./parts.ts";
import { faint } from "./style.ts";
import type { Issue, Mode, StemDoc, Text } from "./types.ts";
import { dimName, infer, ONE, parseUnit, sameDim, UnitError, type Known } from "./units.ts";

export type Report = { ok: boolean; issues: Issue[]; /** Physics that was tested */ laws: { about: string; settings: number; worst: number }[] };

export function check(input: unknown): Report {
  const report = finish(review(input, true));
  if (input && typeof input === "object") reports.set(input as StemDoc, report);
  return report;
}

function* review(input: unknown, full: boolean, block?: Block): Generator<void, Report> {
  try {
    return yield* inspect(input, full, block);
  } catch (e) {
    if (!(e instanceof ExprError)) throw e;
    return { ok: false, issues: [{ level: "error", path: "", message: e.message }], laws: [] };
  }
}

/** Yield between small batches of solver steps, samples and drawings. */
export async function checkAsync(input: unknown): Promise<Report> {
  const report = await sliced(review(input, true));
  if (input && typeof input === "object") reports.set(input as StemDoc, report);
  return report;
}

async function sliced(steps: Generator<void, Report>): Promise<Report> {
  let start = performance.now();
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
    if (performance.now() - start >= 5) {
      await new Promise<void>((done) => setTimeout(done, 0));
      start = performance.now();
    }
  }
}

function* inspect(input: unknown, full: boolean, block?: Block): Generator<void, Report> {
  const b = block ?? compileBlock(input as StemDoc);
  yield;
  if (!compiled(b)) return { ok: false, issues: b.issues, laws: [] };
  const issues = [...b.issues];
  units(b, issues);
  yield;
  yield* frameSteps(b);
  const laws = full ? yield* physics(b, issues) : [];
  yield* checkGuesses(b, issues);
  yield* composition(b, issues);
  // What does not hold is mended first
  if (full && !issues.some((i) => i.level === "error")) yield* unseen(b, settings(b.doc, 4), issues);
  yield* lensIssues(b, issues);
  yield* ensembleIssues(b, issues);
  yield* sayIssues(b, issues);
  issues.push(...tipIssues(b), ...cutIssues(b), ...measureIssues(b.doc));
  drawing(b.flat, issues);
  if (b.flat !== b.doc || b.doc.tones) idle(b.doc, issues);
  issues.push(...faint(b.doc));
  letters(b.doc, "", issues);
  for (const [name, { table }] of Object.entries(b.doc.fns ?? {})) {
    const at = b.program.scope.fns.get(name)?.missed?.at;
    if (table && at !== undefined && !Number.isNaN(at)) issues.push({ level: "error", path: `fns.${name}`, message: `"${name}" knows ${table.x[0]} to ${table.x.at(-1)} ${table.input}, and it is asked for ${+at.toPrecision(5)}`, hint: "Narrow the sliders, or keep its argument in range with clamp()" });
  }
  // Findings about the flat document go back to what the author wrote
  const once = dedupe(b.flat === b.doc ? issues : issues.map((i) => (i.path.startsWith("nodes.") ? b.trace(i) : i)));
  return { ok: !once.some((i) => i.level === "error"), issues: once, laws };
}

// ------------------------------------------------------------------ units

function units(b: Block, out: Issue[]) {
  const { doc } = b;
  const inner = innerOf(b.flat);
  const table = new Map<string, Known>();
  const say = (path: string, message: string, hint?: string) => out.push({ level: "error", path, message, hint });
  const declare = (name: string, unit: string | undefined, path: string) => {
    if (unit === undefined) return void table.set(name, null);
    const u = parseUnit(unit);
    if (!u) say(`${path}.unit`, `The unit "${unit}" is not known`, "Write it like N/m, kg*m^2, W/(m^2*K), or leave it out");
    table.set(name, u ? { d: u.d, f: u.f } : null);
  };
  declare("t", doc.time?.unit ?? "s", "time");
  for (const [n, p] of Object.entries(doc.params ?? {})) declare(n, p.unit, `params.${n}`);
  for (const [n, s] of Object.entries(doc.states ?? {})) declare(n, s.unit, `states.${n}`);
  for (const [n, l] of Object.entries(doc.lists ?? {})) declare(n, l.unit, `lists.${n}`);
  for (const [n, f] of Object.entries(doc.fields ?? {})) declare(n, f.unit, `fields.${n}`);
  for (const [n, v] of Object.entries(doc.vars ?? {})) if (varOf(v).unit !== undefined) declare(n, varOf(v).unit, `vars.${n}`);
  for (const [part, p] of Object.entries(doc.parts ?? {})) for (const kind of ["inputs", "vars"] as const) for (const [n, x] of Object.entries(p[kind] ?? {})) {
    if (typeof x === "object" && x.unit !== undefined && !parseUnit(x.unit)) say(`parts.${part}.${kind}.${n}.unit`, `The unit "${x.unit}" is not known`, "Write it like N/m, kg*m^2, W/(m^2*K), or leave it out");
  }
  let calls = 0;
  const fn = (name: string) => {
    if (++calls > 50000) throw new ExprError("Unit checks exceed the work limit", 0);
    const d = doc.fns?.[name];
    // A field gives its own unit; its slope and its parts take any
    const r = !d && b.program.scope.fns.get(name);
    if (r) return { args: r.args, ast: { k: "sym" as const, name: Object.hasOwn(doc.fields ?? {}, name) ? name : "none", pos: 0 } };
    const f = b.program.scope.fns.get(name);
    return d && f ? { args: d.args, ast: f.ast, table: d.table } : undefined;
  };
  const busy = new Set<string>();
  // A variable without a unit gets the one that follows from its formula
  const sym = (name: string): Known | undefined => {
    if (table.has(name)) return table.get(name);
    const v = doc.vars?.[name];
    const q = v === undefined ? inner?.get(name) : undefined;
    if (q?.unit !== undefined) return void declare(name, q.unit, ""), table.get(name);
    if ((v === undefined && !q) || busy.has(name)) return undefined;
    busy.add(name);
    let k: Known = null;
    try {
      k = infer(parse(q ? q.src : varOf(v!).expr), sym, fn);
    } catch (e) {
      if (!(e instanceof UnitError)) throw e;
    }
    busy.delete(name);
    // A bare number has no unit of its own; whoever uses it decides
    table.set(name, k && !k.lit ? { d: k.d, f: k.f } : null);
    return table.get(name);
  };
  const test = (src: string | number, want: Known | undefined, path: string, what: string) => {
    try {
      const k = infer(parse(src), sym, fn);
      if (!want || !k || k.lit) return;
      if (!sameDim(k.d, want.d)) say(path, `${what} is in ${dimName(want.d)}, but the formula gives ${dimName(k.d)}`);
      // Turns become radians with tau, which is not told apart from the tau of a law
      else if (k.f !== null && want.f !== null && ![1, Math.PI * 2, 0.5 / Math.PI].some((x) => Math.abs(k.f! / want.f! / x - 1) < 1e-6)) say(path, `The formula is off by a factor of ${+(k.f / want.f).toPrecision(4)}: its units are scaled differently`, "Convert in the formula");
    } catch (e) {
      if (!(e instanceof UnitError)) throw e;
      say(path, e.message);
    }
  };
  for (const [n, v] of Object.entries(doc.vars ?? {})) test(varOf(v).expr, varOf(v).unit === undefined ? undefined : table.get(n), typeof v === "object" ? `vars.${n}.expr` : `vars.${n}`, `"${n}"`);
  for (const g of b.given) {
    const u = g.unit === undefined ? null : parseUnit(g.unit);
    // The number of a copy has no unit, but 0.2*i may well be metres
    const names = String(g.src).match(/(?<![\w.])[A-Za-z_]\w*(?!\s*\(|\w)/g) ?? [];
    if (u && names.every((n) => table.has(n) || doc.vars?.[n] !== undefined || inner?.has(n) || n in CONSTANTS)) test(g.src, { d: u.d, f: u.f }, g.path, `"${g.name}"`);
  }
  const t = table.get("t")!;
  for (const [n, l] of Object.entries(doc.lists ?? {})) test(l.expr, table.get(n), `lists.${n}.expr`, `"${n}"`);
  if (doc.time) {
    test(doc.time.duration, t, "time.duration", "The length of the run");
    (doc.time.moments ?? []).forEach((m, i) => test(m.at, t, `time.moments.${i}.at`, "The time of the moment"));
  }
  for (const [n, s] of Object.entries(doc.states ?? {})) {
    const k = table.get(n);
    test(s.init, k, `states.${n}.init`, `"${n}"`);
    test(s.rate, k && t && { d: k.d.map((x, i) => x - t.d[i]), f: k.f === null || t.f === null ? null : k.f / t.f }, `states.${n}.rate`, `The rate of "${n}"`);
  }
  for (const [i, c] of (doc.checks ?? []).entries()) {
    const src = c.equals === undefined ? c.expr : `(${c.expr}) - (${c.equals})`;
    test(src, undefined, `checks.${i}`, "The check");
  }
  for (const [i, r] of (doc.readouts ?? []).entries()) {
    if (typeof r === "string" || r.unit === undefined) continue;
    const u = parseUnit(r.unit);
    if (!u) say(`readouts.${i}.unit`, `The unit "${r.unit}" is not known`);
    else test(r.expr, { d: u.d, f: u.f }, `readouts.${i}`, "The readout");
  }
  for (const [i, r] of (doc.log ?? []).entries()) {
    if (typeof r === "string" || r.unit === undefined) continue;
    const u = parseUnit(r.unit);
    if (!u) say(`log.${i}.unit`, `The unit "${r.unit}" is not known`);
    else test(r.expr, { d: u.d, f: u.f }, `log.${i}`, "The log column");
  }
  checkEquationUnits(b.equations, sym, fn, say);

  // A value worked out inside a text prints as a bare number, though its formula has a unit
  const units = [...Object.values(doc.params ?? {}), ...Object.values(doc.states ?? {}), ...Object.values(doc.vars ?? {}).map(varOf)].flatMap((x) => (x.unit ? [x.unit] : []));
  const bare = (words: Words | undefined, path: string) => {
    for (const parts of Object.values(words ?? {})) {
      const found: { src: string; k: NonNullable<Known> }[] = [];
      /** Units that the author wrote behind a value. "3 times a second instead of 2" says it once for both */
      const told: Known[] = [];
      parts.forEach((p, i) => {
        if (p.t !== "value" || p.unit !== undefined) return;
        const next = parts[i + 1];
        let k: Known = null;
        try {
          k = infer(parse(p.src), sym, fn);
        } catch (e) {
          if (!(e instanceof UnitError)) throw e;
        }
        if (!k || k.lit || sameDim(k.d, ONE.d)) return;
        if (next?.t === "tex" || (next?.t === "text" && spells(next.s))) told.push(k);
        else found.push({ src: p.src, k });
      });
      for (const { src, k } of found) {
        if (told.some((q) => q && sameDim(q.d, k.d))) continue;
        const unit = units.find((u) => {
          const q = parseUnit(u);
          return q && sameDim(q.d, k.d) && (k.f === null || Math.abs(q.f / k.f - 1) < 1e-6);
        });
        out.push({ level: "warning", path, message: `{${src}} is in ${unit ?? dimName(k.d)}, but the reader sees a number without a unit`, hint: `Write {${src}:3|${unit ?? "unit"}}, or give the value a name in \`vars\` with a \`unit\`` });
      }
    }
  };
  bare(b.about, "about");
  b.say.forEach(({ words, ask }, i) => {
    bare(words, `story.${i}.say`);
    if (!ask) return;
    bare(ask.question, `story.${i}.ask.question`);
    ask.options.forEach((o, k) => (bare(o.text, `story.${i}.ask.options.${k}.text`), bare(o.reply, `story.${i}.ask.options.${k}.reply`)));
    if (!ask.guess) return;
    // The numbers of a drawing have the unit of its curve, and only the replies know them
    const own = guessUnits(ask.guess, doc.time?.unit ?? "s");
    for (const [n, u] of own) {
      const k = u === undefined ? null : parseUnit(u);
      table.set(n, k && { d: k.d, f: k.f });
    }
    ask.guess.replies.forEach((r, k) => {
      const { when } = doc.story![i].ask!.replies![k];
      if (when !== undefined) test(when, undefined, `story.${i}.ask.replies.${k}.when`, "The condition");
      bare(r.text, `story.${i}.ask.replies.${k}.text`);
    });
    for (const n of own.keys()) table.delete(n);
  });
  for (const n of b.scene.nodes) bare(n.label, `nodes.${n.id}.${n.type === "label" ? "text" : "label"}`);
}

/** Whether a text goes on with a unit, as in "{x} m" or "{x} metres". */
function spells(s: string): boolean {
  const word = /^[\s\u202f\u00a0]*([^\s,;:.!?()]+)/.exec(s)?.[1];
  return !!word && (/^[%°×]/.test(word) || !!parseUnit(word) || /^(\w*met(er|re)|gram|kilogram|tonne|(milli|micro|nano)?second|minute|hour|day|week|year|degree|kelvin|\w*newton|\w*joule|\w*watt|\w*volt|\w*amp(ere)?|\w*pascal|\w*ohm|lit(er|re)|mole|\w*hertz|time)s?$/i.test(word));
}

// ------------------------------------------------------------------ numbers and physics

/** The defaults, both ends of every slider, every option, and settings from all over the range. */
export function settings(doc: StemDoc, extra = 14): Record<string, number>[] {
  const ps = Object.entries(doc.params ?? {}).filter(([n, p]) => !p.hidden || ((p.options || (p.min !== undefined && p.max !== undefined)) && doc.story?.some((b) => b.show?.includes(n))));
  if (ps.reduce((n, [, p]) => n + (p.options?.length ?? 2), 0) > 1024) throw new ExprError("Too many settings to check", 0);
  const base = Object.fromEntries(Object.entries(doc.params ?? {}).map(([n, p]) => [n, p.value]));
  const out = [base];
  for (const [n, p] of ps) for (const v of p.options ? p.options.map((o) => o.value) : [p.min!, p.max!]) if (v !== p.value) out.push({ ...base, [n]: v });
  // What the story shows has to be right as well
  if (doc.pin?.set) out.push({ ...base, ...doc.pin.set });
  const told = { ...base };
  for (const b of doc.story ?? []) {
    if (b.set) out.push({ ...Object.assign(told, b.set) });
    if (b.ask?.set) out.push({ ...told, ...b.ask.set });
    if (b.pin?.set) out.push({ ...told, ...b.pin.set });
  }
  if (ps.length > 1) {
    for (let i = 0; i < extra; i++) {
      out.push({ ...base, ...Object.fromEntries(ps.map(([n, p], k) => [n, p.options ? p.options[Math.floor(rand(i, k) * p.options.length)].value : snapped(p, p.min! + rand(i, k) * (p.max! - p.min!))])) });
    }
  }
  const seen = new Set<string>();
  return out.filter((s) => !seen.has(JSON.stringify(s)) && seen.add(JSON.stringify(s)));
}
const show = (doc: StemDoc, s: Record<string, number>) => Object.entries(s).filter(([k]) => !doc.params![k].hidden).map(([k, v]) => `${k} = ${+v.toPrecision(4)}`).join(", ") || "the defaults";

function* physics(b: Block, out: Issue[]): Generator<void, Report["laws"]> {
  const { doc, program: p } = b;
  const issues: Issue[] = [];
  const checks = (doc.checks ?? []).map((raw, i) => ({
    raw, path: `checks.${i}`, f: tryCompile(raw.expr, p.scope, `checks.${i}.expr`, issues)?.f,
    g: raw.equals === undefined ? undefined : tryCompile(raw.equals, p.scope, `checks.${i}.equals`, issues)?.f,
    s: raw.scale === undefined ? undefined : tryCompile(raw.scale, p.scope, `checks.${i}.scale`, issues)?.f,
    worst: 0, runs: 0, failed: false,
  }));
  out.push(...issues);
  if (issues.length) return [];
  const sim = new Sim(p);
  const run = new SceneRunner(b.scene, sim);
  const bad = new Set<string>();
  // A law under a condition gets runs of its own, with that condition on
  const held = [...new Set(checks.map((c) => JSON.stringify(c.raw.with ?? {})))].filter((w) => w !== "{}");
  // Runs that take a second each are tried at fewer places in between
  const every = settings(doc, [...p.runs.values()].some((r) => r.slow) ? 4 : 14).map((s) => ({ s, w: "{}" }));
  if (every.length * (held.length + 1) > 1024) throw new ExprError("Too many combinations of settings to check", 0);
  for (const w of held) for (const { s } of every.filter((x) => x.w === "{}")) every.push({ s: { ...s, ...JSON.parse(w) }, w });
  for (const [k, { s, w }] of every.entries()) {
    yield;
    for (const n in s) sim.set(n, s[n]);
    yield* sim.prepare();
    // The length of the run may follow the settings
    const T = sim.duration;
    const times = T ? Array.from({ length: 25 }, (_, i) => (T * i) / 24) : [0];
    if (doc.time && !(p.length(sim.e) > 0 && p.length(sim.e) < Infinity) && !bad.has("duration")) {
      bad.add("duration");
      out.push({ level: "error", path: "time.duration", message: `The run has no length: it gives ${+p.length(sim.e).toPrecision(4)}`, hint: `With ${show(doc, s)}` });
    }
    sim.at(0);
    for (const [i, n] of Object.keys(doc.fields ?? {}).entries()) {
      const f = sim.fields[i];
      if (f.lost) {
        if (!bad.has(n)) out.push({ level: "error", path: `fields.${n}`, message: "The wave would cross the line too many times to be solved", hint: `Shorten time.duration, or lower the speed c. With ${show(doc, s)}` });
        bad.add(n);
        continue;
      }
      if (f.rough && !bad.has(`rough:${n}`)) {
        bad.add(`rough:${n}`);
        out.push({ level: "warning", path: `fields.${n}`, message: `The run is too long for ${doc.fields![n].n ?? 200} points, so it is solved more roughly`, hint: `Shorten time.duration, or lower n or the speed. With ${show(doc, s)}` });
      }
      const hit = doc.fields![n].kind === "quantum" && !bad.has(`wall:${n}`) ? touches(f) : null;
      if (hit !== null) {
        bad.add(`wall:${n}`);
        out.push({ level: "warning", path: `fields.${n}.over`, message: `The wave reaches the end of the line at t = ${+hit.toPrecision(3)} and comes back from it`, hint: `Make the line longer, or the run shorter. With ${show(doc, s)}` });
      }
      if (bad.has(n)) continue;
      let finite = true;
      for (const d of f.data) {
        yield;
        for (let j = 0; j < d.length; j++) if (!Number.isFinite(d[j])) {
          finite = false;
          break;
        }
      }
      if (finite) continue;
      bad.add(n);
      out.push({ level: "error", path: `fields.${n}`, message: "Its values run away or are not numbers", hint: `With ${show(doc, s)}` });
    }
    if (sim.run?.trouble && !bad.has("run")) {
      bad.add("run");
      out.push({ level: "error", path: "states", message: `The equations cannot be solved: ${sim.run.trouble}`, hint: `With ${show(doc, s)}` });
      continue;
    }
    const first = checks.map(() => NaN);
    const size = checks.map(() => 0);
    for (const t of times) {
      yield;
      sim.at(t);
      for (const [id,run] of p.runs) {
        if ((!b.flat.nodes[id]?.run && run.at === undefined) || bad.has("run:"+id)) continue;
        const message = run.valid?.(sim.e);
        if (message) {
          bad.add("run:"+id);
          out.push({ level: "error", path: "nodes."+id+(run.at === undefined ? ".run" : run.at && "."+run.at), message, hint: "With "+show(doc,s) });
        }
      }
      for (const v of [...p.vars, ...p.states]) {
        const row = p.scope.rows.get(v.name);
        if ((row && sim.e.subarray(row.slot, row.slot + row.n).every(Number.isFinite)) || (!row && Number.isFinite(sim.e[v.slot])) || bad.has(v.name)) continue;
        bad.add(v.name);
        const src = doc.vars?.[v.name] ?? doc.lists?.[v.name]?.expr;
        if (/\bnone\b/.test(String(typeof src === "object" ? src.expr : src))) continue;
        const kind = row ? "lists" : doc.states?.[v.name] ? "states" : "vars";
        out.push({ level: "error", path: `${kind}.${v.name}`, message: `Is not a number at t = ${+t.toPrecision(3)}`, hint: `With ${show(doc, s)}` });
      }
      checks.forEach((c, i) => {
        if (c.failed || !c.f) return;
        if (JSON.stringify(c.raw.with ?? {}) !== w) return;
        if (c.raw.at !== undefined && t !== times[0]) return;
        if (c.raw.at !== undefined) sim.at(c.raw.at);
        const v = c.f(sim.e);
        const tol = c.raw.tol ?? 1e-3;
        let err: number;
        let text: string;
        if (c.g) {
          const w = c.g(sim.e);
          err = Math.abs(v - w) / Math.max(c.s ? Math.abs(c.s(sim.e)) : Math.max(Math.abs(v), Math.abs(w)), 1e-12);
          text = `${+v.toPrecision(6)} against ${+w.toPrecision(6)}`;
        } else if (c.raw.constant) {
          if (Number.isNaN(first[i])) first[i] = v;
          size[i] = Math.max(size[i], c.s ? Math.abs(c.s(sim.e)) : Math.abs(first[i]), 1e-12);
          err = Math.abs(v - first[i]) / size[i];
          text = `${+first[i].toPrecision(6)} became ${+v.toPrecision(6)}`;
        } else {
          err = v ? 0 : Infinity;
          text = "it is false";
        }
        if (c.raw.at !== undefined) sim.at(t);
        c.worst = Math.max(c.worst, Number.isNaN(err) ? Infinity : err);
        if (err <= tol) return;
        c.failed = true;
        out.push({ level: "error", path: c.path, message: `Does not hold: ${c.raw.about}. At t = ${+(c.raw.at ?? t).toPrecision(3)}: ${text}`, hint: `With ${show(doc, s)}` });
      });
    }
    for (const c of checks) if (JSON.stringify(c.raw.with ?? {}) === w) c.runs++;
    checkEquationSums(b.equations, sim, times, show(doc, s), bad, out);
    // The scene only at a few moments, it is the slowest part
    if (k > 18) continue;
    // A part may show for a short while only, so more moments are tried while one is still missing
    for (const t of T ? [0, T * 0.37, ...MOMENTS.map((q) => q * T)] : [0]) {
      if (t > 0 && t !== T * 0.37 && b.scene.nodes.every((q) => !appears(q) || bad.has(`drawn:${q.id}`))) break;
      yield;
      sim.at(t);
      const items = (b.scene.twofold ? [0, 1] : [0]).flatMap((flat) => run.items({ theme: light, coarse: true, width: framesOf(b)["3d"].width, flat }));
      const drawn = new Set(items.map((i) => i.node));
      for (const i of [...items]) if (i.t === "loupe") items.push(...i.items);
      for (const i of items) drawn.add(i.node);
      const n = items.reduce((q, i) => q + (i.t === "mesh" ? i.n : 0), 0);
      if (n > 6000 && !bad.has("many")) {
        bad.add("many");
        out.push({ level: "warning", path: "nodes", message: `Draws ${n} parts`, hint: "Phones slow down above 6000" });
      }
      for (const it of items) {
        if (it.t === "mesh" && !it.m.subarray(0, it.n * 16).every(Number.isFinite) && !bad.has(`n${it.node}`)) {
          bad.add(`n${it.node}`);
          out.push({ level: "error", path: `nodes.${it.node}`, message: "Its place or size is not a number", hint: `With ${show(doc, s)}` });
        }
      }
      drawn.forEach((d) => bad.add(`drawn:${d}`));
    }
  }
  for (const c of b.plots) if (c.log.x || c.log.y) {
    // Nothing at or below zero has a place on an axis in powers of ten
    const plain = new Sim(p);
    plain.at(plain.duration * 0.37);
    const q = samplePlot(c, plain, copyEnv(plain.e));
    const none = (vs: readonly ArrayLike<number>[]) => vs.every((v) => Array.from(v).every((x) => !(x > 0)));
    for (const [axis, on, vs] of [["x", c.log.x, q.xss], ["y", c.log.y, q.ys]] as const) {
      if (on && vs.length && none(vs)) out.push({ level: "warning", path: `plots.${c.id}.log`, message: `Nothing on the ${axis} axis is above 0, so it cannot be drawn in powers of ten`, hint: "Leave `log` out for this axis, or plot the size with abs()" });
    }
  }
  // An error on the same node, or on the part that it belongs to, is the reason. Say only that
  const wrong = out.filter((i) => i.level === "error" && i.path.startsWith("nodes.")).map((i) => i.path.split(".")[1].split("/")[0]);
  for (const n of b.scene.nodes) {
    if (!appears(n) || bad.has(`drawn:${n.id}`) || wrong.includes(n.id.split("/")[0])) continue;
    out.push({ level: "warning", path: `nodes.${n.id}`, message: "Is never drawn in the settings and at the moments that were tried", hint: "Its size, opacity or `show` may be 0" });
  }
  return checks.map((c) => ({ about: c.raw.about, settings: c.runs, worst: c.worst }));
}

const MOMENTS = [0.05, 0.12, 0.2, 0.28, 0.45, 0.54, 0.62, 0.7, 0.78, 0.86, 0.94, 1];
const appears = (n: { type: string }) => n.type !== "group" && n.type !== "trail";

/** When a quantum wave first meets one of the hard ends of its line, or null. */
function touches(f: Solved): number | null {
  const [re, im] = f.data;
  const near = Math.max(2, Math.round(f.n * 0.01));
  for (let r = 1; r < f.rows; r++) {
    let sum = 0;
    for (let j = 0; j < near; j++) for (const i of [r * f.n + j, (r + 1) * f.n - 1 - j]) sum += re[i] ** 2 + im[i] ** 2;
    if (sum / f.per > 1e-3) return r * f.every;
  }
  return null;
}

// ------------------------------------------------------------------ drawing

/** Signs that something was drawn by hand that the format can draw. */
/** Signs that the font of a PNG lacks. A browser finds them in another font. */
function letters(v: unknown, path: string, out: Issue[]): void {
  if (typeof v === "string") {
    const lost = undrawn(v);
    if (lost.length) out.push({ level: "warning", path, message: `The font of a PNG lacks ${lost.map((c) => `"${c}"`).join(" and ")}, so a box or another letter stands there`, hint: "Write a word instead, such as euro" });
  } else if (typeof v === "object" && v !== null) {
    const all = Object.entries(v);
    // Of several languages a PNG shows English
    const many = !Array.isArray(v) && all.length > 0 && all.every(([k, x]) => /^[a-z]{2}(-[A-Z]{2})?$/.test(k) && typeof x === "string");
    if (many) return letters(pick(v as Text), path, out);
    for (const [k, x] of all) letters(x, path ? `${path}.${k}` : k, out);
  }
}
function drawing(doc: StemDoc, out: Issue[]) {
  const nodes = Object.entries(doc.nodes);
  if (!nodes.length) out.push({ level: "warning", path: "nodes", message: "The scene is empty, so only the physics was checked", hint: "Add nodes. `stemblocks format` lists the types" });
  const numbers = nodes.filter(([, n]) => n.type === "label" && typeof n.text === "string" && /^[-−]?\d+([.,]\d+)?$/.test(n.text.trim()));
  // A scale stands in one line. Values that are spread over a machine are something else
  const rows = new Map<string, number>();
  for (const [, n] of numbers) if (Array.isArray(n.at)) for (const i of [0, 1]) rows.set(`${i} ${n.at[i]}`, (rows.get(`${i} ${n.at[i]}`) ?? 0) + 1);
  if (Math.max(0, ...rows.values()) > 3) out.push({ level: "warning", path: `nodes.${numbers[0][0]}`, message: `${numbers.length} labels are plain numbers, like the scale of a chart drawn by hand`, hint: "Put the chart in `plots`. It has axes, a marker that moves, `points` with names, an own `x` for each curve, and `inside` to fill a loop" });
  for (const [id, n] of nodes) {
    const typed = Array.isArray(n.points) ? n.points.filter((p) => Array.isArray(p) && p.every((v) => typeof v === "number")).length : 0;
    if (typed > 24) out.push({ level: "warning", path: `nodes.${id}.points`, message: `Has ${typed} points typed by hand, which no setting can change`, hint: "Write a `curve` with a formula, or a property function such as water_dome_T(u)" });
  }
}

/** What a document defines for itself and never uses. */
function idle(doc: StemDoc, out: Issue[]) {
  const nodes = [...Object.values(doc.nodes), ...Object.values(doc.parts ?? {}).flatMap((p) => Object.values(p.nodes))];
  const text = JSON.stringify([doc.nodes, doc.parts, doc.styles, doc.plots, doc.legend]);
  const types = new Set(nodes.map((n) => n.type));
  const say = (section: string, name: string, hint: string) => out.push({ level: "warning", path: `${section}.${name}`, message: `"${name}" is not used`, hint });
  for (const k in doc.parts) if (!types.has(k)) say("parts", k, `Add a node { "type": "${k}" }, or take the part out`);
  for (const k in doc.styles) if (k !== "all" && !types.has(k) && !nodes.some((n) => [n.style].flat().includes(k))) say("styles", k, 'Nodes ask for it with "style". A style with the name of a type is for all of that type, and `all` is for everything');
  const usedTone = (k: string) => text.includes(`:"${k}"`) || nodes.some((n) => typeof n.tone === "string" && new RegExp(`\\b${k}\\b`).test(n.tone));
  for (const [section, own, base] of [["tones", doc.tones, TONES], ["maps", doc.maps, MAPS]] as const) for (const k in own) if (!(base as readonly string[]).includes(k) && !(section === "tones" ? usedTone(k) : text.includes(`:"${k}"`))) say(section, k, section === "tones" ? 'Use it as "tone"' : 'Use it as "map"');
}

// ------------------------------------------------------------------ composition

const root = (id: string) => id.split("/")[0];
/** Takes out of `wanted` what can be seen, and writes what stands before the others into `behind`. */
function unveil(items: readonly Item[], cam: Camera, wanted: Set<string>, behind: Map<string, string>): void {
  const lined = new Set(items.filter((i) => i.t === "line").map((i) => i.node));
  const meshes = items.filter((i): i is MeshItem => i.t === "mesh");
  let solid: MeshItem[] | undefined;
  for (const id of [...wanted]) {
    const own = meshes.filter((i) => i.node === id);
    if (!own.length) continue;
    // Lines run over all, and glass is there to be looked through
    if (lined.has(id) || own.some((i) => i.glass || i.cut)) {
      wanted.delete(id);
      continue;
    }
    solid ??= meshes.filter((i) => !i.glass && !i.cut && i.c.subarray(0, i.n * 4).every((v, k) => k % 4 < 3 || v > 0.9));
    const others = solid.filter((i) => root(i.node) !== root(id));
    const all = [...others, ...own];
    let over: string | undefined;
    for (const it of own) for (let k = 0; k < Math.min(it.n, 6) && wanted.has(id); k++) {
      const m = it.m.subarray(((k * it.n / Math.min(it.n, 6)) | 0) * 16);
      const n = it.geo.c.length / 3;
      for (let j = 0; j < 14 && wanted.has(id); j++) {
        const q = Math.floor((j * n) / 14) * 3;
        const [x, y, z] = it.geo.c.subarray(q, q + 3);
        const at = project(cam, m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
        const hit = pointed(all, cam, at[0], at[1], 1, 1);
        // A ray along the very edge may miss everything
        if (!hit) continue;
        if (hit.node === id) wanted.delete(id);
        else over = hit.node;
      }
    }
    if (over && wanted.has(id)) behind.set(id, over);
  }
}
/** A solid that nobody can ever see, though a label or the legend names it. From every side, at every setting. */
function* veiled(b: Block, behind: Map<string, string>, wanted: Set<string>, modes: readonly Mode[], out: Issue[]) {
  const sim = new Sim(b.program);
  const run = new SceneRunner(b.scene, sim);
  for (const s of settings(b.doc, 4)) {
    for (const n in s) sim.set(n, s[n]);
    yield* sim.prepare();
    for (const t of sim.duration ? [0, 0.1, 0.37, 0.8, 1].map((q) => q * sim.duration) : [0]) {
      sim.at(t);
      for (const mode of modes) {
        yield;
        const frame = framesOf(b)[mode];
        const items = run.items({ theme: light, coarse: true, width: frame.width, flat: +(mode === "2d") });
        const pose = poseOf(b.doc.view, mode, frame);
        const poses = mode === "2d" ? [pose] : [pose, ...[0, 1.6, 3.1, 4.7].flatMap((yaw) => [-0.6, 0.6].map((pitch) => ({ ...pose, yaw, pitch }))), { ...pose, pitch: 1.5 }, { ...pose, pitch: -1.5 }];
        for (const q of poses) unveil(items, cameraOf(q, aspectOf(b.doc, false)), wanted, behind);
        for (const id of behind.keys()) if (!wanted.has(id)) behind.delete(id);
        if (!behind.size) return;
      }
    }
  }
  for (const [id, over] of behind) out.push({ level: "warning", path: `nodes.${id}`, message: `Is always hidden inside or behind "${over}", though a label or the legend names it`, hint: `Give "${over}" an \`opacity\` below 0.9, the material glass or a \`cut\`, or move one of them` });
}

const MANY = 14;
/** Is the scene in the picture, large enough, and can the words be read? */
function* composition(b: Block, out: Issue[]) {
  const { doc } = b;
  const sim = new Sim(b.program);
  const run = new SceneRunner(b.scene, sim);
  yield* sim.prepare();
  const view = doc.view ?? {};
  const modes = view.modes ?? [view.mode ?? "3d"];
  if (view.mode && !modes.includes(view.mode)) out.push({ level: "error", path: "view.modes", message: `The opening view "${view.mode}" is not among the views on offer` });
  const T = sim.duration;
  const said = new Set<string>();
  // Parts that are named, until one of the pictures shows them
  const named = new Set([...b.scene.nodes.filter((n) => n.label && n.type !== "label").map((n) => n.id), ...b.legend.flatMap((r) => (r.node ? [r.node] : []))]);
  const behind = new Map<string, string>();
  // The opening view also as a phone shows it, where the same words need twice the room
  for (const [mode, small] of [...modes.map((m) => [m, false] as const), [view.mode ?? modes[0], true] as const]) {
    const frame = framesOf(b, false, {}, small)[mode];
    const { width } = frame;
    const aspect = aspectOf(doc, small);
    const where = small ? `${mode} view on a phone` : `${mode} view`;
    const pose = poseOf(view, mode, frame);
    for (const t of !T ? [0] : small ? [T * 0.21] : [0, T * 0.21, T * 0.55]) {
      yield;
      sim.at(t);
      const items = run.items({ theme: light, coarse: true, width, small, flat: +(mode === "2d") });
      const cam = cameraOf(pose, aspect);
      arrange(items, cam, { env: sim.e, w: small ? 360 : 720, h: (small ? 360 : 720) / cam.aspect, letter: small ? 7.4 : 8.4 });
      unveil(items, cam, named, behind);
      const box = boxOf(items, cam);
      if (Number.isFinite(box[0]) && !said.has("size")) {
        const [x0, y0, x1, y1] = box;
        const pct = (v: number) => `${Math.round(v * 100)}%`;
        const need = Math.max(x1 - 0.5, 0.5 - x0, y1 - 0.5, 0.5 - y0) * 2;
        if (need > 1.06) {
          said.add("size");
          out.push({ level: "warning", path: "view", message: `Parts leave the picture in the ${mode} view at t = ${+t.toPrecision(3)}: the scene spans ${pct(x0)} to ${pct(x1)} across and ${pct(y0)} to ${pct(y1)} down`, hint: `Leave out view.center and view.width to have it framed, or try width ${+(width * need * 1.04).toPrecision(3)}` });
        } else if (Math.max(x1 - x0, y1 - y0) < 0.5) {
          said.add("size");
          out.push({ level: "warning", path: "view", message: `The scene fills only ${pct(x1 - x0)} by ${pct(y1 - y0)} of the picture`, hint: `Try width ${+(width * Math.max(x1 - x0, y1 - y0) * 1.2).toPrecision(3)}` });
        }
      }
      const labels = items.filter((i): i is LabelItem => i.t === "label" && i.alpha > 0.3 && !i.inside?.of.below).map((l) => ({ id: l.node, ...wordBox(l, cam, sim.e, small) }));
      // Seven things are about what a reader keeps apart at a glance; a diagram with short names bears some more
      // Count a vertex with its distance, or a row of cells, as one labelled object.
      // Still check every individual word for collisions below.
      const objects = new Set(labels.map((l,i) => NODES[b.flat.nodes[l.id]?.type]?.whole ? l.id : i));
      if (objects.size > MANY && !said.has("many")) {
        said.add("many");
        out.push({ level: "warning", path: "nodes", message: `${objects.size} labelled objects stand in the picture at the same time in the ${mode} view`, hint: "Keep what this moment is about. Move numbers to `readouts` or the text, or show a label only when it matters: \"show\": \"t > 1\"" });
      }
      labels.forEach((l, i) => {
        const [x0, y0, x1, y1] = l.box;
        if ((x0 < -0.01 || x1 > 1.01 || y0 < 0 || y1 > 1) && !said.has(l.id)) {
          said.add(l.id);
          out.push({ level: "warning", path: `nodes.${l.id}`, message: `Its words "${l.s}" leave the picture in the ${where}`, hint: "Set side, or widen the view" });
        }
        for (const o of labels.slice(i + 1)) {
          const over = Math.min(x1, o.box[2]) - Math.max(x0, o.box[0]) > 0.008 && Math.min(y1, o.box[3]) - Math.max(y0, o.box[1]) > 0.008;
          const key = `${l.id}/${o.id}`;
          if (!over || said.has(key)) continue;
          said.add(key);
          out.push({ level: "warning", path: `nodes.${o.id}`, message: `Its words "${o.s}" cover "${l.s}" of ${l.id} in the ${where} at t = ${+t.toPrecision(3)}`, hint: "Set side on one of them, or move it" });
        }
      });
    }
  }
  for (const id of behind.keys()) if (!named.has(id)) behind.delete(id);
  // What pulls apart shows its inside
  if (behind.size && !b.scene.explodes) yield* veiled(b, behind, new Set(behind.keys()), modes, out);
  // Someone who cannot see the picture depends on these
  if (pick(doc.about).length < 30) out.push({ level: "warning", path: "about", message: "Says little", hint: "Screen readers read this instead of the picture" });
  if (!doc.checks?.length) out.push({ level: "warning", path: "checks", message: "No physics is checked", hint: "State a law that must hold for every setting, such as conservation of energy or a balance of forces" });
}

// Ignore prose only at known positions. A model may have a variable named "label".
function inputs(d: StemDoc) {
  const values = (rows?: object) => Object.entries(rows ?? {}).map(([name, v]) => {
    if (!v || typeof v !== "object") return [name, v];
    const { about, label, tex, options, ...rest } = v;
    return [name, rest, options?.map((o: { value: number }) => o.value)];
  });
  return JSON.stringify([values({ time: d.time }), values(d.params), values(d.vars), values(d.states), values(d.lists), values(d.fields),
    values(d.fns), values(d.events), values(d.checks), d.pin?.set, d.story?.flatMap((b) => [b.set, b.ask?.set, b.pin?.set]).filter(Boolean),
    Object.entries(d.nodes).map(([id, { about, label, text, ...node }]) => [id, node]), d.parts, d.styles, d.maps]);
}

const reports = new WeakMap<StemDoc, Report>();
const partial = new WeakMap<StemDoc, Report>();

/** Check an edit against the same tests on the original. Existing faults may be fixed in stages. */
export async function checkEdit(previous: Block, block: Block): Promise<Issue[]> {
  const was = previous.doc, next = block.doc;
  const full = inputs(was) !== inputs(next);
  if (!full) reuseSolutions(previous.program, block.program);
  await new Promise<void>((done) => setTimeout(done, 0));
  const report = await sliced(review(next, full, block));
  const cache = full ? reports : partial;
  cache.set(next, report);
  if (report.ok) {
    if (!full && reports.get(was)?.ok) reports.set(next, report);
    return report.issues;
  }
  let before = reports.get(was) ?? cache.get(was);
  if (!before) {
    before = await sliced(review(was, full));
    cache.set(was, before);
  }
  const old = new Set(before.issues.map((i) => JSON.stringify(i)));
  return report.issues.filter((i) => i.level !== "error" || !i.path || !old.has(JSON.stringify(i)));
}
