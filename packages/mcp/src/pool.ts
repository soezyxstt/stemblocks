/**
 * Workers with a deadline. The core has limits on work, and this is the second line: a job that takes
 * too long or too much memory ends with its worker, and the server goes on answering.
 */
import { Worker } from "node:worker_threads";
import type { Jobs } from "./jobs.ts";

const WAITING = 16;
type Job = { name: keyof Jobs; ask: unknown; signal?: AbortSignal; done: (v: never) => void; fail: (e: Error) => void };

export class Pool {
  readonly #ms: number;
  readonly #size: number;
  #idle: Worker[] = [];
  #busy = new Set<Worker>();
  #queue: Job[] = [];
  #closed = false;
  constructor(o: { seconds?: number; size?: number } = {}) {
    this.#ms = (o.seconds ?? 20) * 1000;
    this.#size = o.size ?? 2;
  }
  run<K extends keyof Jobs>(name: K, ask: Jobs[K]["ask"], signal?: AbortSignal): Promise<Jobs[K]["answer"]> {
    return new Promise((done, fail) => {
      if (this.#closed) return fail(new Error("The server is closing"));
      if (signal?.aborted) return fail(new Error("Cancelled"));
      if (this.#queue.length >= WAITING) return fail(new Error("The server is busy with other documents. Wait for their answers, then try again"));
      const job: Job = { name, ask, signal, done, fail };
      this.#queue.push(job);
      signal?.addEventListener("abort", () => {
        const at = this.#queue.indexOf(job);
        if (at < 0) return;
        this.#queue.splice(at, 1);
        fail(new Error("Cancelled"));
      }, { once: true });
      this.#next();
    });
  }
  #next(): void {
    if (!this.#queue.length || this.#busy.size >= this.#size) return;
    const job = this.#queue.shift()!;
    // What a worker prints must not get between the messages on stdout
    const w = this.#idle.pop() ?? new Worker(new URL(import.meta.url.endsWith(".ts") ? "./worker.ts" : "./worker.mjs", import.meta.url), { stdout: true, resourceLimits: { maxOldGenerationSizeMb: 512 } });
    this.#busy.add(w);
    w.ref();
    const end = (keep: boolean, act: () => void) => {
      clearTimeout(timer);
      w.removeAllListeners("message").removeAllListeners("error").removeAllListeners("exit");
      job.signal?.removeEventListener("abort", stop);
      this.#busy.delete(w);
      if (keep && !this.#closed) {
        w.unref();
        this.#idle.push(w);
      } else {
        w.on("error", () => {});
        void w.terminate();
      }
      act();
      this.#next();
    };
    const stop = () => end(false, () => job.fail(new Error("Cancelled")));
    const timer = setTimeout(() => end(false, () => job.fail(new Error(`Stopped after ${this.#ms / 1000} seconds. The document asks for too much work: look for long sums and integrals, large repeats, many states, or a short maxStep. For a picture, ask for fewer moments or a smaller width`))), this.#ms);
    job.signal?.addEventListener("abort", stop, { once: true });
    w.on("message", (m: { answer?: never; error?: string }) => end(true, () => (m.error === undefined ? job.done(m.answer!) : job.fail(new Error(m.error)))));
    w.on("error", (e: NodeJS.ErrnoException) => end(false, () => job.fail(new Error(e.code === "ERR_WORKER_OUT_OF_MEMORY" ? "The document needs too much memory. Make it smaller: fewer repeats, states or nodes" : e.message))));
    w.on("exit", () => end(false, () => job.fail(new Error("The work ended without an answer. Try again"))));
    w.postMessage({ name: job.name, ask: job.ask });
  }
  async close(): Promise<void> {
    this.#closed = true;
    for (const j of this.#queue.splice(0)) j.fail(new Error("The server is closing"));
    await Promise.all([...this.#idle.splice(0), ...this.#busy].map((w) => w.terminate()));
  }
}
