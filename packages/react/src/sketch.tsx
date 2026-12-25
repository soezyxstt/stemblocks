"use client";
import { bend, fmt, knotsOf, lift, lineIn, STEPS, stroke, valueAt, valueOf, withUnit, type Asked, type Chart, type Drawn } from "@stemblocks/core";
import { useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { said, useBlock } from "./root.tsx";

const path = (p: readonly (readonly [number, number])[]) => (p.length ? `M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}` : "");

/** Lets the reader draw in the blank part of a chart. Afterwards the line stays under the real curve. */
export function SketchPad({ c, asked, curve, children }: { c: Chart; asked: Asked; curve: number; children: ReactNode }) {
  const { stem, words } = useBlock();
  const { span, waits } = asked;
  const drawn = asked.shown as Drawn | null;
  const [x0, x1] = [c.X(span.from), c.X(span.to)];
  const last = useRef<[number, number] | null>(null);
  const knots = useRef<(HTMLSpanElement | null)[]>([]);
  const s = c.plot.y[curve];
  const spots = knotsOf(span);
  const time = c.plot.kind === "time";
  const along = time ? words.time : said(stem, c.plot.raw.xLabel) || c.plot.name;
  const top = Math.max(...c.curves.y.map(Math.abs));
  const spell = (v: number, unit = s.unit) => withUnit(fmt(v, 3, stem.locale, top), unit);
  /** The newest drawing, also between two renders */
  const now = () => stem.snap.draft as Drawn | null;
  const at = (e: { clientX: number; clientY: number }, el: Element): [number, number] => {
    const b = el.getBoundingClientRect();
    const share = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width));
    return [span.from + (span.to - span.from) * share, valueAt(c, curve, c.t + e.clientY - b.top)];
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    last.current = at(e, e.currentTarget);
    stem.draw(stroke(now(), span, last.current, last.current));
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!last.current) return;
    const p = at(e, e.currentTarget);
    stem.draw(stroke(now(), span, last.current, p));
    last.current = p;
  };
  const up = () => {
    if (last.current && now()) stem.draw(lift(now()!, span));
    last.current = null;
  };
  const end = drawn ? drawn.sketch[drawn.sketch.length - 1] : ([span.from, span.start] as const);
  const [lo, hi] = [valueAt(c, curve, c.b), valueAt(c, curve, c.t)];
  /** Where a point stands. One that is not drawn yet waits at the height of the last that is */
  const height = (k: number) => {
    const t = span.from + ((span.to - span.from) * spots[k]) / STEPS;
    const v = drawn ? valueOf(drawn, t) : end[1];
    return { t, v: Number.isFinite(v) ? v : valueAt(c, curve, (c.t + c.b) / 2) };
  };
  const key = (e: KeyboardEvent, k: number) => {
    const side = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    const rise = { ArrowUp: 1, ArrowDown: -1, PageUp: 4, PageDown: -4, Enter: 0, " ": 0 }[e.key];
    if (e.altKey || e.ctrlKey || e.metaKey || (!side && rise === undefined)) return;
    e.preventDefault();
    e.stopPropagation();
    if (side) return knots.current[k + side]?.focus();
    // In pixels, so that a step is as long on a log axis
    const y = lineIn(c, curve, { sketch: [[0, height(k).v]] })[0][1] - (rise! * (c.b - c.t)) / (e.shiftKey ? 100 : 20);
    stem.draw(bend(now(), span, k, rise ? valueAt(c, curve, y) : height(k).v));
  };
  return (
    <div data-slot="stem-sketch" data-waits={waits || undefined} data-whole={(!time && !waits) || undefined}>
      <svg width={c.w} height={c.h} viewBox={`0 0 ${c.w} ${c.h}`} aria-hidden="true">
        {waits && <rect x={x0} y={c.t} width={x1 - x0} height={c.b - c.t} data-blank="" />}
        {drawn && <path d={path(lineIn(c, curve, drawn))} data-drawn="" />}
      </svg>
      {children}
      {waits && (
        <div data-slot="stem-sketch-zone" data-all={!time || undefined} role="group" aria-label={`${words.drawHere}. ${words.drawHow}`} style={{ left: x0, top: c.t, width: x1 - x0, height: c.b - c.t }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          {!drawn && <span aria-hidden="true">{words.drawHere}</span>}
          {spots.map((n, k) => {
            const { t, v } = height(k);
            const [[x, y]] = lineIn(c, curve, { sketch: [[t, v]] });
            return (
              <span key={n} ref={(el) => void (knots.current[k] = el)} data-slot="stem-sketch-point" role="slider" tabIndex={0} aria-orientation="vertical" aria-label={`${words.point} ${k + 1} ${words.of} ${spots.length}. ${words.drawKeys}`} aria-valuemin={lo} aria-valuemax={hi} aria-valuenow={v}
                aria-valuetext={`${spell(v)}, ${along} ${withUnit(fmt(t, 3, stem.locale), time ? (stem.block.doc.time?.unit ?? "s") : c.plot.xUnit)}`} style={{ left: x - x0, top: y - c.t }} onKeyDown={(e) => key(e, k)} />
            );
          })}
        </div>
      )}
      {!waits && drawn && <span data-slot="stem-said">{words.yours.replace("{from}", spell(drawn.sketch[0][1])).replace("{to}", spell(end[1]))}</span>}
    </div>
  );
}
