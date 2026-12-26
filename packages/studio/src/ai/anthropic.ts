/** Claude, straight from the browser with the key of the person. This file loads with the first question. */
import Anthropic from "@anthropic-ai/sdk";
import { wordsFor } from "./openai.ts";
import { Cut, Plain, stopped, type Message, type Provider, type Request, type Turn } from "./types.ts";

type Block = Anthropic.Beta.BetaContentBlockParam;
function wire(messages: readonly Message[]): Anthropic.Beta.BetaMessageParam[] {
  return messages.map((m) => {
    if (m.role === "user") return { role: "user", content: m.images ? [...m.images.map((i) => ({ type: "image" as const, source: { type: "base64" as const, media_type: i.mime, data: i.base64 } })), { type: "text" as const, text: m.text }] : m.text };
    // Unchanged, with its thinking blocks: they are only valid in the conversation they come from
    if (m.role === "assistant") return { role: "assistant", content: m.turn.raw as Block[] };
    return {
      role: "user",
      content: m.results.map((r) => ({
        type: "tool_result" as const, tool_use_id: r.id, ...(r.error && { is_error: true }),
        content: [{ type: "text" as const, text: r.text }, ...(r.image ? [{ type: "image" as const, source: { type: "base64" as const, media_type: r.image.mime, data: r.image.base64 } }] : [])],
      })),
    };
  });
}

export function anthropic({ key, model, level = "medium", fetch }: { key: string; model: string; level?: "low" | "medium" | "high" | "xhigh" | "max"; fetch?: typeof globalThis.fetch }): Provider {
  const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, logLevel: "off", maxRetries: 2, ...(fetch && { fetch }) });
  return {
    async send({ system, tools, messages, signal, onText }: Request): Promise<Turn> {
      try {
        const stream = client.beta.messages.stream(
          {
            model, max_tokens: 32000,
            system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
            tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema, eager_input_streaming: true })),
            messages: wire(messages),
            output_config: { effort: level },
            cache_control: { type: "ephemeral" },
            // When the safety check of the model declines, another Claude model may answer. Haiku has no such way
            ...(!model.includes("haiku") && { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
          },
          { signal },
        );
        stream.on("text", onText);
        const m = await stream.finalMessage();
        const text = m.content.flatMap((b) => (b.type === "text" ? b.text : [])).join("\n\n");
        const calls = m.content.flatMap((b) => (b.type === "tool_use" ? { id: b.id, name: b.name, input: b.input } : []));
        const why = m.stop_reason as string | null;
        const stop: Turn["stop"] =
          why === "tool_use" ? "tools" : why === "refusal" ? "refused" : why === "pause_turn" ? "pause" : why === "schema_enforcement_failed" ? "again"
          : why === "max_tokens" || why === "model_context_window_exceeded" ? "length" : "end";
        const u = m.usage;
        return { text, calls: stop === "tools" ? calls : [], stop, raw: m.content, usage: { in: u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0), cached: u.cache_read_input_tokens ?? 0, out: u.output_tokens } };
      } catch (e) {
        if (stopped(e, signal) || e instanceof Anthropic.APIUserAbortError) throw new DOMException("Stopped", "AbortError");
        if (e instanceof Anthropic.APIConnectionError) throw new Cut("The connection was lost");
        if (e instanceof Anthropic.APIError) {
          // An error in the middle of a stream has no status
          if (e.status === undefined) throw new Cut("The provider stopped with an error");
          if (e.status === 400 && /credit/i.test(e.message)) throw new Plain(wordsFor(402, model));
          if (e.status === 400 && /too long|context/i.test(e.message)) throw new Plain(wordsFor(413, model));
          if (e.status === 400 && /retention/i.test(e.message)) throw new Plain("This model needs an account that keeps requests for 30 days. Choose another model, or change this in the Claude Console");
          throw new Plain(wordsFor(e.status, model));
        }
        if (e instanceof Anthropic.AnthropicError) throw new Cut("The stream ended early");
        throw e;
      }
    },
  };
}
