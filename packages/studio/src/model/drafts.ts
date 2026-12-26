/** Work that the browser keeps. One entry for each block, so that two blocks never overwrite each other. */
export type Draft = { id: string; title: string; text: string; at: number; /** Goes up with each save, to notice another tab */ rev: number; /** The browser had no room, so it lasts as long as the page */ held?: true };
export type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
const KEY = "stemblocks-studio:draft:";
const LAST = "stemblocks-studio:last";

export class Drafts {
  private readonly store: Store | null;
  private readonly held = new Map<string, Draft>();
  /** What the store had when a text was held first, to notice another tab later */
  private readonly base = new Map<string, number | undefined>();
  constructor(store: Store | null) {
    this.store = store;
  }
  get(id: string): Draft | null {
    return this.held.get(id) ?? this.stored(id);
  }
  private stored(id: string): Draft | null {
    try {
      const d = JSON.parse(this.store?.getItem(KEY + id) ?? "null") as Draft | null;
      return d && typeof d.text === "string" ? { id, title: String(d.title ?? "Untitled"), text: d.text, at: Number(d.at) || 0, rev: Number(d.rev) || 0 } : null;
    } catch {
      return null;
    }
  }
  all(): Draft[] {
    const out: Draft[] = [...this.held.values()];
    try {
      for (let i = 0; i < (this.store?.length ?? 0); i++) {
        const k = this.store!.key(i);
        const d = k?.startsWith(KEY) && !this.held.has(k.slice(KEY.length)) ? this.get(k.slice(KEY.length)) : null;
        if (d) out.push(d);
      }
    } catch {
      // Without storage there is no list
    }
    return out.sort((a, b) => b.at - a.at);
  }
  last(): Draft | null {
    try {
      const id = this.store?.getItem(LAST);
      return (id && this.get(id)) || null;
    } catch {
      return null;
    }
  }
  /** Keeps a text. Gives the entry, which is a new one when another tab has changed the old one. */
  save(id: string | null, rev: number, title: string, text: string, at = Date.now()): Draft {
    const held = id === null ? undefined : this.held.get(id);
    const old = id === null ? null : this.stored(id);
    const own = id !== null && (held ? held.rev === rev && old?.rev === this.base.get(id) : !old || old.rev === rev);
    // This text gets a new entry, so the one that waited under the old name is not needed twice
    if (held && !own && held.rev === rev) this.drop(held.id);
    const d: Draft = { id: own ? id : crypto.randomUUID().slice(0, 8), title, text, at, rev: own ? rev + 1 : 1 };
    try {
      if (this.store) {
        const { id: name, ...rest } = d;
        this.store.setItem(KEY + name, JSON.stringify(rest));
        this.drop(name);
        this.store.setItem(LAST, name);
        return d;
      }
    } catch {
      // No room
    }
    const kept: Draft = { ...d, held: true };
    if (!this.held.has(d.id)) this.base.set(d.id, own ? old?.rev : undefined);
    this.held.set(d.id, kept);
    return kept;
  }
  private drop(id: string): void {
    this.held.delete(id);
    this.base.delete(id);
  }
  remove(id: string): void {
    this.drop(id);
    try {
      this.store?.removeItem(KEY + id);
    } catch {
      // Nothing to remove
    }
  }
}
