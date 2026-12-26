/**
 * A lesson: models in an order, with a title and a note of the teacher for each. The browser keeps them,
 * one entry for each lesson. A file with a lesson is data from a stranger: bounded, checked, and copied field by field.
 */
import type { Host } from "../host/host.ts";
import type { TeachItem } from "../teach/teach.tsx";
import { tooLarge, type StemDoc } from "./core.ts";
import type { Store } from "./drafts.ts";
import { isObj } from "./paths.ts";

export type LessonItem = { /** Stays the same when the item moves */ key: string; title: string; note?: string } & ({ block: string } | { doc: StemDoc });
export type Lesson = { format: "stemblocks-lesson"; version: 1; id: string; title: string; items: LessonItem[] };

const KEY = "stemblocks-studio:lesson:";
export const MOST = { /** Characters of a file */ file: 8_000_000, items: 60, title: 200, note: 4000 } as const;
const NAME = /^[\w-]{1,80}$/;
export const newKey = (): string => crypto.randomUUID().slice(0, 8);

/** What is wrong with something that should be a lesson, in plain words. Null when nothing is. */
function wrong(v: unknown): string | null {
  if (!isObj(v) || v.format !== "stemblocks-lesson") return "This file is not a StemBlocks lesson. Choose a file that ends in .stemlesson";
  if (v.version !== 1) return "This lesson was made with a newer version of the Studio. Update the Studio and open it again";
  if (typeof v.id !== "string" || !NAME.test(v.id) || typeof v.title !== "string" || !Array.isArray(v.items)) return "This lesson is damaged. Ask for the file again";
  if (v.title.length > MOST.title) return `The title of this lesson is too long. It can have ${MOST.title} characters`;
  if (v.items.length > MOST.items) return `This lesson has ${v.items.length} blocks. A lesson can have ${MOST.items}`;
  const keys = new Set<unknown>();
  for (const [i, x] of v.items.entries()) {
    const at = `Block ${i + 1} of this lesson`;
    if (!isObj(x) || typeof x.key !== "string" || !NAME.test(x.key) || keys.has(x.key) || typeof x.title !== "string") return `${at} is damaged. Ask for the file again`;
    keys.add(x.key);
    if (x.title.length > MOST.title) return `${at} has a title that is too long. It can have ${MOST.title} characters`;
    if (x.note !== undefined && typeof x.note !== "string") return `${at} has a damaged note. Ask for the file again`;
    if (typeof x.note === "string" && x.note.length > MOST.note) return `${at} has a note that is too long. It can have ${MOST.note} characters`;
    const [own, named] = [Object.hasOwn(x, "doc"), Object.hasOwn(x, "block")];
    if (own === named) return `${at} is damaged. Ask for the file again`;
    if (named && (typeof x.block !== "string" || !NAME.test(x.block))) return `${at} has a name that cannot be read. Ask for the file again`;
    if (!own) continue;
    if (tooLarge(x.doc)) return `${at} is too large to open. Ask for a smaller one`;
    if (!isObj(x.doc) || !isObj(x.doc.nodes) || typeof x.doc.id !== "string") return `${at} cannot be shown. Ask for the file again`;
  }
  return null;
}
export const isLesson = (v: unknown): v is Lesson => wrong(v) === null;

/** Only the fields that a lesson has. */
export const clean = (l: Lesson): Lesson => ({
  format: "stemblocks-lesson", version: 1, id: l.id, title: l.title,
  items: l.items.map((x) => ({ key: x.key, title: x.title, ...(x.note ? { note: x.note } : {}), ...("block" in x ? { block: x.block } : { doc: x.doc }) })),
});

