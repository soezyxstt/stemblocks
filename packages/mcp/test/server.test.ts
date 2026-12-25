import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { samples } from "../src/assets.ts";
import { rootsOf } from "../src/files.ts";

/** The packed package can be tested as well: STEMBLOCKS_MCP=/some/app/node_modules/@stemblocks/mcp/dist/cli.mjs */
const cli = process.env.STEMBLOCKS_MCP ?? fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const top = mkdtempSync(join(tmpdir(), "stem-mcp-"));
const [root, outside] = [join(top, "root"), join(top, "root-outside")];
const base = {
  stem: 1, id: "fall", title: "A ball falls faster and faster", about: "A ball falls without air. Its speed grows by the same amount each second.",
  params: { g: { value: 9.81, min: 1, max: 20, unit: "m/s^2" }, h: { value: 5, unit: "m", hidden: true } },
  states: { y: { init: "h", rate: "v", unit: "m" }, v: { init: 0, rate: "-g", unit: "m/s" } },
  time: { duration: 1 },
  checks: [{ about: "energy is kept", expr: "g*y + v^2/2", equals: "g*h", tol: 0.001 }],
  nodes: { ball: { type: "sphere", r: 0.3, at: [0, "y", 0], about: "The ball" } },
};
/** Within the limits of the core, and still minutes of painting: thousands of parts that fill the picture */
const slow = { ...base, nodes: Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`n${i}`, { type: "sphere", r: 5, at: [`j/100`, i / 100, 0], material: "glass", repeat: { j: 100 } }])) };
const hanging = { ...base, vars: { a: "sum(i,1,2000,sum(j,1,2000,sum(k,1,2000,i*j*k*g)))" } };

const start = async (...args: string[]) => {
  const c = new Client({ name: "test", version: "1" });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [cli, ...args], cwd: root, stderr: "ignore" }));
  return c;
};
type Result = { isError?: boolean; content: { type: string; text?: string; data?: string; mimeType?: string }[]; structuredContent?: Record<string, any> };
const call = async (c: Client, name: string, args: Record<string, unknown>) => (await c.callTool({ name, arguments: args })) as unknown as Result;
const words = (r: Result) => r.content.map((x) => x.text ?? "").join("\n");
const refused = (r: Result, why: RegExp) => {
  assert.equal(r.isError, true, words(r));
  assert.match(words(r), why);
};
/** Size of a PNG, and how many different bytes its pixels have. */
const look = (data: string) => {
  const b = Buffer.from(data, "base64");
  assert.equal(b.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  const parts: Buffer[] = [];
  for (let i = 8; i < b.length; i += b.readUInt32BE(i) + 12) if (b.toString("latin1", i + 4, i + 8) === "IDAT") parts.push(b.subarray(i + 8, i + 8 + b.readUInt32BE(i)));
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), kinds: new Set(inflateSync(Buffer.concat(parts))).size };
};

let reads: Client, writes: Client;
before(async () => {
  mkdirSync(join(root, "sub"), { recursive: true });
  mkdirSync(outside);
  writeFileSync(join(root, "fall.json"), JSON.stringify(base));
  writeFileSync(join(root, "broken.json"), '{ "stem": 1, "id": }');
  writeFileSync(join(root, "notes.txt"), "{}");
  writeFileSync(join(root, "big.json"), " ".repeat(2_000_001));
  writeFileSync(join(outside, "secret.json"), JSON.stringify({ ...base, title: "Secret" }));
  symlinkSync(join(outside, "secret.json"), join(root, "link.json"));
  symlinkSync(outside, join(root, "door"));
  symlinkSync(join(root, "notes.txt"), join(root, "text.json"));
  symlinkSync(join(outside, "new.json"), join(root, "dangling.json"));
  [reads, writes] = await Promise.all([start(), start("--root", root, "--write")]);
});
after(async () => {
  await Promise.all([reads?.close(), writes?.close()]);
  rmSync(top, { recursive: true, force: true });
});

