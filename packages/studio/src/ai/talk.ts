/** The conversation on the screen, and behind it the one that the model sees. */
import type { Desk } from "../model/desk.ts";
import type { Engine } from "../model/engine.ts";
import { Agent, calls, reason, refused } from "./agent.ts";
import type { AgentBridge, AgentCall, AgentReply } from "../host/agents.ts";
import { agentId, levelOf, modelOf, missing, providerFor, voice, type Setup } from "./keys.ts";
import { run, toolSpecs, type Event, type End } from "./loop.ts";
import { enclosed, type Attached } from "./attach.ts";
import type { Skill } from "./guides.ts";
import { question, systemPrompt, type Past } from "./prompt.ts";
import { leftOver, nothingOpen, tools, type Bench } from "./tools.ts";
import type { Call, Message, Provider, Result, Usage } from "./types.ts";

export type Step = { call: Call; result?: Result; /** The document around a change */ before?: string; after?: string };
export type Piece = { t: "text"; s: string } | { t: "step"; step: Step };
export type Item = { who: "person"; text: string; files?: readonly Attached[] } | { who: "assistant"; terminal?: boolean; desktop?: boolean; id: string; pieces: Piece[]; end?: End; /** What it cost, when the provider says so */ cost?: Usage & { requests: number }; before: string; after: string };
export type Chat = { items: Item[]; terminal?: boolean; bridgeError?: string; busy: boolean; /** The model changed, so it does not know what was said before */ fresh: boolean };

type Blocks = Pick<Bench, "blocks" | "block">;
export class Talk {
  view: Chat = { items: [], busy: false, fresh: false };
  private readonly desk: Desk;
  private readonly engine: Engine;
  private readonly skill: () => Promise<Skill>;
  private readonly blocks: Blocks;
  private readonly make: (s: Setup) => Promise<Provider>;
  /** What the model sees. It starts again after each finished answer, because all that lasts is in the document */
  private history: Message[] = [];
  /** The finished questions, in short */
  private past: Past[] = [];
  private told = new Set<string>();
  private voice = "";
  /** The document as the model knows it. Null when it cannot know: the person made an edit while it worked, or the JSON had a mistake */
  private known: string | null = null;
  private open = nothingOpen();
  private stopper: AbortController | null = null;
  private agent?: Agent;
  private offered?: Promise<void>;
  private terminal?: { queue: ReturnType<typeof calls>; timer?: ReturnType<typeof setTimeout>; pending: number };
  private readonly listeners = new Set<() => void>();
  constructor(desk: Desk, engine: Engine, skill: () => Promise<Skill>, blocks: Blocks, make = providerFor) {
    this.desk = desk;
    this.engine = engine;
    this.skill = skill;
    this.blocks = blocks;
    this.make = make;
  }

  connect(bridge?: AgentBridge) {
    if (!bridge) return;
    const agent = new Agent(bridge);
    this.agent = agent;
    this.set({ bridgeError: undefined });
    // Defer until React has finished its development mount and cleanup.
    this.offered = Promise.resolve().then(async () => {
      if (this.agent !== agent) return;
      await bridge.offer(toolSpecs(tools(this.bench("", "", [], new Set()))));
    }).catch((e) => { if (this.agent === agent) this.set({ bridgeError: reason(e) }); });
    const off = bridge.onCall((c) => c.run === null ? this.fromTerminal(c) : agent.accept(c));
    return () => {
      off();
      this.stop();
      this.agent = undefined;
    };
  }

