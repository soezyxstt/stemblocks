/**
 * All that is open. Each version of a block has its own desk and each conversation its own talk, and both stay alive for
 * a while when something else comes to the screen. So going back is quick, undo still works, and an answer goes on meanwhile.
 */
import { Hub } from "../ai/hub.ts";
import type { Talk } from "../ai/talk.ts";
import type { AgentBridge } from "../host/agents.ts";
import type { Chats } from "./chats.ts";
import type { Setup } from "../ai/keys.ts";
import type { Titles, Words } from "../ai/titles.ts";
import { titleOf, type Desk, type Origin } from "./desk.ts";
import type { Drafts } from "./drafts.ts";
import { newId, type Project, type Projects } from "./projects.ts";

/** The file on the disk that belongs to a block, with the text it has there. */
export type OnDisk = { path: string; name: string; text: string };
export type Front = {
  desk: Desk;
  talk: Talk;
  /** Null until something is worth keeping */
  project: string | null;
  file: OnDisk | null;
  /** Conversations in which an answer is on its way */
  busy: ReadonlySet<string>;
  /** Those that have finished while another one was on the screen */
  news: ReadonlySet<string>;
  /** There was no room for a project or a conversation, so it is gone when the page closes */
  full: boolean;
};
/** So many desks and talks stay alive. An answer that is on its way is not counted */
const ALIVE = 8;
const WAIT = 1000;
const short = (s: string) => {
  const line = s.trim().replace(/\s+/g, " ");
  return line.length > 60 ? `${line.slice(0, 58).trimEnd()}…` : line;
};
type Parts = { drafts: Drafts; projects: Projects; chats: Chats; desk: () => Desk; talk: (desk: Desk, id?: string) => Talk; /** Asks an AI model for short titles */ titles?: (w: Words, setup: Setup) => Promise<Titles> };

export class Workspace {
  view: Front;
  readonly projects: Projects;
  private readonly parts: Parts;
  private readonly listeners = new Set<() => void>();
  private readonly desks = new Map<Desk, { off: () => void; project: string | null; file: OnDisk | null }>();
  private readonly talks = new Map<Talk, { off: () => void; cut?: () => void; timer?: ReturnType<typeof setTimeout>; saving: Promise<unknown> }>();
  private deaf?: () => void;
  private hub: Hub | null = null;
  /** Goes up with each thing that is opened, so that a slow one does not come over a newer one */
  private turn = 0;

  constructor(parts: Parts) {
    this.parts = parts;
    this.projects = parts.projects;
    const desk = this.addDesk(null);
    this.view = { desk, talk: this.addTalk(desk), project: null, file: null, busy: new Set(), news: new Set(), full: false };
  }
  subscribe = (f: () => void) => {
    // Heard only while somebody looks, so that nothing of a closed Studio stays behind
    if (!this.listeners.size) this.deaf = this.projects.subscribe(() => this.room());
    this.listeners.add(f);
    this.room();
    return () => {
      if (this.listeners.delete(f) && !this.listeners.size) this.deaf?.();
    };
  };
  private set(next: Partial<Front>) {
    this.view = { ...this.view, ...next };
    this.listeners.forEach((f) => f());
  }
  private room() {
    const full = this.projects.full || this.parts.chats.held.size > 0;
    if (full !== this.view.full) this.set({ full });
  }
  get desk(): Desk {
    return this.view.desk;
  }
  get talk(): Talk {
    return this.view.talk;
  }
  get project(): Project | null {
    return this.view.project === null ? null : this.projects.get(this.view.project);
  }

  // ---------------------------------------------------------------- what is alive

