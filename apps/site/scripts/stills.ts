/**
 * One picture of each block and each element, in both themes, drawn by the library itself. A page shows
 * it until the live model takes its place. Files that are still right are kept.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import sharp from "sharp";
import { dark, light, Stem, type StemDoc } from "../../../packages/core/src/index.ts";
import { sceneView } from "../../../packages/core/src/preview.ts";
import { startOf, STILL } from "../src/stills.ts";
import { demoOf } from "../src/elements/demos.ts";
import { heroDoc } from "../src/home/engine.ts";
import { liveDocs } from "../build/live.ts";
import { REPO, ROOT } from "../build/site.ts";

const out = new URL("public/stills/", ROOT);
const og = new URL("public/og/", ROOT);
for (const d of [out, og]) mkdirSync(d, { recursive: true });
const GROUND = { light: "#f6f6f6", dark: "#1b1b1c" };
const engine = createHash("sha1");
for (const d of ["packages/core/src/", "apps/site/scripts/"]) for (const f of readdirSync(new URL(d, REPO))) engine.update(readFileSync(new URL(d + f, REPO)));
const base = engine.digest("hex");
const list = new URL("list.json", out);
const old: Record<string, string> = existsSync(list) ? JSON.parse(readFileSync(list, "utf8")) : {};
const now: Record<string, string> = {};

type Shot = { name: string; doc: StemDoc; t?: number; /** The moment as a share of the run */ at?: number; explode?: number; width: number; plain?: boolean; locale?: string };
const read = (f: string): StemDoc => JSON.parse(readFileSync(new URL(`blocks/json/${f}`, REPO), "utf8"));
const blocks = readdirSync(new URL("blocks/json/", REPO)).filter((f) => f.endsWith(".json")).map(read);
const { NODES } = await import("../../../packages/core/src/spec.ts");
const shots: Shot[] = [
  ...blocks.map((doc) => ({ name: doc.id, doc, t: STILL[doc.id], width: 960 })),
  ...blocks.filter((doc) => STILL[doc.id]).map((doc) => ({ name: startOf(doc.id), doc, width: 960 })),
  ...Object.keys(NODES).flatMap((type) => {
    const doc = demoOf(type);
    return doc ? [{ name: `el-${type}`, doc, at: 0.3, width: 640 }] : [];
  }),
  ...liveDocs().map((d) => ({ ...d, width: 960 })),
  { name: "hero", doc: heroDoc(blocks.find((b) => b.id === "slider-crank")!), explode: 1, width: 1400, plain: true },
];
const picture = (s: Shot, theme: "light" | "dark", width: number) => {
  const stem = new Stem(s.doc, { calm: true, locale: s.locale });
  if (s.explode) stem.explode(s.explode, 0);
  if (s.t || s.at) stem.seek(s.t ?? s.at! * stem.duration);
  stem.theme = theme === "dark" ? dark : light;
  const { picture: p } = sceneView(stem, { width, background: GROUND[theme], plain: s.plain });
  return sharp(Buffer.from(p.data.buffer, p.data.byteOffset, p.data.byteLength), { raw: { width: p.width, height: p.height, channels: 4 } });
};
const make = async (s: Shot) => {
  for (const theme of ["light", "dark"] as const) await picture(s, theme, s.width).webp({ quality: 82 }).toFile(new URL(`${s.name}-${theme}.webp`, out).pathname);
  // Previews on other sites: the model with room around it
  if (s.name.startsWith("start-") || s.name.startsWith("el-") || s.name.startsWith("doc-")) return;
  const img = await picture({ ...s, explode: 0 }, "light", 1000).resize({ width: 1080, height: 570, fit: "inside" }).toBuffer({ resolveWithObject: true });
  await sharp({ create: { width: 1200, height: 630, channels: 3, background: GROUND.light } }).composite([{ input: img.data, raw: { width: img.info.width, height: img.info.height, channels: img.info.channels }, gravity: "centre" }]).png({ palette: true, quality: 90 }).toFile(new URL(`${s.name === "hero" ? "home" : s.name}.png`, og).pathname);
};
if (isMainThread) {
  // While the site is developed a picture only changes with its document, not with each edit of the library
  const quick = process.argv.includes("--quick");
  const files = (n: string) => [`${n}-light.webp`, `${n}-dark.webp`].map((f) => new URL(f, out));
  const todo = shots.flatMap((s, i) => {
    const doc = createHash("sha1").update(JSON.stringify(s)).digest("hex");
    now[s.name] = `${doc} ${base}`;
    const [was, by] = (old[s.name] ?? "").split(" ");
    const kept = was === doc && (quick || by === base) && files(s.name).every((f) => existsSync(f));
    if (kept) now[s.name] = old[s.name];
    return kept ? [] : [i];
  });
  const count = Math.min(todo.length, 3, availableParallelism());
  await Promise.all(Array.from({ length: count }, (_, w) => new Promise<void>((done) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: todo.filter((_, k) => k % count === w) });
    worker.on("message", ({ name, error }) => {
      delete now[name];
      console.error(`No picture of ${name}: ${error}`);
      process.exitCode = quick ? 0 : 1;
    });
    worker.on("error", (e) => { console.error(e); process.exitCode = 1; });
    worker.on("exit", () => done());
  })));
  for (const f of readdirSync(out)) if (f.endsWith(".webp") && !(f.replace(/-(light|dark)\.webp$/, "") in now)) unlinkSync(new URL(f, out));
  writeFileSync(list, JSON.stringify(now));
  const size = readdirSync(out).reduce((n, f) => n + statSync(new URL(f, out)).size, 0);
  console.log(`Stills: ${todo.length} drawn, ${shots.length} in all, ${(size / 1024 / 1024).toFixed(1)} MB`);
} else {
  for (const i of workerData as number[]) {
    try {
      await make(shots[i]);
    } catch (e) {
      parentPort!.postMessage({ name: shots[i].name, error: (e as Error).message });
    }
  }
}
