/** Which signs stay on the line of a word that is a box of its own for the browser. Only text, so that it can be tested without one. */
import type { Part } from "@stemblocks/core";

export type Tied = { part: Part; before: string; after: string };
/**
 * A pointer is a button and maths is a picture of its own. The browser may break a line on both sides of them, also before a
 * full stop. So the signs that belong to them go along: what closes after them, and a bracket or a quote that opens before.
 */
export function tied(parts: readonly Part[]): Tied[] {
  const box = (p?: Part) => p?.t === "ref" || p?.t === "tex";
  const cut = parts.map((p, i) => {
    if (p.t !== "text") return { s: "", after: "", before: "" };
    const after = box(parts[i - 1]) ? /^[^\s\p{L}\p{N}([{“‘]+/u.exec(p.s)?.[0] ?? "" : "";
    const rest = p.s.slice(after.length);
    const before = box(parts[i + 1]) ? /[([{“‘]+$/u.exec(rest)?.[0] ?? "" : "";
    return { s: rest.slice(0, rest.length - before.length), after, before };
  });
  return parts.flatMap((p, i) => {
    if (p.t === "text") return cut[i].s ? [{ part: { t: "text" as const, s: cut[i].s }, before: "", after: "" }] : [];
    return [{ part: p, before: box(p) ? (cut[i - 1]?.before ?? "") : "", after: box(p) ? (cut[i + 1]?.after ?? "") : "" }];
  });
}
