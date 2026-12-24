/** Heavy work on a document, done beside the page: the checker, numbers, words and pictures. */
import type { Law, Question, Shot } from "../ai/tools.ts";
import type { Issue, Report, StemDoc } from "./core.ts";

export type Drawing = { mime: "image/png"; base64: string; notes: string[] };
export type Jobs = {
  check: { arg: undefined; out: Report };
  describe: { arg: undefined; out: string };
  compute: { arg: Question; out: { columns: string[]; units: (string | undefined)[]; rows: number[][] } };
  look: { arg: Shot; out: Drawing };
};
export type Job = keyof Jobs;
export interface Engine {
  run<J extends Job>(job: J, doc: StemDoc, arg: Jobs[J]["arg"], signal?: AbortSignal): Promise<Jobs[J]["out"]>;
}
export type { Issue, Law };

const LONGEST = 20_000;
type Waiting = { job: Job; doc: StemDoc; arg: unknown; signal?: AbortSignal; done: (v: never) => void; no: (e: Error) => void };

/** One worker, one job at a time. A job that takes too long is ended with its worker, so a page never hangs. */
export class WorkerEngine implements Engine {
  private readonly make: () => Worker;
  private worker: Worker | null = null;
  private queue: Waiting[] = [];
  private now: Waiting | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(make: () => Worker) {
    this.make = make;
  }
  run<J extends Job>(job: J, doc: StemDoc, arg: Jobs[J]["arg"], signal?: AbortSignal): Promise<Jobs[J]["out"]> {
    return new Promise((done, no) => {
      const w: Waiting = { job, doc, arg, signal, done: done as Waiting["done"], no };
      if (signal?.aborted) return no(new DOMException("Stopped", "AbortError"));
      signal?.addEventListener("abort", () => this.drop(w), { once: true });
      this.queue.push(w);
      this.next();
    });
  }
  private drop(w: Waiting) {
    const e = new DOMException("Stopped", "AbortError");
    if (this.now === w) this.end(e);
    else if (this.queue.includes(w)) {
      this.queue = this.queue.filter((x) => x !== w);
      w.no(e);
    }
  }
  /** Ends the running job together with its worker. */
  private end(e: Error) {
    const w = this.now;
    clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = this.now = null;
    w?.no(e);
    this.next();
  }
  private next() {
    if (this.now || !this.queue.length) return;
    const w = (this.now = this.queue.shift()!);
    if (!this.worker) {
      this.worker = this.make();
      this.worker.onmessage = ({ data }: MessageEvent<{ value?: never; error?: string }>) => {
        const job = this.now;
        this.now = null;
        clearTimeout(this.timer);
        if (job) data.error === undefined ? job.done(data.value as never) : job.no(new Error(data.error));
        this.next();
      };
      this.worker.onerror = (e) => {
        e.preventDefault?.();
        this.end(new Error("The checker could not run. Reload the page"));
      };
    }
    this.timer = setTimeout(() => this.end(new Error("This took longer than 20 seconds and was stopped. Use fewer copies, or fewer steps")), LONGEST);
    this.worker.postMessage({ job: w.job, doc: w.doc, arg: w.arg });
  }
  close() {
    this.queue = [];
    this.now = null;
    clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = null;
  }
}
