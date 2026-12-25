/**
 * What the everyday parts draw with: places, turns and sizes that are written into a matrix that is
 * already there, so that a part of twenty pieces makes no garbage in a frame.
 */
import type { Env, Fn } from "./expr.ts";
import * as G from "./geo.ts";
import { materials, onDark, type MaterialName, type RGB, type Surface } from "./look.ts";
import { mul, type M4 } from "./math.ts";
import type { Draw } from "./vocab.ts";

const AXIS = new Float64Array(16);
/** One piece in its part, the same in the scene, and the frame of a part that lies on its side */
export const LOCAL = new Float64Array(16);
export const WORLD = new Float64Array(16);
export const BASE = new Float64Array(16);
/** Points of the line that is drawn now. `stroke` copies them */
export const PTS: number[] = [];

/** Static basis rotation placing local z onto the chosen wheel axis. */
export function axisBase(m: M4, axis: string | undefined, out: M4): M4 {
  if (axis === "x") {
    // Rotate +90 deg about Y: local z -> +x, local x -> -z, local y -> +y
    AXIS[0] = 0; AXIS[1] = 0; AXIS[2] = -1; AXIS[3] = 0;
    AXIS[4] = 0; AXIS[5] = 1; AXIS[6] = 0;  AXIS[7] = 0;
    AXIS[8] = 1; AXIS[9] = 0; AXIS[10] = 0; AXIS[11] = 0;
    AXIS[12] = 0; AXIS[13] = 0; AXIS[14] = 0; AXIS[15] = 1;
    return mul(m, AXIS, out);
  }
  if (axis === "y") {
    // Rotate -90 deg about X: local z -> +y, local y -> -z, local x -> +x
    AXIS[0] = 1; AXIS[1] = 0;  AXIS[2] = 0; AXIS[3] = 0;
    AXIS[4] = 0; AXIS[5] = 0;  AXIS[6] = -1; AXIS[7] = 0;
    AXIS[8] = 0; AXIS[9] = 1;  AXIS[10] = 0; AXIS[11] = 0;
    AXIS[12] = 0; AXIS[13] = 0; AXIS[14] = 0; AXIS[15] = 1;
    return mul(m, AXIS, out);
  }
  return m;
}

/** Writes translation + non-uniform scale into `out` without allocating. */
export function setTS(out: M4, tx: number, ty: number, tz: number, sx: number, sy: number, sz: number): M4 {
  out[0] = sx; out[1] = 0;  out[2] = 0;  out[3] = 0;
  out[4] = 0;  out[5] = sy; out[6] = 0;  out[7] = 0;
  out[8] = 0;  out[9] = 0;  out[10] = sz; out[11] = 0;
  out[12] = tx; out[13] = ty; out[14] = tz; out[15] = 1;
  return out;
}

/** Writes translation + Z rotation + scale into `out` without allocating. */
export function setTRzS(out: M4, tx: number, ty: number, tz: number, rz: number, sx: number, sy: number, sz: number): M4 {
  const c = Math.cos(rz), s = Math.sin(rz);
  out[0] = c * sx;  out[1] = s * sx;  out[2] = 0;  out[3] = 0;
  out[4] = -s * sy; out[5] = c * sy;  out[6] = 0;  out[7] = 0;
  out[8] = 0;       out[9] = 0;       out[10] = sz; out[11] = 0;
  out[12] = tx;     out[13] = ty;     out[14] = tz; out[15] = 1;
  return out;
}

export const num = (f: Fn | undefined, e: Env, d: number): number => {
  if (!f) return d;
  const v = f(e);
  return Number.isFinite(v) ? v : d;
};

export const GLASS_DARK: RGB = [0.76, 0.85, 0.9];
export const GLASS_LIGHT: RGB = [0.55, 0.65, 0.72];

/** The colour of a material in this theme. */
export const metal = (kit: Draw, name: MaterialName): RGB => (kit.theme.dark ? onDark(materials[name].color) : materials[name].color);

/** One piece of a part: a shape at a place in the frame `base`, with its size, and turned about z. */
export function piece(kit: Draw, geo: G.Geo, base: M4, x: number, y: number, z: number, w: number, h: number, d: number, look: Surface, color: RGB, alpha = kit.alpha, turn = 0, edge = 0, see = false): void {
  if (!(w > 0) || !(h > 0) || !(d > 0)) return;
  if (turn) setTRzS(LOCAL, x, y, z, turn, w, h, d);
  else setTS(LOCAL, x, y, z, w, h, d);
  kit.put(geo, mul(base, LOCAL, WORLD), alpha, edge, look, color, see);
}
/** A line through points of the plane at one depth. */
export function trace(kit: Draw, pts: readonly number[], z: number, alpha: number, width: number, tone: Parameters<Draw["stroke"]>[3] = "ink", dash = false, color?: RGB): void {
  PTS.length = 0;
  for (let k = 0; k < pts.length; k += 2) PTS.push(pts[k], pts[k + 1], z);
  kit.stroke(PTS, alpha, width, tone, dash, color);
}

/** A disc of radius 1 across z, 1 thick. */
export const disc = (seg: number): G.Geo => G.shape(`wdisc${seg}`, () => G.extrude(G.circle(0, 0, 1, seg), [], 1));
/** A ring of radius 1 across z, 1 thick. The hole comes in steps of a fortieth. */
export function ring(ratio: number, seg: number): G.Geo {
  const q = Math.max(0.05, Math.min(0.95, Math.round(ratio * 40) / 40));
  return G.shape(`wring${seg},${q}`, () => G.extrude(G.circle(0, 0, 1, seg), [G.circle(0, 0, q, seg)], 1));
}
/** A round cup, open at the top: radius a half, height 1. */
export const cup = (seg: number): G.Geo => G.lathe(CUP, 0, Math.PI * 2, seg);
const CUP: [number, number][] = [[0, -0.5], [0.5, -0.5], [0.5, 0.5], [0.47, 0.5], [0.47, -0.47], [0, -0.47]];