test("tools, resources and prompts are described", async () => {
  const { tools } = await reads.listTools();
  assert.deepEqual(tools.map((t) => t.name), ["stem_data", "stem_guide", "stem_blocks", "stem_check", "stem_render", "stem_describe", "stem_compute", "stem_patch"]);
  for (const t of tools) {
    assert.ok(t.description && t.title && t.annotations?.readOnlyHint, t.name);
    assert.ok(t.outputSchema || t.name === "stem_render", t.name);
  }
  const edit = (await writes.listTools()).tools.find((t) => t.name === "stem_patch");
  assert.equal(edit?.annotations?.readOnlyHint, false);
  const { resources } = await reads.listResources();
  assert.ok(resources.some((r) => r.uri === "stemblocks://blocks/slider-crank"));
  const text = async (uri: string) => (await reads.readResource({ uri })).contents[0] as { text: string };
  assert.match((await text("stemblocks://skill")).text, /stem_guide[\s\S]*Before you write/);
  assert.equal(JSON.parse((await text("stemblocks://schema")).text).title, "StemBlocks document");
  assert.equal(JSON.parse((await text("stemblocks://blocks/collision")).text).id, "collision");
  await assert.rejects(reads.readResource({ uri: "stemblocks://blocks/nope" }), /not found/i);
  assert.deepEqual((await reads.listPrompts()).prompts.map((p) => p.name), ["explain_phenomenon", "review_block"]);
  const p = await reads.getPrompt({ name: "review_block", arguments: { block: "collision" } });
  assert.match(JSON.stringify(p.messages), /block: ..collision/);
});

test("physical properties, as a value and as a curve", async () => {
  assert.match(words(await call(reads, "stem_data", { query: "aluminium conductivity" })), /solid\/aluminum/);
  assert.match(words(await call(reads, "stem_data", { query: "gas/air", kelvin: 300, property: "mu", as: "air_mu" })), /params[\s\S]*Pa\*s[\s\S]*CoolProp/);
  assert.match(words(await call(reads, "stem_data", { query: "k_B, c" })), /1\.380649e-23[\s\S]*299792458/);
  assert.match(words(await call(reads, "stem_data", { query: "1 atm in psi" })), /14\.69594/);
  assert.match(words(await call(reads, "stem_data", { query: "gas/air", property: "mu", as: "air_mu", curve: "T" })), /fns[\s\S]*table/);
});

test("the guide and the bundled blocks", async () => {
  assert.match(words(await reads.callTool({ name: "stem_guide", arguments: {} }) as unknown as Result), /Node types:[\s\S]*spring/);
  const g = words(await call(reads, "stem_guide", { topics: ["states", "spring", "formulas", "skill"] }));
  for (const w of ["rate", "Radius of the coil", "quantile", "Before you write"]) assert.ok(g.includes(w), w);
  refused(await call(reads, "stem_guide", { topics: ["sprung"] }), /Sections: /);
  const half = await call(reads, "stem_guide", { topics: ["spring", "rod"] });
  assert.ok(!half.isError && /There is no "rod"[\s\S]*Radius of the coil/.test(words(half)), "one wrong name does not cost the others");
  refused(await call(reads, "stem_guide", { topics: ["constructor"] }), /Sections: /);
  const own = { stem: 1, id: "own", title: "Own", about: "A.", parts: { cell: { about: "One cell.", inputs: { V: { value: 3, unit: "V" } }, nodes: { b: { type: "sphere", r: 1 } } } }, nodes: { c: { type: "cell" } } };
  assert.match(words(await call(reads, "stem_guide", { topics: ["cell"], document: own })), /One cell[\s\S]*V[\s\S]*3 by default/);
  const found = await call(reads, "stem_blocks", { query: "vibration" });
  assert.ok(found.structuredContent!.blocks.some((b: { id: string }) => b.id === "coupled-carts"));
  assert.match((await call(reads, "stem_blocks", { query: "zzzz" })).structuredContent!.note, /No bundled block/);
  assert.equal((await call(reads, "stem_blocks", { id: "collision" })).structuredContent!.document.id, "collision");
  refused(await call(reads, "stem_blocks", { id: "nope" }), /There is .*collision/);
});

test("check, describe and compute take a path, a document or a block", async () => {
  for (const source of [{ path: "fall.json" }, { path: join(root, "fall.json") }, { document: base }, { document: JSON.stringify(base) }]) {
    const r = await call(reads, "stem_check", source);
    assert.equal(r.structuredContent?.ok, true, words(r));
    assert.equal(r.structuredContent?.laws.length, 1);
  }
  assert.match(words(await call(reads, "stem_describe", { block: "collision" })), /Parameters:/);
  const r = await call(reads, "stem_compute", { document: base, exprs: ["v", "none"], over: { name: "t", from: 0, to: 1, steps: 2 }, set: { g: 10 } });
  assert.deepEqual(r.structuredContent!.rows.map((x: number[]) => x.map((v) => v && Math.round(v * 1e3) / 1e3)), [[0, 0, null], [0.5, -5, null], [1, -10, null]]);
  refused(await call(reads, "stem_compute", { document: base, exprs: ["v"], set: { q: 1 } }), /No parameter q. There is g, h/);
  refused(await call(reads, "stem_compute", { document: base, exprs: Array(20).fill("v"), over: { name: "t", from: 0, to: 1, steps: 200 } }), /most is 2000/);
  refused(await call(reads, "stem_check", {}), /exactly one/);
  refused(await call(reads, "stem_check", { path: "fall.json", block: "collision" }), /exactly one/);
});

