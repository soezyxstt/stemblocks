import type { AgentAsk, AgentBridge, AgentCall, AgentEnd, AgentReply } from "../host/agents.ts";
import { once, type Event, type Tool } from "./loop.ts";

type Work = { tools: readonly Tool[] | ((c: AgentCall) => readonly Tool[]); signal: AbortSignal; on: (e: Event) => void };
export const refused = (text: string): AgentReply => ({ error: true, text });
export const reason = (e: unknown) => e instanceof Error ? e.message : String(e);

/** Ends with the first of the two. */
function either(a: AbortSignal, b: AbortSignal) {
  const c = new AbortController();
  const stop = () => c.abort();
  const free = () => [a, b].forEach((s) => s.removeEventListener("abort", stop));
  [a, b].forEach((s) => (s.aborted ? stop() : s.addEventListener("abort", stop)));
  return { signal: c.signal, free };
}
/** Record calls as they arrive. Apply even parallel edits in order, against the latest document. */
export function calls({ tools, signal, on }: Work, ready = Promise.resolve()) {
  let tail = ready;
  const run = (c: AgentCall, gone?: AbortSignal) => {
    const all = typeof tools === "function" ? tools(c) : tools;
    if (!gone) return once(c, all, signal);
    const both = either(signal, gone);
    return once(c, all, both.signal).finally(both.free);
  };
  const call = (c: AgentCall, gone?: AbortSignal) => {
    on({ t: "call", call: c });
    const reply = tail.then(async () => {
      const result = signal.aborted
        ? { id: c.id, name: c.name, ...refused("Stopped") }
        : gone?.aborted
        // Nobody waits for it any more. The program has gone on without this change, so it must not come late
        ? { id: c.id, name: c.name, ...refused("It took too long and was not done") }
        : await run(c, gone);
      on({ t: "result", result });
      const { text, image, error } = result;
      return { text, image, error };
    });
    tail = reply.then(() => {});
    return reply;
  };
  return { call, finished: () => tail };
}

export class Agent {
  session?: string;
  /** The conversation has split while an answer was on its way. The session belongs to the other half */
  parted = false;
  /** The connection to the computer has ended */
  off = false;
  private active?: { run: string; call: (c: AgentCall, gone?: AbortSignal) => Promise<AgentReply> };
  private readonly bridge: AgentBridge;

  constructor(bridge: AgentBridge) {
    this.bridge = bridge;
  }
  accept(c: AgentCall, gone?: AbortSignal) {
    if (!this.active || c.run !== this.active.run) return Promise.resolve(refused("That answer has ended or is unknown."));
    return this.active.call(c, gone);
  }

  async answer(q: Omit<AgentAsk, "run" | "session">, work: Work, review: () => string | null): Promise<AgentEnd> {
    const { signal, on } = work;
    const queue = calls(work);
    const stopped: AgentEnd = { why: "stopped" };
    let answered = false;
    for (let pass = 0; ; pass++) {
      if (signal.aborted) return stopped;
      const run = crypto.randomUUID();
      this.active = { run, call: (c, gone) => { answered = true; return queue.call(c, gone); } };
      let finish!: (end: AgentEnd) => void;
      const cancelled = new Promise<AgentEnd>((resolve) => { finish = resolve; });
      const stop = () => {
        this.active = undefined;
        void this.bridge.stop(run).catch(() => {});
        finish(stopped);
      };
      signal.addEventListener("abort", stop, { once: true });
      let end: AgentEnd;
      try {
        end = await Promise.race([cancelled, this.bridge.ask({ ...q, run, session: this.session }, (e) => {
          if (this.active?.run !== run) return;
          if (e.t === "session") this.session = this.parted ? undefined : e.id;
          else if (e.t === "usage") on({ t: "usage", usage: e });
          else {
            if (e.t === "text" && e.s.trim()) answered = true;
            on(e);
          }
        })]);
      } finally {
        this.active = undefined;
        signal.removeEventListener("abort", stop);
        await queue.finished();
      }
      if (signal.aborted) return stopped;
      // Some programs give up without a word. A reader must not be left with an empty answer
      if (end.why === "done" && !answered) return { why: "error", message: "The assistant ended without an answer. Ask again, or choose another AI model." };
      const prompt = !pass && end.why === "done" ? review() : null;
      if (!prompt) return end;
      on({ t: "again" });
      // The conversation has the pictures already
      q = { ...q, prompt, ...(this.session ? { images: undefined } : {}) };
    }
  }
}
