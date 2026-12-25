/**
 * The zoom lens: a group with `magnify`. A ring sits on a spot of something large, and two thin lines
 * lead to a round picture in the same scene, which shows what is in the group. The round picture faces
 * the reader and looks from the same direction as the large one. Its parts are drawn from one list of
 * items, by whichever painter draws the scene. `loupehands.ts` moves the ring, `loupecheck.ts` tests it.
 */
import { cameraOf, project, type Camera } from "./camera.ts";
import { rgb, type RGB, type Theme } from "./look.ts";
import type { V3 } from "./math.ts";
import type { Item, LabelItem } from "./scene.ts";
import type { StemDoc } from "./types.ts";
import type { Painter } from "./webgl.ts";

export type LoupeItem = {
  t: "loupe"; node: string; alpha: number;
  /** The ring: its middle and its radius in the scene */
  on: V3; r: number;
  /** The round picture: its middle and its radius in the scene */
  at: V3; size: number;
  /** On a phone it stands below the scene: which one of how many */
  below?: [number, number];
  /** What it shows, in a space of its own where the round picture has the radius 1 */
  items: Item[];
};
/** Circles in the picture, in widths of the picture, with y down. */
export type Round = { x: number; y: number; r: number; on: { x: number; y: number; r: number }; /** The spot is before the eye */ ahead: boolean };

/** Height of the band below the scene on a phone, in widths of the picture. */
const BAND = 0.54;
/** The least radius of a ring, so that it can still be seen */
const LEAST = 0.012;

const lenses = new WeakMap<StemDoc, number>();
/** Whether a lens stands below the scene on a phone. */
export const goesBelow = (q: { magnify?: unknown }): boolean => (q.magnify as { below?: boolean } | undefined)?.below !== false;
/** How much higher the picture is on a phone, in widths of it, to have room for the lenses. */
export function bandOf(doc: StemDoc): number {
  let n = lenses.get(doc);
  if (n === undefined) lenses.set(doc, (n = Object.values(doc.nodes ?? {}).some((q) => q?.type === "group" && q.magnify && goesBelow(q)) ? BAND : 0));
  return n;
}

const inner = new WeakMap<Camera, Camera>();
/** The camera of the small world: the same direction and the same perspective, on a picture 2 wide. */
export function within(cam: Camera): Camera {
  let c = inner.get(cam);
  if (!c) {
    const { dir } = cam;
    c = cameraOf({ yaw: Math.atan2(dir[0], dir[2]), pitch: Math.asin(Math.max(-1, Math.min(1, dir[1]))), fov: 2 * Math.atan(cam.width / cam.aspect / 2 / cam.dist), width: 2, center: [0, 0, 0], light: cam.light }, 1);
    inner.set(cam, c);
  }
  return c;
}
/** Where the ring and the round picture are. */
export function roundOf(it: LoupeItem, cam: Camera): Round {
  const size = (r: number, w: number) => ((r / cam.width) * cam.dist) / Math.max(w, 1e-9);
  const p = project(cam, ...it.on);
  const on = { x: p[0], y: p[1] / cam.aspect, r: Math.max(size(it.r, p[2]), it.below ? LEAST * 1.7 : LEAST) };
  if (it.below) {
    const [k, n] = it.below;
    const r = Math.min(0.215, 0.46 / n);
    return { x: (k + 0.5) / n, y: 1 / cam.aspect - BAND + 0.03 + r, r, on, ahead: p[2] > 0 };
  }
  const q = project(cam, ...it.at);
  return { x: q[0], y: q[1] / cam.aspect, r: size(it.size, q[2]), on, ahead: p[2] > 0 };
}
/** The two lines from the ring to the round picture, touching both. None when one lies in the other. */
export function leadsOf({ x, y, r, on }: Round): [number, number, number, number][] {
  const [dx, dy] = [x - on.x, y - on.y];
  const d = Math.hypot(dx, dy);
  const s = (r - on.r) / d;
  if (!(d > r + on.r)) return [];
  const c = Math.sqrt(1 - s * s);
  return [1, -1].map((k) => {
    const [nx, ny] = [(-s * dx - k * c * dy) / d, (-s * dy + k * c * dx) / d];
    return [on.x + nx * on.r, on.y + ny * on.r, x + nx * r, y + ny * r];
  });
}
/** A place in the scene that lands on this point of the picture, in widths of it. */
export const placeAt = (cam: Camera, x: number, y: number): V3 => {
  const [a, b] = [(x - 0.5) * cam.width, (0.5 / cam.aspect - y) * cam.width];
  return cam.center.map((v, i) => v + cam.right[i] * a + cam.up[i] * b) as V3;
};
/** Where words of a lens stand, seen by this camera. Words without a place of their own stand away from the ring, above or below the round picture. */
export function wordAt(l: LabelItem, cam: Camera): V3 {
  if (!l.inside) return l.at;
  const { of, at } = l.inside;
  const q = roundOf(of, cam);
  if (!at) return placeAt(cam, q.x, q.y + (l.side === "top" ? -q.r : q.r));
  const p = project(within(cam), ...at);
  return placeAt(cam, q.x + (p[0] - 0.5) * 2 * q.r, q.y + (p[1] - 0.5) * 2 * q.r);
}
/** Whether the lens covers a point of the picture, in widths of it. */
export const covers = (q: Round, x: number, y: number): boolean => (x - q.x) ** 2 + (y - q.y) ** 2 < q.r * q.r;

/** Nothing of the scene shows through the round picture. */
export const groundOf = (theme: Theme): string => (theme.dark ? "#20282a" : "#f4f6f4");
export const inkOf = (theme: Theme): RGB => theme.tones.ink;
/** Widths of its strokes in pixels: the rims, and the lines between them. */
export const RIM = 2;
export const LEAD = 1.25;
export const FAINT = 0.55;

