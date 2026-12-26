/** Where a person writes to the assistant: words, files or speech, and the choice of who answers. */
import "./styles/composer.css";
import { Command, CommandEmpty, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandList } from "@ui-sdk/react/command";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { nameOf } from "./actions.ts";
import { ACCEPT, attach, MOST_FILES, type Attached } from "./ai/attach.ts";
import { reason } from "./ai/agent.ts";
import { baseOf, CLAUDE, FIRST, HOSTED, keyFor, missing, modelOf, savedSetup, saveSetup, type Choice, type Setup } from "./ai/keys.ts";
import { fetchModels, modelCache } from "./ai/providers.ts";
import { setupsOf } from "./ai/setups.ts";
import { canHear, LANGUAGES, listen, savedLanguage, saveLanguage, speak, type Hearing } from "./ai/voice.ts";
import { useDesk, useStudio } from "./context.tsx";
import type { AgentInfo, Host } from "./host/host.ts";
import { Icon } from "./icons.tsx";
import { nameOfChoice, useSetup } from "./settings.tsx";
import { SelectField } from "./ui/select.tsx";

type ComposerProps = { text: string; setText: (s: string) => void; field: RefObject<HTMLTextAreaElement | null>; /** What is missing before a question can be sent */ lack: string | null; /** Resolves when the answer has ended */ onSend: (s: string, files: Attached[]) => Promise<Sent> };
/** The last words of the answer, and whether it failed before anything happened */
export type Sent = { said: string; failed: boolean };

