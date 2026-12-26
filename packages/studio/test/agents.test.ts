import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../../core/src/check.ts";
import { agentLevels, choosing, FIRST, keyFor, keyLevels, lacking, levelOf, loadKeys, missing, modelOf, parseSetup, presetOf, presetting, saveKey, saveSetup, savedSetup, setupStamp, watchSetup, type Setup } from "../src/ai/keys.ts";
import { Setups } from "../src/ai/setups.ts";
import { Talk } from "../src/ai/talk.ts";
import type { AgentAsk, AgentBridge, AgentCall, AgentEnd, AgentInfo, AgentReply, SetupPage } from "../src/host/agents.ts";
import type { StemDoc } from "../src/model/core.ts";
import { Desk } from "../src/model/desk.ts";
import { Drafts } from "../src/model/drafts.ts";
import type { Engine } from "../src/model/engine.ts";
import { TEMPLATES } from "../src/model/templates.ts";

const setup: Setup = { ...FIRST, provider: "agent:codex" };
const spring = TEMPLATES[1].doc;
function fake() {
  const engine: Engine = {
    run: (async (job: string, doc: StemDoc) => job === "check" ? check(doc) : { mime: "image/png", base64: "AAAA", notes: [] }) as Engine["run"],
  };
  const desk = new Desk(engine, new Drafts(null));
  desk.open(spring, { kind: "template" }, { trust: true });
  const talk = new Talk(desk, engine, async () => ({ core: "", guides: [] }), { blocks: [], block: async () => spring });
  let send!: (c: AgentCall, gone?: AbortSignal) => Promise<AgentReply>;
  const asked: AgentAsk[] = [];
  const stopped: string[] = [];
  const offered: string[][] = [];
  const bridge: AgentBridge = {
    offer: async (specs) => { offered.push(specs.map((t) => t.name)); },
    list: async () => [], address: async () => ({ url: "", token: "" }),
    ask: async () => ({ why: "done" }),
    setup: async () => ({ why: "done" }), enter: async () => {}, cancel: async () => {}, services: async () => [],
    stop: async (run) => { stopped.push(run); },
    onCall: (f) => { send = f; return () => {}; },
  };
  const close = talk.connect(bridge);
  const call = (run: string | null, name = "read_block", input: unknown = {}) => send({ id: crypto.randomUUID(), run, name, input });
  const last = () => {
    const item = talk.view.items.at(-1);
    assert.ok(item?.who === "assistant");
    return item;
  };
  return { bridge, talk, desk, engine, asked, stopped, offered, call, last, close, late: (c: AgentCall, gone: AbortSignal) => send(c, gone) };
}

test("agent settings are desktop only and keep a separate model per assistant", () => {
  const raw = JSON.stringify({ ...setup, models: { "agent:codex": "one", "agent:claude": "two", "agent:opencode": {} } });
  assert.equal(parseSetup(raw).provider, FIRST.provider);
  const s = parseSetup(raw, true);
  assert.equal(missing(s), null);
  assert.equal(modelOf(s), "one");
  assert.equal(modelOf({ ...s, provider: "agent:claude" }), "two");
  assert.equal(modelOf({ ...s, provider: "agent:opencode" }), "");
  assert.equal(parseSetup('{"provider":"agent:bad"}', true).provider, FIRST.provider);
  assert.equal(parseSetup('{"kind":"anthropic"}', true).provider, "claude");
});

test("desktop calls are checked and appear between text, with usage and a picture", async () => {
  const { bridge, talk, call, last, offered } = fake();
  let run = "";
  bridge.ask = async (q, on) => {
    run = q.run;
    assert.equal(offered.length, 1);
    assert.ok(offered[0].includes("look"));
    on({ t: "text", s: "Looking" });
    assert.equal((await call(run, "read_block", { only: false })).error, true);
    assert.ok((await call(run, "look")).image);
    on({ t: "usage", in: 20, out: 5, cached: 3 });
    on({ t: "text", s: "Done" });
    return { why: "done" };
  };
  await talk.ask("Check", setup);
  assert.deepEqual(last().pieces.map((p) => p.t === "step" ? p.step.call.name : p.s), ["Looking", "read_block", "look", "Done"]);
  assert.equal(last().cost?.out, 5);
  assert.equal((await call(run)).error, true);
  assert.equal((await call("wrong")).error, true);
});

