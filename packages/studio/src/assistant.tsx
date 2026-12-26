import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import "./styles/assistant.css";
import { Fold } from "./ui/fold.tsx";
import { FIRST, lacking } from "./ai/keys.ts";
import { sayStep, type Item, type Step } from "./ai/talk.ts";
import { useDesk, useStudio } from "./context.tsx";
import { Icon } from "./icons.tsx";
import { nameOf } from "./actions.ts";
import { useSetup, who } from "./settings.tsx";
import { compare } from "./model/lines.ts";

const IDEAS = ["Make a question before the answer is shown", "Use numbers from our textbook: mass 2 kg, spring 50 N/m", "Explain this in three short steps for grade 10"];
const ADVANCED = ["Add a second spring below the first", "Make a pendulum with a damper", "Explain what happens when the mass doubles"];

export function Assistant() {
  const { talk, host, simple, settings } = useStudio();
  const chat = useSyncExternalStore(talk.subscribe, () => talk.view);
  const saved = useSetup();
  const setup = saved ?? FIRST;
  const lack = lacking(saved, !!host.agents);
  const [text, setText] = useState("");
  const selected = useDesk((v) => (v.selected && v.selected !== "block" ? nameOf(v.doc, v.selected) : null));
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const field = useRef<HTMLTextAreaElement>(null);
  // New lines stay in view, unless the person has scrolled up to read
  useEffect(() => {
    if (stick.current) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [chat]);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "0";
    el.style.height = `${Math.min(el.scrollHeight + 2, 160)}px`;
  }, [text]);
  const send = (s = text) => {
    if (!s.trim() || chat.busy) return;
    if (lack) return settings();
    setText("");
    stick.current = true;
    void talk.ask(s, setup);
  };
  const last = chat.items.at(-1);
  return (
    <div className="st-talk">
      <div className="st-head">
        <span className="st-with">
          {lack ? "Assistant" : who(setup)}
        </span>
        <span className="st-tools">
          {chat.items.length > 0 && <button type="button" className="st-swap" onClick={() => talk.clear()}>New conversation</button>}
          <button type="button" className="st-tool" aria-label="Choose or set up the assistant" title="Choose or set up the assistant" onClick={settings}><Icon name="gear" /></button>
        </span>
      </div>
      <div className="st-lines" ref={list} role="log" aria-label="Conversation" aria-busy={chat.busy} tabIndex={0} onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}>
        {!chat.items.length && (
          <div className="st-ideas">
            {lack && <p className="st-first"><b>{host.agents ? "Choose who helps you first." : `${lack}.`}</b> <button type="button" className="st-button st-main" onClick={settings}>Open Settings</button></p>}
            <p>Write what you want to build or change. The assistant works on the block in the scene. You see each step, and you can undo its answer in one go.</p>
            <ul>{(simple ? IDEAS : ADVANCED).map((s) => <li key={s}><button type="button" onClick={() => (setText(s), field.current?.focus())}>{s}</button></li>)}</ul>
          </div>
        )}
        {chat.items.map((item, i) => <Entry key={i} item={item} choose={settings} live={chat.busy && item === last} />)}
        {chat.fresh && !chat.busy && <p className="st-quiet">You chose another AI model. It does not know what was said before your last question.</p>}
      </div>
      <form className="st-ask" onSubmit={(e) => (e.preventDefault(), send())}>
        {chat.terminal && <small className="st-terminal-note" role="status">Your terminal is using the block. Wait for it to finish or press Stop to send a message.</small>}
        {selected && <small>Selected: {selected}</small>}
        <div>
          <textarea ref={field} rows={1} value={text} aria-label="Message to the assistant" placeholder={chat.items.length ? "Ask for the next change" : "What should this block show?"} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && (e.preventDefault(), send())} />
          {chat.busy ? <button type="button" className="st-send" onClick={() => talk.stop()}><Icon name="stop" />Stop</button> : <button type="submit" className="st-send" disabled={!text.trim()}><Icon name="send" />Send</button>}
        </div>
      </form>
      <span className="said" role="status">{chat.busy ? "The assistant is working" : last?.who === "assistant" ? "The assistant has finished" : ""}</span>
    </div>
  );
}

function Entry({ item, live, choose }: { item: Item; live: boolean; choose: () => void }) {
  const { desk } = useStudio();
  const v = useDesk();
  if (item.who === "person") return <div className="st-you"><span className="said">You: </span>{item.text}</div>;
  const changed = item.before !== item.after;
  const now = v.text === item.after;
  const mine = changed && now && desk.isLast(item.id);
  const waiting = live && !item.terminal && item.pieces.at(-1)?.t !== "text";
  return (
    <div className="st-it">
      {item.terminal && <b>From your terminal</b>}
      {item.pieces.map((p, i) => (p.t === "text" ? <Said key={i} text={p.s} /> : <StepLine key={i} step={p.step} />))}
      {waiting && <p className="st-wait">{item.pieces.length ? "Thinking about the next step" : "Thinking"}</p>}
      {item.end && item.end.why !== "done" && <p className={item.end.why === "error" ? "st-bad" : "st-note"} role={item.end.why === "error" ? "alert" : undefined}>{item.end.message ?? (item.end.why === "stopped" ? `Stopped.${changed ? " What was changed before stays." : ""}` : "The assistant could not finish. Try again.")}{item.end.message && !item.desktop ? "." : ""}</p>}
      {item.desktop && item.end?.why === "error" && <button type="button" className="st-swap" onClick={choose}>Open Settings</button>}
      {item.cost && !live && <p className="st-cost">{sayCost(item.cost)}</p>}
      {changed && !live && <Total item={item} mine={mine} undo={() => desk.undo()} />}
    </div>
  );
}
const COUNT = new Intl.NumberFormat("en-GB", { notation: "compact", maximumSignificantDigits: 3 });
const sayCost = ({ requests, in: read, cached, out }: NonNullable<Extract<Item, { who: "assistant" }>["cost"]>) =>
  `${requests} ${requests === 1 ? "request" : "requests"}, ${COUNT.format(read)} tokens read${cached ? ` (${COUNT.format(cached)} from the cache)` : ""}, ${COUNT.format(out)} written`;