  private addDesk(project: string | null): Desk {
    const desk = this.parts.desk();
    let was = desk.view;
    let { opened } = desk;
    const off = desk.subscribe(() => {
      const now = desk.view;
      // To open a block is no change of it
      const same = opened === desk.opened;
      ({ opened } = desk);
      if (same && (now.draft !== was.draft || (now.saving !== was.saving && (now.saving === "saved" || now.saving === "failed")))) this.kept(desk, was.draft);
      was = now;
    });
    this.desks.set(desk, { off, project, file: null });
    return desk;
  }
  /** The desk has written its block. The first time, that makes a project. */
  private kept(desk: Desk, before: string | null) {
    const d = this.desks.get(desk);
    const { draft, doc } = desk.view;
    if (!d || draft === null) return;
    const title = titleOf(doc);
    const p = d.project === null ? null : this.projects.get(d.project);
    if (!p) {
      d.project = (this.projects.of(draft) ?? this.projects.create({ id: draft, title, at: Date.now() })).id;
      if (desk === this.desk) this.set({ project: d.project });
      return;
    }
    // Another tab has changed the same version, so this one is a version of its own from now on
    const forked = !p.versions.some((v) => v.id === draft);
    const at = Date.now();
    const front = desk === this.desk;
    const mine = new Set([...this.talks.keys()].filter((t) => t.on === desk).map((t) => t.id));
    this.projects.update(p.id, (now) => ({
      at, block: front ? draft : now.block,
      ...(!now.named && !now.called && (front || now.versions.length === 1) && { title }),
      ...(forked && !now.versions.some((v) => v.id === draft) && { versions: [...now.versions, { id: draft, name: this.projects.nextName(now) }], chats: now.chats.map((c) => (c.block === before && mine.has(c.id) ? { ...c, block: draft } : c)) }),
    }));
  }
  private addTalk(desk: Desk, id?: string): Talk {
    const talk = this.parts.talk(desk, id);
    let was = talk.view;
    const off = talk.subscribe(() => {
      const now = talk.view;
      const before = was;
      was = now;
      if (now.items !== before.items && now.items.length) this.said(talk, now.items.length !== before.items.length, now.busy);
      if (now.busy === before.busy) return;
      const busy = new Set(this.view.busy);
      const news = new Set(this.view.news);
      if (now.busy) busy.add(talk.id);
      else {
        busy.delete(talk.id);
        if (talk !== this.talk) news.add(talk.id);
        this.keep(talk);
        void this.title(talk);
      }
      this.set({ busy, news });
    });
    this.talks.set(talk, { off, cut: this.hub ? talk.connect(this.hub.line(talk)) : undefined, saving: Promise.resolve() });
    return talk;
  }
  /** Something new stands in a conversation. */
  private said(talk: Talk, asked: boolean, live: boolean) {
    const t = this.talks.get(talk);
    // One that is only read again is not news
    if (!t || talk.restoring) return;
    // A question is kept at once, and the answer every second
    if (asked) {
      this.list(talk);
      this.keep(talk);
    } else if (live) t.timer ??= setTimeout(() => this.keep(talk), WAIT);
  }
  /** Writes the line of a conversation in its project. */
  private list(talk: Talk) {
    if (talk.on.view.draft === null) talk.on.hold();
    const block = talk.on.view.draft;
    const project = this.desks.get(talk.on)?.project;
    if (block === null || !project) return;
    const first = talk.view.items.find((i) => i.who === "person");
    const title = first?.who === "person" ? short(first.text) : "From your terminal";
    const { id } = talk;
    const at = Date.now();
    const front = talk === this.talk;
    this.projects.update(project, (p) => {
      const old = p.chats.find((c) => c.id === id);
      const row = { ...old, id, title: old && old.title !== "From your terminal" ? old.title : title, at, block };
      return { at: row.at, chats: old ? p.chats.map((c) => (c === old ? row : c)) : [...p.chats, row], ...(front && { chat: id }) };
    });
  }
  /** The newest request for titles of each project. An older answer does not come over it */
  private readonly naming = new Map<string, symbol>();
  /** After the first whole answer the conversation and its project get short titles. A name that the person gave stays. */
  private async title(talk: Talk) {
    const last = talk.view.items.at(-1);
    const project = this.desks.get(talk.on)?.project;
    const row = (p: Project | null) => p?.chats.find((c) => c.id === talk.id);
    const p = project ? this.projects.get(project) : null;
    if (!this.parts.titles || !talk.by || !p || !row(p) || row(p)!.named || last?.who !== "assistant" || last.end?.why !== "done") return;
    const asked = talk.view.items.flatMap((i) => (i.who === "person" ? i.text : []));
    // From before it was noted who chose a title
    if (row(p)!.title !== short(asked[0] ?? "")) return;
    const turn = Symbol();
    this.naming.set(p.id, turn);
    const said = last.pieces.flatMap((x) => (x.t === "text" ? x.s : [])).at(-1) ?? "";
    const t = await this.parts.titles({ asked, said, block: titleOf(talk.on.view.doc), others: p.chats.filter((c) => c.id !== talk.id).map((c) => c.title) }, talk.by).catch((): Titles => ({}));
    const newest = this.naming.get(p.id) === turn;
    if (!row(this.projects.get(p.id))) return;
    const { id } = talk;
    this.projects.update(p.id, (now) => ({
      ...(t.chat && { chats: now.chats.map((c) => (c.id === id && !c.named ? { ...c, title: t.chat!, named: "ai" as const } : c)) }),
      ...(t.project && newest && !now.named && { title: t.project, called: true }),
    }));
  }
  /** One write after the other, so that an older one never comes last. */
  private keep(talk: Talk) {
    const t = this.talks.get(talk);
    if (!t) return;
    clearTimeout(t.timer);
    t.timer = undefined;
    if (!talk.view.items.length) return;
    t.saving = t.saving.then(async () => {
      if (!this.talks.has(talk)) return;
      const { id } = talk;
      const other = await this.parts.chats.save(id, talk.saved());
      this.room();
      if (other === id) return;
      // Another tab went on with it. What was said here is a conversation of its own
      const rename = (s: ReadonlySet<string>) => new Set([...s].map((x) => (x === id ? other : x)));
      talk.id = other;
      talk.part();
      this.list(talk);
      this.set({ busy: rename(this.view.busy), news: rename(this.view.news) });
    }).catch(() => {});
  }
  private end(talk: Talk) {
    const t = this.talks.get(talk);
    if (!t) return;
    if (t.timer !== undefined) this.keep(talk);
    // The last write needs it still
    void t.saving.then(() => {
      // The person may have come back to it in the meantime
      if (talk === this.talk || talk.view.busy) return;
      this.talks.delete(talk);
      t.off();
      t.cut?.();
    });
  }
  /** Something was written and not sent. It is in no list, so nothing else would bring it back */
  private unsent(t: Talk): boolean {
    return (!!t.view.text.trim() || !!t.files.length || !!t.view.marks.length) && !!this.desks.get(t.on)?.project;
  }
  /** The new conversation of a project that still waits for its first message. */
  private begun(project: string | null, block?: string | null): Talk | undefined {
    return [...this.talks.keys()].reverse().find((t) => !t.view.items.length && this.unsent(t) && this.desks.get(t.on)!.project === project && t.on.view.draft === block);
  }
  /** Lets go of what was not on the screen for the longest time. */
  private trim() {
    const { talk, desk } = this.view;
    const idle = [...this.talks.keys()].filter((t) => t !== talk && !t.view.busy && !t.view.waiting.length && !this.unsent(t));
    // An empty conversation is nothing to come back to
    idle.filter((t, i) => (!t.view.items.length && !t.view.text && !t.files.length) || i < idle.length - ALIVE).forEach((t) => this.end(t));
    const used = new Set([...this.talks.keys()].filter((t) => t.view.busy || this.unsent(t)).map((t) => t.on));
    const rest = [...this.desks.keys()].filter((d) => d !== desk && !used.has(d));
    rest.filter((d, i) => d.view.draft === null || i < rest.length - ALIVE).forEach((d) => {
      d.flush();
      this.desks.get(d)?.off();
      this.desks.delete(d);
    });
  }
  /** Brings a desk and a conversation to the screen. */
  private show(desk: Desk, talk: Talk) {
    if (this.desk !== desk) this.desk.flush();
    const d = this.desks.get(desk)!;
    const t = this.talks.get(talk)!;
    // The newest stand at the end
    this.desks.delete(desk);
    this.desks.set(desk, d);
    this.talks.delete(talk);
    this.talks.set(talk, t);
    const news = new Set(this.view.news);
    news.delete(talk.id);
    this.hub?.show(talk, desk);
    this.set({ desk, talk, project: d.project, file: d.file, news });
    if (d.project !== null && desk.view.draft !== null) {
      const p = this.projects.get(d.project);
      const chat = p?.chats.some((c) => c.id === talk.id) ? talk.id : null;
      const block = desk.view.draft;
      if (p && (p.block !== block || p.chat !== chat)) this.projects.update(p.id, () => ({ block, chat }));
    }
    this.trim();
  }

