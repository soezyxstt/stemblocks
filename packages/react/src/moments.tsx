"use client";
import { momentsOf, stepMoment, type Moment, type Stem } from "@stemblocks/core";
import { Button } from "@ui-sdk/react/button";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Icon } from "./icons.tsx";
import { near, said, useBlock, useLive, useSnap } from "./root.tsx";
import { namesIn } from "./strip.ts";

/** Whether `t` is currently on this mark or inside its slow-motion window. */
const isNow = (m: Moment, t: number, duration: number) =>
  (m.slow && t >= m.slow.from && t <= m.slow.to) || Math.abs(t - m.t) <= Math.max(duration * 0.014, 1e-4);

/**
 * Moments for the current settings, computed only once the player enters view on the client.
 * Keeps SSR hydration identical and never forces a lazy off-screen block to solve early.
 */
function useMoments(ready: boolean): { list: readonly Moment[]; duration: number; asking: boolean; ahead: boolean } {
  const { stem } = useBlock();
  const version = useSnap(stem, (s) => s.version);
  const params = useSnap(stem, (s) => s.params);
  const asking = useSnap(stem, () => !!stem.asking);
  const ahead = useSnap(stem, () => stem.ahead);
  return useMemo(() => {
    void version;
    void params;
    if (!ready) return { list: [], duration: 0, asking, ahead };
    const duration = stem.duration;
    return { list: duration && !asking ? momentsOf(stem.sim) : [], duration, asking, ahead };
  }, [stem, ready, version, params, asking, ahead]);
}

/** Keyboard handler on the player bar and slider: [ and ] (or Shift+Arrow) step between moments. */
export function onMomentKey(e: KeyboardEvent, stem: Stem): void {
  if (e.altKey || e.ctrlKey || e.metaKey) return;
  const dir = e.key === "]" || (e.shiftKey && e.key === "ArrowRight") ? 1 : e.key === "[" || (e.shiftKey && e.key === "ArrowLeft") ? -1 : 0;
  if (!dir) return;
  if (stem.stepMoment(dir)) e.preventDefault();
}

/** Small graduation ticks along the time track, aligned with the thumb centre. */
export function MomentMarks() {
  const { stem } = useBlock();
  const [ready, setReady] = useState(false);
  const { list, duration, ahead } = useMoments(ready);
  const ref = useLive<HTMLDivElement>(stem, (el, s) => {
    if (!ready) {
      setReady(true);
      return;
    }
    const dur = s.duration;
    for (let i = 0; i < el.children.length; i++) {
      const m = list[i];
      if (!m) continue;
      const mark = el.children[i] as HTMLElement;
      mark.hidden = ahead && m.t > s.t + 1e-9;
      mark.toggleAttribute("data-now", isNow(m, s.t, dur));
    }
  }, 50);
  const empty = !list.length || !(duration > 0);
  return (
    <div ref={ref} data-slot="stem-marks" aria-hidden="true">
      {!empty && list.map((m, i) => (
        <span
          key={`${m.kind}-${m.index}-${i}`}
          data-slot="stem-mark"
          data-slow={m.slow ? "" : undefined}
          style={{ "--at": m.t / duration } as CSSProperties}
          hidden={ahead && m.t > stem.t + 1e-9}
        />
      ))}
    </div>
  );
}

/** Quiet live note beside the speed button whenever play slows down on its own. */
export function SlowNote() {
  const { stem, words } = useBlock();
  useSnap(stem, (s) => s.version);
  const last = useRef("");
  const ref = useLive<HTMLSpanElement>(stem, (el, s) => {
    const { factor, moment } = s.slow();
    const on = !!moment && factor < 0.99;
    el.toggleAttribute("data-on", on);
    if (!on) return;
    const eff = +(s.snap.speed * factor).toPrecision(2);
    const text = `${words.slow} ${eff}×`;
    if (text !== last.current) {
      last.current = text;
      el.textContent = text;
    }
  }, 50);
  if (!stem.hasSlow) return null;
  return <span ref={ref} data-slot="stem-slow" aria-live="off" suppressHydrationWarning>{`${words.slow} 0.2×`}</span>;
}

/** Highlights the matching tick on the slider track while pointing at a moment name. */
function hotMark(el: HTMLElement, index: number) {
  const player = el.closest('[data-slot="stem-player"]');
  if (!player) return;
  const marks = player.querySelectorAll('[data-slot="stem-mark"]');
  marks.forEach((m, i) => m.toggleAttribute("data-hot", i === index));
}

