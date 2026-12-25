/** What the assistant can do in the Studio. It works on the same document as the person. */
import { applyPatch, formatList, formatOf, noFormat, print, tooLarge, type Issue, type Patch, type StemDoc } from "../model/core.ts";
import { isObj } from "../model/paths.ts";
import type { Tool } from "./loop.ts";
import type { Result, Schema } from "./types.ts";

export type Law = { about: string; settings: number; worst: number };
export type Shot = { t?: number; beat?: string; view?: "2d" | "iso" | "3d"; set?: Record<string, number>; marks?: boolean };
export type Question = { exprs: string[]; set?: Record<string, number>; t?: number; over?: { name: string; from: number; to: number; steps?: number } };
/** The part of the Studio that the tools use. */
export type Bench = {
  /** The document, or why there is none at this moment */
  read(): { doc: StemDoc; slip?: string };
  /** Puts a document in place when it has no new errors */
  apply(doc: StemDoc, signal: AbortSignal): Promise<{ ok: boolean; issues: Issue[] }>;
  check(doc: StemDoc, signal: AbortSignal): Promise<{ ok: boolean; issues: Issue[]; laws: Law[] }>;
  describe(doc: StemDoc, signal: AbortSignal): Promise<string>;
  compute(doc: StemDoc, q: Question, signal: AbortSignal): Promise<{ columns: string[]; units: (string | undefined)[]; rows: number[][] }>;
  look(doc: StemDoc, shot: Shot, signal: AbortSignal): Promise<{ image: NonNullable<Result["image"]>; notes: string[] }>;
  blocks: { id: string; title: string }[];
  block(id: string): Promise<StemDoc>;
};

const obj = (properties: Record<string, unknown>, required: string[] = []): Schema => ({ type: "object", properties, required, additionalProperties: false });
const NUMBERS = { type: "object", additionalProperties: { type: "number" } };
const line = (i: Issue) => `${i.level} at ${i.path || "the document"}: ${i.message}${i.hint ? `. ${i.hint}` : ""}`;
const lines = (all: readonly Issue[]) => all.slice(0, 40).map(line).join("\n") + (all.length > 40 ? `\nand ${all.length - 40} more` : "");
const num = (v: number) => (Number.isFinite(v) ? String(+v.toPrecision(5)) : "no value");

