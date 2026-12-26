import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import "./styles/assistant.css";
import { Agents, names } from "./agents.tsx";
import { REPO } from "./host/host.ts";
import { Copy } from "./ui/copy.tsx";
import { Fold } from "./ui/fold.tsx";
import { CheckField, ComboField, SelectField, type ComboOption, type SelectOption } from "./ui/select.tsx";
import { agentId, baseOf, FIRST, CLAUDE, HOSTED, keyFor, keyIsKept, savedSetup, missing, modelOf, owner, saveKey, saveSetup, seesOf, type Choice, type Setup } from "./ai/keys.ts";
import { fetchModels, pickDefaultModel, providerById, PROVIDERS, type ModelEntry } from "./ai/providers.ts";
import { sayStep, type Item, type Step } from "./ai/talk.ts";
import { useDesk, useStudio } from "./context.tsx";
import { Icon } from "./icons.tsx";
import { nameOf } from "./actions.ts";
import { compare } from "./model/lines.ts";

const IDEAS = ["Make a question before the answer is shown", "Use numbers from our textbook: mass 2 kg, spring 50 N/m", "Explain this in three short steps for grade 10"];
const ADVANCED = ["Add a second spring below the first", "Make a pendulum with a damper", "Explain what happens when the mass doubles"];

export function Assistant() {
  const { talk, host, simple } = useStudio();
  const chat = useSyncExternalStore(talk.subscribe, () => talk.view);
  const [saved, setSetup] = useState(() => savedSetup(!!host.agents));
  const setup = saved ?? FIRST;
  const agent = agentId(setup.provider);
  const lack = !saved && host.agents ? "Choose an assistant" : missing(setup);
  const [settings, setSettings] = useState(!!lack && !chat.items.length);
  const [text, setText] = useState("");
  const selected = useDesk((v) => (v.selected && v.selected !== "block" ? nameOf(v.doc, v.selected) : null));
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const field = useRef<HTMLTextAreaElement>(null);
  // New lines stay in view, unless the person has scrolled up to read
  useEffect(() => {
    if (stick.current) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [chat, settings]);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "0";
    el.style.height = `${Math.min(el.scrollHeight + 2, 160)}px`;
  }, [text, settings]);
  useEffect(() => {
    if (chat.terminal) setSettings(false);
  }, [chat.terminal]);
  const send = (s = text) => {
    if (!s.trim() || chat.busy) return;
    if (lack) return setSettings(true);
    setText("");
    stick.current = true;
    void talk.ask(s, setup);
  };
  const last = chat.items.at(-1);
  const configure = () => setSettings(true);
  const close = () => {
    setSettings(false);
    requestAnimationFrame(() => field.current?.focus());
  };
  if (settings) {
    const props = { busy: chat.busy, done: (s: Setup) => { setSetup(s); close(); }, back: lack && !chat.items.length ? null : close };
    return host.agents ? <Agents setup={setup} {...props}>
      <Settings setup={agent ? { ...setup, provider: FIRST.provider } : setup} {...props} />
    </Agents> : <Settings setup={setup} {...props} />;
  }
  return (
    <div className="st-talk">
      <div className="st-head">
        <span className="st-with">
          {lack ? "Assistant" : agent ? [names[agent], modelOf(setup)].filter(Boolean).join(" · ") : setup.provider === "claude"
            ? CLAUDE.find((c) => c.id === modelOf(setup))?.name ?? modelOf(setup)
            : setup.provider === "hosted"
              ? "Assistant of this site"
              : `${providerById(setup.provider)?.name ?? "Custom"}: ${modelOf(setup)}`}
        </span>
        <span className="st-tools">
          {chat.items.length > 0 && <button type="button" className="st-swap" onClick={() => talk.clear()}>New conversation</button>}
          <button type="button" className="st-tool" aria-label="Settings of the assistant" title="Assistant settings" onClick={configure}><Icon name="gear" /></button>
        </span>
      </div>
      <div className="st-lines" ref={list} role="log" aria-label="Conversation" aria-busy={chat.busy} tabIndex={0} onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}>
        {!chat.items.length && (
          <div className="st-ideas">
            <p>Write what you want to build or change. The assistant works on the block in the scene. You see each step, and you can undo its answer in one go.</p>
            <ul>{(simple ? IDEAS : ADVANCED).map((s) => <li key={s}><button type="button" onClick={() => (setText(s), field.current?.focus())}>{s}</button></li>)}</ul>
          </div>
        )}
        {chat.items.map((item, i) => <Entry key={i} item={item} choose={configure} live={chat.busy && item === last} />)}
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
      {item.desktop && item.end?.why === "error" && <button type="button" className="st-swap" onClick={choose}>Choose another assistant</button>}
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

