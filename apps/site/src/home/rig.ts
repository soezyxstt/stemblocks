import type { Stem } from "@stemblocks/core";
import { useSnap } from "@stemblocks/react";
import { useEffect, useRef } from "react";

type Pose = Stem["pose"];

const TURN = Math.PI * 2;
export const ease = (s: number) => s * s * (3 - 2 * s);
export const clamp = (v: number) => Math.min(1, Math.max(0, v));

export type Shot = "whole" | "piston" | "crank" | null;

const detail = (base: Pose, shot: "piston" | "crank"): Pose => {
  if (shot === "piston") {
    return { ...base, yaw: base.yaw - 0.42, pitch: base.pitch - 0.08, width: base.width * 0.56, center: [base.center[0], base.center[1] + 0.135, base.center[2]] };
  }
  return { ...base, yaw: base.yaw + 0.52, pitch: base.pitch + 0.1, width: base.width * 0.58, center: [base.center[0], base.center[1] - 0.125, base.center[2]] };
};

const close = (a: Pose, b: Pose) =>
  Math.abs(a.yaw - b.yaw) < 0.002 &&
  Math.abs(a.pitch - b.pitch) < 0.002 &&
  Math.abs(a.width - b.width) < 0.0005 &&
  Math.abs(a.center[0] - b.center[0]) < 0.0005 &&
  Math.abs(a.center[1] - b.center[1]) < 0.0005 &&
  Math.abs(a.center[2] - b.center[2]) < 0.0005;

/**
 * The engine starts in parts and comes together, then follows `wanted` (explode) and `shot` (camera).
 * Reader drag always takes priority over automatic camera gliding until the shot changes.
 */
