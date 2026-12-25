#!/usr/bin/env node
/**
 * The command line: check a block, look at it, ask it, edit it. Made for an agent that writes
 * blocks without a browser, and as useful to a person.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { compute, describe } from "./agent.ts";
import { check } from "./check.ts";
import { formatList, formatOf, noFormat } from "./format.ts";
import { applyPatch, print, type Patch } from "./patch.ts";
import { aim, draw, fadeOf, png, widthOf, type Shot } from "./render.ts";
import { docSchema } from "./spec.ts";
import { Stem } from "./stem.ts";
import { toSvg } from "./svg.ts";
import { pick } from "./text.ts";
import { conversion } from "./units.ts";
import type { Face, Issue, Mode, StemDoc } from "./types.ts";

const HELP = `stemblocks <command>

  data <words>                     Physical properties: search, or read an id. A fluid needs --kelvin 300.
                                   Constants by symbol: data g, R, k_B. Conversions: data 100 psi in kPa
                                   --property mu --as air_mu gives a hidden parameter with its source,
                                   and with --curve T a function air_mu(T). --into file.json adds it, and --write saves
  check <files...>                 Names, units, numbers, physics and layout. Exits with 1 on an error
  render <file> [-o out.png]       What a reader sees: the scene with its words, and the plots. PNG, or the scene as SVG.
                                   Lists words that cover each other or leave the picture
      --t 2.4  --set k=300,m=2     A moment and settings. --set may come several times
      --pin k=150                  Another setting beside it: pale in the scene, dashed in the plots
      --beat <id>                  What a story beat shows at its end
      --beats                      Every beat on one sheet, with its question first if it has one
      --times 0,0.5,2              Several moments on one sheet
      --marks                      Numbers on the parts instead, and a list of what they are
      --view 2d|iso|3d  --from front|top|side  --explode 1  --dark  --phone  --width 900  --plain (only the scene, no words)
      --at "stem:id?t=2.4&k=300"   A cited moment
  describe <file>                  The model, the parts and the story in words
  compute <file> <expr...>         Values of formulas. --t, --set, --over k:0:10:5
  patch <file> <patch.json | ->    Applies a JSON Merge Patch if the result passes. --write keeps it
  format [section | node type | nodes | formulas] [file]
                                   The document format in short. With a file also its own parts, styles, tones and maps
  schema                           The JSON Schema of a document`;

// `| head` closes the pipe early. That is no error
process.stdout.on("error", (e: NodeJS.ErrnoException) => process.exit(e.code === "EPIPE" ? 0 : 1));
const say = (s: string) => process.stdout.write(s + "\n");
const fail = (s: string): never => {
  process.stderr.write(s + "\n");
  process.exit(1);
};
const read = (path: string): StemDoc => {
  try {
    return JSON.parse(readFileSync(path === "-" ? 0 : path, "utf8")) as StemDoc;
  } catch (e) {
    return fail(`${path}: ${(e as Error).message}`);
  }
};
const show = (i: Issue) => `  ${i.level} ${i.path || "document"}: ${i.message}${i.hint ? `\n      ${i.hint}` : ""}`;
/** `--set a=1,b=2 --set c=3`: all of them count, and the last one wins for a name */
const numbers = (s: readonly string[] | undefined) => Object.fromEntries((s ?? []).join(",").split(",").filter(Boolean).map((p) => {
  const [k, v] = p.split("=");
  return Number.isFinite(+v) && v !== "" ? [k.trim(), +v] : fail(`--set wants name=number, not "${p}"`);
})) as Record<string, number>;

const { positionals, values: o } = parseArgs({
  allowPositionals: true,
  options: {
    into: { type: "string" }, kelvin: { type: "string" }, property: { type: "string" }, as: { type: "string" }, curve: { type: "string" },
    out: { type: "string", short: "o" }, t: { type: "string" }, set: { type: "string", multiple: true }, pin: { type: "string", multiple: true }, beat: { type: "string" }, at: { type: "string" }, view: { type: "string" }, from: { type: "string" }, explode: { type: "string" },
    dark: { type: "boolean" }, phone: { type: "boolean" }, width: { type: "string" }, plain: { type: "boolean" }, marks: { type: "boolean" }, beats: { type: "boolean" }, times: { type: "string" }, over: { type: "string" }, write: { type: "boolean" }, help: { type: "boolean", short: "h" },
  },
});
const [cmd, file, ...rest] = positionals;

const open = (): Stem => {
  if (!file) fail(`${cmd} needs a file`);
  try {
    return new Stem(read(file), { calm: true });
  } catch (e) {
    return fail(`${file}: ${(e as Error).message}`);
  }
};

