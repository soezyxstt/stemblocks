/** A lesson as a list: models in their order, each with a title and a note for the teacher. */
import "../styles/lessons.css";
import { dark, light, Stem } from "@stemblocks/core";
import { toSvg } from "@stemblocks/core/svg";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { Host } from "../host/host.ts";
import { Icon } from "../icons.tsx";
import { ago } from "../dialogs.tsx";
import { compileBlock, tooLarge, type StemDoc } from "../model/core.ts";
import { Drafts, type Draft } from "../model/drafts.ts";
import { clean, fileOf, itemsOf, MOST, newKey, writeLesson, type Lesson, type LessonItem, type Lessons } from "../model/lesson.ts";
import { isObj } from "../model/paths.ts";
import { useTheme } from "../ui/theme.tsx";
import type { TeachItem } from "./teach.tsx";

const storage = () => {
  try {
    return localStorage;
  } catch {
    return null;
  }
};
const moved = <T,>(list: readonly T[], from: number, to: number): T[] => {
  const out = [...list];
  out.splice(to, 0, ...out.splice(from, 1));
  return out;
};

export function LessonEditor({ id, lessons, host, onTeach, onClose }: { id: string; lessons: Lessons; host: Host; onTeach: (items: TeachItem[], start: number) => void; onClose: () => void }): ReactNode {
  const [lesson, setLesson] = useState<Lesson | null>(() => lessons.get(id));
  const [said, say] = useState("");
  const [bad, setBad] = useState(false);
  const [gone, setGone] = useState<{ item: LessonItem; at: number } | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const goal = useRef<string | null>(null);

  // ---------------------------------------------------------------- keeping it
  const latest = useRef(lesson);
  /** Changes that wait to be saved. They are made again on what another tab has saved, so that both stay */
  const waiting = useRef<((l: Lesson) => Lesson)[]>([]);
  const late = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flush = useCallback(() => {
    if (late.current === undefined) return;
    clearTimeout(late.current);
    late.current = undefined;
    // Only on what the browser has. What this page holds has the changes already
    const now = lessons.stored(id);
    if (now) setLesson((latest.current = clean(waiting.current.reduce<Lesson>((l, f) => f(l), now))));
    if (!latest.current) return;
    const kept = lessons.save(latest.current);
    // Without room they wait on, and are made again with the next try
    if (kept) waiting.current = [];
    setBad(!kept);
    const app = host.kind === "desktop";
    say(kept ? (app ? "Saved in the app" : "Saved in this browser") : `${app ? "There is no room to keep this lesson" : "The browser could not save this lesson"}. Save it to a file to keep it`);
  }, [id, lessons, host]);
  const change = (f: (l: Lesson) => Lesson) => {
    if (!latest.current) return;
    latest.current = f(latest.current);
    waiting.current.push(f);
    setLesson(latest.current);
    clearTimeout(late.current);
    late.current = setTimeout(flush, 400);
  };
  useEffect(() => {
    const own = lessons.get(id);
    latest.current = own;
    waiting.current = own && lessons.isHeld(id) ? [() => own] : [];
    setLesson(own);
    setGone(null);
    // What another tab has changed comes in, unless something here still waits to be saved
    const off = lessons.subscribe(() => {
      if (late.current !== undefined) return;
      latest.current = lessons.get(id);
      setLesson(latest.current);
    });
    addEventListener("pagehide", flush);
    return () => {
      off();
      removeEventListener("pagehide", flush);
      flush();
    };
  }, [id, lessons, flush]);

  const items = lesson?.items ?? [];
  const put = (f: (list: LessonItem[]) => LessonItem[]) => change((l) => ({ ...l, items: f(l.items) }));
  const set = (key: string, part: { title?: string; note?: string }) => put((all) => all.map((x) => (x.key === key ? { ...x, ...part } : x)));
  /** A button that has moved, or that has gone, gives the focus on. */
  const focusNext = (selector: string) => void (goal.current = selector);
  useLayoutEffect(() => {
    if (goal.current === null) return;
    const el = list.current?.querySelector<HTMLElement>(goal.current);
    goal.current = null;
    el?.focus({ preventScroll: true });
    el?.closest("li")?.scrollIntoView({ block: "nearest" });
  });
  const move = (from: number, to: number, focus?: string) => {
    if (to < 0 || to >= items.length || from === to) return;
    const { key, title } = items[from];
    put((all) => {
      const at = all.findIndex((x) => x.key === key);
      return at < 0 ? all : moved(all, at, Math.min(to, all.length - 1));
    });
    setGone(null);
    // At an end one of the two buttons rests, so the other one takes the focus
    if (focus) focusNext(`[data-key="${key}"] [data-do="${to === 0 ? "down" : to === items.length - 1 ? "up" : focus}"]`);
    say(`${title} is now number ${to + 1} of ${items.length}`);
  };
  const add = (x: { title: string } & ({ block: string } | { doc: StemDoc })) => {
    if (items.length >= MOST.items) return say(`A lesson can have ${MOST.items} blocks`);
    const key = newKey();
    put((all) => (all.length >= MOST.items ? all : [...all, { ...x, key, title: x.title.slice(0, MOST.title) } as LessonItem]));
    setGone(null);
    say(`${x.title} is now number ${items.length + 1}`);
    requestAnimationFrame(() => list.current?.lastElementChild?.scrollIntoView({ block: "nearest" }));
  };
  const remove = (at: number) => {
    const item = items[at];
    setGone({ item, at });
    put((all) => all.filter((x) => x.key !== item.key));
    focusNext("[data-do=undo]");
  };
  const undo = () => {
    if (!gone) return;
    put((all) => (all.length >= MOST.items ? all : all.toSpliced(gone.at, 0, gone.item)));
    setGone(null);
    focusNext(`[data-key="${gone.item.key}"] [data-do=remove]`);
  };
  const teach = (start: number) => {
    flush();
    if (latest.current) onTeach(itemsOf(latest.current, host), start);
  };
  const save = async () => {
    flush();
    if (!latest.current) return;
    const text = writeLesson(latest.current);
    const name = fileOf(latest.current);
    if (text.length > MOST.file) return say("This lesson is too large for a file, which can have 8 MB. Remove one of your own blocks and try again");
    if (host.files) {
      try {
        const r = await host.files.save(null, name, text);
        if (r) say(`Saved as ${r.name}`);
      } catch (e) {
        say(e instanceof Error ? e.message : String(e));
      }
      return;
    }
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say(`Saved as ${name}`);
  };

  // ---------------------------------------------------------------- moving by hand
  const [drag, setDrag] = useState<{ from: number; to: number; y: number } | null>(null);
  const hold = useRef<{ y: number; scroll: number; mids: number[] } | null>(null);
  const grab = (e: PointerEvent<HTMLElement>, from: number) => {
    if (e.button !== 0 || items.length < 2) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const box = scroller();
    hold.current = { y: e.clientY, scroll: box?.scrollTop ?? 0, mids: rows().map((r) => r.getBoundingClientRect()).map((r) => r.top + r.height / 2) };
    setGone(null);
    setDrag({ from, to: from, y: 0 });
  };
  const rows = () => [...(list.current?.querySelectorAll<HTMLElement>(":scope > [data-key]") ?? [])];
  const scroller = () => list.current?.closest<HTMLElement>(".st-lesson-list");
  const pull = (e: PointerEvent<HTMLElement>) => {
    const h = hold.current;
    if (!h || !drag) return;
    const box = scroller();
    if (box) {
      const r = box.getBoundingClientRect();
      if (e.clientY < r.top + 48) box.scrollTop -= 12;
      else if (e.clientY > r.bottom - 48) box.scrollTop += 12;
    }
    const y = e.clientY - h.y + (box?.scrollTop ?? 0) - h.scroll;
    const at = h.mids[drag.from] + y;
    setDrag({ from: drag.from, y, to: h.mids.filter((m, i) => i !== drag.from && m < at).length });
  };
  const drop = (e: PointerEvent<HTMLElement>) => {
    if (!hold.current || !drag) return;
    hold.current = null;
    setDrag(null);
    if (e.type === "pointerup") move(drag.from, drag.to);
  };
  const stop = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !drag) return;
    e.stopPropagation();
    hold.current = null;
    setDrag(null);
  };

  if (!lesson) return (
    <section className="st-lesson" aria-label="Lesson">
      <div className="st-lesson-none"><p>This lesson is not here any more.</p><button type="button" className="st-button" onClick={onClose}>Close</button></div>
    </section>
  );
  const undone = gone && (
    <li key="gone" className="st-lesson-gone"><span>{gone.item.title || "The block"} was removed.</span><button type="button" className="st-button" data-do="undo" onClick={undo}>Undo</button></li>
  );
  return (
    <section className="st-lesson" aria-label="Lesson" onKeyDown={stop}>
      <header className="st-lesson-bar">
        <button type="button" className="st-tool" aria-label="Close the lesson" title="Close" onClick={onClose}><Icon name="cross" /></button>
        <input className="st-lesson-name" aria-label="Title of the lesson" placeholder="Title of the lesson" maxLength={MOST.title} value={lesson.title} onChange={(e) => change((l) => ({ ...l, title: e.target.value }))} />
        <p className="st-note" role="status" data-bad={bad || undefined}>{said}</p>
        <button type="button" className="st-button" onClick={() => void save()}>Save to a file</button>
        <button type="button" className="st-button st-main" disabled={!items.length} onClick={() => teach(0)}>Teach</button>
      </header>
      <div className="st-lesson-cols">
        <div className="st-lesson-list">
          {!items.length && !gone && (
            <div className="st-lesson-none">
              <h2>Start with one block</h2>
              <p>Choose a block from the list. Add more in the order in which you want to show them. Then press Teach.</p>
            </div>
          )}
          <ol ref={list} data-drag={drag ? "" : undefined}>
            {items.map((x, i) => [
              gone?.at === i && undone,
              <li key={x.key} data-key={x.key} data-held={drag?.from === i || undefined} data-drop={drag && drag.to !== drag.from && drag.to === i ? (drag.to < drag.from ? "before" : "after") : undefined} style={drag?.from === i ? { translate: `0 ${drag.y}px` } : undefined}>
                <span className="st-lesson-grip" title="Drag to move" aria-hidden="true" onPointerDown={(e) => grab(e, i)} onPointerMove={pull} onPointerUp={drop} onPointerCancel={drop}><i /><b>{i + 1}</b></span>
                {"block" in x ? <Still id={x.block} host={host} /> : <Copied doc={x.doc} />}
                <div className="st-lesson-words">
                  <input aria-label={`Title of block ${i + 1}`} placeholder="Title" maxLength={MOST.title} value={x.title} onChange={(e) => set(x.key, { title: e.target.value })} />
                  <textarea aria-label={`Your note for block ${i + 1}`} aria-describedby="st-lesson-mirror" placeholder="Your note" rows={2} maxLength={MOST.note} value={x.note ?? ""} onChange={(e) => set(x.key, { note: e.target.value })} />
                  {!("block" in x) && <small>A copy of your block</small>}
                </div>
                <div className="st-lesson-do">
                  <button type="button" className="st-tool" data-do="up" disabled={i === 0} aria-label={`Move ${x.title} up`} title="Move up" onClick={() => move(i, i - 1, "up")}><Icon name="up" /></button>
                  <button type="button" className="st-tool" data-do="down" disabled={i === items.length - 1} aria-label={`Move ${x.title} down`} title="Move down" onClick={() => move(i, i + 1, "down")}><Icon name="down" /></button>
                  <button type="button" className="st-tool" data-do="remove" aria-label={`Remove ${x.title}`} title="Remove" onClick={() => remove(i)}><Icon name="bin" /></button>
                  <button type="button" className="st-swap" aria-label={`Teach from ${x.title}`} onClick={() => teach(i)}>Teach from here</button>
                </div>
              </li>,
            ])}
            {gone && gone.at >= items.length && undone}
          </ol>
          {items.length > 0 && <p id="st-lesson-mirror" className="st-note">Notes stay hidden while you teach. Press N to see them. If the projector shows your screen, the class sees them too.</p>}
        </div>
        <Shelf host={host} items={items} onAdd={add} onSay={say} />
      </div>
    </section>
  );
}

