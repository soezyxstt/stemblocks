import type { Snippet } from "../../build/code.ts";

/** JSON the way a person would write it: short things on one line. */
export function pretty(v: unknown, width = 64, pad = ""): string {
  const flat = JSON.stringify(v, null, 1)?.replace(/\n\s*/g, " ").replace(/\[ /g, "[").replace(/ \]/g, "]") ?? "null";
  if (flat.length + pad.length <= width || typeof v !== "object" || !v) return typeof v === "string" ? JSON.stringify(v) : flat;
  const next = `${pad}  `;
  const rows = Array.isArray(v) ? v.map((x) => next + pretty(x, width, next)) : Object.entries(v).map(([k, x]) => `${next}${JSON.stringify(k)}: ${pretty(x, width, next)}`);
  const [a, z] = Array.isArray(v) ? "[]" : "{}";
  return `${a}\n${rows.join(",\n")}\n${pad}${z}`;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const PART = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)|([{}[\],:])/g;
/** Colours for JSON that changes while the page runs, in the same classes as the code from the build. */
export function json(src: unknown, width?: number): Snippet {
  const code = typeof src === "string" ? src : pretty(src, width);
  const lines = code.split("\n").map((l) => {
    let out = "";
    let at = 0;
    for (const m of l.matchAll(PART)) {
      out += esc(l.slice(at, m.index));
      at = m.index + m[0].length;
      if (m[1]) out += `<i class="${m[2] ? "p" : "s"}">${esc(m[1])}</i>${m[2] ? `<i class="u">${esc(m[2])}</i>` : ""}`;
      else out += `<i class="${m[3] ? "n" : "u"}">${esc(m[0])}</i>`;
    }
    return out + esc(l.slice(at));
  });
  return { lang: "json", code, lines };
}
