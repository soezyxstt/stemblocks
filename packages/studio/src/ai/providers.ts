/** The ten built-in providers and how to fetch their model lists. */
import { badAddress } from "./openai.ts";

export type ProviderId = "claude" | "openai" | "google" | "openrouter" | "xai" | "deepseek" | "mistral" | "groq" | "moonshot" | "qwen";
export type Protocol = "anthropic" | "responses" | "chat";
export type Dialect = "standard" | "gemini" | "reasoning_content" | "openrouter" | "mistral";

export type ProviderSpec = {
  id: ProviderId;
  name: string;
  say: string;
  base: string;
  keysUrl: string;
  protocol: Protocol;
  dialect?: Dialect;
  /** Preferred defaults, used only when present in the fetched list. */
  prefer?: readonly string[];
  /** True when GET /models works without a key. */
  publicModels?: boolean;
};

export const PROVIDERS: readonly ProviderSpec[] = [
  {
    id: "claude", name: "Claude",
    say: "Anthropic models. Needs an API key from the Claude Console.",
    base: "https://api.anthropic.com/v1", keysUrl: "https://platform.claude.com/settings/keys",
    protocol: "anthropic",
  },
  {
    id: "openai", name: "OpenAI",
    say: "Models used by Codex. Needs an API key; a ChatGPT subscription cannot be used on a web page.",
    base: "https://api.openai.com/v1", keysUrl: "https://platform.openai.com/api-keys",
    protocol: "responses",
    prefer: ["gpt-6.3-astra", "gpt-6.2-sol", "gpt-5.2-codex", "gpt-5.1-codex", "gpt-5", "gpt-4.1", "gpt-4o"],
  },
  {
    id: "google", name: "Google Gemini",
    say: "Models used by Antigravity. Needs an API key; a Google AI subscription cannot be used on a web page.",
    base: "https://generativelanguage.googleapis.com/v1beta/openai", keysUrl: "https://aistudio.google.com/apikey",
    protocol: "chat", dialect: "gemini",
    prefer: ["gemini-4-neon", "gemini-3-pro", "gemini-2.5-pro", "gemini-2.5-flash"],
  },
  {
    id: "openrouter", name: "OpenRouter",
    say: "Many providers through one key. The model list loads without a key.",
    base: "https://openrouter.ai/api/v1", keysUrl: "https://openrouter.ai/settings/keys",
    protocol: "chat", dialect: "openrouter", publicModels: true,
    prefer: ["anthropic/claude-opus-5.6", "openai/gpt-6.3-astra", "google/gemini-4-neon", "openai/gpt-6.2-sol"],
  },
  {
    id: "xai", name: "xAI",
    say: "Grok models with a key from the xAI Console.",
    base: "https://api.x.ai/v1", keysUrl: "https://console.x.ai",
    protocol: "chat",
    prefer: ["grok-4", "grok-3"],
  },
  {
    id: "deepseek", name: "DeepSeek",
    say: "DeepSeek chat and reasoning models.",
    base: "https://api.deepseek.com", keysUrl: "https://platform.deepseek.com/api_keys",
    protocol: "chat", dialect: "reasoning_content",
    prefer: ["deepseek-chat", "deepseek-reasoner"],
  },
  {
    id: "mistral", name: "Mistral",
    say: "Mistral Large, Devstral and Codestral models.",
    base: "https://api.mistral.ai/v1", keysUrl: "https://console.mistral.ai/api-keys",
    protocol: "chat", dialect: "mistral",
    prefer: ["mistral-large-latest", "devstral-latest", "mistral-medium-latest"],
  },
  {
    id: "groq", name: "Groq",
    say: "Fast hosted open models.",
    base: "https://api.groq.com/openai/v1", keysUrl: "https://console.groq.com/keys",
    protocol: "chat",
    prefer: ["llama-3.3-70b-versatile", "openai/gpt-oss-120b"],
  },
  {
    id: "moonshot", name: "Moonshot Kimi",
    say: "Kimi models from Moonshot AI.",
    base: "https://api.moonshot.ai/v1", keysUrl: "https://platform.kimi.ai/console/api-keys",
    protocol: "chat", dialect: "reasoning_content",
    prefer: ["kimi-k3.1-pro", "kimi-k2.5", "kimi-k2-0905-preview"],
  },
  {
    id: "qwen", name: "Qwen",
    say: "Qwen models through Alibaba Cloud Model Studio, region Singapore.",
    base: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1", keysUrl: "https://www.alibabacloud.com/help/en/model-studio/get-api-key",
    protocol: "chat", dialect: "reasoning_content",
    prefer: ["qwen4-max", "qwen3-max", "qwen-max", "qwen-plus"],
  },
];

