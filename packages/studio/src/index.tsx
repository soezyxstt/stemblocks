/** The Studio: one document, and every way to change it. The site and the desktop app give it a host. It runs in a browser only. */
import "@stemblocks/react/styles.css";
import "./styles/studio.css";
import { Resizable, ResizableHandle, ResizablePanel } from "@ui-sdk/react/resizable";
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import type { Stem } from "@stemblocks/core";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { duplicate, remove, step } from "./actions.ts";
import { Talk } from "./ai/talk.ts";
import { Assistant } from "./assistant.tsx";
import { StudioContext, useDesk, useStudio, type Panel, type Studio as Context } from "./context.tsx";
import { Help, Open, Share } from "./dialogs.tsx";
import { Icon } from "./icons.tsx";
import { Inspector } from "./inspector.tsx";
import type { Host } from "./host/host.ts";
import { Desk, titleOf as nameOfDoc } from "./model/desk.ts";
import { Drafts, type Draft } from "./model/drafts.ts";
import { WorkerEngine } from "./model/engine.ts";
import { entryOf, isObj } from "./model/paths.ts";
import { fromHash, unpack } from "./model/share.ts";
import { TEMPLATES } from "./model/templates.ts";
import { Palette } from "./palette.tsx";
import { Problems } from "./problems.tsx";
import { Stage } from "./stage.tsx";
import { Model, Parts } from "./tree.tsx";

const JsonEditor = lazy(() => import("./json-editor.tsx"));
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

function make(host: Host) {
  const drafts = new Drafts(storage());
  const engine = new WorkerEngine(() => new Worker(new URL("./model/worker.ts", import.meta.url), { type: "module" }));
  const desk = new Desk(engine, drafts);
  // The instructions are made of the same skill that other agents get, and load with the first question
  const skill = async () => {
    const [{ readSkill }, text] = await Promise.all([import("./ai/guides.ts"), host.skill()]);
    return readSkill(text);
  };
  const talk = new Talk(desk, engine, skill, { blocks: host.blocks.map(({ id, title }) => ({ id, title })), block: host.block });
  return { drafts, engine, desk, talk };
}

