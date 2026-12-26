/**
 * The scene as flat polygons, shaded on the CPU with the same studio as the GPU renderer. The
 * vector painter and the pixel painter both start from here.
 */
import { project, type Camera } from "./camera.ts";
import { capsOf, facesOf, gone, leaves } from "./cut.ts";
import type { Surface, Theme } from "./look.ts";
import { clamp, dot, mix, sub, unit, type V3 } from "./math.ts";
import type { Item, MeshItem } from "./scene.ts";

export const SUN: V3 = unit([-0.46, 1, 0.56]);
type C3 = [number, number, number];

const step = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const A = unit([-0.42, 0.86, 0.48]);
const U = unit([A[1], -A[0], 0]);
const V: V3 = [U[1] * A[2] - U[2] * A[1], U[2] * A[0] - U[0] * A[2], U[0] * A[1] - U[1] * A[0]];
/** Light that arrives from direction d, blurred by the roughness. The GPU has the same formula. */
export function studio(d: V3, r: number): C3 {
  const s = mix(0.03, 1.1, r * r);
  const w = step(-0.7 - s, 0.8 + s, d[1]);
  const wall = 1 - 0.55 * Math.exp(-((Math.abs(d[1] - 0.02) / (0.2 + s * 0.8)) ** 2)) * (1 - r * 0.75);
  const p = 1 / (1 + s * 1.6);
  const box = (a: number, k: number) => 1 - step(k - s * 0.7 - 0.04, k + s * 0.7 + 0.04, Math.abs(a));
  const key = p * box(dot(d, U), 0.55) * box(dot(d, V), 0.34) * step(0, 0.3, dot(d, A));
  return [mix(0.52, 0.92, w) * wall + 1.9 * key, mix(0.51, 0.94, w) * wall + 1.86 * key, mix(0.5, 0.97, w) * wall + 1.78 * key];
}
/** A direction turned around the vertical. The lamps of the studio stand still for a reader who opens a block, whatever side it is seen from. */
export const turned = (d: V3, a: number): V3 => [d[0] * Math.cos(a) + d[2] * Math.sin(a), d[1], d[2] * Math.cos(a) - d[0] * Math.sin(a)];
/** The colour of a point, linear, with a normal towards the reader and the direction to the eye. */
export function shade(base: ArrayLike<number>, at: number, look: Surface, normal: V3, eye: V3, light = 0): C3 {
  const { rough, metal, glow, paper = 0 } = look;
  const [n, v] = light ? [turned(normal, -light), turned(eye, -light)] : [normal, eye];
  const nl = Math.max(dot(n, SUN), 0);
  const nv = Math.max(dot(n, v), 0.001);
  const refl = n.map((x, i) => 2 * nv * x - v[i]) as V3;
  const s = studio(refl, rough);
  const [rx, ry, rz, rw] = [1 - rough, 0.0425 - 0.0275 * rough, 1.04 - 0.572 * rough, -0.04 + 0.022 * rough];
  const a4 = Math.min(rx * rx, 2 ** (-9.28 * nv)) * rx + ry;
  const [bx, by] = [-1.04 * a4 + rz, 1.04 * a4 + rw];
  const up = n[1] * 0.5 + 0.5;
  const fill = 0.22 * Math.max(dot(n, FILL), 0);
  return [0, 1, 2].map((i) => {
    const b = base[at + i];
    const f0 = mix(0.04, b, metal);
    const dif = b * (1 - metal) * (mix(0.5, 1, up) * 0.62 + fill + 0.72 * nl);
    return mix(dif, b * 0.92, glow) + s[i] * (f0 * bx + by) * (1 - glow * 0.55) * (1 - paper);
  }) as C3;
}
const FILL = unit([0.8, 0.25, 0.55]);
/** Keeps bright colours from burning out, without a change of hue. */
export function neutral(c: C3): C3 {
  const x = Math.min(...c);
  const k = x < 0.08 ? x - 6.25 * x * x : 0.04;
  const q = c.map((v) => v - k) as C3;
  const p = Math.max(...q);
  if (p < 0.76) return q;
  const n = 1 - 0.0576 / (p + 0.24 - 0.76);
  const g = 1 - 1 / (0.15 * (p - n) + 1);
  return q.map((v) => mix((v * n) / p, n, g)) as C3;
}

