/**
 * Checks and draws the blocks that differ from a commit: node scripts/draw-changed-blocks.mjs main out
 * Writes one PNG for each block and a page with all of them. In GitHub Actions it also writes the summary.
 */
import { execFile, execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const [base = "main", folder = "pictures"] = process.argv.slice(2);
const out = resolve(folder);
const root = fileURLToPath(new URL("..", import.meta.url));
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
const changed = git("diff", "--name-only", "--diff-filter=d", "-z", base, "--", "blocks/json/*.json");
const fresh = git("ls-files", "--others", "--exclude-standard", "-z", "--", "blocks/json/*.json");

// Names and messages come from a pull request. They are text, never markup.
const esc = (s) => s.replace(/[&<>"'`|]/g, (c) => `&#${c.charCodeAt(0)};`);
const stem = (...args) => new Promise((done) => {
  execFile(process.execPath, ["packages/core/src/cli.ts", ...args], { cwd: root, timeout: 120_000 }, (e, stdout, stderr) => {
    done({ ok: !e, text: `${stdout}${stderr}`.trim() || (e?.message ?? "") });
  });
});

mkdirSync(out, { recursive: true });
const page = [];
const summary = ["## Changed blocks", ""];
let bad = false;

async function look(file) {
  const name = basename(file, ".json");
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return { name: file, ok: false, notes: "A file name has small letters, digits and hyphens only" };
  const picture = join(out, `${name}.png`);
  let story = false;
  try {
    story = JSON.parse(readFileSync(join(root, file), "utf8")).story?.length > 0;
  } catch { /* The check says what is wrong */ }
  const check = await stem("check", file);
  const draw = await stem("render", file, ...(story ? ["--beats"] : []), "-o", picture);
  return { name, picture, ok: check.ok && draw.ok, notes: [check.text, draw.text].filter(Boolean).join("\n") };
}
const files = [...new Set([...changed, ...fresh])];
const seen = [];
let next = 0;
await Promise.all(Array.from({ length: Math.min(3, availableParallelism()) }, async () => {
  while (next < files.length) {
    const i = next++;
    seen[i] = await look(files[i]);
  }
}));
for (const { name, picture, ok, notes } of seen) {
  bad ||= !ok;
  console.log(notes);
  summary.push(`### ${esc(name)}: ${ok ? "passes" : "fails"}`, "", `<pre>${esc(notes)}</pre>`, "");
  page.push(`<h2>${esc(name)}</h2><pre>${esc(notes)}</pre>`);
  if (picture && existsSync(picture)) page.push(`<img alt="Every beat of ${name}" src="data:image/png;base64,${readFileSync(picture, "base64")}">`);
}
if (!page.length) summary.push("No block to draw.");
else writeFileSync(join(out, "blocks.html"), `<!doctype html><html lang="en"><meta charset="utf-8"><title>Changed blocks</title><style>body{font:16px/1.5 system-ui;margin:2rem;color:#1c2123;background:#fff}img{max-width:100%}pre{white-space:pre-wrap;color:#566066}</style><h1>Changed blocks</h1>${page.join("\n")}</html>\n`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join("\n")}\n`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `drawn=${page.length > 0}\n`);
if (bad) process.exitCode = 1;
