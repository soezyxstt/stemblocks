/** What an AI model is called on the screen, whose it is, and which ones a person wants to see. */
import type { Choice } from "./keys.ts";

export type LogoName = "claude" | "openai" | "gemini" | "xai" | "deepseek" | "mistral" | "meta" | "kimi" | "qwen" | "openrouter" | "groq" | "antigravity" | "opencode" | "zai" | "minimax" | "nvidia";
const OWNERS: [RegExp, LogoName][] = [
  [/claude|\b(opus|sonnet|haiku|fable)\b/, "claude"], [/\bgpt|chatgpt|codex|openai|\bo[134]\b/, "openai"], [/gemini|gemma/, "gemini"], [/grok/, "xai"], [/deepseek/, "deepseek"],
  [/[dcx]?stral\b|mistral|mixtral/, "mistral"], [/llama/, "meta"], [/kimi|moonshot/, "kimi"], [/qwen|qwq/, "qwen"], [/\bglm/, "zai"], [/minimax/, "minimax"], [/nemotron|nvidia/, "nvidia"],
];
/** Of the one who gives access: a program or a provider */
const GIVERS: Partial<Record<string, LogoName>> = {
  "agent:claude": "claude", "agent:codex": "openai", "agent:antigravity": "antigravity", "agent:opencode": "opencode", claude: "claude", openai: "openai", google: "gemini", openrouter: "openrouter",
  xai: "xai", deepseek: "deepseek", mistral: "mistral", groq: "groq", moonshot: "kimi", qwen: "qwen",
};
export const logoOf = (provider: Choice): LogoName | undefined => GIVERS[provider];
/** Of the maker. A name that says nothing gets the mark of the one who gives access */
export const modelLogo = (provider: Choice, id: string, name = ""): LogoName | undefined => {
  // "openai/gpt-oss" is by OpenAI, and "groq/llama" by Meta: the model says more than what stands before it
  for (const s of [id.slice(id.lastIndexOf("/") + 1), name, id]) for (const [re, logo] of OWNERS) if (re.test(s.toLowerCase())) return logo;
  return logoOf(provider);
};

const WHOLE: Record<string, string> = { gpt: "GPT", chatgpt: "ChatGPT", glm: "GLM", oss: "OSS", deepseek: "DeepSeek", minimax: "MiniMax", xai: "xAI", qwq: "QwQ", vl: "VL", ai: "AI", it: "IT" };
/** The name that the provider gives, or one made of the code: gemini-4-neon is Gemini 4 Neon. */
export function modelName(id: string, given?: string): string {
  // A name has capitals or spaces. A code has neither
  if (given && given !== id && /[A-Z\s]/.test(given)) return given.trim();
  const code = id.slice(id.lastIndexOf("/") + 1);
  const [main, more] = code.split(":");
  const words = main.replace(/[-_@](?:20\d{6}|20\d\d-\d\d-\d\d)(?=$|[-_])/, "").split(/[-_\s]+/).filter(Boolean);
  const out: string[] = [];
  for (const w of words) {
    const last = out.at(-1);
    // claude-opus-5-6 has the version 5.6
    if (/^\d$/.test(w) && last && /^\d{1,2}$/.test(last)) out[out.length - 1] = `${last}.${w}`;
    else if (last === "GPT" && /^\d/.test(w)) out[out.length - 1] = `GPT-${w}`;
    else out.push(WHOLE[w.toLowerCase()] ?? (/^(?:o\d|\d+(?:\.\d+)?[a-z]?)$/.test(w) ? w.replace(/^(\d+)b$/, "$1B") : w[0].toUpperCase() + w.slice(1)));
  }
  return (out.join(" ") || id) + (more ? ` (${more})` : "");
}

/** What a person wants in the list of one provider, by the codes of the AI models */
export type Shown = { /** First in the list */ stars: string[]; hidden: string[]; /** Those that were moved. The others follow as the provider gives them */ order: string[] };
export const ALL_SHOWN: Shown = { stars: [], hidden: [], order: [] };
export function readShown(v: unknown): Record<string, Shown> {
  if (typeof v !== "object" || !v || Array.isArray(v)) return {};
  const ids = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter((s): s is string => typeof s === "string" && !!s))] : []);
  return Object.fromEntries(Object.entries(v as Record<string, Partial<Shown> | null>).map(([k, s]) => [k, { stars: ids(s?.stars), hidden: ids(s?.hidden), order: ids(s?.order) }]));
}
/** Favourites, the rest, and what is hidden, each in the order of the person */
export function sorted<T extends { model: string }>(all: readonly T[], { stars, hidden, order }: Shown = ALL_SHOWN): { stars: T[]; rest: T[]; hidden: T[] } {
  const place = new Map(order.map((id, i) => [id, i]));
  const put = [...all].sort((a, b) => (place.get(a.model) ?? Infinity) - (place.get(b.model) ?? Infinity) || 0);
  // Two that were never moved compare as NaN, and stay as they are
  const off = new Set(hidden);
  const on = new Set(stars);
  return { stars: put.filter((e) => !off.has(e.model) && on.has(e.model)), rest: put.filter((e) => !off.has(e.model) && !on.has(e.model)), hidden: put.filter((e) => off.has(e.model)) };
}
/** Moves one up or down among its neighbours. All of them get a place then, because a neighbour without one has none to change with */
export function moved<T extends { model: string }>(all: readonly T[], shown: Shown, model: string, by: -1 | 1): Shown {
  const groups = sorted(all, shown);
  const group = [groups.stars, groups.rest].find((g) => g.some((e) => e.model === model));
  const at = group?.findIndex((e) => e.model === model) ?? -1;
  if (!group || !group[at + by]) return shown;
  [group[at], group[at + by]] = [group[at + by], group[at]];
  return { ...shown, order: [...groups.stars, ...groups.rest, ...groups.hidden].map((e) => e.model) };
}