switch (o.help ? "help" : cmd) {
  case "data": {
    try {
      // Resolve the optional package only for this command. Source checkouts use the sibling workspace.
      const moduleId = import.meta.url.endsWith(".ts") ? "../../data/src/index.ts" : "@stemblocks/data";
      const { data } = await import(moduleId).catch((error) => {
        if (error.code === "ERR_MODULE_NOT_FOUND") fail("Install @stemblocks/data alongside @stemblocks/core");
        throw error;
      });
      const words = positionals.slice(1).join(" ");
      const turned = conversion(words);
      if (turned) {
        if (o.into || o.as) fail("A conversion prints a number. Type it into the document with its unit");
        say(`${turned.from} = ${turned.value} ${turned.unit}`);
        break;
      }
      const result = await data(words, { kelvin: o.kelvin === undefined ? undefined : Number(o.kelvin), property: o.property, as: o.as, curve: o.curve });
      if (o.into) {
        if (!result.params && !result.fns) fail("--into needs --property and --as, or symbols of constants such as g, R");
        const doc = read(o.into);
        for (const name of Object.keys(result.params ?? result.fns))
          if ([doc.params, doc.vars, doc.fns, doc.states, doc.lists, doc.fields].some((g) => Object.hasOwn(g ?? {}, name))) fail(`The document already has "${name}". Choose another name with --as`);
        if (result.params) doc.params = { ...doc.params, ...result.params };
        if (result.fns) doc.fns = { ...doc.fns, ...result.fns };
        const report = check(doc);
        if (!report.ok) fail(report.issues.map(show).join("\n"));
        if (o.write) writeFileSync(o.into, print(doc));
        else process.stdout.write(print(doc));
      } else {
        if (o.write) fail("--write needs --into <file>");
        if (Array.isArray(result)) say(result.map((r) => `${r.id}  ${r.name}${r.symbol ? ` (${r.symbol})` : ""}: ${r.properties.join(", ")}${r.kelvin ? `, ${r.kelvin[0]} to ${r.kelvin[1]} K` : ""}`).join("\n"));
        else say(JSON.stringify(result, null, 2));
      }
    } catch (e) {
      fail((e as Error).message);
    }
    break;
  }
  case "check": {
    if (!file) fail("check needs at least one file");
    let bad = false;
    for (const f of [file, ...rest]) {
      const r = check(read(f));
      bad ||= !r.ok;
      say(`${r.ok ? "ok  " : "FAIL"} ${f}${r.laws.length ? `, ${r.laws.length} ${r.laws.length === 1 ? "law holds" : "laws tested"} over ${Math.max(...r.laws.map((l) => l.settings))} settings` : ""}`);
      r.issues.forEach((i) => say(show(i)));
    }
    if (bad) process.exitCode = 1;
    break;
  }
  case "render": {
    const s = open();
    const { doc } = s.block;
    const sheet = !!(o.beats || o.times);
    const shot: Shot = {
      at: o.at, beat: o.beat, set: numbers(o.set), pin: o.pin && numbers(o.pin), t: o.t ? +o.t : undefined, view: o.view as Mode | undefined, from: o.from as Face | undefined, explode: o.explode ? +o.explode : undefined, dark: o.dark,
      width: +(o.width ?? 0), plain: o.plain, marks: o.marks, beats: o.beats, phone: o.phone,
    };
    try {
      aim(s, shot);
      const out = o.out ?? `${s.id}.png`;
      if (out.endsWith(".svg")) {
        if (sheet || o.marks) fail("A sheet and numbers on the parts need a PNG");
        s.sim.at(s.t);
        writeFileSync(out, toSvg(s.items(true), s.camera(), { env: s.env, width: widthOf(shot), theme: s.theme, fade: fadeOf(s), title: pick(doc.title, "en"), labels: !o.plain }));
        say(`${out}, ${s.cite()}`);
        break;
      }
      if (o.times) shot.times = o.times.split(",").filter(Boolean).map((t) => (Number.isFinite(+t) ? +t : fail(`--times wants numbers, not "${t}"`)));
      const r = draw(s, shot);
      writeFileSync(out, png(r.picture));
      for (const m of r.marks) say(`${String(m.n).padStart(3)}  ${m.node} (${m.type}) ${m.about}`.trimEnd());
      r.trouble.forEach((q) => say(`  ${q}`));
      say(sheet ? `${out}, ${r.count} ${o.beats ? "beats" : "moments"} of ${s.id}` : `${out}, ${s.cite()}`);
    } catch (e) {
      fail((e as Error).message);
    }
    break;
  }
  case "describe":
    say(describe(open().block));
    break;
  case "compute": {
    const s = open();
    if (!rest.length) fail('compute needs a formula, as in: compute block.json "m*v^2/2"');
    const [name, from, to, steps] = (o.over ?? "").split(":");
    try {
      const r = compute(s, { exprs: rest, set: numbers(o.set), t: +(o.t ?? 0), over: name ? { name, from: +from, to: +to, steps: steps ? +steps : undefined } : undefined });
      say(r.columns.map((c, i) => (r.units[i] ? `${c} [${r.units[i]}]` : c)).join("\t"));
      r.rows.forEach((x) => say(x.map((v) => +v.toPrecision(6)).join("\t")));
    } catch (e) {
      fail((e as Error).message);
    }
    break;
  }
  case "patch": {
    if (!file || !rest[0]) fail("patch needs a file and a patch");
    const next = applyPatch(read(file), read(rest[0]) as unknown as Patch);
    const r = check(next);
    r.issues.forEach((i) => say(show(i)));
    if (!r.ok) fail("Nothing written");
    if (o.write) writeFileSync(file, print(next));
    say(o.write ? `Wrote ${file}` : "It passes. Add --write to keep it");
    break;
  }
  case "format":
    // A name of the document itself needs the document: format cell block.json
    if (!file) say(`${formatList()}\n\nMore: stemblocks format <section or node type>, format nodes for what every node takes, format formulas for the functions`);
    else if (!rest[0] && file.endsWith(".json")) say(formatList(read(file)));
    else {
      const doc = rest[0] ? read(rest[0]) : undefined;
      say(formatOf(file, doc) ?? fail(noFormat(file, doc)));
    }
    break;
  case "schema":
    say(JSON.stringify(docSchema()));
    break;
  case "help": case undefined:
    say(HELP);
    break;
  default:
    fail(`There is no command "${cmd}"\n\n${HELP}`);
}
