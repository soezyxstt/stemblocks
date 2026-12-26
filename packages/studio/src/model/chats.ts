/** What was said, kept for another day. A conversation holds pictures and many copies of a block, so it goes to the database of the browser. */
import type { Item, Piece } from "../ai/talk.ts";
import type { Past } from "../ai/prompt.ts";
import { newId } from "./projects.ts";

/** All that a conversation needs to go on */
export type SavedChat = { items: Item[]; past: Past[]; /** Who answered last */ voice: string; /** The conversation in the program of the assistant */ session?: string };
type Kept = Omit<SavedChat, "items"> & { v: 1; rev: number; items: unknown[]; texts: string[] };
/** Where it is kept. A test has another one */
export type Shelf = {
  get(id: string): Promise<unknown>;
  /** "other": another tab has written since `rev`. "held": there was no room, so it lasts as long as the page */
  put(id: string, value: { rev: number }, rev: number): Promise<"kept" | "other" | "held">;
  remove(id: string): Promise<void>;
};
/** Older pictures of a long conversation go first. What was said stays */
const PICTURES = 24;

/** The block before and after each step is mostly the same text, so each text is kept once. */
export function pack(c: SavedChat, rev: number): Kept {
  const texts: string[] = [];
  const at = new Map<string, number>();
  const ref = (s: string | undefined) => {
    if (s === undefined) return undefined;
    if (!at.has(s)) at.set(s, texts.push(s) - 1);
    return at.get(s)!;
  };
  let room = PICTURES;
  const items = c.items.toReversed().map((i) => {
    if (i.who === "person") {
      const files = i.files?.map((f) => (f.pictures.length && (room -= f.pictures.length) < 0 ? { ...f, pictures: [] } : f));
      return { ...i, ...(files && { files }) };
    }
    const pieces = i.pieces.toReversed().map((p) => {
      if (p.t === "text") return p;
      const { before, after, result, ...step } = p.step;
      const image = result?.image && room-- > 0 ? result.image : undefined;
      return { t: "step", step: { ...step, ...(result && { result: { ...result, image } }), before: ref(before), after: ref(after) } };
    }).toReversed();
    return { ...i, pieces, before: ref(i.before), after: ref(i.after) };
  }).toReversed();
  return { ...c, v: 1, rev, items, texts };
}
export function unpack(v: unknown): (SavedChat & { rev: number }) | null {
  const k = v as Kept | null | undefined;
  if (!k || k.v !== 1 || !Array.isArray(k.items) || !Array.isArray(k.texts)) return null;
  const text = (n: unknown) => (typeof n === "number" ? k.texts[n] : undefined);
  const items = (k.items as Item[]).map((i): Item => i.who === "person" ? i : {
    ...i, before: text(i.before) ?? "", after: text(i.after) ?? "",
    // The app was closed while it worked
    end: i.end ?? { why: "stopped" },
    pieces: i.pieces.map((p): Piece => p.t === "text" ? p : { t: "step", step: { ...p.step, before: text(p.step.before), after: text(p.step.after), result: p.step.result ?? { id: p.step.call.id, name: p.step.call.name, text: "Stopped", error: true } } }),
  });
  return { items, past: k.past ?? [], voice: k.voice ?? "", session: k.session, rev: k.rev };
}

