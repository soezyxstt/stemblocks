import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { after, before, test } from "node:test";
import { check } from "../../../../../packages/core/src/check.ts";
import { compute, describe } from "../../../../../packages/core/src/agent.ts";
import { Stem } from "../../../../../packages/core/src/stem.ts";
import { anthropic } from "../ai/anthropic.ts";
import { parseSetup, owner, saveKey, keyFor } from "../ai/keys.ts";
import { misfit, run, type Event, type Tool } from "../ai/loop.ts";
import { badAddress, briefError, endpoint, mistralId, openai } from "../ai/openai.ts";
import { filterModels, pickDefaultModel, PROVIDERS } from "../ai/providers.ts";
import { question, systemPrompt } from "../ai/prompt.ts";
import { responses } from "../ai/responses.ts";
import { tools, type Bench } from "../ai/tools.ts";
import type { Message, Provider, Turn } from "../ai/types.ts";
import type { StemDoc } from "../model/core.ts";
import { TEMPLATES } from "../model/templates.ts";

// ------------------------------------------------------------------ a small provider on this computer

type Body = { model: string; messages: { role: string; content: unknown; tool_calls?: unknown[] }[]; tools: unknown[] };
type Answer = { text?: string; calls?: [string, unknown][]; /** Ends in the middle */ cut?: boolean; /** Never ends */ hang?: boolean; status?: number; why?: string };
let answers: Answer[] = [];
let asked: { body: Body; auth?: string }[] = [];
let server: Server;
let base = "";
before(async () => {
  server = createServer((q, r) => {
    let s = "";
    q.on("data", (d) => (s += d));
    q.on("end", () => {
      asked.push({ body: JSON.parse(s) as Body, auth: q.headers.authorization });
      const a = answers.shift() ?? { text: "Nothing more" };
      if (a.status) return void r.writeHead(a.status, { "content-type": "application/json" }).end('{"error":{"message":"secret-key was wrong"}}');
      r.writeHead(200, { "content-type": "text/event-stream" });
      const send = (delta: object, finish: string | null = null) => r.write(`data: ${JSON.stringify({ choices: [{ delta, finish_reason: finish }] })}\n\n`);
      for (const w of (a.text ?? "").match(/\S+\s*/g) ?? []) send({ content: w });
      (a.calls ?? []).forEach(([name, input], index) => {
        const args = typeof input === "string" ? input : JSON.stringify(input);
        send({ tool_calls: [{ index, id: `c${asked.length}${index}`, function: { name, arguments: "" } }] });
        for (let i = 0; i < args.length; i += 9) send({ tool_calls: [{ index, function: { arguments: args.slice(i, i + 9) } }] });
      });
      if (a.hang) return;
      if (a.cut) return void setTimeout(() => r.destroy(), 20);
      send({}, a.why ?? (a.calls ? "tool_calls" : "stop"));
      r.end("data: [DONE]\n\n");
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1/`;
});
after(() => (server.closeAllConnections(), server.close()));

function bench(start: StemDoc): Bench & { doc: StemDoc } {
  const b = {
    doc: start,
    read: () => ({ doc: b.doc }),
    apply: async (doc: StemDoc) => {
      const r = check(doc);
      if (r.ok) b.doc = doc;
      return r;
    },
    check: async (doc: StemDoc) => check(doc),
    describe: async (doc: StemDoc) => describe(new Stem(doc, { calm: true }).block),
    compute: async (doc: StemDoc, q: Parameters<typeof compute>[1]) => compute(new Stem(doc, { calm: true }), { t: 0, ...q }),
    look: async () => ({ image: { mime: "image/png" as const, base64: "AAAA" }, notes: [] }),
    blocks: [], block: async () => start,
  };
  return b;
}
const spring = TEMPLATES[1].doc;
function start(o: Partial<Parameters<typeof run>[0]> & { answers?: Answer[]; doc?: StemDoc; key?: string; sees?: boolean } = {}) {
  answers = o.answers ?? [];
  asked = [];
  const events: Event[] = [];
  const history: Message[] = o.history ?? [];
  const b = bench(o.doc ?? spring);
  const stop = new AbortController();
  const end = run({ provider: openai({ base, model: "fake", key: o.key, sees: o.sees ?? true }), system: "S", tools: tools(b), text: "Do it", signal: stop.signal, wait: 1, ...o, history, on: (e) => (events.push(e), o.on?.(e)) });
  return { end, events, history, b, stop };
}
const second = { nodes: { spring2: { type: "spring", from: [-0.47, 0.13, 0], to: ["-0.08 + x", 0.13, 0], r: 0.02, material: "copper" } } };

test("the loop reads, meets an error, fixes it, looks and answers", async () => {
  const r = start({
    key: "k-1",
    answers: [
      { text: "I read it first.", calls: [["read_block", { what: "document" }], ["format_guide", { topics: ["spring", "gear"] }]] },
      { calls: [["patch_block", { patch: { nodes: { spring2: { type: "spring", from: [0, 0], to: ["nothing", 0, 0], r: 0.02 } } }, why: "Add a second spring" }]] },
      { calls: [["patch_block", { patch: second, why: "Add a second spring" }], ["compute", { exprs: ["E"], set: { k: 100 } }]] },
      { calls: [["look", { t: 1 }]] },
      { text: "There are two springs now." },
    ],
  });
  assert.deepEqual(await r.end, { why: "done" });
  const results = r.events.flatMap((e) => (e.t === "result" ? e.result : []));
  assert.deepEqual(results.map((x) => [x.name, !!x.error]), [["read_block", false], ["format_guide", false], ["patch_block", false], ["patch_block", false], ["compute", false], ["look", false]]);
  assert.match(results[1].text, /There is no "gear"/);
  assert.match(results[2].text, /has not changed[\s\S]*nothing/);
  assert.match(results[3].text, /^Done/);
  assert.match(results[4].text, /E \[J\]\n0\.72/);
  assert.ok(r.b.doc.nodes.spring2 && !spring.nodes.spring2);
  assert.equal(r.events.flatMap((e) => (e.t === "text" ? e.s : [])).join(""), "I read it first.There are two springs now.");
  assert.equal(asked[0].auth, "Bearer k-1");
  // The picture follows the tool results as a message of its own
  assert.deepEqual(asked[4].body.messages.at(-1)!.role, "user");
  assert.match(JSON.stringify(asked[4].body.messages.at(-1)), /data:image\/png;base64,AAAA/);
  // The conversation only grows
  for (let i = 1; i < asked.length; i++) assert.deepEqual(asked[i].body.messages.slice(0, asked[i - 1].body.messages.length), asked[i - 1].body.messages);
});
test("wrong arguments, broken JSON and an unknown tool go back as errors, and the loop goes on", async () => {
  const r = start({ answers: [{ calls: [["look", { t: "soon" }], ["patch_block", '{"patch": {'], ["rm", {}], ["compute", { exprs: ["zz"] }]] }, { text: "Sorry." }] });
  assert.equal((await r.end).why, "done");
  const texts = r.events.flatMap((e) => (e.t === "result" ? [[e.result.error, e.result.text]] : []));
  assert.ok(texts.every(([bad]) => bad));
  assert.match(String(texts[0][1]), /input\.t must be a number, not string/);
  assert.match(String(texts[1][1]), /not valid JSON/);
  assert.match(String(texts[2][1]), /There is no tool "rm"/);
  assert.match(String(texts[3][1]), /zz/);
  assert.equal(r.b.doc, spring);
});
test("a refused document is kept aside, and a patch repairs it", async () => {
  const wrong = { ...TEMPLATES[0].doc, vars: { E: "(L*w)^2/2 + g*L*(1 - cos(b))" } };
  const r = start({ answers: [{ calls: [["write_block", { document: wrong, why: "A pendulum" }]] }, { calls: [["patch_block", { patch: { vars: { E: "(L*w)^2/2 + g*L*(1 - cos(a))" } }, why: "Fix the energy" }]] }, { text: "Ready." }] });
  assert.equal((await r.end).why, "done");
  assert.equal(r.b.doc.id, "pendulum");
});
test("a cut stream is tried once more, and a second cut is said in plain words", async () => {
  const one = start({ answers: [{ text: "Half of an", cut: true }, { text: "A whole answer" }] });
  assert.deepEqual(await one.end, { why: "done" });
  assert.deepEqual(one.events.map((e) => e.t).filter((t, i, a) => t !== a[i - 1]), ["text", "again", "text", "turn"]);
  assert.equal(one.history.length, 2);
  const two = start({ answers: [{ calls: [["patch_block", { patch: second, why: "x" }]] }, { text: "a", cut: true }, { text: "a", cut: true }] });
  const end = await two.end;
  assert.equal(end.why, "error");
  assert.match(end.message!, /lost twice/);
  // What was done before stays, and the next question can follow
  assert.ok(two.b.doc.nodes.spring2);
  answers = [{ text: "Going on" }];
  assert.equal((await run({ provider: openai({ base, model: "fake", sees: true }), system: "S", tools: tools(two.b), text: "Go on", signal: new AbortController().signal, history: two.history, on: () => {} })).why, "done");
});
test("stop works while the model writes and while a tool runs", async () => {
  const one = start({ answers: [{ text: "I will now", hang: true }], on: (e) => e.t === "text" && e.s.includes("now") && one.stop.abort() });
  assert.deepEqual(await one.end, { why: "stopped" });
  assert.deepEqual(one.history.map((m) => m.role), ["user"]);
  const slow: Tool = { name: "slow", description: "", schema: { type: "object", properties: {} }, run: (_, s) => new Promise((_ok, no) => s.addEventListener("abort", () => no(new Error("gone")))) };
  const two = start({ tools: [slow], answers: [{ calls: [["slow", {}], ["slow", {}]] }], on: (e) => e.t === "call" && setTimeout(() => two.stop.abort(), 10) });
  assert.deepEqual(await two.end, { why: "stopped" });
  // Every call has a result, or no provider takes the next question
  const last = two.history.at(-1) as Extract<Message, { role: "tools" }>;
  assert.deepEqual(last.results.map((r) => r.error), [true, true]);
  assert.match(last.results[1].text, /Not run/);
});
test("errors of the provider are said in plain words, without what the server wrote", async () => {
  for (const [status, words] of [[401, /does not accept this key/], [404, /does not know the model "fake"/], [429, /Wait a minute/], [503, /has a problem/], [400, /did not accept/]] as const) {
    const end = await start({ key: "secret-key", answers: [{ status }] }).end;
    assert.equal(end.why, "error");
    assert.match(end.message!, words);
    assert.doesNotMatch(end.message!, /secret/);
  }
  const away = start({ provider: openai({ base: "http://127.0.0.1:9/v1", model: "m", sees: false }) });
  assert.match((await away.end).message!, /No answer from 127\.0\.0\.1:9/);
});
test("the loop ends by itself after its steps, a long answer and a refusal", async () => {
  const calls: Answer[] = Array.from({ length: 5 }, () => ({ calls: [["format_guide", {}]] }));
  assert.equal((await start({ answers: calls, steps: 3 }).end).why, "steps");
  const long = start({ answers: [{ text: "a", calls: [["patch_block", '{"patch"']], why: "length" }] });
  assert.equal((await long.end).why, "length");
  assert.deepEqual(long.history.map((m) => m.role), ["user"]);
  assert.equal((await start({ answers: [{ text: "", why: "content_filter" }] }).end).why, "refused");
});
test("a model that cannot see gets words in place of the picture", async () => {
  const r = start({ sees: false, answers: [{ calls: [["look", {}]] }, { text: "ok" }] });
  await r.end;
  assert.doesNotMatch(JSON.stringify(asked[1].body), /image/);
  assert.match(JSON.stringify(asked[1].body), /cannot see pictures/);
});
test("a key only goes over https, or to this computer", () => {
  for (const ok of ["https://openrouter.ai/api/v1", "http://localhost:11434/v1", "http://127.0.0.1:1234/v1"]) assert.equal(badAddress(ok), null);
  for (const no of ["http://example.org/v1", "http://localhost.example.org", "openrouter.ai", "javascript:alert(1)", "https://a:b@example.org", ""]) assert.ok(badAddress(no), no);
  assert.equal(endpoint("https://a.org/v1/"), "https://a.org/v1/chat/completions");
  assert.equal(endpoint("https://a.org/v1/chat/completions?x=1"), "https://a.org/v1/chat/completions?x=1");
});
test("arguments are held against the schema", () => {
  const s = { type: "object", properties: { a: { type: "array", items: { type: "integer" }, maxItems: 2 }, m: { type: "object", additionalProperties: { type: "number" } } }, required: ["a"], additionalProperties: false };
  assert.equal(misfit(s, { a: [1], m: { x: 1.5 } }), null);
  for (const v of [null, [], {}, { a: [1.5] }, { a: [1, 2, 3] }, { a: [], b: 1 }, { a: [], m: { x: "1" } }]) assert.ok(misfit(s, v), JSON.stringify(v));
});
test("the instructions come from the skill, without its front matter", () => {
  const skill = readFileSync(new URL("../../../../../skills/stemblocks/SKILL.md", import.meta.url), "utf8");
  const s = systemPrompt(skill);
  assert.doesNotMatch(s, /^description:/m);
  assert.match(s, /## The model/);
  for (const t of tools(bench(spring))) if (t.name !== "write_block" && t.name !== "read_block") assert.ok(s.includes(t.name), t.name);
  assert.equal(question("Hi", {}), "Hi");
  assert.match(question("Hi", { selected: "nodes.spring", changed: true }), /^<studio>\nSelected: nodes\.spring\nThe person has changed[\s\S]*\nHi$/);
});

// ------------------------------------------------------------------ Claude, with answers from a script

function claude(script: { events: object[]; cut?: boolean; status?: number }[]) {
  const sent: { headers: Headers; body: Record<string, unknown> & { messages: { role: string; content: unknown }[] } }[] = [];
  const fetch = (async (_url: unknown, init: RequestInit) => {
    sent.push({ headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
    const s = script.shift()!;
    if (s.status) return new Response(JSON.stringify({ type: "error", error: { type: "x", message: "no" } }), { status: s.status, headers: { "content-type": "application/json", "x-should-retry": "false" } });
    const text = s.events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
    return new Response(text, { headers: { "content-type": "text/event-stream" } });
  }) as typeof globalThis.fetch;
  return { sent, provider: (model = "claude-opus-5-6"): Provider => anthropic({ key: "sk-test", model, fetch }) };
}
const answer = (blocks: object[], stop: string) => [
  { type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "x", content: [], stop_reason: null, usage: { input_tokens: 5, output_tokens: 0 } } },
  ...blocks.flatMap((b, index) => {
    const x = b as { type: string; text?: string; input?: object };
    const first = x.type === "text" ? { type: "text", text: "" } : x.type === "tool_use" ? { ...x, input: {} } : { ...x, signature: "" };
    const delta = x.type === "text" ? { type: "text_delta", text: x.text } : x.type === "tool_use" ? { type: "input_json_delta", partial_json: JSON.stringify(x.input) } : { type: "signature_delta", signature: "sig" };
    return [{ type: "content_block_start", index, content_block: first }, { type: "content_block_delta", index, delta }, { type: "content_block_stop", index }];
  }),
  { type: "message_delta", delta: { stop_reason: stop }, usage: { output_tokens: 9 } }, { type: "message_stop" },
];
test("Claude: tools, thinking blocks that go back unchanged, a cut stream, a refusal and a wrong key", async () => {
  const c = claude([
    { events: answer([{ type: "thinking", thinking: "" }, { type: "text", text: "I look." }, { type: "tool_use", id: "t1", name: "look", input: { t: 1 } }], "tool_use") },
    { events: answer([{ type: "text", text: "Half" }], "end_turn").slice(0, 3) },
    { events: answer([{ type: "text", text: "Done." }], "end_turn") },
  ]);
  const r = start({ provider: c.provider() });
  assert.deepEqual(await r.end, { why: "done" });
  assert.ok(r.events.some((e) => e.t === "again"));
  assert.equal(c.sent[0].headers.get("authorization"), "Bearer sk-test");
  assert.equal(c.sent[0].headers.get("anthropic-dangerous-direct-browser-access"), "true");
  assert.deepEqual([c.sent[0].body.fallbacks, c.sent[0].body.output_config, c.sent[0].body.thinking], ["default", { effort: "medium" }, undefined]);
  const [, back, results] = c.sent[2].body.messages;
  assert.deepEqual((back.content as { type: string; signature?: string }[]).map((b) => [b.type, b.signature]), [["thinking", "sig"], ["text", undefined], ["tool_use", undefined]]);
  assert.match(JSON.stringify(results.content), /"tool_use_id":"t1".*"image\/png"/);

  const no = claude([{ events: answer([], "refusal") }]);
  assert.equal((await start({ provider: no.provider("claude-haiku-5-5") }).end).why, "refused");
  assert.equal(no.sent[0].body.fallbacks, undefined);
  assert.match((await start({ provider: claude([{ events: [], status: 401 }]).provider() }).end).message!, /does not accept this key/);
  const twice = claude([{ events: answer([], "schema_enforcement_failed") }, { events: answer([{ type: "text", text: "Yes" }], "end_turn") }]);
  assert.equal((await start({ provider: twice.provider() }).end).why, "done");
});
test("a provider that fails in an unexpected way does not show its insides", async () => {
  const end = await start({ provider: { send: async (): Promise<Turn> => { throw new TypeError("x is undefined at key=abc"); } } }).end;
  assert.doesNotMatch(end.message!, /undefined|abc/);
});

// ------------------------------------------------------------------ ten providers & protocol traps

function fakeStream(chunks: string[], status = 200, body?: string) {
  const sent: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  let turn = 0;
  const fetch = (async (url: unknown, init?: RequestInit) => {
    sent.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body ?? "{}")) });
    const c = chunks[turn++];
    if (status !== 200 && turn === 1) return new Response(body ?? "", { status, headers: { "content-type": "application/json" } });
    return new Response(c ?? "data: [DONE]\n\n", { status: 200, headers: { "content-type": "text/event-stream" } });
  }) as typeof globalThis.fetch;
  return { sent, fetch };
}
const sse = (items: object[]) => `${items.map((x) => `data: ${JSON.stringify(x)}\n\n`).join("")}data: [DONE]\n\n`;

test("OpenAI Responses API: store:false, encrypted reasoning round-trip, input_image in function_call_output, 400 redaction", async () => {
  const turn1 = sse([
    { type: "response.output_item.done", item: { type: "reasoning", id: "rs_1", encrypted_content: "enc_blob_99" } },
    { type: "response.output_item.done", item: { type: "function_call", id: "fc_1", call_id: "call_look_1", name: "look", arguments: '{"t":0}' } },
    { type: "response.completed", response: { status: "completed", usage: { input_tokens: 10, output_tokens: 5 } } },
  ]);
  const turn2 = sse([
    { type: "response.output_text.delta", delta: "Looks good." },
    { type: "response.output_item.done", item: { type: "message", role: "assistant", content: [{ type: "output_text", text: "Looks good." }] } },
    { type: "response.completed", response: { status: "completed", usage: { input_tokens: 20, output_tokens: 4 } } },
  ]);
  const f = fakeStream([turn1, turn2]);
  const r = start({ provider: responses({ base: "https://api.openai.com/v1", model: "gpt-6.3-astra", key: "sk-proj-secret1234", sees: true, fetch: f.fetch }) });
  assert.deepEqual(await r.end, { why: "done" });
  assert.equal(f.sent[0].url, "https://api.openai.com/v1/responses");
  assert.equal(f.sent[0].body.store, false);
  assert.deepEqual(f.sent[0].body.include, ["reasoning.encrypted_content"]);
  const input2 = f.sent[1].body.input as Record<string, unknown>[];
  assert.ok(input2.some((i) => i.type === "reasoning" && i.encrypted_content === "enc_blob_99"));
  const out = input2.find((i) => i.type === "function_call_output") as { call_id: string; output: { type: string; image_url?: string }[] };
  assert.equal(out.call_id, "call_look_1");
  assert.ok(out.output.some((p) => p.type === "input_image" && p.image_url?.startsWith("data:image/png;base64,")));

  const bad = fakeStream([], 400, JSON.stringify({ error: { message: "Model gpt-bad does not support tools. Rejected sk-proj-secret1234. Extra third sentence." } }));
  const e400 = await start({ provider: responses({ base: "https://api.openai.com/v1", model: "gpt-bad", key: "sk-proj-secret1234", sees: true, fetch: bad.fetch }) }).end;
  assert.equal(e400.why, "error");
  assert.match(e400.message!, /does not support tools/);
  assert.doesNotMatch(e400.message!, /secret1234|Extra third/);
});

test("Gemini dialect preserves extra_content.google.thought_signature on tool calls", async () => {
  const turn1 = sse([
    { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_g1", extra_content: { google: { thought_signature: "sig_xyz_42" } }, function: { name: "format_guide", arguments: "{}" } }] }, finish_reason: "tool_calls" }] },
  ]);
  const turn2 = sse([{ choices: [{ delta: { content: "Done." }, finish_reason: "stop" }] }]);
  const f = fakeStream([turn1, turn2]);
  const r = start({ provider: openai({ base: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-4-neon", key: "AIzaTestKey12345", sees: true, dialect: "gemini", fetch: f.fetch }) });
  assert.deepEqual(await r.end, { why: "done" });
  const msgs = f.sent[1].body.messages as { role: string; tool_calls?: { extra_content?: { google?: { thought_signature?: string } } }[] }[];
  const assistant = msgs.find((m) => m.role === "assistant")!;
  assert.equal(assistant.tool_calls?.[0].extra_content?.google?.thought_signature, "sig_xyz_42");
});

test("DeepSeek/Kimi/Qwen preserve reasoning_content, OpenRouter preserves reasoning_details", async () => {
  const ds1 = sse([
    { choices: [{ delta: { reasoning_content: "Think first. " } }] },
    { choices: [{ delta: { reasoning_content: "Then call.", tool_calls: [{ index: 0, id: "c1", function: { name: "format_guide", arguments: "{}" } }] }, finish_reason: "tool_calls" }] },
  ]);
  const ok = sse([{ choices: [{ delta: { content: "Ok." }, finish_reason: "stop" }] }]);
  const f1 = fakeStream([ds1, ok]);
  assert.equal((await start({ provider: openai({ base: "https://api.deepseek.com", model: "deepseek-reasoner", key: "sk-ds", sees: false, dialect: "reasoning_content", fetch: f1.fetch }) }).end).why, "done");
  const a1 = (f1.sent[1].body.messages as { role: string; reasoning_content?: string }[]).find((m) => m.role === "assistant")!;
  assert.equal(a1.reasoning_content, "Think first. Then call.");

  const or1 = sse([
    { choices: [{ delta: { reasoning_details: [{ type: "reasoning.text", text: "Step A" }], tool_calls: [{ index: 0, id: "c2", function: { name: "format_guide", arguments: "{}" } }] }, finish_reason: "tool_calls" }] },
  ]);
  const f2 = fakeStream([or1, ok]);
  assert.equal((await start({ provider: openai({ base: "https://openrouter.ai/api/v1", model: "deepseek/deepseek-r1", key: "sk-or", sees: false, dialect: "openrouter", fetch: f2.fetch }) }).end).why, "done");
  const a2 = (f2.sent[1].body.messages as { role: string; reasoning_details?: unknown[] }[]).find((m) => m.role === "assistant")!;
  assert.deepEqual(a2.reasoning_details, [{ type: "reasoning.text", text: "Step A" }]);
});

test("Mistral normalizes tool_call_id to 9 alphanumeric chars and avoids user directly after tool", async () => {
  const turn1 = sse([
    { choices: [{ delta: { tool_calls: [{ index: 0, id: "call_with-dashes_and_long_id_99", function: { name: "look", arguments: "{}" } }] }, finish_reason: "tool_calls" }] },
  ]);
  const turn2 = sse([{ choices: [{ delta: { content: "Seen." }, finish_reason: "stop" }] }]);
  const f = fakeStream([turn1, turn2]);
  assert.equal((await start({ provider: openai({ base: "https://api.mistral.ai/v1", model: "mistral-large-latest", key: "mk-1", sees: true, dialect: "mistral", fetch: f.fetch }) }).end).why, "done");
  const msgs = f.sent[1].body.messages as { role: string; tool_call_id?: string; tool_calls?: { id: string }[] }[];
  const assistant = msgs.find((m) => m.role === "assistant" && m.tool_calls)!;
  const tool = msgs.find((m) => m.role === "tool")!;
  assert.match(assistant.tool_calls![0].id, /^[a-zA-Z0-9]{9}$/);
  assert.equal(tool.tool_call_id, assistant.tool_calls![0].id);
  for (let i = 1; i < msgs.length; i++) assert.notEqual(`${msgs[i - 1].role}->${msgs[i].role}`, "tool->user");
  const m = new Map<string, string>();
  assert.match(mistralId("a-b", m), /^[a-zA-Z0-9]{9}$/);
});

test("ten providers, model filtering, legacy setup migration and per-origin key isolation", () => {
  assert.equal(PROVIDERS.length, 10);
  const migrated = parseSetup(JSON.stringify({ kind: "openai", base: "https://openrouter.ai/api/v1/", model: "google/gemini-4-neon", sees: true }));
  assert.equal(migrated.provider, "openrouter");
  assert.equal(migrated.models.openrouter, "google/gemini-4-neon");
  const legacyClaude = parseSetup(JSON.stringify({ kind: "anthropic", claude: "claude-sonnet-5-6" }));
  assert.equal(legacyClaude.provider, "claude");
  assert.equal(legacyClaude.models.claude, "claude-sonnet-5-6");

  // Keys stay isolated by provider origin
  const oa = parseSetup(JSON.stringify({ provider: "openai" }));
  const gm = parseSetup(JSON.stringify({ provider: "google" }));
  saveKey(oa, "sk-only-openai", false);
  assert.equal(keyFor(oa), "sk-only-openai");
  assert.equal(keyFor(gm), "");
  assert.notEqual(owner(oa), owner(gm));

  const filtered = filterModels([
    { id: "openai/text-embedding-3-large", supported_parameters: ["tools"] },
    { id: "openai/whisper-1", supported_parameters: ["tools"] },
    { id: "openai/gpt-6.3-astra", supported_parameters: ["tools", "temperature"], architecture: { input_modalities: ["text", "image"] } },
    { id: "meta/no-tools", supported_parameters: ["temperature"], architecture: { input_modalities: ["text"] } },
    { id: "deepseek/deepseek-r1", supported_parameters: ["tools"], architecture: { input_modalities: ["text"] } },
  ], "openrouter");
  assert.deepEqual(filtered.map((x) => [x.id, x.sees]), [["openai/gpt-6.3-astra", true], ["deepseek/deepseek-r1", false]]);
  assert.equal(pickDefaultModel(filtered, ["missing/model", "openai/gpt-6.3-astra"]), "openai/gpt-6.3-astra");
  assert.equal(pickDefaultModel(filtered, ["missing/model"]), null);
  assert.equal(briefError('{"error":{"message":"Bad param. Check sk-1234567890abcd. Third."}}', "sk-1234567890abcd"), "Bad param. Check .");
});