export function Composer({ text, setText, field, lack, onSend }: ComposerProps) {
  const { talk, host, settings } = useStudio();
  const chat = useSyncExternalStore(talk.subscribe, () => talk.view);
  const selected = useDesk((v) => (v.selected && v.selected !== "block" ? nameOf(v.doc, v.selected) : null));
  const [files, setFiles] = useState<Attached[]>([]);
  const [reading, setReading] = useState(0);
  const [bad, setBad] = useState("");
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  // What is in the box now, for work that ends later
  const box = useRef({ text, files, reading });
  box.current = { text, files, reading };
  const voice = useVoice(host, (s) => {
    setText(text.trim() ? `${text.trim()} ${s}` : s);
    requestAnimationFrame(() => field.current?.focus());
  }, async (s, mine) => {
    while (box.current.reading) {
      await new Promise((r) => setTimeout(r, 100));
      if (!mine()) return "";
    }
    const { files } = box.current;
    setFiles([]);
    return (await submit(s, files, "")).said;
  });
  /** A question that failed at once comes back to the box, unless something new is there */
  const submit = async (s: string, files: Attached[], typed: string) => {
    const sent = await onSend(s, files);
    if (sent.failed && !box.current.text && !box.current.files.length && !box.current.reading) {
      setText(typed || (files.length ? s : ""));
      setFiles(files);
    }
    return sent;
  };
  // The microphone never stays on behind another panel
  const { end } = voice;
  const speaks = voice.state.s !== "off";
  useEffect(() => {
    if (!speaks || !form.current) return;
    const seen = new IntersectionObserver(([e]) => !e.isIntersecting && end());
    seen.observe(form.current);
    return () => seen.disconnect();
  }, [speaks]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "0";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text, field, voice.state.s]);

  const add = async (list: Iterable<File>) => {
    const all = [...list];
    if (!all.length) return;
    setBad("");
    const room = Math.max(0, MOST_FILES - files.length - reading);
    if (all.length > room) setBad(`Attach up to ${MOST_FILES} files.`);
    const some = all.slice(0, room);
    setReading((n) => n + some.length);
    for (const f of some) {
      try {
        const got = await attach(f);
        setFiles((now) => [...now, got]);
      } catch (e) {
        setBad(`${reason(e)}.`);
      }
      setReading((n) => n - 1);
    }
  };
  const ready = !!(text.trim() || files.length) && !reading;
  const send = () => {
    if (!ready || chat.busy) return;
    if (lack) return settings();
    const s = text.trim() || "Use what I attached for this block.";
    setText("");
    setFiles([]);
    setBad("");
    void submit(s, files, s);
  };
  return (
    <form ref={form} className="st-composer" data-over={over || undefined} onSubmit={(e) => (e.preventDefault(), send())}
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && (e.preventDefault(), e.stopPropagation(), setOver(true))}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        setOver(false);
        if (!e.dataTransfer.files.length) return;
        // Elsewhere a dropped file opens as a block
        e.preventDefault();
        e.stopPropagation();
        void add(e.dataTransfer.files);
      }}>
      {chat.terminal && <p className="st-note" role="status">Your terminal is using the block. Wait for it to finish, or press Stop.</p>}
      {(bad || voice.bad) && <p className="st-bad" role="alert">{bad || voice.bad}</p>}
      <div className="st-composer-box">
        {(selected || files.length > 0 || reading > 0) && (
          <ul className="st-chips" aria-label="Goes with your message">
            {selected && <li><Icon name="pen" /><span title={`Selected: ${selected}`}>{selected}</span></li>}
            {files.map((f) => <li key={f.id}><FileMark file={f} /><span title={f.note ? `${f.name}. ${f.note}` : f.name}>{f.name}{f.note && <small>{f.note}</small>}</span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => (setFiles(files.filter((x) => x !== f)), field.current?.focus())}><Icon name="cross" /></button></li>)}
            {reading > 0 && <li role="status">Reading the file</li>}
          </ul>
        )}
        {speaks ? <Speaking voice={voice} host={host} /> : (
          <textarea ref={field} rows={1} value={text} aria-label="Message to the assistant" placeholder={over ? "Drop the file here" : chat.items.length ? "Ask for the next change" : "What should this block show?"} onChange={(e) => setText(e.target.value)}
            onPaste={(e) => e.clipboardData.files.length && (e.preventDefault(), void add(e.clipboardData.files))}
            onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && (e.preventDefault(), send())} />
        )}
        <div className="st-composer-tools">
          <input ref={input} type="file" multiple hidden accept={ACCEPT} onChange={(e) => (void add(e.target.files ?? []), (e.target.value = ""))} />
          <button type="button" className="st-tool" aria-label="Attach a file" title="Attach a picture, a PDF or a text file" onClick={() => input.current?.click()}><Icon name="clip" /></button>
          {voice.can && <>
            <button type="button" className="st-tool" disabled={speaks || chat.busy} aria-label="Dictate" title="Dictate: speak, then check the text" onClick={() => void voice.start(false)}><Icon name="mic" /></button>
            <button type="button" className="st-tool" disabled={(speaks && !voice.hands) || (chat.busy && !speaks)} aria-pressed={speaks && voice.hands} aria-label="Voice conversation" title="Voice conversation: speak, and hear the answer" onClick={() => (speaks ? voice.end() : lack ? settings() : void voice.start(true))}><Icon name="wave" /></button>
          </>}
          <ModelPicker lack={lack} />
          {chat.busy ? <button type="button" className="st-send" aria-label="Stop" title="Stop" onClick={() => (voice.end(), talk.stop())}><Icon name="stop" /></button>
            : <button type="submit" className="st-send" aria-label="Send" title="Send (Enter)" disabled={!ready || speaks}><Icon name="send" /></button>}
        </div>
      </div>
    </form>
  );
}
const FileMark = ({ file }: { file: Attached }) => file.kind !== "text" && file.pictures[0] ? <img src={`data:${file.pictures[0].mime};base64,${file.pictures[0].base64}`} alt="" /> : <Icon name="page" />;
/** The files of a message that was sent */
export function Files({ files }: { files: readonly Attached[] }) {
  return <ul className="st-chips" aria-label="Attached">{files.map((f) => <li key={f.id}><FileMark file={f} /><span title={f.name}>{f.name}</span></li>)}</ul>;
}

