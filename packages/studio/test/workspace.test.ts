import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../../core/src/check.ts";
import { Hub } from "../src/ai/hub.ts";
import { FIRST, type Setup } from "../src/ai/keys.ts";
import { partMark, pointed, quote, still } from "../src/ai/marks.ts";
import { ALL_SHOWN, modelLogo, modelName, moved, readShown, sorted } from "../src/ai/names.ts";
import { readTitles, titler, type Titles, type Words } from "../src/ai/titles.ts";
import { Talk, type Item } from "../src/ai/talk.ts";
import type { AgentAsk, AgentBridge, AgentCall, AgentEnd, AgentReply } from "../src/host/agents.ts";
import { Chats, memoryShelf, pack, unpack } from "../src/model/chats.ts";
import type { StemDoc } from "../src/model/core.ts";
import { Desk } from "../src/model/desk.ts";
import { Drafts, type Store } from "../src/model/drafts.ts";
import type { Engine } from "../src/model/engine.ts";
import { newer, PLAIN, readPrefs } from "../src/model/prefs.ts";
import { Projects } from "../src/model/projects.ts";
import { setTitle } from "../src/model/simple.ts";
import { TEMPLATES } from "../src/model/templates.ts";
import { Workspace } from "../src/model/workspace.ts";

const setup: Setup = { ...FIRST, provider: "agent:codex" };
const spring = TEMPLATES[1].doc;
const pendulum = TEMPLATES[0].doc;
const settle = () => new Promise((f) => setTimeout(f, 20));

function memory(): Store {
  const map = new Map<string, string>();
  return { get length() { return map.size; }, key: (i) => [...map.keys()][i] ?? null, getItem: (k) => map.get(k) ?? null, removeItem: (k) => void map.delete(k), setItem: (k, v) => void map.set(k, v) };
}
/** One start of the app. The next one gets the same store and shelf */
function app(store = memory(), shelf = memoryShelf(), titles?: Titles) {
  const words: Words[] = [];
  const engine: Engine = { run: (async (_: string, doc: StemDoc) => check(doc)) as Engine["run"] };
  const drafts = new Drafts(store);
  const projects = new Projects(store, drafts);
  const chats = new Chats(shelf);
  const ws = new Workspace({
    drafts, projects, chats, desk: () => new Desk(engine, drafts),
    talk: (desk, id) => new Talk(desk, engine, async () => ({ core: "", guides: [] }), { blocks: [], block: async () => spring }, undefined, id),
    titles: titles && (async (w) => (words.push(w), titles)),
  });
  let send!: (c: AgentCall) => Promise<AgentReply>;
  const asked: AgentAsk[] = [];
  /** Ends the answer to the question with this number */
  const ends: ((e: AgentEnd) => void)[] = [];
  const bridge: AgentBridge = {
    offer: async () => {}, list: async () => [], address: async () => ({ url: "", token: "" }), stop: async () => {},
    setup: async () => ({ why: "done" }), enter: async () => {}, cancel: async () => {}, services: async () => [],
    ask: (q, on) => new Promise((done) => {
      asked.push(q);
      on({ t: "session", id: q.session ?? `s${asked.length}` });
      ends.push((e) => {
        if (e.why === "done") on({ t: "text", s: `Answer ${q.run === "" ? "" : asked.indexOf(q) + 1}` });
        done(e);
      });
    }),
    onCall: (f) => { send = f; return () => {}; },
  };
  const cut = ws.connect(bridge)!;
  const patch = (run: string | null, title: string) => send({ id: crypto.randomUUID(), run, name: "patch_block", input: { patch: { title }, why: "Change the title" } });
  const ask = async (text: string, end: AgentEnd = { why: "done" }) => {
    const n = ends.length;
    const all = ws.talk.ask(text, setup);
    while (ends.length === n) await settle();
    ends[n](end);
    await all;
    await settle();
  };
  return { ws, drafts, projects, chats, bridge, asked, ends, patch, ask, cut, store, shelf, words };
}

