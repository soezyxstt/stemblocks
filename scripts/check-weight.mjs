// What a first visit to a page loads before its model runs, zipped: the page, its scripts, styles and fonts.
// More than a tenth above the numbers in weight.json fails. Usage: pnpm build:site && pnpm check:weight [--write]
import fs from "node:fs";
import zlib from "node:zlib";

const dist = new URL("../apps/site/dist/", import.meta.url);
const file = new URL("weight.json", import.meta.url);
const kB = (page) => {
  const html = fs.readFileSync(new URL(`${page}index.html`, dist));
  // The page names all that it needs: scripts/finish.ts of the site follows the imports. The styles are in the page itself
  const names = new Set([...html.toString().matchAll(/\/assets\/([\w.-]+\.js)\b|<link[^>]*href="[^"]*\/assets\/([\w.-]+\.woff2)/g)].map((m) => m[1] ?? m[2]));
  if (names.size < 5) throw new Error(`/${page} names hardly any files`);
  const size = (name) => {
    const data = fs.readFileSync(new URL(`assets/${name}`, dist));
    return name.endsWith(".woff2") ? data.length : zlib.gzipSync(data).length;
  };
  return Math.round([...names].reduce((sum, name) => sum + size(name), zlib.gzipSync(html).length) / 1000);
};
const old = JSON.parse(fs.readFileSync(file, "utf8"));
const now = Object.fromEntries(Object.keys(old).map((page) => [page, kB(page)]));
if (process.argv.includes("--write")) fs.writeFileSync(file, `${JSON.stringify(now, null, 2)}\n`);
else for (const [page, size] of Object.entries(now)) {
  const over = size > old[page] * 1.1;
  console.log(`${over ? "TOO HEAVY" : "good"}  /${page}  ${size} kB, was ${old[page]} kB`);
  if (over) process.exitCode = 1;
}
if (process.exitCode) console.error("Load less at the start, or run `pnpm check:weight --write` and say why in the commit.");
