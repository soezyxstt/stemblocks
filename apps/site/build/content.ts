/** Everything the site knows about its pages, read from the repository while it is built. */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { COMMON, DOC, MAPS, MATERIALS, NODES, TONES, type Field, type Fields } from "../../../packages/core/src/spec.ts";
import { Stem } from "../../../packages/core/src/stem.ts";
import { GROUPS } from "../src/elements/groups.ts";
import { BASE, ORIGIN, REPO, ROOT } from "./site.ts";

export type Heading = { id: string; text: string; level: number };
export type DocMeta = { path: string; file: string; title: string; description: string; order: number; group: string; toc: Heading[] };
export type FieldRow = { name: string; type: string; doc: string; req: boolean; values?: string[]; fields?: FieldRow[] };
export type ElementMeta = { type: string; doc: string; group: string; fields: FieldRow[] };
export type BlockMeta = { id: string; title: string; about: string; topics: string[]; aspect: number; nodes: string[] };
export type Entry = { kind: "Page" | "Docs" | "Section" | "Block" | "Element"; title: string; note: string; url: string; words: string };

const read = (u: URL) => readFileSync(u, "utf8");
const DOCS = new URL("content/docs/", ROOT);
const BLOCKS = new URL("blocks/json/", REPO);

export const slug = (s: string) => s.toLowerCase().replace(/`/g, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
const bare = (s: string) => s.replace(/`([^`]*)`/g, "$1").replace(/\*\*?([^*]+)\*\*?/g, "$1").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").trim();
/** Headings with an address of their own each, also when two have the same words. */
export function headings(src: string): Heading[] {
  const seen = new Map<string, number>();
  const body = src.replace(/^---[\s\S]*?\n---/, "").replace(/^(`{3,})[\s\S]*?^\1\s*$/gm, "");
  return [...body.matchAll(/^(#{2,3})\s+(.+?)\s*$/gm)].map((m) => {
    const id = slug(bare(m[2])) || "section";
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    return { id: n ? `${id}-${n}` : id, text: bare(m[2]), level: m[1].length };
  });
}
const front = (src: string): Record<string, string> => Object.fromEntries([...(/^---\n([\s\S]*?)\n---/.exec(src)?.[1] ?? "").matchAll(/^(\w+):\s*(.*?)\s*$/gm)].map((m) => [m[1], m[2].replace(/^(["'])(.*)\1$/, "$2")]));

/** Groups of the docs in the order of their first page. */
export function docs(): DocMeta[] {
  if (!existsSync(DOCS)) return [];
  const all = readdirSync(DOCS, { recursive: true }).map(String).filter((f) => f.endsWith(".mdx")).map((file): DocMeta => {
    const src = read(new URL(file, DOCS));
    const m = front(src);
    const path = file.replace(/\.mdx$/, "").replace(/(^|\/)index$/, "");
    return { path, file, title: m.title ?? path, description: m.description ?? "", order: Number(m.order ?? 999), group: m.group ?? "More", toc: headings(src) };
  });
  const first = new Map<string, number>();
  for (const d of all) first.set(d.group, Math.min(first.get(d.group) ?? Infinity, d.order));
  return all.sort((a, b) => first.get(a.group)! - first.get(b.group)! || a.group.localeCompare(b.group) || a.order - b.order || a.title.localeCompare(b.title));
}

export function blocks(): BlockMeta[] {
  return readdirSync(BLOCKS).filter((f) => f.endsWith(".json")).map((f) => {
    const d = JSON.parse(read(new URL(f, BLOCKS)));
    return { id: d.id, title: d.title, about: d.about.includes("{") ? new Stem(d, { calm: true }).about : d.about, topics: d.topics ?? [], aspect: d.view?.aspect ?? 1.6, nodes: [...new Set(Object.values(d.nodes as Record<string, { type: string }>).map((n) => n.type))].sort() };
  });
}

const NAMES: Record<Field["t"], string> = { expr: "number or formula", vec: "[x, y, z]", point: "[x, y]", span: "[from, to]", text: "text", string: "name", number: "number", bool: "true or false", enum: "one of", list: "list", map: "names and values", object: "object", any: "any" };
const typeOf = (x: Field): string => {
  const own = x.t === "list" && x.of ? `list of ${x.of.t === "expr" ? "numbers or formulas" : x.of.t === "enum" ? "words" : NAMES[x.of.t]}` : x.t === "map" && x.of ? `names, each with ${NAMES[x.of.t]}` : NAMES[x.t];
  return x.or ? `${own}, or ${typeOf(x.or)}` : own;
};
const NAMED: [readonly string[], string][] = [[MATERIALS, "material"], [TONES, "tone"], [MAPS, "colour map"]];
const inner = (x: Field): Fields | undefined => x.fields ?? (x.of && inner(x.of));
export const rows = (x: Fields): FieldRow[] => Object.entries(x).map(([name, v]) => {
  const values = v.values ?? v.of?.values;
  const named = NAMED.find(([l]) => l === values)?.[1];
  const sub = inner(v);
  return { name, type: named && v.t === "enum" ? `a ${named}` : typeOf(v), doc: v.doc ?? "", req: !!v.req, ...(values && { values: [...values] }), ...(sub && { fields: rows(sub) }) };
});
/** One entry for each type in the format, so a new type gets its page by itself. */
export function elements(): ElementMeta[] {
  const place = (t: string) => GROUPS.find((g) => g.types.includes(t))?.name ?? "More";
  const order = [...GROUPS.flatMap((g) => g.types), ...Object.keys(NODES)];
  return Object.entries(NODES).map(([type, n]) => ({ type, doc: n.doc, group: place(type), fields: rows(n.fields) })).sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
}
export const common = () => rows(COMMON);
export const sections = () => rows(DOC).filter((r) => r.name !== "$schema");

export function changelog(): { from: string; text: string }[] {
  const own = ["packages/core/CHANGELOG.md", "packages/react/CHANGELOG.md"].filter((f) => existsSync(new URL(f, REPO)));
  const from = existsSync(new URL("CHANGELOG.md", REPO)) ? ["CHANGELOG.md"] : own;
  return from.map((f) => ({ from: f, text: read(new URL(f, REPO)) }));
}
export const skill = () => read(new URL("skills/stemblocks/SKILL.md", REPO));

const PAGES: [string, string, string][] = [
  ["/", "Home", "What StemBlocks is"], ["/docs", "Docs", "Install, write and publish a block"], ["/blocks", "Blocks", "Models that are ready to use"], ["/elements", "Elements", "Every part a scene can hold"],
  ["/studio", "Studio", "Edit a block in the browser"], ["/skills", "Agent skill", "Teach a coding agent to write blocks"], ["/changelog", "Changelog", "What changed in each version"],
];
export function search(): Entry[] {
  const at = (p: string) => `/docs${p ? `/${p}` : ""}`;
  return [
    ...PAGES.map(([url, title, note]): Entry => ({ kind: "Page", title, note, url, words: "" })),
    ...docs().flatMap((d): Entry[] => [
      { kind: "Docs", title: d.title, note: d.description, url: at(d.path), words: d.group },
      ...d.toc.map((h): Entry => ({ kind: "Section", title: h.text, note: d.title, url: `${at(d.path)}#${h.id}`, words: "" })),
    ]),
    ...blocks().map((b): Entry => ({ kind: "Block", title: b.title, note: b.topics.join(", "), url: `/blocks/${b.id}`, words: `${b.id} ${b.about}` })),
    ...elements().map((e): Entry => ({ kind: "Element", title: e.type, note: e.doc, url: `/elements/${e.type}`, words: `${e.group} ${e.fields.map((f) => f.name).join(" ")}` })),
  ];
}
/** Each address of the site. All of them become files. */
export const paths = (): string[] => [
  "/", "/blocks", "/elements", "/studio", "/changelog", "/skills", "/404",
  ...docs().map((d) => `/docs${d.path ? `/${d.path}` : ""}`),
  ...blocks().map((b) => `/blocks/${b.id}`),
  ...elements().map((e) => `/elements/${e.type}`),
];

const MODULES: Record<string, () => unknown> = {
  "virtual:blocks": blocks, "virtual:docs": docs, "virtual:elements": elements, "virtual:search": search, "virtual:changelog": changelog, "virtual:skill": skill,
  "virtual:fields": () => ({ common: common(), sections: sections() }),
  "virtual:site": () => ({ base: BASE, origin: ORIGIN }),
};
/** Gives this data to the pages, and again when a file behind it changes. */
export const content = (): Plugin => ({
  name: "stemblocks-content",
  resolveId: (id) => (id in MODULES ? `\0${id}` : null),
  load(id) {
    const make = id[0] === "\0" ? MODULES[id.slice(1)] : undefined;
    return make ? `export default ${JSON.stringify(make())}` : null;
  },
  configureServer(server) {
    const watched = [DOCS, BLOCKS, new URL("CHANGELOG.md", REPO), new URL("skills/", REPO)].map((u) => fileURLToPath(u));
    server.watcher.add(watched.filter((f) => existsSync(f) && (statSync(f), true)));
    const again = (file: string) => {
      if (!watched.some((w) => file.startsWith(w))) return;
      for (const env of Object.values(server.environments)) for (const k in MODULES) {
        const m = env.moduleGraph.getModuleById(`\0${k}`);
        if (m) env.moduleGraph.invalidateModule(m);
      }
      server.ws.send({ type: "full-reload" });
    };
    for (const e of ["add", "change", "unlink"] as const) server.watcher.on(e, again);
  },
});
/** The same addresses for headings as in the table of contents. */
type Hast = { type: string; tagName?: string; value?: string; name?: string; properties?: Record<string, unknown>; children?: Hast[] };
export const rehypeIds = () => (tree: Hast) => {
  const seen = new Map<string, number>();
  const text = (n: Hast): string => n.value ?? n.children?.map(text).join("") ?? "";
  const walk = (n: Hast) => {
    if (/^h[23]$/.test(n.tagName ?? "")) {
      const id = slug(text(n)) || "section";
      const k = seen.get(id) ?? 0;
      seen.set(id, k + 1);
      n.properties = { ...n.properties, id: k ? `${id}-${k}` : id };
    } else n.children?.forEach(walk);
  };
  walk(tree);
};
