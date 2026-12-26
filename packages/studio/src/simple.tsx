/** The plain editor: a large scene, and one panel with what a teacher changes. The whole editor is one click away. */
import "./styles/simple.css";
import { Resizable, ResizablePanel } from "@ui-sdk/react/resizable";
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { remove, step } from "./actions.ts";
import { Assistant } from "./assistant.tsx";
import { useDesk, useStudio } from "./context.tsx";
import { AddToLesson, copyOf } from "./dialogs.tsx";
import { Icon } from "./icons.tsx";
import type { StemDoc } from "./model/core.ts";
import { addBeat, badParam, beatRows, draftSteps, insertValue, namePart, paramRows, partRow, plainIssue, screenRows, setBeat, setLook, setParam, setScreen, setSize, setTitle, showParam, titleWords, valueRows, type BeatRow, type ParamRow } from "./model/simple.ts";
import { split } from "./model/paths.ts";
import { Grip, type Panes } from "./panes.tsx";
import { Fold } from "./ui/fold.tsx";
import { CheckField, SelectField } from "./ui/select.tsx";

const beside46 = () => matchMedia("(width >= 46rem)");
const useBeside = () => useSyncExternalStore((f) => {
  const m = beside46();
  m.addEventListener("change", f);
  return () => m.removeEventListener("change", f);
}, () => beside46().matches);

type SimpleProps = { panes: Panes; big: boolean; stage: ReactNode; /** The place for what stands beside the scene */ slot: (el: HTMLElement | null) => void; chat: boolean; onChat: (on: boolean) => void };
export function Simple({ panes, big, stage, slot, chat, onChat }: SimpleProps) {
  const { talk } = useStudio();
  const row = useBeside();
  const [beside, setBeside] = useState(false);
  const tab = chat ? "assistant" : beside && !big ? "reader" : "edit";
  const reader = <div ref={slot} className="st-slot" />;
  return (
    <Resizable className={`st-simple ${row ? "st-cols" : "st-rows"}`} orientation={row ? "horizontal" : "vertical"} autoSaveId={`stemblocks-studio:simple-${row ? "columns" : "rows"}`} controller={panes.cols} onLayoutChange={panes.read}>
      <ResizablePanel id="scene" minSize={30}>
        <div className="st-simple-scene">
          {stage}
          {big && <section className="st-simple-beside" aria-label="What students have below the scene">{reader}</section>}
        </div>
      </ResizablePanel>
      <Grip label={row ? "Width of the side panel" : "Height of the scene"} />
      <ResizablePanel id="right" defaultSize={row ? 30 : 58} minSize={row ? "18rem" : 20} collapsible>
      <Tabs className="st-tabs st-simple-panel" value={tab} onValueChange={(t) => t && (onChat(t === "assistant"), setBeside(t === "reader"))}>
        <TabsList aria-label="Edit the block"><TabsTab value="edit">Edit</TabsTab>{!big && <TabsTab value="reader">Students see</TabsTab>}<TabsTab value="assistant">Assistant</TabsTab><TabsIndicator /></TabsList>
        <TabsPanel value="edit" keepMounted><Edit /></TabsPanel>
        {!big && <TabsPanel value="reader" keepMounted>{reader}</TabsPanel>}
        {/* The chat goes on while the other panel is in front */}
        <TabsPanel value="assistant" keepMounted><Assistant key={talk.id} /></TabsPanel>
      </Tabs>
      </ResizablePanel>
    </Resizable>
  );
}