export function tools(b: Bench): Tool[] {
  /** A whole document that was refused. The next patch goes on top of it, so it need not be sent again */
  let refused: StemDoc | null = null;
  const now = (): StemDoc => {
    if (refused) return refused;
    const { doc, slip } = b.read();
    if (slip) throw new Error(`The person is editing the JSON, and it has a mistake at the moment: ${slip}. Tell them, or replace the whole document with write_block`);
    return doc;
  };
  const put = async (doc: StemDoc, signal: AbortSignal, whole: boolean): Promise<string> => {
    const large = tooLarge(doc);
    if (large) throw new Error(large);
    const { ok, issues } = await b.apply(doc, signal);
    if (!ok) {
      if (whole || refused) refused = doc;
      return `The block on the screen has not changed. Fix these first:\n${lines(issues.filter((i) => i.level === "error"))}${refused ? "\nYour document is kept aside. Send the fixes with patch_block: they go on top of it" : ""}`;
    }
    refused = null;
    return `Done. The person sees the change.${issues.length ? `\n${lines(issues)}` : " No errors and no warnings"}`;
  };
  return [
    {
      name: "read_block",
      description: "Reads the block that the person has open. document: its JSON. words: parameters, equations, parts and story in words, which is shorter. Read it before the first change, and again when the person has changed it.",
      schema: obj({ what: { type: "string", enum: ["document", "words"], description: "document by default" } }),
      run: async (a, signal) => {
        const doc = now();
        return `${refused ? "This is your refused document, not the one on the screen.\n" : ""}${a.what === "words" ? await b.describe(doc, signal) : print(doc)}`;
      },
    },
    {
      name: "format_guide",
      description: 'Explains the document format. Without topics it lists all sections and node types. A topic is a section ("states"), a node type ("spring"), "nodes" (what every node takes) or "formulas" (operators and functions), or a name of a part, style, tone or map that this block defines itself. Do not guess a field: ask for all topics you need at once.',
      schema: obj({ topics: { type: "array", items: { type: "string" }, maxItems: 16 } }),
      run: async (a) => {
        const topics = (a.topics as string[] | undefined) ?? [];
        if (!topics.length) return formatList(now());
        return topics.map((t) => formatOf(t, now()) ?? noFormat(t, now())).join("\n\n");
      },
    },
    {
      name: "example",
      description: "Reads a finished block that comes with StemBlocks, about 4000 tokens. Without id it lists them. A close example shows how a good block is written.",
      schema: obj({ id: { type: "string" } }),
      run: async (a) => {
        if (a.id === undefined) return b.blocks.map((x) => `${x.id}: ${x.title}`).join("\n");
        if (!b.blocks.some((x) => x.id === a.id)) throw new Error(`There is no block "${String(a.id)}". There is ${b.blocks.map((x) => x.id).join(", ")}`);
        return print(await b.block(a.id as string));
      },
    },
    {
      name: "check_block",
      description: "Checks the whole block: names, units, its physical laws over many settings, and whether its words can be read. patch_block and write_block check by themselves, so use this at the end.",
      schema: obj({}),
      run: async (_, signal) => {
        const r = await b.check(now(), signal);
        return [r.ok ? "It passes" : "It does not pass", ...(r.issues.length ? [lines(r.issues)] : ["No errors and no warnings"]), ...r.laws.map((l) => `Tested: ${l.about}, with ${l.settings} settings, largest relative error ${num(l.worst)}`)].join("\n");
      },
    },
    {
      name: "compute",
      description: 'Works out formulas from the model of the block, for any setting and any time. Use it for every number in an answer. over gives a table over t or over a parameter.',
      schema: obj({
        exprs: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 16 }, set: { ...NUMBERS, description: "Parameters for this question only" }, t: { type: "number", description: "0 by default" },
        over: obj({ name: { type: "string" }, from: { type: "number" }, to: { type: "number" }, steps: { type: "integer" } }, ["name", "from", "to"]),
      }, ["exprs"]),
      run: async (a, signal) => {
        const r = await b.compute(now(), a as unknown as Question, signal);
        return [r.columns.map((c, i) => (r.units[i] ? `${c} [${r.units[i]}]` : c)).join(" | "), ...r.rows.map((x) => x.map(num).join(" | "))].join("\n");
      },
    },
    {
      name: "patch_block",
      description: 'Changes the block with a JSON Merge Patch: send only what changes, null deletes. Story beats go by id ({"story": {"beat-id": {...}}}), other lists by position ({"checks": {"0": {...}}}), and a list sent as a list replaces the old one. It is checked first: with an error nothing changes. The person sees the old scene turn into the new one.',
      schema: obj({ patch: { type: "object", description: "The merge patch" }, why: { type: "string", description: "What this changes, for the person, in at most eight words. As in: Add a second spring" } }, ["patch", "why"]),
      run: async (a, signal) => {
        const next = applyPatch(now(), a.patch as Patch);
        return put(next, signal, false);
      },
    },
    {
      name: "write_block",
      description: "Replaces the whole document. Only for a new block or a rewrite: for a change use patch_block. It is checked first: with an error nothing changes.",
      schema: obj({ document: { type: "object", description: "The whole StemBlocks document" }, why: { type: "string", description: "What this is, for the person, in at most eight words" } }, ["document", "why"]),
      run: async (a, signal) => {
        if (!isObj(a.document)) throw new Error("Give the document as an object");
        return put(a.document as unknown as StemDoc, signal, true);
      },
    },
    {
      name: "look",
      description: "Draws what a reader sees, as a picture, and lists words that cover each other or leave the picture. Look after every change that can be seen: at the first, a middle and the last moment, and in each view.",
      schema: obj({ t: { type: "number", description: "Time. 0 by default" }, beat: { type: "string", description: "A story beat, at its end" }, view: { type: "string", enum: ["2d", "iso", "3d"] }, set: { ...NUMBERS, description: "Parameters for this picture only" }, marks: { type: "boolean", description: "Puts numbers on the parts and says which is which" } }),
      run: async (a, signal) => {
        const { image, notes } = await b.look(now(), a as Shot, signal);
        return { text: notes.length ? notes.join("\n") : "The picture. No words cover each other", image };
      },
    },
  ];
}
