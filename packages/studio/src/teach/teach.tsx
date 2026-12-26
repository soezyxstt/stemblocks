/** The model on a projector in front of a class. One step at a time, in large letters, and driven by a clicker or by keys. */
import "../styles/teach.css";
import type { Stem, StemDoc } from "@stemblocks/core";
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Host } from "../host/host.ts";
import { Icon } from "../icons.tsx";
import { prefs, ROOM } from "../model/prefs.ts";
import { hiddenUi } from "../model/simple.ts";
import { useCalm } from "../ui/hooks.tsx";
import { ThemeSwitch, useTheme } from "../ui/theme.tsx";
import { InkBook, INKS } from "./ink.ts";
import { Live, type Turn } from "./live.tsx";
import { Ink, Laser, type Tool } from "./pen.tsx";
import { atEnd, first, last, LAST, next, previous, settle, start as startAt, stepsOf, type Place } from "./steps.ts";
import { useFullscreen, useWake } from "./window.ts";

export type TeachItem = { id: string; title: string; doc: StemDoc | (() => Promise<StemDoc>); note?: string };
type Loaded = { doc: StemDoc } | "bad";
/** How long the bar stays after the last movement, in milliseconds */
const REST = 3500;
const KEYS: [string, string][] = [
  ["→  Page Down", "The answer to a question, then the next step"], ["←  Page Up", "Previous step"], ["Home  End", "First and last step"], ["↑  ↓", "Move the words up or down"], ["Space", "Play or pause"], ["1 to 9", "Choose an answer"], ["A", "Show the answer"], ["C", "Controls"], ["G", "Charts"], ["R", "Repeat this step"],
  ["P", "Pen"], ["E", "Clear the drawing"], ["L", "Pointer"], ["N", "Your notes"], ["B  .  W", "Black or white screen"], ["F", "Full screen"], ["?", "This list"], ["Escape", "Close what is open, then the pen, then full screen, then teaching"],
];

