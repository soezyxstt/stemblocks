/** One line of steps for every way of editing: forms, tree, JSON and assistant. */
export type Step<T> = { state: T; /** What was done to get here */ label: string; /** Steps in a row with the same key are one step */ key?: string; at: number };
/** Typing in the same field stays one step for as long as the pauses are shorter than this, in milliseconds. */
export const PAUSE = 1200;

export class History<T> {
  private past: Step<T>[];
  private future: Step<T>[] = [];
  private readonly limit: number;
  constructor(state: T, label = "Start", limit = 200) {
    this.past = [{ state, label, at: 0 }];
    this.limit = limit;
  }
  get now(): Step<T> {
    return this.past[this.past.length - 1];
  }
  get undoLabel(): string | null {
    return this.past.length > 1 ? this.now.label : null;
  }
  get redoLabel(): string | null {
    return this.future.at(-1)?.label ?? null;
  }
  /** `lasting` keeps the step open whatever the pause: an answer of the assistant is one step. */
  push(state: T, label: string, o: { key?: string; at?: number; lasting?: boolean } = {}): void {
    const { key, at = Date.now(), lasting = false } = o;
    const last = this.now;
    this.future = [];
    if (key !== undefined && last.key === key && this.past.length > 1 && (lasting || at - last.at < PAUSE)) {
      this.past[this.past.length - 1] = { state, label: last.label, key, at };
      return;
    }
    this.past.push({ state, label, key, at });
    if (this.past.length > this.limit) this.past.shift();
  }
  /** The state before the last step, or null. */
  undo(): T | null {
    if (this.past.length < 2) return null;
    this.future.push(this.past.pop()!);
    // What is typed next is a new step
    this.past[this.past.length - 1] = { ...this.now, at: 0 };
    return this.now.state;
  }
  redo(): T | null {
    const step = this.future.pop();
    if (!step) return null;
    this.past.push({ ...step, key: undefined });
    return step.state;
  }
  /** What the last step started from. */
  get before(): T | null {
    return this.past.at(-2)?.state ?? null;
  }
}