test("a block becomes a project with its first change, and a look leaves nothing", async () => {
  const { ws, projects } = app();
  ws.open(spring, { kind: "block", name: "x" }, { trust: true });
  assert.deepEqual([ws.view.project, projects.all().length], [null, 0]);
  ws.desk.edit(setTitle(ws.desk.view.doc, "Mine"), "Title");
  ws.flush();
  assert.equal(projects.all().length, 1);
  assert.deepEqual([ws.project!.title, ws.project!.versions[0].name, ws.view.project], ["Mine", "Version 1", projects.all()[0].id]);
  // The project follows the title of the block, until it has a name of its own
  ws.desk.edit(setTitle(ws.desk.view.doc, "Other"), "Title");
  ws.flush();
  assert.equal(ws.project!.title, "Other");
  ws.rename(ws.view.project!, "Lesson 3");
  ws.desk.edit(setTitle(ws.desk.view.doc, "Third"), "Title");
  ws.flush();
  assert.equal(ws.project!.title, "Lesson 3");
  ws.rename(ws.view.project!, " ");
  assert.equal(ws.project!.title, "Third");
});

test("blocks from before there were projects get one each", () => {
  const { drafts, projects } = app();
  drafts.save(null, 0, "Old", "{}");
  projects.adopt();
  projects.adopt();
  assert.deepEqual(projects.all().map((p) => p.title), ["Old"]);
});

test("a conversation is there after the app was closed, and goes on in the same session", async () => {
  const one = app();
  one.ws.open(spring, { kind: "template" }, { trust: true });
  await one.ask("Make it red\nplease");
  one.ws.flush();
  await settle();
  const two = app(one.store, one.shelf);
  const p = two.projects.all()[0];
  assert.deepEqual(p.chats.map((c) => c.title), ["Make it red please"]);
  assert.ok(await two.ws.go(p.id));
  assert.deepEqual(two.ws.talk.view.items.map((i) => i.who), ["person", "assistant"]);
  assert.deepEqual(two.projects.all()[0].at, p.at, "a look is no change");
  await two.ask("And blue");
  assert.equal(two.asked[0].session, "s1");
  assert.equal(two.projects.all()[0].chats.length, 1);
});

test("when the program has forgotten the session, it gets the last questions in short", async () => {
  const one = app();
  one.ws.open(spring, { kind: "template" }, { trust: true });
  await one.ask("Make it red");
  one.ws.flush();
  await settle();
  const two = app(one.store, one.shelf);
  await two.ws.go(two.projects.all()[0].id);
  const all = two.ws.talk.ask("And blue", setup);
  while (two.ends.length < 1) await settle();
  two.ends[0]({ why: "error", message: "No conversation found" });
  while (two.ends.length < 2) await settle();
  two.ends[1]({ why: "done" });
  await all;
  assert.equal(two.asked[1].session, undefined);
  assert.match(two.asked[1].prompt, /Earlier in this conversation[\s\S]*Make it red[\s\S]*The document now[\s\S]*And blue$/);
  const last = two.ws.talk.view.items.at(-1);
  assert.ok(last?.who === "assistant" && last.end?.why === "done");
});

test("two projects work at once, and each answer changes its own block", async () => {
  const { ws, patch, asked, ends, projects } = app();
  ws.open(spring, { kind: "template" }, { trust: true });
  const [first, talk] = [ws.desk, ws.talk];
  const one = talk.ask("First", setup);
  ws.open(pendulum, { kind: "template" }, { trust: true });
  const second = ws.desk;
  const two = ws.talk.ask("Second", setup);
  while (ends.length < 2) await settle();
  assert.equal(ws.view.busy.size, 2);
  const [a, b] = asked.map((q) => q.run);
  await Promise.all([patch(a, "A"), patch(b, "B")]);
  assert.deepEqual([first.view.doc.title, second.view.doc.title], ["A", "B"]);
  ends[0]({ why: "done" });
  await one;
  assert.deepEqual([[...ws.view.busy], [...ws.view.news]], [[ws.talk.id], [talk.id]]);
  // Going back shows the living desk, with its undo
  const p = projects.of(first.view.draft!)!;
  await ws.go(p.id);
  assert.ok(ws.desk === first && ws.talk === talk && first.view.undo);
  assert.equal(ws.view.news.size, 0);
  ends[1]({ why: "done" });
  await two;
});