export function Teach({ items, start, host, onClose }: { items: TeachItem[]; start?: number; host: Host; onClose: (at: number) => void }): ReactNode {
  const theme = useTheme();
  const calm = useCalm();
  const root = useRef<HTMLDivElement>(null);
  const [docs, setDocs] = useState<Readonly<Record<number, Loaded>>>({});
  const counts = useMemo(() => items.map((_, i) => (docs[i] === undefined ? null : docs[i] === "bad" ? 1 : stepsOf(docs[i].doc).length)), [items, docs]);
  const [asked, setAt] = useState<Place>(() => startAt(start, items.map(() => null)));
  const at = settle(asked, counts);
  const end = atEnd(at, counts);
  const item = end ? undefined : items[at.item];
  const loaded = docs[at.item];
  const step = Math.max(0, at.step);

  const [stem, setStem] = useState<Stem | null>(null);
  const [controls, setControls] = useState<Turn>("auto");
  const [plots, setPlots] = useState<Turn>("auto");
  const [legend, setLegend] = useState(false);
  const [notes, setNotes] = useState(false);
  const [blank, setBlank] = useState<"black" | "white" | null>(null);
  const [keys, setKeys] = useState(false);
  const [tools, setTools] = useState(false);
  const [held, setTool] = useState<Tool | null>(null);
  // Nothing to draw on at the end or while a model loads
  const tool = stem ? held : null;
  const [ink, setInk] = useState(() => prefs().ink);
  const [laser, setLaser] = useState(false);
  const [player, setPlayer] = useState<HTMLElement | null>(null);
  const [views, setViews] = useState<HTMLElement | null>(null);
  const [book] = useState(() => new InkBook());
  const screen = useFullscreen(host);
  const { set: fill } = screen;
  // A browser allows it only right after a click. Otherwise the button in the bar is still there
  useEffect(() => {
    if (prefs().full) fill(true);
  }, [fill]);
  useWake();

  // ---------------------------------------------------------------- the models
  const coming = useRef(new Set<number>());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const load = useCallback((i: number) => {
    const own = items[i];
    if (!own || coming.current.has(i)) return;
    coming.current.add(i);
    const keep = (x: Loaded) => alive.current && setDocs((all) => ({ ...all, [i]: x }));
    const read = async () => {
      const doc = typeof own.doc === "function" ? await own.doc() : own.doc;
      stepsOf(doc);
      return { doc };
    };
    read().then(keep, () => keep("bad"));
  }, [items]);
  // The present one first, then the next one, so that a change is quick
  useEffect(() => load(at.item), [load, at.item]);
  useEffect(() => {
    if (loaded !== undefined) load(at.item + 1);
  }, [load, loaded, at.item]);
  const again = () => {
    coming.current.delete(at.item);
    setDocs(({ [at.item]: _, ...rest }) => rest);
    load(at.item);
  };
  const broken = useCallback(() => setDocs((all) => (all[at.item] === "bad" ? all : { ...all, [at.item]: "bad" })), [at.item]);

  const go = (to: Place) => {
    setAt(to);
    if (to.item === at.item && to.step === at.step) return;
    setControls("auto");
    setPlots("auto");
  };
  // A place that was only asked for is now known
  useEffect(() => {
    if (asked.step === LAST && at.step !== LAST) setAt(at);
  });
  const close = () => {
    screen.leave();
    onClose(Math.min(at.item, Math.max(0, items.length - 1)));
  };

  // ---------------------------------------------------------------- the bar
  const [rest, setRest] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  busy.current = tools || keys || tool !== null;
  const wake = useRef(() => {});
  useEffect(() => {
    let late: ReturnType<typeof setTimeout> | undefined;
    const sleep = () => {
      const b = bar.current;
      if (busy.current || (b && (b.contains(document.activeElement) || b.matches(":hover")))) late = setTimeout(sleep, 1000);
      else setRest(true);
    };
    const on = () => {
      setRest(false);
      clearTimeout(late);
      late = setTimeout(sleep, REST);
    };
    wake.current = on;
    let was = "";
    // A browser also sends a move when only the page has changed under the pointer
    const moved = (e: PointerEvent) => {
      const now = `${e.screenX} ${e.screenY}`;
      if (now !== was) on();
      was = now;
    };
    on();
    addEventListener("pointermove", moved);
    addEventListener("pointerdown", on, true);
    addEventListener("focusin", on);
    return () => {
      clearTimeout(late);
      removeEventListener("pointermove", moved);
      removeEventListener("pointerdown", on, true);
      removeEventListener("focusin", on);
    };
  }, []);
  // The inks are in the bar, also when the pen was taken with a key
  useEffect(() => {
    if (tool) wake.current();
  }, [tool]);
  // After a click the keys belong to teaching again. A clicker would otherwise move the last slider that was touched
  useEffect(() => {
    const back = () => {
      const el = document.activeElement as HTMLElement | null;
      // A list that opens takes the focus for itself, and keeps it while it is open
      if (!el || !root.current?.contains(el) || busyWith(el) || !el.closest("button, input, [role]") || el.matches("[aria-haspopup]") || el.closest('[role="dialog"]')) return;
      setTimeout(() => document.activeElement === el && root.current?.focus({ preventScroll: true }));
    };
    addEventListener("pointerup", back);
    return () => removeEventListener("pointerup", back);
  }, []);
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null;
    root.current?.focus({ preventScroll: true });
    // Everything in the page is sized by its root, so the whole view grows with the window
    const page = document.documentElement;
    page.dataset.teach = "";
    page.style.setProperty("--teach-size", String(ROOM[prefs().room]));
    return () => {
      delete page.dataset.teach;
      page.style.removeProperty("--teach-size");
      if (was?.isConnected) was.focus({ preventScroll: true });
    };
  }, []);

  const off = useMemo(() => (loaded && loaded !== "bad" ? hiddenUi(loaded.doc) : null), [loaded]);
  // ---------------------------------------------------------------- keys
  const waits = useStemState(stem, () => !!stem?.asking);
  const page = `${at.item}/${step}`;
  const reset = () => {
    if (!stem) return;
    const { beat } = stem.snap;
    if (beat === null) stem.reset();
    else stem.goto(beat);
  };
  const answer = () => stem?.asking && stem.answer((stem.ready && stem.snap.draft) || "skipped");
  /** A question gives its answer first. Without this the class would never see it when only Next is pressed */
  const forward = () => (stem?.asking ? answer() : go(next(at, counts)));
  const toggle = (t: Turn, shown: boolean): Turn => (t === "auto" ? !shown : !t);
  const body = useRef({ controls: false, plots: false });
  const escape = () => {
    if (blank) return setBlank(null);
    if (stem?.snap.selected) return stem.select(null);
    if (controls === true || plots === true || notes || legend) {
      setControls("auto");
      setPlots("auto");
      setNotes(false);
      return setLegend(false);
    }
    if (tool || laser) {
      setTool(null);
      return setLaser(false);
    }
    if (screen.on) return screen.set(false);
    close();
  };
  const press = useRef((_: KeyboardEvent) => {});
  press.current = (e) => {
    const el = e.target as HTMLElement;
    // A window or a list that is open has the keys for itself
    if (keys || tools || e.altKey || e.ctrlKey || e.metaKey) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const done = (f: () => unknown) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      f();
    };
    if (k === "Escape") return done(() => (busyWith(el) ? root.current?.focus() : escape()));
    // A clicker sends only these two, so they work wherever the cursor was left
    const clicker = k === "PageDown" || k === "PageUp";
    if (busyWith(el)) {
      // The field reads its number first
      if (k === "Enter") setTimeout(() => root.current?.focus({ preventScroll: true }));
      if (!clicker) return;
      root.current?.focus({ preventScroll: true });
    }
    const next_ = ["ArrowRight", "PageDown"].includes(k);
    const back = ["ArrowLeft", "PageUp"].includes(k);
    if (blank && (next_ || back || k === " " || k === "b" || k === "." || k === "w")) return done(() => setBlank(k === "b" && blank === "white" ? "black" : k === "w" && blank === "black" ? "white" : null));
    if (next_ || back || k === " " || k === "Home" || k === "End") {
      if (!clicker && (e.shiftKey || el.closest?.('[role="slider"], [role="radio"], input'))) return;
      if (k === " ") return el.closest?.("button, a") ? undefined : done(() => !waits && stem?.duration && stem.toggle());
      return done(() => next_ ? forward() : go(back ? previous(at, counts) : k === "Home" ? first() : last(counts)));
    }
    if (k === "ArrowUp" || k === "ArrowDown") {
      if (e.shiftKey || el.closest?.('[role="slider"], [role="radio"], input')) return;
      const side = root.current?.querySelector(".st-teach-side");
      return side && done(() => side.scrollBy({ top: (k === "ArrowUp" ? -0.4 : 0.4) * side.clientHeight, behavior: calm ? "auto" : "smooth" }));
    }
    if (/^[1-9]$/.test(k)) return stem?.beats[step]?.ask?.options?.[+k - 1] ? done(() => stem.answer(+k - 1)) : undefined;
    const keyed: Record<string, (() => unknown) | undefined> = {
      f: () => screen.set(!screen.on),
      // Many clickers send this for "start the show"
      F5: () => screen.set(true),
      b: () => setBlank("black"), ".": () => setBlank("black"), w: () => setBlank("white"),
      p: () => (setLaser(false), setTool(tool ? null : "pen")),
      l: () => (setTool(null), setLaser(!laser)),
      e: () => book.clear(page),
      c: () => !waits && setControls((t) => toggle(t, body.current.controls)),
      g: () => !waits && !off?.has("plots") && setPlots((t) => toggle(t, body.current.plots)),
      n: () => setNotes(!notes), a: answer, r: reset, "?": () => setKeys(true),
    };
    const f = Object.hasOwn(keyed, k) ? keyed[k] : undefined;
    if (f) done(f);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => press.current(e);
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, []);

  const params = loaded && loaded !== "bad" ? loaded.doc.params : undefined;
  const drawn = useSyncExternalStore(book.subscribe, () => book.strokes(page).length > 0);
  const pick = (f: () => void) => () => {
    setTools(false);
    f();
  };
  return (
    <div ref={root} className="st-teach" role="region" aria-label="Teaching" tabIndex={-1} data-rest={rest || undefined} data-laser={laser || undefined}>
      {end ? (
        <div className="st-teach-end">
          <h2>That was the last step.</h2>
          <div>
            <button type="button" className="st-button" onClick={() => go(previous(at, counts))}>Go back</button>
            <button type="button" className="st-button" onClick={() => go(first())}>Start again</button>
            <button type="button" className="st-button st-main" onClick={close}>Close</button>
          </div>
        </div>
      ) : loaded === undefined ? (
        <div className="st-teach-end" role="status"><p>Loading {item?.title}</p></div>
      ) : loaded === "bad" ? (
        <div className="st-teach-end" role="alert">
          <h2>{item?.title || "This block"} could not be shown.</h2>
          <p>Try again, or go on with what comes next.</p>
          <div>
            <button type="button" className="st-button" onClick={again}>Try again</button>
            <button type="button" className="st-button st-main" onClick={() => go(next(at, counts))}>Next</button>
          </div>
        </div>
      ) : (
        <Live key={at.item} doc={loaded.doc} step={step} theme={theme} controls={controls} plots={plots} legend={legend} shown={body} player={player} views={views} onStem={setStem} onBroken={broken}>
          <Ink book={book} page={page} tool={tool} ink={ink} theme={theme} />
        </Live>
      )}
      {notes && (
        <div className="st-teach-notes" role="note" aria-label="Your notes">
          <p>{item?.note || "There is no note for this block."}</p>
          <small>If the projector shows your screen, the class sees this too.</small>
        </div>
      )}
      <div ref={bar} className="st-teach-bar" role="toolbar" aria-label="Teaching">
        <span className="st-pair">
          <button type="button" className="st-tool" aria-label="Previous step" title="Previous step" disabled={at.item === 0 && step === 0} onClick={() => go(previous(at, counts))}><Go back /></button>
          <button type="button" className="st-tool" aria-label={waits ? "Show the answer" : "Next step"} title={waits ? "Show the answer" : "Next step"} disabled={end} onClick={forward}><Go /></button>
        </span>
        {!end && loaded !== "bad" && <span className="st-teach-count" role="status">Step {step + 1} of {counts[at.item] ?? "…"}</span>}
        {tool ? (
          <div className="st-teach-pen" role="group" aria-label="Pen">
            {INKS.map((x, i) => <button key={x.name} type="button" className="st-tool" aria-label={x.name} title={x.name} aria-pressed={tool === "pen" && ink === i} onClick={() => (setTool("pen"), setInk(i))}><i style={{ background: x[theme] }} /></button>)}
            <button type="button" className="st-button" aria-pressed={tool === "rubber"} onClick={() => setTool("rubber")}>Rubber</button>
            <Undo book={book} page={page} />
            <button type="button" className="st-button" disabled={!drawn} onClick={() => book.clear(page)}>Clear</button>
            <button type="button" className="st-button" onClick={() => setTool(null)}>Put the pen away</button>
          </div>
        ) : (
          <>
            <div className="st-teach-title" title={item?.title}><span>{item?.title}</span>{items.length > 1 && !end && <small>{at.item + 1} of {items.length}</small>}</div>
            {/* Play would give the answer away, so it waits with the class */}
            <div ref={setPlayer} className="st-teach-player" inert={waits} data-waits={waits || undefined} />
            {stem && (
              <>
                <button type="button" className="st-button" onClick={reset}>Repeat step</button>
                {params && Object.values(params).some((p) => !p.hidden) && <button type="button" className="st-button" disabled={waits} onClick={() => setControls((t) => toggle(t, body.current.controls))}>Controls</button>}
                {!off?.has("plots") && Object.keys(stem.block.doc.plots ?? {}).length > 0 && <button type="button" className="st-button" disabled={waits} onClick={() => setPlots((t) => toggle(t, body.current.plots))}>Charts</button>}
              </>
            )}
          </>
        )}
        <Popover open={tools} onOpenChange={setTools}>
          <PopoverTrigger className="st-button">Tools</PopoverTrigger>
          <PopoverContent className="st-teach-tools" side="top" align="end" sideOffset={8}>
            <PopoverTitle className="said">Tools</PopoverTitle>
            {!end && loaded && loaded !== "bad" && <Row k="P" on={!!tool} onClick={pick(() => (setLaser(false), setTool(tool ? null : "pen")))}>Pen</Row>}
            <Row k="L" on={laser} onClick={pick(() => (setTool(null), setLaser(!laser)))}>Pointer</Row>
            {stem && !off?.has("legend") && stem.block.legend.length > 0 && <Row on={legend} onClick={pick(() => setLegend(!legend))}>What the colours mean</Row>}
            <Row k="N" on={notes} onClick={pick(() => setNotes(!notes))}>Your notes</Row>
            <Row k="B" onClick={pick(() => setBlank("black"))}>Black screen</Row>
            <Row k="W" onClick={pick(() => setBlank("white"))}>White screen</Row>
            <Row k="?" onClick={pick(() => setKeys(true))}>Keyboard keys</Row>
            <div className="st-teach-look"><span>Light or dark</span><ThemeSwitch /></div>
            <div ref={setViews} className="st-teach-views" />
          </PopoverContent>
        </Popover>
        <button type="button" className="st-tool" aria-label={screen.on ? "Leave full screen" : "Full screen"} title={screen.on ? "Leave full screen" : "Full screen"} onClick={() => screen.set(!screen.on)}><Whole on={screen.on} /></button>
        <button type="button" className="st-tool" aria-label="Close teaching" title="Close teaching" onClick={close}><Icon name="cross" /></button>
      </div>
      {laser && <Laser theme={theme} calm={calm} />}
      {blank && <div className="st-teach-blank" data-of={blank} onClick={() => setBlank(null)}><p className="said" role="status">The screen is {blank}. Press {blank === "black" ? "B" : "W"} to go back.</p></div>}
      <Dialog open={keys} onOpenChange={setKeys}>
        <DialogBackdrop className="shade st-teach-shade" />
        <DialogContent className="st-window st-teach-window">
          <header><DialogTitle>Keys</DialogTitle><DialogClose className="st-tool" aria-label="Close"><Icon name="cross" /></DialogClose></header>
          <dl className="st-keys">{KEYS.map(([k, s]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{s}</dd></div>)}</dl>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** A field that somebody writes in. */
const busyWith = (el: Element | null): boolean => !!el?.closest?.('input:not([type="range"], [type="checkbox"], [type="radio"]), textarea, select, [contenteditable="true"]');
function useStemState<T>(stem: Stem | null, pick: () => T): T {
  return useSyncExternalStore(stem?.subscribe ?? never, pick);
}
const never = () => () => {};

function Row({ k, on, onClick, children }: { k?: string; on?: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" aria-pressed={on} onClick={onClick}><span>{children}</span>{on && <Icon name="tick" />}{k && <kbd aria-hidden="true">{k}</kbd>}</button>;
}
function Undo({ book, page }: { book: InkBook; page: string }) {
  const can = useSyncExternalStore(book.subscribe, () => book.canUndo(page));
  return <button type="button" className="st-button" disabled={!can} onClick={() => book.undo(page)}>Undo</button>;
}
const line = { className: "st-icon", viewBox: "0 0 16 16", "aria-hidden": true, fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const Go = ({ back }: { back?: boolean }) => <svg {...line}><path d={back ? "M10 3 5 8l5 5" : "m6 3 5 5-5 5"} /></svg>;
const Whole = ({ on }: { on: boolean }) => <svg {...line}><path d={on ? "M6 2.5V6H2.5M10 2.5V6h3.5M6 13.5V10H2.5M10 13.5V10h3.5" : "M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"} /></svg>;
