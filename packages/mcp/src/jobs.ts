/** The work of the tools, all of it by the core. It runs in a worker, so a hard document stops nothing else. */
import { applyPatch, Stem, type Patch, type StemDoc } from "@stemblocks/core";
import { compute, describe, type Question } from "@stemblocks/core/agent";
import { aim, check, draw, png, type Drawn, type Report, type Shot } from "@stemblocks/core/node";

const open = (doc: StemDoc) => new Stem(doc, { calm: true });
const JOBS = {
  check: ({ doc }: { doc: StemDoc }): Report => check(doc),
  describe: ({ doc }: { doc: StemDoc }): string => describe(open(doc).block),
  compute: ({ doc, ask }: { doc: StemDoc; ask: Question }): ReturnType<typeof compute> => {
    const names = Object.keys(doc.params ?? {});
    const s = open(doc);
    const unknown = Object.keys(ask.set ?? {}).filter((n) => !names.includes(n));
    if (unknown.length) throw new Error(`No parameter ${unknown.join(", ")}. There is ${names.join(", ") || "none"}`);
    return compute(s, { ...ask, t: ask.t ?? 0 });
  },
  render: ({ doc, shot }: { doc: StemDoc; shot: Shot }): Omit<Drawn, "picture"> & { png: Uint8Array; width: number; height: number; address: string } => {
    const s = open(doc);
    aim(s, shot);
    const { picture, ...rest } = draw(s, shot);
    return { ...rest, png: png(picture), width: picture.width, height: picture.height, address: s.cite() };
  },
  patch: ({ doc, patch }: { doc: StemDoc; patch: Patch }): { doc: StemDoc; report: Report } => {
    const next = applyPatch(doc, patch);
    return { doc: next, report: check(next) };
  },
};
export type Jobs = { [K in keyof typeof JOBS]: { ask: Parameters<(typeof JOBS)[K]>[0]; answer: ReturnType<(typeof JOBS)[K]> } };
export const work = <K extends keyof Jobs>(name: K, ask: Jobs[K]["ask"]): Jobs[K]["answer"] => (JOBS[name] as (a: Jobs[K]["ask"]) => Jobs[K]["answer"])(ask);
