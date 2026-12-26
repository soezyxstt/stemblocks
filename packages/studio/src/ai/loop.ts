/**
 * The loop: ask the model, run the tools it calls, give the results back, until it has answered.
 * `history` only grows, and is always left in a state that the next question can follow.
 */
import { Cut, Plain, stopped, type Call, type Message, type Picture, type Provider, type Result, type Schema, type ToolSpec, type Turn, type Usage } from "./types.ts";

export type Tool = ToolSpec & { run: (input: Record<string, unknown>, signal: AbortSignal) => Promise<string | { text: string; image?: Result["image"] }> };
export type Event =
  | { t: "text"; s: string }
  | { t: "thought"; s: string }
  | { t: "writing"; name: string | null; s: string }
  /** The text of this step is gone: the connection was lost, or work was still open, and another answer follows */
  | { t: "again" }
  | { t: "turn"; turn: Turn }
  /** Comes for every answer of the provider, also for one that is not kept */
  | { t: "usage"; usage: Usage }
  | { t: "call"; call: Call }
  | { t: "result"; result: Result };
export type End = { why: "done" | "stopped" | "steps" | "length" | "refused" | "error"; message?: string };

const typeOf = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
/** Checks the arguments of a call. What a model sends is not trusted to fit. */
export function misfit(s: Record<string, unknown>, v: unknown, at = "input"): string | null {
  const type = s.type as string | undefined;
  if (type && !(type === "integer" ? Number.isInteger(v) : typeOf(v) === type)) return `${at} must be ${type === "object" ? "an object" : type === "array" ? "a list" : `a ${type}`}, not ${typeOf(v)}`;
  if (type === "number" && !Number.isFinite(v)) return `${at} must be a number`;
  if (Array.isArray(s.enum) && !s.enum.includes(v)) return `${at} must be one of ${s.enum.join(", ")}`;
  if (Array.isArray(v)) {
    if (typeof s.minItems === "number" && v.length < s.minItems) return `${at} needs at least ${s.minItems}`;
    if (typeof s.maxItems === "number" && v.length > s.maxItems) return `${at} takes at most ${s.maxItems}`;
    for (const [i, x] of v.entries()) {
      const e = s.items ? misfit(s.items as Schema, x, `${at}.${i}`) : null;
      if (e) return e;
    }
  } else if (typeOf(v) === "object") {
    const o = v as Record<string, unknown>;
    const ps = (s.properties ?? {}) as Record<string, Schema>;
    for (const k of (s.required as string[] | undefined) ?? []) if (!Object.hasOwn(o, k)) return `${at} needs "${k}"`;
    for (const [k, x] of Object.entries(o)) {
      const p = Object.hasOwn(ps, k) ? ps[k] : typeof s.additionalProperties === "object" ? (s.additionalProperties as Schema) : null;
      if (!p) {
        if (s.additionalProperties === false) return `${at} does not know "${k}". It takes ${Object.keys(ps).join(", ")}`;
        continue;
      }
      const e = misfit(p, x, `${at}.${k}`);
      if (e) return e;
    }
  }
  return null;
}

export const toolSpecs = (tools: readonly Tool[]): ToolSpec[] => tools.map(({ name, description, schema }) => ({ name, description, schema }));

export type Run = { provider: Provider; system: string; tools: readonly Tool[]; history: Message[]; text: string; images?: readonly Picture[]; signal: AbortSignal; on: (e: Event) => void; steps?: number; /** Wait before a second try, in milliseconds */ wait?: number; /** What is still to do when the model wants to end. Asked once */ review?: () => string | null };

export async function run({ provider, system, tools, history, text, images, signal, on, steps = 40, wait = 800, review }: Run): Promise<End> {
  history.push({ role: "user", text, ...(images?.length ? { images } : {}) });
  const specs = toolSpecs(tools);
  let reviewed = false;
  try {
    for (let step = 0; step < steps; step++) {
      let turn: Turn | null = null;
      for (let tries = 0; !turn; tries++) {
        signal.throwIfAborted();
        try {
          turn = await provider.send({ system, tools: specs, messages: history, signal, onText: (s) => !signal.aborted && on({ t: "text", s }) });
          if (turn.usage) on({ t: "usage", usage: turn.usage });
          if (turn.stop === "again") {
            if (tries) return { why: "error", message: "The model gave an answer that cannot be used, twice. Ask again in other words" };
            turn = null;
            on({ t: "again" });
          }
        } catch (e) {
          if (stopped(e, signal) || !(e instanceof Cut)) throw e;
          if (tries) return { why: "error", message: "The connection was lost twice in the middle of an answer. Changes that are already in the block stay. Ask again to go on" };
          on({ t: "again" });
          await pause(wait, signal);
        }
      }
      signal.throwIfAborted();
      // A cut or a refused answer is not kept: the next question follows the last complete one
      if (turn.stop === "length") return { why: "length", message: "The answer became too long and was cut. Ask for a smaller step" };
      if (turn.stop === "refused") return { why: "refused", message: "The model declined to answer this. Ask in other words, or choose another model" };
      history.push({ role: "assistant", turn });
      on({ t: "turn", turn });
      if (turn.stop === "pause") continue;
      if (!turn.calls.length) {
        const open = reviewed ? null : review?.();
        if (!open) return { why: "done" };
        reviewed = true;
        // The answer came too early, and a whole one follows
        on({ t: "again" });
        history.push({ role: "user", text: open });
        continue;
      }
      const results: Result[] = [];
      history.push({ role: "tools", results });
      for (const call of turn.calls) {
        if (!signal.aborted) on({ t: "call", call });
        const result: Result = signal.aborted ? { id: call.id, name: call.name, text: "Not run. The person pressed stop", error: true } : await once(call, tools, signal);
        results.push(result);
        on({ t: "result", result });
      }
    }
    return { why: "steps", message: `The assistant has taken ${steps} steps and stopped here. Say "go on" if it should continue` };
  } catch (e) {
    if (stopped(e, signal)) return { why: "stopped" };
    return { why: "error", message: e instanceof Plain ? e.message : "Something went wrong in the page while the assistant worked. Ask again, or reload the page. Your block is saved" };
  }
}
export async function once(call: Call, tools: readonly Tool[], signal: AbortSignal): Promise<Result> {
  const { id, name } = call;
  const no = (text: string): Result => ({ id, name, text, error: true });
  const tool = tools.find((t) => t.name === name);
  if (!tool) return no(`There is no tool "${name}". There is ${tools.map((t) => t.name).join(", ")}`);
  const bad = call.bad ?? misfit(tool.schema, call.input);
  if (bad) return no(`The arguments do not fit: ${bad}. Send the call again`);
  try {
    const r = await tool.run(call.input as Record<string, unknown>, signal);
    return typeof r === "string" ? { id, name, text: r } : { id, name, ...r };
  } catch (e) {
    return no(signal.aborted ? "Not finished. The person pressed stop" : `Failed: ${(e as Error).message}`);
  }
}
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done, no) => {
    const stop = () => (clearTimeout(timer), no(new DOMException("Stopped", "AbortError")));
    const timer = setTimeout(() => (signal.removeEventListener("abort", stop), done()), ms);
    signal.addEventListener("abort", stop, { once: true });
  });
