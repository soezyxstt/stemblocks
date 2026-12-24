#!/usr/bin/env node
/**
 * The command line: check a block, look at it, ask it, edit it. Made for an agent that writes
 * blocks without a browser, and as useful to a person.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { deflateSync } from "node:zlib";
import { compute, describe } from "./agent.ts";
import { check } from "./check.ts";
import { dark, light } from "./look.ts";
import { applyPatch, print, type Patch } from "./patch.ts";
import { marksOf, toPixels } from "./raster.ts";
import { BINDERS, BUILTINS, CONSTANTS } from "./expr.ts";
import { COMMON, DOC, docSchema, NODES, type Field } from "./spec.ts";
import { parseCite, Stem } from "./stem.ts";
import { toSvg } from "./svg.ts";
import { pick } from "./text.ts";
import type { Issue, Mode, StemDoc } from "./types.ts";

const HELP = `stemblocks <command>

  check <files...>                 Names, units, numbers, physics and layout. Exits with 1 on an error
  render <file> [-o out.png]       A picture. PNG with numbers on the parts and a legend, or SVG
      --t 2.4  --set k=300,m=2     A moment and settings
      --beat <id>                  What a story beat shows
      --view 2d|iso|3d  --explode 1  --dark  --width 900  --plain (no numbers)
      --at "stem:id?t=2.4&k=300"   A cited moment
  describe <file>                  The model, the parts and the story in words
  compute <file> <expr...>         Values of formulas. --t, --set, --over k:0:10:5
  patch <file> <patch.json | ->    Applies a JSON Merge Patch if the result passes. --write keeps it
  format [section | node type | nodes | formulas]
                                   The document format in short
  schema                           The JSON Schema of a document`;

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
const numbers = (s: string | undefined) => Object.fromEntries((s ?? "").split(",").filter(Boolean).map((p) => {
  const [k, v] = p.split("=");
  return Number.isFinite(+v) && v !== "" ? [k.trim(), +v] : fail(`--set wants name=number, not "${p}"`);
})) as Record<string, number>;

const { positionals, values: o } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", short: "o" }, t: { type: "string" }, set: { type: "string" }, beat: { type: "string" }, at: { type: "string" }, view: { type: "string" }, explode: { type: "string" },
    dark: { type: "boolean" }, width: { type: "string" }, plain: { type: "boolean" }, over: { type: "string" }, write: { type: "boolean" }, help: { type: "boolean", short: "h" },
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
    if (o.at) {
      const c = parseCite(o.at);
      if (!c || !s.go({ ...c, id: s.id })) fail(`"${o.at}" is not an address of this block`);
    }
    if (o.beat) {
      const b = s.beats.find((x) => x.id === o.beat) ?? fail(`Beats: ${s.beats.map((x) => x.id).join(", ")}`);
      s.goto(b.id);
      s.seek(b.until ?? b.at ?? 0);
    }
    const unknown = Object.keys(numbers(o.set)).filter((n) => !doc.params?.[n]);
    if (unknown.length) fail(`No parameter ${unknown.join(", ")}. There is ${Object.keys(doc.params ?? {}).join(", ")}`);
    if (o.set) s.set(numbers(o.set));
    if (o.view) s.look(o.view as Mode);
    if (o.explode) s.explode(+o.explode);
    if (o.t) s.seek(+o.t);
    s.theme = o.dark ? dark : light;
    s.sim.at(s.t);
    const on = new Set(s.snap.focus);
    const fade = (id: string) => (!on.size || s.block.scene.byId.get(id)!.chain.some((c) => on.has(c.id)) ? 1 : 0.13);
    const out = o.out ?? `${s.id}.png`;
    const width = Math.min(2400, Math.max(200, +(o.width ?? 900)));
    const background = o.dark ? "#16181a" : "#ffffff";
    if (out.endsWith(".svg")) writeFileSync(out, toSvg(s.items(true), s.camera(), { env: s.env, width, theme: s.theme, fade, title: pick(doc.title, "en") }));
    else {
      const items = s.items();
      const marks = o.plain ? [] : marksOf(items);
      writeFileSync(out, png(toPixels(items, s.camera(), { width, theme: s.theme, background, fade, marks })));
      for (const m of marks) say(`${String(m.n).padStart(3)}  ${m.node} (${doc.nodes[m.node].type}) ${pick(doc.nodes[m.node].about, "en")}`.trimEnd());
    }
    say(`${out}, ${s.cite()}`);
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
  case "format": {
    const words = (f: Field): string => {
      const t = f.t === "expr" ? "number or formula" : f.t === "vec" ? "[x, y, z]" : f.t === "point" ? "[x, y]" : f.t === "span" ? "[from, to]" : f.t === "enum" ? f.values!.join(" | ") : f.t === "list" ? `list of ${f.of ? words(f.of) : "values"}` : f.t === "map" ? "object by name" : f.t;
      return f.or ? `${t}, or ${words(f.or)}` : t;
    };
    const table = (fs: Record<string, Field>, pad = "  ") => {
      for (const [k, f] of Object.entries(fs)) {
        say(`${pad}${k}${f.req ? " (needed)" : ""}: ${words(f)}${f.doc ? `. ${f.doc}` : ""}`);
        const inner = f.fields ?? (f.t === "map" || f.t === "list" ? f.of?.fields : undefined);
        if (inner && pad.length < 6) table(inner, pad + "  ");
      }
    };
    if (!file) {
      say("Sections of a document:");
      for (const [k, f] of Object.entries(DOC)) say(`  ${k}${f.req ? " (needed)" : ""}: ${f.doc ?? words(f)}`);
      say("\nNode types:");
      for (const [k, n] of Object.entries(NODES)) say(`  ${k}: ${n.doc}`);
      say("\nMore: stemblocks format <section or node type>, format nodes for what every node takes, format formulas for the functions");
    } else if (NODES[file]) {
      say(`${file}: ${NODES[file].doc}`);
      table(NODES[file].fields);
      say(`Like every node it also takes ${Object.keys(COMMON).join(", ")}. See: format nodes`);
    } else if (file === "nodes") {
      say("What every node takes:");
      table(COMMON);
    } else if (file === "formulas") {
      say(`A formula is a number or text such as "A*cos(w*t) + (x > 0 ? 1 : 0)". It knows t, params, vars, states, fns and ${Object.keys(CONSTANTS).join(", ")}, where none leaves a value out.\nOperators: + - * / % ^ < > <= >= == != && || ! and c ? a : b. A product needs its *. Angles are in radians.\nFunctions:`);
      for (const [k, b] of Object.entries(BUILTINS)) say(`  ${b.doc.startsWith(`${k}(`) ? b.doc : `${k}: ${b.doc}`}`);
      for (const b of Object.values(BINDERS)) say(`  ${b}`);
    } else if (DOC[file]) table({ [file]: DOC[file] });
    else fail(`There is no "${file}". Sections: ${Object.keys(DOC).join(", ")}. Nodes: ${Object.keys(NODES).join(", ")}`);
    break;
  }
  case "schema":
    say(JSON.stringify(docSchema()));
    break;
  case "help": case undefined:
    say(HELP);
    break;
  default:
    fail(`There is no command "${cmd}"\n\n${HELP}`);
}

/** The smallest PNG writer: one filter, one stream. */
function png(p: { width: number; height: number; data: Uint8Array }): Buffer {
  const table = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  const chunk = (type: string, d: Uint8Array) => {
    const b = Buffer.concat([Buffer.from(type), d]);
    let c = ~0;
    for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8);
    const out = Buffer.alloc(b.length + 8);
    out.writeUInt32BE(d.length);
    b.copy(out, 4);
    out.writeUInt32BE(~c >>> 0, b.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(p.width);
  head.writeUInt32BE(p.height, 4);
  head.set([8, 6, 0, 0, 0], 8);
  const row = p.width * 4;
  const raw = Buffer.alloc(p.height * (row + 1));
  for (let y = 0; y < p.height; y++) raw.set(p.data.subarray(y * row, (y + 1) * row), y * (row + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
