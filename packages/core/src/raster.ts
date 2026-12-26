/**
 * The pixel painter: a picture without a browser or a GPU. An agent that writes a block can
 * look at it. Parts can carry numbers, so what is seen can be matched to node ids.
 */
import type { Camera } from "./camera.ts";
import { project } from "./camera.ts";
import { cover, flatten, neutral, shade } from "./flat.ts";
import { groundOf, pixelLoupes } from "./loupe.ts";
import { rgb, type Theme } from "./look.ts";
import { unit, type V3 } from "./math.ts";
import type { Item } from "./scene.ts";

export type Mark = { n: number; node: string; at: V3 };

export function toPixels(items: readonly Item[], cam: Camera, o: { width: number; theme: Theme; background: string; fade?: (n: string) => number; marks?: Mark[]; /** How many times as thick lines are, 1 by default */ stroke?: number }): { width: number; height: number; data: Uint8Array } {
  const SS = 2;
  const [W, H] = [o.width, Math.round(o.width / cam.aspect)];
  const [w, h] = [W * SS, H * SS];
  const flat = flatten(items, cam, w, h, { theme: o.theme, fade: o.fade });
  const near = new Float64Array(w * h);
  const c = new Float32Array(w * h * 3);
  const bg = rgb(o.background);
  for (let i = 0; i < c.length; i++) c[i] = bg[i % 3];
  const put = (i: number, k: readonly number[], a: number) => {
    for (let q = 0; q < 3; q++) c[i * 3 + q] += (k[q] - c[i * 3 + q]) * a;
  };
  const hidden = flat.filter((s) => s.behind);
  const solid = flat.filter((s) => !s.glass && s.alpha > 0.985 && !s.behind);
  const rest = flat.filter((s) => (s.glass || s.alpha <= 0.985) && !s.behind).sort((a, b) => b.z - a.z);
  // What lets light through covers a pinned part as well
  const veil = hidden.length ? new Float64Array(w * h) : null;
  if (veil) for (const s of rest) if (!s.pale && !s.glass && s.k !== "line") cover(s, w, h, 1, (i, iw) => void (veil[i] = Math.max(veil[i], iw)));
  for (const s of [...solid, ...rest, ...hidden]) {
    const last = s.alpha > 0.985 && !s.glass;
    const t = s.k === "line" ? { ...s, r: Math.max(s.r * (o.stroke ?? 1), 1) * SS } : s;
    cover(t, w, h, 1, (i, iw, x, y) => {
      if (s.behind ? iw * (1 - 3e-3) >= Math.max(near[i], veil![i]) : iw <= near[i] * (1 + 1e-9)) return;
      let [col, a] = [s.c, s.alpha];
      if (s.k === "ball" && s.r > 3) {
        const [nx, ny] = [(x - s.p[0][0][0]) / s.r, (s.p[0][0][1] - y) / s.r];
        const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        col = neutral(shade(s.base!, 0, s.look!, unit([0, 1, 2].map((q) => cam.right[q] * nx + cam.up[q] * ny + cam.dir[q] * nz) as V3), cam.dir, cam.light));
        // Glass is seen at its rim
        if (s.glass) {
          const rim = (1 - nz) * (1 - (s.look!.paper ?? 0));
          [col, a] = [col.map((v) => v * (1 - 0.65 * rim)) as typeof col, rim ? Math.min(0.75, a + 0.7 * rim * (1 - nz)) : a];
        }
      }
      if (last) near[i] = iw;
      put(i, col, a);
    });
  }
  const data = new Uint8Array(W * H * 4);
  const out = (v: number) => Math.round(Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)) * 255);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      for (let q = 0; q < 3; q++) {
        let s = 0;
        for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) s += c[((y * SS + j) * w + x * SS + i) * 3 + q];
        data[(y * W + x) * 4 + q] = out(s / (SS * SS));
      }
      data[(y * W + x) * 4 + 3] = 255;
    }
  }
  pixelLoupes({ width: W, height: H, data }, items, cam, o.theme, o.stroke ?? 1, o.fade, (inside, near, width) => toPixels(inside, near, { ...o, width, background: groundOf(o.theme), marks: undefined }));
  // Numbered marks, white on black, twice the size of the 3 by 5 digits
  for (const m of o.marks ?? []) {
    const p = project(cam, ...m.at);
    const s = String(m.n);
    const [bw, bh] = [s.length * 8 + 4, 14];
    const [x0, y0] = [Math.round(Math.min(W - bw, Math.max(0, p[0] * W - bw / 2))), Math.round(Math.min(H - bh, Math.max(0, p[1] * H - bh / 2)))];
    const dot = (x: number, y: number, v: number) => data.fill(v, (y * W + x) * 4, (y * W + x) * 4 + 3);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) dot(x0 + x, y0 + y, 20);
    [...s].forEach((d, k) => {
      for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) if (DIGITS[+d][y] & (4 >> x)) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) dot(x0 + 3 + k * 8 + x * 2 + i, y0 + 2 + y * 2 + j, 255);
    });
  }
  return { width: W, height: H, data };
}
const DIGITS = [[7, 5, 5, 5, 7], [2, 6, 2, 2, 7], [7, 1, 7, 4, 7], [7, 1, 3, 1, 7], [5, 5, 7, 1, 1], [7, 4, 7, 1, 7], [7, 4, 7, 5, 7], [7, 1, 1, 1, 1], [7, 5, 7, 5, 7], [7, 5, 7, 1, 7]];

/** One mark for each node, where its label is or in the middle of what is drawn. */
export function marksOf(items: readonly Item[]): Mark[] {
  const seen = new Map<string, V3>();
  for (const it of items) {
    if (it.t === "loupe") continue;
    if (it.t === "label") seen.set(it.node, seen.get(it.node) ?? it.at);
    else if (seen.has(it.node)) continue;
    else if (it.t === "line") {
      const k = Math.floor(it.p.length / 6) * 3;
      seen.set(it.node, [it.p[k], it.p[k + 1], it.p[k + 2]]);
    } else if (it.n) {
      const m = it.m;
      const c = it.geo.c;
      // The origin of a shape may lie outside it
      const mid = [0, 1, 2].map((q) => {
        let [lo, hi] = [Infinity, -Infinity];
        for (let i = q; i < c.length; i += 3) [lo, hi] = [Math.min(lo, c[i]), Math.max(hi, c[i])];
        return (lo + hi) / 2;
      });
      seen.set(it.node, [0, 1, 2].map((r) => m[r] * mid[0] + m[4 + r] * mid[1] + m[8 + r] * mid[2] + m[12 + r]) as V3);
    }
  }
  return [...seen].map(([node, at], i) => ({ n: i + 1, node, at }));
}
