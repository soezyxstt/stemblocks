/** One connection to the programs on the computer, shared by all conversations. A call of a tool goes to the one that asked. */
import type { AgentBridge, AgentCall, AgentReply } from "../host/agents.ts";
import { refused } from "./agent.ts";

type Hear = (c: AgentCall) => Promise<AgentReply>;
/** After this long without a call, an assistant in a terminal may go on with another block. It has to read that one first */
const QUIET = 20_000;

export class Hub {
  private readonly bridge: AgentBridge;
  private readonly runs = new Map<string, Hear>();
  private readonly lines = new Map<unknown, Hear>();
  private front: unknown = null;
  /** The block on the screen, the one of the last call from a terminal, and the one that a terminal has read last */
  private block: unknown = null;
  private terminal: { block: unknown; at: number } | null = null;
  private read: unknown = null;
  private offered?: Promise<void>;
  private readonly off: () => void;
  constructor(bridge: AgentBridge) {
    this.bridge = bridge;
    this.off = bridge.onCall((c) => this.hear(c));
  }
  /** The conversation on the screen. An assistant in a terminal works on its block */
  show(owner: unknown, block: unknown = owner) {
    this.front = owner;
    this.block = block;
  }
  private hear(c: AgentCall): Promise<AgentReply> {
    if (c.run !== null) return this.runs.get(c.run)?.(c) ?? Promise.resolve(refused("That answer has ended or is unknown."));
    const { terminal: t, block } = this;
    if (t && t.block !== block && Date.now() - t.at < QUIET) return Promise.resolve(refused("The person has opened another block. Stop here."));
    const f = this.lines.get(this.front);
    if (!f) return Promise.resolve(refused("No block is open. Open one in the Studio."));
    // It may have thought for minutes, and the person has gone on. Only what it has read is what it means
    if (/^(patch|write)_block$/.test(c.name) && this.read !== block) return Promise.resolve(refused("Call read_block first. This is not the block that you have read."));
    const now = (this.terminal = { block, at: Date.now() });
    return f(c).then((r) => {
      if (c.name === "read_block" && !r.error) this.read = block;
      return r;
    }).finally(() => (now.at = Date.now()));
  }
  /** The connection as one conversation sees it. */
  line(owner: unknown): AgentBridge {
    let own: Hear | undefined;
    const { bridge } = this;
    return {
      ...bridge,
      offer: (specs) => (this.offered ??= bridge.offer(specs).catch((e) => {
        this.offered = undefined;
        throw e;
      })),
      onCall: (f) => {
        own = f;
        this.lines.set(owner, f);
        return () => void this.lines.delete(owner);
      },
      ask: (q, on) => {
        this.runs.set(q.run, (c) => own!(c));
        return bridge.ask(q, on).finally(() => this.runs.delete(q.run));
      },
    };
  }
  close() {
    this.off();
  }
}
