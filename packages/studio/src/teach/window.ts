import { useCallback, useEffect, useRef, useState } from "react";
import type { Host } from "../host/host.ts";

type Keyboard = { lock?(keys: string[]): Promise<void>; unlock?(): void };
/** The whole screen, by the host or by the browser. It follows a person who leaves it in another way. */
export function useFullscreen(host: Host): { on: boolean; set(on: boolean): void; /** Gives back what teaching has taken */ leave(): void } {
  const [on, setOn] = useState(() => !host.fullscreen && !!document.fullscreenElement);
  const now = useRef(on);
  now.current = on;
  const own = useRef(false);
  useEffect(() => {
    if (!host.fullscreen) {
      const change = () => setOn(!!document.fullscreenElement);
      document.addEventListener("fullscreenchange", change);
      return () => document.removeEventListener("fullscreenchange", change);
    }
    // The window of an app does not tell. A window that is lower than the screen is not on all of it
    let late: ReturnType<typeof setTimeout> | undefined;
    const size = () => {
      clearTimeout(late);
      late = setTimeout(() => now.current && innerHeight < window.screen.height - 2 && setOn(false), 600);
    };
    addEventListener("resize", size);
    return () => {
      clearTimeout(late);
      removeEventListener("resize", size);
    };
  }, [host]);
  const set = useCallback((to: boolean) => {
    own.current = to;
    const go = async () => {
      if (host.fullscreen) {
        await host.fullscreen(to);
        setOn(to);
        return;
      }
      const { keyboard } = navigator as { keyboard?: Keyboard };
      if (!to) {
        keyboard?.unlock?.();
        if (document.fullscreenElement) await document.exitFullscreen();
        return;
      }
      // The whole page and not only this part of it, since windows and lists stand beside it
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.();
      // Escape then comes here first, and can close what is open
      await keyboard?.lock?.(["Escape"]);
    };
    // Where it is not allowed the window stays as it is
    go().catch(() => {});
  }, [host]);
  const leave = useCallback(() => {
    if (own.current && now.current) set(false);
  }, [set]);
  return { on, set, leave };
}

/** Keeps the screen on, where the browser can. */
export function useWake(): void {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let off = false;
    const take = async () => {
      if (document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
      try {
        const l = await navigator.wakeLock.request("screen");
        if (off) void l.release();
        else lock = l;
      } catch {
        // A computer that saves its battery may refuse
      }
    };
    void take();
    // A tab that goes to the back loses it
    document.addEventListener("visibilitychange", take);
    return () => {
      off = true;
      document.removeEventListener("visibilitychange", take);
      void lock?.release().catch(() => {});
    };
  }, []);
}
