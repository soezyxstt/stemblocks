/**
 * What lies behind a name. On a dark page names are pale with a dark edge. Over a light map or a
 * white plate that is hard to read, so there a name takes the ink and the edge of a light page.
 */
import { project, ray, type Camera } from "./camera.ts";
import { gone } from "./cut.ts";
import type { Geo } from "./geo.ts";
import { light, type Theme } from "./look.ts";
import { apply, dot, invert, sub, turn, type V3 } from "./math.ts";
import type { Item, LabelItem } from "./scene.ts";
import { themeOf } from "./style.ts";
import type { StemDoc } from "./types.ts";

/** How bright the ground of a dark page is */
const PAGE = 0.01;
/** From here on a ground counts as light, and it stays light until it is a little darker */
const [ON, OFF] = [0.36, 0.3];
/** The edge of a name over something light */
export const PALE_EDGE = "#fbfbf9";
const bright = (c: ArrayLike<number>, k = 0) => 0.2126 * c[k] + 0.7152 * c[k + 1] + 0.0722 * c[k + 2];

/** How bright the picture is at a point, from 0 to 1. Lines are too thin to count. */
export function brightAt(items: readonly Item[], cam: Camera, x: number, y: number, page = PAGE): number {
  const { from, dir } = ray(cam, x, y);
  const met: { t: number; v: number; a: number }[] = [];
  for (const it of items) {
    if (it.t !== "mesh" || it.glass) continue;
    for (let k = 0; k < it.n; k++) {
      const a = it.c[k * 4 + 3];
      if (a < 0.02) continue;
      const m = Float64Array.from(it.m.subarray(k * 16, k * 16 + 16));
      const oc = sub(from, [m[12], m[13], m[14]]);
      const R = it.geo.r * Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10])) + it.b[k];
      const b = dot(oc, dir);
      if (b * b - dot(oc, oc) + R * R < 0) continue;
      const inv = invert(m);
      const { cut } = it;
      const hit = first(it.geo, apply(inv, ...from), turn(inv, ...dir), cut ? (t) => !gone(cut, [from[0] + dir[0] * t, from[1] + dir[1] * t, from[2] + dir[2] * t]) : undefined);
      // Metal shows its dark surroundings
      if (hit) met.push({ t: hit.t, v: bright(it.c, k * 4) * hit.v * (1 - 0.45 * it.look.metal), a });
    }
  }
  return met.sort((p, q) => q.t - p.t).reduce((v, q) => v + (q.v - v) * Math.min(1, q.a), page);
}

/** The nearest triangle on a ray, and how bright its own colour is there. */
function first(g: Geo, o: V3, d: V3, ok?: (t: number) => boolean): { t: number; v: number } | null {
  let [t, v] = [Infinity, 1];
  const { c, i, col } = g;
  for (let k = 0; k < i.length; k += 3) {
    const a = i[k] * 3, b = i[k + 1] * 3, e = i[k + 2] * 3;
    const ux = c[b] - c[a], uy = c[b + 1] - c[a + 1], uz = c[b + 2] - c[a + 2];
    const vx = c[e] - c[a], vy = c[e + 1] - c[a + 1], vz = c[e + 2] - c[a + 2];
    const px = d[1] * vz - d[2] * vy, py = d[2] * vx - d[0] * vz, pz = d[0] * vy - d[1] * vx;
    const det = ux * px + uy * py + uz * pz;
    if (Math.abs(det) < 1e-14) continue;
    const tx = o[0] - c[a], ty = o[1] - c[a + 1], tz = o[2] - c[a + 2];
    const s = (tx * px + ty * py + tz * pz) / det;
    if (s < 0 || s > 1) continue;
    const qx = ty * uz - tz * uy, qy = tz * ux - tx * uz, qz = tx * uy - ty * ux;
    const w = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
    if (w < 0 || s + w > 1) continue;
    const at = (vx * qx + vy * qy + vz * qz) / det;
    if (at <= 0 || at >= t || (ok && !ok(at))) continue;
    t = at;
    if (col) v = bright(col, a) * (1 - s - w) + bright(col, b) * s + bright(col, e) * w;
  }
  return t < Infinity ? { t, v } : null;
}

const GAP: Record<string, readonly [number, number]> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1], center: [0, 0] };
/** Whether a name stands over something light. `w` and `h` are the size of the picture, `wide` how long the name is, in pixels. */
export function overLight(items: readonly Item[], cam: Camera, l: LabelItem, w: number, h: number, wide: number, was = false): boolean {
  const p = project(cam, ...l.at);
  if (p[2] <= 0) return false;
  const [gx, gy] = GAP[l.side] ?? GAP.right;
  const v = brightAt(items, cam, p[0] + (gx * (9 + wide / 2)) / w, p[1] + (gy * 16) / h);
  return v > (was ? OFF : ON);
}

/** The theme for the names that stand over something light. */
export const dayOf = (doc: StemDoc): Theme => themeOf(doc, light);
