/**
 * Where the camera stands when the author does not say. The scene is measured over the whole
 * run, words included, and each view gets the picture that holds all of it.
 */
import type { Block } from "./block.ts";
import { cameraOf, poseOf, project, type Camera, type Pose } from "./camera.ts";
import { finish, type Env } from "./expr.ts";
import { FACES, facePose, isFace } from "./facing.ts";
import { aspectOf } from "./layout.ts";
import { light } from "./look.ts";
import { wordAt } from "./loupe.ts";
import type { V3 } from "./math.ts";
import { Sim } from "./model.ts";
import { SceneRunner, type Item, type LabelItem } from "./scene.ts";
import { plain } from "./text.ts";
import type { Face, Mode } from "./types.ts";

/** `span` is the share of the width that the scene takes up, from whichever side it is seen. */
export type Frame = { center: V3; width: number; span: number };
export type Box = [x0: number, y0: number, x1: number, y1: number];
const MODES: readonly Mode[] = ["2d", "iso", "3d"];
/** Words keep their size while a picture gets narrower, so a phone has a frame of its own: width, one letter, one line, in pixels. */
export const PAGE = [720, 8.4, 20] as const;
export const PHONE = [360, 7.4, 17] as const;

/** Goes through points that together reach as far as what is drawn. */
export function each(it: Item, f: (x: number, y: number, z: number) => void): void {
  if (it.t === "line") {
    const step = Math.max(1, Math.floor(it.p.length / 3 / 40)) * 3;
    for (let i = 0; i < it.p.length; i += step) f(it.p[i], it.p[i + 1], it.p[i + 2]);
    // A spike between those would be lost
    if (step > 3) for (const i of tips(it.p)) f(it.p[i], it.p[i + 1], it.p[i + 2]);
  }
  if (it.t === "loupe") {
    // Round it is from every side
    if (!it.below) for (let i = 0; i < 24; i++) {
      const [a, b] = [Math.cos((i / 24) * Math.PI * 2) * it.size, Math.sin((i / 24) * Math.PI * 2) * it.size];
      const [x, y, z] = it.at;
      f(x + a, y + b, z);
      f(x, y + a, z + b);
      f(x + b, y, z + a);
    }
    return;
  }
  if (it.t !== "mesh") return;
  const { c } = it.geo;
  const { m } = it;
  // A few of its own points are enough
  const step = Math.max(1, Math.floor(c.length / 3 / Math.max(8, 600 / it.n))) * 3;
  for (let k = 0; k < it.n; k++) {
    if (it.c[k * 4 + 3] < 0.1) continue;
    const o = k * 16;
    for (let i = 0; i < c.length; i += step) {
      const [a, d, e] = [c[i], c[i + 1], c[i + 2]];
      f(m[o] * a + m[o + 4] * d + m[o + 8] * e + m[o + 12], m[o + 1] * a + m[o + 5] * d + m[o + 9] * e + m[o + 13], m[o + 2] * a + m[o + 6] * d + m[o + 10] * e + m[o + 14]);
    }
  }
}
/** Where a line ends, and where it reaches furthest along each axis. */
function tips(p: ArrayLike<number>): number[] {
  const at = [0, 1, 2, 0, 1, 2];
  for (let i = 3; i < p.length; i++) {
    const k = i % 3;
    if (p[i] < p[at[k]]) at[k] = i;
    if (p[i] > p[at[k + 3]]) at[k + 3] = i;
  }
  return [p.length - 3, ...at.map((i) => i - (i % 3))];
}
const empty = (): Box => [Infinity, Infinity, -Infinity, -Infinity];
/** The part of the picture that the items take up. */
export function boxOf(items: readonly Item[], cam: Camera): Box {
  const b = empty();
  for (const it of items) each(it, (x, y, z) => grow(b, project(cam, x, y, z)));
  return b;
}
const grow = (b: Box, p: ArrayLike<number>) => {
  b[0] = Math.min(b[0], p[0]);
  b[1] = Math.min(b[1], p[1]);
  b[2] = Math.max(b[2], p[0]);
  b[3] = Math.max(b[3], p[1]);
};

/**
 * Of all the points of a run only those matter that reach furthest in a direction the picture has
 * a border in. With perspective a border leans, so each one is tried at three slants.
 */