function Still({ id, host }: { id: string; host: Host }) {
  const theme = useTheme();
  const src = host.still(id, theme);
  const [bad, setBad] = useState("");
  // Not every model has a picture. An empty place is calmer than a broken one
  return bad === src ? <span className="st-lesson-art" /> : <img className="st-lesson-art" src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBad(src)} />;
}
const drawn = new WeakMap<StemDoc, Partial<Record<"light" | "dark", string>>>();
/** The picture of a copy is drawn once, after the page has come. */
function Copied({ doc }: { doc: StemDoc }) {
  const theme = useTheme();
  const [src, setSrc] = useState(() => drawn.get(doc)?.[theme] ?? "");
  useEffect(() => {
    const t = setTimeout(() => {
      const own = drawn.get(doc) ?? {};
      drawn.set(doc, own);
      if (own[theme] === undefined) {
        try {
          const s = new Stem(doc, { calm: true });
          s.sim.at(s.t);
          own[theme] = `data:image/svg+xml,${encodeURIComponent(toSvg(s.items(true), s.camera(), { env: s.env, width: 240, theme: theme === "dark" ? dark : light }))}`;
        } catch {
          own[theme] = "";
        }
      }
      setSrc(own[theme]!);
    });
    return () => clearTimeout(t);
  }, [doc, theme]);
  return src ? <img className="st-lesson-art" src={src} alt="" draggable={false} /> : <span className="st-lesson-art" />;
}

