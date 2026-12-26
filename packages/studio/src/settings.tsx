/** All that a person can choose. Who helps comes first: the assistants on this computer, the providers with a key, and which one answers. No step needs a terminal. */
import "./styles/assistant.css";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { reason } from "./ai/agent.ts";
import { agentId, agentLevels, baseOf, byKey, choosing, CLAUDE, FIRST, HOSTED, keyFor, keyIsKept, keyLevels, LEVELS, missing, modelOf, owner, presetOf, presetting, savedSetup, saveKey, saveSetup, seesOf, setupStamp, watchSetup, type Choice, type Level, type Preset, type Setup } from "./ai/keys.ts";
import { logoOf, modelName, type LogoName } from "./ai/names.ts";
import { fetchModels, modelCache, pickDefaultModel, providerById, PROVIDERS, type ModelEntry } from "./ai/providers.ts";
import { canHear, LANGUAGES, savedLanguage, saveLanguage } from "./ai/voice.ts";
import { setupsOf, type Job, type Setups } from "./ai/setups.ts";
import { useWho } from "./composer.tsx";
import { useStudio } from "./context.tsx";
import { Window } from "./dialogs.tsx";
import type { AgentBridge, AgentId, AgentInfo, AgentService } from "./host/agents.ts";
import { REPO } from "./host/host.ts";
import { Icon } from "./icons.tsx";
import { newer, prefs, setPrefs, SPEEDS, watchPrefs, type Prefs } from "./model/prefs.ts";
import { INKS } from "./teach/ink.ts";
import { Models } from "./models.tsx";
import { Logo } from "./ui/logo.tsx";
import { Copy } from "./ui/copy.tsx";
import { Fold } from "./ui/fold.tsx";
import { CheckField, ComboField, SelectField, type ComboOption, type SelectOption } from "./ui/select.tsx";
import { setTheme, useChoice, type Choice as Theme } from "./ui/theme.tsx";

const names: Record<AgentId, string> = { claude: "Claude Code", codex: "Codex", antigravity: "Antigravity", opencode: "OpenCode" };
const choices = Object.entries(names).map(([value, label]) => ({ value, label }));
/** What a person needs for each, in their own words */
const NEEDS: Record<AgentId, string> = { claude: "Uses your Claude plan", codex: "Uses your ChatGPT plan", antigravity: "Uses your Google account", opencode: "Uses free AI models or a service you have" };

/** The saved choice. The same everywhere, and new after each change */
export function useSetup(): Setup | null {
  const { host } = useStudio();
  const n = useSyncExternalStore(watchSetup, setupStamp);
  return useMemo(() => savedSetup(!!host.agents), [host, n]);
}
export const nameOfChoice = (c: Choice): string => {
  const agent = agentId(c);
  return agent ? names[agent] : c === "hosted" ? "Assistant of this site" : c === "custom" ? "Own address" : providerById(c)?.name ?? c;
};
/** The choice is left to the assistant */
export const AUTO = "Automatic";
export const levelOptions = (levels: readonly Level[], now?: Level, provider?: Choice): SelectOption[] => [{ value: "auto", label: AUTO, note: provider === "claude" ? "Medium" : "The assistant decides" }, ...LEVELS.filter((l) => levels.includes(l.id) || l.id === now).map((l) => ({ value: l.id, label: l.name, note: l.say }))];
/** The provider and its default AI model in one line */
const who = (s: Setup): string => {
  const model = s.provider === "hosted" ? "" : presetOf(s, s.provider).model;
  return [nameOfChoice(s.provider), model && modelName(model, CLAUDE.find((c) => c.id === model)?.name)].filter(Boolean).join(" · ");
};