function Edit() {
  const { desk, stem } = useStudio();
  const v = useDesk();
  const { doc } = v;
  const params = useMemo(() => paramRows(doc), [doc]);
  const [shown, hidden] = [params.filter((p) => p.shown), params.filter((p) => !p.shown)];
  const screen = screenRows(doc, !!stem && stem.block.legend.length + (stem.block.keys?.length ?? 0) > 0);
  const off = !!v.slip;
  const box = useRef<HTMLDivElement>(null);
  /** A row that moves to the other list takes the keyboard with it. */
  const give = (p: ParamRow, on: boolean) => {
    desk.edit(showParam(doc, p.id, on), `${on ? "Show" : "Hide"} ${p.label}`);
    setTimeout(() => box.current?.querySelector<HTMLElement>(`[data-param="${CSS.escape(p.id)}"] [role="checkbox"], [data-hidden] .fold-trigger`)?.focus(), 30);
  };
  return (
    <div className="st-plain" ref={box}>
      <Mistake />
      <fieldset disabled={off}>
        <section>
          <h2><label htmlFor="st-title">Title</label></h2>
          <Words id="st-title" one value={titleWords(doc)} onChange={(s) => desk.edit(setTitle(doc, s), "Change the title", { key: "title" })} />
        </section>
        <section aria-labelledby="st-can">
          <h2 id="st-can">What students can change</h2>
          {shown.map((p) => <Param key={p.id} p={p} onShown={(on) => give(p, on)} />)}
          {!shown.length && <p className="st-note">{params.length ? "Nothing yet. Choose a value below and let students change it." : "This block has no values to change yet. Ask the assistant for one, for example: let students change the mass."}</p>}
          {hidden.length > 0 && (
            <div data-hidden>
              <Fold summary={`Values that students do not see (${hidden.length})`}>
                {hidden.map((p) => <Param key={p.id} p={p} onShown={(on) => give(p, on)} />)}
              </Fold>
            </div>
          )}
        </section>
        <Steps />
        {screen.length > 0 && (
          <section aria-labelledby="st-screen">
            <h2 id="st-screen">What is on the screen</h2>
            <div className="st-plain-checks">{screen.map((s) => <CheckField key={s.id} checked={s.on} disabled={off} label={s.label} onCheckedChange={(on) => desk.edit(setScreen(doc, s.id, on), `${on ? "Show" : "Leave out"} ${s.label.toLowerCase()}`)} />)}</div>
          </section>
        )}
        <Part />
        <section aria-labelledby="st-into">
          <h2 id="st-into">Use it in a lesson</h2>
          <p className="st-note">A lesson shows several blocks in an order, with your notes. It gets a copy of the block as it is now.</p>
          <AddToLesson item={() => copyOf(desk)} />
        </section>
      </fieldset>
    </div>
  );
}

