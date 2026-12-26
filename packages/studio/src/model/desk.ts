/**
 * The document on the desk. The text is the truth: forms, tree, JSON and assistant all change it, and
 * everything else follows from it. The scene shows the last version that has no new errors.
 */
import { compileBlock, print, tooLarge, type Issue, type Report, type StemDoc } from "./core.ts";
import type { Drafts } from "./drafts.ts";
import type { Engine } from "./engine.ts";
import { History } from "./history.ts";
import { readJson, type Read, type Slip } from "./json.ts";
import { firstSelection, removeEntry } from "./ops.ts";
import { entryOf, get, isObj } from "./paths.ts";
import { EMPTY } from "./templates.ts";

export type Origin = { kind: "empty" | "template" | "block" | "link" | "file" | "draft"; name?: string };
export type View = {
  text: string;
  /** The last text that could be read */
  doc: StemDoc;
  places: Read["places"];
  slip: Slip | null;
  issues: Issue[];
  laws: Report["laws"];
  /** checking: the checker works. good: the scene shows this text. held: the scene shows an older or partial version */
  state: "checking" | "good" | "held";
  /** True when held shows the current block as far as it compiles, because there is no earlier good scene */
  partial: boolean;
  /** What the scene shows */
  shown: StemDoc;
  /** An entry, such as "nodes.spring" or "story.2", or "block" for what is about the whole */
  selected: string | null;
  undo: string | null;
  redo: string | null;
  /** Last undo or redo, so the interface can answer it */
  motion: { kind: "undo" | "redo"; n: number } | null;
  /** Goes up when another document is shown, not a new version of the same one */
  session: number;
  /** Goes up when the text did not come from the JSON editor */
  turn: number;
  draft: string | null;
  saving: "not yet" | "soon" | "saved" | "failed";
  /** The browser kept a copy because another tab changed the same block */
  forked: boolean;
  origin: Origin;
};
const NO_OBJECT: Slip = { at: 0, line: 1, column: 1, message: "The document must start with { and end with }" };
const key = (i: Issue) => `${i.path}\n${i.message}`;
const errors = (all: readonly Issue[]) => all.filter((i) => i.level === "error");
const titleOf = (d: StemDoc) => (typeof d.title === "string" ? d.title : isObj(d.title) ? String(Object.values(d.title)[0]) : "") || "Untitled block";
const start = (doc: StemDoc) => ({ text: print(doc), doc });

/** Counted over all desks, so that a scene or an editor that goes from one to another notices it */
let counted = 0;

export class Desk {
  view: View;
  private readonly engine: Engine;
  private readonly drafts: Drafts;
  private history: History<string>;
  private readonly listeners = new Set<() => void>();
  /** Errors that the shown version has already */
  private known = new Set<string>();
  /** True once a non-empty version of this document has passed without errors */
  private hasGood = false;
  private round = 0;
  private busy = false;
  private again = false;
  private rev = 0;
  /** Goes up with each document that is opened */
  opened = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private waiting: (() => void)[] = [];