export const providerById = (id: string): ProviderSpec | undefined => PROVIDERS.find((p) => p.id === id);

const cleanUrl = (u: string): string => {
  try {
    const p = new URL(u);
    return `${p.origin}${p.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return "";
  }
};
/** Matches an old saved base URL to one of the ten known providers. */
export function providerByBase(base: string): ProviderSpec | undefined {
  const norm = cleanUrl(base);
  if (!norm) return undefined;
  return PROVIDERS.find((p) => {
    const pb = cleanUrl(p.base);
    return norm === pb || norm === `${pb}/chat/completions` || norm === `${pb}/responses`;
  });
}

export type ModelEntry = { id: string; name?: string; /** Defined when the provider reports vision support. */ sees?: boolean };

const SKIP_MODEL = /(?:^|[-/_:.])(embed|embedding|tts|whisper|speech|audio|realtime|transcribe|moderation|omni-moderation|rerank|dall-e|gpt-image|imagen|veo|sora|flux|stable-diffusion|midjourney|ideogram|recraft|music|babbage|davinci|aqa|text-search|text-similarity|code-search|guard|shield|safeguard)(?:$|[-/_:.])|:batch$/i;

export function modelsEndpoint(base: string): string {
  const u = new URL(base);
  u.pathname = u.pathname.replace(/\/+$/, "");
  u.pathname = u.pathname.replace(/\/(chat\/completions|responses)$/, "");
  if (!u.pathname.endsWith("/models")) u.pathname += "/models";
  return u.href;
}

type RawModel = {
  id?: unknown;
  name?: unknown;
  supported_parameters?: unknown;
  architecture?: { input_modalities?: unknown };
  capabilities?: { vision?: unknown; function_calling?: unknown };
};

export function filterModels(raw: readonly RawModel[], providerId: string): ModelEntry[] {
  const seen = new Set<string>();
  const out: ModelEntry[] = [];
  for (const m of raw) {
    if (typeof m.id !== "string" || !m.id.trim()) continue;
    const id = m.id.replace(/^models\//, "");
    if (seen.has(id) || SKIP_MODEL.test(id)) continue;
    if (providerId === "openrouter") {
      if (!Array.isArray(m.supported_parameters) || !m.supported_parameters.includes("tools")) continue;
    } else if (m.capabilities && m.capabilities.function_calling === false) {
      continue;
    }
    seen.add(id);
    const mods = Array.isArray(m.architecture?.input_modalities) ? m.architecture.input_modalities : null;
    const sees = mods ? mods.includes("image") : typeof m.capabilities?.vision === "boolean" ? m.capabilities.vision : undefined;
    out.push({ id, ...(typeof m.name === "string" && m.name !== id ? { name: m.name } : {}), ...(sees !== undefined ? { sees } : {}) });
  }
  const spec = providerById(providerId);
  const rank = (id: string) => {
    const i = spec?.prefer?.indexOf(id) ?? -1;
    return i >= 0 ? i : 9999;
  };
  return out.sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
}

/** Preselects a sensible default only if it is in the fetched list. */
export function pickDefaultModel(models: readonly ModelEntry[], prefer?: readonly string[]): string | null {
  for (const id of prefer ?? []) if (models.some((m) => m.id === id)) return id;
  // The first of the alphabet may be old or dear, so the person chooses
  return null;
}

/** The lists that were loaded, by the address of the provider */
export const modelCache = new Map<string, ModelEntry[]>();
export async function fetchModels({ base, providerId, key, signal, fetch: get = fetch }: { base: string; providerId: string; key?: string; signal?: AbortSignal; fetch?: typeof fetch }): Promise<ModelEntry[]> {
  const bad = badAddress(base);
  if (bad) throw new Error(bad);
  const r = await get(modelsEndpoint(base), {
    method: "GET", signal, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", cache: "no-store",
    headers: { ...(key && { authorization: `Bearer ${key}` }) },
  });
  if (!r.ok) {
    await r.body?.cancel().catch(() => {});
    throw new Error(r.status === 401 || r.status === 403 ? "The provider did not accept this key" : `Could not load models (HTTP ${r.status})`);
  }
  const json = (await r.json()) as { data?: RawModel[]; models?: RawModel[] } | RawModel[];
  const list = Array.isArray(json) ? json : Array.isArray(json.data) ? json.data : Array.isArray(json.models) ? json.models : [];
  return filterModels(list, providerId);
}
