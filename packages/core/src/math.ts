/** Column-major 4x4 matrices in plain arrays, and little else. */
export type M4 = Float64Array;
export type V3 = [number, number, number];

export const ident = (): M4 => Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
export function mul(a: M4, b: M4, o: M4 = new Float64Array(16)): M4 {
  for (let c = 0; c < 4; c++) {
    const [x, y, z, w] = [b[c * 4], b[c * 4 + 1], b[c * 4 + 2], b[c * 4 + 3]];
    for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * x + a[4 + r] * y + a[8 + r] * z + a[12 + r] * w;
  }
  return o;
}
/** The same place and turn, with a size put in first. */
export function scaled(m: M4, x: number, y: number, z: number): M4 {
  const o = new Float64Array(16);
  for (let r = 0; r < 4; r++) {
    o[r] = m[r] * x;
    o[4 + r] = m[4 + r] * y;
    o[8 + r] = m[8 + r] * z;
    o[12 + r] = m[12 + r];
  }
  return o;
}
export const apply = (m: M4, x: number, y: number, z: number): V3 => [
  m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14],
];
export const turn = (m: M4, x: number, y: number, z: number): V3 => [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z];

/** Position, turn about x then y then z, and size. */
export function compose(p: V3, r: V3, s: V3): M4 {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(r[0]), Math.sin(r[0]), Math.cos(r[1]), Math.sin(r[1]), Math.cos(r[2]), Math.sin(r[2])];
  return Float64Array.of(
    cz * cy * s[0], sz * cy * s[0], -sy * s[0], 0,
    (cz * sy * sx - sz * cx) * s[1], (sz * sy * sx + cz * cx) * s[1], cy * sx * s[1], 0,
    (cz * sy * cx + sz * sx) * s[2], (sz * sy * cx - cz * sx) * s[2], cy * cx * s[2], 0,
    p[0], p[1], p[2], 1,
  );
}
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** A frame whose local axis (0 x, 1 y, 2 z) runs along d, at p, with sizes s. */
export function along(p: V3, d: V3, axis: 0 | 1 | 2, s: V3): M4 {
  const a = unit(d);
  // Stays continuous for links that turn in the x-y plane, the most common case
  const side = Math.abs(a[2]) > 0.999 ? ([0, 1, 0] as V3) : ([0, 0, 1] as V3);
  const c = unit(cross(side, a));
  const b = cross(a, c);
  const cols: V3[] = axis === 0 ? [a, c, b] : axis === 1 ? [[-c[0], -c[1], -c[2]], a, b] : [c, b, a];
  if (axis === 2 && dot(cross(cols[0], cols[1]), cols[2]) < 0) cols[0] = [-c[0], -c[1], -c[2]];
  const o = new Float64Array(16);
  cols.forEach((v, i) => v.forEach((x, j) => (o[i * 4 + j] = x * s[i])));
  o[12] = p[0];
  o[13] = p[1];
  o[14] = p[2];
  o[15] = 1;
  return o;
}
export function invert(m: M4): M4 {
  // Affine: invert the 3x3 part, then the translation
  const [a, b, c] = [[m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]] as V3[];
  const [bc, ca, ab] = [cross(b, c), cross(c, a), cross(a, b)];
  const d = 1 / (dot(a, bc) || 1e-300);
  const o = new Float64Array(16);
  for (let i = 0; i < 3; i++) {
    o[i * 4] = bc[i] * d;
    o[i * 4 + 1] = ca[i] * d;
    o[i * 4 + 2] = ab[i] * d;
  }
  const t: V3 = [m[12], m[13], m[14]];
  o[12] = -dot(bc, t) * d;
  o[13] = -dot(ca, t) * d;
  o[14] = -dot(ab, t) * d;
  o[15] = 1;
  return o;
}
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
};
/** Below zero when the matrix mirrors. */
export const det3 = (m: ArrayLike<number>) => m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
/** How much of a line runs through a box. */
export const through = (box: readonly [number, number, number, number], a: readonly [number, number], b: readonly [number, number]): number => crossing(box[0], box[1], box[2], box[3], a[0], a[1], b[0], b[1]);
/** The same with plain numbers, for loops that run at every frame. */
export function crossing(x0: number, y0: number, x1: number, y1: number, ax: number, ay: number, bx: number, by: number): number {
  // Most lines are nowhere near
  if ((ax < x0 && bx < x0) || (ax > x1 && bx > x1) || (ay < y0 && by < y0) || (ay > y1 && by > y1)) return 0;
  const dx = bx - ax;
  const dy = by - ay;
  let s = 0;
  let e = 1;
  if (dx > 0) {
    s = Math.max(s, (x0 - ax) / dx);
    e = Math.min(e, (x1 - ax) / dx);
  } else if (dx < 0) {
    s = Math.max(s, (x1 - ax) / dx);
    e = Math.min(e, (x0 - ax) / dx);
  }
  if (dy > 0) {
    s = Math.max(s, (y0 - ay) / dy);
    e = Math.min(e, (y1 - ay) / dy);
  } else if (dy < 0) {
    s = Math.max(s, (y1 - ay) / dy);
    e = Math.min(e, (y0 - ay) / dy);
  }
  return s >= e ? 0 : (e - s) * Math.hypot(dx, dy);
}
