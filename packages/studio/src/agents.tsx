import { useEffect, useId, useState, type ReactNode } from "react";
import { agentId, modelOf, saveSetup, type Setup } from "./ai/keys.ts";
import { reason } from "./ai/agent.ts";
import { useStudio } from "./context.tsx";
import type { AgentBridge, AgentId, AgentInfo } from "./host/agents.ts";
import { Copy } from "./ui/copy.tsx";
import { Fold } from "./ui/fold.tsx";
import { SelectField } from "./ui/select.tsx";
import { Icon } from "./icons.tsx";

export const names: Record<AgentId, string> = { claude: "Claude Code", codex: "Codex", antigravity: "Antigravity", opencode: "OpenCode" };
const choices = Object.entries(names).map(([value, label]) => ({ value, label }));

export function Agents({ setup, done, back, busy, children }: {
  setup: Setup; done: (s: Setup) => void; back: (() => void) | null; busy: boolean; children: ReactNode;
}) {
  const { host } = useStudio();
  const bridge = host.agents!;
  const [list, setList] = useState<AgentInfo[]>([]);
  const [attempt, retry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, fail] = useState("");
  const [id, choose] = useState(agentId(setup.provider));
  const [models, setModels] = useState(setup.models);
  const field = useId();
  useEffect(() => {
    let current = true;
    setLoading(true);
    fail("");
    void bridge.list(attempt > 0).then((all) => {
      if (!current) return;
      setList(all);
      const ready = all.find((a) => a.found && a.signedIn === "yes");
      choose((saved) => saved ?? ready?.id ?? all.find((a) => a.found)?.id ?? all[0]?.id);
    }, (e) => { if (current) fail(reason(e)); }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [bridge, attempt]);
  const selected = list.find((a) => a.id === id);
  const next: Setup = { ...setup, models, provider: id ? `agent:${id}` : setup.provider };
  const model = modelOf(next);
  const change = (value: string) => setModels({ ...models, [next.provider]: value });
  const first = `The one set in ${selected?.name}`;
  return <div className="st-panel st-setup st-agents">
    <div className="st-title"><h2>Which assistant do you use?</h2>
      {back && <button type="button" autoFocus className="st-tool" aria-label="Back to the conversation" onClick={back}><Icon name="cross" /></button>}
    </div>
    <p>Your subscription limits apply. Your chosen provider receives your message and block. StemBlocks never sees your password or key.</p>
    <fieldset disabled={busy} aria-label="Assistant">
      {list.map((a) => <label key={a.id} className="st-radio">
        <input type="radio" name={field} checked={id === a.id} onChange={() => choose(a.id)} />
        <span>{a.name}</span>
        <small>{!a.found ? "Not installed" : a.signedIn === "no" ? "Not signed in" : a.signedIn === "yes" ? "Ready" : "Sign-in unknown"}{a.found && a.version && <span> · {a.version}</span>}</small>
      </label>)}
    </fieldset>
    <div className="st-agent-choice">
      {error && <p role="alert" className="st-bad">{error}</p>}
      {selected && (!selected.found
        ? <a href={selected.install} onClick={(e) => { if (host.visit) { e.preventDefault(); host.visit(selected.install); } }}>Install {selected.name}</a>
        : selected.signedIn === "no"
          ? <div>Run this in your terminal to sign in.<pre tabIndex={0}>{selected.login}</pre><Copy text={selected.login}>Copy command</Copy></div>
          : <div className="st-setup-field">
            <label htmlFor={field}>AI model</label>
            {selected.models.length ? <SelectField id={field} value={model} placeholder={first} onValueChange={change}
              options={[{ value: "", label: first }, ...selected.models.map((m) => ({ value: m.id, label: m.name }))]} />
              : <input id={field} placeholder={first} value={model} spellCheck={false} onChange={(e) => change(e.target.value)} />}
          </div>)}
      <div className="st-agent-actions">
        {selected?.found && selected.signedIn !== "no" && <button type="button" className="st-button st-main" disabled={busy || loading || !!error} onClick={() => { saveSetup(next); done(next); }}>Use {selected.name}</button>}
        <button type="button" className="st-swap" disabled={loading} onClick={() => retry(attempt + 1)}>{loading ? "Checking…" : "Check again"}</button>
      </div>
    </div>
    <Fold summary="Use a key instead" defaultOpen={!!back && !agentId(setup.provider)}>{children}</Fold>
    <Fold summary="Use it from your own terminal"><Terminal bridge={bridge} initial={id ?? "claude"} /></Fold>
  </div>;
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
