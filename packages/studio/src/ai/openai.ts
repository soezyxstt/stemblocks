/** Any address that speaks the chat format of OpenAI: OpenRouter, Gemini, DeepSeek, Mistral, Ollama and more. */
import type { Dialect } from "./providers.ts";
import { Cut, Plain, stopped, type Call, type Message, type Provider, type Request, type Turn } from "./types.ts";

export type Options = { base: string; model: string; key?: string; /** The model can look at pictures */ sees: boolean; /** How long it thinks */ level?: string; dialect?: Dialect; /** Ask for the number of tokens. Not every server knows this field */ counts?: boolean; fetch?: typeof fetch };

/** Why an address cannot be used, or null. A key must not travel in the open. */
export function badAddress(base: string): string | null {
  let u: URL;
  try {
    u = new URL(base);
  } catch {
    return "Write the whole address, as in https://openrouter.ai/api/v1";
  }
  const near = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && near)) return "The address must start with https. Only a program on this computer may use http";
  if (u.username || u.password) return "Take the name and password out of the address";
  return null;
}
export const endpoint = (base: string): string => {
  const u = new URL(base);
  u.pathname = u.pathname.replace(/\/+$/, "");
  if (!u.pathname.endsWith("/chat/completions")) u.pathname += "/chat/completions";
  return u.href;
};

/** Mistral requires tool_call_id to be exactly 9 alphanumeric characters (a-z, A-Z, 0-9). */
export function mistralId(raw: string, used: Map<string, string>): string {
  const prev = used.get(raw);
  if (prev) return prev;
  const clean = raw.replace(/[^a-zA-Z0-9]/g, "");
  let id = clean.length >= 9 ? clean.slice(0, 9) : `${clean}000000000`.slice(0, 9);
  const taken = new Set(used.values());
  let n = 1;
  while (taken.has(id)) id = `${clean.slice(0, 6)}${String(n++).padStart(3, "0")}`.padEnd(9, "0").slice(0, 9);
  used.set(raw, id);
  return id;
}

/** Extracts a short, plain provider error message for HTTP 400, stripping anything that looks like a key. */
export function briefError(bodyText: string, key?: string): string | null {
  if (!bodyText.trim()) return null;
  let msg = "";
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: unknown } | string; message?: unknown; detail?: unknown };
    const m = typeof parsed.error === "string" ? parsed.error : parsed.error?.message ?? parsed.message ?? parsed.detail;
    if (typeof m === "string") msg = m;
  } catch {
    return null;
  }
  if (!msg.trim()) return null;
  if (key && key.length >= 4) msg = msg.split(key).join("");
  msg = msg
    .replace(/\b(?:sk|pk|xai|gsk|AIza|key)[-_][A-Za-z0-9_-]{6,}\b/gi, "")
    .replace(/\bBearer\s+\S+/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!msg) return null;
  const sentences = msg.match(/[^.!?]+[.!?]?/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
  const cut = sentences.slice(0, 2).join(" ");
  return cut.length > 220 ? `${cut.slice(0, 217).trimEnd()}...` : cut;
}

/** The words of a message whose pictures the model cannot see */
export const unseen = (m: { text: string; images?: readonly unknown[] }) => (m.images ? `${m.text}\n\nYou cannot see the attached pictures. Say so, and ask for their content in words if you need it` : m.text);

