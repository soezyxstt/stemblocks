import type { Stem } from "@stemblocks/core";
import { createContext, use, useSyncExternalStore } from "react";
import type { Talk } from "./ai/talk.ts";
import type { Host } from "./host/host.ts";
import type { Desk, View } from "./model/desk.ts";
import type { Engine } from "./model/engine.ts";

export type Panel = "parts" | "model" | "inspector" | "assistant" | "json" | "problems" | "reader";
export type Studio = {
  /** The place it runs in: the site or the desktop app */
  host: Host;
  desk: Desk; engine: Engine; talk: Talk;
  /** The running block in the scene */
  stem: Stem | null;
  /** Brings a panel to the front */
  show: (p: Panel) => void;
  /** Selects an entry and shows its form. With `field`, the cursor goes there */
  go: (path: string) => void;
  /** The place the form should put the cursor in, once */
  goal: { path: string; n: number } | null;
  /** Opens the list of parts */
  add: () => void;
  /** Says something for a few seconds */
  tell: (s: string) => void;
};
export const StudioContext = createContext<Studio | null>(null);
export const useStudio = (): Studio => use(StudioContext)!;
export function useDesk(): View;
export function useDesk<T>(pick: (v: View) => T): T;
export function useDesk<T>(pick?: (v: View) => T): T | View {
  const { desk } = useStudio();
  return useSyncExternalStore(desk.subscribe, () => (pick ? pick(desk.view) : desk.view));
}
