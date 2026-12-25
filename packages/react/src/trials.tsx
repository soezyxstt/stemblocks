"use client";
import { formatTrialCell, MAX_TRIALS, spot, stretches, trialCurveAlike, trialLayout, trialUsesTime, type Chart, type Stem, type Trial, type TrialCurve, type TrialDot } from "@stemblocks/core";
import { Button } from "@ui-sdk/react/button";
import { useMemo, type ComponentProps } from "react";
import { said, useBlock, useLive, useSnap } from "./root.tsx";
import { StemTex, toned } from "./words.tsx";

const matchesParams = (trial: Trial, params: Readonly<Record<string, number>>): boolean =>
  Object.keys(trial.params).every((n) => trial.params[n] === params[n]);

/** True only when both parameter settings AND model moment match the saved trial. */
const matchesTrial = (trial: Trial, params: Readonly<Record<string, number>>, t: number, duration: number): boolean =>
  matchesParams(trial, params) && (!duration || Math.abs(t - trial.t) <= Math.max(1e-4, duration * 1e-3));

/** Saved trials: one button to record a run, a table of rows to compare, and press a row to return. */
export function StemTrials(props: ComponentProps<"div">) {
  const { stem, words } = useBlock();
  const trials = useSnap(stem, () => stem.trials);
  const params = useSnap(stem, (s) => s.params);
  const version = useSnap(stem, (s) => s.version);
  // The rows keep the units of the document, and are written in those the reader chose
  useSnap(stem, (s) => s.units);
  const { columns: cols, same } = useMemo(() => trialLayout(stem.block, trials), [stem, version, trials]);
  const full = trials.length >= MAX_TRIALS;
  const usesTime = useMemo(() => trialUsesTime(stem.block), [stem, version]);
  const startRef = useLive<HTMLParagraphElement>(usesTime ? stem : undefined, (el, s) => {
    const hide = s.t > 1e-9;
    if (el.hidden !== hide) el.hidden = hide;
  }, 100);
  // Keep active-row highlight synced with BOTH settings and live moment t without React re-renders
  const bodyRef = useLive<HTMLTableSectionElement>(trials.length ? stem : undefined, (el, s) => {
    const p = s.snap.params;
    const t = s.t;
    const dur = s.duration;
    const rows = el.children;
    for (let i = 0; i < trials.length && i < rows.length; i++) {
      const row = rows[i];
      const now = matchesTrial(trials[i], p, t, dur);
      const was = row.hasAttribute("data-now");
      if (was !== now) {
        if (now) row.setAttribute("data-now", "");
        else row.removeAttribute("data-now");
        const btn = row.querySelector('[data-slot="stem-trial-go"]');
        if (btn) {
          if (now) btn.setAttribute("aria-current", "true");
          else btn.removeAttribute("aria-current");
        }
      }
    }
  }, 50);
  const cell = (tr: Trial, col: (typeof cols)[number]) => formatTrialCell(stem.block, tr, col, stem.locale, stem.env);
  return (
    <div data-slot="stem-trials" {...props}>
      <div data-slot="stem-trials-bar">
        <Button data-kind="save" disabled={full} onClick={() => stem.saveTrial()}>{words.saveTrial}</Button>
        {trials.length > 0 && (
          <>
            <span data-slot="stem-trials-count" aria-live="polite">{trials.length} / {MAX_TRIALS}</span>
            <Button data-kind="clear" onClick={() => stem.clearTrials()}>{words.clearTrials}</Button>
          </>
        )}
      </div>
      {usesTime && <p ref={startRef} data-slot="stem-trials-start" hidden={stem.t > 1e-9} suppressHydrationWarning>{words.trialsAtStart}</p>}
      {trials.length === 0 ? (
        <p data-slot="stem-trials-empty">{words.trialsEmpty}</p>
      ) : (
        <>
          {same.length > 0 && (
            <p data-slot="stem-trials-same">
              <span>{words.trialsSame}: </span>
              {same.map((col, i) => (
                <span key={col.key}>
                  {i > 0 && ", "}
                  {said(stem, col.label) || col.key} <b>{cell(trials[0], col)}</b>
                </span>
              ))}
            </p>
          )}
          <div data-slot="stem-trials-wrap">
            <table data-slot="stem-trials-table" data-many={cols.length >= 4 || undefined}>
              <thead>
                <tr>
                  <th scope="col" data-num="">#</th>
                  {cols.map((col) => (
                    <th key={col.key} scope="col">
                      <span>{said(stem, col.label) || col.key}</span>
                      {col.tex && <StemTex>{col.tex}</StemTex>}
                    </th>
                  ))}
                  <th scope="col" data-act=""><span data-slot="stem-said">{words.removeTrial}</span></th>
                </tr>
              </thead>
              <tbody ref={bodyRef}>
                {trials.map((tr, i) => {
                  const num = i + 1;
                  const now = matchesTrial(tr, params, stem.t, stem.duration);
                  const summary = cols.map((col) => `${said(stem, col.label) || col.key} ${cell(tr, col)}`).join(", ");
                  return (
                    <tr key={tr.id} data-now={now || undefined} onClick={() => stem.applyTrial(tr.id)}>
                      <th scope="row" data-num="">
                        <button
                          type="button"
                          data-slot="stem-trial-go"
                          aria-current={now ? "true" : undefined}
                          aria-label={`${words.goToTrial} ${num}: ${summary}`}
                          onClick={(e) => { e.stopPropagation(); stem.applyTrial(tr.id); }}
                        >
                          {num}
                        </button>
                      </th>
                      {cols.map((col) => (
                        <td key={col.key}>
                          <span data-slot="stem-trial-key" aria-hidden="true">{col.tex ? <StemTex>{col.tex}</StemTex> : (said(stem, col.label) || col.key)}</span>
                          <span>{cell(tr, col)}</span>
                        </td>
                      ))}
                      <td data-act="">
                        <button
                          type="button"
                          data-slot="stem-trial-del"
                          aria-label={`${words.removeTrial} ${num}`}
                          title={`${words.removeTrial} ${num}`}
                          onClick={(e) => { e.stopPropagation(); stem.removeTrial(tr.id); }}
                        >
                          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 2.5 9.5 9.5M9.5 2.5 2.5 9.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {full && <p data-slot="stem-trials-note" role="status">{words.trialsFull}</p>}
        </>
      )}
    </div>
  );
}

/** Pale curves on a time-axis plot for saved trials with other settings. Zero per-frame work. */
export function TrialCurves({ c, curves, pale, covered, shut }: {
  c: Chart;
  curves: readonly { id: number; curve: TrialCurve }[];
  pale?: Chart;
  covered?: readonly boolean[] | null;
  shut: boolean;
}) {
  const { stem } = useBlock();
  const paths = useMemo(() => {
    if (shut || !curves.length) return [];
    const out: { key: string; series: number; tone: string; d: string }[] = [];
    for (const { id, curve } of curves) {
      const view: Chart = { ...c, curves: { ...c.curves, xss: curve.xss as Float64Array[], ys: curve.ys as Float64Array[] } };
      c.plot.y.forEach((s, i) => {
        if (s.band || s.as !== "line" || covered?.[i]) return;
        if (trialCurveAlike(c.curves, curve, i)) return;
        if (pale && trialCurveAlike(pale.curves, curve, i)) return;
        let d = "";
        for (const { p } of stretches(view, i)) {
          p.forEach(([x, y], k) => { d += `${k ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`; });
        }
        if (d) out.push({ key: `${id}-${i}`, series: i, tone: s.tone, d });
      });
    }
    return out;
  }, [c, curves, pale, covered, shut]);
  if (!paths.length) return null;
  return (
    <g data-slot="stem-trial-curves" aria-hidden="true">
      {paths.map((p) => (
        <path key={p.key} d={p.d} data-series={p.series} data-tone={p.tone} style={toned(stem.block.doc, p.tone)} />
      ))}
    </g>
  );
}

/** Numbered dots placed on a parameter-axis plot for saved trials. Hidden while a question waits. */
export function TrialDots({ c, dots, shut }: { c: Chart; dots: readonly TrialDot[]; shut: boolean }) {
  const { stem, words } = useBlock();
  const params = useSnap(stem, (s) => s.params);
  const trials = useSnap(stem, () => stem.trials);
  const byId = useMemo(() => new Map(trials.map((t) => [t.id, t])), [trials]);
  const placed = useMemo(() => {
    if (shut || !dots.length) return [];
    const out: { dot: TrialDot; x: number; y: number; ox: number; oy: number }[] = [];
    const loX = c.l + 9;
    const hiX = c.r - 9;
    const loY = c.t + 9;
    const hiY = c.b - 9;
    for (const dot of dots) {
      const [px, py] = spot(c, dot.x, dot.y, dot.series);
      if (!Number.isFinite(px + py) || px < c.l - 6 || px > c.r + 6 || py < c.t - 6 || py > c.b + 6) continue;
      let x = Math.min(hiX, Math.max(loX, px));
      let y = Math.min(hiY, Math.max(loY, py));
      // Gentle separation when two trials land on almost the same pixel
      for (let step = 0; step < 6 && out.some((q) => Math.hypot(q.x - x, q.y - y) < 16); step++) {
        const a = (step * Math.PI) / 3 - Math.PI / 4;
        x = Math.min(hiX, Math.max(loX, px + Math.cos(a) * 14));
        y = Math.min(hiY, Math.max(loY, py + Math.sin(a) * 14));
      }
      out.push({ dot, x, y, ox: px, oy: py });
    }
    return out;
  }, [c, dots, shut]);
  const dotsRef = useLive<SVGGElement>(placed.length ? stem : undefined, (el, s) => {
    const p = s.snap.params;
    const t = s.t;
    const dur = s.duration;
    const kids = el.children;
    for (let i = 0; i < placed.length && i < kids.length; i++) {
      const tr = byId.get(placed[i].dot.id);
      const now = tr ? matchesTrial(tr, p, t, dur) : false;
      const g = kids[i];
      if (g.hasAttribute("data-now") !== now) {
        if (now) g.setAttribute("data-now", "");
        else g.removeAttribute("data-now");
      }
    }
  }, 50);
  if (!placed.length) return null;
  return (
    <g ref={dotsRef} data-slot="stem-trial-dots">
      {placed.map(({ dot, x, y, ox, oy }) => {
        const tr = byId.get(dot.id);
        const now = tr ? matchesTrial(tr, params, stem.t, stem.duration) : false;
        const shifted = Math.hypot(x - ox, y - oy) > 2;
        return (
          <g
            key={dot.id}
            data-slot="stem-trial-dot"
            data-now={now || undefined}
            role="button"
            tabIndex={0}
            aria-label={`${words.goToTrial} ${dot.num}`}
            onPointerDown={(e) => { e.stopPropagation(); stem.applyTrial(dot.id); }}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); stem.applyTrial(dot.id); } }}
          >
            {shifted && <line x1={ox.toFixed(1)} y1={oy.toFixed(1)} x2={x.toFixed(1)} y2={y.toFixed(1)} data-stem-trial-stem="" />}
            <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
              <circle r={8.5} />
              <text y="0.34em" textAnchor="middle">{dot.num}</text>
            </g>
          </g>
        );
      })}
    </g>
  );
}