  private async fromTerminal(c: AgentCall): Promise<AgentReply> {
    if (!this.terminal && this.view.busy) return refused("The assistant is working. Wait for the answer, then try again.");
    if (!this.terminal) {
      const id = crypto.randomUUID();
      const before = this.desk.view.text;
      this.stopper = new AbortController();
      const { signal } = this.stopper;
      const bench = this.bench(id, "From your terminal", [], new Set());
      const ready = this.skill().then((skill) => { bench.guides = skill.guides; }, () => {});
      const queue = calls({ tools: tools(bench), signal, on: this.events(id) }, ready);
      this.terminal = { queue, pending: 0 };
      this.set({ busy: true, terminal: true, items: [...this.view.items, { who: "assistant", terminal: true, id, pieces: [], before, after: before }] });
    }
    const group = this.terminal;
    clearTimeout(group.timer);
    group.pending++;
    try {
      return await group.queue.call(c);
    } finally {
      group.pending--;
      if (!group.pending && this.terminal === group) group.timer = setTimeout(() => this.endTerminal(), 20_000);
    }
  }
  private endTerminal() {
    if (!this.terminal) return;
    clearTimeout(this.terminal.timer);
    this.terminal = undefined;
    this.stopper = null;
    this.set({ busy: false, terminal: false });
  }
  private bench(id: string, label: string, guides: Skill["guides"], told: Set<string>): Bench {
    const { desk } = this;
    const { opened } = desk;
    return {
      ...this.blocks,
      guides,
      told,
      read: () => ({ doc: desk.view.doc, slip: desk.view.slip ? `line ${desk.view.slip.line}: ${desk.view.slip.message}` : undefined }),
      apply: async (doc, s) => {
        if (desk.opened !== opened) throw new Error("The person has opened another block. Stop here");
        const before = desk.view.text;
        const r = await desk.apply(doc, label, id, s);
        if (r.ok) this.known = !this.terminal && before === this.known ? desk.view.text : null;
        if (r.ok && desk.view.text !== before) this.changed(id, before, desk.view.text);
        return r;
      },
      check: (doc, s) => this.engine.run("check", doc, undefined, s),
      describe: (doc, s) => this.engine.run("describe", doc, undefined, s),
      compute: (doc, q, s) => this.engine.run("compute", doc, q, s),
      look: async (doc, shot, s) => {
        const { notes, ...image } = await this.engine.run("look", doc, shot, s);
        return { image, notes };
      },
    };
  }
  private events(id: string) {
    return (e: Event) => {
      if (e.t === "text") this.answer(id, ({ pieces }) => {
        const last = pieces.at(-1);
        return { pieces: last?.t === "text" ? [...pieces.slice(0, -1), { t: "text", s: last.s + e.s }] : [...pieces, { t: "text", s: e.s }] };
      });
      else if (e.t === "usage") {
        const u = e.usage;
        this.answer(id, ({ cost: c }) => ({ cost: { requests: (c?.requests ?? 0) + 1, in: (c?.in ?? 0) + u.in, cached: (c?.cached ?? 0) + u.cached, out: (c?.out ?? 0) + u.out } }));
      } else if (e.t === "again") this.answer(id, ({ pieces }) => ({ pieces: pieces.at(-1)?.t === "text" ? pieces.slice(0, -1) : pieces }));
      else if (e.t === "call") this.answer(id, ({ pieces }) => ({ pieces: [...pieces, { t: "step", step: { call: e.call } }] }));
      else if (e.t === "result") this.answer(id, ({ pieces }) => ({ pieces: pieces.map((p) => (p.t === "step" && p.step.call.id === e.result.id && !p.step.result ? { t: "step", step: { ...p.step, result: e.result } } : p)) }));
    };
  }
  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => void this.listeners.delete(f);
  };
  private set(next: Partial<Chat>) {
    this.view = { ...this.view, ...next };
    this.listeners.forEach((f) => f());
  }
  clear(): void {
    this.stop();
    this.forget();
    this.past = [];
    this.set({ items: [], fresh: false });
  }
  private forget(): void {
    if (this.agent) this.agent.session = undefined;
    this.history = [];
    this.told = new Set();
    this.open = nothingOpen();
  }
  stop(): void {
    this.stopper?.abort();
    this.endTerminal();
  }
  private answer(id: string, f: (a: Extract<Item, { who: "assistant" }>) => Partial<Extract<Item, { who: "assistant" }>>) {
    this.set({ items: this.view.items.map((i) => (i.who === "assistant" && i.id === id ? { ...i, ...f(i) } : i)) });
  }

  async ask(text: string, setup: Setup, files: readonly Attached[] = []): Promise<void> {
    if (this.view.busy || !text.trim() || missing(setup)) return;
    const { desk } = this;
    const id = `ai:${crypto.randomUUID().slice(0, 8)}`;
    const now = voice(setup);
    const fresh = (!!this.history.length || !!this.past.length) && this.voice !== now;
    if (fresh) {
      this.forget();
      this.past = [];
    }
    // A desktop session keeps its history. A key provider only keeps a cut-off answer.
    const agent = agentId(setup.provider);
    const goesOn = agent ? !!this.agent?.session : !!this.history.length;
    const { past, history } = this;
    const { view } = desk;
    const changed = (goesOn || (!agent && !!past.length)) && view.text !== this.known;
    const document = !view.slip && (!goesOn || changed) ? view.text : undefined;
    // A draft that was kept aside does not hold what the person has changed since
    const kept = !!this.open.refused && !view.slip && view.doc === this.open.over;
    const dropped = !!this.open.refused && !kept;
    if (dropped) this.open.refused = this.open.over = null;
    if (document !== undefined) this.known = document;
    else if (view.slip) this.known = null;
    const said = question(text.trim(), { selected: view.selected === "block" ? null : view.selected, changed, draft: dropped ? "gone" : kept && changed ? "kept" : undefined, past: goesOn || agent ? [] : past, document, slip: view.slip ? `line ${view.slip.line}: ${view.slip.message}` : undefined }) + enclosed(files);
    const images = files.flatMap((f) => f.pictures);
    this.voice = now;
    this.stopper = new AbortController();
    const { signal } = this.stopper;
    this.set({ busy: true, fresh, items: [...this.view.items, { who: "person", text: text.trim(), ...(files.length ? { files } : {}) }, { who: "assistant", desktop: !!agent, id, pieces: [], before: view.text, after: view.text }] });
    const title = text.trim().replace(/\s+/g, " ");
    const label = `Assistant: ${title.length > 48 ? `${title.slice(0, 46).trimEnd()}…` : title}`;
    const skill = await this.skill().catch(() => null);
    const { open } = this;
    let end: End;
    try {
      if (!skill) throw new Error("The instructions did not load");
      const work = { tools: tools(this.bench(id, label, skill.guides, this.told), open), signal, on: this.events(id) };
      const system = systemPrompt(skill);
      const review = () => {
        const reminder = leftOver(open);
        if (!reminder || !agent || this.agent?.session) return reminder;
        // A program without sessions needs the task and the latest document again.
        return reminder + "\n" + question(text.trim(), { document: desk.view.text });
      };
      if (agent) {
        await this.offered;
        if (this.view.bridgeError) throw new Error(this.view.bridgeError);
        if (!this.agent) throw new Error("Open the desktop app to use this assistant.");
        end = await this.agent.answer({ agent, model: modelOf(setup).trim() || undefined, effort: levelOf(setup), system, prompt: said, ...(images.length ? { images } : {}) }, work, review);
      } else {
        const provider = await this.make(setup);
        end = await run({ ...work, provider, system, history, text: said, images, review });
      }
    } catch (e) {
      end = signal.aborted ? { why: "stopped" } : { why: "error", message: agent ? reason(e) : "The assistant could not start. Reload the page and ask again" };
    }
    this.answer(id, () => ({ end }));
    // "New conversation" may have been pressed while this one ended
    if (history === this.history) {
      const mine = this.view.items.find((i) => i.who === "assistant" && i.id === id) as Extract<Item, { who: "assistant" }> | undefined;
      const last = mine?.pieces.at(-1);
      this.past = [...this.past, { asked: text.trim() + (files.length ? ` (with ${files.map((f) => f.name).join(", ")}, which you no longer have)` : ""), did: mine?.pieces.flatMap((p) => (p.t === "step" && p.step.after !== undefined ? sayStep(p.step) : [])) ?? [], said: last?.t === "text" ? last.s.trim() : "" }].slice(-8);
      if (agent && end.why !== "done") this.known = null;
      if (agent ? !this.agent?.session : end.why === "done") this.forget();
    }
    this.stopper = null;
    this.set({ busy: false });
  }
  private changed(id: string, before: string, after: string) {
    this.answer(id, ({ pieces }) => {
      const at = pieces.findIndex((p) => p.t === "step" && !p.step.result);
      return { after, pieces: pieces.map((p, i) => (i === at && p.t === "step" ? { t: "step", step: { ...p.step, before, after } } : p)) };
    });
  }
}

