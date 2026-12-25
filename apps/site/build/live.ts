/** The documents that run in a page of the docs, for the pictures that stand in their place until they have drawn themselves. */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import type { StemDoc } from "../../../packages/core/src/index.ts";
import { firstBlock, STEPS } from "../src/docs/first-block.ts";
import { spanish } from "../src/docs/spanish.ts";
import { ROOT } from "./site.ts";

const DOCS = new URL("content/docs/", ROOT);
/** The name of the picture of a live fence. It follows the document, not its spaces. */
export const pictureOf = (code: string): string => `doc-${createHash("sha1").update(JSON.stringify(JSON.parse(code))).digest("hex").slice(0, 10)}`;
export function liveDocs(): { name: string; doc: StemDoc; locale?: string }[] {
  const all = new Map<string, StemDoc>();
  for (const f of readdirSync(DOCS, { recursive: true }).map(String).filter((f) => f.endsWith(".mdx"))) {
    for (const m of readFileSync(new URL(f, DOCS), "utf8").matchAll(/^[ \t]*```json [^\n]*\blive\b[^\n]*\n([\s\S]*?)^[ \t]*```/gm)) all.set(pictureOf(m[1]), JSON.parse(m[1]));
  }
  return [
    ...[...all].map(([name, doc]) => ({ name, doc })),
    ...STEPS.map((_, i) => ({ name: `doc-first-${i + 1}`, doc: firstBlock(i + 1) })),
    { name: "doc-spanish", doc: spanish(), locale: "es" },
  ];
}
