/** Words with values that a slow run has not reached yet. Only parts of a text, so that it can be tested without a browser. */
import type { Part } from "@stemblocks/core";

/** The sentences of a text, each with the space before it. A full stop in the maths or in a value does not end one. */
export function sentences(parts: readonly Part[]): Part[][] {
  const out: Part[][] = [[]];
  for (const p of parts) {
    if (p.t !== "text") {
      out[out.length - 1].push(p);
      continue;
    }
    // Before a small letter or a number the full stop belongs to a word, such as "approx."
    p.s.split(/(?<=[.!?])(?=\s+[^\sa-z\d])|(?<=[.!?])(?=\s*$)/).forEach((s, i) => {
      if (i) out.push([]);
      if (s) out[out.length - 1].push({ t: "text", s });
    });
  }
  return out.filter((x) => x.length);
}
/** Whether a sentence names a value that is not there yet. */
export const lacks = (parts: readonly Part[], e: Float64Array): boolean =>
  parts.some((p) => (p.t === "value" ? [p] : p.t === "tex" ? (p.live ?? []) : []).some((v) => Number.isNaN(v.f(e))));
