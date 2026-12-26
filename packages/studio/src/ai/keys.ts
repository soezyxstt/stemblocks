/** Which model answers, and where its key is. The key is in memory unless the person asks for more. */
import { badAddress } from "./openai.ts";
import { providerByBase, providerById, type ProviderId } from "./providers.ts";
import type { Provider } from "./types.ts";
import type { AgentId, AgentInfo } from "../host/agents.ts";
import type { Host } from "../host/host.ts";

export const agentId = (choice: unknown): AgentId | undefined => {
  if (typeof choice === "string" && /^agent:(claude|codex|antigravity|opencode)$/.test(choice)) return choice.slice(6) as AgentId;
};
export type Choice = `agent:${AgentId}` | ProviderId | "custom" | "hosted";
/** How long an AI model thinks before it answers. The names are those of the programs and the providers */
export const LEVELS = [
  { id: "low", name: "Low", say: "Quick answers" },
  { id: "medium", name: "Medium", say: "Good for most blocks" },
  { id: "high", name: "High", say: "For harder blocks" },
  { id: "xhigh", name: "Extra high", say: "Slow, for the hardest" },
  { id: "max", name: "Max", say: "Slowest, uses the most" },
] as const;
export type Level = (typeof LEVELS)[number]["id"];
const isLevel = (x: unknown): x is Level => LEVELS.some((l) => l.id === x);
/** What an assistant starts with each time a person chooses it. An empty model leaves the choice to the assistant */
export type Preset = { model: string; level?: Level; /** The model can look at pictures */ sees?: boolean };
export type Setup = {
  provider: Choice;
  /** Saved model id per provider, so switching keeps each provider's model */
  models: Partial<Record<Choice, string>>;
  /** Custom OpenAI-compatible address when provider === "custom" */
  base: string;
  /** Whether the selected model can look at pictures */
  sees: boolean;
  /** Per-provider picture preference */
  seesBy?: Partial<Record<Choice, boolean>>;
  /** The thinking level in use, per provider. None leaves it to the model */
  levels?: Partial<Record<Choice, Level>>;
  defaults?: Partial<Record<Choice, Preset>>;
  /** The providers with a key that the person has set up, in that order */
  added?: Choice[];
};

