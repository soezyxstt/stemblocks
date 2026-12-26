/** Which model answers, and where its key is. The key is in memory unless the person asks for more. */
import { badAddress } from "./openai.ts";
import { providerByBase, providerById, type ProviderId } from "./providers.ts";
import type { Provider } from "./types.ts";
import type { AgentId } from "../host/agents.ts";

export const agentId = (choice: unknown): AgentId | undefined => {
  if (typeof choice === "string" && /^agent:(claude|codex|antigravity|opencode)$/.test(choice)) return choice.slice(6) as AgentId;
};
export type Choice = `agent:${AgentId}` | ProviderId | "custom" | "hosted";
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
    return { provider, models, base, sees, seesBy };
  } catch {
    return FIRST;
  }
}
export function savedSetup(desktop = false): Setup | null {
  const raw = store(() => localStorage)?.getItem(SETUP);
  return raw ? parseSetup(raw, desktop) : null;
}
export function loadSetup(): Setup {
  return savedSetup() ?? FIRST;
}
export function saveSetup(s: Setup): void {
  try {
    localStorage.setItem(SETUP, JSON.stringify(s));
  } catch {
    // The choice then lasts as long as the page
  }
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
/** Another one of these means another conversation: a model cannot go on from the notes of another. */
export const voice = (s: Setup): string => `${s.provider} ${baseOf(s)} ${modelOf(s).trim()}`;

export async function providerFor(s: Setup): Promise<Provider> {
  if (s.provider === "claude") return (await import("./anthropic.ts")).anthropic({ key: keyFor(s), model: modelOf(s) });
  if (s.provider === "hosted") return (await import("./openai.ts")).openai({ ...HOSTED!, sees: true });
  const spec = providerById(s.provider);
  const model = modelOf(s).trim();
  const key = keyFor(s) || undefined;
  const sees = seesOf(s);
  if (spec?.protocol === "responses") return (await import("./responses.ts")).responses({ base: spec.base, model, key, sees });
  return (await import("./openai.ts")).openai({ base: baseOf(s), model, key, sees, dialect: spec?.dialect ?? "standard", counts: !!spec && spec.id !== "mistral" });
}
