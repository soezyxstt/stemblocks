/** The first screen: what a teacher looks for, what they were working on, and all the finished blocks. */
import "./styles/home.css";
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fieldOf, fieldsOf, type Entry } from "./catalog.ts";
import { Corner } from "./bar.tsx";
import { useStudio } from "./context.tsx";
import { AddToLesson, ago, count, useLessons, Window } from "./dialogs.tsx";
import { Icon } from "./icons.tsx";
import type { Draft, Drafts } from "./model/drafts.ts";
import { find } from "./model/find.ts";
import { itemsOf } from "./model/lesson.ts";
import { wordsOf } from "./model/simple.ts";
import { TEMPLATES } from "./model/templates.ts";
import { plainMaths } from "@stemblocks/core";
import { useTheme } from "./ui/theme.tsx";

/** What the page keeps while another view is open, so that coming back is coming back. */
export type Memory = { query: string; field: string; scroll: number; /** The control that led away */ focus: string | null };
type HomeProps = {
  memory: Memory; said: string | null; drafts: Drafts;
  onDraft: (d: Draft) => void; onBlock: (id: string) => void; onLesson: (id: string) => void; onStarter: (id: string) => void;
  onNew: () => void; onFile: () => void; onPaste: () => void; onDescribe: () => void; onHelp: () => void;
};
const FEW = 3;

