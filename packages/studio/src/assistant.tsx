import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import "./styles/assistant.css";
import { Copy } from "./ui/copy.tsx";
import { Fold } from "./ui/fold.tsx";
import { Picture, srcOf } from "./ui/picture.tsx";
import { FIRST, lacking } from "./ai/keys.ts";
import type { Mark } from "./ai/marks.ts";
import { sayStep, type Item, type Step, type Waiting } from "./ai/talk.ts";
import { useDesk, useStudio } from "./context.tsx";
import { Icon } from "./icons.tsx";
import type { Attached } from "./ai/attach.ts";
import { Composer, Files, Marks, type Sent } from "./composer.tsx";
import { useSetup } from "./settings.tsx";
import { changes } from "./model/lines.ts";

const IDEAS = ["Make a question before the answer is shown", "Use numbers from our textbook: mass 2 kg, spring 50 N/m", "Explain this in three short steps for grade 10"];
const ADVANCED = ["Add a second spring below the first", "Make a pendulum with a damper", "Explain what happens when the mass doubles"];

/** So many of the last questions and answers are drawn. The others come when they are wanted */
const LAST = 12;

/** One conversation. Each has its own, so its place and its message box never mix with those of another */
export function Assistant() {
  const { ws, talk, host, simple, settings } = useStudio();
  const chat = useSyncExternalStore(talk.subscribe, () => talk.view);
  const saved = useSetup();
  const setup = saved ?? FIRST;
  const lack = lacking(saved, !!host.agents);
  const { text } = chat;
  const setText = (s: string) => talk.write(s);
  const [all, setAll] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  /** The question whose answer is on the screen */
  const [turn, setTurn] = useState(-1);
  const goal = useRef(-1);
  const turns = useMemo(() => chat.items.flatMap((x, i) => (x.who === "person" ? { i, text: x.text } : [])), [chat.items]);
  const look = () => {
    const el = list.current;
    if (!el) return;
    stick.current = goal.current < 0 && el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    const mine = [...el.querySelectorAll<HTMLElement>("[data-turn]")];
    const line = el.scrollTop + el.clientHeight * 0.3;
    const at = (el.scrollHeight - el.scrollTop - el.clientHeight < 4 ? mine : mine.filter((m) => m.offsetTop <= line)).at(-1) ?? mine[0];
    // On the way to a question the ones between are not lit
    setTurn(goal.current >= 0 ? goal.current : Number(at?.dataset.turn ?? -1));
  };
  const stick = useRef(true);
  const field = useRef<HTMLTextAreaElement>(null);
  // New lines stay in view, unless the person has scrolled up to read
  useEffect(() => {
    if (stick.current) list.current?.scrollTo({ top: list.current.scrollHeight });
    look();
  }, [chat.items, chat.waiting, chat.doing]);
  const jump = (i: number) => {
    stick.current = false;
    goal.current = i;
    setTurn(i);
    if (i < from) setAll(true);
    requestAnimationFrame(() => {
      const el = list.current;
      const to = el?.querySelector<HTMLElement>(`[data-turn="${i}"]`);
      if (!el || !to) return void (goal.current = -1);
      const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollTo({ top: to.offsetTop - 12, behavior: smooth ? "smooth" : "auto" });
      // The one that was chosen stays lit until the person scrolls
      setTimeout(() => goal.current === i && (goal.current = -1), smooth ? 700 : 50);
    });
  };
  const send = async (s: string, files: Attached[], about: readonly Mark[], how?: "steer" | "queue"): Promise<Sent> => {
    stick.current = true;
    if (talk.view.busy) {
      await talk.say(s, setup, files, how, about);
      return { said: "", failed: false };
    }
    await talk.ask(s, setup, files, about);
    const end = talk.view.items.at(-1);
    const words = end?.who === "assistant" && end.end?.why === "done" ? end.pieces.at(-1) : undefined;
    return { said: words?.t === "text" ? words.s : "", failed: end?.who === "assistant" && end.end?.why === "error" && !end.pieces.length };
  };
  const last = chat.items.at(-1);
  const from = all ? 0 : Math.max(0, chat.items.length - LAST);
  return (
    <div className="st-talk">
      {chat.items.length > 0 && <div className="st-talk-top"><button type="button" className="st-swap" onClick={() => ws.newChat()}><Icon name="plus" />New conversation</button></div>}
      <div className="st-lines-box" data-rail={turns.length > 1 || undefined}>
      {turns.length > 1 && <Rail turns={turns} now={turn} onGo={jump} />}
      <div className="st-lines" ref={list} role="log" aria-label="Conversation" aria-busy={chat.busy} tabIndex={0} onScroll={look} onWheel={() => void (goal.current = -1)}>
        {!chat.items.length && (
          <div className="st-ideas">
            {lack && <p className="st-first"><b>{host.agents ? "Choose who helps you first." : `${lack}.`}</b> <button type="button" className="st-button st-main" onClick={settings}>Open Settings</button></p>}
            <p>Write what you want to build or change. The assistant works on the block in the scene. You see each step, and you can undo its answer in one go.</p>
            <ul>{(simple ? IDEAS : ADVANCED).map((s) => <li key={s}><button type="button" onClick={() => (setText(s), field.current?.focus())}>{s}</button></li>)}</ul>
          </div>
        )}
        {from > 0 && <p><button type="button" className="st-swap" onClick={() => ((stick.current = false), setAll(true))}>Show {from} earlier</button></p>}
        {chat.items.slice(from).map((item, i) => <Entry key={from + i} at={from + i} item={item} choose={settings} live={chat.busy && item === last} />)}
        {chat.waiting.length > 0 && <Waits all={chat.waiting} busy={chat.busy} />}
        {chat.fresh && !chat.busy && <p className="st-quiet">You chose another AI model. It does not know what was said before your last question.</p>}
      </div>
      </div>
      <Composer text={text} setText={setText} field={field} lack={lack} onSend={send} />
      <span className="said" role="status">{chat.busy ? "The assistant is working" : last?.who === "assistant" ? "The assistant has finished" : ""}</span>
    </div>
  );
}