/** What is wrong, and the two ways out. */
function Mistake() {
  const { desk, show } = useStudio();
  const v = useDesk();
  const wrong = v.issues.filter((i) => i.level === "error");
  const s = v.slip ? `The text of this block has a mistake in line ${v.slip.line}, so it cannot be changed here.` : v.state === "held" && wrong.length ? plainIssue(v.doc, wrong[0]) : null;
  return (
    <div role="status" className="st-mistake" data-on={s ? true : undefined}>
      {s && (
        <>
          <p><Icon name="alert" /><span><b>{v.partial ? "This block has a mistake." : "The scene still shows the version before this change."}</b> {s}</span></p>
          <div>
            {v.undo !== null && <button type="button" className="st-button" onClick={() => desk.undo()}><Icon name="undo" />Undo the last change</button>}
            <button type="button" className="st-button" onClick={() => show("problems")}>Open all tools</button>
          </div>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ fields

/** A text that grows with its words. The document follows while it is typed. */
function Words({ id, value, label, one, onChange, field }: { id?: string; value: string; label?: string; one?: boolean; onChange: (s: string) => void; field?: { current: HTMLTextAreaElement | null } }) {
  const [text, setText] = useState<string | null>(null);
  const own = useRef<HTMLTextAreaElement>(null);
  const mine = useOutside(value, () => setText(null));
  const now = text ?? value;
  useEffect(() => {
    const el = own.current!;
    const fit = () => {
      el.style.height = "0";
      el.style.height = `${el.scrollHeight + 2}px`;
    };
    fit();
    // A panel that was out of sight or gets another width
    let width = el.clientWidth;
    const eye = new ResizeObserver(() => el.clientWidth !== width && ((width = el.clientWidth), fit()));
    eye.observe(el);
    return () => eye.disconnect();
  }, [now]);
  return <textarea ref={(el) => { own.current = el; if (field) field.current = el; }} id={id} rows={1} aria-label={label} value={now} onKeyDown={(e) => one && e.key === "Enter" && e.preventDefault()} onChange={(e) => { const s = one ? e.target.value.replace(/\n/g, " ") : e.target.value; setText(s); mine(); onChange(s); }} onBlur={() => setText(null)} />;
}

/** Runs when the value changes by something else than this field, such as undo. Gives the function that says "this change is mine". */
function useOutside(value: unknown, f: () => void) {
  const mine = useRef(false);
  const was = useRef(value);
  useEffect(() => {
    if (was.current !== value && !mine.current) f();
    was.current = value;
    mine.current = false;
  });
  return () => void (mine.current = true);
}
const NUMBER = /^-?(?:\d+[.,]?\d*|[.,]\d+)(?:[eE][+-]?\d+)?$/;
const read = (s: string) => (NUMBER.test(s.trim()) ? Number(s.trim().replace(",", ".")) : Number.NaN);
/** A plain number. One that does not fit is said, and never reaches the document. */
function Number_({ label, value, unit, step: by, check, onChange }: { label: string; value: number; unit?: string; step?: number | null; check: (n: number) => string | null; onChange: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  /** What was not taken, said after the field was left */
  const [left, setLeft] = useState<string | null>(null);
  const mine = useOutside(value, () => (setText(null), setBad(null), setLeft(null)));
  const id = useId();
  const now = text ?? String(value);
  const set = (s: string) => {
    setText(s);
    const n = read(s);
    const why = Number.isNaN(n) ? "Write a number" : check(n);
    setBad(why);
    setLeft(null);
    if (!why && n !== value) {
      mine();
      onChange(n);
    }
  };
  const nudge = (e: KeyboardEvent) => {
    const n = read(now);
    if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || Number.isNaN(n)) return;
    e.preventDefault();
    const digits = /[.,](\d+)/.exec(now)?.[1].length ?? 0;
    const unit = (by || 10 ** -digits) * (e.shiftKey ? 10 : 1);
    set(String(+(n + (e.key === "ArrowUp" ? unit : -unit)).toPrecision(12)));
  };
  return (
    <span className="st-num">
      <label htmlFor={id}>{label}</label>
      <span><input id={id} inputMode="decimal" autoComplete="off" value={now} aria-invalid={!!bad || undefined} aria-describedby={bad ? `${id}-e` : undefined} onChange={(e) => set(e.target.value)} onKeyDown={nudge} onBlur={() => (setText(null), setBad(null), bad && setLeft(`Not changed. ${bad}`))} />{unit && <i>{unit}</i>}</span>
      {bad && <span className="st-bad" id={`${id}-e`} role="alert">{bad}</span>}
      {!bad && left && <span className="st-bad" role="status">{left}</span>}
    </span>
  );
}

function Param({ p, onShown }: { p: ParamRow; onShown: (on: boolean) => void }) {
  const { desk, show } = useStudio();
  const off = useDesk((v) => !!v.slip);
  const number = (k: "value" | "min" | "max", label: string, value: number) => (
    <Number_ label={label} value={value} unit={k === "value" ? p.unit : undefined} step={p.step} check={(n) => badParam(desk.view.doc, p.id, { [k]: n })}
      onChange={(n) => desk.edit(setParam(desk.view.doc, p.id, { [k]: n }), `Change ${p.label}`, { key: `params.${p.id}.${k}` })} />
  );
  return (
    <div className="st-param" data-param={p.id} role="group" aria-label={p.label}>
      {p.shown ? <Words one label="Name of the setting" value={p.words || p.label} onChange={(s) => desk.edit(setParam(desk.view.doc, p.id, { label: s }), `Rename ${p.label}`, { key: `params.${p.id}.label` })} /> : <p>{p.label}</p>}
      {p.value === null ? <p className="st-note">This value follows a formula. <button type="button" className="st-link st-plain-link" onClick={() => show("inspector")}>Open all tools to change it</button></p>
        : p.options ? (
          <div className="st-param-row"><span className="st-num st-num-wide"><span>Starts with</span>
            <SelectField aria-label={`${p.label}: starts with`} disabled={off} value={String(p.value)} options={p.options.map((o) => ({ value: String(o.value), label: o.label }))} onValueChange={(s) => desk.edit(setParam(desk.view.doc, p.id, { value: Number(s) }), `Change ${p.label}`)} />
          </span></div>
        ) : (
          <div className="st-param-row">
            {number("value", p.shown ? "Starts at" : "Value", p.value)}
            {p.shown && p.min !== null && number("min", "Smallest", p.min)}
            {p.shown && p.max !== null && number("max", "Largest", p.max)}
          </div>
        )}
      {p.value !== null && <CheckField checked={p.shown} disabled={off} label="Students can change this" onCheckedChange={onShown} />}
    </div>
  );
}

// ------------------------------------------------------------------ steps

function Steps() {
  const { desk, stem, talk, show } = useStudio();
  const v = useDesk();
  const rows = useMemo(() => beatRows(v.doc), [v.doc]);
  const [section, key] = split(v.selected ?? "");
  // The step stays open while a part of the scene is looked at
  const [open, setOpen] = useState<number | null>(section === "story" ? +key : null);
  useEffect(() => {
    if (section === "story") setOpen(+key);
  }, [section, key]);
  const list = useRef<HTMLOListElement>(null);
  const to = (i: number) => {
    if (open === i) {
      setOpen(null);
      desk.select(null);
      return stem?.goto(null);
    }
    setOpen(i);
    desk.select(`story.${i}`);
    // The scene may have gone on by itself since this step was chosen
    if (stem && rows[i] && stem.snap.beat !== rows[i].id) stem.goto(rows[i].id);
  };
  const add = () => {
    const r = addBeat(desk.view.doc);
    desk.edit(r.doc, "Add a step", { select: r.at });
    setTimeout(() => list.current?.querySelector<HTMLTextAreaElement>("li:last-child textarea")?.select(), 40);
  };
  return (
    <section aria-labelledby="st-steps">
      <h2 id="st-steps">Steps of the explanation</h2>
      {rows.length > 0 ? (
        <ol className="st-steps" ref={list}>
          {rows.map((b) => (
            <li key={b.id} data-open={open === b.index || undefined}>
              <button type="button" aria-expanded={open === b.index} onClick={() => to(b.index)}><span>{b.index + 1}</span><b>{b.title || "Step without a title"}</b></button>
              {open === b.index && <Beat b={b} last={b.index === rows.length - 1} onGone={() => setOpen(null)} />}
            </li>
          ))}
        </ol>
      ) : <p className="st-note">You can teach with this block already. Steps lead the class through it, one idea at a time. Start with a draft of them, and change its words.</p>}
      <p className="st-steps-ways">
        {!rows.length && Object.keys(v.doc.nodes ?? {}).length > 0 && <>
          <button type="button" className="st-button" onClick={() => desk.edit(draftSteps(desk.view.doc), "Draft the steps")}>Draft the steps</button>
          <button type="button" className="st-button" onClick={() => (talk.write("Make steps for teaching with this block, with one question that my students answer first."), show("assistant"))}>Ask the assistant</button>
        </>}
        <button type="button" className="st-button" onClick={add}><Icon name="plus" />Add a step</button>
      </p>
    </section>
  );
}
const never = () => () => {};
function Beat({ b, last, onGone }: { b: BeatRow; last: boolean; onGone: () => void }) {
  const { desk, tell, stem, show } = useStudio();
  const asking = useSyncExternalStore(stem?.subscribe ?? never, () => !!stem?.asking);
  const doc = useDesk((v) => v.doc);
  const off = useDesk((v) => !!v.slip);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const [turn, setTurn] = useState(0);
  const id = useId();
  const at = `story.${b.index}`;
  const values = useMemo(() => valueRows(doc), [doc]);
  const put = (d: StemDoc, what: "title" | "say") => desk.edit(d, `Change step ${b.index + 1}`, { key: `${at}.${what}` });
  const insert = (name: string) => {
    const el = field.current!;
    const r = insertValue(b.say, name, el.selectionStart ?? b.say.length, el.selectionEnd ?? b.say.length);
    desk.edit(setBeat(desk.view.doc, b.index, { say: r.text }), `Put a value into step ${b.index + 1}`);
    // The field starts again with the new text, and the cursor stands behind the value
    setTurn((n) => n + 1);
    setTimeout(() => (field.current?.focus(), field.current?.setSelectionRange(r.at, r.at)), 60);
  };
  return (
    <div className="st-beat">
      <label htmlFor={`${id}-t`}>Title</label>
      <Words id={`${id}-t`} one value={b.title} onChange={(s) => put(setBeat(desk.view.doc, b.index, { title: s }), "title")} />
      <label htmlFor={`${id}-s`}>Text</label>
      <Words key={turn} id={`${id}-s`} field={field} value={b.say} onChange={(s) => put(setBeat(desk.view.doc, b.index, { say: s }), "say")} />
      {values.length > 0 && <SelectField action value="" disabled={off} aria-label="Put a value of the block into the text" placeholder="Put in a value" options={values.map((v) => ({ value: v.name, label: v.label, note: v.unit || undefined }))} onValueChange={insert} />}
      <p className="st-note">A value in {"{ }"} is a number that follows the scene.{/\]\(/.test(b.say) && " Words in [ ] point at a part of the scene. Leave the ( ) behind them as it is."}</p>
      {b.asks && <p className="st-note">This step asks the students a question first. The text comes with the answer. <button type="button" className="st-plain-link" onClick={() => show("inspector")}>Open all tools to change the question</button></p>}
      {b.asks && asking && <p><button type="button" className="st-button" onClick={() => stem?.answer("skipped")}>Show the answer</button></p>}
      <div className="st-beat-ways">
        <button type="button" className="st-swap" disabled={b.index === 0} onClick={() => step(desk, at, -1)}><Icon name="up" />Earlier</button>
        <button type="button" className="st-swap" disabled={last} onClick={() => step(desk, at, 1)}><Icon name="down" />Later</button>
        <button type="button" className="st-swap" onClick={() => {
          tell(`${remove(desk, at) ?? ""}. Undo brings it back`);
          desk.select(null);
          stem?.goto(null);
          onGone();
          document.getElementById("main")?.focus({ preventScroll: true });
        }}><Icon name="bin" />Delete</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the part

function Part() {
  const { desk, show, add } = useStudio();
  const v = useDesk();
  const [section, id] = split(v.selected ?? "");
  const p = section === "nodes" ? partRow(v.doc, id) : null;
  const box = useRef<HTMLElement>(null);
  // A click in the scene brings its fields into sight
  useEffect(() => {
    if (section === "nodes") box.current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [section, id]);
  return (
    <section ref={box} aria-labelledby="st-part">
      <h2 id="st-part">Selected part</h2>
      {!p ? <p className="st-note">Click a part in the scene to change its name, colour or size.</p> : (
        <div className="st-part" key={p.id}>
          {p.about && <p className="st-note">{p.about}</p>}
          <PartName id={p.id} name={p.name} />
          {p.look && <span className="st-num st-num-wide"><span>Material or colour</span><SelectField aria-label="Material or colour" disabled={!!v.slip} value={p.look.value} placeholder="As the scene gives it" options={p.look.options} onValueChange={(to) => desk.edit(setLook(v.doc, p.id, to), `Change the colour of ${p.name}`)} /></span>}
          {p.sizes.length > 0 && <div className="st-param-row">{p.sizes.map((s) => <Number_ key={s.path} label={s.label} value={s.value} check={(n) => (n > 0 ? null : "Choose more than 0")} onChange={(n) => desk.edit(setSize(desk.view.doc, p.id, s.path, n), `Change the size of ${p.name}`, { key: `nodes.${p.id}.${s.path}` })} />)}</div>}
          {(p.formula || (!p.look && !p.sizes.length)) && <p className="st-note">{p.formula ? "This part follows a formula." : "This part has more settings."} <button type="button" className="st-plain-link" onClick={() => show("inspector")}>Open all tools to change it</button></p>}
        </div>
      )}
      <p><button type="button" className="st-button" onClick={add}><Icon name="plus" />Add a part</button></p>
    </section>
  );
}
function PartName({ id, name }: { id: string; name: string }) {
  const { desk } = useStudio();
  const [text, setText] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const field = useId();
  const keep = () => {
    if (text === null) return;
    try {
      const r = namePart(desk.view.doc, id, text);
      if (r.id !== id) desk.edit(r.doc, `Rename ${name}`, { select: `nodes.${r.id}` });
      setText(null);
      setBad(null);
    } catch (e) {
      setBad((e as Error).message);
    }
  };
  return (
    <span className="st-num st-num-wide">
      <label htmlFor={field}>Name</label>
      <input id={field} value={text ?? name} autoComplete="off" aria-invalid={!!bad || undefined} onChange={(e) => (setText(e.target.value), setBad(null))} onBlur={keep} onKeyDown={(e) => e.key === "Enter" && keep()} />
      {bad && <span className="st-bad" role="alert">{bad}</span>}
    </span>
  );
}