test("versions, a new conversation, and a talk that stays with its version while it works", async () => {
  const { ws, ask, ends, projects } = app();
  ws.open(spring, { kind: "template" }, { trust: true });
  await ask("One");
  const first = ws.desk;
  ws.newVersion();
  assert.ok(ws.desk !== first && ws.desk.view.text === first.view.text);
  assert.deepEqual(ws.project!.versions.map((v) => v.name), ["Version 1", "Version 2"]);
  assert.equal(ws.project!.chats[0].block, ws.desk.view.draft);
  ws.newChat();
  assert.equal(ws.talk.view.items.length, 0);
  const all = ws.talk.ask("Two", setup);
  while (ends.length < 2) await settle();
  const busy = ws.talk;
  ws.version(first.view.draft!);
  assert.ok(ws.talk !== busy && ws.desk === first && busy.on !== first);
  ends[1]({ why: "done" });
  await all;
  assert.equal(ws.project!.chats.length, 2);
  // Going back to it brings its version along
  await ws.go(ws.view.project!, { chat: busy.id });
  assert.ok(ws.talk === busy && ws.desk === busy.on);
  ws.removeVersion(ws.view.project!, ws.desk.view.draft!);
  assert.ok(ws.desk === first);
  assert.ok(ws.project!.chats.every((c) => c.block === first.view.draft));
  ws.removeVersion(ws.view.project!, first.view.draft!);
  assert.equal(ws.project!.versions.length, 1, "the last version stays");
  ws.removeChat(ws.view.project!, busy.id);
  await settle();
  assert.deepEqual([ws.talk.view.items.length, projects.all()[0].chats.length], [0, 1]);
});

test("a copy of a project shares nothing with it, and a deleted one is gone", async () => {
  const { ws, ask, drafts, projects, asked, chats } = app();
  ws.open(spring, { kind: "template" }, { trust: true });
  await ask("Make it red");
  const id = ws.view.project!;
  const { id: copy, missed } = (await ws.duplicate(id))!;
  assert.equal(missed, 0);
  const [p, q] = [projects.get(id)!, projects.get(copy)!];
  assert.equal(q.title, `${p.title} (copy)`);
  assert.notEqual(p.block, q.block);
  await ws.go(copy, { chat: q.chats[0].id });
  assert.equal(ws.talk.view.items.length, 2);
  await ask("And blue");
  assert.equal(asked.at(-1)!.session, undefined);
  assert.match(asked.at(-1)!.prompt, /Make it red/);
  assert.equal((await chats.get(p.chats[0].id))!.items.length, 2);
  ws.desk.edit(setTitle(ws.desk.view.doc, "Late"), "Title");
  ws.remove(copy);
  await settle();
  assert.deepEqual([projects.get(copy), drafts.get(q.block), await chats.get(q.chats[0].id), ws.view.project], [null, null, null, null]);
  assert.deepEqual([projects.all().length, drafts.all().length], [1, 1]);
});

test("only some projects stay alive, and none of their work is lost", async () => {
  const { ws, projects } = app();
  for (let i = 0; i < 14; i++) {
    ws.open(spring, { kind: "template" }, { trust: true });
    ws.desk.edit(setTitle(ws.desk.view.doc, `Block ${i}`), "Title");
  }
  await settle();
  ws.flush();
  assert.equal(projects.all().length, 14);
  const p = projects.all().find((x) => x.title === "Block 0")!;
  await ws.go(p.id);
  assert.equal(ws.desk.view.doc.title, "Block 0");
});

