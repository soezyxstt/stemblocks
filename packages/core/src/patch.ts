/**
 * How a document changes: JSON Merge Patch (RFC 7386), where null deletes, with one addition.
 * A list can be patched by key as well: story beats by id, other lists by position.
 */
import type { StemDoc } from "./types.ts";

export type Patch = { [key: string]: unknown };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const idOf = (v: unknown) => (isObj(v) && typeof v.id === "string" ? v.id : undefined);
const UNSAFE = new Set(["__proto__", "constructor", "prototype"]);

export function merge(target: unknown, patch: unknown): unknown {
  if (!isObj(patch)) return patch;
  if (Array.isArray(target)) return mergeList(target, patch);
  const out: Record<string, unknown> = isObj(target) ? { ...target } : {};
  for (const [k, v] of Object.entries(patch)) {
    if (UNSAFE.has(k)) continue;
    if (v === null) delete out[k];
    else out[k] = merge(out[k], v);
  }
  return out;
}
function mergeList(list: readonly unknown[], patch: Record<string, unknown>): unknown[] {
  // An empty list takes its kind from the keys it is given
  const named = list.some((x) => idOf(x) !== undefined) || (!list.length && Object.keys(patch).some((k) => !/^\d+$/.test(k)));
  const out: unknown[] = [...list];
  const gone = new Set<number>();
  for (const [k, v] of Object.entries(patch)) {
    const at = named ? out.findIndex((x) => idOf(x) === k) : /^\d+$/.test(k) ? Math.min(+k, out.length) : -1;
    if (v === null) {
      if (at >= 0) gone.add(at);
    } else if (at < 0 || at >= out.length) out.push(merge(undefined, named && isObj(v) ? { id: k, ...v } : v));
    else out[at] = merge(out[at], v);
  }
  return out.filter((_, i) => !gone.has(i));
}
/** Lists that may be missing from a document and still be patched by key. */
const LISTS = ["story", "events", "checks", "readouts"];
export const applyPatch = (doc: StemDoc, patch: Patch): StemDoc => {
  const base: Record<string, unknown> = { ...doc };
  for (const k of LISTS) if (isObj(patch[k]) && base[k] === undefined) base[k] = [];
  return merge(base, patch) as StemDoc;
};

/** The patch that turns one document into another. */
export function diff(a: unknown, b: unknown): Patch {
  const out: Patch = {};
  if (!isObj(a) || !isObj(b)) return out;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!(k in b)) out[k] = null;
    else if (!(k in a)) out[k] = b[k];
    else if (isObj(a[k]) && isObj(b[k])) {
      const d = diff(a[k], b[k]);
      if (Object.keys(d).length) out[k] = d;
    } else if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out[k] = b[k];
  }
  return out;
}

const ROWS = new Set(["params", "vars", "fns", "states", "fields", "events", "nodes", "plots", "equations", "story", "checks"]);
/** JSON on one line, with room around what is inside braces. */
const flat = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(flat).join(", ")}]`;
  if (typeof v !== "object" || !v) return JSON.stringify(v);
  const rows = Object.entries(v).flatMap(([k, x]) => (x === undefined ? [] : `${JSON.stringify(k)}: ${flat(x)}`));
  return rows.length ? `{ ${rows.join(", ")} }` : "{}";
};
/**
 * A document as text, the way the files are kept: one line for each parameter, node or beat. A small
 * edit then shows up as a small difference.
 */
export function print(doc: object): string {
  const out: string[] = [];
  for (const [k, v] of Object.entries(doc)) {
    if (v === undefined) continue;
    const list = typeof v === "object" && v && Object.keys(v).length > 0 && (ROWS.has(k) || (k === "readouts" && Object.values(v).some((x) => typeof x === "object")));
    const rows = !list ? [] : Array.isArray(v) ? v.map((x) => `    ${flat(x)}`) : Object.entries(v).map(([n, x]) => `    ${JSON.stringify(n)}: ${flat(x)}`);
    out.push(`${list && out.length ? "\n" : ""}  ${JSON.stringify(k)}: ${list ? `${"[{"[+!Array.isArray(v)]}\n${rows.join(",\n")}\n  ${"]}"[+!Array.isArray(v)]}` : flat(v)}`);
  }
  return `{\n${out.join(",\n")}\n}\n`;
}
