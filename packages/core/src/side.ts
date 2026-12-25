/** On which side of a thing its words stand: a word, or a formula that gives one, as in `mode < 0.5 ? left : right`. */
import { nearest, parse, type Ast, type Fn, type Scope } from "./expr.ts";
import { tryCompile } from "./model.ts";
import type { Issue } from "./types.ts";

export type Side = "left" | "right" | "top" | "bottom" | "center";
const WORDS: readonly (Side | "auto")[] = ["auto", "left", "right", "top", "bottom", "center"];

/** Reads a side. The result gives undefined where the picture may choose. */
export function compileSide(src: string | number | undefined, scope: Scope, path: string, issues: Issue[], deps?: Set<number>): (e: Float64Array) => Side | undefined {
  if (src === undefined || src === "auto") return () => undefined;
  if (WORDS.includes(src as Side)) return () => src as Side;
  // The words may stand in quotes
  if (typeof src === "string") src = src.replace(/(["'])(auto|left|right|top|bottom|center)\1/g, "$2");
  const free = (n: string) => scope.find(n) === undefined && !scope.rows.has(n);
  const put = (n: Ast): Ast => {
    if (n.k === "sym") return free(n.name) && WORDS.includes(n.name as Side) ? { k: "num", v: WORDS.indexOf(n.name as Side) } : n;
    if (n.k === "cond") return { ...n, c: put(n.c), a: put(n.a), b: put(n.b) };
    return n;
  };
  let f: Fn | undefined;
  try {
    const ast = put(parse(src));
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