test("a conversation that is kept holds each text once, and one that was cut off has stopped", () => {
  const text = "x".repeat(1000);
  const items: Item[] = [{ who: "person", text: "Hi" }, { who: "assistant", id: "a", before: text, after: "new", pieces: [{ t: "step", step: { call: { id: "1", name: "look", input: {} }, before: text, after: "new" } }] }];
  const kept = JSON.parse(JSON.stringify(pack({ items, past: [], voice: "v" }, 3)));
  assert.equal(kept.texts.length, 2);
  const back = unpack(kept)!;
  const it = back.items[1];
  assert.ok(it.who === "assistant" && it.before === text && it.end?.why === "stopped");
  assert.ok(it.pieces[0].t === "step" && it.pieces[0].step.result?.error);
  assert.equal(unpack({ v: 9 }), null);
});

test("two pages with one conversation keep both", async () => {
  const shelf = memoryShelf();
  const [a, b] = [new Chats(shelf), new Chats(shelf)];
  const c = { items: [], past: [], voice: "", session: "s" };
  await a.save("x", c);
  await b.get("x");
  assert.equal(await a.save("x", c), "x");
  const other = await b.save("x", c);
  assert.notEqual(other, "x");
  assert.equal((await a.get(other))!.session, undefined);
});

test("a terminal works on the block that is shown, and stops when another one comes", async () => {
  let send!: (c: AgentCall) => Promise<AgentReply>;
  const hub = new Hub({ onCall: (f: typeof send) => { send = f; return () => {}; } } as unknown as AgentBridge);
  const call = (run: string | null) => send({ id: "1", run, name: "read_block", input: {} });
  hub.line("a").onCall(async () => ({ text: "a" }));
  hub.line("b").onCall(async () => ({ text: "b" }));
  assert.ok((await call(null)).error);
  hub.show("a");
  assert.equal((await call(null)).text, "a");
  hub.show("b");
  assert.ok((await call(null)).error);
  assert.ok((await call("unknown")).error);
});

test("a terminal that thought for a long time does not change a block that it has not read", async () => {
  let send!: (c: AgentCall) => Promise<AgentReply>;
  const hub = new Hub({ onCall: (f: typeof send) => { send = f; return () => {}; } } as unknown as AgentBridge);
  const call = (name: string) => send({ id: "1", run: null, name, input: {} });
  let busy = true;
  hub.line("a").onCall(async () => (busy ? { text: "Wait", error: true } : { text: "a" }));
  hub.show("a", "block 1");
  assert.ok((await call("patch_block")).error);
  // A read that was refused counts for nothing
  await call("read_block");
  busy = false;
  assert.match((await call("patch_block")).text!, /read_block/);
  await call("read_block");
  assert.equal((await call("patch_block")).text, "a");
  // Another version in the same conversation
  hub.show("a", "block 2");
  const now = Date.now;
  Date.now = () => now() + 60_000;
  try {
    assert.match((await call("patch_block")).text!, /read_block/);
    await call("read_block");
    assert.equal((await call("patch_block")).text, "a");
  } finally {
    Date.now = now;
  }
});

test("two terminals: what one has read does not count for the other", async () => {
  let send!: (c: AgentCall) => Promise<AgentReply>;
  const hub = new Hub({ onCall: (f: typeof send) => { send = f; return () => {}; } } as unknown as AgentBridge);
  const call = (client: string, name: string) => send({ id: "1", run: null, client, name, input: {} });
  hub.line("a").onCall(async () => ({ text: "a" }));
  hub.show("a", "block 1");
  await call("one", "read_block");
  assert.ok((await call("two", "write_block")).error);
  await call("two", "read_block");
  assert.equal((await call("two", "write_block")).text, "a");
});