/** Previous/next moment steppers and clickable moment names, right under the time bar. */
export function MomentBar() {
  const { stem, words } = useBlock();
  const [inView, setInView] = useState(false);
  const [ready, setReady] = useState(false);
  const { list, duration, ahead } = useMoments(ready);
  const host = useRef<HTMLDivElement>(null);
  const prevBtn = useRef<HTMLButtonElement>(null);
  const nextBtn = useRef<HTMLButtonElement>(null);
  const strip = useRef<HTMLDivElement>(null);

  // Observe the always-visible player bar so visibility works even while MomentBar is hidden.
  useEffect(() => {
    const parent = host.current?.parentElement;
    if (!parent) return undefined;
    if (stem.started) {
      setReady(true);
      setInView(true);
    }
    return near(parent, (on) => {
      setInView(on);
      if (on) setReady(true);
    });
  }, [stem]);

  // A render sets `hidden` by the time alone, and at the end of a run no frame follows that puts it right
  const settle = useRef<(() => void) | undefined>(undefined);
  useLayoutEffect(() => settle.current?.());
  useLayoutEffect(() => {
    if (!inView || !list.length) return undefined;
    let last = -Infinity;
    // Names stand there whole or not at all: how long each is, and which ones the line shows now
    let widths: number[] = [];
    let gap = 0;
    let shows: [number, number] | undefined;
    const measure = () => {
      const line = strip.current;
      if (!line || host.current?.hidden) return;
      const items = [...line.children] as HTMLElement[];
      line.removeAttribute("data-long");
      for (const x of items) x.hidden = false;
      gap = parseFloat(getComputedStyle(line).columnGap) || 0;
      widths = items.map((x) => x.getBoundingClientRect().width);
    };
    const sync = () => {
      const el = host.current;
      if (!el) return;
      const dur = stem.duration;
      const shown = ahead ? list.filter((m) => m.t <= stem.t + 1e-9) : list;
      el.hidden = !shown.length || !(dur > 0);
      if (prevBtn.current) prevBtn.current.disabled = !stepMoment(shown, stem.t, -1, dur);
      if (nextBtn.current) nextBtn.current.disabled = !stepMoment(shown, stem.t, 1, dur);
      const line = strip.current;
      if (!line) return;
      if (!el.hidden && !widths.some((w) => w > 0)) measure();
      const items = line.children;
      const held = [...items].findIndex((x) => x.matches(":focus-visible"));
      const past = shown.reduce((k, m, i) => (m.t <= stem.t + 1e-9 ? i : k), 0);
      const room = line.clientWidth;
      shows = namesIn(widths.slice(0, shown.length), gap, room, held < 0 ? past : held, shows);
      line.toggleAttribute("data-long", widths[shows[0]] > room);
      for (let i = 0; i < items.length; i++) {
        const m = list[i];
        if (!m) continue;
        const btn = items[i] as HTMLElement;
        btn.hidden = i < shows[0] || i >= shows[1];
        btn.toggleAttribute("data-now", isNow(m, stem.t, dur));
      }
    };
    const again = () => {
      widths = [];
      sync();
    };
    sync();
    settle.current = sync;
    const size = new ResizeObserver(again);
    if (strip.current) size.observe(strip.current);
    let gone = false;
    void document.fonts?.ready.then(() => gone || again());
    const off = stem.onFrame(() => {
      const now = performance.now();
      if (now - last < 50) return;
      last = now;
      sync();
    });
    return () => {
      gone = true;
      settle.current = undefined;
      off();
      size.disconnect();
    };
  }, [stem, inView, list, ahead]);

  const empty = !list.length || !(duration > 0);
  const visible = empty ? [] : ahead ? list.filter((m) => m.t <= stem.t + 1e-9) : list;
  const hasPrev = !empty && !!stepMoment(visible, stem.t, -1, duration);
  const hasNext = !empty && !!stepMoment(visible, stem.t, 1, duration);

  return (
    <div ref={host} data-slot="stem-moments" role="group" aria-label={words.moments} hidden={!visible.length} onKeyDown={(e) => onMomentKey(e, stem)}>
      {!empty && (
        <>
          <div data-slot="stem-moment-steps">
            <Button ref={prevBtn} data-kind="step" aria-label={words.prevMoment} disabled={!hasPrev} onClick={() => stem.stepMoment(-1)}>
              <Icon name="prev" />
            </Button>
            <Button ref={nextBtn} data-kind="step" aria-label={words.nextMoment} disabled={!hasNext} onClick={() => stem.stepMoment(1)}>
              <Icon name="next" />
            </Button>
          </div>
          <div ref={strip} data-slot="stem-moment-list">
            {list.map((m, i) => (
              <button
                key={`${m.kind}-${m.index}-${i}`}
                type="button"
                data-slot="stem-moment"
                hidden={ahead && m.t > stem.t + 1e-9}
                onPointerEnter={(e) => e.pointerType === "mouse" && hotMark(e.currentTarget, i)}
                onPointerLeave={(e) => hotMark(e.currentTarget, -1)}
                onFocus={(e) => hotMark(e.currentTarget, i)}
                onBlur={(e) => hotMark(e.currentTarget, -1)}
                onClick={() => { stem.pause(); stem.seek(m.t); }}
              >
                {said(stem, m.label)}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