// ------------------------------------------------------------------ who answers

type McpTab = "claude" | "codex" | "antigravity";
const mcpTabs = (onNpm: boolean): { id: McpTab; name: string; say: string; code: string }[] => onNpm
  ? [
      {
        id: "claude", name: "Claude Code",
        say: "Run once in your project folder.",
        code: "claude mcp add stemblocks -- npx -y @stemblocks/mcp --root . --write",
      },
      {
        id: "codex", name: "Codex",
        say: "Run in your terminal, or add to ~/.codex/config.toml.",
        code: `codex mcp add stemblocks -- npx -y @stemblocks/mcp --root . --write\n\n# ~/.codex/config.toml\n[mcp_servers.stemblocks]\ncommand = "npx"\nargs = ["-y", "@stemblocks/mcp", "--root", ".", "--write"]`,
      },
      {
        id: "antigravity", name: "Antigravity",
        say: "Add to ~/.gemini/config/mcp_config.json (or Plugins > MCP Servers).",
        code: JSON.stringify({ mcpServers: { stemblocks: { command: "npx", args: ["-y", "@stemblocks/mcp", "--root", ".", "--write"] } } }, null, 2),
      },
    ]
  : [
      {
        id: "claude", name: "Claude Code",
        say: "Clone the repository first, then add the local server.",
        code: `git clone ${REPO}\ncd stemblocks && pnpm install\nclaude mcp add stemblocks -- node "$PWD/packages/mcp/src/cli.ts" --root "$PWD" --write`,
      },
      {
        id: "codex", name: "Codex",
        say: "Clone the repository, then run codex mcp add or add to ~/.codex/config.toml.",
        code: `codex mcp add stemblocks -- node "/path/to/stemblocks/packages/mcp/src/cli.ts" --root . --write\n\n# ~/.codex/config.toml\n[mcp_servers.stemblocks]\ncommand = "node"\nargs = ["/path/to/stemblocks/packages/mcp/src/cli.ts", "--root", ".", "--write"]`,
      },
      {
        id: "antigravity", name: "Antigravity",
        say: "Add to ~/.gemini/config/mcp_config.json (or Plugins > MCP Servers).",
        code: JSON.stringify({ mcpServers: { stemblocks: { command: "node", args: ["/path/to/stemblocks/packages/mcp/src/cli.ts", "--root", ".", "--write"] } } }, null, 2),
      },
    ];

const PROVIDER_NOTE: Partial<Record<string, string>> = {
  openai: "Models used by Codex",
  google: "Models used by Antigravity",
  openrouter: "Many providers, one key",
};
const PROVIDER_OPTIONS: SelectOption[] = [
  ...(HOSTED ? [{ value: "hosted", label: "The assistant of this site", note: "No key needed" }] : []),
  ...PROVIDERS.map((p) => ({ value: p.id, label: p.name, ...(PROVIDER_NOTE[p.id] ? { note: PROVIDER_NOTE[p.id] } : {}) })),
  { value: "custom", label: "Another address, or an AI model on this computer", separate: true },
];
const CLAUDE_OPTIONS: SelectOption[] = CLAUDE.map((c) => ({ value: c.id, label: c.name, note: c.say }));

const modelCache = new Map<string, ModelEntry[]>();

