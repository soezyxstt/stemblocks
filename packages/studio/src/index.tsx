/** The Studio: one document, and every way to change it. The site and the desktop app give it a host. It runs in a browser only. */
import "@stemblocks/react/styles.css";
import "./styles/studio.css";
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import type { Stem } from "@stemblocks/core";
import { lazy, startTransition, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { duplicate, remove, step } from "./actions.ts";
import { loadKeys, providerFor, savedSetup } from "./ai/keys.ts";
import { makeTitles, titler } from "./ai/titles.ts";
import { Talk } from "./ai/talk.ts";
import { Assistant } from "./assistant.tsx";
import { StudioContext, useDesk, type Panel, type Studio as Context, type ViewName } from "./context.tsx";
import { Bar } from "./bar.tsx";
import { download, fileName, Help, NewBlock, OpenFile, Share, Window } from "./dialogs.tsx";
import { Home, type Memory } from "./home.tsx";
import { Inspector } from "./inspector.tsx";
import type { Host } from "./host/host.ts";
import { browserShelf, Chats } from "./model/chats.ts";
import { Desk, titleOf, type Origin } from "./model/desk.ts";
import { Drafts } from "./model/drafts.ts";
import { WorkerEngine } from "./model/engine.ts";
import { readJson } from "./model/json.ts";
import { Lessons, readLesson, saysLesson } from "./model/lesson.ts";
import { firstSelection } from "./model/ops.ts";
import { entryOf, isObj } from "./model/paths.ts";
import { prefs, watchPrefs } from "./model/prefs.ts";
import { Projects } from "./model/projects.ts";
import { fromHash, unpack } from "./model/share.ts";
import { EMPTY, TEMPLATES } from "./model/templates.ts";
import { Workspace, type OnDisk } from "./model/workspace.ts";
import { Palette } from "./palette.tsx";
import { Problems } from "./problems.tsx";
import { ProjectList } from "./projects.tsx";
import { SettingsWindow } from "./settings.tsx";
import { Pointing } from "./pointing.tsx";
import { Group, Scene, usePanes, usePlaces } from "./panes.tsx";
import { Simple } from "./simple.tsx";
import { Stage } from "./stage.tsx";
import type { TeachItem } from "./teach/teach.tsx";
import { Model, Parts } from "./tree.tsx";

const JsonEditor = lazy(() => import("./json-editor.tsx"));
const Teach = lazy(() => import("./teach/teach.tsx").then((m) => ({ default: m.Teach })));
const LessonEditor = lazy(() => import("./teach/lessons.tsx").then((m) => ({ default: m.LessonEditor })));
const PANELS: [Panel, string][] = [["parts", "Parts"], ["model", "Model"], ["inspector", "Inspector"], ["assistant", "Assistant"], ["json", "JSON"], ["problems", "Problems"], ["reader", "Reader"]];
const PLACES: Record<"left" | "right" | "below", Panel[]> = { left: ["parts", "model"], right: ["inspector", "assistant"], below: ["json", "problems", "reader"] };
const placeOf = (p: Panel) => (Object.keys(PLACES) as (keyof typeof PLACES)[]).find((k) => PLACES[k].includes(p))!;

const storage = () => {
  try {
    return localStorage;
  } catch {
    return null;
  }
};
const wide = () => matchMedia("(width >= 64rem)");
const useWide = () => useSyncExternalStore((f) => {
  const m = wide();
  m.addEventListener("change", f);
  return () => m.removeEventListener("change", f);
}, () => wide().matches);

const LARGEST = 1_000_000;
const SIMPLE = "stemblocks-studio:simple";
type Dialog = "settings" | "share" | "add" | "help" | "new" | "file" | "projects";
type Teaching = { items: TeachItem[]; start: number; from: ViewName; /** The way back is a step in the history of the browser */ pushed: boolean };

function make(host: Host) {
  const drafts = new Drafts(storage());
  const lessons = new Lessons(storage());
  const worker = () => new WorkerEngine(() => new Worker(new URL("./model/worker.ts", import.meta.url), { type: "module" }));
  // The assistants have one of their own, so that a person who types never waits for them
  const [engine, helper] = [worker(), worker()];
  const projects = new Projects(storage(), drafts);
  projects.adopt();
  // The instructions are made of the same skill that other agents get, and load with the first question
  const skill = async () => {
    const [{ readSkill }, text] = await Promise.all([import("./ai/guides.ts"), host.skill()]);
    return readSkill(text);
  };
  const blocks = { blocks: host.blocks.map(({ id, title }) => ({ id, title })), block: host.block };
  const ws = new Workspace({ drafts, projects, chats: new Chats(browserShelf()), desk: () => new Desk(engine, drafts), talk: (desk, id) => new Talk(desk, helper, skill, blocks, undefined, id),
    titles: async (w, setup) => {
      const by = titler(prefs().titles, setup);
      return by ? makeTitles(w, by, { bridge: host.agents, make: providerFor }) : {};
    } });
  return { lessons, engine, helper, ws };
}
/** The address and the note that this app left in the history. */
const place = () => `${location.pathname}${location.search}${location.hash}|${(history.state as { st?: string } | null)?.st ?? ""}`;
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

export type { Host } from "./host/host.ts";
export default function Studio({ host }: { host: Host }) {
  const [{ lessons, engine, helper, ws }] = useState(() => make(host));
  // Callbacks read `ws.desk` when they run, so that they stay the same while projects come and go
  const [{ desk, talk, file, full }, setFront] = useState(ws.view);
  /** The block that the person sees. For a moment after a click it is still the one before `ws.desk` */
  const seen = useRef(desk);
  useLayoutEffect(() => void (seen.current = desk), [desk]);
  useEffect(() => {
    const follow = () => {
      const next = ws.view;
      // The list answers the click at once. The scene and the conversation follow without holding the page
      if (now.current.view === "edit") startTransition(() => setFront(next));
      else setFront(next);
    };
    follow();
    return ws.subscribe(follow);
  }, [ws]);
  const [stem, setStem] = useState<Stem | null>(null);
  const [view, setViewNow] = useState<ViewName | null>(null);
  const [lesson, setLesson] = useState<string | null>(null);
  const [teaching, setTeaching] = useState<Teaching | null>(null);
  const [simple, setSimpleNow] = useState(() => storage()?.getItem(SIMPLE) !== "no");
  const [chat, setChat] = useState(false);
  const [open, setOpen] = useState({ left: "parts" as Panel, right: "inspector" as Panel, below: "json" as Panel });
  const [one, setOne] = useState<Panel>("parts");
  const [goal, setGoal] = useState<Context["goal"]>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [note, setNote] = useState<{ s: string; n: number } | null>(null);
  const [reader, setReader] = useState<HTMLElement | null>(null);
  const memory = useRef<Memory>({ query: "", field: "", scroll: 0, focus: null });
  const big = useWide();
  const places = usePlaces();
  const panes = usePanes(`${view} ${simple} ${big} ${places.projects} ${places.panel} ${places.below}`);
  const { open: reveal, later: revealLater } = panes;
  /** What callbacks need to know now, not when they were made */
  const now = useRef({ view: null as ViewName | null, simple, teaching: null as Teaching | null, /** Counts the documents that were opened */ turn: 0, /** The link that is on the desk */ packed: null as string | null, quiet: false, place: "", /** What the address says about the block */ known: { desk, draft: null as string | null } });
  now.current.simple = simple;

  const tell = useCallback((s: string) => setNote((x) => (s ? { s, n: (x?.n ?? 0) + 1 } : x)), []);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 5000);
    return () => clearTimeout(t);
  }, [note]);
  const setView = useCallback((v: ViewName) => {
    // Own work stands at the top of the first screen, so an old search must not hide it
    if (v === "home" && (now.current.view === "lesson" || (now.current.view === "edit" && ws.desk.view.draft !== null))) memory.current = { query: "", field: "", scroll: 0, focus: null };
    if (v !== "edit") {
      // A project that is still being read must not take the person back
      now.current.turn++;
      ws.away();
    }
    now.current.view = v;
    setViewNow(v);
  }, [ws]);
  const setSimple = useCallback((on: boolean) => {
    setSimpleNow(on);
    // The inspector starts with a part, the plain editor with the whole scene
    const { desk } = ws;
    if (!on && desk.view.selected === null) desk.select(firstSelection(desk.view.doc));
    try {
      storage()?.setItem(SIMPLE, on ? "yes" : "no");
    } catch {
      // Without room the choice lasts as long as the page
    }
  }, [ws]);
  const show = useCallback((p: Panel) => {
    if (now.current.simple) {
      if (p === "assistant") return (setChat(true), void reveal("right"));
      setSimple(false);
      revealLater(placeOf(p));
    } else reveal(placeOf(p));
    setOne(p);
    setOpen((o) => ({ ...o, [placeOf(p)]: p }));
  }, [setSimple, reveal, revealLater]);
  const go = useCallback((path: string) => {
    // A place in the JSON is below, and `show` has opened that
    const field = !path.startsWith("@");
    if (now.current.simple) {
      setSimple(false);
      if (field) revealLater("right");
    } else if (field) reveal("right");
    if (field) {
      const entry = entryOf(path);
      ws.desk.select(entry);
      setOpen((o) => ({ ...o, right: "inspector" }));
      // On a phone the lists stay open, unless a field is wanted
      if (path !== entry || !["parts", "model"].includes(oneRef.current)) setOne("inspector");
      if (path === entry) return;
    }
    setGoal((g) => ({ path, n: (g?.n ?? 0) + 1 }));
  }, [ws, setSimple, reveal, revealLater]);
  const oneRef = useRef(one);
  oneRef.current = one;
  const settings = useCallback(() => setDialog("settings"), []);
  const add = useCallback(() => !ws.desk.view.slip && setDialog("add"), [ws]);

  // ---------------------------------------------------------------- where we are

  /** Writes the address. Only a browser has one that a person sees. */
  const mark = useCallback((query: string, o: { replace?: boolean; st?: string } = {}) => {
    if (host.kind !== "web") return;
    const was = (history.state ?? {}) as { idx?: number };
    // The router of the site counts the steps in `idx`
    const state = { ...was, st: o.st, ...(!o.replace && typeof was.idx === "number" && { idx: was.idx + 1 }) };
    now.current.quiet = true;
    history[o.replace ? "replaceState" : "pushState"](state, "", location.pathname + query);
    now.current.quiet = false;
    now.current.place = place();
  }, [host]);
  /** Before another block comes: what is here is kept. */
  const leave = useCallback(() => {
    ws.desk.flush();
    if (ws.desk.view.saving === "failed") tell("There was no room to save your last block. Open its project and save it as a file before you close this page");
  }, [tell, ws]);
  /** Puts a document on a desk of its own and shows it. */
  const put = useCallback((what: Parameters<Desk["open"]>[0], origin: Origin, o: Parameters<Desk["open"]>[2] & { /** Null leaves the address as it is */ query: string | null; file?: OnDisk }) => {
    leave();
    if (o.query !== null) mark(o.query);
    now.current.turn++;
    now.current.packed = null;
    const desk = ws.open(what, origin, o);
    now.current.known = { desk, draft: null };
    // A plain editor starts with the whole scene, not with a part of it
    if (now.current.simple) desk.select(null);
    setChat(false);
    setView("edit");
  }, [leave, mark, setView, ws]);
  useEffect(() => {
    ws.fresh = (desk) => now.current.simple && desk.select(null);
    return () => void (ws.fresh = null);
  }, [ws]);
  const enter = useCallback(async (project: string, { address = true, ...at }: { chat?: string | null; block?: string; /** Writes it as a new step in the history */ address?: boolean } = {}) => {
    leave();
    now.current.turn++;
    const { turn } = now.current;
    const there = await ws.go(project, at);
    if (turn !== now.current.turn) return;
    if (!there) return tell("The block of this project is not here any more");
    const { desk } = ws;
    const { draft } = desk.view;
    now.current.packed = null;
    now.current.known = { desk, draft };
    if (address && (now.current.view !== "edit" || new URLSearchParams(location.search).get("draft") !== draft)) mark(`?draft=${draft}`);
    setView("edit");
  }, [leave, mark, setView, tell, ws]);
  const openNew = useCallback((id: string, query: string | null = `?new=${id}`) => {
    const t = TEMPLATES.find((x) => x.id === id);
    put(t?.doc ?? EMPTY, t ? { kind: "template", name: t.id } : { kind: "empty" }, { trust: true, query });
  }, [put]);
  const openBlock = useCallback(async (id: string, query: string | null = `?block=${id}`): Promise<boolean> => {
    const { turn, view } = now.current;
    try {
      const doc = await host.block(id);
      // Somebody who has gone on in the meantime is not taken back
      if (turn === now.current.turn && view === now.current.view) put(doc, { kind: "block", name: id }, { trust: true, query });
      return true;
    } catch {
      tell(host.blocks.some((b) => b.id === id) ? "This block could not be loaded. Check your connection and try again" : `There is no block "${id.slice(0, 40)}"`);
      return false;
    }
  }, [host, put, tell]);
  const home = useCallback(() => {
    ws.desk.flush();
    if (now.current.view !== "home") mark("");
    setView("home");
  }, [ws, mark, setView]);
  const openLesson = useCallback((id: string) => {
    ws.desk.flush();
    mark(`?lesson=${id}`);
    setDialog(null);
    setLesson(id);
    setView("lesson");
  }, [ws, mark, setView]);
  const start = useCallback((t: Teaching) => {
    now.current.teaching = t;
    setTeaching(t);
    setView("teach");
  }, [setView]);
  const teach = useCallback((items: TeachItem[], from = 0) => {
    const { view } = now.current;
    if (!items.length) return tell("There is no block in this lesson yet. Add one first");
    ws.desk.flush();
    const web = host.kind === "web";
    if (web) mark(view === "home" && items.length === 1 && host.blocks.some((b) => b.id === items[0].id) ? `?teach=${items[0].id}` : location.search + location.hash, { st: "teach" });
    start({ items, start: from, from: view ?? "home", pushed: web });
  }, [ws, host, mark, start, tell]);
  const teachThis = useCallback(() => {
    const v = seen.current.view;
    if (v.state === "held") tell("The last change has a mistake, so the class sees the version before it");
    const doc = v.state === "held" ? v.shown : v.doc;
    if (!Object.keys(doc.nodes ?? {}).length) return tell("The scene is empty. Add a part first");
    teach([{ id: String(doc.id ?? "block"), title: titleOf(doc), doc }]);
  }, [teach, tell]);
  const endTeach = useCallback(() => {
    const t = now.current.teaching;
    if (t?.pushed) return history.back();
    if (!t || t.from === "home") {
      mark("", { replace: true });
      return setView("home");
    }
    setView(t.from);
  }, [mark, setView]);

  /** A file from anywhere is data from a stranger: read, checked, and never put over saved work. Gives the reason when it cannot be opened. */
  const take = useCallback((text: string, name: string, path?: string): string | null => {
    if (/\.stemlesson$/i.test(name) || saysLesson(text)) {
      try {
        const l = readLesson(text);
        lessons.save(l);
        openLesson(l.id);
        return null;
      } catch (e) {
        return why(e);
      }
    }
    if (text.length > LARGEST) return "This file is larger than a block can be, which is 1 MB";
    const { value, slip } = readJson(text);
    if (slip) return `This file cannot be read. There is a mistake in line ${slip.line}, column ${slip.column}. Ask for the file again`;
    if (!isObj(value) || !isObj(value.nodes)) return "This is not a StemBlocks file. Choose a file that you saved in the Studio";
    put(value as unknown as Parameters<Desk["open"]>[0], { kind: "file", name }, { query: "", file: path === undefined ? undefined : { path, name, text: "" } });
    // The file and the desk write the same document in another way, so what is on the desk now counts as saved
    const { desk } = ws;
    if (path !== undefined) ws.setFile(desk, { path, name, text: desk.view.text });
    desk.hold();
    if (desk.view.saving !== "failed") tell(`Opened ${name}`);
    return null;
  }, [ws, lessons, openLesson, put, tell]);
  const choose = useCallback(async () => {
    try {
      const f = await host.files!.open(prefs().folder ?? undefined);
      const bad = f && take(f.text, f.name, f.path);
      if (bad) tell(bad);
    } catch (e) {
      tell(why(e));
    }
  }, [host, take, tell]);
  useEffect(() => host.files?.onOpen((f) => {
    const bad = take(f.text, f.name, f.path);
    if (bad) tell(bad);
  }), [host, take, tell]);
  const save = useCallback(async (as = false) => {
    const desk = seen.current;
    const old = ws.fileOf(desk);
    desk.hold();
    const { text, doc } = desk.view;
    if (!host.files) return tell(desk.view.saving === "failed" ? "The browser could not save this. Use Share to save a file" : "Saved in this browser");
    try {
      const r = await host.files.save(as ? null : (old?.path ?? null), old?.name ?? fileName(doc), text, prefs().folder ?? undefined);
      if (!r) return;
      ws.setFile(desk, { ...r, text });
      tell(`Saved in ${r.name}`);
    } catch (e) {
      tell(why(e));
    }
  }, [ws, host, tell]);
  // A block of a file goes back to it by itself, when the person wants that
  const follows = useSyncExternalStore(watchPrefs, () => prefs().follow);
  useEffect(() => {
    if (!follows || !file || !host.files) return;
    let late: ReturnType<typeof setTimeout> | undefined;
    const write = () => {
      clearTimeout(late);
      if (desk.view.slip || desk.view.text === file.text) return;
      late = setTimeout(() => {
        const { text } = desk.view;
        host.files!.save(file.path, file.name, text).then((r) => r && ws.setFile(desk, { ...r, text }), (e) => tell(why(e)));
      }, 1500);
    };
    write();
    const off = desk.subscribe(write);
    return () => (clearTimeout(late), off());
  }, [follows, file, desk, host, ws, tell]);

  // What the address asks for. Nothing that comes in by a link is saved before it is changed
  const route = useCallback(async (first: boolean) => {
    const at = place();
    if (now.current.quiet || (!first && at === now.current.place)) return;
    now.current.place = at;
    const { desk } = ws;
    now.current.quiet = true;
    desk.flush();
    now.current.quiet = false;
    setDialog(null);
    const q = new URLSearchParams(location.search);
    const [packed, id, mine, fresh, taught, listed] = [fromHash(location.hash), q.get("block"), q.get("draft"), q.get("new"), q.get("teach"), q.get("lesson")];
    const { origin, draft } = desk.view;
    /** The desk has it already, with all that was changed */
    const same = () => {
      if (draft !== null) mark(`?draft=${draft}`, { replace: true });
      setView("edit");
    };
    const lost = (s?: string) => {
      if (s) tell(s);
      mark("", { replace: true });
      setView("home");
    };
    if ((history.state as { st?: string } | null)?.st === "teach" && now.current.teaching && !first) return setView("teach");
    if (packed !== null) {
      if (origin.kind === "link" && now.current.packed === packed) return same();
      try {
        const doc = await unpack(packed);
        if (at !== now.current.place) return;
        put(doc as Parameters<Desk["open"]>[0], { kind: "link" }, { query: null });
        now.current.packed = packed;
      } catch (e) {
        lost(why(e));
      }
    } else if (taught !== null) {
      const e = host.blocks.find((b) => b.id === taught);
      if (!e) return lost(`There is no block "${taught.slice(0, 40)}"`);
      start({ items: [{ id: e.id, title: e.title, doc: () => host.block(e.id) }], start: 0, from: "home", pushed: false });
    } else if (listed !== null) {
      if (!lessons.get(listed)) return lost("This lesson is not in this browser");
      setLesson(listed);
      setView("lesson");
    } else if (id !== null) {
      if (origin.kind === "block" && origin.name === id && now.current.turn) return same();
      if (!(await openBlock(id, null))) lost();
    } else if (mine !== null) {
      if (draft === mine) return same();
      // Another tab may have made it
      ws.projects.adopt();
      const p = ws.projects.of(mine);
      if (p) await enter(p.id, { block: mine, address: false });
      else lost("This block is not saved here any more. Open its file, or choose another block");
    } else if (fresh !== null) {
      if ((origin.kind === "empty" ? fresh === "empty" : origin.kind === "template" && origin.name === fresh) && now.current.turn) return same();
      openNew(fresh, null);
    } else setView("home");
  }, [ws, host, lessons, mark, openBlock, enter, openNew, put, setView, start, tell]);
  useEffect(() => {
    void route(true);
    if (host.kind !== "web") return;
    const again = () => void route(false);
    // A link in the header of the site changes the address without a popstate
    const nav = (window as unknown as { navigation?: EventTarget }).navigation;
    addEventListener("popstate", again);
    addEventListener("hashchange", again);
    nav?.addEventListener("currententrychange", again);
    return () => {
      removeEventListener("popstate", again);
      removeEventListener("hashchange", again);
      nav?.removeEventListener("currententrychange", again);
    };
  }, [host, route]);
  // The address leads back to the work, also after a reload
  useEffect(() => {
    const follow = () => {
      const { known } = now.current;
      const { draft } = desk.view;
      if (known.desk === desk && known.draft === draft) return;
      now.current.known = { desk, draft };
      if (draft !== null && now.current.view === "edit" && !now.current.quiet) mark(`?draft=${draft}`, { replace: true });
    };
    follow();
    return desk.subscribe(follow);
  }, [desk, mark]);
  // The keyboard goes on in the new view. Home finds its own place
  const before = useRef<ViewName | null>(null);
  useEffect(() => {
    if (before.current && before.current !== view && view !== "home" && (document.activeElement === document.body || !document.activeElement)) document.getElementById("main")?.focus({ preventScroll: true });
    before.current = view;
  }, [view]);

  useEffect(() => {
    desk.told = tell;
    return () => void (desk.told = null);
  }, [desk, tell]);
  useEffect(() => {
    const keep = () => void ws.flush();
    const off = host.onClose?.(() => ws.flush());
    addEventListener("pagehide", keep);
    document.addEventListener("visibilitychange", keep);
    return () => {
      off?.();
      void ws.flush();
      removeEventListener("pagehide", keep);
      document.removeEventListener("visibilitychange", keep);
    };
  }, [ws, host]);
  // React mounts twice while developing. Only a page that is really gone ends its worker
  const leaving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(leaving.current);
    return () => void (leaving.current = setTimeout(() => (ws.stop(), engine.close(), helper.close()), 0));
  }, [ws, engine, helper]);
  // Agents in the terminal of the person work also when the assistant is not on the screen
  useEffect(() => ws.connect(host.agents), [ws, host.agents]);
  // The letters of the page are as large as the person wants them, as long as the Studio is open
  const size = useSyncExternalStore(watchPrefs, () => prefs().size);
  useEffect(() => {
    document.documentElement.dataset.size = size;
    return () => void delete document.documentElement.dataset.size;
  }, [size]);

  // The computer keeps the keys. The page needs them before the first question
  useEffect(() => {
    const s = savedSetup(!!host.agents);
    if (host.keys && s) void loadKeys(host.keys, s);
  }, [host]);

  const context = useMemo<Context>(() => ({ host, ws, desk, engine, talk, lessons, stem, view: view ?? "home", home, enter, teach, openLesson, teachThis, simple, setSimple, show, go, goal, add, settings, tell }), [host, ws, desk, engine, talk, lessons, stem, view, home, enter, teach, openLesson, teachThis, simple, setSimple, show, go, goal, add, settings, tell]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || dialog || (view !== "edit" && view !== "home")) return;
      const el = e.target as HTMLElement;
      const writes = !!el.closest?.("input:not([type=checkbox], [type=radio]), textarea, select, [contenteditable=true]");
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const at = desk.view.selected;
      const done = (f: () => void) => (e.preventDefault(), f());
      if (mod && k === "o" && !e.shiftKey && host.files) return done(() => void choose());
      if (!mod && !writes && e.key === "?") return done(() => setDialog("help"));
      if (view !== "edit") return;
      if (mod && !e.altKey && k === "z") return el.closest(".st-composer, .st-setup") ? undefined : done(() => (e.shiftKey ? desk.redo() : desk.undo()));
      if (mod && k === "y") return done(() => desk.redo());
      if (mod && k === "b" && !e.shiftKey && !e.altKey && (simple || big)) return done(() => panes.toggle("right"));
      if (mod && k === "j" && !e.shiftKey && !e.altKey && big) return done(() => panes.toggle("below"));
      if (mod && k === "s") return done(() => void save(e.shiftKey));
      if (e.key === "Escape" && !writes) return el.closest?.('[role="listbox"], [role="menu"], [role="combobox"], .ui-popup') || document.querySelector(".ui-popup:not([hidden])") ? undefined : done(() => desk.select(null));
      // The rest is for the tree and the inspector
      if (simple) return;
      if (mod && k === "i") return done(add);
      if (mod && k === "d" && at) return done(() => duplicate(desk, at));
      if (e.altKey && !mod && /^Digit[1-7]$/.test(e.code)) return done(() => show(PANELS[+e.code[5] - 1][0]));
      if (writes || mod || !at || at === "block") return;
      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) return done(() => step(desk, at, e.key === "ArrowUp" ? -1 : 1));
      if (e.key === "Delete" || e.key === "Backspace") return done(() => tell(remove(desk, at) ?? ""));
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [desk, dialog, view, simple, big, panes, host, add, show, tell, save, choose]);

  const body: Record<Panel, ReactNode> = {
    parts: <Parts />, model: <Model />, inspector: <Inspector />, assistant: <Assistant key={talk.id} />, problems: <Problems />,
    json: <Suspense fallback={<p className="st-quiet">Loading the editor.</p>}><JsonEditor /></Suspense>,
    reader: <div ref={setReader} className="st-slot" />,
  };
  const tabs = (all: Panel[], now: Panel, set: (p: Panel) => void, label: string) => (
    <Tabs className="st-tabs" value={now} onValueChange={(p) => p && set(p as Panel)}>
      <TabsList aria-label={label}>{all.map((p) => <TabsTab key={p} value={p}>{PANELS.find(([x]) => x === p)![1]}{p === "problems" && <Count />}</TabsTab>)}<TabsIndicator /></TabsList>
      {/* The chat goes on while another panel is in front */}
      {all.map((p) => <TabsPanel key={p} value={p} keepMounted={p === "assistant" || p === "reader"}>{body[p]}</TabsPanel>)}
    </Tabs>
  );
  const stage = <Stage onStem={setStem} reader={reader} />;
  const over = (d: Dialog) => ({ open: dialog === d, onOpenChange: (o: boolean) => setDialog(o ? d : null) });
  const wait = <p className="st-quiet" role="status">Loading.</p>;
  const work = simple ? <Simple panes={panes} big={big} stage={stage} slot={setReader} chat={chat} onChat={setChat} /> : big ? (
        <Group name="tools" by="cols" panes={panes} all={flip(places.panel === "left", [
          { id: "left", size: 18, min: 12, grip: "Width of the lists", children: tabs(PLACES.left, open.left, show, "Contents of the block") },
          { id: "middle", size: 54, min: 30, children: <Scene panes={panes} stage={stage} size={38} grip="Size of the panel at the scene">{tabs(PLACES.below, open.below, show, "Text, problems and what readers get")}</Scene> },
          { id: "right", size: 28, min: 20, grip: "Width of the inspector", children: tabs(PLACES.right, open.right, show, "Inspector and assistant") },
        ])} />
      ) : (
        <div className="st-small">{stage}{tabs(PANELS.map(([p]) => p), one, show, "Panels")}</div>
  );
  return (
    <StudioContext value={context}>
      <Pointing on={view === "edit"} id="main" className="st" data-view={view ?? undefined} tabIndex={-1} onDragOver={(e) => view !== "teach" && e.dataTransfer.types.includes("Files") && e.preventDefault()} onDrop={(e) => {
        const f = view === "teach" ? undefined : e.dataTransfer.files[0];
        if (!f || e.defaultPrevented) return;
        e.preventDefault();
        void f.text().then((text) => { const bad = take(text, f.name); if (bad) tell(bad); });
      }}>
        {view === "home" && (
          <Home memory={memory.current} said={note?.s ?? null} onBlock={(id) => void openBlock(id)} onLesson={openLesson} onStarter={openNew} onNew={() => setDialog("new")} onHelp={() => setDialog("help")}
            onFile={() => (host.files ? void choose() : setDialog("file"))} onPaste={() => setDialog("file")} onDescribe={() => (openNew("empty"), show("assistant"))} />
        )}
        {view === "lesson" && lesson !== null && <Suspense fallback={wait}><LessonEditor key={lesson} id={lesson} lessons={lessons} host={host} onTeach={teach} onClose={home} /></Suspense>}
        {view === "teach" && teaching && <Suspense fallback={wait}><Teach items={teaching.items} start={teaching.start} host={host} onClose={endTeach} /></Suspense>}
        {view === "edit" && <Bar panes={panes} sides={simple ? (big ? ["below", "right"] : ["right"]) : big ? ["left", "below", "right"] : []} said={note?.s ?? null} file={file} full={full} onProjects={big ? undefined : () => setDialog("projects")} onHelp={() => setDialog("help")} onShare={() => setDialog("share")} onSave={(as) => void save(as)} onOpen={() => void choose()} />}
        {view === "edit" && (big ? (
          <Group name="projects" by="outer" panes={panes} all={flip(places.projects === "right", [
            { id: "projects", size: 15, min: "12rem", max: 30, grip: "Width of the projects", children: <nav className="st-aside" aria-label="Projects"><ProjectList onNew={() => setDialog("new")} /></nav> },
            { id: "work", min: 40, children: work },
          ])} />
        ) : work)}
        <Window title="Projects" {...over("projects")}><ProjectList onNew={() => setDialog("new")} onOpen={() => setDialog(null)} /></Window>
        <Palette {...over("add")} />
        <NewBlock {...over("new")} onStart={(id) => (setDialog(null), openNew(id))} />
        <OpenFile {...over("file")} take={take} choose={host.files && (() => void choose())} />
        <Share {...over("share")} onSaveFile={() => (host.files ? void save(true) : download(fileName(desk.view.doc), desk.view.text))} />
        <Help {...over("help")} />
        <SettingsWindow {...over("settings")} />
      </Pointing>
    </StudioContext>
  );
}

const flip = <T,>(on: boolean, all: T[]): T[] => (on ? all.reverse() : all);
function Count() {
  const n = useDesk((v) => (v.slip ? 1 : v.issues.length));
  const bad = useDesk((v) => !!v.slip || v.issues.some((i) => i.level === "error"));
  return n ? <span className="st-count" data-bad={bad || undefined}>{n}</span> : null;
}
