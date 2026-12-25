/**
 * Names of arrows step aside. An arrow turns and grows, so no fixed side suits its name for long. By
 * itself it stands past the tip. Where it would cover other words or lie on a line, and another side
 * is clearly free, it goes there, and stays until that side gets worse.
 */
import { project, type Camera } from "./camera.ts";
import type { Env } from "./expr.ts";
import { wordAt } from "./loupe.ts";
import { crossing, mix } from "./math.ts";
import type { Item, LabelItem } from "./scene.ts";
import { shownBy, type ShownUnits } from "./shown.ts";
import { plain, valuesOf, type Part } from "./text.ts";

type Box = [number, number, number, number];
/** The side of each name, and the one it would have had when it was chosen */
export type Memory = Map<string, { side: string; first: string }>;
export type Room = { env: Env; /** Size of the picture in pixels */ w: number; h: number; /** Of a letter, in pixels */ letter?: number; locale?: string; memory?: Memory };

const LETTER = 8.4;
const NEXT: Record<string, readonly string[]> = { right: ["top", "bottom", "left"], left: ["top", "bottom", "right"], top: ["right", "left", "bottom"], bottom: ["right", "left", "top"], center: [] };
/** Pieces of lines that are looked at. A longer line is taken in larger steps */
const MOST = 480;
const segs = new Float64Array(MOST * 4);

function boxOf(l: LabelItem, side: string, x: number, y: number, wide: number, high: number, out: Box): Box {
  const left = side === "left" ? x - wide - 9 : side === "right" ? x + 9 : x - wide / 2;
  const top = side === "top" ? y - high - 6 : side === "bottom" ? y + 7 : y - high / 2;
  out[0] = left;
  out[1] = top;
  out[2] = left + wide;
  out[3] = top + high;
  return out;
}
const cover = (a: Box, b: Box) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/**
 * The line of a measure is broken where its words stand, just as wide as they are from here. Where the
 * line is too short for them it stays whole, and they stand beside it.
 */
function open(l: LabelItem, s: NonNullable<LabelItem["split"]>, at: (p: ArrayLike<number>) => [number, number, number], half: number, up: number, w: number, h: number): void {
  const [a, b, c] = [at(s.from), at(s.to), at(s.aside)];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const long = Math.hypot(dx, dy);
  // How far the box of the words reaches along the line
  const reach = long > 1e-6 ? Math.min((half * long) / Math.max(Math.abs(dx), 1e-9), (up * long) / Math.max(Math.abs(dy), 1e-9)) / long : 1;
  const beside = reach > 0.4;
  if (beside) {
    let [ax, ay] = [c[0] - (a[0] + b[0]) / 2, c[1] - (a[1] + b[1]) / 2];
    // Across the line in the picture, whatever the direction in space
    const flat = Math.abs(dx) > Math.abs(dy);
    const out = flat ? (ay > 0 ? c[1] + 5 + up * 2 > h : c[1] - 5 - up * 2 < 0) : ax < 0 ? c[0] - 8 - half * 2 < 0 : c[0] + 8 + half * 2 > w;
    if (out) [ax, ay] = [-ax, -ay];
    l.side = flat ? (ay > 0 ? "bottom" : "top") : ax < 0 ? "left" : "right";
    l.at = out ? (s.aside.map((v, i) => 2 * s.middle[i] - v) as LabelItem["at"]) : s.aside;
  } else [l.side, l.at] = ["center", s.middle];
  const cut = beside ? 0 : reach;
  for (let i = 0; i < 3; i++) {
    const [f, t] = [s.from[i], s.to[i]];
    for (const p of s.first) p[3 + i] = mix(f, t, 0.5 - cut);
    for (const p of s.second) p[i] = mix(f, t, 0.5 + cut);
  }
}

/** Letters in words whose values may run. They are only read again when a value has changed. */
const lengths = new WeakMap<readonly Part[], { live: ReturnType<typeof valuesOf>; was: Float64Array; n: number; units?: ShownUnits }>();
function letters(l: LabelItem, env: Env, locale?: string): number {
  let q = lengths.get(l.text);
  const e = l.values ?? env;
  if (!q) {
    const live = valuesOf(l.text);
    lengths.set(l.text, (q = { live, was: new Float64Array(live.length).fill(NaN), n: live.length ? 0 : [...plain(l.text, e, locale)].length }));
  }
  // Another unit makes the words longer or shorter
  const units = q.live.length ? shownBy(e) : undefined;
  let same = units === q.units;
  q.units = units;
  for (let i = 0; i < q.live.length; i++) {
    const v = q.live[i].f(e);
    if (v !== q.was[i]) {
      q.was[i] = v;
      same = false;
    }
  }
  if (!same || (q.live.length && !q.n)) q.n = [...plain(l.text, e, locale)].length;
  return q.n;
}