export type Flat = {
  k: "face" | "ball" | "line";
  node: string;
  /** Outlines in pixels, the first one outside. A ball has its centre, a line its points */
  p: [number, number][][];
  /** Distance from the eye: 1/w = a x + b y + c for a face, or each point's own for a line */
  iw: number[];
  z: number;
  c: C3;
  /** The colour without light, for a ball */
  base?: C3;
  look?: Surface;
  alpha: number;
  /** Radius of a ball, width of a line */
  r: number;
  /** A number makes the dashes longer */
  dash?: boolean | number;
  /** Cumulative pixel offset along a dashed line split into chunks */
  dashOff?: number;
  glass?: boolean;
  /** Of a pinned setting, and drawn only where something covers it */
  pale?: boolean;
  behind?: boolean;
  /** Lines on a face, which must not get thicker */
  thin?: boolean;
};

export function flatten(items: readonly Item[], cam: Camera, W: number, H: number, o: { theme: Theme; fade?: (n: string) => number; wires?: boolean }): Flat[] {
  const out: Flat[] = [];
  const at = (p: V3) => {
    const q = project(cam, p[0], p[1], p[2]);
    return [q[0] * W, q[1] * H, q[2]] as V3;
  };
  const scale = W / cam.width;
  const line = (node: string, pts: V3[], c: C3, alpha: number, r: number, dash: boolean | number = false, dashOff = 0) => {
    const q = pts.map(at);
    // Pulled a little towards the eye, so a line on a surface is not half inside it
    out.push({ k: "line", node, p: [q.map((v) => [v[0], v[1]])], iw: q.map((v) => 1 / (v[2] - cam.width * 0.004)), z: q.reduce((s, v) => s + v[2], 0) / q.length, c, alpha, r, dash, dashOff });
    let d = 0;
    for (let i = 1; i < q.length; i++) d += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
    return d;
  };
  for (const it of items) {
    const fade = o.fade?.(it.node) ?? 1;
    const from = out.length;
    if (it.t === "line") {
      const n = it.p.length / 3;
      if (it.pieces) {
        for (let i = 0; i + 1 < n; i += 2) line(it.node, [0, 3].map((k) => [...it.p.subarray(i * 3 + k, i * 3 + k + 3)] as V3), (it.col ? [...it.col.subarray(i * 3, i * 3 + 3)] : it.c.slice(0, 3)) as C3, it.c[3] * fade, it.width, it.dash);
        continue;
      }
      const chunk = it.col ? 1 : Math.max(1, Math.ceil((n - 1) / 24));
      let acc = 0;
      for (let i = 0; i + 1 < n; i += chunk) {
        const pts = Array.from({ length: Math.min(chunk, n - 1 - i) + 1 }, (_, k) => [...it.p.subarray((i + k) * 3, (i + k) * 3 + 3)] as V3);
        acc += line(it.node, pts, (it.col ? [...it.col.subarray(i * 3, i * 3 + 3)] : it.c.slice(0, 3)) as C3, it.c[3] * fade, it.width, it.dash, acc);
      }
    } else if (it.t === "mesh") for (let k = 0; k < it.n; k++) mesh(it, k, fade);
    if (it.t !== "label" && it.t !== "loupe" && it.pale) for (let k = from; k < out.length; k++) {
      out[k].pale = true;
      if (it.t === "line") out[k].behind = it.behind;
    }
  }
  return out;

  function mesh(it: MeshItem, k: number, fade: number) {
    const { geo: g } = it;
    const m = it.m.subarray(k * 16, k * 16 + 16);
    const alpha = it.c[k * 4 + 3] * fade;
    if (alpha < 0.01) return;
    const s = [0, 1, 2].map((i) => Math.hypot(m[i * 4], m[i * 4 + 1], m[i * 4 + 2]) || 1e-9);
    const own = it.c.subarray(k * 4, k * 4 + 3);
    const eye = (p: V3): V3 => unit([cam.eye[0] - p[0], cam.eye[1] - p[1], cam.eye[2] - p[2]]);
    const { cut } = it;
    const put = (x: number, y: number, z: number): V3 => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
    if (g.round === "sphere" && !cut && Math.abs(s[0] / s[1] - 1) < 0.01 && Math.abs(s[0] / s[2] - 1) < 0.01) {
      const p = at([m[12], m[13], m[14]]);
      const r = (s[0] / 2) * scale * (cam.dist / p[2]);
      out.push({ k: "ball", node: it.node, p: [[[p[0], p[1]]]], iw: [1 / (p[2] - s[0] / 2)], z: p[2], c: neutral(shade(own, 0, it.look, unit([cam.dir[0] - 0.3, cam.dir[1] + 0.5, cam.dir[2]]), cam.dir, cam.light)), base: [...own] as C3, look: it.look, alpha, r, glass: it.glass });
      return;
    }
    if (o.wires && g.path && !(cut && g.pipe)) {
      const pts = g.path.map((q) => put(...q));
      const w = Math.max(1, 2 * (it.b[k] || (g.pipe ?? 0) * s[0]) * scale);
      for (let i = 0; i + 1 < pts.length; i++) {
        const [a, b] = [pts[i], pts[i + 1]];
        if (cut && gone(cut, a)) continue;
        const d = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
        const n = unit([0, 1, 2].map((r) => cam.dir[r] * 0.8 + (r === 1 ? 0.6 : 0) - d[r] * (dot(cam.dir, d) * 0.8 + d[1] * 0.6)) as V3);
        line(it.node, [a, b], neutral(shade(own, 0, it.look, n, cam.dir, cam.light)), alpha, w);
      }
      return;
    }
    const edge = it.b[k];
    const vert = (i: number) => {
      const [nx, ny, nz] = [g.n[i * 3], g.n[i * 3 + 1], g.n[i * 3 + 2]];
      const grow = g.inset ? 0 : edge;
      const p = put(g.c[i * 3] + (nx * grow) / s[0], g.c[i * 3 + 1] + (ny * grow) / s[1], g.c[i * 3 + 2] + (nz * grow) / s[2]);
      const q = edge ? [nx, ny, nz] : [nx / s[0], ny / s[1], nz / s[2]];
      return { p, n: [0, 1, 2].map((r) => (m[r] / s[0]) * q[0] + (m[4 + r] / s[1]) * q[1] + (m[8 + r] / s[2]) * q[2]) };
    };
    /** A face with its colour, unless it is turned away */
    const add = (rings: V3[][], n0: V3 | null, face: number[][], both: boolean) => {
      const pts = rings.map((l) => l.map(at));
      const turn = pts[0].reduce((t, p, i, all) => t + p[0] * all[(i + 1) % all.length][1] - all[(i + 1) % all.length][0] * p[1], 0);
      if (Math.abs(turn) < 0.02) return;
      const back = turn > 0;
      if (back && !both) return;
      const mid = [0, 1, 2].map((r) => rings[0].reduce((t, q) => t + q[r], 0) / rings[0].length) as V3;
      const n = unit((n0 as V3).map((v) => v * (back ? -1 : 1)) as V3);
      const col = g.col ? ([0, 1, 2].map((r) => face[0].reduce((t, i) => t + g.col![i * 3 + r], 0) / face[0].length) as C3) : own;
      out.push({ k: "face", node: it.node, p: pts.map((l) => l.map((q) => [q[0], q[1]])), iw: plane(pts[0]), z: pts[0].reduce((t, q) => t + q[2], 0) / pts[0].length, c: neutral(shade(col, 0, it.look, n, eye(mid), cam.light)), alpha: it.glass ? Math.min(0.34, alpha * 1.3) : alpha, r: 0, glass: it.glass });
    };
    const faces = cut ? facesOf(g) : g.faces;
    const whole: V3[][][] = [];
    const eps = cam.width * 1e-7;
    for (const face of faces) {
      const loops = face.map((l) => l.map(vert));
      const n = [0, 1, 2].map((r) => loops[0].reduce((t, q) => t + q.n[r], 0)) as V3;
      const rings = loops.map((l) => l.map((q) => q.p));
      const both = !g.solid || it.glass;
      if (!cut) add(rings, n, face, both);
      else {
        whole.push(rings);
        for (const piece of leaves(rings, cut, eps)) add(piece, n, face, both);
      }
    }
    if (!cut || !g.solid) return;
    for (const cap of capsOf(whole, cut, eps, cam.width)) {
      const p0 = cap.rings[0][0];
      // It looks to the side that is gone
      if (dot(sub(cam.eye, p0), [cap.plane[0], cap.plane[1], cap.plane[2]]) >= 0) continue;
      const wide = cap.rings.reduce((a, r) => (size(r) > size(a) ? r : a));
      const pts = cap.rings.map((l) => l.map(at));
      const z = pts[0].reduce((t, q) => t + q[2], 0) / pts[0].length;
      // Of two parts that are cut by the same plane, the smaller one lies inside the other
      const iw = plane(wide.map(at)).map((v) => v * (1 - (3e-4 * size(wide)) / cam.width));
      const base = { k: "face" as const, node: it.node, z, alpha: it.glass ? Math.min(0.34, alpha * 1.3) : alpha, r: 0, glass: it.glass };
      out.push({ ...base, p: pts.map((l) => l.map((q) => [q[0], q[1]])), iw, c: [...cut.face] as C3 });
      if (cap.lines.length) out.push({ ...base, p: cap.lines.map((l) => l.map((v) => { const q = at(v); return [q[0], q[1]]; })), iw: iw.map((v) => v * (1 + 1e-6)), c: [...cut.ink] as C3, thin: true });
    }
  }
}
/** The longest side of the box around an outline. */
const size = (r: readonly V3[]) => Math.max(...[0, 1, 2].map((i) => Math.max(...r.map((q) => q[i])) - Math.min(...r.map((q) => q[i]))));
/** 1/w as a plane over the picture, through the widest corner of the outline. */
function plane(p: V3[]): number[] {
  let best = 0;
  let out = [0, 0, 1 / p[0][2]];
  const a = p[0];
  for (let i = 1; i + 1 < p.length; i++) {
    const [b, c] = [p[i], p[i + 1]];
    const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(det) <= best) continue;
    best = Math.abs(det);
    const [u, v] = [1 / b[2] - 1 / a[2], 1 / c[2] - 1 / a[2]];
    const x = (u * (c[1] - a[1]) - v * (b[1] - a[1])) / det;
    const y = (v * (b[0] - a[0]) - u * (c[0] - a[0])) / det;
    out = [x, y, 1 / a[2] - x * a[0] - y * a[1]];
  }
  return out;
}

