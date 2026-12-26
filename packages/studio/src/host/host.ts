/**
 * What the Studio needs from the place it runs in. The site gives it a browser, the desktop app gives it a computer.
 * Everything else is the same code. A part that only one of them has is optional, and the Studio hides what is not there.
 */
import type { StemDoc } from "@stemblocks/core";
import type { Entry } from "../catalog.ts";
import type { AgentBridge } from "./agents.ts";

export type OpenFile = { /** Where it is on the disk */ path: string; name: string; text: string };
/** Files on the disk of the person. Without this the Studio uses the file field and the downloads of the browser. */
export type Files = {
  /** Null when the person closes the dialog */
  open(): Promise<OpenFile | null>;
  /** Without a path it asks where. Null when the person closes the dialog. Rejects with plain words when it could not write */
  save(path: string | null, name: string, text: string): Promise<{ path: string; name: string } | null>;
  /** A file that the person opened from outside: at the start, or while the app runs */
  onOpen(f: (file: OpenFile) => void): () => void;
};
export type Host = {
  kind: "web" | "desktop";
  /** The finished blocks, in the order in which they are shown */
  blocks: readonly Entry[];
  block(id: string): Promise<StemDoc>;
  /** Address of the picture of a block */
  still(id: string, theme: "light" | "dark"): string;
  /** The text of skills/stemblocks/SKILL.md. The instructions of the assistant are made of it */
  skill(): Promise<string>;
  /** The page that opens links with a block in them */
  page(): string;
  /** The packages are on npm, so commands may name them */
  onNpm: boolean;
  files?: Files;
  /** Agents on the computer of the person, with their own subscription */
  agents?: AgentBridge;
  /** Opens a page outside the app. Without it links are ordinary links */
  visit?(url: string): void;
  /** The whole screen. Without it the Studio uses the way of the browser */
  fullscreen?(on: boolean): Promise<void>;
};
export const REPO = "https://github.com/soezyxstt/stemblocks";
export type { AgentAsk, AgentBridge, AgentCall, AgentEnd, AgentEvent, AgentId, AgentInfo, AgentReply } from "./agents.ts";
