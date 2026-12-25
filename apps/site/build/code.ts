/**
 * Code is coloured once, at build time. The browser only gets HTML with short class names, and
 * code.css gives them their colours in the light and the dark theme.
 */
import { bundledLanguages, createHighlighter, type BundledLanguage, type ThemeRegistration } from "shiki";
import type { Plugin } from "vite";
import { pictureOf } from "./live.ts";

export type Snippet = { lang: string; code: string; /** HTML of each line */ lines: string[]; add?: number[]; del?: number[]; hl?: number[] };
export const MANAGERS = ["pnpm", "npm", "yarn", "bun"] as const;
export type Pm = Record<(typeof MANAGERS)[number], Snippet>;

// The theme only sorts words into kinds. Each colour below stands for one class
const KIND = { "#000001": "k", "#000002": "s", "#000003": "n", "#000004": "f", "#000005": "p", "#000006": "c", "#000007": "u" } as Record<string, string>;
const theme: ThemeRegistration = {
  name: "stem", type: "light", fg: "#000000", bg: "#ffffff",
  settings: [
    { settings: { foreground: "#000000", background: "#ffffff" } },
    { scope: ["punctuation", "meta.brace", "keyword.operator"], settings: { foreground: "#000007" } },
    { scope: ["keyword", "storage", "keyword.control", "entity.name.tag", "variable.language"], settings: { foreground: "#000001" } },
    { scope: ["string", "punctuation.definition.string", "markup.inline.raw"], settings: { foreground: "#000002" } },
    { scope: ["constant", "constant.numeric", "constant.language", "constant.other.option", "variable.parameter.option"], settings: { foreground: "#000003" } },
    { scope: ["entity.name.function", "support.function", "entity.name.type", "support.class", "support.type.primitive", "entity.name.command", "entity.name.section", "markup.heading"], settings: { foreground: "#000004" } },
    { scope: ["support.type.property-name", "punctuation.support.type.property-name", "entity.other.attribute-name", "variable.other.property", "meta.object-literal.key", "entity.name.tag.yaml", "support.type.property-name.css"], settings: { foreground: "#000005" } },
    { scope: ["comment", "punctuation.definition.comment"], settings: { foreground: "#000006" } },
    { scope: ["punctuation.section.embedded", "meta.embedded"], settings: { foreground: "#000007" } },
  ],
};
let shiki: ReturnType<typeof createHighlighter> | undefined;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const span = (v: string | undefined): number[] | undefined => {
  const out = (v ?? "").split(",").filter(Boolean).flatMap((r) => {
    const [a, b = a] = r.split("-").map(Number);
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  });
  return out.length ? out : undefined;
};

export async function highlight(lang: string, src: string, o: { hl?: string; diff?: boolean } = {}): Promise<Snippet> {
  shiki ??= createHighlighter({ themes: [theme], langs: [] });
  const h = await shiki;
  const id = lang === "sh" || lang === "shell" ? "bash" : lang === "jsonc" ? "jsonc" : lang;
  const known = id in bundledLanguages;
  if (known && !h.getLoadedLanguages().includes(id)) await h.loadLanguage(id as BundledLanguage);
  let code = src.replace(/\n+$/, "");
  const [add, del]: [number[], number[]] = [[], []];
  if (o.diff || lang === "diff") {
    code = code.split("\n").map((l, i) => {
      if (l[0] === "+") add.push(i + 1);
      if (l[0] === "-") del.push(i + 1);
      return /^[+\- ]/.test(l) ? l.slice(1) : l;
    }).join("\n");
  }
  const rows = known ? h.codeToTokensBase(code, { lang: id as BundledLanguage, theme: theme }) : code.split("\n").map((content) => [{ content, color: "" }]);
  const lines = rows.map((row) => {
    // Neighbours of the same kind become one element
    const runs: [string, string][] = [];
    for (const t of row) {
      const k = KIND[t.color?.toLowerCase() ?? ""] ?? "";
      const last = runs.at(-1);
      if (last && (last[0] === k || !t.content.trim())) last[1] += t.content;
      else runs.push([k, t.content]);
    }
    return runs.map(([k, s]) => (k ? `<i class="${k}">${esc(s)}</i>` : esc(s))).join("");
  });
  // A copy of a diff is the new code, not both
  const kept = del.length ? code.split("\n").filter((_, i) => !del.includes(i + 1)).join("\n") : code;
  return { lang, code: kept, lines, ...(add.length && { add }), ...(del.length && { del }), ...(span(o.hl) && { hl: span(o.hl) }) };
}

