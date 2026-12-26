/** Speech recognition on this computer. The worker loads the parts once, and the WebView keeps them. */
import type { Speech } from "@stemblocks/studio/host";

type Answer = { id: number; part?: number; text?: string; error?: string; ready?: boolean };
let worker: Worker | undefined;
let n = 0;
const waiting = new Map<number, { done: (a: Answer) => void; no: (e: Error) => void; part?: (p: number) => void }>();
function ask(message: Record<string, unknown>, part?: (p: number) => void, move: Transferable[] = []): Promise<Answer> {
  if (!worker) {
    worker = new Worker(new URL("./voice.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<Answer>) => {
      const w = waiting.get(data.id);
      if (data.part !== undefined) return w?.part?.(data.part);
      waiting.delete(data.id);
      if (data.error) w?.no(new Error(data.error));
      else w?.done(data);
    };
    worker.onerror = (e) => {
      for (const w of waiting.values()) w.no(new Error(e.message || "The speech recognition stopped"));
      waiting.clear();
      worker?.terminate();
      worker = undefined;
    };
  }
  const id = ++n;
  return new Promise((done, no) => {
    waiting.set(id, { done, no, part });
    worker!.postMessage({ ...message, id }, move);
  });
}
export const speech: Speech = {
  megabytes: 80,
  ready: async () => !!(await ask({ do: "ready" })).ready,
  load: async (part) => void (await ask({ do: "load" }, part)),
  text: async (sound, language) => (await ask({ do: "text", sound, language }, undefined, [sound.buffer as ArrayBuffer])).text ?? "",
};