export const CLAUDE = [
  { id: "claude-opus-5-6", name: "Claude Opus 5.6", say: "A good choice for most blocks" },
  { id: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", say: "Costs about half as much" },
  { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", say: "The cheapest. For small changes" },
  { id: "claude-fable-5-2", name: "Claude Fable 5.2", say: "The most capable. Slower, and costs twice as much" },
] as const;

const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
/** An address without a key that the makers of a site can set when they build it. */
export const HOSTED = env.VITE_STUDIO_AI_URL ? { base: env.VITE_STUDIO_AI_URL, model: env.VITE_STUDIO_AI_MODEL ?? "default" } : null;

const SETUP = "stemblocks-studio:assistant";
const KEY = "stemblocks-studio:key:";
export const FIRST: Setup = { provider: HOSTED ? "hosted" : "claude", models: { claude: CLAUDE[0].id }, base: "", sees: true, seesBy: {} };

export const baseOf = (s: Setup): string => {
  if (s.provider === "hosted") return HOSTED?.base ?? "";
  if (s.provider === "custom") return s.base;
  return providerById(s.provider)?.base ?? "";
};
export const modelOf = (s: Setup): string => {
  if (s.provider === "hosted") return HOSTED?.model ?? "";
  const m = s.models[s.provider];
  if (m !== undefined) return m;
  return s.provider === "claude" ? CLAUDE[0].id : "";
};
export const seesOf = (s: Setup): boolean => s.seesBy?.[s.provider] ?? s.sees;

export const levelOf = (s: Setup): Level | undefined => s.levels?.[s.provider];
export const presetOf = (s: Setup, c: Choice): Preset => s.defaults?.[c] ?? { model: c === "claude" ? CLAUDE[0].id : "" };
/** Chooses an assistant, with its own default model and thinking level */
export function choosing(s: Setup, c: Choice): Setup {
  const { model, level, sees } = presetOf(s, c);
  return { ...s, provider: c, models: c === "hosted" ? s.models : { ...s.models, [c]: model }, levels: { ...s.levels, [c]: level }, seesBy: { ...s.seesBy, [c]: sees ?? s.seesBy?.[c] } };
}
/** Changes the default. The assistant in use takes it at once */
export function presetting(s: Setup, c: Choice, p: Preset): Setup {
  const next = { ...s, defaults: { ...s.defaults, [c]: p } };
  return s.provider === c ? choosing(next, c) : next;
}
const SOME: readonly Level[] = ["low", "medium", "high"];
/** The levels that a provider with a key takes for this model. Others refuse the question when they get one */
export function keyLevels(s: Setup): readonly Level[] {
  if (s.provider === "claude") return LEVELS.map((l) => l.id);
  if (s.provider === "openai") return /^(ft:)?(gpt-[34]|chatgpt)/.test(modelOf(s)) ? [] : SOME;
  return s.provider === "google" || s.provider === "openrouter" ? SOME : [];
}
/** The levels of an assistant on this computer. Not every program names them */
export function agentLevels(a: AgentInfo | undefined, model: string): readonly Level[] {
  // The program picks the model of "Automatic", so only what all of them take
  const known = (a?.models ?? []).filter((m) => m.levels && (!model || m.id === model));
  return known.length ? LEVELS.map((l) => l.id).filter((l) => known.every((m) => m.levels!.includes(l))) : SOME;
}

/** Where a key belongs to. A key for one provider origin is never sent to another. */
export const owner = (s: Setup): string => {
  if (s.provider === "hosted") return "hosted";
  const b = baseOf(s);
  return badAddress(b) ? "" : new URL(b).origin;
};
const keys = new Map<string, string>();
const store = (of: () => Storage): Storage | null => {
  try {
    return of();
  } catch {
    return null;
  }
};
const tab = () => store(() => sessionStorage);

/** A provider that a person sets up with a key or an address */
export const byKey = (c: unknown): c is Choice => c === "custom" || (typeof c === "string" && !!providerById(c));

/** Loads saved settings, migrating older { kind, claude, base, model } records cleanly. */
export function parseSetup(raw: string | null, desktop = false): Setup {
  try {
    const s = JSON.parse(raw ?? "{}") as Partial<Setup> & { kind?: string; claude?: string; model?: string };
    const models: Setup["models"] = Object.fromEntries(Object.entries(s.models ?? {}).filter(([, m]) => typeof m === "string"));
    const seesBy: Partial<Record<Choice, boolean>> = { ...s.seesBy };
    const sees = s.sees !== false;
    let provider: Choice = FIRST.provider;
    let base = String(s.base ?? "");
    if (agentId(s.provider)) provider = desktop ? s.provider! : FIRST.provider;
    else if (s.provider === "hosted" && HOSTED) provider = "hosted";
    else if (s.provider === "custom" || (typeof s.provider === "string" && providerById(s.provider))) provider = s.provider as Choice;
    else if (s.kind === "hosted" && HOSTED) provider = "hosted";
    else if (s.kind === "anthropic") {
      provider = "claude";
      if (CLAUDE.some((c) => c.id === s.claude)) models.claude = s.claude!;
    } else if (s.kind === "openai") {
      const known = providerByBase(base);
      if (known) {
        provider = known.id;
        if (s.model) models[known.id] = String(s.model);
      } else {
        provider = "custom";
        if (s.model) models.custom = String(s.model);
      }
    }
    if (!models.claude || !CLAUDE.some((c) => c.id === models.claude)) models.claude = CLAUDE[0].id;
    const added = (Array.isArray(s.added) ? s.added : []).filter((x, i, a) => byKey(x) && a.indexOf(x) === i);
    // What was set up before there was a list
    if (!Array.isArray(s.added) && (s.provider || s.kind) && byKey(provider) && !added.includes(provider)) added.push(provider);
    const levels: Setup["levels"] = Object.fromEntries(Object.entries(s.levels ?? {}).filter(([, l]) => isLevel(l)));
    // Before there were defaults, the model in use was the one that a person had set
    const from = s.defaults ?? Object.fromEntries(Object.entries(models).map(([c, model]) => [c, { model, sees: seesBy[c as Choice] }]));
    const defaults: Setup["defaults"] = Object.fromEntries(Object.entries(from).filter(([, p]) => typeof p?.model === "string").map(([c, p]) => [c, { model: p!.model, ...(isLevel(p!.level) && { level: p!.level }), ...(typeof p!.sees === "boolean" && { sees: p!.sees }) }]));
    return { provider, models, base, sees, seesBy, added, levels, defaults };
  } catch {
    return FIRST;
  }
}
// Settings and the assistant show the same choice, so a change is told to both
let stamp = 0;
let last: string | null = null;
const heard = new Set<() => void>();
const tell = () => {
  stamp++;
  for (const f of heard) f();
};
export const watchSetup = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};
/** Another number after each change of the choice or of a key */
export const setupStamp = () => stamp;
export function savedSetup(desktop = false): Setup | null {
  const raw = store(() => localStorage)?.getItem(SETUP) ?? last;
  return raw ? parseSetup(raw, desktop) : null;
}
export function loadSetup(): Setup {
  return savedSetup() ?? FIRST;
}
export function saveSetup(s: Setup): void {
  last = JSON.stringify(s);
  try {
    localStorage.setItem(SETUP, last);
  } catch {
    // The choice then lasts as long as the page
  }
  tell();
}
export function keyFor(s: Setup): string {
  const o = owner(s);
  if (!o) return "";
  return keys.get(o) ?? tab()?.getItem(KEY + o) ?? "";
}
export const keyIsKept = (s: Setup): boolean => {
  const o = owner(s);
  return !!o && !!tab()?.getItem(KEY + o);
};
export function saveKey(s: Setup, key: string, keep: boolean): void {
  const o = owner(s);
  if (!o) return;
  if (key) keys.set(o, key);
  else keys.delete(o);
  try {
    if (key && keep) tab()?.setItem(KEY + o, key);
    else tab()?.removeItem(KEY + o);
  } catch {
    // Then it stays in memory only
  }
  tell();
}
/** Brings the keys that the computer keeps into memory, once at the start */
export async function loadKeys(from: NonNullable<Host["keys"]>, s: Setup): Promise<void> {
  await Promise.all((s.added ?? []).map(async (provider) => {
    const o = owner({ ...s, provider });
    if (!o || keys.has(o)) return;
    const key = await from.get(o).catch(() => null);
    if (key && !keys.has(o)) keys.set(o, key);
  }));
  tell();
}
/** What is still missing before a question can be sent, or null. */
export function missing(s: Setup): string | null {
  if (agentId(s.provider)) return null;
  if (s.provider === "hosted") return HOSTED ? null : "This site has no assistant of its own";
  if (s.provider === "claude") return keyFor(s) ? null : "Add a key from the Claude Console";
  const b = baseOf(s);
  const bad = badAddress(b);
  if (bad) return bad;
  const spec = providerById(s.provider);
  if (spec && !keyFor(s)) return `Add an API key for ${spec.name}`;
  return modelOf(s).trim() ? null : "Choose or type the name of a model";
}
/** Like `missing`, also when nobody has been chosen. The app has no provider that everyone starts with */
export const lacking = (s: Setup | null, desktop: boolean): string | null =>
  desktop && (!s || (byKey(s.provider) && !s.added?.includes(s.provider))) ? "Choose an assistant" : missing(s ?? FIRST);
/** Another one of these means another conversation: a model cannot go on from the notes of another. */
export const voice = (s: Setup): string => `${s.provider} ${baseOf(s)} ${modelOf(s).trim()}`;

export async function providerFor(s: Setup): Promise<Provider> {
  if (s.provider === "claude") return (await import("./anthropic.ts")).anthropic({ key: keyFor(s), model: modelOf(s), level: levelOf(s) });
  if (s.provider === "hosted") return (await import("./openai.ts")).openai({ ...HOSTED!, sees: true });
  const spec = providerById(s.provider);
  const model = modelOf(s).trim();
  const key = keyFor(s) || undefined;
  const sees = seesOf(s);
  const wanted = levelOf(s);
  const level = wanted && keyLevels(s).includes(wanted) ? wanted : undefined;
  if (spec?.protocol === "responses") return (await import("./responses.ts")).responses({ base: spec.base, model, key, sees, level });
  return (await import("./openai.ts")).openai({ base: baseOf(s), model, key, sees, level, dialect: spec?.dialect ?? "standard", counts: !!spec && spec.id !== "mistral" });
}