export function Home({ memory, said, drafts, onDraft, onBlock, onLesson, onStarter, onNew, onFile, onPaste, onDescribe, onHelp }: HomeProps) {
  const { host, teach } = useStudio();
  const theme = useTheme();
  const [query, setQuery] = useState(memory.query);
  const [field, setField] = useState(memory.field);
  const [look, setLook] = useState<Entry | null>(null);
  const [seen, setSeen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const search = useDeferredValue(query);
  const fields = useMemo(() => fieldsOf(host.blocks), [host]);
  const found = useMemo(() => find(host.blocks.filter((e) => !field || fieldOf(e) === field), search), [host, field, search]);
  const elsewhere = useMemo(() => (field && !found.length ? find(host.blocks, search).length : 0), [host, field, found, search]);
  const starters = useMemo(() => (search.trim() ? find(TEMPLATES.map((t) => ({ id: t.id, title: t.name, topics: [] })), search) : []), [search]);
  Object.assign(memory, { query, field });

  useLayoutEffect(() => {
    const el = box.current!;
    el.scrollTop = memory.scroll;
    if (memory.focus) el.querySelector<HTMLElement>(`[data-key="${CSS.escape(memory.focus)}"]`)?.focus({ preventScroll: true });
    memory.focus = null;
  }, [memory]);
  // The control that is used last is the place to come back to
  const from = (e: { target: EventTarget }) => (memory.focus = (e.target as HTMLElement).closest<HTMLElement>("[data-key]")?.dataset.key ?? memory.focus);
  const show = (e: Entry) => teach([{ id: e.id, title: e.title, doc: () => host.block(e.id) }]);
  const open = (e: Entry) => (setLook(e), setSeen(true));

  return (
    <div ref={box} className="st-home" onScroll={(e) => (memory.scroll = e.currentTarget.scrollTop)} onClickCapture={from}>
      <header className="st-home-head">
        <div className="st-home-top">
          <h1><label htmlFor="st-search">What do you teach today?</label></h1>
          <span className="st-home-corner"><Corner onHelp={onHelp} /></span>
        </div>
        <div className="st-home-ask">
          <input id="st-search" type="search" value={query} placeholder="Search, for example: spring, lens, probability" autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
          <span className="st-home-ways">
            <button type="button" className="st-button" data-key="new" onClick={onNew}><Icon name="plus" />New block</button>
            <button type="button" className="st-button" data-key="describe" onClick={onDescribe}>Make one with the assistant</button>
            <button type="button" className="st-button" data-key="file" onClick={onFile}>Open a file</button>
            {host.files && <button type="button" className="st-swap" data-key="paste" onClick={onPaste}>Paste a block</button>}
          </span>
        </div>
        <div className="st-home-fields" role="group" aria-label="Fields">
          {["", ...fields].map((f) => <button key={f} type="button" aria-pressed={field === f} onClick={() => setField(f)}>{f || "All fields"}</button>)}
        </div>
      </header>
      <p className="st-home-said" role="status">{said}</p>
      {!search.trim() && !field && <Mine drafts={drafts} onDraft={onDraft} onLesson={onLesson} />}
      <section aria-labelledby="st-blocks">
        <div className="st-home-line"><h2 id="st-blocks">{field || "Finished blocks"}</h2><span className="st-note" role="status">{found.length} {found.length === 1 ? "block" : "blocks"}</span></div>
        {starters.length > 0 && <p className="st-home-starters"><span className="st-note">Start your own from</span>{starters.map((t) => <button key={t.id} type="button" className="st-button" data-key={`start ${t.id}`} onClick={() => onStarter(t.id)}>{t.title}</button>)}</p>}
        {found.length ? (
          <ul className="st-shelf">
            {found.map((e) => (
              <li key={e.id}>
                <button type="button" className="st-shelf-art" data-key={`look ${e.id}`} aria-label={`Look at ${e.title}`} onClick={() => open(e)}><img src={host.still(e.id, theme)} width={960} height={768} alt="" loading="lazy" decoding="async" onError={(x) => (x.currentTarget.style.visibility = "hidden")} /></button>
                <h3>{e.title}</h3>
                <p>{fieldOf(e)}</p>
                <span className="st-shelf-ways">
                  <button type="button" data-key={`teach ${e.id}`} aria-label={`Teach: ${e.title}`} onClick={() => show(e)}>Teach</button>
                  <button type="button" data-key={`edit ${e.id}`} aria-label={`Edit a copy of ${e.title}`} onClick={() => onBlock(e.id)}>Edit a copy</button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="st-home-none">
            <p>No block fits "{search.trim()}"{field && ` in ${field}`}. Try one word for the topic, or describe to the assistant what you want to show.</p>
            <span>
              {elsewhere > 0 && <button type="button" className="st-button" onClick={() => setField("")}>Show {elsewhere} in all fields</button>}
              <button type="button" className="st-button" onClick={onDescribe}>Make one with the assistant</button>
            </span>
          </div>
        )}
      </section>
      <Window title={look?.title ?? ""} open={!!look && seen} onOpenChange={(o) => !o && setSeen(false)} wide>
        {look && (
          <div className="st-look">
            <img key={look.id} src={host.still(look.id, theme)} width={960} height={768} alt="" onError={(x) => (x.currentTarget.style.visibility = "hidden")} />
            <div>
              <About id={look.id} />
              <p className="st-note">{fieldOf(look)}</p>
              <div className="st-look-ways">
                <button type="button" className="st-button st-main" onClick={() => show(look)}>Teach</button>
                <button type="button" className="st-button" onClick={() => onBlock(look.id)}>Edit a copy</button>
              </div>
              <AddToLesson key={look.id} item={() => ({ title: look.title, block: look.id })} />
            </div>
          </div>
        )}
      </Window>
    </div>
  );
}

/** What the block shows, in its own words. A sentence with a live value waits for the running block. */
function About({ id }: { id: string }) {
  const { host } = useStudio();
  const [s, set] = useState("");
  useEffect(() => {
    let on = true;
    set("");
    host.block(id).then((d) => {
      const text = plainMaths(wordsOf(d.about).replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1"));
      if (on) set(text.split(/(?<=[.!?])\s+/).filter((x) => !/[{}]/.test(x)).join(" "));
    }, () => {});
    return () => void (on = false);
  }, [host, id]);
  return <p className="st-look-about">{s}</p>;
}

/** What the person made: the last blocks, and the lessons. */
function Mine({ drafts, onDraft, onLesson }: { drafts: Drafts; onDraft: (d: Draft) => void; onLesson: (id: string) => void }) {
  const { host, lessons, teach } = useStudio();
  const [mine, setMine] = useState(() => drafts.all());
  const [sure, setSure] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const own = useLessons(lessons);
  const box = useRef<HTMLDivElement>(null);
  if (!mine.length && !own.length) return null;
  const focus = (key: string) => setTimeout(() => box.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus(), 0);
  const drop = (id: string) => {
    drafts.remove(id);
    const left = drafts.all();
    setMine(left);
    setSure(null);
    if (left[0]) focus(`draft ${left[0].id}`);
  };
  return (
    <div className="st-mine-all" ref={box}>
      {mine.length > 0 && (
        <section aria-labelledby="st-continue">
          <div className="st-home-line"><h2 id="st-continue">Your blocks</h2>{mine.length > FEW && <button type="button" className="st-swap" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${mine.length}`}</button>}</div>
          <ul className="st-drafts">
            {(all ? mine : mine.slice(0, FEW)).map((d) => (
              <li key={d.id}>
                <button type="button" data-key={`draft ${d.id}`} onClick={() => onDraft(d)}><b>{d.title}</b><small>Changed {ago(d.at)}</small></button>
                {sure === d.id ? <span className="st-tools"><button type="button" className="st-swap st-bad" autoFocus onClick={() => drop(d.id)}>Delete permanently</button><button type="button" className="st-swap" onClick={() => (setSure(null), focus(`bin ${d.id}`))}>Keep</button></span>
                  : <button type="button" className="st-tool" data-key={`bin ${d.id}`} aria-label={`Delete ${d.title}`} title="Delete" onClick={() => setSure(d.id)}><Icon name="bin" /></button>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="st-lessons">
        <div className="st-home-line"><h2 id="st-lessons">Your lessons</h2><button type="button" className="st-swap" data-key="lesson new" onClick={() => onLesson(lessons.create().id)}>New lesson</button></div>
        {own.length ? (
          <ul className="st-drafts">
            {own.map((l) => (
              <li key={l.id}>
                <button type="button" data-key={`lesson ${l.id}`} onClick={() => onLesson(l.id)}><b>{l.title}</b><small>{count(l.items.length)}</small></button>
                <button type="button" className="st-swap" data-key={`run ${l.id}`} disabled={!l.items.length} aria-label={`Teach: ${l.title}`} onClick={() => teach(itemsOf(l, host))}>Teach</button>
              </li>
            ))}
          </ul>
        ) : <p className="st-note">A lesson shows several blocks in an order, with your notes.</p>}
      </section>
    </div>
  );
}
