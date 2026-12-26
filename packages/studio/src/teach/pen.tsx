import { useEffect, useRef, useSyncExternalStore, type PointerEvent, type ReactNode } from "react";
import type { InkBook, Point, Stroke } from "./ink.ts";

export type Tool = "pen" | "rubber";
/** Each ink has a tone for a light and for a dark ground */
export const INKS = [{ name: "Copper", light: "#c4491b", dark: "#ff8a5c" }, { name: "Blue", light: "#1f63c9", dark: "#6aa8ff" }, { name: "Ink", light: "#1c1c1e", dark: "#f1f1f1" }] as const;
const GROUND = { light: "#f6f6f6", dark: "#1b1b1c" };
type Theme = "light" | "dark";

/** Pixels of the screen, and a pen that counts in those of the page. */
function sheet(c: HTMLCanvasElement): { g: CanvasRenderingContext2D; w: number; h: number } | null {
  const [w, h] = [c.clientWidth, c.clientHeight];
  const k = Math.min(devicePixelRatio || 1, 3);
  const [pw, ph] = [Math.round(w * k), Math.round(h * k)];
  if (c.width !== pw || c.height !== ph) [c.width, c.height] = [pw, ph];
  const g = c.getContext("2d");
  if (!g || !w || !h) return null;
  g.setTransform(k, 0, 0, k, 0, 0);
  g.clearRect(0, 0, w, h);
  g.lineCap = g.lineJoin = "round";
  return { g, w, h };
}
/** One stroke, round at the corners, with an edge in the colour of the ground so that it can be seen on metal. */
function trace(g: CanvasRenderingContext2D, s: Stroke, w: number, h: number, theme: Theme) {
  const wide = Math.max(3, h * 0.0052);
  const p = s.points;
  const at = (i: number): [number, number] => [p[i].x * w, p[i].y * h];
  const mid = (i: number): [number, number] => {
    const [a, b] = [at(i), at(i + 1)];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  const last = p.length - 1;
  const part = (i: number) => {
    // From the middle of one piece to the middle of the next, around the point between them
    const [x, y] = at(i);
    g.moveTo(...(i ? mid(i - 1) : at(0)));
    if (i < last) g.quadraticCurveTo(x, y, ...mid(i));
    else g.lineTo(x, y);
  };
  for (const edge of [wide * 0.8, 0]) {
    g.strokeStyle = edge ? GROUND[theme] : INKS[s.ink][theme];
    if (!s.soft) {
      g.lineWidth = wide + edge;
      g.beginPath();
      p.forEach((_, i) => part(i));
      g.stroke();
    } else p.forEach((q, i) => {
      g.lineWidth = wide * (0.45 + 1.1 * q.press) + edge;
      g.beginPath();
      part(i);
      g.stroke();
    });
  }
}

/** The sheet over the scene. The strokes of the step are on one canvas, and the one under the hand is on another. */
export function Ink({ book, page, tool, ink, theme }: { book: InkBook; page: string; /** Null: nobody draws, and the scene below can be used */ tool: Tool | null; ink: number; theme: Theme }): ReactNode {
  const all = useSyncExternalStore(book.subscribe, () => book.strokes(page));
  const kept = useRef<HTMLCanvasElement>(null);
  const live = useRef<HTMLCanvasElement>(null);
  const hand = useRef<{ id: number; stroke: Stroke | null; at: Point } | null>(null);
  const due = useRef(0);
  // Once a stylus has been here, a palm on the glass draws nothing
  const stylus = useRef(false);
  const shown = tool !== null || all.length > 0;
  useEffect(() => {
    const c = kept.current;
    if (!c) return undefined;
    const paint = () => {
      const s = sheet(c);
      if (s) for (const x of all) trace(s.g, x, s.w, s.h, theme);
    };
    paint();
    const o = new ResizeObserver(paint);
    o.observe(c);
    return () => o.disconnect();
  }, [all, theme, shown]);
  // Another step or another tool ends the stroke
  useEffect(() => () => {
    hand.current = null;
    cancelAnimationFrame(due.current);
    due.current = 0;
    if (live.current) sheet(live.current);
  }, [page, tool]);
  if (!shown) return null;
  const draw = () => {
    due.current ||= requestAnimationFrame(() => {
      due.current = 0;
      const s = live.current && sheet(live.current);
      if (s && hand.current?.stroke) trace(s.g, hand.current.stroke, s.w, s.h, theme);
    });
  };
  const place = (e: { clientX: number; clientY: number; pressure: number }, r: DOMRect): Point => ({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, press: e.pressure });
  const rub = (e: PointerEvent, to: Point) => {
    const { width, height } = e.currentTarget.getBoundingClientRect();
    book.erase(page, hand.current!.at, to, e.pointerType === "touch" ? 18 : 10, width, height);
    hand.current!.at = to;
  };
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "pen") stylus.current = true;
    if (hand.current || (e.pointerType === "mouse" && e.button !== 0) || (e.pointerType === "touch" && stylus.current)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const at = place(e, e.currentTarget.getBoundingClientRect());
    // The other end of a stylus is a rubber too
    const rubs = tool === "rubber" || (e.pointerType === "pen" && (e.buttons & 32) > 0);
    hand.current = { id: e.pointerId, at, stroke: rubs ? null : { ink, soft: e.pointerType === "pen", points: [at] } };
    if (rubs) rub(e, at);
    else draw();
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const h = hand.current;
    if (h?.id !== e.pointerId) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (!h.stroke) return rub(e, place(e, r));
    const steps = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const x of steps.length ? steps : [e.nativeEvent]) {
      const [p, was] = [place(x, r), h.stroke.points[h.stroke.points.length - 1]];
      if (Math.hypot((p.x - was.x) * r.width, (p.y - was.y) * r.height) < 1.5) continue;
      // Pressure and shaking are both evened out a little
      h.stroke.points.push({ x: was.x + (p.x - was.x) * 0.75, y: was.y + (p.y - was.y) * 0.75, press: was.press + (p.press - was.press) * 0.4 });
    }
    draw();
  };
  const up = (e: PointerEvent<HTMLCanvasElement>) => {
    const h = hand.current;
    if (h?.id !== e.pointerId) return;
    hand.current = null;
    cancelAnimationFrame(due.current);
    due.current = 0;
    if (h.stroke) book.add(page, h.stroke);
    if (live.current) sheet(live.current);
  };
  return (
    <div className="st-teach-ink" data-on={tool ?? undefined} aria-hidden="true">
      <canvas ref={kept} />
      {tool && <canvas ref={live} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />}
    </div>
  );
}

