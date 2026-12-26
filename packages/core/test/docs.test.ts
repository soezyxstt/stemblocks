import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { NODES } from "../src/spec.ts";
import type { StemDoc } from "../src/types.ts";
import { STILL, startOf } from "../../../apps/site/src/stills.ts";
import { Stem } from "../src/stem.ts";
import { liveDocs, pictureOf } from "../../../apps/site/build/live.ts";

// The docs fall behind without a sound: a new package, tool, command or element works without a word about it
const root = new URL("../../../", import.meta.url);
const docs = new URL("apps/site/content/docs/", root);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");
const pages = readdirSync(docs, { recursive: true }).map(String).filter((f) => f.endsWith(".mdx")).map((file) => ({ file, src: readFileSync(new URL(file, docs), "utf8") }));
const page = (file: string) => pages.find((p) => p.file === file)!.src;
const missing = (names: Iterable<string>, src: string, as = (n: string) => `\`${n}\``) => [...new Set(names)].filter((n) => !src.includes(as(n)));

test("each live document of the docs passes the checker", () => {
  const live = pages.flatMap(({ file, src }) => [...src.matchAll(/^```json [^\n]*\blive\b[^\n]*\n([\s\S]*?)^```/gm)].map((m) => ({ file, doc: JSON.parse(m[1]) as StemDoc })));
  assert.ok(live.length > 10);
  for (const { file, doc } of live) assert.deepEqual(check(doc).issues.filter((i) => i.level === "error").map((i) => `${i.path}: ${i.message}`), [], file);
});
test("each document that runs in the docs gets a picture to stand in for it", () => {
  const drawn = new Set(liveDocs().map((d) => d.name));
  const fences = pages.flatMap(({ src }) => [...src.matchAll(/^[ \t]*```json [^\n]*\blive\b[^\n]*\n([\s\S]*?)^[ \t]*```/gm)].map((m) => pictureOf(m[1])));
  const steps = pages.flatMap(({ src }) => [...src.matchAll(/<Tutorial step=\{(\d+)\}/g)].map((m) => `doc-first-${m[1]}`));
  assert.ok(fences.length > 10 && steps.length > 2);
  assert.deepEqual([...fences, ...steps, "doc-spanish"].filter((n) => !drawn.has(n)), []);
  assert.equal(pictureOf('{ "a": [1, 2] }\n'), pictureOf('{"a":[1,2]}'), "spaces do not count");
});
test("the docs name each published package, tool, command and element", () => {
  const packages = readdirSync(new URL("packages/", root)).map((d) => JSON.parse(read(`packages/${d}/package.json`)) as { name: string; private?: boolean }).filter((p) => !p.private).map((p) => p.name);
  assert.deepEqual(missing(packages, page("installation.mdx")), []);
  assert.deepEqual(missing([...read("packages/mcp/src/server.ts").matchAll(/"(stem_[a-z]+)"/g)].map((m) => m[1]), page("agents/mcp.mdx")), []);
  const help = read("packages/core/src/cli.ts").matchAll(/^ {2}([a-z]+)(?: [<[][^\n]*?)? {2,}[A-Z]/gm);
  assert.deepEqual(missing([...help].map((m) => m[1]), page("reference/cli.mdx"), (n) => `\n## ${n}\n`), []);
  const all = pages.map((p) => p.src).join("\n");
  assert.deepEqual(Object.keys(NODES).filter((t) => !all.includes(`/elements/${t})`) && !all.includes(`"type": "${t}"`) && !all.includes(`\`${t}\``)), []);
});
test("links between pages of the docs lead somewhere", () => {
  const known = new Set(pages.map((p) => `/docs/${p.file.replace(/\.mdx$/, "").replace(/(^|\/)index$/, "")}`.replace(/\/$/, "")));
  const blocks = new Set(readdirSync(new URL("blocks/json/", root)).map((f) => f.replace(".json", "")));
  const lost = pages.flatMap(({ file, src }) => [...src.matchAll(/\]\((\/[^)#\s]*)/g)].map((m) => m[1].replace(/\/$/, "")).filter((l) => {
    const [, kind, name] = l.split("/");
    return kind === "docs" ? !known.has(l) : name !== undefined && (kind === "blocks" ? !blocks.has(name) : kind === "elements" && !(name in NODES));
  }).map((l) => `${file}: ${l}`));
  assert.deepEqual(lost, []);
});
test("a card shows its best moment, and the page of a block opens at the start", () => {
  for (const [id, t] of Object.entries(STILL)) {
    const stem = new Stem(JSON.parse(read(`blocks/json/${id}.json`)), { calm: true });
    assert.ok(t > 0 && t <= stem.duration, `${id}: ${t} is in its run of ${stem.duration}`);
    assert.equal(stem.t, 0, id);
    assert.equal(startOf(id), `start-${id}`, "the picture that waits for the model is not the one of the card");
  }
  assert.equal(startOf("curl"), "curl", "without a best moment one picture serves both");
});
test("a command in the docs prints what the page says", async () => {
  const cli = fileURLToPath(new URL("packages/core/src/cli.ts", root)), here = fileURLToPath(root);
  const lost = await Promise.all(pages.flatMap(({ file, src }) => {
    const files = [...src.matchAll(/^```json title="([\w-]+\.json)"[^\n]*\n([\s\S]*?)^```/gm)];
    // One command, a few words at most, and then its output. Pictures take long and have a test of their own
    return [...src.matchAll(/^```sh[^\n]*\n(?:pnpm stem|npx stemblocks) ((?!render|patch)[^\n]*)\n```\n[^`]{0,400}?```txt[^\n]*\n([\s\S]*?)```/gm)].map(async (m) => {
      const dir = mkdtempSync(join(tmpdir(), "stem-docs-"));
      for (const f of files) if (f.index < m.index) writeFileSync(join(dir, f[1]), f[2]);
      const args = [...m[1].matchAll(/"([^"]*)"|(\S+)/g)].map((a) => a[1] ?? a[2].replace(/^blocks\/json\//, `${here}blocks/json/`));
      const out = await new Promise<string>((done) => execFile(process.execPath, [cli, ...args], { cwd: dir }, (_, a, b) => done((a + b).replaceAll(here, ""))));
      rmSync(dir, { recursive: true });
      return m[2].split("\n").map((l) => l.trim()).filter((l) => l && l !== "..." && !out.includes(l)).map((l) => `${file}: ${m[1]} does not print "${l}"`);
    });
  }));
  assert.ok(lost.length > 6, `${lost.length} commands`);
  assert.deepEqual(lost.flat(), []);
});
