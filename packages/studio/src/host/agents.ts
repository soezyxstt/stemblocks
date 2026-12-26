/**
 * The bridge to the coding agents that a person already has on their computer and is signed in to.
 * The page never sees a key or a token: the desktop app starts the program of the agent, and gives it the tools of the Studio over MCP.
 * apps/desktop/src-tauri holds the other side of this contract. Both sides use exactly these names.
 */
import type { Picture, Result, ToolSpec } from "../ai/types.ts";

export type AgentId = "claude" | "codex" | "antigravity" | "opencode";
export type AgentInfo = {
  id: AgentId;
  name: string;
  /** The program is on this computer */
  found: boolean;
  version?: string;
  /** "yes" also when the program can answer without an account. "unknown" when it has no cheap way to ask */
  signedIn: "yes" | "no" | "unknown";
  /** Who is signed in, when the program says it */
  account?: string | null;
  /** Why the program did not give its AI models */
  problem?: string;
  /** The official page that explains how to install it */
  install: string;
  /** Empty when the program does not list them. Then the program chooses */
  models: { id: string; name: string; /** The thinking levels it takes, when the program says so */ levels?: string[] }[];
};
export type AgentAsk = {
  /** Made by the page. Stop and all events use it */
  run: string;
  agent: AgentId;
  /** Without one the program takes the model that the person has set in it */
  model?: string;
  /** How long it thinks. Without one the program decides. It takes the nearest that the model has */
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  /** The conversation of the program to go on with, from an earlier `session` event */
  session?: string;
  /** Instructions of the Studio. Sent in every ask, the bridge decides how the program takes them */
  system: string;
  prompt: string;
  images?: Picture[];
};
export type AgentEvent =
  | { t: "session"; id: string }
  | { t: "text"; s: string }
  /** What it thinks. Not every program tells */
  | { t: "thought"; s: string }
  /** A piece of a tool call that is being written. The first one has its name */
  | { t: "writing"; name: string | null; s: string }
  | { t: "usage"; in: number; cached: number; out: number };
export type AgentEnd = { why: "done" | "stopped" | "error"; /** In plain words, with what to do */ message?: string };
/** A tool call that came in over MCP. `run` is null for an agent that the person started in their own terminal */
export type AgentCall = { id: string; run: string | null; /** Which of the agents in terminals it is, when the program says it */ client?: string; name: string; input: unknown };
export type AgentReply = Pick<Result, "text" | "image" | "error">;

/** One thing that is done to the program of an agent, so that nobody needs a terminal */
export type AgentSetup = {
  agent: AgentId;
  /** Installing again brings the newest version */
  act: "install" | "signIn" | "signOut";
  /** For OpenCode: the id of the service, from `services` */
  service?: string;
  /** For OpenCode: a key for the service. Without one the sign-in page of the service is used */
  key?: string;
};
/** The page a person signs in on */
export type SetupPage = {
  t: "page";
  url: string;
  /** The program has opened it already */
  opened: boolean;
  /** The page can give a code that has to be typed in the Studio */
  paste: boolean;
  /** What the service says about it, for example a code to type on the page */
  say?: string;
};
export type AgentService = { id: string; name: string; /** Takes a key */ key: boolean; /** Has a sign-in page */ page: boolean; connected: boolean };

export type AgentBridge = {
  /** `again` looks for the programs anew */
  list(again?: boolean): Promise<AgentInfo[]>;
  /** Tells the MCP server which tools there are. The page owns them. Called once, before the first ask */
  offer(tools: ToolSpec[]): Promise<void>;
  /** Resolves when the program has ended. Never rejects for a failure of the program: that is an `error` end */
  ask(q: AgentAsk, on: (e: AgentEvent) => void): Promise<AgentEnd>;
  stop(run: string): Promise<void>;
  /** Tool calls of all agents come here, and the answer goes back to the one that called. `gone` ends when nobody waits for it any more */
  onCall(f: (c: AgentCall, gone?: AbortSignal) => Promise<AgentReply>): () => void;
  /** Resolves when it is done, was cancelled or went wrong. One at a time for each agent */
  setup(q: AgentSetup, on: (e: SetupPage) => void): Promise<AgentEnd>;
  /** A code from the sign-in page, for the running sign-in */
  enter(agent: AgentId, text: string): Promise<void>;
  cancel(agent: AgentId): Promise<void>;
  /** The services that OpenCode can use. Takes some seconds. Rejects with plain words */
  services(): Promise<AgentService[]>;
  /** Address and token for an agent in the terminal of the person. The token lasts as long as the app runs */
  address(): Promise<{ url: string; token: string }>;
};
