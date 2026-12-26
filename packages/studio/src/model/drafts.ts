/** Work that the browser keeps. One entry for each block, so that two blocks never overwrite each other. */
export type Draft = { id: string; title: string; text: string; at: number; /** Goes up with each save, to notice another tab */ rev: number };
export type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
const KEY = "stemblocks-studio:draft:";
const LAST = "stemblocks-studio:last";

export class Drafts {
  private readonly store: Store | null;
  constructor(store: Store | null) {
    this.store = store;
  }
  get(id: string): Draft | null {
    try {
      const d = JSON.parse(this.store?.getItem(KEY + id) ?? "null") as Draft | null;
      return d && typeof d.text === "string" ? { id, title: String(d.title ?? "Untitled"), text: d.text, at: Number(d.at) || 0, rev: Number(d.rev) || 0 } : null;
    } catch {
      return null;
    }
  }
  all(): Draft[] {
    const out: Draft[] = [];
    try {
      for (let i = 0; i < (this.store?.length ?? 0); i++) {
        const k = this.store!.key(i);
        const d = k?.startsWith(KEY) ? this.get(k.slice(KEY.length)) : null;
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
  /** Keeps a text. Gives the entry, which is a new one when another tab has changed the old one. Null: the browser has no room. */
  save(id: string | null, rev: number, title: string, text: string, at = Date.now()): Draft | null {
    const old = id === null ? null : this.get(id);
    const own = id !== null && (!old || old.rev === rev);
    const d: Draft = { id: own ? id : crypto.randomUUID().slice(0, 8), title, text, at, rev: own ? rev + 1 : 1 };
    try {
      if (!this.store) return null;
      const { id: name, ...rest } = d;
      this.store.setItem(KEY + name, JSON.stringify(rest));
      this.store.setItem(LAST, name);
      return d;
    } catch {
      return null;
    }
  }
  remove(id: string): void {
    try {
      this.store?.removeItem(KEY + id);
    } catch {
      // Nothing to remove
    }
  }
}