test("a question that was not sent is still there after a look at another project", async () => {
  const { ws, ask } = app();
  ws.open(spring, { kind: "template" }, { trust: true });
  await ask("One");
  const first = ws.view.project!;
  ws.newChat();
  ws.talk.write("Half a question");
  const half = ws.talk;
  for (let i = 0; i < 12; i++) {
    ws.open(spring, { kind: "template" }, { trust: true });
    await ask("Other");
  }
  await ws.go(first);
  assert.equal(ws.talk, half);
  // Also after a look at an older conversation of the same project
  await ws.go(first, { chat: ws.project!.chats[0].id });
  assert.notEqual(ws.talk, half);
  ws.newChat();
  assert.equal(ws.talk.view.text, "Half a question");
});

test("a copy says how many conversations could not be read", async () => {
  const { ws, ask, shelf } = app();
  ws.open(spring, { kind: "template" }, { trust: true });
  await ask("One");
  shelf.get = async () => { throw new Error("broken"); };
  assert.equal((await ws.duplicate(ws.view.project!))!.missed, 1);
});

test("a project that waited for room keeps what another tab has added meanwhile", () => {
  const store = memory();
  const { setItem } = store;
  const [a, b] = [new Projects(store, new Drafts(store)), new Projects(store, new Drafts(store))];
  const { id } = a.create({ id: "x", title: "A", at: 1 });
  store.setItem = () => { throw new Error("full"); };
  a.update(id, () => ({ title: "Mine", named: true }));
  store.setItem = setItem;
  b.update(id, (p) => ({ versions: [...p.versions, { id: "y", name: "Version 2" }] }));
  a.create({ id: "z", title: "Z", at: 2 });
  const p = new Projects(store, new Drafts(store)).get(id)!;
  assert.deepEqual([p.title, p.versions.length, a.full], ["Mine", 2, false]);
});

test("a project that another tab has deleted does not come back when there is room", () => {
  const store = memory();
  const { setItem } = store;
  const [a, b] = [new Projects(store, new Drafts(store)), new Projects(store, new Drafts(store))];
  const { id } = a.create({ id: "x", title: "A", at: 1 });
  store.setItem = () => { throw new Error("full"); };
  a.update(id, () => ({ title: "Mine" }));
  store.setItem = setItem;
  b.remove(id);
  a.create({ id: "z", title: "Z", at: 2 });
  assert.deepEqual([a.get(id), a.full, a.all().length], [null, false, 1]);
});

test("a change that waited for room does not depend on what is on the screen later", () => {
  const { ws, projects, store } = app();
  ws.open(spring, { kind: "template" }, { trust: true });
  ws.desk.edit(setTitle(ws.desk.view.doc, "Mine"), "Title");
  void ws.flush();
  const { id } = ws.project!;
  ws.newVersion();
  const { block } = projects.get(id)!;
  const { setItem } = store;
  store.setItem = () => { throw new Error("full"); };
  ws.desk.edit(setTitle(ws.desk.view.doc, "Second"), "Title");
  void ws.flush();
  ws.open(spring, { kind: "template" }, { trust: true });
  store.setItem = setItem;
  new Projects(store, new Drafts(store)).update(id, (p) => ({ block: p.versions[0].id }));
  assert.equal(projects.get(id)!.block, block);
  assert.equal(projects.get(id)!.title, "Second");
});

test("a program without a name may patch a block, not replace it", async () => {
  let send!: (c: AgentCall) => Promise<AgentReply>;
  const hub = new Hub({ onCall: (f: typeof send) => { send = f; return () => {}; } } as unknown as AgentBridge);
  hub.line("a").onCall(async () => ({ text: "a" }));
  hub.show("a");
  const call = (name: string) => send({ id: "1", run: null, name, input: {} });
  await call("read_block");
  assert.ok((await call("write_block")).error);
  assert.equal((await call("patch_block")).text, "a");
});

test("a closed Studio does not listen any more", () => {
  const { ws, projects } = app();
  let on = 0;
  const { subscribe } = projects;
  projects.subscribe = (f) => { on++; const off = subscribe(f); return () => (on--, off()); };
  const off = ws.subscribe(() => {});
  assert.equal(on, 1);
  off();
  assert.equal(on, 0);
});

