import { clamp, cross, mul, unit, type M4, type V3 } from "./math.ts";
import type { Mode, View } from "./types.ts";

const DEG = Math.PI / 180;
/**
 * One camera for all three views. A flat drawing is this camera from very far away, so a 2D
 * figure can turn into a 3D one without a cut: the reader sees it is the same thing.
 */
export type Pose = { yaw: number; pitch: number; /** Opening angle; near 0 there is no perspective */ fov: number; width: number; center: V3; /** Share of the width that is taken up, from whichever side; in a tall picture the rest can go */ span?: number; /** How far the lamps of the studio are turned around the vertical */ light?: number };
export const FLAT = 0.7 * DEG;
export const DEEP = 24 * DEG;
/** Where the camera stands when the document does not say, in degrees. The lamps are set up for it. */
const HOME = -28;

/** `frame` is where the camera stands when the view leaves it open. */
export function poseOf(view: View | undefined, mode: Mode, frame: { center: V3; width: number; span?: number } = { center: [0, 0, 0], width: 6 }): Pose {
  const v = view ?? {};
  const base = { span: frame.span ?? 1, width: v.width ?? frame.width, center: [...(v.center ?? frame.center)] as V3, light: ((v.yaw ?? HOME) - HOME) * DEG };
  if (mode === "2d") return { ...base, yaw: (v.flat?.yaw ?? 0) * DEG, pitch: (v.flat?.pitch ?? 0) * DEG, fov: FLAT };
  if (mode === "iso") return { ...base, yaw: -35 * DEG, pitch: 28 * DEG, fov: FLAT };
  return { ...base, yaw: (v.yaw ?? HOME) * DEG, pitch: (v.pitch ?? 20) * DEG, fov: DEEP };
}
export const lerpPose = (a: Pose, b: Pose, s: number): Pose => ({
  yaw: a.yaw + (b.yaw - a.yaw) * s, pitch: a.pitch + (b.pitch - a.pitch) * s, width: a.width + (b.width - a.width) * s, span: (a.span ?? 1) + ((b.span ?? 1) - (a.span ?? 1)) * s,
  // Evenly in the distance to the eye, or all the change would happen at the end
  fov: 1 / (1 / a.fov + (1 / b.fov - 1 / a.fov) * (b.fov > a.fov ? 1 - (1 - s) ** 3 : s ** 3)),
  center: a.center.map((v, i) => v + (b.center[i] - v) * s) as V3, light: b.light,
});

export type Camera = { vp: M4; eye: V3; /** Towards the eye */ dir: V3; right: V3; up: V3; dist: number; aspect: number; width: number; center: V3; near: number; far: number; light: number };

export function cameraOf(p: Pose, aspect: number, reach = p.width * 2): Camera {
  const [cy, sy, cp, sp] = [Math.cos(p.yaw), Math.sin(p.yaw), Math.cos(p.pitch), Math.sin(p.pitch)];
  const dir: V3 = [sy * cp, sp, cy * cp];
  const right: V3 = [cy, 0, -sy];
  const up = unit(cross(dir, right));
  const h = p.width / aspect;
  const dist = h / 2 / Math.tan(p.fov / 2);
  const eye = p.center.map((v, i) => v + dir[i] * dist) as V3;
  const near = Math.max(dist * 0.05, dist - reach);
  const far = dist + reach;
  const f = 1 / Math.tan(p.fov / 2);
  const d = (a: V3) => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]);
  const view = Float64Array.of(right[0], up[0], dir[0], 0, right[1], up[1], dir[1], 0, right[2], up[2], dir[2], 0, d(right), d(up), d(dir), 1);
  const proj = Float64Array.of(f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0);
  return { vp: mul(proj, view), eye, dir, right, up, dist, aspect, width: p.width, center: p.center, near, far, light: p.light ?? 0 };
}
/** Where a point lands: x and y from 0 to 1 with y down, and its distance from the eye. */
export function project(c: Camera, x: number, y: number, z: number): V3 {
  const m = c.vp;
  const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1e-9;
  return [0.5 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / w / 2, 0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w / 2, w];
}
/** The line of sight through a point of the picture. */
export function ray(c: Camera, x: number, y: number): { from: V3; dir: V3 } {
  const [px, py] = [(x - 0.5) * c.width, (0.5 - y) * (c.width / c.aspect)];
  const at = c.center.map((v, i) => v + c.right[i] * px + c.up[i] * py) as V3;
  return { from: c.eye, dir: unit([at[0] - c.eye[0], at[1] - c.eye[1], at[2] - c.eye[2]]) };
}
/** Scene units for one pixel at the centre. */
export const pixel = (c: Camera, w: number) => c.width / w;
export const orbit = (p: Pose, dx: number, dy: number): Pose => ({ ...p, yaw: p.yaw - dx, pitch: clamp(p.pitch + dy, -1.5, 1.55) });