test("only a matching session remembers the block and the conversation", async () => {
  const { bridge, talk, asked, desk } = fake();
  bridge.ask = async (q, on) => {
    asked.push(q);
    on({ t: "session", id: "remember" });
    on({ t: "text", s: "Here." });
    return { why: "done" };
  };
  await talk.ask("Start", setup);
  await talk.ask("Continue", setup);
  assert.equal(asked[1].session, "remember");
  assert.doesNotMatch(asked[1].prompt, /document now/);
  desk.open(TEMPLATES[0].doc, { kind: "template" }, { trust: true });
  await talk.ask("Changed", setup);
  assert.match(asked[2].prompt, /document now/);
  await talk.ask("Model", { ...setup, models: { "agent:codex": "new" } });
  const other: Setup = { ...setup, provider: "agent:claude" };
  await talk.ask("Switch", other);
  talk.clear();
  await talk.ask("New", other);
  for (const i of [0, 3, 4, 5]) {
    assert.equal(asked[i].session, undefined);
    assert.match(asked[i].prompt, /document now/);
  }
});

test("an unseen edit gets one review in the same session and one undo", async () => {
  const { bridge, talk, desk, call, asked, last } = fake();
  const before = desk.view.text;
  bridge.ask = async (q, on) => {
    asked.push(q);
    on({ t: "session", id: "same" });
    await call(q.run, "patch_block", { patch: { params: { k: { value: 90 + asked.length } } }, why: "Change stiffness" });
    on({ t: "text", s: asked.length === 1 ? "Early" : "Final" });
    return { why: "done" };
  };
  await talk.ask("Change", setup);
  assert.equal(asked.length, 2);
  assert.equal(asked[1].session, "same");
  assert.match(asked[1].prompt, /Not finished/);
  assert.deepEqual(last().pieces.map((p) => p.t === "text" ? p.s : "step"), ["step", "step", "Final"]);
  assert.notEqual(desk.view.text, before);
  desk.undo();
  assert.equal(desk.view.text, before);
});

test("stop aborts the tool, refuses overlap and ignores late replies", async () => {
  const { bridge, engine, talk, stopped, last, call } = fake();
  let start!: () => void;
  const started = new Promise<void>((resolve) => { start = resolve; });
  let aborted = false;
  engine.run = (_job, _doc, _arg, signal) => new Promise((_resolve, reject) => {
    signal?.addEventListener("abort", () => { aborted = true; reject(signal.reason); });
    start();
  });
  bridge.ask = async (q, on) => {
    await call(q.run, "look");
    on({ t: "text", s: "Late" });
    return { why: "done" };
  };
  const done = talk.ask("Look", setup);
  await started;
  assert.equal((await call(null)).error, true);
  talk.stop();
  await done;
  assert.ok(aborted);
  assert.equal(stopped.length, 1);
  assert.equal(last().pieces.length, 1);
  assert.equal(last().end?.why, "stopped");
});

test("terminal calls share a group until 20 seconds of quiet", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { talk, call, last, desk, close } = fake();
  const before = desk.view.text;
  const change = (about: string) => call(null, "patch_block", { patch: { about }, why: "Change words" });
  await change("First.");
  t.mock.timers.tick(19_000);
  await change("Second.");
  await talk.ask("Overlap", setup);
  assert.equal(talk.view.items.length, 1);
  assert.equal(last().terminal, true);
  assert.equal(last().pieces.length, 2);
  t.mock.timers.tick(20_000);
  assert.equal(talk.view.busy, false);
  assert.equal(desk.view.undo, "From your terminal");
  desk.undo();
  assert.equal(desk.view.text, before);
  await call(null);
  assert.equal(talk.view.items.length, 2);
  close?.();
});

test("without a session the next question starts from the block alone", async () => {
  const { bridge, talk, asked } = fake();
  bridge.ask = async (q) => {
    asked.push(q);
    return { why: "done" };
  };
  await talk.ask("Earlier request", setup);
  await talk.ask("New request", setup);
  assert.equal(asked[1].session, undefined);
  assert.doesNotMatch(asked[1].prompt, /Earlier request/);
  assert.match(asked[1].prompt, /document now/);
});

test("parallel edits run in order, and bridge errors keep their wording", async () => {
  const { bridge, talk, desk, call, last } = fake();
  bridge.ask = async (q, on) => {
    const first = call(q.run, "patch_block", { patch: { about: "First." }, why: "First edit" });
    const second = call(q.run, "patch_block", { patch: { about: "Second." }, why: "Second edit" });
    on({ t: "text", s: "Checking" });
    await Promise.all([first, second]);
    return { why: "error", message: "Sign in again." };
  };
  await talk.ask("Change", setup);
  assert.equal(last().end?.message, "Sign in again.");
  assert.equal(desk.view.doc.about, "Second.");
  const [a, b, text] = last().pieces;
  assert.ok(a.t === "step" && b.t === "step" && text.t === "text");
  assert.ok(a.step.after && a.step.after === b.step.before);
  assert.equal(b.step.after, desk.view.text);
});

