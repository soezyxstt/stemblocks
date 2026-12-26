/** What a person likes: sizes, teaching, voice and files. One small entry in the browser. Who helps is in `ai/keys.ts`. */
import { readShown, type Shown } from "../ai/names.ts";

export type Prefs = {
  /** Letters of the Studio */
  size: "small" | "normal" | "large";
  /** At which side of the scene the panels of the editor stand. `panel` has the editing and the assistant, `below` what students get */
  projects: "left" | "right";
  panel: "left" | "right";
  below: Place;
  /** Letters on the projector */
  room: "normal" | "large" | "largest";
  /** Teaching starts on the whole screen */
  full: boolean;
  /** The first ink of the pen, counted from 0 */
  ink: number;
  /** The assistant makes steps for teaching with each new block */
  steps: boolean;
  /** What becomes of a message that is sent while the assistant works: it joins the work, or it waits for its turn */
  meanwhile: "steer" | "queue";
  /** The AI model that gives titles: "" is the one that answers, "off" none, otherwise `provider|model` */
  titles: string;
  /** Which AI models stand in the list, by provider */
  models: Record<string, Shown>;
  /** A voice conversation reads the answers aloud */
  aloud: boolean;
  speed: number;
  /** Where the windows for files start. Null leaves it to the computer */
  folder: string | null;
  /** A block that came from a file is written back to it while it changes */
  follow: boolean;
};
export type Place = "below" | "above" | "left" | "right";
export const PLAIN: Prefs = { size: "normal", projects: "left", panel: "right", below: "below", room: "normal", full: false, ink: 0, steps: true, meanwhile: "steer", titles: "", models: {}, aloud: true, speed: 1, folder: null, follow: false };
export const SPEEDS = [0.8, 1, 1.25, 1.5];
/** How much larger the letters on the projector are */
export const ROOM: Record<Prefs["room"], number> = { normal: 1, large: 1.15, largest: 1.3 };
const KEY = "stemblocks-studio:prefs";

/** What was kept, with the usual choice wherever it does not make sense. */
export function readPrefs(s: string | null): Prefs {
  let v: Record<string, unknown> = {};
  try {
    v = (JSON.parse(s ?? "{}") as Record<string, unknown> | null) ?? {};
  } catch {
    // Then all is as at the start
  }
  const flag = (k: "full" | "steps" | "aloud" | "follow") => (typeof v[k] === "boolean" ? v[k] : PLAIN[k]);
  return {
    size: v.size === "small" || v.size === "large" ? v.size : PLAIN.size,
    projects: v.projects === "right" ? "right" : "left",
    panel: v.panel === "left" ? "left" : "right",
    below: v.below === "above" || v.below === "left" || v.below === "right" ? v.below : "below",
    room: v.room === "large" || v.room === "largest" ? v.room : PLAIN.room,
    meanwhile: v.meanwhile === "queue" ? "queue" : PLAIN.meanwhile,
    titles: typeof v.titles === "string" ? v.titles : "",
    models: readShown(v.models),
    ink: [0, 1, 2].includes(v.ink as number) ? (v.ink as number) : PLAIN.ink,
    speed: SPEEDS.includes(v.speed as number) ? (v.speed as number) : PLAIN.speed,
    folder: typeof v.folder === "string" && v.folder ? v.folder : null,
    full: flag("full"), steps: flag("steps"), aloud: flag("aloud"), follow: flag("follow"),
  };
}
/** "0.10.0" is newer than "0.9.2" */
export function newer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((s) => s.split(".").map(Number));
  const at = x.findIndex((n, i) => n !== (y[i] ?? 0));
  return at >= 0 && x[at] > (y[at] ?? 0);
}
let now: Prefs | undefined;
const heard = new Set<() => void>();
export function prefs(): Prefs {
  if (now) return now;
  let s: string | null = null;
  try {
    s = globalThis.localStorage?.getItem(KEY) ?? null;
  } catch {
    // Without storage the choices last as long as the page
  }
  return (now = readPrefs(s));
}
export function setPrefs(p: Partial<Prefs>): void {
  now = { ...prefs(), ...p };
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(now));
  } catch {
    // The same
  }
  heard.forEach((f) => f());
}
/** Hears a change here or in another tab. */
export function watchPrefs(f: () => void): () => void {
  const other = (e: StorageEvent) => {
    if (e.key !== KEY && e.key !== null) return;
    now = undefined;
    f();
  };
  heard.add(f);
  addEventListener("storage", other);
  return () => {
    heard.delete(f);
    removeEventListener("storage", other);
  };
}