export type { Host } from "./host/host.ts";
export default function Studio({ host }: { host: Host }) {
  const [{ drafts, engine, desk, talk }] = useState(() => make(host));
  const [stem, setStem] = useState<Stem | null>(null);
  const [open, setOpen] = useState({ left: "parts" as Panel, right: "inspector" as Panel, below: "json" as Panel });
  const [one, setOne] = useState<Panel>("parts");
  const [goal, setGoal] = useState<Context["goal"]>(null);
  const [dialog, setDialog] = useState<"open" | "share" | "add" | "help" | null>(null);
  const [note, setNote] = useState<{ s: string; n: number } | null>(null);
  const [reader, setReader] = useState<HTMLElement | null>(null);
  const big = useWide();

  const tell = useCallback((s: string) => setNote((x) => (s ? { s, n: (x?.n ?? 0) + 1 } : x)), []);
  const show = useCallback((p: Panel) => (setOne(p), setOpen((o) => ({ ...o, [placeOf(p)]: p }))), []);
  const go = useCallback((path: string) => {
    if (!path.startsWith("@")) {
      const entry = entryOf(path);
      desk.select(entry);
      setOpen((o) => ({ ...o, right: "inspector" }));
      // On a phone the lists stay open, unless a field is wanted
      if (path !== entry || !["parts", "model"].includes(oneRef.current)) setOne("inspector");
      if (path === entry) return;
    }
    setGoal((g) => ({ path, n: (g?.n ?? 0) + 1 }));
  }, [desk]);
  const oneRef = useRef(one);
  oneRef.current = one;
  const add = useCallback(() => !desk.view.slip && setDialog("add"), [desk]);
  const context = useMemo<Context>(() => ({ host, desk, engine, talk, stem, show, go, goal, add, tell }), [host, desk, engine, talk, stem, show, go, goal, add, tell]);
  const onDraft = useCallback((d: Draft) => desk.open(d.text, { kind: "draft" }, { draft: d.id, rev: d.rev, trust: true }), [desk]);

  // What the address asks for. Nothing that comes in by a link is saved before it is changed
  useEffect(() => {
    const load = async () => {
      const q = new URLSearchParams(location.search);
      const packed = fromHash(location.hash);
      const id = q.get("block");
      const mine = q.get("draft");
      if (packed !== null) {
        try {
          const doc = await unpack(packed);
          desk.open(doc as Parameters<Desk["open"]>[0], { kind: "link" });
        } catch (e) {
          tell((e as Error).message);
          setDialog("open");
        }
      } else if (id !== null) {
        try {
          desk.open(await host.block(id), { kind: "block", name: id }, { trust: true });
        } catch {
          tell(`There is no block "${id.slice(0, 40)}"`);
          setDialog("open");
        }
      } else {
        const d = (mine !== null && drafts.get(mine)) || (mine === null ? drafts.last() : null);
        if (d) onDraft(d);
        else {
          desk.open(TEMPLATES[1].doc, { kind: "template", name: TEMPLATES[1].name }, { trust: true });
          setDialog("open");
        }
      }
    };
    void load();
    const again = () => fromHash(location.hash) !== null && void load();
    addEventListener("hashchange", again);
    return () => removeEventListener("hashchange", again);
  }, [host, desk, drafts, onDraft, tell]);
  // The address leads back to the work, also after a reload
  useEffect(() => {
    let was = desk.view.draft;
    return desk.subscribe(() => {
      const { draft, origin } = desk.view;
      if (draft === was) return;
      was = draft;
      const q = draft !== null ? `?draft=${draft}` : origin.kind === "block" ? `?block=${origin.name}` : "";
      if (draft === null && origin.kind === "link") return;
      history.replaceState(history.state, "", location.pathname + q);
    });
  }, [desk]);
  useEffect(() => {
    desk.told = tell;
    const keep = () => desk.flush();
    addEventListener("pagehide", keep);
    document.addEventListener("visibilitychange", keep);
    return () => {
      desk.told = null;
      desk.flush();
      removeEventListener("pagehide", keep);
      document.removeEventListener("visibilitychange", keep);
    };
  }, [desk, tell]);
  // React mounts twice while developing. Only a page that is really gone ends its worker
  const leaving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(leaving.current);
    return () => void (leaving.current = setTimeout(() => (talk.stop(), engine.close()), 0));
  }, [talk, engine]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || dialog) return;
      const el = e.target as HTMLElement;
      const writes = !!el.closest?.("input:not([type=checkbox], [type=radio]), textarea, select, [contenteditable=true]");
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const at = desk.view.selected;
      const done = (f: () => void) => (e.preventDefault(), f());
      if (mod && !e.altKey && k === "z") return el.closest(".st-ask, .st-setup") ? undefined : done(() => (e.shiftKey ? desk.redo() : desk.undo()));
      if (mod && k === "y") return done(() => desk.redo());
      if (mod && k === "i") return done(add);
      if (mod && k === "d" && at) return done(() => duplicate(desk, at));
      if (mod && k === "s") return done(() => (desk.hold(), tell("Saved in this browser")));
      if (e.altKey && !mod && /^Digit[1-7]$/.test(e.code)) return done(() => show(PANELS[+e.code[5] - 1][0]));
      if (writes || mod) return;
      if (e.key === "?") return done(() => setDialog("help"));
      if (!at || at === "block") return;
      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) return done(() => step(desk, at, e.key === "ArrowUp" ? -1 : 1));
      if (e.key === "Delete" || e.key === "Backspace") return done(() => tell(remove(desk, at) ?? ""));
      if (e.key === "Escape") return el.closest?.('[role="listbox"], [role="menu"], [role="combobox"], .ui-popup') || document.querySelector(".ui-popup:not([hidden])") ? undefined : done(() => desk.select(null));
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [desk, dialog, add, show, tell]);

  const body: Record<Panel, ReactNode> = {
    parts: <Parts />, model: <Model />, inspector: <Inspector />, assistant: <Assistant />, problems: <Problems />,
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
  return (
    <StudioContext value={context}>
      <main id="main" className="st" tabIndex={-1}>
        <Bar note={note} onDialog={setDialog} />
        {big ? (
          <Resizable className="st-cols" autoSaveId="stemblocks-studio:columns">
            <ResizablePanel id="left" defaultSize={18} minSize={12}>{tabs(PLACES.left, open.left, show, "Contents of the block")}</ResizablePanel>
            <ResizableHandle className="st-handle" aria-label="Width of the lists" />
            <ResizablePanel id="middle" defaultSize={54} minSize={30}>
              <Resizable orientation="vertical" className="st-rows" autoSaveId="stemblocks-studio:rows">
                <ResizablePanel id="scene" defaultSize={62} minSize={25}>{stage}</ResizablePanel>
                <ResizableHandle className="st-handle" aria-label="Height of the scene" />
                <ResizablePanel id="below" defaultSize={38} minSize={10}>{tabs(PLACES.below, open.below, show, "Text, problems and what readers get")}</ResizablePanel>
              </Resizable>
            </ResizablePanel>
            <ResizableHandle className="st-handle" aria-label="Width of the inspector" />
            <ResizablePanel id="right" defaultSize={28} minSize={18}>{tabs(PLACES.right, open.right, show, "Inspector and assistant")}</ResizablePanel>
          </Resizable>
        ) : (
          <div className="st-small">{stage}{tabs(PANELS.map(([p]) => p), one, show, "Panels")}</div>
        )}
        <Palette open={dialog === "add"} onOpenChange={(o) => setDialog(o ? "add" : null)} />
        <Open open={dialog === "open"} onOpenChange={(o) => setDialog(o ? "open" : null)} drafts={drafts} onDraft={onDraft} />
        <Share open={dialog === "share"} onOpenChange={(o) => setDialog(o ? "share" : null)} />
        <Help open={dialog === "help"} onOpenChange={(o) => setDialog(o ? "help" : null)} />
      </main>
    </StudioContext>
  );
}

