/** After the build: puts the files into dist, and adds what only a static host needs. */
import sharp from "sharp";
import { outline } from "./outline.ts";
import { readdirSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { docs, elements, blocks, paths } from "../build/content.ts";
import { BASE, ORIGIN, REPO, ROOT } from "../build/site.ts";
import { today } from "../src/release.ts";

const from = new URL(".react-router/build/client/", ROOT);
const dist = new URL("dist/", ROOT);
rmSync(dist, { recursive: true, force: true });
cpSync(from, dist, { recursive: true });
// With a base path the pages are written below it, but a host serves dist itself at that path
if (BASE !== "/") {
  const below = new URL(`.${BASE}`, dist);
  if (existsSync(below)) {
    cpSync(below, dist, { recursive: true });
    rmSync(new URL(`./${BASE.split("/")[1]}/`, dist), { recursive: true, force: true });
  }
}
// The page for an unknown address has to work anywhere, so it runs no script of the router
const lost = readFileSync(new URL("404/index.html", dist), "utf8");
writeFileSync(new URL("404.html", dist), lost.replace(/<script(?![^>]*>\(function)[\s\S]*?<\/script>/g, "").replace(/<link rel="modulepreload"[^>]*>/g, "").replace(/<link rel="canonical"[^>]*>/, '<meta name="robots" content="noindex"/>'));
rmSync(new URL("404/", dist), { recursive: true, force: true });
rmSync(new URL("__spa-fallback.html", dist), { force: true });

const full = (p: string) => `${ORIGIN}${BASE}${p.slice(1)}${p === "/" ? "" : "/"}`;
const pages = paths().filter((p) => p !== "/404");
// The first scene is already in the HTML. Fetch its model and renderer alongside the router.
const assets = readdirSync(new URL("assets/", dist));
const scripts = assets.filter((f) => f.endsWith(".js"));
const renderer = (entry: string) => {
  const file = scripts.find((f) => f.startsWith(entry + "-"));
  return file && readFileSync(new URL("assets/" + file, dist), "utf8").match(/import\([`"']\.\/(live-[\w-]+\.js)[`"']\)/)?.[1];
};
const home = renderer("home");
const live = renderer("wake");

const lines = await outline(new URL("stills/hero-light.webp", dist));
// No script means a complete drawing. Subsequent visits skip the pen stroke.
const drawing = `<script>(function(d){try{if(localStorage.engineDrawn)return;localStorage.engineDrawn="1"}catch{}d.dataset.trace="";d.toggleAttribute("data-hidden",document.hidden);document.addEventListener("visibilitychange",function(){d.toggleAttribute("data-hidden",document.hidden)})})(document.documentElement)</script>`;
// A small first layer fills the first scene while its full still travels. Bound the cost per page.
const underlay = async (html: string, id: string) => {
  const figure = html.match(new RegExp(`<figure[^>]*data-stem="${id}"[^>]*>`))?.[0];
  const name = figure?.match(/--still-light:url\([^)]*\/stills\/([\w-]+)-light\.webp\)/)?.[1];
  if (!name) return "";
  const small = async (theme: string) => {
    const source = new URL(`stills/${name}-${theme}.webp`, dist);
    for (const width of [480, 320, 200]) {
      const bytes = await sharp(source.pathname).resize(width).webp({ quality: 65 }).toBuffer();
      if (bytes.length < 6400) return `url(data:image/webp;base64,${bytes.toString("base64")})`;
    }
    return "none";
  };
  const scene = `[data-stem="${id}"] [data-slot="stem-scene"]:not([data-live])`;
  return `<style>${scene}{background-image:var(--still-light),${await small("light")}}[data-theme="dark"] ${scene}{background-image:var(--still-dark),${await small("dark")}}</style>`;
};
for (const path of pages) {
  const file = new URL(path === "/" ? "index.html" : path.slice(1) + "/index.html", dist);
  if (!existsSync(file)) continue;
  const html = readFileSync(file, "utf8");
  const ids = [...html.matchAll(/data-stem="([\w-]+)"/g)].map((m) => m[1]);
  if (!ids.length) continue;
  const hints = new Set([path === "/" ? home : live, scripts.find((f) => f.startsWith("scene-")), ...ids.map((id) => scripts.find((f) => f.startsWith(id + "-")))]);
  const links = [...hints].filter(Boolean).map((f) => `<link rel="modulepreload" href="${BASE}assets/${f}"/>`).join("");
  const page = path === "/" ? html.replace(/(<svg class="engine-lines"[^>]*>)/, `$1<use href="#engine-contours" opacity=".22"/><g id="engine-contours">${lines}</g>`) : html;
  writeFileSync(file, page.replace("</head>", links + (path === "/" ? drawing : await underlay(html, ids[0])) + "</head>"));
}
writeFileSync(new URL("sitemap.xml", dist), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map((p) => `<url><loc>${full(p)}</loc></url>`).join("\n")}\n</urlset>\n`);
writeFileSync(new URL("robots.txt", dist), `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}${BASE}sitemap.xml\n`);
writeFileSync(new URL(".nojekyll", dist), "");

// For agents: each page of the docs as Markdown, the documents, the schema and the skill
const file = (p: string, data: string | Buffer) => {
  const u = new URL(p, dist);
  mkdirSync(new URL("./", u), { recursive: true });
  writeFileSync(u, data);
};
const at = (p: string) => `${ORIGIN}${BASE}${p}`;
const md = docs().map((d) => {
  const src = today(readFileSync(new URL(`content/docs/${d.file}`, ROOT), "utf8")).replace(/^---[\s\S]*?\n---\n*/, "");
  const text = `# ${d.title}\n\n${d.description ? `${d.description}\n\n` : ""}${src}`;
  file(`docs/${d.path || "index"}.md`, text);
  return { d, text };
});
for (const b of blocks()) file(`blocks/${b.id}.json`, readFileSync(new URL(`blocks/json/${b.id}.json`, REPO)));
file("schema.json", readFileSync(new URL("packages/core/schema.json", REPO)));
file("skill.md", readFileSync(new URL("skills/stemblocks/SKILL.md", REPO)));
file("llms.txt", `# StemBlocks

> Working physics models for engineering students. One JSON document holds the equations, the 3D scene, the plots and the story. React 19, MIT licence.

## Docs

${md.map(({ d }) => `- [${d.title}](${at(`docs/${d.path || "index"}.md`)})${d.description ? `: ${d.description}` : ""}`).join("\n")}

## For agents

- [Skill](${at("skill.md")}): how to write, check and edit a block
- [JSON Schema](${at("schema.json")}): the format of a document
- [All docs in one file](${at("llms-full.txt")})

## Blocks

${blocks().map((b) => `- [${b.title}](${at(`blocks/${b.id}.json`)}): ${b.about}`).join("\n")}

## Elements of a scene

${elements().map((e) => `- [${e.type}](${full(`/elements/${e.type}`)}): ${e.doc}`).join("\n")}
`);
file("llms-full.txt", md.map((m) => m.text).join("\n\n---\n\n"));
console.log(`dist: ${pages.length} pages at ${ORIGIN}${BASE}`);