function Total({ item, mine, undo }: { item: Extract<Item, { who: "assistant" }>; mine: boolean; undo: () => void }) {
  const { redo } = useDesk();
  const { desk, simple } = useStudio();
  const c = useMemo(() => compare(item.before, item.after), [item.before, item.after]);
  const gone = !mine && desk.view.text === item.before && !!redo;
  return (
    <div className="st-total">
      <span>{gone ? "Undone" : simple ? "Block changed" : `${c.added} ${c.added === 1 ? "line" : "lines"} in, ${c.removed} out`}</span>
      {mine ? <button type="button" className="st-swap" onClick={undo}><Icon name="undo" />Undo this answer</button> : gone ? <button type="button" className="st-swap" onClick={() => desk.redo()}><Icon name="redo" />Redo this answer</button> : null}
    </div>
  );
}
function StepLine({ step }: { step: Step }) {
  const { simple } = useStudio();
  const { result, before, after } = step;
  const words = simple && result?.error ? "This step failed" : simple && step.call.name === "format_guide" ? (result ? "Read the instructions" : "Reading the instructions")
    : simple && step.call.name === "compute" ? (result ? "Calculated the values" : "Calculating the values") : sayStep(step);
  const c = useMemo(() => (before !== undefined && after !== undefined ? compare(before, after) : null), [before, after]);
  const state = !result ? "busy" : result.error || (/^(patch|write)_block$/.test(step.call.name) && !c && !result.text.startsWith("Done")) ? "bad" : "good";
  return (
    <div className="st-step" data-state={state} data-change={c ? "" : undefined}>
      {result ? (
        <Fold summary={words}>
          <pre tabIndex={0}>{step.call.name === "read_block" ? "It got the document as it was at that moment." : result.text.slice(0, 6000)}</pre>
        </Fold>
      ) : (
        <button type="button" disabled><Icon name="right" /><span>{words}</span></button>
      )}
      {result?.image && <img src={`data:${result.image.mime};base64,${result.image.base64}`} alt="What the assistant saw" />}
      {c && (simple ? <Fold summary="Show what changed"><Diff lines={c.lines} /></Fold> : <Diff lines={c.lines} />)}
    </div>
  );
}
/** Lines out and in, with the part that differs marked. */
export function Diff({ lines }: { lines: ReturnType<typeof compare>["lines"] }) {
  const [all, setAll] = useState(false);
  const cut = all ? lines : lines.slice(0, 8);
  return (
    <div className="st-diff">
      <pre tabIndex={0} role="group" aria-label="Changed lines">
        {cut.map((l, i) => <span key={i} data-t={l.t}><span className="said">{l.t === "in" ? "Added: " : "Removed: "}</span>{l.bits.map((b, k) => { const s = k ? b.s : b.s.trimStart(); return b.on ? <mark key={k}>{s}</mark> : <span key={k}>{s}</span>; })}{"\n"}</span>)}
      </pre>
      {lines.length > cut.length && <button type="button" className="st-swap" onClick={() => setAll(true)}>Show all {lines.length} lines</button>}
    </div>
  );
}

/** Text of a model: words, names in `code`, **bold**, lists, and links to parts. Everything else stays as it is written. */
export function Said({ text }: { text: string }) {
  const blocks = text.trim().split(/\n{2,}/).filter(Boolean);
  return (
    <div className="st-said">
      {blocks.map((b, i) => {
        const rows = b.split("\n");
        if (rows.every((r) => /^\s*(?:[-*]|\d+[.)])\s+/.test(r))) return <ul key={i}>{rows.map((r, k) => <li key={k}><Inline text={r.replace(/^\s*(?:[-*]|\d+[.)])\s+/, "")} /></li>)}</ul>;
        return <p key={i}><Inline text={b.replace(/^#{1,4}\s+/, "")} /></p>;
      })}
    </div>
  );
}
function Inline({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(/`([^`\n]+)`|\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\(stem:([^)\s]+)\)/g)) {
    out.push(text.slice(at, m.index));
    if (m[1] !== undefined) out.push(<code key={m.index}>{m[1]}</code>);
    else if (m[2] !== undefined) out.push(<b key={m.index}>{m[2]}</b>);
    else out.push(<PartLink key={m.index} to={m[4]}>{m[3]}</PartLink>);
    at = m.index + m[0].length;
  }
  return <>{out}{text.slice(at)}</>;
}
function PartLink({ to, children }: { to: string; children: ReactNode }) {
  const { desk, stem } = useStudio();
  const known = useDesk((v) => Object.hasOwn(v.shown.nodes ?? {}, to));
  if (known) return <button type="button" className="st-link" onClick={() => desk.select(`nodes.${to}`)}>{children}</button>;
  // "stem:pendulum?t=2" is a moment of the block
  if (/^[\w-]+\?/.test(to) && stem) return <button type="button" className="st-link" onClick={() => stem.go(`stem:${to}`)}>{children}</button>;
  return <>{children}</>;
}