/** Milliseconds that the tail of the pointer lasts */
const TAIL = 180;
/** A large copper dot in place of the pointer, all over the window. Clicks go through it. */
export function Laser({ theme, calm }: { theme: Theme; calm: boolean }): ReactNode {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    let way: { x: number; y: number; t: number }[] = [];
    let on = false;
    let due = 0;
    const paint = () => {
      due = 0;
      const s = sheet(c);
      const now = performance.now();
      const end = way[way.length - 1];
      way = way.filter((p) => p === end || now - p.t < TAIL);
      if (!s || !on || !end) return;
      const r = Math.max(9, s.h * 0.0125);
      const { g } = s;
      g.strokeStyle = g.fillStyle = INKS[0][theme];
      if (!calm) for (let i = 1; i < way.length; i++) {
        const k = Math.max(0, 1 - (now - way[i].t) / TAIL);
        g.globalAlpha = 0.5 * k;
        g.lineWidth = r * 1.6 * k;
        g.beginPath();
        g.moveTo(way[i - 1].x, way[i - 1].y);
        g.lineTo(way[i].x, way[i].y);
        g.stroke();
      }
      g.globalAlpha = 1;
      g.beginPath();
      g.arc(end.x, end.y, r, 0, 7);
      g.lineWidth = 3;
      g.strokeStyle = GROUND[theme];
      g.stroke();
      g.fill();
      if (way.length > 1 && !calm) due = requestAnimationFrame(paint);
    };
    const wake = () => void (due ||= requestAnimationFrame(paint));
    const move = (e: globalThis.PointerEvent) => {
      on = true;
      if (way.length > 60) way = way.slice(-30);
      way.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      wake();
    };
    const gone = (e: globalThis.PointerEvent) => {
      if (e.type === "pointerup" && e.pointerType !== "touch") return;
      on = false;
      way = [];
      wake();
    };
    const out = document.documentElement;
    addEventListener("pointermove", move);
    addEventListener("pointerdown", move);
    addEventListener("pointerup", gone);
    addEventListener("resize", wake);
    out.addEventListener("pointerleave", gone);
    return () => {
      cancelAnimationFrame(due);
      removeEventListener("pointermove", move);
      removeEventListener("pointerdown", move);
      removeEventListener("pointerup", gone);
      removeEventListener("resize", wake);
      out.removeEventListener("pointerleave", gone);
    };
  }, [theme, calm]);
  return <canvas ref={ref} className="st-laser" aria-hidden="true" />;
}
