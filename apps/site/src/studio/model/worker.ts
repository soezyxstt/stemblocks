import { check } from "../../../../../packages/core/src/check.ts";
import { compute, describe } from "../../../../../packages/core/src/agent.ts";
import { compileBlock, compiled, StemError } from "../../../../../packages/core/src/block.ts";
import { pageView } from "../../../../../packages/core/src/preview.ts";
import { ownerOf } from "../../../../../packages/core/src/parts.ts";
import { marksOf } from "../../../../../packages/core/src/raster.ts";
import { Stem } from "../../../../../packages/core/src/stem.ts";
import type { Shot } from "../ai/tools.ts";
import type { StemDoc } from "./core.ts";
import type { Drawing, Job } from "./engine.ts";

type Self = { onmessage: ((e: MessageEvent<{ job: Job; doc: StemDoc; arg: unknown }>) => void) | null; postMessage: (m: unknown) => void };
const self_ = self as unknown as Self;

async function base64(p: { width: number; height: number; data: Uint8Array }): Promise<string> {
  const c = new OffscreenCanvas(p.width, p.height);
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.width, p.height), 0, 0);
  const b = new Uint8Array(await (await c.convertToBlob({ type: "image/png" })).arrayBuffer());
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
}
/** The same moment as `render` of the command line. */
async function look(doc: StemDoc, o: Shot): Promise<Drawing> {
  const s = new Stem(doc, { calm: true });
  const unknown = Object.keys(o.set ?? {}).filter((n) => !doc.params?.[n]);
  if (unknown.length) throw new Error(`No parameter ${unknown.join(", ")}. There is ${Object.keys(doc.params ?? {}).join(", ")}`);
  if (o.beat !== undefined) {
    const b = s.beats.find((x) => x.id === o.beat);
    if (!b) throw new Error(s.beats.length ? `Beats: ${s.beats.map((x) => x.id).join(", ")}` : "This block has no story");
    s.goto(b.id);
    if (s.asking) s.answer("skipped");
    s.seek(b.until ?? b.at ?? 0);
  }
  if (o.set) s.set(o.set);
  if (o.view) s.look(o.view);
  if (o.t !== undefined) s.seek(o.t);
  s.sim.at(s.t);
  const width = 800;
  if (!((width * width) / s.aspect <= 4e6)) throw new Error("The picture would be too tall. Check view.aspect");
  const on = s.snap.focus;
  const fade = (id: string) => (!on.length || s.block.scene.byId.get(id)!.chain.some((c) => on.includes(c.id)) ? 1 : 0.13);
  const marks = o.marks ? marksOf(s.items()) : undefined;
  const page = pageView(s, { width, background: "#ffffff", fade, marks, plain: o.marks }, "");
  return { mime: "image/png", base64: await base64(page.picture), notes: [...(marks ?? []).map((m) => `${m.n}: ${m.node} (${doc.nodes[ownerOf(m.node)].type})`), ...page.trouble] };
}

self_.onmessage = async ({ data: { job, doc, arg } }) => {
  try {
    let value: unknown;
    if (job === "check") value = check(doc);
    else if (job === "look") value = await look(doc, arg as Shot);
    else if (job === "compute") value = compute(new Stem(doc, { calm: true }), { t: 0, ...(arg as Parameters<typeof compute>[1]) });
    else {
      const b = compileBlock(doc);
      if (!compiled(b)) throw new StemError(b.issues);
      value = describe(b);
    }
    self_.postMessage({ value });
  } catch (e) {
    self_.postMessage({ error: `${(e as Error).message}${(e as { hint?: string }).hint ? `. ${(e as { hint?: string }).hint}` : ""}` });
  }
};
