/** The tools, resources and prompts. The core does the work, and `Pool` keeps it in bounds. */
import { conversion, print, type Issue, type Patch, type StemDoc } from "@stemblocks/core";
import { docSchema, formatList, formatOf, noFormat, tooLarge } from "@stemblocks/core/node";
import { completable, McpServer, ResourceNotFoundError, ResourceTemplate, type CallToolResult } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { samples, search, skill } from "./assets.ts";
import { mayWrite, readText, writeText, type Roots } from "./files.ts";
import type { Pool } from "./pool.ts";

export const VERSION = "0.1.0";
export type Setup = { roots: Roots; pool: Pool; /** Files may be written */ write?: boolean };

const INSTRUCTIONS = `StemBlocks turns a JSON document into an interactive physics model. These tools write, check, look at and edit such documents.

To write a block:
1. stem_guide with topics ["skill"] says how to plan and write one. Read it before your first block. stem_blocks finds a bundled block to learn from.
2. stem_guide lists sections and node types, and gives the fields of those you name. Do not guess a field.
3. Write params, states, vars and checks first, and run stem_check. Then add nodes and look at them with stem_render. Then add the story, and render it with beats: true.
4. Fix every error, and every warning that a reader would see.

If you can write files, keep the document in a .json file and pass its path: that is much shorter than sending the document each time. Take numbers in an answer from stem_compute, not from memory.`;

const TEXT = 60_000;
const cut = (s: string) => (s.length > TEXT ? `${s.slice(0, TEXT)}\n[Cut here: ${s.length - TEXT} more characters]` : s);
const text = (s: string) => ({ type: "text" as const, text: cut(s) });
const failed = (e: unknown): CallToolResult => ({ content: [text((e as Error).message)], isError: true });
const line = (i: Issue) => `${i.level} at ${i.path || "the document"}: ${i.message}${i.hint ? `. ${i.hint}` : ""}`;
/** The most problems that are told at once. The rest is mostly a result of the first ones. */
const MANY = 50;

// ------------------------------------------------------------------ what goes in and out

const source = {
  path: z.string().max(1000).optional().describe("A .json file with the document, relative to the folder of the server or absolute. Shorter than sending the document"),
  document: z.union([z.record(z.string(), z.unknown()), z.string()]).optional().describe("The whole document inline, as a JSON object"),
  block: z.string().max(100).optional().describe("The id of a bundled block, as stem_blocks lists them"),
};
type Source = { path?: string; document?: Record<string, unknown> | string; block?: string };
const number = z.number().finite();
const settings = z.record(z.string(), number).optional();
const issue = z.object({ level: z.enum(["error", "warning"]), path: z.string().describe("Where in the document"), message: z.string(), hint: z.string().optional() });
const report = {
  ok: z.boolean().describe("No errors. There may be warnings"),
  issues: z.array(issue), more: z.number().optional().describe("Further issues that are not in the list"),
  laws: z.array(z.object({ about: z.string(), settings: z.number(), worst: z.number().nullable() })).describe("The checks of the document: over how many settings each was tested, and the largest error"),
};
const READS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const parse = (s: string, what: string): StemDoc => {
  let v: unknown;
  try {
    v = JSON.parse(s.replace(/^\uFEFF/, ""));
  } catch (e) {
    throw new Error(`${what} is not JSON: ${(e as Error).message}. Correct the JSON at that place and try again`);
  }
  if (typeof v !== "object" || !v || Array.isArray(v)) throw new Error(`${what} is not a document. A document is a JSON object with "stem": 1, "id", "title", "about" and "nodes". stem_guide lists the sections`);
  const big = tooLarge(v);
  if (big) throw new Error(`${what}: ${big}. Remove what a reader does not need, and use repeat for parts that are alike`);
  return v as StemDoc;
};
const plainReport = (r: { ok: boolean; issues: Issue[]; laws: { about: string; settings: number; worst: number }[] }) => ({
  ok: r.ok,
  // Errors first, so that none is cut
  issues: [...r.issues].sort((a, b) => +(b.level === "error") - +(a.level === "error")).slice(0, MANY).map(({ level, path, message, hint }) => ({ level, path, message, ...(hint ? { hint } : {}) })),
  ...(r.issues.length > MANY ? { more: r.issues.length - MANY } : {}),
  laws: r.laws.map((l) => ({ about: l.about, settings: l.settings, worst: Number.isFinite(l.worst) ? l.worst : null })),
});
const inWords = (r: ReturnType<typeof plainReport>) => [
  ...r.issues.map((i) => line(i)), ...(r.more ? [`and ${r.more} more`] : []),
  ...r.laws.map((l) => `tested: ${l.about} (${l.settings} settings, largest error ${l.worst === null ? "not a number" : +l.worst.toPrecision(2)})`),
];

