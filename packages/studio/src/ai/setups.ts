/**
 * The programs of the assistants on this computer, and what is being done to them: installed, signed in to, signed out of.
 * It belongs to the app and not to the window that shows it, so a download goes on when Settings is closed.
 */
import type { AgentBridge, AgentId, AgentInfo, AgentSetup, SetupPage } from "../host/agents.ts";
import { reason } from "./agent.ts";

export type Job = { act: AgentSetup["act"]; service?: string; since: number; page?: SetupPage };
export type SetupsView = {
  list: AgentInfo[];
  loading: boolean;
  /** The list could not be made */
  error: string;
  jobs: Partial<Record<AgentId, Job>>;
  /** What came of the last job, when a person has to know it */
  said: Partial<Record<AgentId, { s: string; bad: boolean }>>;
};

export class Setups {
  view: SetupsView = { list: [], loading: false, error: "", jobs: {}, said: {} };
  private readonly heard = new Set<() => void>();
  private asked = 0;
  /** Signed in here. A program that cannot say so is believed */
  private readonly signed = new Set<AgentId>();
  private readonly bridge: AgentBridge;
  /** Opens a page in the browser */
  private readonly visit: (url: string) => void;
  constructor(bridge: AgentBridge, visit: (url: string) => void) {
    this.bridge = bridge;
    this.visit = visit;
  }
  subscribe = (f: () => void) => {
    this.heard.add(f);
    return () => void this.heard.delete(f);
  };
  private set(v: Partial<SetupsView>) {
    this.view = { ...this.view, ...v };
    for (const f of this.heard) f();
  }
  /** Looks for the programs. The newest look wins */
  async look(again = false): Promise<void> {
    const mine = ++this.asked;
    this.set({ loading: true, error: "" });
    try {
      const list = await this.bridge.list(again);
      if (mine === this.asked) this.set({ list: list.map((a) => (a.signedIn === "unknown" && this.signed.has(a.id) ? { ...a, signedIn: "yes" } : a)), loading: false });
    } catch (e) {
      if (mine === this.asked) this.set({ loading: false, error: reason(e) });
    }
  }
  private job(id: AgentId, job: Job | undefined, said?: SetupsView["said"][AgentId]) {
    this.set({ jobs: { ...this.view.jobs, [id]: job }, said: { ...this.view.said, [id]: said } });
  }
  /** True when it went well */
  async start(q: AgentSetup): Promise<boolean> {
    const id = q.agent;
    if (this.view.jobs[id]) return false;
    const job: Job = { act: q.act, since: Date.now(), ...(q.service ? { service: q.service } : {}) };
    this.job(id, job);
    const end = await this.bridge.setup(q, (page) => {
      const now = this.view.jobs[id];
      if (now?.since !== job.since) return;
      this.job(id, { ...now, page });
      if (!page.opened) this.visit(page.url);
    }).catch((e: unknown) => ({ why: "error" as const, message: reason(e) }));
    const good = end.why === "done";
    if (good && q.act === "signIn") this.signed.add(id);
    if (good && q.act === "signOut") this.signed.delete(id);
    // The new state has to be there before the job is gone, or the old button comes back for a moment
    if (good) await this.look(true);
    this.job(id, undefined, end.why === "error" ? { s: end.message ?? "This did not work. Try again.", bad: true }
      : good ? { s: q.act === "install" ? "Installed." : q.act === "signIn" ? "Signed in." : "Signed out.", bad: false } : undefined);
    return good;
  }
  enter(id: AgentId, text: string): void {
    if (text.trim()) void this.bridge.enter(id, text.trim());
  }
  cancel(id: AgentId): void {
    void this.bridge.cancel(id);
  }
}
const all = new WeakMap<AgentBridge, Setups>();
export function setupsOf(bridge: AgentBridge, visit: (url: string) => void): Setups {
  let s = all.get(bridge);
  if (!s) all.set(bridge, (s = new Setups(bridge, visit)));
  return s;
}
