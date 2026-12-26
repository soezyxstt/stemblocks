import type { AgentAsk, AgentBridge, AgentCall, AgentEnd, AgentReply } from "../host/agents.ts";
import { once, type Event, type Tool } from "./loop.ts";

type Work = { tools: readonly Tool[]; signal: AbortSignal; on: (e: Event) => void };
export const refused = (text: string): AgentReply => ({ error: true, text });
export const reason = (e: unknown) => e instanceof Error ? e.message : String(e);

/** Record calls as they arrive. Apply even parallel edits in order, against the latest document. */
export function calls({ tools, signal, on }: Work, ready = Promise.resolve()) {
  let tail = ready;
  const call = (c: AgentCall) => {
    on({ t: "call", call: c });
    const reply = tail.then(async () => {
      const result = signal.aborted
        ? { id: c.id, name: c.name, ...refused("Stopped") }
        : await once(c, tools, signal);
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
  private active?: { run: string; call: (c: AgentCall) => Promise<AgentReply> };
  private readonly bridge: AgentBridge;

  constructor(bridge: AgentBridge) {
    this.bridge = bridge;
  }
  accept(c: AgentCall) {
    if (!this.active || c.run !== this.active.run) return Promise.resolve(refused("That answer has ended or is unknown."));
    return this.active.call(c);
  }

  async answer(q: Omit<AgentAsk, "run" | "session">, work: Work, review: () => string | null): Promise<AgentEnd> {
    const { signal, on } = work;
    const queue = calls(work);
    const stopped: AgentEnd = { why: "stopped" };
    let answered = false;
    for (let pass = 0; ; pass++) {
      if (signal.aborted) return stopped;
      const run = crypto.randomUUID();
      this.active = { run, call: (c) => { answered = true; return queue.call(c); } };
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