/** Chooses the sides of the names that may move, in place. Works with numbers and one buffer, because it runs at every frame. */
export function arrange(items: readonly Item[], cam: Camera, o: Room): void {
  for (const l of items) if (l.t === "label" && l.inside) l.at = wordAt(l, cam);
  let any = false;
  let free = 0;
  let points = 0;
  for (const i of items) {
    if (i.t === "line") {
      if (i.c[3] > 0.12) points += i.p.length / 3;
    } else if (i.t === "label") {
      if (i.free) free++;
      if (i.free || i.split) any = true;
    }
  }
  if (!any) return;
  const { env, w, h, letter = LETTER, memory } = o;
  const row = letter * 2.2;
  const m = cam.vp;
  // The last point that was projected
  let px = 0;
  let py = 0;
  let deep = 0;
  const see = (x: number, y: number, z: number) => {
    deep = m[3] * x + m[7] * y + m[11] * z + m[15] || 1e-9;
    px = (0.5 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / deep / 2) * w;
    py = (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / deep / 2) * h;
  };
  const wide = (l: LabelItem) => (letters(l, env, o.locale) * letter + 2) * (l.size ?? 1);
  const at = (p: ArrayLike<number>): [number, number, number] => {
    const q = project(cam, p[0], p[1], p[2]);
    return [q[0] * w, q[1] * h, q[2]];
  };
  for (const l of items) if (l.t === "label" && l.split) open(l, l.split, at, wide(l) / 2 + 5, row * (l.size ?? 1) * 0.5 + 1, w, h);
  if (!free) return;
  // What stands where it is: lines, and the shafts of arrows with a name
  let n = 0;
  const jump = Math.max(1, Math.ceil(points / (MOST * 0.8)));
  for (const l of items) {
    if (l.t !== "line" || !(l.c[3] > 0.12)) continue;
    const { p } = l;
    const last = p.length / 3 - 1;
    see(p[0], p[1], p[2]);
    let [ax, ay, az] = [px, py, deep];
    for (let k = Math.min(jump, last); k > 0; k = k === last ? 0 : Math.min(last, k + jump)) {
      see(p[k * 3], p[k * 3 + 1], p[k * 3 + 2]);
      if (n < MOST && az > 0 && deep > 0) {
        const i = n++ * 4;
        segs[i] = ax;
        segs[i + 1] = ay;
        segs[i + 2] = px;
        segs[i + 3] = py;
      }
      ax = px;
      ay = py;
      az = deep;
    }
  }
  const taken: Box[] = [];
  const names: { l: LabelItem; x: number; y: number }[] = [];
  for (const l of items) {
    if (l.t !== "label" || l.alpha < 0.2) continue;
    see(l.at[0], l.at[1], l.at[2]);
    if (!(deep > 0)) continue;
    const [x, y] = [px, py];
    if (l.free) {
      l.side = l.free.side;
      const [a, b] = [at(l.free.from), at(l.free.to)];
      if (n < MOST && a[2] > 0 && b[2] > 0) {
        const i = n++ * 4;
        segs[i] = a[0];
        segs[i + 1] = a[1];
        segs[i + 2] = b[0];
        segs[i + 3] = b[1];
      }
      names.push({ l, x, y });
    } else taken.push(boxOf(l, l.side, x, y, wide(l), row * (l.size ?? 1), [0, 0, 0, 0]));
  }
  const box: Box = [0, 0, 0, 0];
  for (const { l, x, y } of names) {
    const long = wide(l);
    const high = row * (l.size ?? 1);
    /** How badly the words stand there. It stops when it is no use any more */
    const cost = (side: string, most: number): number => {
      boxOf(l, side, x, y, long, high, box);
      // Out of the picture nobody can read it
      let c = 8 * (Math.max(0, 2 - box[0]) + Math.max(0, box[2] - w + 2) + Math.max(0, 2 - box[1]) + Math.max(0, box[3] - h + 2));
      for (const t of taken) c += cover(box, t) * 0.5;
      const [x0, y0, x1, y1] = [box[0] - 3, box[1] + high * 0.15, box[2] + 3, box[3] - high * 0.05];
      for (let i = 0; i < n * 4 && c < most; i += 4) c += crossing(x0, y0, x1, y1, segs[i], segs[i + 1], segs[i + 2], segs[i + 3]);
      return c;
    };
    const first = l.free!.side;
    const was = memory?.get(l.key);
    let side = was && was.first === first ? was.side : first;
    let c = cost(side, Infinity);
    if (c > high * 0.3) for (const s of side === first ? NEXT[first] : [first, ...NEXT[first]]) {
      const d = cost(s, c * 0.35);
      if (d < c * 0.35) [side, c] = [s, d];
    }
    if (memory && side === first) memory.delete(l.key);
    else memory?.set(l.key, { side, first });
    l.side = side;
    taken.push(boxOf(l, side, x, y, long, high, [0, 0, 0, 0]));
  }
}