const list = (v: unknown) => (Array.isArray(v) ? v.map(String).join(", ") : "");
/** A step in the words of the person. What a model wrote is shown as text and nothing else. */
export function sayStep({ call, result, after }: Step): string {
  const a = (typeof call.input === "object" && call.input ? call.input : {}) as Record<string, unknown>;
  const done = !!result;
  const why = typeof a.why === "string" && a.why ? a.why.slice(0, 120) : "Change the block";
  if (result?.error && !/^(patch|write)_block$/.test(call.name)) return `Did not work: ${sayStep({ call }).replace(/^./, (c) => c.toLowerCase())}`;
  switch (call.name) {
    case "read_block": return done ? "Read the block" : "Reading the block";
    case "format_guide": return `${done ? "Looked up" : "Looking up"} ${list(a.topics) || "the format"}`;
    case "example": return a.id ? `${done ? "Read" : "Reading"} the block ${String(a.id).slice(0, 60)}` : a.find ? `${done ? "Looked" : "Looking"} for a finished block: ${String(a.find).slice(0, 60)}` : "Listed the finished blocks";
    case "check_block": return done ? "Checked the block" : "Checking the block";
    case "compute": return `${done ? "Calculated" : "Calculating"} ${list(a.exprs).slice(0, 120)}`;
    case "look": return `${done ? "Looked at the scene" : "Looking at the scene"}${typeof a.beat === "string" ? `, step ${a.beat.slice(0, 40)}` : typeof a.t === "number" ? ` at t = ${a.t}` : ""}${typeof a.view === "string" ? ` in ${a.view === "iso" ? "2.5D" : a.view.toUpperCase()}` : ""}`;
    case "patch_block": case "write_block": return !done ? `Checking: ${why}` : after !== undefined ? why : result.error || !result.text.startsWith("Done") ? `Tried, but it had errors: ${why}` : `No change needed: ${why}`;
    default: return `Tried ${call.name.slice(0, 40)}`;
  }
}
