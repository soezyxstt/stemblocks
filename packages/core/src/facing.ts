/**
 * Looks from the front, the top and the side: straight along an axis, without perspective, so that
 * lengths and angles across the line of sight are true. And what the small second picture shows.
 */
import { FLAT, poseOf, type Pose } from "./camera.ts";
import type { Face, Mode, View } from "./types.ts";

export const FACES: readonly Face[] = ["front", "top", "side"];
/** What a picture shows: one of the sides, or the view of the author or the reader. */
export type Shown = Face | "own";
export const isFace = (m: Mode | Face): m is Face => m === "front" || m === "top" || m === "side";

/** The front is where the 2d view looks from. The side is the one that is nearer to the view of the author, so the way there is short. */
export function facePose(view: View | undefined, face: Face, frame?: Parameters<typeof poseOf>[2]): Pose {
  const front = ((view?.flat?.yaw ?? 0) * Math.PI) / 180;
  const own = poseOf(view, "3d", frame);
  const by = Math.sin(own.yaw - front) < 0 ? -1 : 1;
  return { ...own, ...(frame && { center: [...frame.center], width: frame.width }), yaw: face === "side" ? front + (by * Math.PI) / 2 : front, pitch: face === "top" ? Math.PI / 2 : 0, fov: FLAT };
}
/** Two pictures of the same side say nothing: the small one takes what the large one has left. */
export const other = (was: Shown, now: Shown, mini: Shown): Shown => (mini === now ? was : mini);
export const samePose = (a: Pose, b: Pose): boolean => a.yaw === b.yaw && a.pitch === b.pitch && a.fov === b.fov && a.width === b.width && a.center.every((v, i) => v === b.center[i]);
