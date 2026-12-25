/** The conversation on the screen, and behind it the one that the model sees. */
import type { Desk } from "../model/desk.ts";
import type { Engine } from "../model/engine.ts";
import { missing, providerFor, voice, type Setup } from "./keys.ts";
import { run, type End } from "./loop.ts";
import type { Skill } from "./guides.ts";
import { question, systemPrompt, type Past } from "./prompt.ts";
import { leftOver, nothingOpen, tools, type Bench } from "./tools.ts";
import type { Call, Message, Provider, Result, Usage } from "./types.ts";

export type Step = { call: Call; result?: Result; /** The document around a change */ before?: string; after?: string };
export type Piece = { t: "text"; s: string } | { t: "step"; step: Step };
export type Item = { who: "person"; text: string } | { who: "assistant"; id: string; pieces: Piece[]; end?: End; /** What it cost, when the provider says so */ cost?: Usage & { requests: number }; before: string; after: string };
export type Chat = { items: Item[]; busy: boolean; /** The model changed, so it does not know what was said before */ fresh: boolean };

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
  private readonly listeners = new Set<() => void>();
  constructor(desk: Desk, engine: Engine, skill: () => Promise<Skill>, blocks: Blocks, make = providerFor) {
    this.desk = desk;
    this.engine = engine;
    this.skill = skill;
    this.blocks = blocks;
    this.make = make;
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
    this.history = [];
    this.told = new Set();
    this.open = nothingOpen();
  }
  stop(): void {
    this.stopper?.abort();
  }
  private answer(id: string, f: (a: Extract<Item, { who: "assistant" }>) => Partial<Extract<Item, { who: "assistant" }>>) {
    this.set({ items: this.view.items.map((i) => (i.who === "assistant" && i.id === id ? { ...i, ...f(i) } : i)) });
  }

  async ask(text: string, setup: Setup): Promise<void> {
    if (this.view.busy || !text.trim() || missing(setup)) return;
    const { desk } = this;
    const id = `ai:${crypto.randomUUID().slice(0, 8)}`;
    const now = voice(setup);
    const fresh = (!!this.history.length || !!this.past.length) && this.voice !== now;
    if (fresh) {
      this.forget();
      this.past = [];
    }
    // An answer that was cut off goes on with all it knew. Otherwise the short version is enough
    const goesOn = !!this.history.length;
    const { past, history } = this;
    const { view } = desk;
    const changed = (goesOn || !!past.length) && view.text !== this.known;
    const document = !view.slip && (!goesOn || changed) ? view.text : undefined;
    // A draft that was kept aside does not hold what the person has changed since
    const kept = !!this.open.refused && !view.slip && view.doc === this.open.over;
    const dropped = !!this.open.refused && !kept;
    if (dropped) this.open.refused = this.open.over = null;
    if (document !== undefined) this.known = document;
    else if (view.slip) this.known = null;
    const said = question(text.trim(), { selected: view.selected === "block" ? null : view.selected, changed, draft: dropped ? "gone" : kept && changed ? "kept" : undefined, past: goesOn ? [] : past, document, slip: view.slip ? `line ${view.slip.line}: ${view.slip.message}` : undefined });
    this.voice = now;
    this.stopper = new AbortController();
    const { signal } = this.stopper;
    this.set({ busy: true, fresh, items: [...this.view.items, { who: "person", text: text.trim() }, { who: "assistant", id, pieces: [], before: view.text, after: view.text }] });
    const title = text.trim().replace(/\s+/g, " ");
    const label = `Assistant: ${title.length > 48 ? `${title.slice(0, 46).trimEnd()}…` : title}`;
    const skill = await this.skill().catch(() => null);
    const { open } = this;
    const bench: Bench = {
      ...this.blocks,
      guides: skill?.guides ?? [],
      told: this.told,
      read: () => ({ doc: desk.view.doc, slip: desk.view.slip ? `line ${desk.view.slip.line}: ${desk.view.slip.message}` : undefined }),
      apply: async (doc, s) => {
        const before = desk.view.text;
        const r = await desk.apply(doc, label, id, s);
        if (r.ok) this.known = before === this.known ? desk.view.text : null;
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
    let end: End;
    try {
      if (!skill) throw new Error("The instructions did not load");
      const provider = await this.make(setup);
      end = await run({
        provider, system: systemPrompt(skill), tools: tools(bench, open), history, text: said, signal, review: () => leftOver(open),
        on: (e) => {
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
        },
      });
    } catch {
      end = { why: "error", message: "The assistant could not start. Reload the page and ask again" };
    }
    this.answer(id, () => ({ end }));
    // "New conversation" may have been pressed while this one ended
    if (history === this.history) {
      const mine = this.view.items.find((i) => i.who === "assistant" && i.id === id) as Extract<Item, { who: "assistant" }> | undefined;
      const last = mine?.pieces.at(-1);
      this.past = [...this.past, { asked: text.trim(), did: mine?.pieces.flatMap((p) => (p.t === "step" && p.step.after !== undefined ? sayStep(p.step) : [])) ?? [], said: last?.t === "text" ? last.s.trim() : "" }].slice(-8);
      if (end.why === "done") this.forget();
    }
    this.stopper = null;
    this.set({ busy: false });
  }
  private changed(id: string, before: string, after: string) {
    this.answer(id, ({ pieces }) => {
      const at = pieces.findLastIndex((p) => p.t === "step");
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