function wire(messages: readonly Message[], sees: boolean, dialect: Dialect): unknown[] {
  const mistral = dialect === "mistral";
  const ids = new Map<string, string>();
  const out: unknown[] = [];
  for (const m of messages) {
    if (m.role === "user") {
      // Mistral forbids a user message directly after a tool message
      const last = out.at(-1) as { role?: string } | undefined;
      if (mistral && last?.role === "tool") out.push({ role: "assistant", content: "Understood." });
      out.push({ role: "user", content: m.images && sees ? [{ type: "text", text: m.text }, ...m.images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mime};base64,${i.base64}` } }))] : unseen(m) });
      continue;
    }
    if (m.role === "assistant") {
      const raw = m.turn.raw as Record<string, unknown>;
      if (mistral && Array.isArray(raw.tool_calls)) {
        out.push({
          ...raw,
          tool_calls: (raw.tool_calls as { id?: string; [k: string]: unknown }[]).map((c) => ({ ...c, id: mistralId(String(c.id ?? ""), ids) })),
        });
      } else {
        out.push(raw);
      }
      continue;
    }
    const pictures = m.results.filter((r) => r.image);
    for (const r of m.results) {
      out.push({
        role: "tool",
        tool_call_id: mistral ? mistralId(r.id, ids) : r.id,
        ...(mistral && { name: r.name }),
        content: r.image && !sees ? `${r.text}\nYou cannot see pictures, so go by the words above` : r.text,
      });
    }
    if (sees && pictures.length) {
      if (mistral) out.push({ role: "assistant", content: "I have the tool results. Show me the picture." });
      out.push({
        role: "user",
        content: [
          { type: "text", text: "The pictures that the tools drew:" },
          ...pictures.map((r) => ({ type: "image_url", image_url: { url: `data:${r.image!.mime};base64,${r.image!.base64}` } })),
        ],
      });
    }
  }
  return out;
}

/** The lines of a stream of server-sent events. */
export async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const text = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      rest += done ? text.decode() : text.decode(value, { stream: true });
      const lines = rest.split(/\r?\n/);
      rest = done ? "" : lines.pop()!;
      for (const l of lines) if (l.startsWith("data:")) yield l.slice(5).trim();
      if (done) return;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

export const wordsFor = (status: number, model: string): string =>
  status === 401 || status === 403 ? "The provider does not accept this key. Check it in the settings of the assistant"
  : status === 404 ? `The provider does not know the model "${model}", or the address is wrong. Check both in the settings of the assistant`
  : status === 402 ? "The account of this key has no credit left. Add some at the provider"
  : status === 413 ? "The conversation has become too long for this model. Start a new one"
  : status === 429 ? "Too many requests, or the limit of the key is reached. Wait a minute and ask again"
  : status >= 500 ? "The provider has a problem at the moment. Ask again in a minute"
  : "The provider did not accept the request. Check in the settings that the model can use tools";

export function openai({ base, model, key, sees, level, dialect = "standard", counts = false, fetch: get = fetch }: Options): Provider {
  return {
    async send({ system, tools, messages, signal, onText }: Request): Promise<Turn> {
      const bad = badAddress(base);
      if (bad) throw new Plain(bad);
      let r: Response;
      try {
        r = await get(endpoint(base), {
          method: "POST", signal, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", cache: "no-store",
          headers: { "content-type": "application/json", ...(key && { authorization: `Bearer ${key}` }) },
          body: JSON.stringify({ model, stream: true, ...(counts && { stream_options: { include_usage: true } }),
            ...(level && (dialect === "openrouter" ? { reasoning: { effort: level } } : { reasoning_effort: level })),
            // Claude keeps nothing in its cache unless it is asked to. Other models do so by themselves
            ...(dialect === "openrouter" && /^~?anthropic\//.test(model) && { cache_control: { type: "ephemeral" } }), messages: [{ role: "system", content: system }, ...wire(messages, sees, dialect)], tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.schema } })) }),
        });
      } catch (e) {
        if (stopped(e, signal)) throw e;
        throw new Plain(`No answer from ${new URL(base).host}. Check the address and your connection. The provider must also allow requests from a web page (CORS)`);
      }
      if (!r.ok || !r.body) {
        const bodyText = r.status === 400 ? await r.text().catch(() => "") : (await r.body?.cancel().catch(() => {}), "");
        if (r.status === 400) {
          const reason = briefError(bodyText, key);
          throw new Plain(reason ? `The provider did not accept the request: ${reason}` : wordsFor(400, model));
        }
        throw new Plain(wordsFor(r.status, model));
      }
      let text = "";
      let reasoningContent = "";
      const reasoningDetails: unknown[] = [];
      let why: string | null = null;
      let whole = false;
      let usage: Turn["usage"];
      const calls: { id: string; name: string; args: string; extra?: Record<string, unknown> }[] = [];
      try {
        for await (const data of events(r.body)) {
          if (data === "[DONE]") {
            whole = true;
            break;
          }
          let c: {
            error?: unknown;
            usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } | null; /** DeepSeek */ prompt_cache_hit_tokens?: number };
            choices?: {
              finish_reason?: string | null;
              delta?: {
                content?: string | null;
                reasoning_content?: string | null;
                reasoning_details?: unknown[];
                tool_calls?: { index?: number; id?: string; extra_content?: Record<string, unknown>; function?: { name?: string; arguments?: string } }[];
              };
            }[];
          };
          try {
            c = JSON.parse(data);
          } catch {
            throw new Cut("A broken line in the stream");
          }
          if (c.error) throw new Cut("The provider stopped with an error");
          if (c.usage) usage = { in: c.usage.prompt_tokens ?? 0, cached: c.usage.prompt_tokens_details?.cached_tokens ?? c.usage.prompt_cache_hit_tokens ?? 0, out: c.usage.completion_tokens ?? 0 };
          const one = c.choices?.[0];
          if (!one) continue;
          if (typeof one.delta?.content === "string" && one.delta.content) {
            text += one.delta.content;
            onText(one.delta.content);
          }
          if (dialect === "reasoning_content" && typeof one.delta?.reasoning_content === "string") {
            reasoningContent += one.delta.reasoning_content;
          }
          if (dialect === "openrouter" && Array.isArray(one.delta?.reasoning_details)) {
            reasoningDetails.push(...one.delta.reasoning_details);
          }
          for (const t of one.delta?.tool_calls ?? []) {
            const at = t.index ?? (t.id ? calls.length : Math.max(0, calls.length - 1));
            const call = (calls[at] ??= { id: "", name: "", args: "" });
            if (t.id) call.id = t.id;
            if (t.function?.name) call.name = t.function.name;
            if (t.extra_content && typeof t.extra_content === "object") call.extra = t.extra_content;
            call.args += t.function?.arguments ?? "";
          }
          if (one.finish_reason) why = one.finish_reason;
        }
      } catch (e) {
        if (stopped(e, signal) || e instanceof Cut) throw e;
        throw new Cut("The connection was lost");
      }
      if (!whole && why === null) throw new Cut("The stream ended early");
      const got = calls.filter(Boolean).map((c, i) => ({ ...c, id: c.id || `call_${messages.length}_${i}` }));
      const stop: Turn["stop"] = why === "length" ? "length" : why === "content_filter" ? "refused" : got.length ? "tools" : "end";
      const parsed = got.map((c): Call => {
        try {
          return { id: c.id, name: c.name, input: JSON.parse(c.args || "{}") };
        } catch {
          return { id: c.id, name: c.name, input: {}, bad: "they are not valid JSON" };
        }
      });
      const raw: Record<string, unknown> = {
        role: "assistant", content: text || (got.length ? null : ""),
        ...(dialect === "reasoning_content" && reasoningContent && { reasoning_content: reasoningContent }),
        ...(dialect === "openrouter" && reasoningDetails.length > 0 && { reasoning_details: reasoningDetails }),
        // Some servers read the arguments of earlier calls again, so broken ones do not go back
        ...(got.length && {
          tool_calls: got.map((c, i) => ({
            id: c.id, type: "function",
            ...(dialect === "gemini" && c.extra ? { extra_content: c.extra } : {}),
            function: { name: c.name, arguments: parsed[i].bad ? "{}" : c.args || "{}" },
          })),
        }),
      };
      return { text, calls: parsed, stop, raw, usage };
    },
  };
}