export function useApart(stem: Stem, wanted: () => number, shot: Shot, seen: (k: number) => void) {
  const version = useSnap(stem, (s) => s.version);
  const intro = useRef<{ base: Pose; start: number; done: boolean } | null>(null);
  const k = useRef(0);
  const shotRef = useRef<Shot>(shot);
  const userMoved = useRef(false);
  const wakeRef = useRef<(() => void) | null>(null);

  const held = useRef(false);
  const manual = useRef(false);
  useEffect(() => {
    if (shotRef.current === shot) return;
    shotRef.current = shot;
    userMoved.current = false;
    wakeRef.current?.();
  }, [shot]);

  useEffect(() => {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const basePose: Pose = { ...stem.pose, center: [stem.pose.center[0], stem.pose.center[1], stem.pose.center[2]] };
    const first = (intro.current ??= { base: basePose, start: 0, done: calm || wanted() > 0.05 });

    // Let explode fit the parts, but interpolate from the last displayed camera.
    // The fitted pose itself is not a suitable starting point for the next shot.
    let fit = stem.pose;
    const face = (kv: number, turn: number) => {
      stem.explode(kv, 0);
      fit = stem.pose;
      stem.pose = { ...fit, yaw: first.base.yaw + turn };
      stem.touch();
    };
    if (first.done) {
      stem.explode(k.current, 0);
      fit = stem.pose;
    } else face((k.current = 1), 0);

    let last = performance.now();
    const go = (t: number) => {
      frame = 0;
      const elapsed = Math.max(0, t - last);
      const dt = Math.min(80, elapsed) / 1000;
      last = t;
      const to = wanted();
      if (!calm && !stem.begun && stem.visible) {
        if (!document.querySelector(".stage [data-live]")) return void (frame = requestAnimationFrame(go));
        stem.play();
      }
      if (!first.done && (scrollY > 2 || userMoved.current)) first.done = true;
      if (!first.done) {
        if (!stem.visible || !document.querySelector(".stage [data-live]")) return void (frame = requestAnimationFrame(go));
        if (!first.start) first.start = t + 220;
        else first.start += Math.max(0, elapsed - 40);
        const s = clamp((t - first.start) / 2100);
        const e = 1 - (1 - s) ** 3 * (1 - s * 0.6);
        k.current = 1 - e;
        face(k.current, TURN * ease(clamp((t - first.start) / 2600)));
        seen(0);
        if (t - first.start < 2600) frame = requestAnimationFrame(go);
        else {
          first.done = true;
          look();
        }
        return;
      }

      let moving = false;
      // Stop only our own autoplay. A press on the player takes ownership.
      if (!manual.current && to > 0.02 && stem.snap.playing && !held.current) {
        held.current = true;
        stem.pause();
      }
      const cur = stem.pose;
      const delta = (to - k.current) * (1 - Math.exp(-dt * 9));
      const next = calm || Math.abs(to - k.current) < 0.002 ? to : k.current + Math.max(-0.14, Math.min(0.14, delta));
      if (next !== k.current) {
        k.current = next;
        stem.explode(next, 0);
        fit = stem.pose;
        if (!userMoved.current) stem.pose = cur;
        seen(next);
      }
      if (next !== to) moving = true;
      if (next < 0.035 && !to && held.current) {
        held.current = false;
        if (!manual.current && !stem.snap.playing) stem.play();
      }

      if (!userMoved.current) {
        const shot = shotRef.current;
        const goal = next > 0.98 && shot && shot !== "whole"
          ? detail(first.base, shot)
          : { ...fit, yaw: first.base.yaw + (shot === "whole" ? 0.1 * next : 0), pitch: first.base.pitch };
        goal.yaw += TURN * Math.round((cur.yaw - goal.yaw) / TURN);
        if (calm || close(cur, goal)) {
          if (!close(cur, goal)) {
            stem.pose = goal;
            stem.touch();
          }
        } else {
          // A slow frame must not carry a close-up straight across the cylinder.
          const f = Math.min(
            1 - Math.exp(-dt * 9),
            0.075 / Math.max(0.075, Math.abs(goal.width - cur.width)),
            0.022 / Math.max(0.022, Math.abs(goal.center[1] - cur.center[1])),
          );
          stem.pose = {
            ...cur,
            span: (cur.span ?? 1) + ((goal.span ?? 1) - (cur.span ?? 1)) * f,
            yaw: cur.yaw + Math.max(-0.13, Math.min(0.13, (goal.yaw - cur.yaw) * f)),
            pitch: cur.pitch + (goal.pitch - cur.pitch) * f,
            width: cur.width + (goal.width - cur.width) * f,
            center: [
              cur.center[0] + (goal.center[0] - cur.center[0]) * f,
              cur.center[1] + (goal.center[1] - cur.center[1]) * f,
              cur.center[2] + (goal.center[2] - cur.center[2]) * f,
            ],
          };
          stem.touch();
          moving = true;
        }
      }

      if (moving) frame = requestAnimationFrame(go);
    };
    const look = () => {
      if (frame || document.hidden) return;
      last = performance.now();
      frame = requestAnimationFrame(go);
    };
    wakeRef.current = look;

    const visibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else {
        if (first.start && !first.done) first.start += performance.now() - last;
        look();
      }
    };
    document.addEventListener("visibilitychange", visibility);

    const control = (e: Event) => {
      if ((e.target as Element | null)?.closest(".stage [data-slot='stem-player'], .lead a[href^='#']")) {
        manual.current = true;
        held.current = false;
      }
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "touch" && (e.type !== "pointermove" || Math.abs(e.movementX) <= Math.abs(e.movementY))) return;
      if ((e.target as HTMLElement | null)?.closest(".stage [data-slot='stem-scene']")) userMoved.current = true;
    };
    look();
    addEventListener("scroll", look, { passive: true });
    addEventListener("resize", look);
    addEventListener("click", control, true);
    addEventListener("input", control, true);
    const drag = (e: PointerEvent) => { if (e.pointerType === "touch" && e.buttons) onDown(e); };
    addEventListener("pointermove", drag, { passive: true });
    addEventListener("pointerdown", onDown, { passive: true });
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      wakeRef.current = null;
      cancelAnimationFrame(frame);
      removeEventListener("scroll", look);
      removeEventListener("resize", look);
      removeEventListener("click", control, true);
      removeEventListener("input", control, true);
      removeEventListener("pointermove", drag);
      removeEventListener("pointerdown", onDown);
    };
  }, [stem, version, wanted, seen]);
}