const css = (c: RGB, a: number) => `rgba(${c.map((v) => Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255)).join()},${a})`;
/** How clearly a lens is drawn: as clearly as the clearest part of it. */
export function fadeOf(it: LoupeItem, fade: ((n: string) => number) | undefined): number {
  let k = fade?.(it.node) ?? 1;
  if (fade && k < 1) for (const q of it.items) k = Math.max(k, fade(q.node));
  return k * it.alpha;
}
/** Draws the lenses over the picture of the GPU painter. `w` is the width of the picture in device pixels. */
export function paintLoupes(gl: Painter, ctx: CanvasRenderingContext2D, items: readonly Item[], cam: Camera, w: number, dpr: number, theme: Theme, fade?: (n: string) => number, mark?: (n: string) => boolean): void {
  for (const it of items) {
    if (it.t !== "loupe") continue;
    const alpha = fadeOf(it, fade);
    if (alpha < 0.02) continue;
    const q = roundOf(it, cam);
    const [x, y, r] = [q.x * w, q.y * w, q.r * w];
    const side = Math.max(2, Math.ceil(r * 2));
    ctx.save();
    ctx.globalAlpha = alpha;
    const ring = (cx: number, cy: number, cr: number) => {
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
    };
    const [ink, page] = [css(inkOf(theme), 1), groundOf(theme)];
    if (q.ahead) {
      ctx.beginPath();
      for (const [ax, ay, bx, by] of leadsOf(q)) {
        ctx.moveTo(ax * w, ay * w);
        ctx.lineTo(bx * w, by * w);
      }
      ctx.lineWidth = LEAD * dpr;
      ctx.strokeStyle = css(inkOf(theme), FAINT);
      ctx.stroke();
      ring(q.on.x * w, q.on.y * w, q.on.r * w);
      for (const [wide, tone] of [[RIM + 2.5, page], [RIM, ink]] as const) {
        ctx.lineWidth = wide * dpr;
        ctx.strokeStyle = tone;
        ctx.stroke();
      }
    }
    ctx.save();
    ring(x, y, r);
    ctx.fillStyle = page;
    ctx.fill();
    ctx.clip();
    gl.paint(ctx, side, side, { items: it.items, cam: within(cam), theme, fade, mark, shadows: false, into: [x - r, y - r] });
    ctx.restore();
    ring(x, y, r);
    ctx.lineWidth = RIM * dpr;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.restore();
  }
}
/** The same into pixels, over a finished picture. `draw` paints the small world, `k` is how thick lines are. */
export function pixelLoupes(p: { width: number; height: number; data: Uint8Array }, items: readonly Item[], cam: Camera, theme: Theme, k: number, fade: ((n: string) => number) | undefined, draw: (items: readonly Item[], cam: Camera, width: number) => { width: number; data: Uint8Array }): void {
  const W = p.width;
  const out = (v: number) => Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255);
  const put = (i: number, c: ArrayLike<number>, at: number, a: number) => {
    for (let q = 0; q < 3; q++) p.data[i * 4 + q] = Math.round(p.data[i * 4 + q] + (c[at + q] - p.data[i * 4 + q]) * a);
  };
  /** Every pixel in a box, with its distance to a shape */
  const each = (x0: number, y0: number, x1: number, y1: number, f: (i: number, x: number, y: number) => void) => {
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(p.height, y1); y++) for (let x = Math.max(0, Math.floor(x0)); x < Math.min(W, x1); x++) f(y * W + x, x + 0.5, y + 0.5);
  };
  const ink = inkOf(theme).map(out);
  const page = rgb(groundOf(theme)).map(out);
  for (const it of items) {
    if (it.t !== "loupe") continue;
    const alpha = fadeOf(it, fade);
    if (alpha < 0.02) continue;
    const q = roundOf(it, cam);
    const share = (d: number, wide: number) => Math.min(1, Math.max(0, wide / 2 + 0.5 - d));
    const ring = (x: number, y: number, r: number, wide: number, c: number[]) => each(x - r - wide, y - r - wide, x + r + wide, y + r + wide, (i, u, v) => put(i, c, 0, alpha * share(Math.abs(Math.hypot(u - x, v - y) - r), wide)));
    if (q.ahead) {
      for (const [ax, ay, bx, by] of leadsOf(q).map((l) => l.map((v) => v * W))) {
        const [dx, dy] = [bx - ax, by - ay];
        const l2 = dx * dx + dy * dy || 1;
        each(Math.min(ax, bx) - 2, Math.min(ay, by) - 2, Math.max(ax, bx) + 2, Math.max(ay, by) + 2, (i, u, v) => {
          const s = Math.min(1, Math.max(0, ((u - ax) * dx + (v - ay) * dy) / l2));
          put(i, ink, 0, alpha * FAINT * share(Math.hypot(u - ax - dx * s, v - ay - dy * s), LEAD * k));
        });
      }
      ring(q.on.x * W, q.on.y * W, q.on.r * W, (RIM + 2.5) * k, page);
      ring(q.on.x * W, q.on.y * W, q.on.r * W, RIM * k, ink);
    }
    const [x, y, r] = [q.x * W, q.y * W, q.r * W];
    const side = Math.max(2, Math.ceil(r * 2));
    const pic = draw(it.items, within(cam), side);
    const [x0, y0] = [Math.round(x - r), Math.round(y - r)];
    each(x0, y0, x0 + side, y0 + side, (i, u, v) => put(i, pic.data, ((Math.floor(v) - y0) * side + Math.floor(u) - x0) * 4, alpha * Math.min(1, Math.max(0, r + 0.5 - Math.hypot(u - x, v - y)))));
    ring(x, y, r, RIM * k, ink);
  }
}