/** Calls f for every pixel a shape covers, with 1/w there. Pixels are `cell` wide. */
export function cover(s: Flat, w: number, h: number, cell: number, f: (at: number, iw: number, x: number, y: number) => void): void {
  if (s.k === "ball") {
    const [cx, cy] = s.p[0][0];
    const r = Math.max(s.r, cell * 0.5);
    for (let j = Math.max(0, Math.ceil((cy - r) / cell - 0.5)); j < h && (j + 0.5) * cell <= cy + r; j++) {
      for (let i = Math.max(0, Math.ceil((cx - r) / cell - 0.5)); i < w && (i + 0.5) * cell <= cx + r; i++) {
        const [x, y] = [(i + 0.5) * cell, (j + 0.5) * cell];
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) f(j * w + i, s.iw[0], x, y);
      }
    }
    return;
  }
  if (s.k === "line") {
    const p = s.p[0];
    const r = s.r / 2;
    const dashed = !!(s.dash && cell <= 1);
    const period = Math.max(10, s.r * 4.8) * (+(s.dash ?? 1) || 1);
    let acc = s.dashOff ?? 0;
    for (let k = 0; k + 1 < p.length; k++) {
      const [[ax, ay], [bx, by]] = [p[k], p[k + 1]];
      const [dx, dy] = [bx - ax, by - ay];
      const l2 = dx * dx + dy * dy || 1;
      const segLen = Math.sqrt(dx * dx + dy * dy);
      const R = Math.max(r, cell * 0.5);
      for (let j = Math.max(0, Math.ceil((Math.min(ay, by) - R) / cell - 0.5)); j < h && (j + 0.5) * cell <= Math.max(ay, by) + R; j++) {
        for (let i = Math.max(0, Math.ceil((Math.min(ax, bx) - R) / cell - 0.5)); i < w && (i + 0.5) * cell <= Math.max(ax, bx) + R; i++) {
          const [x, y] = [(i + 0.5) * cell, (j + 0.5) * cell];
          const t = clamp(((x - ax) * dx + (y - ay) * dy) / l2, 0, 1);
          if (dashed && ((acc + t * segLen) % period) > period * 0.58) continue;
          if ((x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2 <= R * R) f(j * w + i, s.iw[k] + (s.iw[k + 1] - s.iw[k]) * t, x, y);
        }
      }
      acc += segLen;
    }
    return;
  }
  // Even-odd scan lines, so holes come for free
  let [lo, hi] = [Infinity, -Infinity];
  for (const l of s.p) for (const q of l) [lo, hi] = [Math.min(lo, q[1]), Math.max(hi, q[1])];
  const xs: number[] = [];
  for (let j = Math.max(0, Math.ceil(lo / cell - 0.5)); j < h && (j + 0.5) * cell < hi; j++) {
    const y = (j + 0.5) * cell;
    xs.length = 0;
    for (const l of s.p) {
      for (let k = 0; k < l.length; k++) {
        const [a, b] = [l[k], l[(k + 1) % l.length]];
        if (a[1] <= y !== b[1] <= y) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let i = Math.max(0, Math.ceil(xs[k] / cell - 0.5)); i < w && (i + 0.5) * cell < xs[k + 1]; i++) {
        const x = (i + 0.5) * cell;
        f(j * w + i, s.iw[0] * x + s.iw[1] * y + s.iw[2], x, y);
      }
    }
  }
}