class Hull {
  readonly lo: V3 = [Infinity, Infinity, Infinity];
  readonly hi: V3 = [-Infinity, -Infinity, -Infinity];
  readonly points: Float64Array;
  private readonly dirs: Float64Array;
  private readonly best: Float64Array;
  private last: readonly Item[] = [];
  constructor(cams: readonly Camera[]) {
    const dirs: number[] = [];
    for (const c of cams) {
      const slant = c.width / 2 / c.dist;
      for (const [axis, tilt] of [[c.right, slant], [c.up, slant / c.aspect]] as const)
        for (const s of [1, -1]) for (const k of tilt < 0.02 ? [0] : [0, 0.5, 1]) dirs.push(...axis.map((v, i) => s * v + k * tilt * c.dir[i]));
    }
    this.dirs = Float64Array.from(dirs);
    this.best = new Float64Array(dirs.length / 3).fill(-Infinity);
    this.points = new Float64Array(dirs.length).fill(NaN);
  }
  add(items: readonly Item[]): void {
    const { dirs, best, points, lo, hi } = this;
    const n = best.length;
    const see = (x: number, y: number, z: number) => {
      if (x < lo[0]) lo[0] = x;
      if (y < lo[1]) lo[1] = y;
      if (z < lo[2]) lo[2] = z;
      if (x > hi[0]) hi[0] = x;
      if (y > hi[1]) hi[1] = y;
      if (z > hi[2]) hi[2] = z;
      for (let i = 0, k = 0; i < n; i++, k += 3) {
        const v = dirs[k] * x + dirs[k + 1] * y + dirs[k + 2] * z;
        if (v > best[i]) {
          best[i] = v;
          points[k] = x;
          points[k + 1] = y;
          points[k + 2] = z;
        }
      }
    };
    // Most of a machine stands still, and what has not moved cannot reach further
    items.forEach((it, i) => same(it, this.last[i]) || each(it, see));
    this.last = items;
  }
}
function same(a: Item, b: Item | undefined): boolean {
  if (a.t !== "mesh" || b?.t !== "mesh" || a.geo !== b.geo || a.n !== b.n) return false;
  for (let i = 0; i < a.n * 16; i++) if (a.m[i] !== b.m[i]) return false;
  for (let i = 3; i < a.n * 4; i += 4) if (a.c[i] >= 0.1 && b.c[i] < 0.1) return false;
  return true;
}

/** The place words take up in the picture. */
export function wordBox(l: LabelItem, cam: Camera, e: Env, small = false): { s: string; box: Box } {
  const s = plain(l.text, l.values ?? e);
  return { s, box: place(l, s, cam, small) };
}
function place(l: LabelItem, s: string, cam: Camera, small: boolean): Box {
  const [wide, letter, row] = small ? PHONE : PAGE;
  const [x, y] = project(cam, ...wordAt(l, cam));
  const size = l.size ?? 1;
  const [w, h] = [(s.length * letter * size + 8) / wide, (row * size * cam.aspect) / wide];
  const left = l.side === "left" ? x - w : l.side === "right" ? x : x - w / 2;
  const top = l.side === "top" ? y - h * 1.3 : l.side === "bottom" ? y + h * 0.3 : y - h / 2;
  return [left, top, left + w, top + h];
}

const known = new WeakMap<Block, Map<string, Record<string, Frame>>>();
/**
 * The frames of a block, whole or taken apart. A setting can change the scene as a whole (a wall
 * instead of two supports, a longer rod), so each combination of settings has its own.
 */
export function framesOf(b: Block, apart = false, params: Readonly<Record<string, number>> = {}, small = false): Record<Mode, Frame> {
  return finish(frameSteps(b, apart, params, small));
}
export function* frameSteps(b: Block, apart = false, params: Readonly<Record<string, number>> = {}, small = false): Generator<void, Record<Mode, Frame>> {
  return yield* steps(b, apart, params, small, MODES);
}
/** The same for a look from the front, the top and the side. Only measured when somebody looks from there. */
export const sidesOf = (b: Block, apart = false, params: Readonly<Record<string, number>> = {}, small = false): Record<Face, Frame> => finish(steps(b, apart, params, small, FACES));
function* steps<K extends Mode | Face>(b: Block, apart: boolean, params: Readonly<Record<string, number>>, small: boolean, looks: readonly K[]): Generator<void, Record<K, Frame>> {
  const boom = apart && b.scene.explodes;
  const picks = Object.entries(b.doc.params ?? {}).map(([n, p]) => [n, params[n] ?? p.value] as const);
  const key = `${looks[0]}|${boom}|${small}|${picks.map((p) => p[1]).join()}`;
  let map = known.get(b);
  if (!map) known.set(b, (map = new Map()));
  let f = map.get(key);
  if (!f) {
    if (map.size > 30) map.delete(map.keys().next().value!);
    map.set(key, (f = yield* measure(b, boom, picks, small, looks)));
  }
  return f as Record<K, Frame>;
}
/** Whether a new frame still lies inside the old one, and is not lost in it. */
export const holds = (was: Frame, now: Frame): boolean =>
  now.width * 0.96 + 2 * Math.hypot(...now.center.map((v, i) => v - was.center[i])) <= was.width && now.width > was.width * 0.72;
