import { parentPort } from "node:worker_threads";
import { work, type Jobs } from "./jobs.ts";

parentPort!.on("message", ({ name, ask }: { name: keyof Jobs; ask: Jobs[keyof Jobs]["ask"] }) => {
  try {
    parentPort!.postMessage({ answer: work(name, ask) });
  } catch (e) {
    const { message, hint } = e as Error & { hint?: string };
    parentPort!.postMessage({ error: hint ? `${message}. ${hint}` : message });
  }
});