/** The same command for each package manager, written for pnpm. */
export function managers(cmd: string): Record<(typeof MANAGERS)[number], string> {
  const each = (f: (l: string) => string) => cmd.trim().split("\n").map(f).join("\n");
  const to = (add: string, dev: string, dlx: string, install: string, run: string) => each((l) => l
    .replace(/^pnpm add (-D )?/, (_, d) => `${add} ${d ? `${dev} ` : ""}`)
    .replace(/^pnpm dlx /, `${dlx} `)
    .replace(/^pnpm install$/, install)
    .replace(/^pnpm (?=[a-z])/, `${run} `));
  return { pnpm: cmd.trim(), npm: to("npm install", "-D", "npx", "npm install", "npm run"), yarn: to("yarn add", "-D", "yarn dlx", "yarn install", "yarn"), bun: to("bun add", "-d", "bunx", "bun install", "bun run") };
}
export async function forManagers(cmd: string): Promise<Pm> {
  return Object.fromEntries(await Promise.all(Object.entries(managers(cmd)).map(async ([k, v]) => [k, await highlight("sh", v)]))) as Pm;
}

/** Reads what stands after the language of a fence: file="a.tsx" {1,3-5} diff wrap pm live */
export function metaOf(meta = "") {
  return {
    file: /(?:file|title)="([^"]*)"/.exec(meta)?.[1],
    hl: /\{([\d,\s-]+)\}/.exec(meta)?.[1].replace(/\s/g, ""),
    diff: /(^|\s)diff(\s|$)/.test(meta), wrap: /(^|\s)wrap(\s|$)/.test(meta), pm: /(^|\s)pm(\s|$)/.test(meta), live: /(^|\s)live(\s|$)/.test(meta),
  };
}
type Node = { type: string; tagName?: string; name?: string; value?: string; children?: Node[]; properties?: Record<string, unknown>; attributes?: unknown[]; data?: { meta?: string } };
/** Turns each fence of an MDX page into <CodeBlock>. */
export const rehypeCode = () => async (tree: Node) => {
  const todo: Promise<void>[] = [];
  const walk = (n: Node) => {
    const code = n.tagName === "pre" ? n.children?.[0] : undefined;
    if (code?.tagName === "code") {
      todo.push((async () => {
        const src = code.children?.map((c) => c.value ?? "").join("") ?? "";
        const lang = /language-(\S+)/.exec(((code.properties?.className as string[]) ?? []).join(" "))?.[1] ?? "text";
        const m = metaOf(code.data?.meta);
        const attr = (name: string, value: unknown) => ({ type: "mdxJsxAttribute", name, value });
        const attributes = [attr("data", JSON.stringify(m.pm ? { pm: await forManagers(src) } : await highlight(lang, src, m)))];
        if (m.file) attributes.push(attr("file", m.file));
        if (m.live) attributes.push(attr("still", pictureOf(src)));
        if (m.wrap) attributes.push(attr("wrap", null));
        Object.assign(n, { type: "mdxJsxFlowElement", name: m.live ? "LiveCode" : "CodeBlock", attributes, children: [], tagName: undefined, properties: undefined });
      })());
      return;
    }
    n.children?.forEach(walk);
  };
  walk(tree);
  await Promise.all(todo);
};

/**
 * In a component, snippet("tsx", `...`) and packages(`pnpm add x`) are coloured during the build.
 * They need a plain template without ${}, because nothing runs yet at that time.
 */
export const snippets = (): Plugin => ({
  name: "stemblocks-snippets",
  enforce: "pre",
  async transform(src, id) {
    if (!/\.tsx?($|\?)/.test(id) || !/\b(snippet|packages)\(/.test(src) || id.includes("/ui/code")) return null;
    let out = "";
    let at = 0;
    for (const m of src.matchAll(/\b(?:snippet\(\s*"([\w-]+)",\s*|packages\(\s*)`((?:[^`\\$]|\\.|\$(?!\{))*)`(?:,\s*"([^"]*)")?\s*\)/g)) {
      const code = m[2].replace(/\\([`$\\])/g, "$1");
      const { hl, diff } = metaOf(m[3]);
      out += src.slice(at, m.index) + JSON.stringify(m[1] ? await highlight(m[1], code, { hl, diff }) : { pm: await forManagers(code) });
      at = m.index + m[0].length;
    }
    return at ? { code: out + src.slice(at), map: null } : null;
  },
});