test("a malformed document is refused with what to do", async () => {
  refused(await call(reads, "stem_check", { path: "broken.json" }), /not JSON[\s\S]*Correct/);
  refused(await call(reads, "stem_check", { document: "{" }), /not JSON/);
  refused(await call(reads, "stem_check", { document: "[1]" }), /not a document/);
  refused(await call(reads, "stem_check", { path: "big.json" }), /at most/);
  const deep = Array.from({ length: 60 }).reduce<unknown>((a) => ({ a }), 1);
  refused(await call(reads, "stem_check", { document: { ...base, nodes: deep } }), /too large or nested/i);
  const r = await call(reads, "stem_check", { document: { ...base, nodes: { a: { type: "bax" } } } });
  assert.equal(r.structuredContent!.ok, false);
  assert.match(r.structuredContent!.issues[0].path, /nodes\.a/);
  refused(await call(reads, "stem_render", { document: { ...base, params: {} } }), /g/);
  refused(await call(reads, "stem_render", { document: base, pin: { nothing: 1 } }), /nothing/);
});

test("paths outside the folder are refused, also through links", async () => {
  const secret = join(outside, "secret.json");
  for (const path of ["../root-outside/secret.json", secret, "sub/../../root-outside/secret.json", "/etc/none.json", "../root-outside/not-there.json"]) {
    const r = await call(reads, "stem_describe", { path });
    refused(r, /outside the folders/);
    assert.doesNotMatch(words(r), /# Secret/);
  }
  for (const path of ["link.json", "door/secret.json"]) refused(await call(reads, "stem_describe", { path }), /link that leads outside/);
  refused(await call(reads, "stem_describe", { path: "text.json" }), /not a \.json/);
  refused(await call(reads, "stem_describe", { path: "notes.txt" }), /not a \.json/);
  refused(await call(reads, "stem_describe", { path: "none.json" }), /no file/);
  mkdirSync(join(root, "folder.json"));
  refused(await call(reads, "stem_describe", { path: "folder.json" }), /not a file/);
  if (process.platform !== "win32" && spawnSync("mkfifo", [join(root, "pipe.json")]).status === 0) refused(await call(reads, "stem_describe", { path: "pipe.json" }), /not a file/);
});

test("the whole disk and the home folder are never the folder by chance", () => {
  assert.deepEqual(rootsOf([], "/"), []);
  assert.deepEqual(rootsOf([], homedir()), []);
  assert.equal(rootsOf([homedir()], "/").length, 1);
  assert.throws(() => rootsOf([join(top, "nope")]), /no such folder/);
});

test("a hanging formula is refused, and a slow document stops while others are answered", { timeout: 30_000 }, async () => {
  const from = performance.now();
  const r = await call(reads, "stem_check", { document: hanging });
  assert.match(words(r), /work limit/i);
  refused(await call(reads, "stem_render", { document: hanging }), /work limit/i);
  assert.ok(performance.now() - from < 8000);
  // Long enough for a busy machine to start a second worker before the first one is stopped
  const short = await start("--timeout", "5");
  try {
    let over = false;
    const t0 = performance.now();
    const hard = call(short, "stem_render", { document: slow, width: 1600 }).finally(() => (over = true));
    const quick = await call(short, "stem_describe", { document: base });
    assert.ok(!quick.isError && !over, "the quick question is answered first");
    refused(await hard, /Stopped after 5 seconds[\s\S]*smaller width/);
    assert.ok(performance.now() - t0 < 9000);
    assert.ok((await call(short, "stem_check", { document: base })).structuredContent!.ok, "the server still works");
  } finally {
    await short.close();
  }
});

test("a render is a PNG that is not empty", async () => {
  const r = await call(reads, "stem_render", { block: "collision", t: 0.4, width: 400 });
  assert.equal(r.content[0].type, "image", words(r));
  assert.equal(r.content[0].mimeType, "image/png");
  const one = look(r.content[0].data!);
  assert.equal(one.width, 400);
  assert.ok(one.height > 200 && one.kinds > 50, JSON.stringify(one));
  assert.equal(r.structuredContent, undefined);
  const dark = await call(reads, "stem_render", { block: "collision", t: 0.4, width: 400, dark: true, view: "2d", marks: true });
  assert.notEqual(dark.content[0].data, r.content[0].data);
  assert.match(words(dark), /^\s*1 {2}\S+ \(/m);
  const sheet = look((await call(reads, "stem_render", { path: "fall.json", times: [0, 0.5, 1], width: 200 })).content[0].data!);
  assert.ok(sheet.width > 400 && sheet.kinds > 20);
  assert.match(words(await call(reads, "stem_render", { block: "collision", beats: true, width: 200 })), /pictures of collision/);
  refused(await call(reads, "stem_render", { block: "collision", beat: "nope" }), /Beats: /);
  refused(await call(reads, "stem_render", { block: "collision", beats: true, t: 1 }), /one moment/);
  refused(await call(reads, "stem_render", { document: { ...base, view: { aspect: 1e-6 } } }), /too large|aspect/);
});

test("a patch goes round: returned, refused, saved", async () => {
  const patch = { params: { g: { value: 1.62 } } };
  const r = await call(reads, "stem_patch", { path: "fall.json", patch });
  assert.equal(r.structuredContent!.document.params.g.value, 1.62);
  assert.deepEqual(JSON.parse(r.content.at(-1)!.text!), r.structuredContent!.document);
  const again = await call(reads, "stem_patch", { document: r.structuredContent!.document, patch: { params: { g: { value: 9.81 } } } });
  assert.deepEqual(again.structuredContent!.document, base);

  const bad = await call(writes, "stem_patch", { path: "fall.json", patch: { states: { v: { rate: "-gg" } } }, save_to: "fall.json" });
  refused(bad, /Nothing changed[\s\S]*states\.v/);
  refused(await call(reads, "stem_patch", { path: "fall.json", patch, save_to: "fall.json" }), /--write/);
  assert.deepEqual(JSON.parse(readFileSync(join(root, "fall.json"), "utf8")), base);

  assert.equal((await call(writes, "stem_patch", { path: "fall.json", patch, save_to: "sub/moon.json" })).structuredContent!.saved, "sub/moon.json");
  assert.equal((await call(writes, "stem_patch", { path: "sub/moon.json", patch: { title: "On the moon" }, save_to: "sub/moon.json" })).isError, undefined);
  const moon = JSON.parse(readFileSync(join(root, "sub/moon.json"), "utf8"));
  assert.deepEqual([moon.title, moon.params.g.value], ["On the moon", 1.62]);
  refused(await call(writes, "stem_patch", { document: base, patch: {}, save_to: "fall.json" }), /exists already/);
});

test("nothing is written outside", async () => {
  for (const [save_to, why] of [["../root-outside/x.json", /outside/], [join(outside, "x.json"), /outside/], ["door/x.json", /leads outside/], ["link.json", /leads outside/], ["dangling.json", /exist|link/i], ["x.txt", /not a \.json/], ["no/x.json", /does not exist/]] as const) {
    refused(await call(writes, "stem_patch", { document: base, patch: {}, save_to }), why);
  }
  for (const f of ["x.json", "new.json"]) assert.ok(!existsSync(join(outside, f)), f);
  assert.match(readFileSync(join(outside, "secret.json"), "utf8"), /Secret/);
});

test("HTTP answers a client on this machine, and no web page", { timeout: 20_000 }, async () => {
  const child = spawn(process.execPath, [cli, "--http", "0", "--root", root], { stdio: ["ignore", "ignore", "pipe"] });
  try {
    const url = new URL(await new Promise<string>((done, fail) => {
      let s = "";
      child.once("exit", () => fail(new Error(s)));
      child.stderr.on("data", (d) => {
        const m = /http:\/\/\S+\/mcp/.exec((s += d));
        if (m) done(m[0]);
      });
    }));
    for (const mode of ["legacy", "auto"] as const) {
      const c = new Client({ name: "test", version: "1" }, { versionNegotiation: { mode } });
      await c.connect(new StreamableHTTPClientTransport(url));
      assert.equal((await call(c, "stem_check", { path: "fall.json" })).structuredContent?.ok, true);
      refused(await call(c, "stem_check", { path: "../root-outside/secret.json" }), /outside/);
      assert.equal(look((await call(c, "stem_render", { path: "fall.json", width: 200 })).content[0].data!).width, 200);
      await c.close();
    }
    const status = (headers: Record<string, string>, path = "/mcp") => new Promise<number>((done, fail) => {
      const r = request({ host: "127.0.0.1", port: url.port, path, method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers } }, (res) => {
        res.resume();
        done(res.statusCode!);
      });
      r.once("error", fail).end(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "x", version: "1" } } }));
    });
    assert.equal(await status({}), 200);
    assert.equal(await status({ host: `evil.example:${url.port}` }), 403);
    assert.equal(await status({ origin: "https://evil.example" }), 403);
    assert.equal(await status({ origin: "null" }), 403);
    assert.equal(await status({}, "/other"), 404);
  } finally {
    child.kill();
  }
});

test("The list of blocks shows numbers, not formulas", () => {
  assert.deepEqual(samples().filter((s) => /[{}]/.test(s.about)).map((s) => s.id), []);
});