// ------------------------------------------------------------------ the server

export function createServer({ roots, pool, write = false }: Setup): McpServer {
  const server = new McpServer(
    { name: "stemblocks", title: "StemBlocks", version: VERSION, websiteUrl: "https://github.com/soezyxstt/stemblocks" },
    { instructions: INSTRUCTIONS, maxToolInputElements: 40_000 },
  );
  const sample = (id: string) => {
    const s = samples().find((x) => x.id === id);
    if (!s) throw new Error(`There is no bundled block "${id}". There is ${samples().map((x) => x.id).join(", ")}`);
    return s;
  };
  const load = async (a: Source): Promise<{ doc: StemDoc; text?: string }> => {
    if ([a.path, a.document, a.block].filter((x) => x !== undefined).length !== 1) throw new Error('Give exactly one of "path", "document" and "block"');
    if (a.block !== undefined) return { doc: sample(a.block).doc };
    if (a.path !== undefined) {
      const s = await readText(roots, a.path);
      return { doc: parse(s, `"${a.path}"`), text: s };
    }
    return { doc: parse(typeof a.document === "string" ? a.document : JSON.stringify(a.document), "The document") };
  };

  server.registerTool("stem_data", {
    title: "Look up properties and constants, convert units",
    description: "Physical properties with units, conditions and sources: metals, alloys, woods, rocks, soils, gases, liquids, elements and more. Constants come by symbol: \"g, R, k_B, c, epsilon_0\" gives hidden parameters to merge into a document. \"100 psi in kPa\" converts a unit. Search by words, such as \"copper conductivity\". Then give an exact id, and kelvin for a fluid, to read the values. With property and as you get a hidden parameter to merge into a document, and with curve (the name of the argument, such as \"T\") a function of temperature in K for fns. Look a value up here, and do not type it from memory.",
    inputSchema: z.strictObject({ query: z.string().max(120), kelvin: number.optional(), property: z.string().max(60).optional(), as: z.string().max(60).optional(), curve: z.string().max(60).optional() }),
    outputSchema: z.object({ result: z.unknown() }),
    annotations: READS,
  }, async ({ query, ...ask }) => {
    try {
      const { data } = await import("../../data/src/index.ts");
      const result = conversion(query) ?? await data(query, ask);
      return { content: [text(JSON.stringify(result))], structuredContent: { result } };
    } catch (e) {
      return failed(e);
    }
  });

  server.registerTool("stem_guide", {
    title: "Guide to the document format",
    description: "Explains the StemBlocks document format. Without topics it lists all sections and node types. Topics: \"skill\" (how to plan, write and check a good block: read it first), \"formulas\", \"fluids\" (properties of water, steam and R134a), \"nodes\" (what every node takes), any section such as \"params\", \"view\" or \"story\", and any node type such as \"box\", \"arrow\" or \"spring\". Ask for several at once.",
    inputSchema: z.strictObject({ topics: z.array(z.string().max(60)).max(40).optional().describe('As in ["states", "checks", "spring"]'), ...source }),
    outputSchema: z.object({ guide: z.string() }),
    annotations: READS,
  }, async ({ topics, ...from }) => {
    const parts: string[] = [];
    // With a document it also explains what that defines for itself
    let doc: StemDoc | undefined;
    if (Object.values(from).some((x) => x !== undefined)) try {
      doc = (await load(from)).doc;
    } catch (e) {
      return failed(e);
    }
    if (!topics?.length) parts.push(`${formatList(doc)}\n\nAsk again with topics for the fields: a section, a node type, "nodes" for what every node takes, "formulas" for the functions, "skill" for how to write a good block.`);
    const missing: string[] = [];
    for (const t of new Set(topics)) {
      const s = t === "skill" ? skill() : formatOf(t, doc);
      if (s === undefined) missing.push(t);
      else parts.push(s.replaceAll("See: format nodes", 'See the topic "nodes"'));
    }
    // One wrong name does not cost the others
    if (missing.length) {
      const note = `${noFormat(missing[0], doc).replace(/^There is no "[^"]*"/, `There is no ${missing.map((t) => JSON.stringify(t)).join(", ")}`)}. Also: skill`;
      if (!parts.length) return failed(new Error(note));
      parts.unshift(note);
    }
    const guide = cut(parts.join("\n\n"));
    return { content: [text(guide)], structuredContent: { guide } };
  });

  server.registerTool("stem_blocks", {
    title: "Bundled blocks",
    description: "Finds and reads the finished blocks that come with StemBlocks. With query it searches by topic, as in \"vibration\" or \"electric circuits\". With id it returns the whole document (about 6000 tokens, a few up to 25,000), which is the best way to see how a good block is written. With neither it lists all.",
    inputSchema: z.strictObject({ query: z.string().max(200).optional().describe("Words of a topic, in English"), id: z.string().max(100).optional().describe("Read this block") }),
    outputSchema: z.object({
      blocks: z.array(z.object({ id: z.string(), title: z.string(), about: z.string(), topics: z.array(z.string()) })),
      note: z.string().optional(), document: z.record(z.string(), z.unknown()).optional(),
    }),
    annotations: READS,
  }, async ({ query, id }) => {
    try {
      const short = ({ id, title, about, topics }: ReturnType<typeof sample>) => ({ id, title, about, topics: [...topics] });
      if (id !== undefined) {
        const s = sample(id);
        return { content: [text(s.text)], structuredContent: { blocks: [short(s)], document: s.doc as unknown as Record<string, unknown> } };
      }
      const hits = query ? search(query) : samples();
      const note = hits.length ? undefined : `No bundled block is about "${query}". These are all of them. One with a similar motion or drawing still helps`;
      const blocks = (hits.length ? hits : samples()).map(short);
      return { content: [text([...(note ? [note] : []), ...blocks.map((b) => `${b.id}: ${b.title}. ${b.about} [${b.topics.join(", ")}]`)].join("\n"))], structuredContent: { blocks, ...(note ? { note } : {}) } };
    } catch (e) {
      return failed(e);
    }
  });

  server.registerTool("stem_check", {
    title: "Check a document",
    description: "Checks a document: names, units, numbers, its physical laws over many settings, and whether its words can be read. Each issue has the place in the document and mostly a hint. Run it after every change, first without nodes that are not written yet (\"nodes\": {}). Give one of path, document and block.",
    inputSchema: z.strictObject(source),
    outputSchema: z.object({ ...report, next: z.string() }),
    annotations: READS,
  }, async (a, ctx) => {
    try {
      const { doc } = await load(a);
      const r = plainReport(await pool.run("check", { doc }, ctx.mcpReq.signal));
      const bare = !Object.keys(doc.nodes ?? {}).length;
      const next = !r.ok ? "Fix the errors, then check again. stem_guide gives the fields of a section or node type"
        : !r.laws.length ? "No law was tested. Add checks that would fail if the physics were wrong"
        : bare ? "The model holds. Now add nodes, and look at them with stem_render" : "Look at it with stem_render, and at the whole story with beats: true";
      return { content: [text([r.ok ? "It passes." : "It does not pass.", ...inWords(r), next].join("\n"))], structuredContent: { ...r, next } };
    } catch (e) {
      return failed(e);
    }
  });

  // Several clients show the model only `structuredContent` when there is one, and then the picture is
  // lost. So this tool has no output schema.
  server.registerTool("stem_render", {
    title: "Look at a block",
    description: "Draws what a reader sees, as an image: the scene with its words, and the plots. Lists words that cover each other or leave the picture. By default the first moment; t, beat, beats and times choose others. Look at every view, and at the first, a middle and the last moment. Give one of path, document and block.",
    inputSchema: z.strictObject({
      ...source,
      t: number.optional().describe("The moment, in the time unit of the document"),
      beat: z.string().max(100).optional().describe("Show the end of this story beat"),
      beats: z.boolean().optional().describe("The whole story on one sheet, each question before its answer. All plots are drawn, also those that a reader does not see while a question waits"),
      times: z.array(number).min(1).max(9).optional().describe("Several moments on one sheet, as in [0, 0.5, 2]"),
      set: settings.describe('Parameters and their values, as in {"k": 300}'),
      pin: settings.describe('Another setting beside it, as when a reader pins one: pale in the scene, dashed in the plots. As in {"k": 150}, over the setting that is drawn without `set`'),
      view: z.enum(["2d", "iso", "3d"]).optional(),
      explode: z.number().min(0).max(1).optional().describe("1 takes the model apart"),
      marks: z.boolean().optional().describe("Numbers on the parts in place of the words, with a list of which node each is"),
      dark: z.boolean().optional(),
      phone: z.boolean().optional().describe("As on a phone: a narrow picture with words as large as there. Look at it once before you finish"),
      width: z.number().int().min(200).max(1600).optional().describe("Pixels of one picture. 900 by default, 600 on a sheet"),
    }),
    annotations: READS,
  }, async ({ path, document, block, ...shot }, ctx) => {
    try {
      if ([shot.beat, shot.beats || undefined, shot.times].filter((x) => x !== undefined).length > 1) throw new Error('Give only one of "beat", "beats" and "times"');
      if (shot.t !== undefined && (shot.beats || shot.times)) throw new Error('"t" is one moment. For a sheet give "times" or "beats" without it');
      if (shot.marks && (shot.beats || shot.times)) throw new Error('"marks" works on one picture. Give "t" or "beat" with it');
      const { doc } = await load({ path, document, block });
      const pictures = shot.beats && Array.isArray(doc.story) ? doc.story.reduce((n, b) => n + (b?.ask ? 2 : 1), 0) : 0;
      if (pictures > 16) throw new Error(`The story needs ${pictures} pictures, and a sheet has at most 16. Look at one beat at a time with "beat". A good story has four to six beats`);
      const r = await pool.run("render", { doc, shot: { ...shot, limit: 4e6 } }, ctx.mcpReq.signal);
      // What the APIs of the large models take
      if (Math.max(r.width, r.height) > 8000 || r.png.length > 3_700_000) throw new Error(`The image of ${r.width} by ${r.height} pixels is too large to be shown. Ask for fewer moments or a smaller width`);
      const notes = [
        shot.beats || shot.times ? `${r.count} pictures of ${doc.id}.` : `${r.address}, ${r.width} by ${r.height} pixels.`,
        ...r.marks.map((m) => `${m.n}  ${m.node} (${m.type}) ${m.about}`.trimEnd()),
        ...(r.trouble.length ? ["Words that cannot be read well:", ...r.trouble.slice(0, MANY).map((q) => `- ${q}`), "Move a label with its at or side, or shorten it."] : shot.marks ? [] : ["All words are inside the picture and none cover each other."]),
      ];
      return { content: [{ type: "image", data: Buffer.from(r.png).toString("base64"), mimeType: "image/png" }, text(notes.join("\n"))] };
    } catch (e) {
      return failed(e);
    }
  });

  server.registerTool("stem_describe", {
    title: "Describe a block in words",
    description: "Tells what a document holds, in words: parameters with their ranges, equations, formulas, parts, plots and story. Shorter than the document. Read it before you explain a block or answer a question about it. Give one of path, document and block.",
    inputSchema: z.strictObject(source),
    outputSchema: z.object({ description: z.string() }),
    annotations: READS,
  }, async (a, ctx) => {
    try {
      const description = cut(await pool.run("describe", { doc: (await load(a)).doc }, ctx.mcpReq.signal));
      return { content: [text(description)], structuredContent: { description } };
    } catch (e) {
      return failed(e);
    }
  });

  server.registerTool("stem_compute", {
    title: "Compute values of the model",
    description: "Works out formulas from the model of a block, at any time and for any parameters. Use it for every number in an answer, and to find good ranges while writing. over gives a table over t or over a parameter. A null is a value that does not exist. Give one of path, document and block.",
    inputSchema: z.strictObject({
      ...source,
      exprs: z.array(z.string().min(1).max(2000)).min(1).max(64).describe('Names or formulas of the model, as in ["x", "m*v^2/2"]'),
      t: number.optional().describe("The moment, 0 by default"),
      set: settings.describe('Parameters for this question, as in {"k": 300}'),
      over: z.strictObject({ name: z.string().max(100).describe('"t" or a parameter'), from: number, to: number, steps: z.number().int().min(1).max(200).optional().describe("10 by default, which gives 11 rows") }).optional(),
    }),
    outputSchema: z.object({ columns: z.array(z.object({ expr: z.string(), unit: z.string().optional() })), rows: z.array(z.array(z.number().nullable())) }),
    annotations: READS,
  }, async ({ path, document, block, ...ask }, ctx) => {
    try {
      const cells = ask.over ? ((ask.over.steps ?? 10) + 1) * (ask.exprs.length + 1) : 0;
      if (cells > 2000) throw new Error(`That is a table of ${cells} numbers, and the most is 2000. Ask for fewer steps or fewer formulas`);
      const { doc } = await load({ path, document, block });
      const r = await pool.run("compute", { doc, ask }, ctx.mcpReq.signal);
      const columns = r.columns.map((expr, i) => ({ expr, ...(r.units[i] ? { unit: r.units[i] } : {}) }));
      const rows = r.rows.map((x) => x.map((v) => (Number.isFinite(v) ? +v.toPrecision(7) : null)));
      return { content: [text([columns.map((c) => (c.unit ? `${c.expr} [${c.unit}]` : c.expr)).join(" | "), ...rows.map((x) => x.map(String).join(" | "))].join("\n"))], structuredContent: { columns, rows } };
    } catch (e) {
      return failed(e);
    }
  });

  server.registerTool("stem_patch", {
    title: "Edit a document",
    description: `Changes a document with a JSON Merge Patch: send only what changes, null deletes. Story beats go by id ({"story": {"beat-id": {...}}}), other lists by position ({"checks": {"0": {...}}}), and a list sent as a list replaces the old one. The result is checked. It returns the new document, or the errors, and then nothing has changed. ${write ? "save_to writes the result to a file: the same path, or a new file. An empty patch with save_to keeps an inline document." : "This server does not write files, so keep the returned document yourself."} Give one of path, document and block.`,
    inputSchema: z.strictObject({
      ...source,
      patch: z.record(z.string(), z.unknown()).describe('As in {"params": {"k": {"value": 300}}, "nodes": {"damper": null}}'),
      save_to: z.string().max(1000).optional().describe(write ? "The .json file to write if the result passes. Without it nothing is written" : "Not available: the server was started without --write"),
    }),
    outputSchema: z.object({ ...report, saved: z.string().optional().describe("The file that was written"), document: z.record(z.string(), z.unknown()).optional().describe("The new document, when it was not saved") }),
    annotations: write ? { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } : READS,
  }, async ({ path, document, block, patch, save_to }, ctx) => {
    try {
      if (save_to !== undefined) {
        if (!write) throw new Error('This server may not write files. Leave out "save_to" and store the returned document with your own file tools, or ask the user to start the server with --write');
        await mayWrite(roots, save_to, path);
      }
      const big = tooLarge(patch);
      if (big) throw new Error(`The patch: ${big}`);
      const old = await load({ path, document, block });
      const { doc, report: full } = await pool.run("patch", { doc: old.doc, patch: patch as Patch }, ctx.mcpReq.signal);
      const r = plainReport(full);
      if (!r.ok) return { content: [text(["Nothing changed. Fix these, and send the whole patch again:", ...inWords(r)].join("\n"))], structuredContent: r, isError: true };
      if (save_to !== undefined) {
        await writeText(roots, save_to, print(doc), path === undefined ? undefined : { path, text: old.text! });
        return { content: [text([`Saved to ${save_to}.`, ...inWords(r)].join("\n"))], structuredContent: { ...r, saved: save_to } };
      }
      // The document last and alone, so that it can be copied
      return { content: [text(["It passes. The new document follows. No file was written.", ...inWords(r)].join("\n")), { type: "text", text: print(doc) }], structuredContent: { ...r, document: doc as unknown as Record<string, unknown> } };
    } catch (e) {
      return failed(e);
    }
  });

  // ------------------------------------------------------------------ resources and prompts

  server.registerResource("skill", "stemblocks://skill", { title: "How to write a StemBlocks document", description: "The skill: plan, order of work, model, scene, story, edits", mimeType: "text/markdown" }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: skill() }] }));
  server.registerResource("schema", "stemblocks://schema", { title: "JSON Schema of a document", description: "For editors and for structured output. About 130 kB: stem_guide says the same in short", mimeType: "application/schema+json" }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: "application/schema+json", text: JSON.stringify(docSchema()) }] }));
  server.registerResource("block", new ResourceTemplate("stemblocks://blocks/{id}", {
    list: async () => ({ resources: samples().map((s) => ({ uri: `stemblocks://blocks/${s.id}`, name: s.id, title: s.title, description: s.about, mimeType: "application/json" })) }),
    complete: { id: (v) => samples().map((s) => s.id).filter((id) => id.startsWith(v)) },
  }), { title: "Bundled block", description: "A finished document", mimeType: "application/json" }, async (uri, { id }) => {
    const s = samples().find((x) => x.id === id);
    if (!s) throw new ResourceNotFoundError(uri.href);
    return { contents: [{ uri: uri.href, mimeType: "application/json", text: s.text }] };
  });

  const ask = (s: string) => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text: s } }] });
  server.registerPrompt("explain_phenomenon", {
    title: "Explain a phenomenon", description: "Write a new block that explains a physical phenomenon with a model the reader can play",
    argsSchema: z.object({ phenomenon: z.string().max(2000).describe("What to explain, as in: why a spinning top does not fall"), readers: z.string().max(500).optional().describe("Who reads it, as in: first-year engineering students"), file: z.string().max(1000).optional().describe("The .json file to write") }),
  }, ({ phenomenon, readers, file }) => ask(`Write a StemBlocks document that explains this phenomenon: ${phenomenon}
Readers: ${readers || "first-year students of science or engineering"}.

1. Read stem_guide with topics ["skill"], then look for a similar bundled block with stem_blocks and read one.
2. Say in one line each: what these readers get wrong today, the real object that shows it, the quantity that must be visible, and the law that would fail if the model were wrong.
3. Write the model with its checks and run stem_check until the physics holds.
4. Add the parts. Look at them with stem_render in each view, and at the first, a middle and the last moment.
5. Add the story, with one question that asks for a prediction. Render it with beats: true and read it as a student would.
6. Run stem_check again and fix what is left. ${file ? `Keep the document in ${file}.` : "Give me the finished document."}
Then tell me in a few sentences what the block shows and which changes are worth trying, with numbers from stem_compute.`));
  server.registerPrompt("review_block", {
    title: "Review a block", description: "Check a block for its physics, its picture and its text, and propose changes",
    argsSchema: z.object({ block: completable(z.string().max(1000).describe("A .json file, or the id of a bundled block"), (v) => samples().map((s) => s.id).filter((id) => id.startsWith(v ?? ""))) }),
  }, ({ block }) => {
    const one = samples().some((s) => s.id === block) ? `block: ${JSON.stringify(block)}` : `path: ${JSON.stringify(block)}`;
    return ask(`Review the StemBlocks document with ${one}. Change nothing yet.

1. Read it with stem_describe, and stem_guide with topics ["skill"] for what a good block is.
2. Physics: run stem_check. Do the checks test a law that would fail if the model were wrong? Compare one or two values from stem_compute with a calculation of your own, also at the ends of the ranges.
3. Picture: use stem_render in each view, at the first, a middle and the last moment, and dark once. What is hidden, crowded or misleading?
4. Story: render it with beats: true. Does each beat have one idea, and does the scene show what the text says? Does anything give an answer away before the question?
5. List what you found, the most serious first: where it is, why it matters to a reader, and a patch for stem_patch that repairs it. Say so if a part is good as it is.`);
  });
  return server;
}
