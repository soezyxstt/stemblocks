/**
 * Loads a vocabulary with the first document that needs it. For the browser this puts another file in the place of
 * vocabularies.ts of the core. That file is written from the real one, so a new vocabulary needs nothing here.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import * as real from "../../../packages/core/src/vocabularies.ts";
import { literal } from "../src/literal.ts";
import { numbers, type Numbers } from "../src/numbers.ts";

const FILE = fileURLToPath(new URL("../../../packages/core/src/vocabularies.ts", import.meta.url));
const ID = "virtual:vocabularies";
const TABLE = "virtual:vocabulary-table";
const src = readFileSync(FILE, "utf8");
const from = new Map([...src.matchAll(/^import \{ (\w+) \} from "\.\/([\w-]+\.ts)";$/gm)].map((m) => [m[1], m[2]]));
const names = /VOCABS: readonly Vocab\[\] = \[([^\]]+)\]/.exec(src)![1].split(",").map((s) => s.trim());
if (names.length !== real.VOCABS.length || names.some((n) => !from.has(n))) throw new Error("build/vocabularies.ts cannot read vocabularies.ts");
/** The core itself draws with these files, so they are there anyway. */
const ALWAYS = ["signals", "circuits"];

const of: Numbers = { type: {}, layout: {}, field: {} };
real.VOCABS.forEach((v, i) => {
  if (ALWAYS.includes(names[i])) return;
  const put = (table: Record<string, number>, x: object = {}) => Object.keys(x).forEach((k) => (table[k] ??= i));
  put(of.type, v.types);
  put(of.layout, v.layouts);
  put(of.field, v.group);
});
/** Files of the vocabularies that a document needs, without their ending. */
export const vocabulariesIn = (doc: unknown): string[] => numbers(doc, of).map((i) => from.get(names[i])!.replace(".ts", ""));
const path = (n: string) => literal(FILE.replace("vocabularies.ts", from.get(n)!));
const code = `${ALWAYS.map((n) => `import { ${n} } from ${path(n)};`).join("\n")}
const all = [${names.map((n) => (ALWAYS.includes(n) ? n : "null")).join(", ")}];
const files = [${names.map((n) => (ALWAYS.includes(n) ? "null" : `() => import(${path(n)}).then((m) => m.${n})`)).join(", ")}];
export const VOCABS = all.filter(Boolean);
const table = new Map(VOCABS.flatMap((v) => Object.keys(v.types).map((type) => [type, v])));
export const vocabOf = (type) => table.get(type);
const told = [];
export const later = (f) => void told.push(f);
export const load = async (which) => {
  const come = await Promise.all(which.filter((i) => !all[i]).map(async (i) => [i, await files[i]()]));
  for (const [i, v] of come) {
    if (all[i]) continue;
    all[i] = v;
    for (const type of Object.keys(v.types)) table.set(type, v);
    // They stay in their order
    VOCABS.splice(0, VOCABS.length, ...all.filter(Boolean));
    told.forEach((f) => f(v));
  }
};`;
/** Apart from the table, which draws a part of the core with it: a page of pictures only needs to know the numbers. */
const small = `export const of = ${JSON.stringify(of)};
export const load = (which) => import("\0${TABLE}").then((m) => m.load(which));`;

export function vocabularies(): Plugin {
  let build = false;
  return {
    name: "stemblocks-vocabularies",
    enforce: "pre",
    configResolved: (c) => void (build = c.command === "build"),
    async resolveId(id, by) {
      const lazy = build && this.environment.config.consumer === "client";
      if (id === "\0" + TABLE) return id;
      if (id === ID) return lazy ? "\0" + ID : "\0" + ID + ":none";
      if (!lazy || !id.endsWith("/vocabularies.ts") || by?.startsWith("\0")) return null;
      return (await this.resolve(id, by, { skipSelf: true }))?.id === FILE ? "\0" + TABLE : null;
    },
    load: (id) => (id === "\0" + TABLE ? { code, moduleSideEffects: false } : id === "\0" + ID ? small : id === "\0" + ID + ":none" ? "export const of = { type: {}, layout: {}, field: {} }; export const load = async () => {};" : null),
  };
}