test("a call that nobody waits for any more changes nothing", async () => {
  const { talk, desk, late } = fake();
  const before = desk.view.text;
  const gone = new AbortController();
  gone.abort();
  const r = await late({ id: "late", run: null, name: "patch_block", input: { patch: { about: "Late." }, why: "x" } }, gone.signal);
  assert.ok(r.error);
  assert.equal(desk.view.text, before);
  talk.stop();
});

test("an answer about one block cannot change the next one", async () => {
  const { bridge, talk, desk, call } = fake();
  let reply!: AgentReply;
  bridge.ask = async (q) => {
    desk.open(TEMPLATES[0].doc, { kind: "template" }, { trust: true });
    reply = await call(q.run, "write_block", { document: { ...spring, title: "Wrong" }, why: "Change" });
    return { why: "done" };
  };
  await talk.ask("Change it", setup);
  assert.ok(reply.error);
  assert.match(reply.text, /opened another block/);
  assert.equal(desk.view.undo, null);
});

test("providers with a key: the list, what is missing, and keys of the computer", async () => {
  // Before there was a list, the provider that was in use counts as one that was set up
  assert.deepEqual(parseSetup('{"provider":"openai"}').added, ["openai"]);
  assert.deepEqual(parseSetup('{"provider":"claude","added":[]}').added, []);
  assert.deepEqual(parseSetup('{"provider":"claude","added":["groq","agent:codex","bad","groq",3]}').added, ["groq"]);
  assert.equal(lacking(null, true), "Choose an assistant");
  assert.equal(lacking({ ...FIRST, added: [] }, true), "Choose an assistant");
  assert.equal(lacking(setup, true), null);
  assert.equal(lacking(null, false), missing(FIRST));
  const groq: Setup = { ...FIRST, provider: "groq", models: { groq: "one" }, added: ["groq", "mistral"] };
  const asked: string[] = [];
  let told = 0;
  const off = watchSetup(() => told++);
  const before = setupStamp();
  await loadKeys({ get: async (o) => { asked.push(o); if (o.includes("mistral")) throw new Error("locked"); return "test-key"; }, set: async () => {} }, groq);
  assert.deepEqual(asked.sort(), ["https://api.groq.com", "https://api.mistral.ai"]);
  assert.equal(keyFor(groq), "test-key");
  assert.equal(lacking(groq, true), null);
  assert.ok(told > 0 && setupStamp() > before);
  saveKey(groq, "", false);
  assert.match(lacking(groq, true)!, /key/);
  // Without a storage the choice lasts as long as the page
  saveSetup(groq);
  assert.equal(savedSetup(true)?.provider, "groq");
  off();
});

test("a sign-in opens the page once, takes a code, and the list is new before it ends", async () => {
  const { bridge } = fake();
  const row = (signedIn: AgentInfo["signedIn"]): AgentInfo => ({ id: "claude", name: "Claude Code", found: true, signedIn, install: "", models: [] });
  let state: AgentInfo["signedIn"] = "no";
  let end!: (e: AgentEnd) => void;
  let page!: (p: SetupPage) => void;
  const typed: string[] = [];
  const visited: string[] = [];
  bridge.list = async () => [row(state)];
  bridge.setup = (_, on) => { page = on; return new Promise((r) => (end = r)); };
  bridge.enter = async (_, s) => { typed.push(s); };
  bridge.cancel = async () => end({ why: "stopped" });
  const s = new Setups(bridge, (url) => visited.push(url));
  await s.look();
  const first = s.start({ agent: "claude", act: "signIn" });
  assert.equal(await s.start({ agent: "claude", act: "install" }), false, "one at a time");
  page({ t: "page", url: "https://a.example", opened: true, paste: true });
  page({ t: "page", url: "https://b.example", opened: false, paste: true });
  assert.deepEqual(visited, ["https://b.example"]);
  s.enter("claude", " ");
  s.enter("claude", " code\n");
  assert.deepEqual(typed, ["code"]);
  let early = "";
  const off = s.subscribe(() => { if (!s.view.jobs.claude && !early) early = s.view.list[0].signedIn; });
  state = "yes";
  end({ why: "done" });
  assert.equal(await first, true);
  off();
  assert.equal(early, "yes");
  assert.deepEqual(s.view.said.claude, { s: "Signed in.", bad: false });
  const second = s.start({ agent: "claude", act: "signOut" });
  s.cancel("claude");
  assert.equal(await second, false);
  assert.equal(s.view.said.claude, undefined);
  const third = s.start({ agent: "claude", act: "install" });
  end({ why: "error", message: "No space." });
  await third;
  assert.deepEqual(s.view.said.claude, { s: "No space.", bad: true });
});