// ------------------------------------------------------------------ who answers

type Entry = { value: string; provider: Choice; model: string; label: string; words: string };
type Group = { name: string; say?: string; entries: Entry[] };
const entry = (provider: Choice, model: string, label: string): Entry => ({ value: `${provider} ${model}`, provider, model, label, words: `${nameOfChoice(provider)} ${label} ${model}`.toLowerCase() });
const agentGroup = (a: AgentInfo): Group => ({ name: a.name, entries: [entry(`agent:${a.id}`, "", `Default of ${a.name}`), ...a.models.map((m) => entry(`agent:${a.id}`, m.id, m.name))] });
const LONG = 60;

function ModelPicker({ lack }: { lack: string | null }) {
  const { host, settings } = useStudio();
  const saved = useSetup();
  const setup = saved ?? FIRST;
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const setups = useMemo(() => host.agents && setupsOf(host.agents, (url) => host.visit?.(url)), [host]);
  const agents = useSyncExternalStore(setups?.subscribe ?? never, () => setups?.view ?? null);
  const [, loaded] = useState(0);
  const now = modelOf(setup);
  useEffect(() => {
    if (!open) return;
    if (setups && !setups.view.list.length && !setups.view.loading) void setups.look();
    // The lists of the providers with a key, once each
    const stop = new AbortController();
    for (const provider of setup.added ?? []) {
      const of: Setup = { ...setup, provider };
      const base = baseOf(of);
      if (provider === "claude" || missing({ ...of, models: { ...of.models, [provider]: "any" } }) || modelCache.has(base)) continue;
      void fetchModels({ base, providerId: provider, key: keyFor(of) || undefined, signal: stop.signal }).then((list) => (modelCache.set(base, list), loaded((n) => n + 1)), () => {});
    }
    return () => stop.abort();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups: Group[] = [
    ...(agents?.list ?? []).filter((a) => a.found && a.signedIn !== "no").map(agentGroup),
    ...(HOSTED ? [{ name: nameOfChoice("hosted"), entries: [entry("hosted", "", nameOfChoice("hosted"))] }] : []),
    ...(setup.added ?? []).filter((provider) => !missing({ ...setup, provider, models: { ...setup.models, [provider]: "any" } })).map((provider): Group => {
      const own = modelOf({ ...setup, provider });
      const list = provider === "claude" ? CLAUDE : modelCache.get(baseOf({ ...setup, provider })) ?? [];
      return { name: nameOfChoice(provider), say: "with your key", entries: [...(own && !list.some((m) => m.id === own) ? [entry(provider, own, own)] : []), ...list.map((m) => entry(provider, m.id, m.name ?? m.id))] };
    }),
  ];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = groups.map((g) => ({ ...g, entries: g.entries.filter((e) => words.every((w) => e.words.includes(w))) })).filter((g) => g.entries.length);
  const current = groups.flatMap((g) => g.entries).find((e) => e.provider === setup.provider && e.model === now);
  const model = current?.model === "" ? "" : current?.label ?? CLAUDE.find((c) => c.id === now)?.name ?? now;
  const choose = (value: string) => {
    const e = groups.flatMap((g) => g.entries).find((x) => x.value === value);
    if (!e) return;
    const s = savedSetup(!!host.agents) ?? FIRST;
    const known = modelCache.get(baseOf({ ...s, provider: e.provider }))?.find((m) => m.id === e.model)?.sees;
    // What one model can see says nothing about the next
    const sees = known ?? (s.models[e.provider] === e.model ? s.seesBy?.[e.provider] : undefined);
    saveSetup({ ...s, provider: e.provider, models: { ...s.models, ...(e.provider === "hosted" ? {} : { [e.provider]: e.model }) }, seesBy: { ...s.seesBy, [e.provider]: sees } });
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={(o) => (setOpen(o), setQ(""))}>
      <PopoverTrigger className="st-picker" aria-label={lack ? "Choose the assistant and AI model" : `AI model: ${nameOfChoice(setup.provider)}${model ? `, ${model}` : ""}`} title="Assistant and AI model">
        <span>{lack ? "Choose an assistant" : model || nameOfChoice(setup.provider)}</span><Icon name="down" />
      </PopoverTrigger>
      <PopoverContent className="ui-popup st-models" side="top" align="end" sideOffset={6} collisionPadding={8} aria-label="Assistant and AI model">
        <Command filter={false} query={q} onQueryChange={setQ} onAction={(v) => choose(String(v))}>
          <CommandInput placeholder="Find an AI model" aria-label="Find an AI model" />
          <CommandList aria-label="AI models">
            {!agents?.loading && <CommandEmpty>{groups.length ? "No AI model has this name." : "No assistant is ready. Set one up in Settings."}</CommandEmpty>}
            {found.map((g) => (
              <CommandGroup key={g.name + (g.say ?? "")}>
                <CommandGroupLabel>{g.name}{g.say && <small> {g.say}</small>}</CommandGroupLabel>
                {g.entries.slice(0, LONG).map((e) => <CommandItem key={e.value} value={e.value} label={e.label} data-now={e === current && !lack ? "" : undefined}><span>{e.label}{e === current && !lack && <span className="said"> (in use)</span>}</span>{e === current && !lack && <Icon name="tick" />}</CommandItem>)}
                {g.entries.length > LONG && <p className="ui-more">Showing {LONG} of {g.entries.length}. Type to narrow.</p>}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
        {agents?.loading && !agents.list.length && <p className="st-note" role="status">Looking for assistants on this computer.</p>}
        {agents?.error && <p className="st-bad" role="alert">{agents.error}</p>}
        <button type="button" className="st-swap" onClick={() => (setOpen(false), settings())}><Icon name="gear" />Add or set up assistants</button>
      </PopoverContent>
    </Popover>
  );
}
const never = () => () => {};

// ------------------------------------------------------------------ voice

type VoiceState =
  | { s: "off" }
  /** The recognition has to be loaded first, and the person has to agree */
  | { s: "ask" } | { s: "loading"; part: number }
  | { s: "starting" } | { s: "listening" } | { s: "writing" } | { s: "waiting" } | { s: "speaking" };
type Voice = ReturnType<typeof useVoice>;

function useVoice({ speech }: Host, onText: (s: string) => void, onSend: (s: string, mine: () => boolean) => Promise<string>) {
  const [state, setState] = useState<VoiceState>({ s: "off" });
  const [hands, setHands] = useState(false);
  const [bad, setBad] = useState("");
  const [language, setLanguage] = useState(savedLanguage);
  const meter = useRef<HTMLSpanElement>(null);
  const live = useRef({ language, onText, onSend, run: 0, hearing: null as Hearing | null, quiet: null as (() => void) | null });
  Object.assign(live.current, { language, onText, onSend });
  const end = () => {
    const l = live.current;
    l.run++;
    l.hearing?.cancel();
    l.quiet?.();
    l.hearing = l.quiet = null;
    setState({ s: "off" });
  };
  useEffect(() => {
    const l = live.current;
    return () => {
      l.run++;
      l.hearing?.cancel();
      l.quiet?.();
    };
  }, []);
  const go = async (byHand: boolean) => {
    const l = live.current;
    const run = ++l.run;
    const mine = () => l.run === run;
    const set = (s: VoiceState) => mine() && setState(s);
    let empty = 0;
    try {
      do {
        set({ s: "starting" });
        const hearing = await listen(speech, {
          language: () => l.language, hands: byHand,
          onLevel: (x) => meter.current?.style.setProperty("--level", String(Math.min(1, x * 9))),
          onWriting: () => set({ s: "writing" }),
        });
        if (!mine()) return hearing.cancel();
        l.hearing = hearing;
        set({ s: "listening" });
        const s = await hearing.text;
        if (!mine()) return;
        l.hearing = null;
        if (!byHand) {
          if (s) l.onText(s);
          else setBad("I heard nothing. Check your microphone.");
          return setState({ s: "off" });
        }
        if (!s) {
          // Nobody is there any more
          if (++empty < 2) continue;
          return setState({ s: "off" });
        }
        empty = 0;
        set({ s: "waiting" });
        const answer = await l.onSend(s, mine);
        if (!mine()) return;
        if (!answer) return setState({ s: "off" });
        const voice = speak(answer, l.language);
        l.quiet = voice.stop;
        set({ s: "speaking" });
        await voice.done;
        l.quiet = null;
      } while (mine());
    } catch (e) {
      if (!mine()) return;
      setBad(`${reason(e)}.`);
      setState({ s: "off" });
    }
  };
  const start = async (byHand: boolean) => {
    setBad("");
    setHands(byHand);
    const run = ++live.current.run;
    if (speech) {
      setState({ s: "starting" });
      const there = await speech.ready().catch(() => false);
      if (live.current.run !== run) return;
      if (!there) return setState({ s: "ask" });
    }
    await go(byHand);
  };
  const load = async () => {
    const run = ++live.current.run;
    setState({ s: "loading", part: 0 });
    try {
      await speech!.load((part) => live.current.run === run && setState({ s: "loading", part }));
      if (live.current.run === run) await go(hands);
    } catch (e) {
      console.warn(e);
      if (live.current.run !== run) return;
      setBad("The speech recognition did not load. Check your connection and try again.");
      setState({ s: "off" });
    }
  };
  return {
    can: canHear(speech), state, hands, bad, meter, language, start, load, end,
    /** Ends the sentence now, or the reading */
    next: () => (live.current.hearing ? live.current.hearing.stop() : live.current.quiet?.()),
    speakIn: (s: string) => {
      setLanguage(s);
      saveLanguage(s);
      live.current.language = s;
      // A browser takes the language at the start
      if (!speech && live.current.hearing) {
        live.current.hearing.cancel();
        live.current.hearing = null;
        void go(hands);
      }
    },
  };
}

const SAY: Record<VoiceState["s"], string> = { off: "", ask: "", loading: "Loading the speech recognition", starting: "Turning on the microphone", listening: "Listening", writing: "Writing what you said", waiting: "The assistant is working", speaking: "Reading the answer" };
function Speaking({ voice, host }: { voice: Voice; host: Host }) {
  const { state } = voice;
  const box = useRef<HTMLDivElement>(null);
  // The field that had the cursor is gone
  useEffect(() => box.current?.focus(), []);
  return (
    <div ref={box} tabIndex={-1} className="st-speaking" onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), voice.end())}>
      {state.s === "ask" ? <>
        <p>Speech recognition needs a download of {host.speech?.megabytes} MB, once. After that your voice stays on this computer.</p>
        <span><button type="button" className="st-button st-main" onClick={() => void voice.load()}>Download</button><button type="button" className="st-swap" onClick={voice.end}>Cancel</button></span>
      </> : <>
        <p role="status">{(state.s === "listening" || state.s === "speaking") && <span ref={voice.meter} className="st-level" data-s={state.s} aria-hidden="true"><i /><i /><i /><i /><i /></span>}{SAY[state.s]}</p>
        {state.s === "loading" && <progress value={state.part} max={1} aria-label="Download" />}
        {!host.speech && state.s === "listening" && <small>Your browser may send your voice to its maker.</small>}
        <span>
          {state.s === "listening" && <button type="button" className="st-button" onClick={voice.next}>Done</button>}
          {state.s === "speaking" && <button type="button" className="st-button" onClick={voice.next}>Skip</button>}
          <button type="button" className="st-swap" onClick={voice.end}>{voice.hands ? "End" : "Cancel"}</button>
          {state.s !== "loading" && <SelectField aria-label="Language you speak" value={voice.language} options={LANGUAGES} onValueChange={voice.speakIn} />}
        </span>
      </>}
    </div>
  );
}