export class Chats {
  private readonly shelf: Shelf;
  private readonly revs = new Map<string, number>();
  /** Conversations that are gone when the page closes, because there was no room for them */
  readonly held = new Set<string>();
  constructor(shelf: Shelf) {
    this.shelf = shelf;
  }
  async get(id: string): Promise<SavedChat | null> {
    const c = unpack(await this.shelf.get(id).catch(() => null));
    if (!c) return null;
    const { rev, ...chat } = c;
    this.revs.set(id, rev);
    return chat;
  }
  /** Gives the name it is kept under. That is a new one when another tab went on with the old one */
  async save(id: string, c: SavedChat): Promise<string> {
    const rev = this.revs.get(id) ?? 0;
    this.revs.set(id, rev + 1);
    if (await this.put(id, c, rev)) return id;
    const other = newId();
    this.revs.set(other, 1);
    // Two pages cannot go on with one conversation in the program of the assistant
    await this.put(other, { ...c, session: undefined }, 0);
    return other;
  }
  private async put(id: string, c: SavedChat, rev: number): Promise<boolean> {
    const r = await this.shelf.put(id, pack(c, rev + 1), rev);
    if (r === "held") this.held.add(id);
    else this.held.delete(id);
    return r !== "other";
  }
  /** A copy starts its own conversation with the assistant, which then gets the last questions in short. */
  async copy(id: string, to: string): Promise<boolean> {
    // Not with `get`: this page has not gone on to what another tab wrote only because it was copied
    const c = unpack(await this.shelf.get(id).catch(() => null));
    if (!c) return false;
    await this.save(to, { ...c, session: undefined });
    return true;
  }
  remove(id: string): Promise<void> {
    this.revs.delete(id);
    this.held.delete(id);
    return this.shelf.remove(id).catch(() => {});
  }
}

/** Lasts as long as the page. */
export function memoryShelf(): Shelf {
  const all = new Map<string, { rev: number }>();
  return {
    get: async (id) => all.get(id),
    put: async (id, v, rev) => (all.has(id) && all.get(id)!.rev !== rev ? "other" : (all.set(id, v), "kept")),
    remove: async (id) => void all.delete(id),
  };
}
/** The database of the browser. Where there is none, as in some private windows, the memory of the page. */
export function browserShelf(): Shelf {
  const spare = memoryShelf();
  /** What the database had when a conversation was held first, to notice another tab later */
  const since = new Map<string, number>();
  const hold = async (id: string, v: { rev: number }, rev: number) => {
    const r = await spare.put(id, v, rev);
    if (r === "kept" && !since.has(id)) since.set(id, rev);
    return r === "kept" ? "held" as const : r;
  };
  let opened: Promise<IDBDatabase | null> | undefined;
  const base = () => (opened ??= new Promise((done) => {
    try {
      const r = indexedDB.open("stemblocks-studio", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("chats");
      r.onsuccess = () => {
        r.result.onversionchange = () => (r.result.close(), (opened = undefined));
        done(r.result);
      };
      r.onerror = r.onblocked = () => done(null);
    } catch {
      done(null);
    }
  }));
  const within = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore, done: (v: T) => void) => void): Promise<T> => {
    const db = (await base())!;
    return new Promise((yes, no) => {
      const t = db.transaction("chats", mode);
      let out: T;
      f(t.objectStore("chats"), (v) => (out = v));
      t.oncomplete = () => yes(out);
      t.onerror = t.onabort = () => no(t.error ?? new Error("The browser could not keep this conversation"));
    });
  };
  return {
    get: async (id) => (await spare.get(id)) ?? ((await base()) ? within<unknown>("readonly", (s, done) => { const r = s.get(id); r.onsuccess = () => done(r.result); }) : undefined),
    put: async (id, v, rev) => {
      if (!(await base())) return hold(id, v, rev);
      try {
        const known = since.get(id) ?? rev;
        const r = await within<"kept" | "other">("readwrite", (s, done) => {
          const r = s.get(id);
          r.onsuccess = () => {
            const old = r.result as { rev: number } | undefined;
            if (old && old.rev !== known) return done("other");
            s.put(v, id);
            done("kept");
          };
        });
        await spare.remove(id);
        since.delete(id);
        return r;
      } catch {
        // No room on the disk
        return hold(id, v, rev);
      }
    },
    remove: async (id) => {
      await spare.remove(id);
      since.delete(id);
      if (await base()) await within<void>("readwrite", (s, done) => (s.delete(id), done()));
    },
  };
}