  // ---------------------------------------------------------------- open

  /** A document that is no project yet. */
  open(what: Parameters<Desk["open"]>[0], origin: Origin, o: Parameters<Desk["open"]>[2] & { file?: OnDisk } = {}): Desk {
    this.turn++;
    const desk = this.addDesk(null);
    desk.open(what, origin, o);
    this.desks.get(desk)!.file = o.file ?? null;
    this.show(desk, this.addTalk(desk));
    return desk;
  }
  /** The desk of a version, alive or read again. Null when the block is gone. */
  private deskOf(project: string, block: string): Desk | null {
    for (const d of this.desks.keys()) {
      if (d.view.draft !== block) continue;
      if (!d.stale || [...this.talks.keys()].some((t) => t.on === d && t.view.busy)) return d;
    }
    const draft = this.parts.drafts.get(block);
    if (!draft) return null;
    const desk = this.addDesk(project);
    desk.open(draft.text, { kind: "draft" }, { draft: draft.id, rev: draft.rev, trust: true });
    this.fresh?.(desk);
    return desk;
  }
  /** Hears of each block that is read again, before it is shown */
  fresh: ((desk: Desk) => void) | null = null;
  /** Opens a project where it was left, at one of its conversations, or at one of its versions. False when its block is gone. */
  async go(project: string, { chat, block }: { chat?: string | null; block?: string } = {}): Promise<boolean> {
    const turn = ++this.turn;
    const p = this.projects.get(project);
    if (!p) return false;
    // A version comes with the conversation that was held about it last
    const last = block === undefined || p.block === block ? p.chat : (p.chats.filter((c) => c.block === block).sort((a, b) => b.at - a.at)[0]?.id ?? null);
    const row = p.chats.find((c) => c.id === (chat === undefined ? last : chat));
    let talk = row ? [...this.talks.keys()].find((t) => t.id === row.id) : this.begun(project, block ?? p.block);
    const saved = row && !talk ? await this.parts.chats.get(row.id) : null;
    if (turn !== this.turn) return true;
    const desk = (talk?.view.busy ? talk.on : null) ?? this.deskOf(project, block ?? row?.block ?? p.block) ?? this.deskOf(project, p.versions[0].id);
    if (!desk) return false;
    talk ??= this.addTalk(desk, row?.id);
    if (saved) talk.restore(saved);
    talk.move(desk);
    this.show(desk, talk);
    return true;
  }
  /** Another version of the block. The conversation comes along, unless it is still at work on the old one. */
  version(id: string): boolean {
    this.turn++;
    const { project } = this.view;
    const desk = project === null ? null : this.deskOf(project, id);
    if (!desk || desk === this.desk) return !!desk;
    const talk = this.talk.view.busy ? this.addTalk(desk) : this.talk;
    talk.move(desk);
    this.show(desk, talk);
    if (talk.view.items.length) this.list(talk);
    return true;
  }
  /** A copy of the version on the screen, to try something. */
  newVersion(): void {
    if (this.desk.view.draft === null) this.desk.hold();
    this.desk.flush();
    const { project, desk } = this.view;
    if (project === null) return;
    const d = this.parts.drafts.save(null, 0, titleOf(desk.view.doc), desk.view.text);
    this.projects.update(project, (p) => ({ versions: [...p.versions, { id: d.id, name: this.projects.nextName(p) }] }));
    this.version(d.id);
  }
  /** An empty conversation about the block on the screen. */
  newChat(): void {
    if (!this.talk.view.items.length) return;
    this.turn++;
    this.show(this.desk, this.begun(this.view.project, this.desk.view.draft) ?? this.addTalk(this.desk));
  }
  /** The person has gone elsewhere. What is still being read does not come to the screen any more. */
  away(): void {
    this.turn++;
  }

