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
  /** `folder` is where the dialog starts. Null when the person closes it */
  open(folder?: string): Promise<OpenFile | null>;
  /** Without a path it asks where. Null when the person closes the dialog. Rejects with plain words when it could not write */
  save(path: string | null, name: string, text: string, folder?: string): Promise<{ path: string; name: string } | null>;
  /** Asks for a folder. Null when the person closes the dialog */
  folder(now?: string): Promise<string | null>;
  /** A file that the person opened from outside: at the start, or while the app runs */
  onOpen(f: (file: OpenFile) => void): () => void;
};
/** Speech to text on the computer itself. */
export type Speech = {
  /** What has to be loaded once, in MB */
  megabytes: number;
  /** It has been loaded before */
  ready(): Promise<boolean>;
  /** Tells how far it is, from 0 to 1 */
  load(part: (p: number) => void): Promise<void>;
  /** `sound` has one channel with 16 000 samples a second. `language` has two letters */
  text(sound: Float32Array, language: string): Promise<string>;
};
export type Host = {
  kind: "web" | "desktop";
  /** The version of the app. The site has none, since it is always the newest */
  version?: string;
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
  /** The password store of the computer, for keys of providers. `owner` is the address a key belongs to. Without it keys are gone with the page */
  keys?: { get(owner: string): Promise<string | null>; set(owner: string, key: string | null): Promise<void> };
  /** Without this the Studio uses the speech recognition of the browser, if it has one */
  speech?: Speech;
  /** Opens a page outside the app. Without it links are ordinary links */
  visit?(url: string): void;
  /** Runs before the window closes, which waits a moment for it. A page of the browser has no such time */
  onClose?(f: () => Promise<unknown>): () => void;
  /** The whole screen. Without it the Studio uses the way of the browser */
  fullscreen?(on: boolean): Promise<void>;
};
export const REPO = "https://github.com/soezyxstt/stemblocks";
export type { AgentAsk, AgentBridge, AgentCall, AgentEnd, AgentEvent, AgentId, AgentInfo, AgentReply, AgentService, AgentSetup, SetupPage } from "./agents.ts";
