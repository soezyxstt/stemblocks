/** On which side of a thing its words stand, or which tone it takes: a word, or a formula that gives one. */
import { nearest, parse, type Ast, type Fn, type Scope } from "./expr.ts";
import { TONES } from "./form.ts";
import type { Tone } from "./look.ts";
import { tryCompile } from "./model.ts";
import type { Issue } from "./types.ts";

export type Side = "left" | "right" | "top" | "bottom" | "center";
const WORDS: readonly (Side | "auto")[] = ["auto", "left", "right", "top", "bottom", "center"];

/** Replaces free words in result positions (ternary branches and pick choices) with their index. */
function putWords(n: Ast, words: readonly string[], free: (s: string) => boolean): Ast {
  if (n.k === "sym") return free(n.name) && words.includes(n.name) ? { k: "num", v: words.indexOf(n.name) } : n;
  if (n.k === "cond") return { ...n, c: n.c, a: putWords(n.a, words, free), b: putWords(n.b, words, free) };
  if (n.k === "call" && n.fn === "pick" && n.args.length >= 2) {
    return { ...n, args: [n.args[0], ...n.args.slice(1).map((a) => putWords(a, words, free))] };
  }
  return n;
}

/** Reads a side. The result gives undefined where the picture may choose. */
export function compileSide(src: string | number | undefined, scope: Scope, path: string, issues: Issue[], deps?: Set<number>): (e: Float64Array) => Side | undefined {
  if (src === undefined || src === "auto") return () => undefined;
  if (WORDS.includes(src as Side)) return () => src as Side;
  // The words may stand in quotes
  if (typeof src === "string") src = src.replace(/(["'])(auto|left|right|top|bottom|center)\1/g, "$2");
  const free = (n: string) => scope.find(n) === undefined && !scope.rows.has(n);
  let f: Fn | undefined;
  try {
    const ast = putWords(parse(src), WORDS, free);
    if (ast.k === "sym" && free(ast.name)) {
      const near = nearest(ast.name, WORDS);
      issues.push({ level: "error", path, message: `"${ast.name}" is not a side`, hint: `${near ? `Did you mean "${near}"?` : `Use ${WORDS.join(", ")}.`} A formula works too: "x < 0 ? left : right"` });
      return () => undefined;
    }
    const c = tryCompile(ast, scope, path, issues, String(src));
    c?.deps.forEach((d) => deps?.add(d));
    f = c?.f;
  } catch {
    // Says what is wrong with it
    tryCompile(src, scope, path, issues);
  }
  return (e) => {
    const w = WORDS[Math.round(f?.(e) ?? 0)] ?? "auto";
    return w === "auto" ? undefined : w;
  };
}

/** Reads a tone formula. Returns undefined when `src` is absent or a plain static tone name. */
export function compileTone(
  src: string | number | undefined,
  ownTones: readonly string[],
  scope: Scope,
  path: string,
  issues: Issue[],
  deps?: Set<number>,
): ((e: Float64Array) => Tone) | undefined {
  if (src === undefined) return undefined;
  const words = ownTones.length ? [...new Set<string>([...TONES, ...ownTones])] : (TONES as readonly string[]);
  if (typeof src === "string" && words.includes(src)) return undefined;
  const text = typeof src === "string"
    ? src.replace(/(["'])([A-Za-z_][A-Za-z0-9_-]*)\1/g, (m, _q, w) => (words.includes(w) ? w : m))
    : src;
  const free = (n: string) => scope.find(n) === undefined && !scope.rows.has(n);
  let f: Fn | undefined;
  try {
    const ast = putWords(parse(text), words, free);
    if (ast.k === "sym" && free(ast.name)) {
      const near = nearest(ast.name, words);
      issues.push({ level: "error", path, message: `"${ast.name}" is not a tone`, hint: `${near ? `Did you mean "${near}"?` : `Use ${words.join(", ")}.`} A formula works too: "x < 0 ? cold : hot"` });
      return () => "ink";
    }
    const c = tryCompile(ast, scope, path, issues, String(src));
    c?.deps.forEach((d) => deps?.add(d));
    f = c?.f;
  } catch {
    tryCompile(text, scope, path, issues);
  }
  const last = words.length - 1;
  return (e) => {
    const v = f ? f(e) : 0;
    const i = Number.isFinite(v) ? Math.round(v) : 0;
    return words[i < 0 ? 0 : i > last ? last : i] as Tone;
  };
}
