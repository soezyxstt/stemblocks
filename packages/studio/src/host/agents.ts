/**
 * The bridge to the coding agents that a person already has on their computer and is signed in to.
 * The page never sees a key or a token: the desktop app starts the program of the agent, and gives it the tools of the Studio over MCP.
 * apps/desktop/src-tauri holds the other side of this contract. Both sides use exactly these names.
 */
import type { Result, ToolSpec } from "../ai/types.ts";

export type AgentId = "claude" | "codex" | "antigravity" | "opencode";
export type AgentInfo = {
  id: AgentId;
  name: string;
  /** The program is on this computer */
  found: boolean;
  version?: string;
  /** "unknown" when the program has no cheap way to ask */
  signedIn: "yes" | "no" | "unknown";
  /** What a person runs in a terminal to sign in */
  login: string;
  /** The official page that explains how to install it */
  install: string;
  /** Empty when the program does not list them. Then the person can type one, or leave the choice to the program */
  models: { id: string; name: string }[];
};
export type AgentAsk = {
  /** Made by the page. Stop and all events use it */
  run: string;
  agent: AgentId;
  /** Without one the program takes the model that the person has set in it */
  model?: string;
  /** The conversation of the program to go on with, from an earlier `session` event */
  session?: string;
  /** Instructions of the Studio. Sent in every ask, the bridge decides how the program takes them */
  system: string;
  prompt: string;
};
export type AgentEvent =
  | { t: "session"; id: string }
  | { t: "text"; s: string }
  | { t: "usage"; in: number; cached: number; out: number };
export type AgentEnd = { why: "done" | "stopped" | "error"; /** In plain words, with what to do */ message?: string };
/** A tool call that came in over MCP. `run` is null for an agent that the person started in their own terminal */
export type AgentCall = { id: string; run: string | null; name: string; input: unknown };
export type AgentReply = Pick<Result, "text" | "image" | "error">;

export type AgentBridge = {
  /** `again` looks for the programs anew */
  list(again?: boolean): Promise<AgentInfo[]>;
  /** Tells the MCP server which tools there are. The page owns them. Called once, before the first ask */
  offer(tools: ToolSpec[]): Promise<void>;
  /** Resolves when the program has ended. Never rejects for a failure of the program: that is an `error` end */
  ask(q: AgentAsk, on: (e: AgentEvent) => void): Promise<AgentEnd>;
  stop(run: string): Promise<void>;
  /** Tool calls of all agents come here, and the answer goes back to the one that called */
  onCall(f: (c: AgentCall) => Promise<AgentReply>): () => void;
  /** Address and token for an agent in the terminal of the person. The token lasts as long as the app runs */
  address(): Promise<{ url: string; token: string }>;
};