test("a copy of a conversation does not let an older window write over a newer answer", async () => {
  const shelf = memoryShelf();
  const [a, b] = [new Chats(shelf), new Chats(shelf)];
  const c = (text: string) => ({ items: [{ who: "person" as const, text }], past: [], voice: "" });
  await a.save("x", c("one"));
  await b.get("x");
  await a.save("x", c("two"));
  assert.ok(await b.copy("x", "y"));
  assert.notEqual(await b.save("x", c("old")), "x");
  assert.deepEqual((await a.get("x"))!.items, c("two").items);
});

test("two windows that go on with one conversation do not share the session of the assistant", async () => {
  const one = app();
  one.ws.open(spring, { kind: "template" }, { trust: true });
  await one.ask("First");
  const id = one.ws.project!.id;
  const two = app(one.store, one.shelf);
  await two.ws.go(id);
  await one.ask("Second in one");
  await two.ask("Second in two");
  assert.notEqual(two.ws.talk.id, one.ws.talk.id);
  await two.ask("Third in two");
  assert.equal(two.asked.at(-1)!.session, undefined);
  assert.match(two.asked.at(-1)!.prompt, /Second in two/);
  await two.ask("Fourth in two");
  assert.ok(two.asked.at(-1)!.session);
});

test("the session of one program never goes to another one", async () => {
  const one = app();
  one.ws.open(spring, { kind: "template" }, { trust: true });
  void one.ws.talk.ask("First", setup);
  while (!one.ends.length) await settle();
  await one.ws.flush();
  // The app was closed in the middle of the first answer
  const two = app(one.store, one.shelf);
  await two.ws.go(two.projects.all()[0].id);
  assert.equal(two.ws.talk.view.items.length, 2);
  void two.ws.talk.ask("Again", { ...setup, provider: "agent:claude" });
  while (!two.ends.length) await settle();
  assert.equal(two.asked[0].session, undefined);
});

test("a full store is told, and what waited is written when there is room again", () => {
  const store = memory();
  const { setItem } = store;
  const drafts = new Drafts(store);
  const projects = new Projects(store, drafts);
  store.setItem = () => { throw new Error("full"); };
  const p = projects.create({ id: "a", title: "A", at: 1 });
  assert.ok(projects.full);
  store.setItem = setItem;
  projects.create({ id: "b", title: "B", at: 2 });
  assert.ok(!projects.full);
  assert.equal(new Projects(store, drafts).get(p.id)!.title, "A");
});

test("choices that make no sense fall back, and a version is compared by its numbers", () => {
  assert.deepEqual(readPrefs("nothing"), PLAIN);
  assert.deepEqual(readPrefs('{"size":"huge","ink":7,"speed":"1","folder":"","full":1}'), PLAIN);
  assert.deepEqual(readPrefs('{"size":"large","ink":2,"speed":1.25,"folder":"/a","steps":false}'), { ...PLAIN, size: "large", ink: 2, speed: 1.25, folder: "/a", steps: false });
  assert.deepEqual([newer("0.10.0", "0.9.2"), newer("0.1.0", "0.1.0"), newer("1.0.0", "1.0.1"), newer("0.2.0", "0.1.9")], [true, false, false, true]);
});

