/** OpenAI Responses API (/v1/responses), streaming with stateless reasoning preservation. */
import { badAddress, briefError, events, unseen, wordsFor } from "./openai.ts";
import { Cut, Plain, stopped, type Call, type Message, type Provider, type Request, type Turn } from "./types.ts";

export type ResponsesOptions = { base: string; model: string; key?: string; sees: boolean; /** How long it thinks */ level?: string; fetch?: typeof fetch };

export const responsesEndpoint = (base: string): string => {
  const u = new URL(base);
  u.pathname = u.pathname.replace(/\/+$/, "");
  if (!u.pathname.endsWith("/responses")) u.pathname += "/responses";
  return u.href;
};

function wire(messages: readonly Message[], sees: boolean): unknown[] {
  return messages.flatMap((m): unknown[] => {
    if (m.role === "user") return [{ role: "user", content: m.images && sees ? [{ type: "input_text", text: m.text }, ...m.images.map((i) => ({ type: "input_image", image_url: `data:${i.mime};base64,${i.base64}` }))] : unseen(m) }];
    if (m.role === "assistant") return Array.isArray(m.turn.raw) ? m.turn.raw : [];
    return m.results.map((r) => ({
      type: "function_call_output",
      call_id: r.id,
      output: r.image && sees
        ? [{ type: "input_text", text: r.text }, { type: "input_image", image_url: `data:${r.image.mime};base64,${r.image.base64}` }]
        : r.image && !sees ? `${r.text}\nYou cannot see pictures, so go by the words above` : r.text,
    }));
  });
}

type StreamItem = { type?: string; id?: string; call_id?: string; name?: string; arguments?: string; content?: { type?: string; text?: string }[]; [k: string]: unknown };

export function responses({ base, model, key, sees, level, fetch: get = fetch }: ResponsesOptions): Provider {
  return {
    async send({ system, tools, messages, signal, onText }: Request): Promise<Turn> {
      const bad = badAddress(base);
      if (bad) throw new Plain(bad);
      let r: Response;
      try {
        r = await get(responsesEndpoint(base), {
          method: "POST", signal, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", cache: "no-store",
          headers: { "content-type": "application/json", ...(key && { authorization: `Bearer ${key}` }) },
          body: JSON.stringify({
            model, stream: true, store: false,
            instructions: system,
            // The instructions are the same for everybody, so requests with one key find them in the cache more often
            prompt_cache_key: "stemblocks-studio",
            // Models that do not reason refuse this with an error 400
            ...(!/^(ft:)?(gpt-[34]|chatgpt)/.test(model) && { include: ["reasoning.encrypted_content"] }),
            ...(level && { reasoning: { effort: level } }),
            input: wire(messages, sees),
            // Without strict: false this API makes every optional field of a tool required
            tools: tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: t.schema, strict: false })),
          }),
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
      let done = false;
      let stop: Turn["stop"] = "end";
      let usage: Turn["usage"];
      const items: StreamItem[] = [];
      try {
        for await (const data of events(r.body)) {
          if (data === "[DONE]") {
            done = true;
            break;
          }
          let ev: {
            type?: string;
            delta?: string;
            item?: StreamItem;
            response?: { status?: string; incomplete_details?: { reason?: string }; output?: StreamItem[]; usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } } };
            error?: { message?: string };
          };
          try {
            ev = JSON.parse(data);
          } catch {
            throw new Cut("A broken line in the stream");
          }
          if (ev.type === "error" || ev.type === "response.failed") {
            throw new Cut("The provider stopped with an error");
          }
          if (ev.type === "response.output_text.delta" && typeof ev.delta === "string" && ev.delta) {
            text += ev.delta;
            onText(ev.delta);
          } else if (ev.type === "response.output_item.done" && ev.item) {
            items.push(ev.item);
          } else if (ev.type === "response.completed" || ev.type === "response.incomplete") {
            done = true;
            if (!items.length && Array.isArray(ev.response?.output)) items.push(...ev.response.output);
            if (ev.response?.usage) usage = { in: ev.response.usage.input_tokens ?? 0, cached: ev.response.usage.input_tokens_details?.cached_tokens ?? 0, out: ev.response.usage.output_tokens ?? 0 };
            const reason = ev.response?.incomplete_details?.reason;
            if (ev.type === "response.incomplete") stop = reason === "content_filter" ? "refused" : "length";
          }
        }
      } catch (e) {
        if (stopped(e, signal) || e instanceof Cut) throw e;
        throw new Cut("The connection was lost");
      }
      if (!done) throw new Cut("The stream ended early");
      const rawCalls = items.filter((i) => i.type === "function_call");
      const calls = rawCalls.map((c, idx): Call => {
        const id = c.call_id || c.id || `call_${messages.length}_${idx}`;
        const name = String(c.name ?? "");
        try {
          return { id, name, input: JSON.parse(c.arguments || "{}") };
        } catch {
          return { id, name, input: {}, bad: "they are not valid JSON" };
        }
      });
      if (stop === "end" && calls.length) stop = "tools";
      // Keep output items verbatim (including reasoning.encrypted_content), sanitising broken tool args
      let ci = 0;
      const raw = items.map((item) => {
        if (item.type !== "function_call") return item;
        const parsed = calls[ci++];
        return parsed.bad ? { ...item, call_id: parsed.id, arguments: "{}" } : { ...item, call_id: parsed.id };
      });
      return { text, calls, stop, raw, usage };
    },
  };
}
