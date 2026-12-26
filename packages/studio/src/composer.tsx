/** Where a person writes to the assistant: words, files or speech, and the choice of who answers. */
import "./styles/composer.css";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@ui-sdk/react/command";
import { TriggerMenu, TriggerMenuContent, TriggerMenuGroup, TriggerMenuGroupLabel, TriggerMenuInput, TriggerMenuItem, TriggerMenuList } from "@ui-sdk/react/trigger-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { nameOf, SECTION } from "./actions.ts";
import { partMark, still, type Mark } from "./ai/marks.ts";
import { ACCEPT, attach, MOST_FILES, type Attached } from "./ai/attach.ts";
import { reason } from "./ai/agent.ts";
import { agentId, agentLevels, baseOf, choosing, CLAUDE, FIRST, HOSTED, keyFor, keyLevels, levelOf, missing, modelOf, presetOf, savedSetup, saveSetup, type Choice, type Level, type Setup } from "./ai/keys.ts";
import { logoOf, modelLogo, modelName, sorted } from "./ai/names.ts";
import { fetchModels, modelCache } from "./ai/providers.ts";
import { setupsOf } from "./ai/setups.ts";
import { canHear, LANGUAGES, listen, savedLanguage, saveLanguage, speak, type Hearing } from "./ai/voice.ts";
import { useDesk, useStudio } from "./context.tsx";
import type { StemDoc } from "./model/core.ts";
import { isObj } from "./model/paths.ts";
import { prefs, watchPrefs } from "./model/prefs.ts";
import type { Host } from "./host/host.ts";
import { Icon } from "./icons.tsx";
import { Logo } from "./ui/logo.tsx";
import { AUTO, levelOptions, nameOfChoice, useSetup } from "./settings.tsx";
import { Picture, srcOf } from "./ui/picture.tsx";
import { SelectField } from "./ui/select.tsx";

type ComposerProps = { text: string; setText: (s: string) => void; field: RefObject<HTMLTextAreaElement | null>; /** What is missing before a question can be sent */ lack: string | null; /** Resolves when the answer has ended */ onSend: (s: string, files: Attached[], about: readonly Mark[], how?: "steer" | "queue") => Promise<Sent> };
/** The last words of the answer, and whether it failed before anything happened */
export type Sent = { said: string; failed: boolean };