// Uneven, so that a part that turns is not always met on the same side
export const MOMENTS = [0, 0.1, 0.22, 0.33, 0.47, 0.6, 0.71, 0.86, 0.999];
function* measure(b: Block, apart: boolean, picks: readonly (readonly [string, number])[], small: boolean, from: readonly (Mode | Face)[]): Generator<void, Record<string, Frame>> {
  // What the author framed by hand was framed for the view of the author
  const view = isFace(from[0]) ? { ...b.doc.view, center: undefined, width: undefined } : (b.doc.view ?? {});
  const own = { center: view.center as V3, width: view.width!, span: 1 };
  if (view.center && view.width) return Object.fromEntries(from.map((m) => [m, own]));
  const sim = new Sim(b.program, 2);
  for (const [n, v] of picks) sim.set(n, v);
  yield* sim.prepare();
  const run = new SceneRunner(b.scene, sim);
  const aspect = aspectOf(b.doc, small);
  const poses = from.map((m) => (isFace(m) ? facePose(view, m) : poseOf(view, m)));
  /** What the flat view shows can be another picture than the rest */
  const looks = b.scene.twofold && from[0] === "2d" ? [0, 1] : [0];
  let hulls: Hull[] = [];
  let words: { l: LabelItem; s: string }[][] = [];
  let widths = looks.map(() => 6);
  const start = () => {
    hulls = looks.map(() => new Hull(poses.map((p) => cameraOf(p, aspect))));
    words = looks.map(() => []);
  };
  const look = (s: number) => {
    sim.at(sim.duration * s);
    for (const flat of looks) {
      const items = run.items({ theme: light, coarse: true, width: widths[flat], small, explode: +apart, flat });
      hulls[flat].add(items);
      for (const l of items) if (l.t === "label" && l.alpha > 0.3 && !l.inside?.of.below) words[flat].push({ l, s: plain(l.text, l.values ?? sim.e) });
    }
  };
  const fit = (first: Pose, flat: boolean): Frame => {
    const look = flat ? hulls.length - 1 : 0;
    const { lo, hi, points } = hulls[look];
    if (!Number.isFinite(lo[0])) return NOWHERE;
    const pose = { ...first, center: view.center ? ([...view.center] as V3) : (lo.map((v, i) => (v + hi[i]) / 2) as V3), width: view.width ?? Math.hypot(...lo.map((v, i) => hi[i] - v)) };
    let box!: Box;
    for (let k = 0; k < 7; k++) {
      const cam = cameraOf(pose, aspect);
      box = empty();
      for (let i = 0; i < points.length; i += 3) grow(box, project(cam, points[i], points[i + 1], points[i + 2]));
      for (const { l, s } of words[look]) {
        const w = place(l, s, cam, small);
        grow(box, w);
        grow(box, [w[2], w[3]]);
      }
      const h = pose.width / aspect;
      if (!view.center) {
        const [dx, dy] = [((box[0] + box[2]) / 2 - 0.5) * pose.width, (0.5 - (box[1] + box[3]) / 2) * h];
        pose.center = pose.center.map((v, i) => v + cam.right[i] * dx + cam.up[i] * dy) as V3;
        if (!view.width) pose.width *= Math.max(box[2] - box[0], box[3] - box[1]) / 0.95;
      } else pose.width *= (Math.max(box[2] - 0.5, 0.5 - box[0], box[3] - 0.5, 0.5 - box[1]) * 2) / 0.95;
    }
    const across = 2 * Math.max(box[2] - 0.5, 0.5 - box[0]);
    const round = 2 * Math.hypot(...[0, 2].map((i) => Math.max(hi[i] - pose.center[i], pose.center[i] - lo[i])));
    return { center: pose.center, width: pose.width, span: Math.min(1, flat ? across : Math.max(across, round / pose.width)) };
  };
  start();
  look(0);
  yield;
  // Arrows and gaps that have no size of their own follow the width of the picture
  if (Number.isFinite(hulls[0].lo[0])) {
    const rough = looks.map((k) => fit(poses[k ? 0 : 2], !!k).width);
    if (rough.some((r, k) => Math.abs(r / widths[k] - 1) > 0.3)) {
      widths = rough;
      start();
      look(0);
    }
  }
  // What is as large on every screen makes a small scene wider, and then it grows with the picture
  if (b.scene.nodes.some((n) => n.vocab?.screen?.(n))) for (let k = 0; k < 4; k++) {
    const now = looks.map((k) => fit(poses[k ? 0 : 2], !!k).width);
    if (now.every((w, k) => Math.abs(w / widths[k] - 1) < 0.02)) break;
    widths = now;
    start();
    look(0);
  }
  if (sim.duration && !apart) for (const t of MOMENTS.slice(1)) {
    yield;
    look(t);
  }
  return Object.fromEntries(from.map((m, i) => [m, fit(poses[i], m === "2d")]));
}
const NOWHERE: Frame = { center: [0, 0, 0], width: 6, span: 1 };