  constructor(engine: Engine, drafts: Drafts) {
    this.engine = engine;
    this.drafts = drafts;
    const { text, doc } = start(EMPTY);
    this.history = new History(text);
    this.view = { text, doc, places: readJson(text).places, slip: null, issues: [], laws: [], state: "good", partial: false, shown: doc, selected: null, undo: null, redo: null, motion: null, turn: 0, session: 0, draft: null, saving: "not yet", forked: false, origin: { kind: "empty" } };
  }
  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => void this.listeners.delete(f);
  };
  private set(next: Partial<View>) {
    this.view = { ...this.view, ...next };
    this.listeners.forEach((f) => f());
  }

  // ---------------------------------------------------------------- open

  /** Puts another document on the desk. Work that was there is kept in its draft. */
  open(what: StemDoc | string, origin: Origin, o: { draft?: string; rev?: number; /** Show it before it is checked: only for our own blocks */ trust?: boolean } = {}): void {
    this.flush();
    this.opened++;
    const text = typeof what === "string" ? what : print(what);
    const { value, slip: broken, places } = readJson(text);
    const slip = broken ?? (isObj(value) ? null : NO_OBJECT);
    const doc = slip ? EMPTY : (value as unknown as StemDoc);
    this.history = new History(text);
    this.rev = o.rev ?? 0;
    this.known = new Set();
    this.hasGood = !!(o.trust && !slip && hasNodes(doc));
    this.round++;
    this.set({ text, doc, places, slip, issues: [], laws: [], state: slip ? "held" : "checking", partial: false, shown: o.trust && !slip ? doc : EMPTY, selected: slip ? null : firstSelection(doc), undo: null, redo: null, motion: null, turn: ++counted, session: ++counted, draft: o.draft ?? null, saving: !o.draft ? "not yet" : this.drafts.get(o.draft)?.held ? "failed" : "saved", forked: false, origin });
    if (!slip) this.settle(true);
  }

  // ---------------------------------------------------------------- change

  /** A change of the document from a form, the tree or the palette. */
  edit(next: StemDoc, label: string, o: { key?: string; select?: string | null } = {}): void {
    if (this.view.slip) return;
    const text = print(next);
    if (text === this.view.text && o.select === undefined) return;
    if (text !== this.view.text) this.push(text, label, o.key, false);
    if (o.select !== undefined) this.select(o.select);
  }
  /** A change of the text in the JSON editor. */
  type(text: string): void {
    if (text !== this.view.text) this.push(text, "Edit JSON", "json", true);
  }
  private push(text: string, label: string, key: string | undefined, typed: boolean, lasting = false) {
    this.history.push(text, label, { key, lasting });
    this.take(text, typed);
    this.save();
  }
  private take(text: string, typed = false) {
    const { value, slip, places } = readJson(text);
    const doc = !slip && isObj(value) ? (value as unknown as StemDoc) : null;
    const wrong = slip ?? (doc ? null : NO_OBJECT);
    const { selected } = this.view;
    this.round++;
    this.set({
      text, slip: wrong, undo: this.history.undoLabel, redo: this.history.redoLabel, turn: typed ? this.view.turn : ++counted,
      ...(doc ? { doc, places, state: "checking" as const, selected: selected && selected !== "block" && get(doc, selected) === undefined ? null : selected } : { places, state: "held" as const }),
    });
    if (doc) this.settle();
  }
  undo(): void {
    const label = this.history.undoLabel;
    const text = this.history.undo();
    if (text === null) return;
    this.set({ motion: { kind: "undo", n: (this.view.motion?.n ?? 0) + 1 } });
    this.take(text);
    this.save();
    this.told?.(`Undone: ${label}`);
  }
  redo(): void {
    const text = this.history.redo();
    if (text === null) return;
    this.set({ motion: { kind: "redo", n: (this.view.motion?.n ?? 0) + 1 } });
    this.take(text);
    this.save();
    this.told?.(`Redone: ${this.history.undoLabel}`);
  }
  /** Hears what undo and redo did, for a message to the person. */
  told: ((s: string) => void) | null = null;
  select(at: string | null): void {
    if (at !== this.view.selected) this.set({ selected: at });
  }

  // ---------------------------------------------------------------- check

  private settle(first = false): void {
    const { doc } = this.view;
    const now = compile(doc);
    // What does not even compile needs no checker
    if (now.length) {
      const part = !this.hasGood ? partialDoc(doc, now) : null;
      const shown = part ?? this.view.shown;
      return this.set({ issues: now, laws: [], state: "held", partial: !this.hasGood && hasNodes(shown), ...(part ? { shown } : {}) });
    }
    if (this.busy) return void (this.again = true);
    void this.check(first);
  }
  private async check(first: boolean): Promise<void> {
    const { round } = this;
    const { doc } = this.view;
    this.busy = true;
    let r: Report;
    try {
      r = await this.engine.run("check", doc, undefined);
    } catch (e) {
      // A checker that gives up, on a slow computer, says nothing against a block that is on the screen already
      r = { ok: false, issues: [{ level: this.view.shown === doc ? "warning" : "error", path: "", message: (e as Error).message }], laws: [] };
      first = false;
    }
    this.busy = false;
    if (round === this.round) this.accept(doc, r, first);
    if (this.again) {
      this.again = false;
      if (round !== this.round && !this.view.slip) this.settle();
    }
    if (!this.busy) this.waiting.splice(0).forEach((f) => f());
  }
  private accept(doc: StemDoc, r: Report, always: boolean) {
    const errs = errors(r.issues);
    const good = always || errs.every((i) => this.known.has(key(i)));
    if (good) {
      this.known = new Set(errs.map(key));
      if (!errs.length && hasNodes(doc)) this.hasGood = true;
      this.set({ issues: r.issues, laws: r.laws, state: "good", partial: false, shown: doc, session: this.view.shown === EMPTY && always && !this.history.undoLabel ? ++counted : this.view.session });
      return;
    }
    // No earlier good scene yet: show this version as far as it compiles, while keeping the error notice
    const showPartial = !this.hasGood && hasNodes(doc);
    this.set({ issues: r.issues, laws: r.laws, state: "held", partial: showPartial || (!this.hasGood && hasNodes(this.view.shown)), ...(showPartial && { shown: doc }) });
  }
  /** Resolves when nothing is being checked any more. */
  rest(): Promise<void> {
    return this.busy ? new Promise((f) => this.waiting.push(f)) : Promise.resolve();
  }

  // ---------------------------------------------------------------- the assistant

  /** Takes a document only when it has no new errors. All changes with one key are one step back. */
  async apply(doc: StemDoc, label: string, key_: string, signal: AbortSignal): Promise<{ ok: boolean; issues: Issue[] }> {
    const text = print(doc);
    const large = tooLarge(doc);
    if (large) return { ok: false, issues: [{ level: "error", path: "", message: large }] };
    const early = compile(doc);
    if (early.length) return { ok: false, issues: early };
    const base = this.view.text;
    const r = await this.engine.run("check", doc, undefined, signal);
    signal.throwIfAborted();
    const old = new Set(errors(this.view.issues).map(key));
    if (errors(r.issues).some((i) => !old.has(key(i)) && !this.known.has(key(i)))) return { ok: false, issues: r.issues };
    if (this.view.text !== base) throw new Error("The person changed the block at the same moment. Read it again, then send the change once more");
    if (text !== base) {
      this.history.push(text, label, { key: key_, lasting: true });
      const { places } = readJson(text);
      this.round++;
      const { selected } = this.view;
      this.set({ text, doc, places, slip: null, undo: this.history.undoLabel, redo: null, turn: ++counted, selected: selected && selected !== "block" && get(doc, selected) === undefined ? null : selected });
      this.accept(doc, r, true);
      this.save();
    }
    return { ok: true, issues: r.issues };
  }
  /** The last step belongs to this key, so undo takes back exactly that. */
  isLast(key_: string): boolean {
    return this.history.now.key === key_;
  }

  // ---------------------------------------------------------------- keep

  private dropped = false;
  private save() {
    if (this.dropped) return;
    clearTimeout(this.timer);
    this.set({ saving: "soon" });
    this.timer = setTimeout(() => this.keep(), 400);
  }
  private keep() {
    this.timer = undefined;
    const { draft, text, doc } = this.view;
    const d = this.drafts.save(draft, this.rev, titleOf(doc), text);
    this.rev = d.rev;
    this.set({ saving: d.held ? "failed" : "saved", draft: d.id, forked: this.view.forked || (draft !== null && d.id !== draft) });
  }
  /** Writes what is waiting, before the page goes away. */
  flush(): void {
    if (this.timer === undefined) return;
    clearTimeout(this.timer);
    this.keep();
  }
  /** Another tab has a newer text, and nothing here waits to be kept. */
  get stale(): boolean {
    const { draft } = this.view;
    const d = draft === null || this.timer !== undefined ? null : this.drafts.get(draft);
    return !!d && d.rev !== this.rev;
  }
  /** The block was deleted. Nothing is written any more */
  drop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.dropped = true;
  }
  /** Keeps a block that was only looked at. */
  hold(): void {
    this.save();
    this.flush();
  }
}
const hasNodes = (doc: StemDoc): boolean => isObj(doc.nodes) && Object.keys(doc.nodes).length > 0;
function partialDoc(doc: StemDoc, issues: Issue[]): StemDoc | null {
  if (!hasNodes(doc)) return null;
  const bad = new Set(issues.map((i) => entryOf(i.path)).filter((p): p is string => !!p && p !== "block"));
  if (!bad.size) return null;
  let cur = doc;
  for (const p of bad) cur = removeEntry(cur, p);
  return hasNodes(cur) && compile(cur).length === 0 ? cur : null;
}
function compile(doc: StemDoc): Issue[] {
  try {
    return errors(compileBlock(doc).issues);
  } catch (e) {
    return [{ level: "error", path: "", message: `The document cannot be read: ${(e as Error).message}` }];
  }
}
export { titleOf };
