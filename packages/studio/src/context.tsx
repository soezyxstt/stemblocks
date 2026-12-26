import type { Stem } from "@stemblocks/core";
import { createContext, use, useSyncExternalStore } from "react";
import type { Talk } from "./ai/talk.ts";
import type { Host } from "./host/host.ts";
import type { Desk, View } from "./model/desk.ts";
import type { Engine } from "./model/engine.ts";
import type { Lessons } from "./model/lesson.ts";
import type { Workspace } from "./model/workspace.ts";
import type { TeachItem } from "./teach/teach.tsx";

export type Panel = "parts" | "model" | "inspector" | "assistant" | "json" | "problems" | "reader";
/** home: everything to choose from. edit: one block. teach: for the class. lesson: a list of models in an order */
export type ViewName = "home" | "edit" | "teach" | "lesson";
export type Studio = {
  /** The place it runs in: the site or the desktop app */
  host: Host;
  /** Projects, and all that is open. `desk` and `talk` are what is on the screen now */
  ws: Workspace;
  desk: Desk; engine: Engine; talk: Talk;
  /** The running block in the scene */
  stem: Stem | null;
  lessons: Lessons;
  view: ViewName;
  /** To the first screen. Work on the desk is kept */
  home: () => void;
  /** Brings a project to the screen, where it was left or at one of its conversations or versions */
  enter: (project: string, o?: { chat?: string | null; block?: string }) => Promise<void>;
  /** Shows models to a class. Closing leads back to where it was started */
  teach: (items: TeachItem[], start?: number) => void;
  openLesson: (id: string) => void;
  /** The block on the desk, as it is now, for a class */
  teachThis: () => void;
  /** The plain editor for teachers, or all tools */
  simple: boolean;
  setSimple: (on: boolean) => void;
  /** Brings a panel to the front. Only the assistant has a place in the plain editor, so the others open all tools */
  show: (p: Panel) => void;
  /** Selects an entry and shows its form. With `field`, the cursor goes there */
  go: (path: string) => void;
  /** The place the form should put the cursor in, once */
  goal: { path: string; n: number } | null;
  /** Opens the list of parts */
  add: () => void;
  /** Opens the settings: who helps, and how */
  settings: () => void;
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