test("attached files reach the assistant as text and pictures, and stay on the message", async () => {
  const { bridge, talk, asked } = fake();
  bridge.ask = async (q, on) => { asked.push(q); on({ t: "text", s: "I see it." }); return { why: "done" }; };
  const picture = { mime: "image/jpeg" as const, base64: "AAAA" };
  await talk.ask("Build this", setup, [{ id: "1", name: "sketch.png", kind: "picture", pictures: [picture] }, { id: "2", name: "task.txt", kind: "text", text: "A mass of 2 kg", pictures: [] }]);
  assert.deepEqual(asked[0].images, [picture]);
  assert.match(asked[0].prompt, /A mass of 2 kg/);
  const said = talk.view.items[0];
  assert.ok(said.who === "person" && said.files?.length === 2 && said.text === "Build this");
  await talk.ask("Now heavier", setup);
  assert.equal(asked.at(-1)!.images, undefined);
});

test("choosing an assistant starts with its own default model and thinking level", () => {
  let s = parseSetup(JSON.stringify({ provider: "agent:codex", models: { "agent:codex": "one" } }), true);
  assert.deepEqual(presetOf(s, "agent:codex"), { model: "one" }, "what was set before there were defaults is the default");
  s = presetting(s, "agent:claude", { model: "opus", level: "high" });
  assert.equal(s.provider, "agent:codex");
  assert.equal(levelOf(s), undefined);
  s = choosing(s, "agent:claude");
  assert.deepEqual([modelOf(s), levelOf(s)], ["opus", "high"]);
  // Changed beside the message for now
  s = parseSetup(JSON.stringify({ ...s, models: { ...s.models, "agent:claude": "haiku" }, levels: { "agent:claude": "low" } }), true);
  assert.deepEqual([modelOf(s), levelOf(s)], ["haiku", "low"]);
  s = choosing(choosing(s, "agent:codex"), "agent:claude");
  assert.deepEqual([modelOf(s), levelOf(s)], ["opus", "high"]);
  s = presetting(s, "agent:claude", { model: "sonnet", level: "medium" });
  assert.deepEqual([modelOf(s), levelOf(s)], ["sonnet", "medium"], "the one in use takes a new default at once");
  assert.equal(levelOf(parseSetup('{"provider":"agent:claude","levels":{"agent:claude":"huge"}}', true)), undefined);
});
test("only levels that a model takes are offered", () => {
  const a = { id: "codex", name: "Codex", found: true, signedIn: "yes", install: "", models: [{ id: "a", name: "A", levels: ["low", "max", "ultra"] }, { id: "b", name: "B", levels: [] }, { id: "c", name: "C" }] } satisfies AgentInfo;
  assert.deepEqual([agentLevels(a, "a"), agentLevels(a, ""), agentLevels(a, "b"), agentLevels(a, "c")], [["low", "max"], [], [], ["low", "medium", "high"]]);
  assert.deepEqual(keyLevels({ ...FIRST, provider: "openai", models: { openai: "gpt-4.1" } }), []);
  assert.equal(keyLevels({ ...FIRST, provider: "openai", models: { openai: "gpt-6.3-astra" } }).length, 3);
  assert.deepEqual(keyLevels({ ...FIRST, provider: "mistral" }), []);
});
test("the thinking level goes to the program", async () => {
  const { bridge, talk, asked } = fake();
  bridge.ask = async (q) => { asked.push(q); return { why: "done" }; };
  await talk.ask("Hello", { ...setup, levels: { "agent:codex": "high" } });
  assert.equal(asked[0].effort, "high");
});
test("a program that cannot say who is signed in is believed after a sign-in", async () => {
  const { bridge } = fake();
  bridge.list = async () => [{ id: "codex", name: "Codex", found: true, signedIn: "unknown", install: "", models: [] }];
  const setups = new Setups(bridge, () => {});
  await setups.look();
  assert.equal(setups.view.list[0].signedIn, "unknown");
  await setups.start({ agent: "codex", act: "signIn" });
  assert.equal(setups.view.list[0].signedIn, "yes");
  await setups.start({ agent: "codex", act: "signOut" });
  assert.equal(setups.view.list[0].signedIn, "unknown");
});

test("an answer without a word or a step says so", async () => {
  const { bridge, talk, last, close } = fake();
  bridge.ask = async (_, on) => { on({ t: "usage", in: 41100, cached: 0, out: 489 }); return { why: "done" }; };
  await talk.ask("Build it", setup);
  assert.deepEqual(last().end, { why: "error", message: "The assistant ended without an answer. Ask again, or choose another AI model." });
  bridge.ask = async (_, on) => { on({ t: "text", s: "Here." }); return { why: "done" }; };
  await talk.ask("Again", setup);
  assert.equal(last().end?.why, "done");
  close?.();
});
