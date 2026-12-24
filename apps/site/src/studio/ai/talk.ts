/** The conversation on the screen, and behind it the one that the model sees. */
import type { Desk } from "../model/desk.ts";
import type { Engine } from "../model/engine.ts";
import { missing, providerFor, voice, type Setup } from "./keys.ts";
import { run, type End } from "./loop.ts";
import { question } from "./prompt.ts";
import { tools, type Bench } from "./tools.ts";
import type { Call, Message, Provider, Result } from "./types.ts";

export type Step = { call: Call; result?: Result; /** The document around a change */ before?: string; after?: string };
export type Piece = { t: "text"; s: string } | { t: "step"; step: Step };
export type Item = { who: "person"; text: string } | { who: "assistant"; id: string; pieces: Piece[]; end?: End; before: string; after: string };
export type Chat = { items: Item[]; busy: boolean; /** The model changed, so it does not know what was said before */ fresh: boolean };

type Blocks = Pick<Bench, "blocks" | "block">;
export class Talk {
  view: Chat = { items: [], busy: false, fresh: false };
  private readonly desk: Desk;
  private readonly engine: Engine;
  private readonly system: () => Promise<string>;
  private readonly blocks: Blocks;
  private readonly make: (s: Setup) => Promise<Provider>;
  private history: Message[] = [];
  private voice = "";
  private left = "";
  private stopper: AbortController | null = null;
  private readonly listeners = new Set<() => void>();
  constructor(desk: Desk, engine: Engine, system: () => Promise<string>, blocks: Blocks, make = providerFor) {
    this.desk = desk;
    this.engine = engine;
    this.system = system;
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
    this.history = [];
    this.set({ items: [], fresh: false });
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
    const fresh = !!this.history.length && this.voice !== now;
    if (fresh) this.history = [];
    const { view } = desk;
    const said = question(text.trim(), { selected: view.selected === "block" ? null : view.selected, changed: !!this.history.length && view.text !== this.left, slip: view.slip ? `line ${view.slip.line}: ${view.slip.message}` : undefined });
    this.voice = now;
    this.stopper = new AbortController();
    const { signal } = this.stopper;
    this.set({ busy: true, fresh, items: [...this.view.items, { who: "person", text: text.trim() }, { who: "assistant", id, pieces: [], before: view.text, after: view.text }] });
    const title = text.trim().replace(/\s+/g, " ");
    const label = `Assistant: ${title.length > 48 ? `${title.slice(0, 46).trimEnd()}…` : title}`;
    const bench: Bench = {
      ...this.blocks,
      read: () => ({ doc: desk.view.doc, slip: desk.view.slip ? `line ${desk.view.slip.line}: ${desk.view.slip.message}` : undefined }),
      apply: async (doc, s) => {
        const before = desk.view.text;
        const r = await desk.apply(doc, label, id, s);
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
      const provider = await this.make(setup);
      end = await run({
        provider, system: await this.system(), tools: tools(bench), history: this.history, text: said, signal,
        on: (e) => {
          if (e.t === "text") this.answer(id, ({ pieces }) => {
            const last = pieces.at(-1);
            return { pieces: last?.t === "text" ? [...pieces.slice(0, -1), { t: "text", s: last.s + e.s }] : [...pieces, { t: "text", s: e.s }] };
          });
          else if (e.t === "again") this.answer(id, ({ pieces }) => ({ pieces: pieces.at(-1)?.t === "text" ? pieces.slice(0, -1) : pieces }));
          else if (e.t === "call") this.answer(id, ({ pieces }) => ({ pieces: [...pieces, { t: "step", step: { call: e.call } }] }));
          else if (e.t === "result") this.answer(id, ({ pieces }) => ({ pieces: pieces.map((p) => (p.t === "step" && p.step.call.id === e.result.id && !p.step.result ? { t: "step", step: { ...p.step, result: e.result } } : p)) }));
        },
      });
    } catch {
      end = { why: "error", message: "The assistant could not start. Reload the page and ask again" };
    }
    this.left = desk.view.text;
    this.answer(id, () => ({ end }));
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
    case "example": return a.id ? `${done ? "Read" : "Reading"} the block ${String(a.id).slice(0, 60)}` : "Listed the finished blocks";
    case "check_block": return done ? "Checked the block" : "Checking the block";
    case "compute": return `${done ? "Calculated" : "Calculating"} ${list(a.exprs).slice(0, 120)}`;
    case "look": return `${done ? "Looked at the scene" : "Looking at the scene"}${typeof a.beat === "string" ? `, step ${a.beat.slice(0, 40)}` : typeof a.t === "number" ? ` at t = ${a.t}` : ""}${typeof a.view === "string" ? ` in ${a.view === "iso" ? "2.5D" : a.view.toUpperCase()}` : ""}`;
    case "patch_block": case "write_block": return !done ? `Checking: ${why}` : after !== undefined ? why : result.error || !result.text.startsWith("Done") ? `Tried, but it had errors: ${why}` : `No change needed: ${why}`;
    default: return `Tried ${call.name.slice(0, 40)}`;
  }
}
