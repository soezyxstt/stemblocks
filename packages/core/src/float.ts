/**
 * Room for panels that float on the scene. The scene is drawn small at some moments of the run, and
 * each panel goes where it covers the least, close to an edge. Only used when a panel asks for it.
 */
import type { Block } from "./block.ts";
import { wordBox } from "./frame.ts";
import { rgb } from "./look.ts";
import { Sim } from "./model.ts";
import { toPixels } from "./raster.ts";
import { SceneRunner } from "./scene.ts";
import type { Stem } from "./stem.ts";

/** A panel in pixels of the page. `was` is where it stands now. */
export type Panel = { w: number; h: number; was?: { x: number; y: number } };
/** The upper left corner of a panel, and how much it hides: the share of the panel that lies on something, or the share of the scene below it if that is more. */
export type Room = { x: number; y: number; covers: number };
type Cover = { w: number; h: number; on: Float32Array };

/** Pixels of the small picture across. */
const FINE = 144;
const MOMENTS = [0, 0.25, 0.5, 0.75, 0.999];
/** Between a panel and the edge, and between two panels. */
const EDGE = 10;
/** Words that are covered are worse than a shape that is. */
const WORDS = 2.5;

const tools = new WeakMap<Block, { sim: Sim; run: SceneRunner }>();
/** What the scene covers over a run, with the settings and the view of now. 0 is free. */
export function covered(stem: Stem, aspect: number): Cover {
  const { block, snap, small, theme } = stem;
  let t = tools.get(block);
  if (!t) {
    const sim = new Sim(block.program, 2);
    tools.set(block, (t = { sim, run: new SceneRunner(block.scene, sim) }));
  }
  const { sim, run } = t;
  for (const n in snap.params) sim.set(n, snap.params[n]);
  const cam = stem.settled(aspect);
  const background = "#ff00ff";
  const bare = rgb(background);
  const back = bare.map((v) => Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255));
  let map: Cover | undefined;
  for (const m of sim.duration ? MOMENTS : [0]) {
    sim.at(sim.duration * m);
    const items = run.items({ theme, coarse: true, width: cam.width, small, flat: +(snap.mode === "2d"), explode: snap.explode, locale: stem.locale });
    const p = toPixels(items, cam, { width: FINE, theme, background });
    map ??= { w: p.width, h: p.height, on: new Float32Array(p.width * p.height) };
    const { w, h, on } = map;
    for (let i = 0; i < on.length; i++) if (Math.abs(p.data[i * 4] - back[0]) + Math.abs(p.data[i * 4 + 1] - back[1]) + Math.abs(p.data[i * 4 + 2] - back[2]) > 40) on[i] = Math.max(on[i], 1);
    for (const l of items) if (l.t === "label" && l.alpha > 0.3) {
      const [x0, y0, x1, y1] = wordBox(l, cam, sim.e, small).box;
      for (let y = Math.max(0, Math.floor(y0 * h)); y < Math.min(h, y1 * h); y++) on.fill(WORDS, y * w + Math.max(0, Math.floor(x0 * w)), y * w + Math.min(w, Math.max(0, Math.ceil(x1 * w))));
    }
  }
  return map!;
}

/** Finds a place for each panel in a picture of `w` by `h` pixels, one after the other. */
export function roomIn(map: Cover, panels: readonly Panel[], w: number, h: number): Room[] {
  const on = map.on.slice();
  const [kx, ky] = [map.w / w, map.h / h];
  const sum = new Float64Array((map.w + 1) * (map.h + 1));
  const all = Math.max(1, on.reduce((a, v) => a + v, 0));
  const add = () => {
    for (let y = 0; y < map.h; y++) for (let x = 0, row = 0; x < map.w; x++) {
      row += on[y * map.w + x];
      sum[(y + 1) * (map.w + 1) + x + 1] = sum[y * (map.w + 1) + x + 1] + row;
    }
  };
  const span = (x: number, y: number, p: Panel) => [Math.max(0, Math.floor(x * kx)), Math.max(0, Math.floor(y * ky)), Math.min(map.w, Math.ceil((x + p.w) * kx)), Math.min(map.h, Math.ceil((y + p.h) * ky))];
  return panels.map((p) => {
    add();
    const under = (x: number, y: number) => {
      const [x0, y0, x1, y1] = span(x, y, p);
      const n = map.w + 1;
      const hidden = Math.max(0, sum[y1 * n + x1] - sum[y0 * n + x1] - sum[y1 * n + x0] + sum[y0 * n + x0]);
      // A thin pipe is little under a large panel, and still a large part of the scene
      return Math.max(hidden / Math.max(1, (x1 - x0) * (y1 - y0)), hidden / all);
    };
    const [right, low] = [Math.max(EDGE, w - p.w - EDGE), Math.max(EDGE, h - p.h - EDGE)];
    // Close to a corner looks placed, in the middle it looks lost
    const cost = (x: number, y: number) => under(x, y) + 0.1 * (Math.min(x - EDGE, right - x) / w + Math.min(y - EDGE, low - y) / h);
    let best = { x: right, y: EDGE };
    let least = cost(best.x, best.y);
    const steps = (to: number) => Array.from({ length: 25 }, (_, i) => EDGE + ((to - EDGE) * i) / 24);
    for (const y of steps(low)) for (const x of steps(right)) {
      const c = cost(x, y);
      if (c < least - 1e-6) [least, best] = [c, { x, y }];
    }
    // It stays where it is while that is about as good
    if (p.was && p.was.x <= right + 1 && p.was.y <= low + 1 && cost(p.was.x, p.was.y) <= least + 0.05) best = p.was;
    const covers = under(best.x, best.y);
    const [x0, y0, x1, y1] = span(best.x - EDGE, best.y - EDGE, { w: p.w + 2 * EDGE, h: p.h + 2 * EDGE });
    for (let y = y0; y < y1; y++) on.fill(4, y * map.w + x0, y * map.w + x1);
    return { ...best, covers };
  });
}
/** Above this a panel hides too much, and stands below the scene instead. */
export const CROWDED = 0.12;
export const roomFor = (stem: Stem, panels: readonly Panel[], w: number, h: number): Room[] => roomIn(covered(stem, w / h), panels, w, h);