function Settings({ setup, done, back, busy }: { setup: Setup; done: (s: Setup) => void; back: (() => void) | null; busy: boolean }) {
  const { host } = useStudio();
  const [s, setS] = useState(setup);
  const [key, setKey] = useState(() => keyFor(setup));
  const [keep, setKeep] = useState(() => keyIsKept(setup));
  const [said, setSaid] = useState<string | null>(null);
  const [mcpTab, setMcpTab] = useState<McpTab>("claude");
  const [models, setModels] = useState<ModelEntry[]>(() => modelCache.get(setup.provider) ?? []);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelNote, setModelNote] = useState<string | null>(null);
  const loadCtrl = useRef<AbortController | null>(null);
  const spec = providerById(s.provider);
  const currentModel = modelOf(s);
  const currentSees = seesOf(s);
  const matchedModel = useMemo(() => models.find((m) => m.id === currentModel.trim()), [models, currentModel]);
  const modelOptions = useMemo<ComboOption[]>(() => models.map((m) => ({ value: m.id, ...(m.name ? { name: m.name } : {}), ...(m.sees ? { badge: "Vision" } : {}) })), [models]);
  const listId = useId();
  const provId = useId();
  const claudeId = useId();

  const loadList = useCallback(async (target: Setup, apiKey: string) => {
    const targetSpec = providerById(target.provider);
    if (target.provider === "claude" || target.provider === "hosted") return;
    const base = baseOf(target);
    if (!base) return;
    if (targetSpec && !targetSpec.publicModels && !apiKey.trim()) return;
    loadCtrl.current?.abort();
    const ctrl = new AbortController();
    loadCtrl.current = ctrl;
    setLoadingModels(true);
    setModelNote(null);
    try {
      const list = await fetchModels({ base, providerId: target.provider, key: apiKey.trim() || undefined, signal: ctrl.signal });
      if (ctrl.signal.aborted) return;
      modelCache.set(target.provider, list);
      setModels(list);
      setModelNote(list.length ? `${list.length} models loaded.` : "No compatible tool models found. Type a model name by hand.");
      if (list.length && !modelOf(target).trim()) {
        const picked = pickDefaultModel(list, targetSpec?.prefer);
        if (picked) {
          const entry = list.find((m) => m.id === picked);
          setS((cur) => cur.provider !== target.provider || modelOf(cur).trim() ? cur : {
            ...cur,
            models: { ...cur.models, [cur.provider]: picked },
            ...(entry?.sees !== undefined ? { seesBy: { ...cur.seesBy, [cur.provider]: entry.sees } } : {}),
          });
        }
      }
    } catch (e) {
      if (ctrl.signal.aborted) return;
      setModelNote(`${(e as Error).message}. You can still type a model name by hand.`);
    } finally {
      if (!ctrl.signal.aborted) setLoadingModels(false);
    }
  }, []);

  // OpenRouter publishes its model list without a key; other providers wait for a key + blur/button
  useEffect(() => {
    if (spec?.publicModels) {
      const cached = modelCache.get(s.provider);
      if (cached) setModels(cached);
      else void loadList(s, key);
    }
    return () => loadCtrl.current?.abort();
  }, [s.provider]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchProvider = (nextProvider: Choice) => {
    // Keep the current key in memory before switching away
    if (s.provider !== "hosted" && key.trim()) saveKey(s, key.trim(), keep);
    const next: Setup = { ...s, provider: nextProvider };
    setS(next);
    setKey(keyFor(next));
    setKeep(keyIsKept(next));
    setSaid(null);
    setModelNote(null);
    setModels(modelCache.get(nextProvider) ?? []);
  };

  const setModel = (value: string) => {
    const entry = models.find((m) => m.id === value.trim());
    setSaid(null);
    setS((cur) => ({
      ...cur,
      models: { ...cur.models, [cur.provider]: value },
      ...(entry?.sees !== undefined ? { seesBy: { ...cur.seesBy, [cur.provider]: entry.sees } } : {}),
    }));
  };

  const setSees = (checked: boolean) => {
    setS((cur) => ({ ...cur, sees: checked, seesBy: { ...cur.seesBy, [cur.provider]: checked } }));
  };

  const save = () => {
    if (s.provider !== "hosted") saveKey(s, key.trim(), keep);
    const lack = missing(s);
    if (lack) return setSaid(lack);
    saveSetup(s);
    done(s);
  };

  const where = owner(s).replace(/^https?:\/\//, "") || "the address above";
  const tabs = mcpTabs(host.onNpm);
  const mcp = tabs.find((t) => t.id === mcpTab)!;

  return (
    <form className={host.agents ? "st-setup st-key-settings" : "st-panel st-setup"} onSubmit={(e) => (e.preventDefault(), save())}>
      {!host.agents && <div className="st-title"><h2>Assistant setup</h2>{back && <button type="button" autoFocus className="st-tool" aria-label="Back to the conversation" onClick={back}><Icon name="cross" /></button>}</div>}
      <ul className="st-intro">
        <li>Pick a provider and enter its API key.{!host.agents && " ChatGPT and Google AI subscriptions cannot be used on a web page."}</li>
        <li>Your key stays in memory or this tab only, and goes straight to <b>{where}</b>.</li>
        {!host.agents && <li>To use your Claude Code, Codex or Antigravity sign-in instead, set up the MCP server below.</li>}
        {!host.agents && <li>With the <a href={REPO + "/releases"} target="_blank" rel="noopener noreferrer">desktop app</a> you can use your Claude, ChatGPT, Google or OpenCode subscription.</li>}
      </ul>

      <div className="st-setup-field">
        <label htmlFor={provId}>Provider</label>
        <SelectField
          id={provId}
          aria-label="Provider"
          value={s.provider}
          disabled={busy}
          options={PROVIDER_OPTIONS}
          onValueChange={(v) => switchProvider(v as Choice)}
        />
      </div>

      {spec && (
        <p className="st-prov-say">
          {spec.say}{" "}
          <a onClick={(e) => { if (host.visit) { e.preventDefault(); host.visit(spec.keysUrl); } }} href={spec.keysUrl} target="_blank" rel="noopener noreferrer">Get a key</a>
        </p>
      )}
      {s.provider === "custom" && (
        <label>
          Address
          <input type="url" value={s.base} placeholder="https://openrouter.ai/api/v1" spellCheck={false} autoCapitalize="off" onChange={(e) => {
            const next = { ...s, base: e.target.value.trim() };
            if (owner(next) !== owner(s)) (setKey(keyFor(next)), setKeep(keyIsKept(next)));
            setSaid(null);
            setS(next);
          }} />
          <small>Any OpenAI-compatible address: Ollama, LM Studio, vLLM or another provider.</small>
        </label>
      )}

      {s.provider !== "hosted" && (
        <>
          <label>
            Key{s.provider === "custom" ? ", if the address needs one" : ""}
            <input
              type="password" value={key} autoComplete="off" spellCheck={false} data-1p-ignore="" data-lpignore="true"
              onChange={(e) => (setKey(e.target.value), setSaid(null))}
              onBlur={() => {
                if (s.provider !== "claude" && key.trim() && !spec?.publicModels && !models.length) {
                  void loadList(s, key);
                }
              }}
            />
          </label>
          <CheckField checked={keep} onCheckedChange={setKeep} label="Keep the key in this tab until I close it" />
          <p className="st-where">{keep ? "Kept in this tab until you close it." : "Forgotten when you reload or close this page."} Use a key with a spending limit.</p>
        </>
      )}

      {s.provider === "claude" && (
        <div className="st-setup-field">
          <label htmlFor={claudeId}>AI model</label>
          <SelectField
            id={claudeId}
            aria-label="AI model"
            value={currentModel}
            options={CLAUDE_OPTIONS}
            onValueChange={setModel}
          />
          <small>{CLAUDE.find((c) => c.id === currentModel)?.say}.{currentModel === CLAUDE[0].id ? " Your account must allow requests to be kept for 30 days." : ""}</small>
        </div>
      )}

      {s.provider !== "claude" && s.provider !== "hosted" && (
        <div className="st-setup-field">
          <div className="st-model-row">
            <label htmlFor={`${listId}-in`}>AI model</label>
            <button
              type="button" className="st-swap"
              disabled={loadingModels || (!!spec && !spec.publicModels && !key.trim()) || (s.provider === "custom" && !s.base.trim())}
              onClick={() => void loadList(s, key)}
            >
              {loadingModels ? "Loading..." : models.length ? "Refresh models" : "Load models"}
            </button>
          </div>
          <ComboField
            id={`${listId}-in`}
            aria-label="AI model"
            value={currentModel}
            options={modelOptions}
            placeholder={models.length ? "Search or choose a model" : "Type a model id, or load the list"}
            empty="No model with this name. Press Enter to use it as typed"
            onValueChange={setModel}
          />
          <small className="st-model-note">{modelNote ?? (loadingModels ? "Loading models..." : "\u00a0")}</small>
          <div className="st-vision-slot">
            <CheckField
              checked={matchedModel?.sees ?? currentSees}
              disabled={matchedModel?.sees !== undefined}
              onCheckedChange={setSees}
              label="The model can look at pictures"
            />
            <small className="st-vision-note">
              {matchedModel?.sees === true
                ? "Picture support reported by the provider."
                : matchedModel?.sees === false
                  ? "Text only. The assistant will use words instead of pictures."
                  : "Turn off if this model rejects pictures."}
            </small>
          </div>
        </div>
      )}

      {said && <p className="st-bad" role="alert">{said}.</p>}
      <p><button type="submit" disabled={busy} className="st-button st-ink">Use this assistant</button></p>

      {!host.agents && <section className="st-mcp">
        <h3>Or use your existing sign-in via MCP</h3>
        <div className="st-mcp-tabs" role="tablist" aria-label="MCP client">
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={mcpTab === t.id} onClick={() => setMcpTab(t.id)}>{t.name}</button>
          ))}
        </div>
        <p>{mcp.say}</p>
        <pre tabIndex={0}>{mcp.code}</pre>
        <Copy text={mcp.code}>Copy setup</Copy>
      </section>}
    </form>
  );
}