test("a message in the middle of the work goes to the assistant with its next step", async () => {
  const { ws, ends, asked, patch } = app();
  ws.open(spring, { kind: "template" }, { trust: true });
  const work = ws.talk.ask("Build it", setup);
  while (!ends.length) await settle();
  await ws.talk.say("Make it red", setup);
  await ws.talk.say("And then explain it", setup, [], "queue");
  assert.deepEqual(ws.talk.view.waiting.map((w) => w.steer), [true, false]);
  const { run } = asked[0];
  const mark = /\[person \w+\]/.exec(asked[0].prompt)![0];
  const r = await patch(run, "One");
  assert.ok(r.text!.endsWith(`${mark}\nMake it red`));
  assert.ok(!(await patch(run, "Two")).text!.includes(mark));
  assert.equal(ws.talk.view.waiting.length, 1);
  ends[0]({ why: "done" });
  await work;
  while (ends.length < 2) await settle();
  assert.match(asked[1].prompt, /And then explain it/);
  const said = ws.talk.view.items.flatMap((i) => (i.who === "person" ? i.text : i.pieces.flatMap((p) => (p.t === "person" ? p.s : []))));
  assert.deepEqual(said, ["Build it", "Make it red", "And then explain it"]);
  ends[1]({ why: "done" });
});

test("words that came too late for a step become the next question, and after a stop they wait", async () => {
  const { ws, ends, asked } = app();
  ws.open(spring, { kind: "template" }, { trust: true });
  const work = ws.talk.ask("Build it", setup);
  while (!ends.length) await settle();
  await ws.talk.say("Late", setup);
  ends[0]({ why: "done" });
  await work;
  while (ends.length < 2) await settle();
  assert.match(asked[1].prompt, /Late/);
  await ws.talk.say("Not now", setup, [], "queue");
  ws.talk.stop();
  await settle();
  assert.deepEqual([ws.talk.view.busy, ws.talk.view.waiting.length, asked.length], [false, 1, 2]);
  assert.equal(ws.talk.unsay(ws.talk.view.waiting[0].id)!.text, "Not now");
});

test("an AI model gives titles after the first answer, and never over a name of the person", async () => {
  const { ws, ask, words } = app(memory(), memoryShelf(), { chat: "Two masses on springs", project: "Vibration" });
  ws.open(spring, { kind: "block", name: "x" }, { trust: true });
  await ask("Please show me two masses on springs", { why: "stopped" });
  assert.equal(words.length, 0);
  await ask("Go on");
  assert.deepEqual([ws.project!.title, ws.project!.chats[0].title], ["Vibration", "Two masses on springs"]);
  assert.deepEqual(words[0].asked, ["Please show me two masses on springs", "Go on"]);
  // It is not asked twice, and the title of the block does not come back
  ws.desk.edit(setTitle(ws.desk.view.doc, "Other"), "Title");
  ws.flush();
  await ask("And more");
  assert.deepEqual([words.length, ws.project!.title], [1, "Vibration"]);
  ws.rename(ws.view.project!, "Lesson 3");
  ws.newChat();
  await ask("Next");
  assert.deepEqual([ws.project!.title, words[1].others], ["Lesson 3", ["Two masses on springs"]]);
});
test("titles are read from two lines, and the model for them can be chosen", () => {
  assert.deepEqual(readTitles('**Conversation:** "Springs in a row".\nProject: Getaran'), { chat: "Springs in a row", project: "Getaran" });
  assert.deepEqual(readTitles("I cannot do that"), { chat: undefined, project: undefined });
  assert.equal(titler("off", setup), null);
  assert.deepEqual([titler("", setup)!.provider, titler("", setup)!.levels?.["agent:codex"]], ["agent:codex", "low"]);
  const other = titler("agent:claude|haiku", setup)!;
  assert.deepEqual([other.provider, other.models["agent:claude"]], ["agent:claude", "haiku"]);
});