/** Whether a file says that it is a lesson. A block may have the same words in a text. */
export function saysLesson(text: string): boolean {
  if (text.length > MOST.file || !text.includes("stemblocks-lesson")) return false;
  try {
    const v: unknown = JSON.parse(text.replace(/^\uFEFF/, ""));
    return isObj(v) && v.format === "stemblocks-lesson";
  } catch {
    return false;
  }
}
/** Reads the text of a file. The lesson gets a new id, so that it never takes the place of a saved one. */
export function readLesson(text: string): Lesson {
  if (text.length > MOST.file) throw new Error("This file is larger than a lesson can be, which is 8 MB");
  let v: unknown;
  try {
    v = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("This file cannot be read as a lesson. A part of it may be missing. Ask for it again");
  }
  const why = wrong(v);
  if (why) throw new Error(why);
  return { ...clean(v as Lesson), id: newKey() };
}
export const writeLesson = (l: Lesson): string => `${JSON.stringify(clean(l), null, 1)}\n`;
/** A name that every disk takes. */
export const fileOf = (l: Pick<Lesson, "title">): string => `${l.title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, " ").replace(/\s+/g, " ").trim().replace(/^\.+|\.+$/g, "").slice(0, 80).trim() || "Lesson"}.stemlesson`;

export const itemsOf = (l: Lesson, host: Host): TeachItem[] => l.items.map((x) => ({ id: x.key, title: x.title, ...(x.note ? { note: x.note } : {}), doc: "doc" in x ? x.doc : () => host.block(x.block) }));

export class Lessons {
  private readonly store: Store | null;
  /** What the browser had no room for. It lives as long as the page */
  private readonly held = new Map<string, Lesson & { at: number }>();
  private readonly heard = new Set<() => void>();
  constructor(store: Store | null) {
    this.store = store;
  }
  isHeld(id: string): boolean {
    return this.held.has(id);
  }
  private read(id: string): (Lesson & { at: number }) | null {
    return this.held.get(id) ?? this.stored(id);
  }
  /** What the browser has, also when this page holds something newer. */
  stored(id: string): (Lesson & { at: number }) | null {
    try {
      const v = JSON.parse(this.store?.getItem(KEY + id) ?? "null") as (Lesson & { at?: unknown }) | null;
      return isLesson(v) ? { ...clean(v), id, at: Number((v as { at?: unknown }).at) || 0 } : null;
    } catch {
      return null;
    }
  }
  /** The newest one first. */
  all(): (Lesson & { at: number })[] {
    const ids = new Set(this.held.keys());
    try {
      for (let i = 0; i < (this.store?.length ?? 0); i++) {
        const k = this.store!.key(i);
        if (k?.startsWith(KEY)) ids.add(k.slice(KEY.length));
      }
    } catch {
      // Without storage only the lessons of this page are left
    }
    return [...ids].flatMap((id) => this.read(id) ?? []).sort((a, b) => b.at - a.at);
  }
  get(id: string): Lesson | null {
    const l = this.read(id);
    if (!l) return null;
    const { at: _, ...lesson } = l;
    return lesson;
  }
  /** False when the browser could not keep it. It stays in this page then, and a file is the way to keep it. */
  save(l: Lesson): boolean {
    const entry = { ...clean(l), at: Date.now() };
    let kept = false;
    try {
      if (this.store) {
        this.store.setItem(KEY + l.id, JSON.stringify(entry));
        kept = true;
      }
    } catch {
      // No room
    }
    if (kept) this.held.delete(l.id);
    else this.held.set(l.id, entry);
    this.tell();
    return kept;
  }
  remove(id: string): void {
    this.held.delete(id);
    try {
      this.store?.removeItem(KEY + id);
    } catch {
      // Nothing to remove
    }
    this.tell();
  }
  create(title = "Untitled lesson"): Lesson {
    const l: Lesson = { format: "stemblocks-lesson", version: 1, id: newKey(), title: title.slice(0, MOST.title), items: [] };
    this.save(l);
    return l;
  }
  /** Runs after each change, also when another tab made it. */
  subscribe = (f: () => void): (() => void) => {
    const other = (e: StorageEvent) => (e.key === null || e.key.startsWith(KEY)) && f();
    this.heard.add(f);
    if (typeof window !== "undefined") window.addEventListener("storage", other);
    return () => {
      this.heard.delete(f);
      if (typeof window !== "undefined") window.removeEventListener("storage", other);
    };
  };
  private tell(): void {
    for (const f of [...this.heard]) f();
  }
}
