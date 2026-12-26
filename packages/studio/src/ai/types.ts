/** What the chat needs from any language model. A provider turns this into its own wire format. */
export type Schema = { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };
export type ToolSpec = { name: string; description: string; schema: Schema };
export type Call = { id: string; name: string; input: unknown; /** Why the arguments could not be read */ bad?: string };
export type Result = { id: string; name: string; text: string; image?: { mime: "image/png"; base64: string }; error?: boolean };
/** Tokens of one answer. `in` is all that was read, `cached` the part of it that came from the cache of the provider */
export type Usage = { in: number; cached: number; out: number };
export type Turn = {
  text: string;
  calls: Call[];
  /** `again`: the provider threw its answer away and the same request can be sent once more */
  stop: "end" | "tools" | "length" | "refused" | "pause" | "again";
  /** The answer as the provider gave it. It goes back unchanged */
  raw: unknown;
  usage?: Usage;
};
/** A picture that the person attached */
export type Picture = { mime: "image/jpeg" | "image/png"; base64: string };
export type Message = { role: "user"; text: string; images?: readonly Picture[] } | { role: "assistant"; turn: Turn } | { role: "tools"; results: Result[] };
export type Request = { system: string; tools: readonly ToolSpec[]; messages: readonly Message[]; signal: AbortSignal; onText: (s: string) => void };
export interface Provider {
  send(r: Request): Promise<Turn>;
}
/** The stream ended before the answer was complete. */
export class Cut extends Error {}
/** An error that the person can do something about, in plain words. */
export class Plain extends Error {}
export const stopped = (e: unknown, signal: AbortSignal): boolean => signal.aborted || (e as Error)?.name === "AbortError";