function Count() {
  const n = useDesk((v) => (v.slip ? 1 : v.issues.length));
  const bad = useDesk((v) => !!v.slip || v.issues.some((i) => i.level === "error"));
  return n ? <span className="st-count" data-bad={bad || undefined}>{n}</span> : null;
}

function Bar({ note, onDialog }: { note: { s: string; n: number } | null; onDialog: (d: "open" | "share" | "help") => void }) {
  const v = useDesk();
  const { desk } = useStudio();
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    setSaid(note.s);
    const t = setTimeout(() => setSaid(null), 5000);
    return () => clearTimeout(t);
  }, [note]);
  const { origin } = v;
  const state = v.saving === "failed" ? "The browser could not save this. Export the JSON to keep it"
    : v.forked && v.saving === "saved" ? "Saved as a copy, because another tab changed this block"
    : v.saving === "saved" ? "Saved in this browser" : v.saving === "soon" ? "Saving"
    : origin.kind === "link" ? "From a link. It is saved when you change it" : origin.kind === "block" ? "Your copy of this block. It is saved when you change it" : "It is saved when you change it";
  const title = isObj(v.doc) ? nameOfDoc(v.doc) : "";
  return (
    <div className="st-bar">
      <h1 title={title}>{title}</h1>
      <button type="button" className="st-button" onClick={() => onDialog("open")}>Open</button>
      <span className="st-pair" data-pulse={v.motion ? `${v.motion.kind}-${v.motion.n % 2}` : undefined}>
        <button type="button" className="st-tool" disabled={v.undo === null} aria-label={v.undo === null ? "Undo" : `Undo: ${v.undo}`} title={v.undo === null ? "Nothing to undo" : `Undo: ${v.undo}`} onClick={() => desk.undo()}><Icon name="undo" /></button>
        <button type="button" className="st-tool" disabled={v.redo === null} aria-label={v.redo === null ? "Do again" : `Do again: ${v.redo}`} title={v.redo === null ? "Nothing to do again" : `Do again: ${v.redo}`} onClick={() => desk.redo()}><Icon name="redo" /></button>
      </span>
      <p className="st-state" role="status" data-bad={v.saving === "failed" || undefined}><span key={said ?? state}>{said ?? state}</span></p>
      <button type="button" className="st-tool st-help" aria-label="Keys" title="Keys" onClick={() => onDialog("help")}>?</button>
      <button type="button" className="st-button st-main" onClick={() => onDialog("share")}>Share</button>
    </div>
  );
}