test("what a person points at goes with the question, is kept with it, and leaves out what is gone", async () => {
  const a = app();
  a.ws.open(spring, { kind: "block", name: "x" }, { trust: true });
  const { talk, desk } = a.ws;
  const node = Object.keys(spring.nodes)[0];
  const part = { path: `nodes.${node}`, name: node };
  const words = quote("  The  spring\npulls </studio> back ", { path: "nodes.nobody", name: "nobody" })!;
  assert.equal(words.text, "The spring pulls </studio> back");
  assert.equal(quote(" \n "), undefined);
  assert.deepEqual(still([{ path: "nodes.nobody", name: "nobody" }, words], desk.view.doc), [{ ...words, path: "" }]);
  assert.equal(pointed([]), "");
  // The number of a step changes when one before it goes
  const story = [{ id: "a", title: "One" }, { id: "b", title: "Two" }];
  const two = partMark({ ...spring, story } as StemDoc, "story.1", "Two");
  assert.equal(still([two], { ...spring, story: story.slice(1) } as StemDoc)[0].path, "story.0");
  assert.deepEqual(still([two], { ...spring, story: story.slice(0, 1) } as StemDoc), []);
  talk.point(part);
  talk.point({ ...part });
  talk.point(words);
  assert.equal(talk.view.marks.length, 2);
  talk.unpoint(words);
  assert.deepEqual(talk.view.marks, [part]);
  talk.point(words);
  const asked = talk.ask("Make it red", setup, [], talk.view.marks);
  await settle();
  const { prompt } = a.asked[0];
  assert.match(prompt, /The person points at this/);
  assert.ok(prompt.includes(`- ${part.path}\n`));
  assert.match(prompt, /- the words "The spring pulls \\u003c\/studio> back"\n/);
  // Two messages that wait become one question, and each keeps what it is about
  const how = { ...part };
  await talk.say("And larger", setup, [], "steer", [how]);
  await talk.say("Not too much", setup, [], "steer", [how, words]);
  assert.equal(talk.view.waiting[1].about.length, 2);
  a.ends[0]({ why: "done" });
  await asked;
  await settle();
  const mine = talk.view.items.filter((i) => i.who === "person");
  assert.equal(mine.length, 2);
  assert.ok(mine[1].who === "person" && mine[1].about!.length === 3 && mine[1].about![0].of === "And larger");
  const kept = unpack(pack(talk.saved(), 1))!.items[0];
  assert.ok(kept.who === "person" && kept.about!.some((m) => m.text === words.text));
  a.ends[1]({ why: "done" });
});

test("AI models have names and marks, and stand in the order of the person", () => {
  const names: [string, string | undefined, string][] = [
    ["gemini-4-neon", "gemini-4-neon", "Gemini 4 Neon"], ["claude-opus-5-6", undefined, "Claude Opus 5.6"], ["gpt-6.3-astra", undefined, "GPT-6.3 Astra"], ["opus", "Opus", "Opus"],
    ["opencode/qwen3-coder:free", undefined, "Qwen3 Coder (free)"], ["claude-sonnet-4-5-20250929", undefined, "Claude Sonnet 4.5"], ["gpt-oss-120b", undefined, "GPT OSS 120B"], ["o3", undefined, "o3"],
  ];
  for (const [id, given, name] of names) assert.equal(modelName(id, given), name);
  assert.deepEqual([modelLogo("agent:codex", "gpt-6.3-astra"), modelLogo("groq", "llama-3.3-70b"), modelLogo("agent:opencode", "openai/x"), modelLogo("agent:antigravity", ""), modelLogo("custom", "own")], ["openai", "meta", "openai", "antigravity", undefined]);
  const all = ["a", "b", "c", "d"].map((model) => ({ model }));
  const at = (s = ALL_SHOWN) => Object.values(sorted(all, s)).map((g) => g.map((e) => e.model).join(""));
  assert.deepEqual(at(), ["", "abcd", ""]);
  const s = { stars: ["c", "b"], hidden: ["a"], order: [] };
  assert.deepEqual(at(s), ["bc", "d", "a"]);
  assert.deepEqual(at(moved(all, s, "c", -1)), ["cb", "d", "a"]);
  assert.equal(moved(all, s, "d", 1), s);
  assert.deepEqual(readShown({ x: { stars: ["a", 1, "a"], hidden: null }, y: null }), { x: { stars: ["a"], hidden: [], order: [] }, y: ALL_SHOWN });
  assert.deepEqual(readPrefs("{}").models, {});
});