export function Composer({ text, setText, field, lack, onSend }: ComposerProps) {
  const { desk, talk, host, settings } = useStudio();
  const chat = useSyncExternalStore(talk.subscribe, () => talk.view);
  const doc = useDesk((v) => v.doc);
  const marks = useMemo(() => still(chat.marks, doc), [chat.marks, doc]);
  const selected = useDesk((v) => (v.selected && v.selected !== "block" ? v.selected : null));
  // What is marked and selected stands there once
  const picked = selected && !marks.some((m) => m.path === selected && !m.text) ? nameOf(doc, selected) : null;
  /** The list after @ takes Enter while it is open */
  const choosesPart = useRef(false);
  const [files, showFiles] = useState<Attached[]>(talk.files);
  // They wait with the conversation, also while another one is on the screen
  const setFiles = (f: Attached[] | ((now: Attached[]) => Attached[])) => showFiles((talk.files = typeof f === "function" ? f(talk.files) : f));
  const [reading, setReading] = useState(0);
  const [bad, setBad] = useState("");
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  // What is in the box now, for work that ends later
  const box = useRef({ text, files, marks, reading });
  box.current = { text, files, marks, reading };
  const voice = useVoice(host, (s) => {
    setText(text.trim() ? `${text.trim()} ${s}` : s);
    requestAnimationFrame(() => field.current?.focus());
  }, async (s, mine) => {
    while (box.current.reading) {
      await new Promise((r) => setTimeout(r, 100));
      if (!mine()) return "";
    }
    const { files, marks } = box.current;
    setFiles([]);
    talk.unpoint();
    return (await submit(s, files, marks, "")).said;
  });
  /** A question that failed at once comes back to the box, unless something new is there */
  const submit = async (s: string, files: Attached[], about: readonly Mark[], typed: string) => {
    const sent = await onSend(s, files, about);
    if (sent.failed && !box.current.text && !box.current.files.length && !talk.view.marks.length && !box.current.reading) {
      setText(typed || (files.length ? s : ""));
      setFiles(files);
      about.forEach((m) => talk.point(m));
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
  const { meanwhile } = useSyncExternalStore(watchPrefs, prefs);
  /** `other`: the way that is not the usual one */
  const send = (other = false) => {
    if (!ready) return;
    if (lack) return settings();
    const s = text.trim() || "Use what I attached for this block.";
    setText("");
    setFiles([]);
    setBad("");
    talk.unpoint();
    if (chat.busy) void onSend(s, files, marks, (meanwhile === "steer") !== other ? "steer" : "queue");
    else void submit(s, files, marks, s);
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
        {(picked || marks.length > 0 || files.length > 0 || reading > 0) && (
          <ul className="st-chips" aria-label="Goes with your message">
            {picked && <li data-of="selected"><Icon name="pen" /><span title={`Selected: ${picked}`}>{picked}</span>
              <button type="button" aria-label={`Remove ${picked}`} onClick={() => (desk.select(null), field.current?.focus())}><Icon name="cross" /></button></li>}
            {marks.map((m) => <li key={`${m.path} ${m.text ?? ""}`}><MarkSign mark={m} />
              <button type="button" aria-label={`Remove ${m.name}`} onClick={() => {
                talk.unpoint(chat.marks.find((x) => x.text === m.text && x.name === m.name && still([x], doc)[0]?.path === m.path));
                setText(text.replaceAll(`@${m.name} `, `${m.name} `));
                field.current?.focus();
              }}><Icon name="cross" /></button></li>)}
            {files.map((f) => <li key={f.id}><FileMark file={f} /><span title={f.note ? `${f.name}. ${f.note}` : f.name}>{f.name}{f.note && <small>{f.note}</small>}</span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => (setFiles(files.filter((x) => x !== f)), field.current?.focus())}><Icon name="cross" /></button></li>)}
            {reading > 0 && <li role="status">Reading the file</li>}
          </ul>
        )}
        {speaks ? <Speaking voice={voice} host={host} /> : (
          <TriggerMenu triggers={AT} loop onOpenChange={(open) => void (choosesPart.current = open)} onSelect={(path) => talk.point(partMark(doc, path, nameOf(doc, path)))}>
          <TriggerMenuInput ref={field} rows={1} value={text} aria-label="Message to the assistant" placeholder={over ? "Drop the file here" : chat.busy ? "Add something while it works" : chat.items.length ? "Ask for the next change" : "What should this block show?"} title="Type @ to point at a part of the block" onChange={(e) => setText(e.target.value)}
            onPaste={(e) => e.clipboardData.files.length && (e.preventDefault(), void add(e.clipboardData.files))}
            onKeyDown={(e) => e.key === "Enter" && !choosesPart.current && !e.shiftKey && !e.nativeEvent.isComposing && (e.preventDefault(), send(e.ctrlKey || e.metaKey))} />
            <TriggerMenuContent className="menu st-mentions" side="top" align="start" sideOffset={14} aria-label="Parts of the block">
              <TriggerMenuList><Mentions doc={doc} /></TriggerMenuList>
            </TriggerMenuContent>
          </TriggerMenu>
        )}
        <div className="st-composer-tools">
          <input ref={input} type="file" multiple hidden accept={ACCEPT} onChange={(e) => (void add(e.target.files ?? []), (e.target.value = ""))} />
          <button type="button" className="st-tool" aria-label="Attach a file" title="Attach a picture, a PDF or a text file" onClick={() => input.current?.click()}><Icon name="clip" /></button>
          {voice.can && <>
            <button type="button" className="st-tool" disabled={speaks} aria-label="Dictate" title="Dictate: speak, then check the text" onClick={() => void voice.start(false)}><Icon name="mic" /></button>
            <button type="button" className="st-tool" disabled={(speaks && !voice.hands) || (chat.busy && !speaks)} aria-pressed={speaks && voice.hands} aria-label="Voice conversation" title="Voice conversation: speak, without the keyboard" onClick={() => (speaks ? voice.end() : lack ? settings() : void voice.start(true))}><Icon name="wave" /></button>
          </>}
          <span className="st-pickers"><ModelPicker lack={lack} />{!lack && <LevelPicker />}</span>
          {chat.busy && <button type="button" className="st-send" aria-label="Stop" title="Stop" onClick={() => (voice.end(), talk.stop())}><Icon name="stop" /></button>}
          {(!chat.busy || ready) && <button type="submit" className="st-send" aria-label="Send" title={!chat.busy ? "Send (Enter)" : meanwhile === "steer" ? "Steer (Enter). Ctrl Enter puts it in the queue" : "Queue (Enter). Ctrl Enter steers"} disabled={!ready || speaks}><Icon name="send" /></button>}
        </div>
      </div>
    </form>
  );
}
const FileMark = ({ file }: { file: Attached }) => file.kind !== "text" && file.pictures[0] ? <img src={srcOf(file.pictures[0])} alt="" /> : <Icon name="page" />;
const MarkSign = ({ mark: m }: { mark: Mark }) => <><Icon name={m.text ? "page" : "pen"} /><span title={m.text ?? m.path}>{m.name}</span></>;
/** What a message that was sent is about */
export const Marks = ({ marks }: { marks: readonly Mark[] }) => <ul className="st-chips" aria-label="About">{marks.map((m, i) => <li key={i}><MarkSign mark={m} /></li>)}</ul>;
const AT = [{ char: "@", type: "part" }];
/** What can stand after @, in the order in which people look for it */
const POINTED = ["nodes", "params", "plots", "readouts", "equations", "story", "vars", "states", "fields", "events"] as const;
function Mentions({ doc }: { doc: StemDoc }) {
  return <>{POINTED.map((section) => {
    const all = (doc as unknown as Record<string, unknown>)[section];
    const keys = all && typeof all === "object" ? Object.keys(all) : [];
    return keys.length > 0 && (
      <TriggerMenuGroup key={section}>
        <TriggerMenuGroupLabel>{SECTION[section] ?? "Parts"}</TriggerMenuGroupLabel>
        {keys.map((k) => {
          const path = `${section}.${k}`;
          const name = nameOf(doc, path);
          const more = (all as Record<string, unknown>)[k];
          const say = isObj(more) ? [more.label, more.title, more.type].find((x) => typeof x === "string" && x !== name && !/[${]/.test(x)) as string | undefined : undefined;
          return <TriggerMenuItem key={path} value={path} label={name} keywords={say ? [say] : undefined}><span>{name}</span>{say && <small>{say}</small>}</TriggerMenuItem>;
        })}
      </TriggerMenuGroup>
    );
  })}</>;
}
/** The files of a message that was sent */
export function Files({ files }: { files: readonly Attached[] }) {
  return <ul className="st-chips" aria-label="Attached">{files.map((f) => <li key={f.id}>{f.pictures.length ? <Picture className="st-chip" pictures={f.pictures} title={f.name} label={`Show ${f.name}`}><FileMark file={f} /><span>{f.name}</span></Picture> : <><FileMark file={f} /><span title={f.name}>{f.name}</span></>}</li>)}</ul>;
}

// ------------------------------------------------------------------ who answers

export type Entry = { model: string; label: string };
type Who = { provider: Choice; name: string; /** What the person wants in the list */ entries: Entry[]; /** All that there are */ every: Entry[]; levels: (model: string) => readonly Level[] };
const LONG = 60;

/** Gets the list of a provider with a key, once. Gives a way to stop */
export function loadModels(setup: Setup, done: () => void): (() => void) | undefined {
  const base = baseOf(setup);
  if (agentId(setup.provider) || setup.provider === "claude" || setup.provider === "hosted" || missing({ ...setup, models: { ...setup.models, [setup.provider]: "any" } }) || modelCache.has(base)) return undefined;
  const stop = new AbortController();
  void fetchModels({ base, providerId: setup.provider, key: keyFor(setup) || undefined, signal: stop.signal }).then((list) => (modelCache.set(base, list), done()), () => {});
  return () => stop.abort();
}
/** The assistants that are ready, and what they have. The programs are asked only when somebody opens a list */
export function useWho() {
  const { host } = useStudio();
  const setup = useSetup() ?? FIRST;
  const setups = useMemo(() => host.agents && setupsOf(host.agents, (url) => host.visit?.(url)), [host]);
  const agents = useSyncExternalStore(setups?.subscribe ?? never, () => setups?.view ?? null);
  const { models: shown } = useSyncExternalStore(watchPrefs, prefs);
  const given: Omit<Who, "entries">[] = [
    ...(agents?.list ?? []).filter((a) => a.found && a.signedIn !== "no").map((a): Omit<Who, "entries"> => ({ provider: `agent:${a.id}`, name: a.name, every: [{ model: "", label: AUTO }, ...a.models.map((m) => ({ model: m.id, label: modelName(m.id, m.name) }))], levels: (m) => agentLevels(a, m) })),
    ...(HOSTED ? [{ provider: "hosted" as const, name: nameOfChoice("hosted"), every: [], levels: () => [] }] : []),
    ...(setup.added ?? []).filter((provider) => !missing({ ...setup, provider, models: { ...setup.models, [provider]: "any" } })).map((provider): Omit<Who, "entries"> => {
      const own = modelOf({ ...setup, provider });
      const list = provider === "claude" ? CLAUDE : modelCache.get(baseOf({ ...setup, provider })) ?? [];
      return { provider, name: nameOfChoice(provider), every: [...(own && !list.some((m) => m.id === own) ? [{ model: own, label: modelName(own) }] : []), ...list.map((m) => ({ model: m.id, label: modelName(m.id, m.name) }))], levels: (model) => keyLevels({ ...setup, provider, models: { ...setup.models, [provider]: model } }) };
    }),
  ];
  const all = given.map((w): Who => {
    const { stars, rest } = sorted(w.every.filter((e) => e.model), shown[w.provider]);
    return { ...w, entries: [...w.every.filter((e) => !e.model), ...stars, ...rest] };
  });
  const look = () => void (setups && !setups.view.list.length && !setups.view.loading && setups.look());
  // Before the programs were asked, the usual levels
  const levels = all.find((w) => w.provider === setup.provider)?.levels(modelOf(setup)) ?? (agentId(setup.provider) ? agentLevels(undefined, "") : keyLevels(setup));
  return { setup, agents, all, look, levels };
}

function ModelPicker({ lack }: { lack: string | null }) {
  const { host, settings } = useStudio();
  const { setup, agents, all, look } = useWho();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [, loaded] = useState(0);
  const now = modelOf(setup);
  const who = lack ? undefined : all.find((w) => w.provider === setup.provider);
  useEffect(() => {
    if (!open) return;
    look();
    return loadModels(setup, () => loaded((n) => n + 1));
  }, [open, setup.provider]); // eslint-disable-line react-hooks/exhaustive-deps

  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = (who?.entries ?? []).filter((e) => words.every((w) => `${e.label} ${e.model}`.toLowerCase().includes(w)));
  const model = now && (who?.every.find((e) => e.model === now)?.label ?? modelName(now, CLAUDE.find((c) => c.id === now)?.name));
  const first = presetOf(setup, setup.provider).model;
  const fresh = () => savedSetup(!!host.agents) ?? FIRST;
  const choose = (value: string) => {
    const e = who?.entries.find((x) => `m ${x.model}` === value);
    if (!e || !who) return;
    const s = fresh();
    const { provider } = who;
    const known = modelCache.get(baseOf({ ...s, provider }))?.find((m) => m.id === e.model)?.sees;
    // What one model can see, and how it can think, says nothing about the next
    const sees = known ?? (s.models[provider] === e.model ? s.seesBy?.[provider] : undefined);
    const level = s.levels?.[provider];
    saveSetup({ ...s, provider, models: { ...s.models, [provider]: e.model }, seesBy: { ...s.seesBy, [provider]: sees }, levels: { ...s.levels, [provider]: level && who.levels(e.model).includes(level) ? level : undefined } });
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={(o) => (setOpen(o), setQ(""))}>
      <PopoverTrigger className="st-picker" aria-label={lack ? "Choose the assistant and AI model" : `AI model: ${nameOfChoice(setup.provider)}${model ? `, ${model}` : ""}`} title="Assistant and AI model">
        {!lack && <Logo name={modelLogo(setup.provider, now, model)} />}<span>{lack ? "Choose an assistant" : model || nameOfChoice(setup.provider)}</span><Icon name="down" />
      </PopoverTrigger>
      <PopoverContent className="ui-popup st-models" side="top" align="end" sideOffset={6} collisionPadding={8} aria-label="Assistant and AI model">
        {all.length > 0 && <div className="st-models-who" role="group" aria-label="Assistant">
          {all.map((w) => <button key={w.provider} type="button" aria-pressed={w === who} onClick={() => (saveSetup(choosing(fresh(), w.provider)), setQ(""))}><Logo name={logoOf(w.provider)} />{w.name}</button>)}
        </div>}
        {who && who.entries.length > 0 && <Command filter={false} query={q} onQueryChange={setQ} onAction={(v) => choose(String(v))}>
          {who.entries.length > 8 && <CommandInput placeholder="Find an AI model" aria-label="Find an AI model" />}
          <CommandList aria-label={`AI models of ${who.name}`}>
            <CommandEmpty>No AI model has this name.</CommandEmpty>
            {found.slice(0, LONG).map((e) => <CommandItem key={e.model} value={`m ${e.model}`} label={e.label} data-now={e.model === now ? "" : undefined}><Logo name={modelLogo(who.provider, e.model, e.label)} /><span>{e.label}{e.model === first && <small>Default</small>}{e.model === now && <span className="said"> (in use)</span>}</span>{e.model === now && <Icon name="tick" />}</CommandItem>)}
            {found.length > LONG && <p className="ui-more">Showing {LONG} of {found.length}. Type to narrow.</p>}
          </CommandList>
        </Command>}
        {agents?.loading && !agents.list.length ? <p className="st-note" role="status">Looking for assistants on this computer.</p>
          : !all.length ? <p className="st-note">No assistant is ready. Set one up in Settings.</p> : !who && <p className="st-note">Choose who helps you.</p>}
        {agents?.error && <p className="st-bad" role="alert">{agents.error}</p>}
        <button type="button" className="st-swap" onClick={() => (setOpen(false), settings())}><Icon name="gear" />Assistants and defaults</button>
      </PopoverContent>
    </Popover>
  );
}
function LevelPicker() {
  const { host } = useStudio();
  const { setup, look, levels } = useWho();
  if (!levels.length) return null;
  const now = levelOf(setup);
  const set = (v: string) => {
    const s = savedSetup(!!host.agents) ?? FIRST;
    saveSetup({ ...s, levels: { ...s.levels, [s.provider]: v === "auto" ? undefined : (v as Level) } });
  };
  return <SelectField bare side="top" className="st-picker st-level-picker" aria-label="Thinking level" value={now ?? "auto"} options={levelOptions(levels, now, setup.provider).map((o) => (o.value === "auto" ? { ...o, label: "Auto" } : o))} onOpen={look} onValueChange={set} />;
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
        const { aloud, speed } = prefs();
        if (!aloud) continue;
        const voice = speak(answer, l.language, speed);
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