/** Everything that can go into a lesson. */
function Shelf({ host, items, onAdd, onSay }: { host: Host; items: readonly LessonItem[]; onAdd: (x: { title: string } & ({ block: string } | { doc: StemDoc })) => void; onSay: (s: string) => void }) {
  const [query, setQuery] = useState("");
  const [drafts] = useState(() => new Drafts(storage()));
  const [mine, setMine] = useState<Draft[]>([]);
  useEffect(() => {
    const look = () => setMine(drafts.all());
    look();
    // Another window may have saved one
    addEventListener("focus", look);
    return () => removeEventListener("focus", look);
  }, [drafts]);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (s: string) => words.every((w) => s.toLowerCase().includes(w));
  const blocks = useMemo(() => host.blocks.filter((b) => fits(`${b.title} ${b.id.replaceAll("-", " ")} ${b.topics.join(" ")}`)), [host, query]);
  const own = mine.filter((d) => fits(d.title));
  const has = useMemo(() => new Set(items.flatMap((x) => ("block" in x ? x.block : []))), [items]);
  const take = (d: Draft) => {
    try {
      const doc = JSON.parse(d.text) as unknown;
      if (tooLarge(doc) || !isObj(doc) || !isObj(doc.nodes) || typeof doc.id !== "string") throw new Error();
      if (compileBlock(doc as unknown as StemDoc).issues.some((i) => i.level === "error")) throw new Error();
      onAdd({ title: d.title, doc: doc as unknown as StemDoc });
    } catch {
      onSay(`${d.title} has a mistake in it. Open it in the editor and repair it first`);
    }
  };
  return (
    <div className="st-lesson-shelf" role="region" aria-label="Blocks to add">
      <div className="st-lesson-find"><input type="search" value={query} aria-label="Find a block" placeholder="Find a block" onChange={(e) => setQuery(e.target.value)} /></div>
      {own.length > 0 && (
        <section>
          <h3>Your blocks</h3>
          <p className="st-note">The lesson gets a copy. If you change the block later, add it again.</p>
          <ul>{own.map((d) => <li key={d.id}><button type="button" data-plain="" onClick={() => take(d)}><span>{d.title}<small>Changed {ago(d.at)}</small></span><Icon name="plus" /></button></li>)}</ul>
        </section>
      )}
      {blocks.length > 0 && (
        <section>
          {own.length > 0 && <h3>Finished blocks</h3>}
          <ul>{blocks.map((b) => <li key={b.id}><button type="button" onClick={() => onAdd({ title: b.title, block: b.id })}><Still id={b.id} host={host} /><span>{b.title}{has.has(b.id) && <small>In this lesson</small>}</span><Icon name="plus" /></button></li>)}</ul>
        </section>
      )}
      {!blocks.length && !own.length && <p className="st-note">There is no block for "{query.trim()}". Try one word, such as "wave" or "force".</p>}
    </div>
  );
}