/** Nothing here changes while another answer is written, or while the person types */
const Entry = memo(function Entry({ item, at, live, choose }: { item: Item; /** Its place in the conversation */ at: number; live: boolean; choose: () => void }) {
  const { desk } = useStudio();
  const now = useDesk((v) => item.who === "assistant" && v.text === item.after);
  if (item.who === "person") return <Mine turn={at} text={item.text} who="You">{item.about && <Marks marks={item.about} />}{item.files && <Files files={item.files} />}</Mine>;
  const changed = item.before !== item.after;
  const mine = changed && now && desk.isLast(item.id);
  const waiting = live && !item.terminal;
  return (
    <div className="st-it">
      {item.terminal && <b>From your terminal</b>}
      {item.pieces.map((p, i) => (p.t === "text" ? <Said key={i} text={p.s} /> : p.t === "person" ? <Mine key={i} text={p.s} who="You, while it worked">{p.about && <Marks marks={p.about} />}</Mine> : <StepLine key={i} step={p.step} />))}
      {waiting && item.pieces.every((p) => p.t !== "step" || p.step.result) && <Now item={item} />}
      {item.end && item.end.why !== "done" && <p className={item.end.why === "error" ? "st-bad" : "st-note"} role={item.end.why === "error" ? "alert" : undefined}>{item.end.message ?? (item.end.why === "stopped" ? `Stopped.${changed ? " What was changed before stays." : ""}` : "The assistant could not finish. Try again.")}{item.end.message && !item.desktop ? "." : ""}</p>}
      {item.desktop && item.end?.why === "error" && <button type="button" className="st-swap" onClick={choose}>Open Settings</button>}
      {!live && (item.cost || item.took !== undefined) && <p className="st-cost">{[item.took !== undefined && sayTime(item.took), item.cost && sayCost(item.cost)].filter(Boolean).join(", ")}</p>}
      {changed && !live && <Total item={item} mine={mine} undo={() => desk.undo()} />}
    </div>
  );
});
/** One line for each question at the edge of the conversation. It says where the person is, and brings them to another one. */
function Rail({ turns, now, onGo }: { turns: readonly { i: number; text: string }[]; now: number; onGo: (i: number) => void }) {
  const box = useRef<HTMLElement>(null);
  const at = Math.max(0, turns.findIndex((t) => t.i === now));
  const key = (e: KeyboardEvent, k: number) => {
    const to = { ArrowUp: k - 1, ArrowDown: k + 1, Home: 0, End: turns.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    box.current?.querySelectorAll("button")[Math.max(0, Math.min(turns.length - 1, to))].focus();
  };
  return (
    <nav className="st-rail" ref={box} aria-label="Your questions">
      {turns.map((t, k) => (
        <button key={t.i} type="button" aria-label={t.text.slice(0, 160)} tabIndex={k === at ? 0 : -1} aria-current={t.i === now || undefined} onClick={() => onGo(t.i)} onKeyDown={(e) => key(e, k)}><span aria-hidden="true">{t.text}</span></button>
      ))}
    </nav>
  );
}
/** What the person wrote, with a button that copies it */
const Mine = ({ text, who, turn, children }: { text: string; turn?: number; who: string; children?: ReactNode }) => (
  <div className="st-mine" data-turn={turn}>
    {text && <Copy text={text} label="Copy your message" />}
    <div className="st-you"><span className="said">{who}: </span>{text}{children}</div>
  </div>
);
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const sayTime = (ms: number) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);
/** What happens between two steps. That can take minutes, so it says as much as the program tells, and how long it has been. */
function Now({ item }: { item: Extract<Item, { who: "assistant" }> }) {
  const { talk } = useStudio();
  const doing = useSyncExternalStore(talk.subscribe, () => talk.view.doing);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // Its words are news enough, until it thinks or writes again
  if (!doing || (item.pieces.at(-1)?.t === "text" && !doing.thought && doing.name === null)) return null;
  // A new step begins between two ticks
  const passed = Math.max(0, now - doing.since);
  const writes = doing.name !== null && /^(write|patch)_block$/.test(doing.name);
  // The part that it writes at the moment
  const part = writes ? [...doing.json.matchAll(/"([\w-]{1,40})"\s*:\s*\{\s*"type"\s*:/g)].at(-1)?.[1] : undefined;
  const steps = item.pieces.flatMap((p) => (p.t === "step" ? p.step : []));
  const first = item.before === item.after && steps.length > 0;
  const what = writes ? (doing.name === "write_block" ? "Writing the block" : "Writing a change") : first ? "Working out the block" : steps.length ? "Thinking about the next step" : "Thinking";
  const thought = doing.thought.replace(/[*#`]/g, "").trim();
  return (
    <div className="st-now">
      <p><span className="st-wait">{what}{part && <>: <code>{part}</code></>}</span><time aria-hidden="true">{clock(passed)}</time></p>
      {thought && !writes ? <p className="st-thought" aria-hidden="true"><span>{thought}</span></p>
        : first && passed > 8000 && <p className="st-note">The first version takes the longest. It appears in the scene when it is ready.</p>}
    </div>
  );
}
/** Messages that were sent while the assistant works. */
function Waits({ all, busy }: { all: readonly Waiting[]; busy: boolean }) {
  const { talk } = useStudio();
  return (
    <ul className="st-waits" aria-label="Messages that wait">
      {all.map((w) => (
        <li key={w.id}>
          <div><p>{w.text}</p>{w.about.length > 0 && <Marks marks={w.about} />}{w.files.length > 0 && <Files files={w.files} />}<small>{!busy ? "Not sent" : w.steer ? "It reads this at its next step" : "Waits for its turn"}</small></div>
          <button type="button" className="st-tool" aria-label="Take back" title="Take back" onClick={() => talk.unsay(w.id)}><Icon name="cross" /></button>
        </li>
      ))}
      {!busy && <li><button type="button" className="st-button" onClick={() => talk.next()}>Send now</button></li>}
    </ul>
  );
}
const COUNT = new Intl.NumberFormat("en-GB", { notation: "compact", maximumSignificantDigits: 3 });
const sayCost = ({ requests, in: read, cached, out }: NonNullable<Extract<Item, { who: "assistant" }>["cost"]>) =>
  `${requests} ${requests === 1 ? "request" : "requests"}, ${COUNT.format(read)} tokens read${cached ? ` (${COUNT.format(cached)} from the cache)` : ""}, ${COUNT.format(out)} written`;
function Total({ item, mine, undo }: { item: Extract<Item, { who: "assistant" }>; mine: boolean; undo: () => void }) {
  const redo = useDesk((v) => v.redo);
  const before = useDesk((v) => v.text === item.before);
  const { desk, simple } = useStudio();
  const c = useMemo(() => changes(item.before, item.after), [item.before, item.after]);
  const gone = !mine && before && !!redo;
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
  const c = useMemo(() => (before !== undefined && after !== undefined ? changes(before, after) : null), [before, after]);
  const state = !result ? "busy" : result.error || (/^(patch|write)_block$/.test(step.call.name) && !c && !result.text.startsWith("Done")) ? "bad" : "good";
  return (
    <div className="st-step" data-state={state} data-change={c ? "" : undefined}>
      {result ? (
        <Fold summary={words}>
          <pre tabIndex={0}>{step.call.name === "read_block" ? "It got the document as it was at that moment." : result.text.slice(0, 6000)}</pre>
        </Fold>
      ) : (
        <button type="button" disabled><Icon name="next" /><span>{words}</span></button>
      )}
      {result?.image && <Picture className="st-seen" pictures={[result.image]} title="What the assistant saw" label="Show the picture larger"><img src={srcOf(result.image)} alt="" /></Picture>}
      {c && (simple ? <Fold summary="Show what changed"><Diff lines={c.lines} /></Fold> : <Diff lines={c.lines} />)}
    </div>
  );
}
/** Lines out and in, with the part that differs marked. */
export function Diff({ lines }: { lines: ReturnType<typeof changes>["lines"] }) {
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