export function SettingsWindow({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return <Window title="Settings" open={open} onOpenChange={onOpenChange} wide><Settings /></Window>;
}
const SECTIONS = { assistant: "Assistant", models: "AI models", appearance: "Appearance", teaching: "Teaching", voice: "Voice", files: "Files", about: "About" };
type Section = keyof typeof SECTIONS;
function Settings() {
  const { host } = useStudio();
  const [at, setAt] = useState<Section>("assistant");
  const { meanwhile } = useSyncExternalStore(watchPrefs, prefs);
  const all = (Object.keys(SECTIONS) as Section[]).filter((s) => s !== "files" || host.files);
  return (
    <div className="st-choices">
      <nav aria-label="Settings">{all.map((s) => <button key={s} type="button" aria-current={at === s || undefined} onClick={() => setAt(s)}>{SECTIONS[s]}</button>)}</nav>
      {/* A sign-in goes on while another section is read */}
      <div hidden={at !== "assistant"}><Helpers />
        <Choose label="A message while it works" say="Steer: the assistant reads it at its next step and changes course. Queue: it waits until the answer is finished. Ctrl Enter does the other one." value={meanwhile} options={[{ value: "steer", label: "Steer" }, { value: "queue", label: "Queue" }]} onChange={(v) => setPrefs({ meanwhile: v as Prefs["meanwhile"] })} />
        <TitlesBy />
      </div>
      {at === "models" && <Models />}
      {at === "appearance" && <Appearance />}
      {at === "teaching" && <Teaching />}
      {at === "voice" && <Voice />}
      {at === "files" && <FilesSection />}
      {at === "about" && <About />}
    </div>
  );
}

// ------------------------------------------------------------------ choices of one line

const usePrefs = () => useSyncExternalStore(watchPrefs, prefs);
/** A name and what it does on the left, the choice on the right. */
function Choose({ label, say, value, options, onChange }: { label: string; say?: ReactNode; value: string; options: SelectOption[]; onChange: (v: string) => void }) {
  const id = useId();
  return <div className="st-choice"><span><b id={id}>{label}</b>{say && <small>{say}</small>}</span><SelectField aria-labelledby={id} value={value} options={options} onValueChange={onChange} /></div>;
}
const Flag = ({ label, say, on, set }: { label: string; say?: ReactNode; on: boolean; set: (on: boolean) => void }) => <div className="st-choice"><CheckField checked={on} label={<><b>{label}</b>{say && <small>{say}</small>}</>} onCheckedChange={set} /></div>;

/** Who gives projects and conversations their titles */
function TitlesBy() {
  const { all, look } = useWho();
  const { titles } = usePrefs();
  useEffect(look, []);
  const models = all.flatMap((w) => (w.entries.length ? w.entries : [{ model: "", label: AUTO }]).map((e) => ({ value: `${w.provider}|${e.model}`, label: `${w.name}: ${e.label}` })));
  const options = [{ value: "same", label: "The AI model in use" }, { value: "off", label: "Off, use my words" }, ...models];
  const now = titles || "same";
  // It may be signed out at the moment
  if (!options.some((o) => o.value === now)) options.push({ value: now, label: modelName(now.slice(now.indexOf("|") + 1)) || nameOfChoice(now.slice(0, now.indexOf("|")) as Choice) });
  return <Choose label="Titles of projects and conversations" say="One small request after the first answer in a conversation. A name that you give yourself stays." value={now} options={options} onChange={(v) => setPrefs({ titles: v === "same" ? "" : v })} />;
}

const SIDES: SelectOption[] = [{ value: "left", label: "Left" }, { value: "right", label: "Right" }];
function Appearance() {
  const { simple, setSimple } = useStudio();
  const theme = useChoice();
  const p = usePrefs();
  return (
    <section aria-label="Appearance">
      <Choose label="Theme" value={theme} options={[{ value: "system", label: "Like the computer" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} onChange={(v) => setTheme(v as Theme)} />
      <Choose label="Text size" value={p.size} options={[{ value: "small", label: "Small" }, { value: "normal", label: "Normal" }, { value: "large", label: "Large" }]} onChange={(v) => setPrefs({ size: v as Prefs["size"] })} />
      <Choose label="Editor" say="How a block opens. The button in the bar changes it too." value={simple ? "simple" : "all"} options={[{ value: "simple", label: "Simple view" }, { value: "all", label: "All tools" }]} onChange={(v) => setSimple(v === "simple")} />
      <h3 className="st-set-head">Where the panels stand</h3>
      <Choose label="Projects" value={p.projects} options={SIDES} onChange={(v) => setPrefs({ projects: v as Prefs["projects"] })} />
      <Choose label="Editing and assistant" say="In All tools, the lists take the other side." value={p.panel} options={SIDES} onChange={(v) => setPrefs({ panel: v as Prefs["panel"] })} />
      <Choose label="What students get" say="Settings, charts, values and the explanation." value={p.below} options={[{ value: "below", label: "Below the scene" }, { value: "above", label: "Above the scene" }, { value: "left", label: "Left of the scene" }, { value: "right", label: "Right of the scene" }]} onChange={(v) => setPrefs({ below: v as Prefs["below"] })} />
      <p className="st-note">Drag the line between two panels to change their size. The buttons in the bar hide and show them. On a small screen the panels keep their own order.</p>
    </section>
  );
}
function Teaching() {
  const p = usePrefs();
  return (
    <section aria-label="Teaching">
      <Flag label="Make steps with each new block" say="The assistant adds four to six steps, so that you can teach at once. This takes it a little longer." on={p.steps} set={(steps) => setPrefs({ steps })} />
      <Flag label="Start on the whole screen" on={p.full} set={(full) => setPrefs({ full })} />
      <Choose label="Text size in class" say="Larger letters leave less room for the scene." value={p.room} options={[{ value: "normal", label: "Normal" }, { value: "large", label: "Large" }, { value: "largest", label: "Largest" }]} onChange={(v) => setPrefs({ room: v as Prefs["room"] })} />
      <Choose label="Colour of the pen" value={String(p.ink)} options={INKS.map((x, i) => ({ value: String(i), label: x.name }))} onChange={(v) => setPrefs({ ink: Number(v) })} />
    </section>
  );
}
function Voice() {
  const { host } = useStudio();
  const p = usePrefs();
  const [language, setLanguage] = useState(savedLanguage);
  return (
    <section aria-label="Voice">
      <Choose label="Language you speak" value={language} options={LANGUAGES} onChange={(v) => (saveLanguage(v), setLanguage(v))} />
      <Flag label="Read the answers aloud" say="In a voice conversation. Your computer needs a voice for the language." on={p.aloud} set={(aloud) => setPrefs({ aloud })} />
      <Choose label="Speed of the voice" value={String(p.speed)} options={SPEEDS.map((s) => ({ value: String(s), label: s === 1 ? "Normal" : `${s} times` }))} onChange={(v) => setPrefs({ speed: Number(v) })} />
      <p className="st-note">{!canHear(host.speech) ? "This program cannot hear you, because it gives no access to a microphone. You can still write." : host.speech ? "Your voice stays on this computer." : "Your browser may send your voice to its maker."}</p>
    </section>
  );
}
function FilesSection() {
  const { host, tell } = useStudio();
  const p = usePrefs();
  return (
    <section aria-label="Files">
      <div className="st-choice">
        <span><b>Folder for your files</b><small className="st-path">{p.folder ?? "The one that was used last"}</small></span>
        <span className="st-tools">
          {p.folder && <button type="button" className="st-swap" onClick={() => setPrefs({ folder: null })}>Forget</button>}
          <button type="button" className="st-button" onClick={() => void host.files!.folder(p.folder ?? undefined).then((folder) => folder && setPrefs({ folder }), (e) => tell(reason(e)))}>Choose</button>
        </span>
      </div>
      <Flag label="Save to the opened file while you work" say="Only for a block that you opened from a file or saved as one." on={p.follow} set={(follow) => setPrefs({ follow })} />
      <p className="st-note">Projects are always kept in the app. A file is for sharing, or for a copy in another place.</p>
    </section>
  );
}
type Newest = "asking" | "same" | "none" | "failed" | { version: string; url: string };
function About() {
  const { host } = useStudio();
  const [newest, setNewest] = useState<Newest | null>(null);
  const page = (url: string, words: string) => host.visit ? <button type="button" className="st-swap" onClick={() => host.visit!(url)}>{words}<Icon name="out" /></button> : <a className="st-swap" href={url} target="_blank" rel="noopener noreferrer">{words}<Icon name="out" /></a>;
  const look = async () => {
    setNewest("asking");
    try {
      const r = await fetch(`https://api.github.com/repos/${new URL(REPO).pathname.slice(1)}/releases/latest`, { headers: { accept: "application/vnd.github+json" } });
      if (r.status === 404) return setNewest("none");
      if (!r.ok) throw new Error(String(r.status));
      const { tag_name: tag } = (await r.json()) as { tag_name?: unknown };
      const version = typeof tag === "string" ? /\d+\.\d+\.\d+/.exec(tag)?.[0] : undefined;
      if (!version) return setNewest("none");
      setNewest(newer(version, host.version!) ? { version, url: `${REPO}/releases/latest` } : "same");
    } catch {
      setNewest("failed");
    }
  };
  return (
    <section aria-label="About">
      <div className="st-choice">
        <span><b>StemBlocks Studio</b><small>{host.version ? `Version ${host.version}` : "On the site you always have the newest version"}</small></span>
        {host.version && <button type="button" className="st-button" disabled={newest === "asking"} onClick={() => void look()}>Check for updates</button>}
      </div>
      <p role="status" className="st-note">{newest === "asking" ? "Looking for a newer version." : newest === "same" ? "You have the newest version." : newest === "none" ? "There is no version to download yet." : newest === "failed" ? "The check did not work. Look at your connection and try again." : newest ? `Version ${newest.version} is there.` : ""}</p>
      {typeof newest === "object" && newest && <p>{page(newest.url, "Go to the download")}</p>}
      <p className="st-note">Free and open source, with the MIT licence.</p>
      <p>{page(REPO, "Source code")}{page("https://stemblocks.pages.dev/docs", "Documentation")}</p>
    </section>
  );
}

// ------------------------------------------------------------------ who helps

function Helpers() {
  const { host, talk, simple, tell } = useStudio();
  const busy = useSyncExternalStore(talk.subscribe, () => talk.view.busy);
  const saved = useSetup();
  const setup = saved ?? FIRST;
  const added = setup.added ?? [];
  const [edit, setEdit] = useState<Choice | "new" | null>(!host.agents && !HOSTED && !added.length ? "new" : null);
  const group = useId();
  const use = (provider: Choice) => saveSetup(choosing(savedSetup(!!host.agents) ?? FIRST, provider));
  const remove = async (c: Choice) => {
    const of = { ...setup, provider: c };
    const o = owner(of);
    try {
      if (o) await host.keys?.set(o, null);
    } catch {
      return tell("The computer did not delete the key. Try again");
    }
    saveKey(of, "", false);
    const left = added.filter((x) => x !== c);
    const rest = { ...setup, added: left };
    saveSetup(setup.provider !== c ? rest : left[0] ? choosing(rest, left[0]) : { ...rest, provider: FIRST.provider });
    setEdit(null);
  };
  const free = PROVIDER_OPTIONS.find((o) => !added.includes(o.value as Choice))?.value as Choice | undefined;
  // A plan comes first. The keys stay folded away in the app, unless one of them answers
  const keyed = !!saved && added.includes(saved.provider);
  const keys = (
    <>
      <p className="st-note">{host.agents ? "For people who pay a provider for each use. The assistants above need no key."
        : <>Use a key of a provider. With the <a href={REPO + "/releases"} target="_blank" rel="noopener noreferrer">desktop app</a> you can use your Claude, ChatGPT or Google plan instead.</>}</p>
      <ul className="st-who-list">
        {HOSTED && <Row name="Assistant of this site" say="No key needed" group={group} on={setup.provider === "hosted"} ready busy={busy} use={() => use("hosted")} />}
        {added.map((c) => {
          const lack = missing({ ...setup, provider: c });
          return <Row key={c} logo={logoOf(c)} name={nameOfChoice(c)} say={lack ? `${lack}.` : who({ ...setup, provider: c }).split(" · ").slice(1).join(" · ")} group={group} on={setup.provider === c} ready={!lack} busy={busy} use={() => use(c)}
            action={<button type="button" className="st-swap" aria-expanded={edit === c} onClick={() => setEdit(edit === c ? null : c)}>{lack ? "Add the key" : "Change"}<span className="said"> {nameOfChoice(c)}</span></button>}>
            {edit === c && <KeyForm edit setup={{ ...setup, provider: c }} busy={busy} back={() => setEdit(null)} remove={() => void remove(c)} done={(s) => {
              // Changing one that is not in use does not choose it
              saveSetup(s);
              setEdit(null);
            }} />}
          </Row>;
        })}
      </ul>
      {edit === "new" && free ? <KeyForm setup={{ ...setup, provider: free }} busy={busy} back={host.agents || added.length ? () => setEdit(null) : undefined} done={(s) => (saveSetup(s), setEdit(null))} />
        : free && <button type="button" className="st-button st-add-key" onClick={() => setEdit("new")}><Icon name="plus" />Add a provider</button>}
    </>
  );
  return (
    <div className="st-settings">
      {busy && <p className="st-note" role="status">The assistant is working. You can choose another one when it has finished.</p>}
      {host.agents && <Programs bridge={host.agents} saved={saved} group={group} use={use} busy={busy} />}
      {host.agents ? <Fold summary="Use a key instead" defaultOpen={keyed}><section aria-label="Providers with a key">{keys}</section></Fold>
        : <section aria-labelledby={`${group}-keys`}><h3 id={`${group}-keys`}>Assistant</h3>{keys}</section>}
      {host.agents ? !simple && <Fold summary="Use an assistant from your own terminal"><Terminal bridge={host.agents} initial={agentId(setup.provider) ?? "claude"} /></Fold>
        : <Fold summary="Use Claude Code, Codex or Antigravity in your own project"><Mcp /></Fold>}
    </div>
  );
}

/** One assistant: a click chooses it. What it still needs stands to the right, and the rest opens below */
function Row({ name, logo, say, group, on, ready, busy, use, action, children }: { name: string; logo?: LogoName; say: ReactNode; group: string; on: boolean; ready: boolean; busy: boolean; use: () => void; action?: ReactNode; children?: ReactNode }) {
  return (
    <li>
      <div className="st-who">
        <label data-off={!ready || undefined}>
          <input type="radio" name={group} checked={on && ready} disabled={!ready || busy} onChange={use} />
          <Logo name={logo} />
          <span><b>{name}</b><small>{say}</small></span>
        </label>
        {action}
      </div>
      {children}
    </li>
  );
}

function Programs({ bridge, saved, group, use, busy }: { bridge: AgentBridge; saved: Setup | null; group: string; use: (c: Choice) => void; busy: boolean }) {
  const { host } = useStudio();
  const setups = setupsOf(bridge, (url) => host.visit?.(url));
  const { list, loading, error, jobs, said } = useSyncExternalStore(setups.subscribe, () => setups.view);
  const [open, setOpen] = useState<AgentId | null>(null);
  const setup = saved ?? FIRST;
  useEffect(() => void setups.look(), [setups]);
  const signIn = async (id: AgentId, more: { service?: string; key?: string } = {}) => {
    if (!(await setups.start({ agent: id, act: "signIn", ...more }))) return false;
    // The first one that is ready is the one to use
    const now = savedSetup(true);
    if (!now || (byKey(now.provider) && !now.added?.includes(now.provider))) use(`agent:${id}`);
    return true;
  };
  return (
    <section aria-labelledby={`${group}-own`}>
      <h3 id={`${group}-own`}>Your assistant</h3>
      <p className="st-note">Choose who helps you. The assistant you choose receives your message and block, and the limits of your plan apply. StemBlocks never sees your password.</p>
      {error && <p className="st-bad" role="alert">{error}</p>}
      {!list.length && loading && <p className="st-note" role="status">Looking for assistants on this computer.</p>}
      <ul className="st-who-list">
        {list.map((a) => {
          const job = jobs[a.id];
          const ready = a.found && a.signedIn !== "no";
          const news = said[a.id];
          const more = open === a.id;
          return (
            <Row key={a.id} logo={logoOf(`agent:${a.id}`)} name={a.name} group={group} on={setup.provider === `agent:${a.id}` && !!saved} ready={ready} busy={busy} use={() => use(`agent:${a.id}`)}
              say={!a.found ? `Not installed. ${NEEDS[a.id]}` : a.signedIn === "no" ? `Not signed in. ${NEEDS[a.id]}` : a.signedIn === "yes" ? (a.account ? `Ready. Signed in as ${a.account}` : "Ready") : "Installed. Sign in if it does not answer"}
              action={job ? null : !a.found ? <button type="button" className="st-button" onClick={() => void setups.start({ agent: a.id, act: "install" })}>Install<span className="said"> {a.name}</span></button>
                : <span className="st-tools">
                  {a.signedIn !== "yes" && a.id !== "opencode" && <button type="button" className="st-button" onClick={() => void signIn(a.id)}>Sign in<span className="said"> to {a.name}</span></button>}
                  <button type="button" className="st-swap" aria-expanded={more} onClick={() => setOpen(more ? null : a.id)}>Options<span className="said"> of {a.name}</span></button>
                </span>}>
              {job && <Working job={job} name={a.name} id={a.id} setups={setups} />}
              {!job && news && <p className={news.bad ? "st-bad" : "st-note"} role={news.bad ? "alert" : "status"}>{news.s}</p>}
              {more && a.found && <Options a={a} setups={setups} setup={setup} saved={!!saved} busy={busy || !!job} signIn={signIn} bridge={bridge} />}
            </Row>
          );
        })}
      </ul>
      <button type="button" className="st-swap" disabled={loading} onClick={() => void setups.look(true)}>{loading ? "Checking" : "Check again"}</button>
    </section>
  );
}

/** What is being done, and what the person has to do meanwhile */
function Working({ job, name, id, setups }: { job: Job; name: string; id: AgentId; setups: Setups }) {
  const { host } = useStudio();
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [typing, setTyping] = useState(false);
  const field = useId();
  const { page } = job;
  const send = () => {
    if (!code.trim()) return;
    setups.enter(id, code);
    setCode("");
    setSent(true);
  };
  return (
    <div className="st-working">
      <p role="status">{job.act === "install" ? `Installing ${name} from its maker. This can take a few minutes. You can go on working.`
        : job.act === "signOut" ? "Signing out."
        : !page ? "Starting the sign-in."
        : "Sign in on the page in your browser. Then come back here."}</p>
      {page?.say && <p className="st-code">{page.say}</p>}
      {page?.paste && typing && <form onSubmit={(e) => (e.preventDefault(), send())}>
        <label htmlFor={field}>Paste the code from the page</label>
        <span><input id={field} autoFocus value={code} autoComplete="off" spellCheck={false} onChange={(e) => (setCode(e.target.value), setSent(false))} /><button type="submit" className="st-button" disabled={!code.trim()}>Continue</button></span>
        {sent && <small role="status">Checking the code.</small>}
      </form>}
      <div className="st-agent-actions">
        {page && <button type="button" className="st-button" onClick={() => host.visit?.(page.url)}>Open the page again</button>}
        {page?.paste && !typing && <button type="button" className="st-swap" onClick={() => setTyping(true)}>The page shows a code</button>}
        {job.act !== "signOut" && <button type="button" className="st-swap" onClick={() => setups.cancel(id)}>Cancel</button>}
      </div>
    </div>
  );
}

function Options({ a, setups, setup, saved, busy, signIn, bridge }: { a: AgentInfo; setups: Setups; setup: Setup; saved: boolean; busy: boolean; signIn: (id: AgentId, more?: { service?: string; key?: string }) => Promise<boolean>; bridge: AgentBridge }) {
  const field = useId();
  const of: Choice = `agent:${a.id}`;
  const preset = presetOf(setup, of);
  const levels = agentLevels(a, preset.model);
  const change = (to: Partial<Preset>) => {
    const next = { ...preset, ...to };
    if (next.level && !agentLevels(a, next.model).includes(next.level)) next.level = undefined;
    saveSetup(presetting(saved ? setup : { ...setup, provider: of }, of, next));
  };
  const signOut = async () => {
    if (!(await setups.start({ agent: a.id, act: "signOut" }))) return;
    // Nobody is chosen then, so the next question leads back here
    const now = savedSetup(true);
    if (now?.provider === of) saveSetup(now.added?.[0] ? choosing(now, now.added[0]) : { ...now, provider: FIRST.provider });
  };
  /** Another account takes the place of this one. Antigravity first has to forget the old one */
  const swap = async () => {
    if (a.id === "antigravity" && !(await setups.start({ agent: a.id, act: "signOut" }))) return;
    await signIn(a.id);
  };
  return (
    <div className="st-options">
      <div className="st-defaults">
        <div className="st-setup-field">
          <label htmlFor={field}>Default AI model</label>
          {a.models.length > 40 ? <ComboField id={field} value={preset.model} placeholder={AUTO} disabled={busy} empty="No AI model has this name" options={a.models.map((m) => ({ value: m.id, name: modelName(m.id, m.name) }))} onValueChange={(model) => change({ model })} />
            : <SelectField id={field} value={preset.model || "auto"} disabled={busy} onValueChange={(v) => change({ model: v === "auto" ? "" : v })}
              options={[{ value: "auto", label: AUTO, note: `${a.name} decides` }, ...a.models.map((m) => ({ value: m.id, label: modelName(m.id, m.name) })), ...(preset.model && !a.models.some((m) => m.id === preset.model) ? [{ value: preset.model, label: modelName(preset.model) }] : [])]} />}
        </div>
        {levels.length > 0 && <div className="st-setup-field">
          <label htmlFor={`${field}-level`}>Default thinking level</label>
          <SelectField id={`${field}-level`} value={preset.level ?? "auto"} disabled={busy} options={levelOptions(levels, preset.level)} onValueChange={(v) => change({ level: v === "auto" ? undefined : (v as Level) })} />
        </div>}
      </div>
      {!a.models.length && <p className="st-note">{a.name} did not give its list of AI models.{a.problem ? ` ${a.problem}` : ""} <button type="button" className="st-swap" disabled={busy} onClick={() => void setups.look(true)}>Try again</button></p>}
      <small>Used each time you choose {a.name}. You can change both beside the message.</small>
      {a.id === "opencode" && <Services bridge={bridge} busy={busy} signIn={signIn} signOut={(service) => setups.start({ agent: a.id, act: "signOut", service })} />}
      <div className="st-agent-actions">
        <button type="button" className="st-button" disabled={busy} onClick={() => void setups.start({ agent: a.id, act: "install" })}>Update</button>
        {a.id !== "opencode" && a.signedIn !== "no" && <>
          <button type="button" className="st-button" disabled={busy} onClick={() => void swap()}>Switch account</button>
          <button type="button" className="st-swap" disabled={busy} onClick={() => void signOut()}>Sign out</button>
        </>}
        {a.version && <small>Version {a.version}</small>}
      </div>
      {a.id !== "opencode" && a.signedIn !== "no" && <small>Another account, or signing out, also changes {a.name} in other apps on this computer.</small>}
    </div>
  );
}

/** The services behind OpenCode: a page to sign in on, or a key */
function Services({ bridge, busy, signIn, signOut }: { bridge: AgentBridge; busy: boolean; signIn: (id: AgentId, more: { service: string; key?: string }) => Promise<boolean>; signOut: (service: string) => Promise<boolean> }) {
  const [list, setList] = useState<AgentService[] | null>(null);
  const [error, fail] = useState("");
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [attempt, again] = useState(0);
  const field = useId();
  useEffect(() => {
    let current = true;
    fail("");
    bridge.services().then((s) => current && setList(s), (e) => current && fail(reason(e)));
    return () => void (current = false);
  }, [bridge, attempt]);
  if (error) return <p className="st-bad" role="alert">{error} <button type="button" className="st-swap" onClick={() => again(attempt + 1)}>Try again</button></p>;
  if (!list) return <p className="st-note" role="status">Asking OpenCode for its services.</p>;
  const has = list.filter((s) => s.connected);
  const chosen = list.find((s) => s.name.toLowerCase() === name.trim().toLowerCase());
  const add = async (withKey: boolean) => {
    if (!chosen) return;
    const good = await signIn("opencode", { service: chosen.id, ...(withKey ? { key: key.trim() } : {}) });
    if (!good) return;
    setKey("");
    setName("");
    again((n) => n + 1);
  };
  return (
    <div className="st-services">
      {has.length > 0 && <ul>{has.map((s) => <li key={s.id}><span>{s.name}</span><button type="button" className="st-swap" disabled={busy} onClick={() => void signOut(s.id).then(() => again((n) => n + 1))}>Remove<span className="said"> {s.name}</span></button></li>)}</ul>}
      <div className="st-setup-field">
        <label htmlFor={field}>Add a service you have</label>
        <ComboField id={field} value={name} disabled={busy} placeholder="For example OpenAI or GitHub Copilot" empty="OpenCode does not know this service" options={list.filter((s) => !s.connected).map((s) => ({ value: s.name }))} onValueChange={(v) => (setName(v), setKey(""))} />
      </div>
      {chosen?.page && <div className="st-agent-actions"><button type="button" className="st-button st-main" disabled={busy} onClick={() => void add(false)}>Sign in to {chosen.name}</button></div>}
      {chosen?.key && <form className="st-setup-field" onSubmit={(e) => (e.preventDefault(), key.trim() && void add(true))}>
        <label htmlFor={`${field}-key`}>{chosen.page ? "Or use a key" : "Key"}</label>
        <span className="st-with-button"><input id={`${field}-key`} type="password" value={key} disabled={busy} autoComplete="off" spellCheck={false} data-1p-ignore="" data-lpignore="true" onChange={(e) => setKey(e.target.value)} /><button type="submit" className="st-button" disabled={busy || !key.trim()}>Add</button></span>
        <small>OpenCode keeps the key on this computer.</small>
      </form>}
    </div>
  );
}

// ------------------------------------------------------------------ a key

const PROVIDER_NOTE: Partial<Record<string, string>> = {
  openai: "Models used by Codex",
  google: "Models used by Antigravity",
  openrouter: "Many providers, one key",
};
const PROVIDER_OPTIONS: SelectOption[] = [
  ...PROVIDERS.map((p) => ({ value: p.id, label: p.name, ...(PROVIDER_NOTE[p.id] ? { note: PROVIDER_NOTE[p.id] } : {}) })),
  { value: "custom", label: "Another address, or an AI model on this computer", separate: true },
];
const CLAUDE_OPTIONS: SelectOption[] = CLAUDE.map((c) => ({ value: c.id, label: c.name, note: c.say }));

/** One provider with a key. `edit` keeps to the provider of the setup. */
function KeyForm({ setup, edit, done, back, remove, busy }: { setup: Setup; edit?: boolean; done: (s: Setup) => void; back?: () => void; remove?: () => void; busy: boolean }) {
  const { host, tell } = useStudio();
  const [s, setS] = useState(() => (edit ? choosing(setup, setup.provider) : setup));
  const [level, setLevel] = useState<Level | undefined>(() => presetOf(setup, setup.provider).level);
  const [key, setKey] = useState(() => keyFor(setup));
  const [keep, setKeep] = useState(() => !!host.keys || keyIsKept(setup));
  const [said, setSaid] = useState<string | null>(null);
  const [models, setModels] = useState<ModelEntry[]>(() => modelCache.get(baseOf(setup)) ?? []);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelNote, setModelNote] = useState<string | null>(null);
  const typed = useRef(new Map<Choice, string>());
  const loadCtrl = useRef<AbortController | null>(null);
  const spec = providerById(s.provider);
  const currentModel = modelOf(s);
  const currentSees = seesOf(s);
  const levels = keyLevels(s);
  const matchedModel = useMemo(() => models.find((m) => m.id === currentModel.trim()), [models, currentModel]);
  const modelOptions = useMemo<ComboOption[]>(() => models.map((m) => ({ value: m.id, name: modelName(m.id, m.name), ...(m.sees ? { badge: "Vision" } : {}) })), [models]);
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
      modelCache.set(base, list);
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
      const cached = modelCache.get(baseOf(s));
      if (cached) setModels(cached);
      else void loadList(s, key);
    }
    return () => loadCtrl.current?.abort();
  }, [s.provider]); // eslint-disable-line react-hooks/exhaustive-deps

  const switchProvider = (nextProvider: Choice) => {
    // What was typed comes back with its provider, and is kept only by the button
    typed.current.set(s.provider, key);
    const next: Setup = { ...s, provider: nextProvider };
    setS(next);
    setLevel(undefined);
    setKey(typed.current.get(nextProvider) ?? keyFor(next));
    setKeep(!!host.keys || keyIsKept(next));
    setSaid(null);
    setModelNote(null);
    setModels(modelCache.get(baseOf(next)) ?? []);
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
    const before = [keyFor(s), keyIsKept(s)] as const;
    saveKey(s, key.trim(), keep && !host.keys);
    const lack = missing(s);
    if (lack) {
      saveKey(s, ...before);
      return setSaid(lack);
    }
    // Without a password store the key works until the app closes
    if (host.keys) void host.keys.set(owner(s), keep && key.trim() ? key.trim() : null).catch(() => tell("This computer could not keep the key. You will need it again next time"));
    // Only what this form holds. The rest may have changed while it was open
    const now = savedSetup(!!host.agents) ?? FIRST;
    const list = now.added ?? [];
    const next = { ...now, ...(s.provider === "custom" ? { base: s.base } : {}), added: list.includes(s.provider) ? list : [...list, s.provider] };
    done(presetting(edit ? next : { ...next, provider: s.provider }, s.provider, { model: currentModel, sees: currentSees, ...(level && levels.includes(level) && { level }) }));
  };

  const where = owner(s).replace(/^https?:\/\//, "") || "the address above";
  const taken = (setup.added ?? []).filter((x) => x !== setup.provider);
  return (
    <form className="st-setup st-key-settings" onSubmit={(e) => (e.preventDefault(), save())}>
      <p>Your key goes straight to <b>{where}</b>, together with your message and block. StemBlocks never receives it.</p>
      {!edit && <div className="st-setup-field">
        <label htmlFor={provId}>Provider</label>
        <SelectField id={provId} aria-label="Provider" value={s.provider} disabled={busy} options={PROVIDER_OPTIONS.filter((o) => !taken.includes(o.value as Choice))} onValueChange={(v) => switchProvider(v as Choice)} />
      </div>}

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
            if (owner(next) !== owner(s)) (setKey(keyFor(next)), setKeep(!!host.keys || keyIsKept(next)));
            setSaid(null);
            loadCtrl.current?.abort();
            setLoadingModels(false);
            setModelNote(null);
            setModels(modelCache.get(baseOf(next)) ?? []);
            setS(next);
          }} />
          <small>Any OpenAI-compatible address: Ollama, LM Studio, vLLM or another provider.</small>
        </label>
      )}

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
          <CheckField checked={keep} onCheckedChange={setKeep} label={host.keys ? "Keep the key on this computer" : "Keep the key in this tab until I close it"} />
          <p className="st-where">{host.keys ? (keep ? "Kept in the password store of this computer." : "Forgotten when you close the app.") : keep ? "Kept in this tab until you close it." : "Forgotten when you reload or close this page."} Use a key with a spending limit.</p>
      </>

      {s.provider === "claude" && (
        <div className="st-setup-field">
          <label htmlFor={claudeId}>Default AI model</label>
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

      {s.provider !== "claude" && (
        <div className="st-setup-field">
          <div className="st-model-row">
            <label htmlFor={`${listId}-in`}>Default AI model</label>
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
              label="The AI model can look at pictures"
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

      {levels.length > 0 && <div className="st-setup-field">
        <label htmlFor={`${listId}-level`}>Default thinking level</label>
        <SelectField id={`${listId}-level`} value={level ?? "auto"} disabled={busy} options={levelOptions(levels, level, s.provider)} onValueChange={(v) => setLevel(v === "auto" ? undefined : (v as Level))} />
      </div>}
      {said && <p className="st-bad" role="alert">{said}.</p>}
      <div className="st-agent-actions">
        <button type="submit" disabled={busy} className="st-button st-main">{edit ? "Save" : "Add"}</button>
        {back && <button type="button" className="st-swap" onClick={back}>Cancel</button>}
        {remove && <button type="button" className="st-swap" disabled={busy} onClick={remove}>Remove</button>}
      </div>
    </form>
  );
}

// ------------------------------------------------------------------ for people who use a terminal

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
function Mcp() {
  const { host } = useStudio();
  const [tab, setTab] = useState<McpTab>("claude");
  const tabs = mcpTabs(host.onNpm);
  const now = tabs.find((t) => t.id === tab)!;
  return (
    <div className="st-mcp">
      <div className="st-mcp-tabs" role="group" aria-label="Assistant">
        {tabs.map((t) => <button key={t.id} type="button" aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.name}</button>)}
      </div>
      <p>{now.say}</p>
      <pre tabIndex={0}>{now.code}</pre>
      <Copy text={now.code}>Copy setup</Copy>
    </div>
  );
}

type Address = Awaited<ReturnType<AgentBridge["address"]>>;
const windows = () => /Windows/i.test(navigator.userAgent);
const quote = (s: string) => windows() ? "'" + s.replaceAll("'", "''") + "'" : "'" + s.replaceAll("'", "'\\''") + "'";
function command(id: AgentId, { url, token }: Address) {
  const bearer = `Bearer ${token}`;
  switch (id) {
    case "claude": return `claude mcp remove stemblocks\nclaude mcp add --transport http stemblocks ${quote(url)} --header ${quote("Authorization: " + bearer)}`;
    case "codex": return `${windows() ? "$env:" : "export "}STEMBLOCKS_TOKEN=${quote(token)}\ncodex mcp add stemblocks --url ${quote(url)} --bearer-token-env-var STEMBLOCKS_TOKEN\ncodex`;
    case "opencode": return `${windows() ? "$env:" : "export "}STEMBLOCKS_TOKEN=${quote(token)}\nopencode mcp add stemblocks --global --url ${quote(url)} --header ${quote("Authorization=Bearer {env:STEMBLOCKS_TOKEN}")}\nopencode`;
    case "antigravity": return `agy mcp add --type http -H ${quote("Authorization: " + bearer)} stemblocks ${quote(url)}`;
  }
}

function Terminal({ bridge, initial }: { bridge: AgentBridge; initial: AgentId }) {
  const [id, choose] = useState(initial);
  const [shown, show] = useState(false);
  const [address, set] = useState<Address>();
  const [error, fail] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    fail("");
    void bridge.address().then((a) => { if (current) set(a); }, (e) => { if (current) fail(reason(e)); });
    return () => { current = false; };
  }, [bridge, attempt]);
  return <div className="st-mcp">
    <p>Run this in {windows() ? "PowerShell" : "your terminal"}. Keep the command private. It lets the assistant change this block until you close the app.</p>
    <SelectField aria-label="Terminal assistant" value={id} options={choices} onValueChange={(v) => { choose(v as AgentId); show(false); }} />
    {error && <><p role="alert">{error}</p><button className="st-swap" type="button" onClick={() => retry(attempt + 1)}>Check again</button></>}
    {address && <>
      <pre tabIndex={0}>{command(id, shown ? address : { ...address, token: "••••••" })}</pre>
      <div className="st-agent-actions"><Copy text={() => command(id, address)}>Copy command</Copy>
        <button type="button" className="st-swap" aria-pressed={shown} onClick={() => show(!shown)}>{shown ? "Hide" : "Show"}</button>
      </div>
    </>}
  </div>;
}