  // ---------------------------------------------------------------- change

  /** A copy of a project with its versions and conversations. Gives its name, and how many conversations could not be read. */
  async duplicate(id: string): Promise<{ id: string; missed: number } | null> {
    await this.flush();
    const { drafts, chats } = this.parts;
    const copies = new Map<string, string>();
    await Promise.all((this.projects.get(id)?.chats ?? []).map(async (c) => {
      const to = newId();
      if (await chats.copy(c.id, to)) copies.set(c.id, to);
    }));
    // From here on in one go, and the project before its blocks. A block without a project would get one of its own in another tab
    this.desks.forEach((_, d) => d.flush());
    const p = this.projects.get(id);
    const versions = (p?.versions ?? []).flatMap((v) => {
      const draft = drafts.get(v.id);
      return draft ? [{ v, draft, to: newId() }] : [];
    });
    const chatsOf = (p?.chats ?? []).flatMap((c) => {
      const to = copies.get(c.id);
      const block = versions.find((x) => x.v.id === c.block)?.to;
      if (!to || !block) return [];
      copies.delete(c.id);
      return [{ from: c.id, row: { ...c, id: to, block } }];
    });
    copies.forEach((to) => void chats.remove(to));
    if (!p || !versions.length) return null;
    const made = newId();
    this.projects.save({
      id: made, title: `${p.title} (copy)`, named: true, at: Date.now(),
      versions: versions.map(({ v, to }) => ({ ...v, id: to })), chats: chatsOf.map((c) => c.row),
      block: (versions.find((x) => x.v.id === p.block) ?? versions[0]).to,
      // It opens where the first one stands, so that one can go on at once
      chat: chatsOf.find((c) => c.from === p.chat)?.row.id ?? null,
    });
    versions.forEach(({ draft, to }) => drafts.save(to, 0, draft.title, draft.text));
    return { id: made, missed: p.chats.length - chatsOf.length };
  }
  rename(id: string, title: string): void {
    const s = title.trim().slice(0, 120);
    // Without a name of its own it has that of the block again
    this.projects.update(id, (p) => (s ? { title: s, named: true } : { named: false, called: undefined, title: this.parts.drafts.get(p.block)?.title ?? p.title }));
  }
  renameChat(project: string, id: string, title: string): void {
    const s = title.trim().slice(0, 120);
    if (s) this.projects.update(project, (p) => ({ chats: p.chats.map((c) => (c.id === id ? { ...c, title: s, named: "person" as const } : c)) }));
  }
  renameVersion(project: string, id: string, name: string): void {
    const s = name.trim().slice(0, 60);
    if (s) this.projects.update(project, (p) => ({ versions: p.versions.map((v) => (v.id === id ? { ...v, name: s } : v)) }));
  }
  private async forget(id: string): Promise<void> {
    for (const [talk, t] of this.talks) if (talk.id === id) {
      talk.stop();
      clearTimeout(t.timer);
      this.talks.delete(talk);
      t.off();
      t.cut?.();
      await t.saving;
    }
    const without = (s: ReadonlySet<string>) => new Set([...s].filter((x) => x !== id));
    this.set({ busy: without(this.view.busy), news: without(this.view.news) });
    await this.parts.chats.remove(id);
  }
  /** The answers of a conversation end with it. What they have changed stays. */
  removeChat(project: string, id: string): void {
    const mine = this.talk.id === id;
    this.projects.update(project, (p) => ({ chats: p.chats.filter((c) => c.id !== id), chat: p.chat === id ? null : p.chat }));
    if (mine) this.show(this.desk, this.addTalk(this.desk));
    void this.forget(id);
  }
  /** The last version stays: a project without a block is nothing. */
  removeVersion(project: string, id: string): void {
    const p = this.projects.get(project);
    if (!p || p.versions.length < 2 || !p.versions.some((v) => v.id === id)) return;
    const next = p.versions.find((v) => v.id !== id)!.id;
    for (const t of this.talks.keys()) if (t.on.view.draft === id) t.stop();
    if (this.desk.view.draft === id) {
      const desk = this.deskOf(project, next);
      if (!desk) return;
      const talk = this.talk.view.busy ? this.addTalk(desk) : this.talk;
      talk.move(desk);
      this.show(desk, talk);
    }
    this.dropDesk(id);
    this.parts.drafts.remove(id);
    this.projects.update(project, (now) => ({ versions: now.versions.filter((v) => v.id !== id), chats: now.chats.map((c) => (c.block === id ? { ...c, block: next } : c)), block: now.block === id ? next : now.block }));
  }
  private dropDesk(block: string) {
    for (const [d, own] of this.desks) if (d.view.draft === block) {
      d.drop();
      own.off();
      this.desks.delete(d);
    }
  }
  remove(id: string): void {
    const p = this.projects.get(id);
    if (!p) return;
    const mine = this.view.project === id;
    const { desk } = this;
    if (mine) {
      const empty = this.addDesk(null);
      desk.drop();
      this.show(empty, this.addTalk(empty));
    }
    p.versions.forEach((v) => this.dropDesk(v.id));
    this.projects.remove(id);
    p.chats.forEach((c) => void this.forget(c.id));
  }

  // ---------------------------------------------------------------- the page

  setFile(desk: Desk, file: OnDisk | null): void {
    const d = this.desks.get(desk);
    if (!d) return;
    d.file = file;
    if (desk === this.desk) this.set({ file });
  }
  fileOf(desk: Desk): OnDisk | null {
    return this.desks.get(desk)?.file ?? null;
  }
  /** Writes what is waiting, before the page goes away. */
  async flush(): Promise<void> {
    this.desks.forEach((_, d) => d.flush());
    this.talks.forEach((t, talk) => t.timer !== undefined && this.keep(talk));
    await Promise.all([...this.talks.values()].map((t) => t.saving));
  }
  connect(bridge?: AgentBridge): (() => void) | undefined {
    if (!bridge) return;
    const hub = (this.hub = new Hub(bridge));
    hub.show(this.talk, this.desk);
    this.talks.forEach((t, talk) => (t.cut = talk.connect(hub.line(talk))));
    return () => {
      this.talks.forEach((t) => (t.cut?.(), (t.cut = undefined)));
      hub.close();
      if (this.hub === hub) this.hub = null;
    };
  }
  stop(): void {
    this.talks.forEach((_, talk) => talk.stop());
  }
}
