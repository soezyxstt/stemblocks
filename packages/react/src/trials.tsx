"use client";
import { fmt, formatTrialParam, MAX_TRIALS, spot, trialCellValue, trialColumns, trialUsesTime, withUnit, type Chart, type Stem, type Trial, type TrialColumn, type TrialDot } from "@stemblocks/core";
import { Button } from "@ui-sdk/react/button";
import { useMemo, type ComponentProps } from "react";
import { said, useBlock, useLive, useSnap } from "./root.tsx";
import { StemTex } from "./words.tsx";

const matchesParams = (trial: Trial, params: Readonly<Record<string, number>>): boolean =>
  Object.keys(trial.params).every((n) => trial.params[n] === params[n]);

function cellText(stem: Stem, trial: Trial, col: TrialColumn): string {
  const v = trialCellValue(trial, col);
  if (col.kind === "param" && col.param) {
    const p = stem.block.doc.params?.[col.param];
    if (p) return formatTrialParam(p, v, stem.locale);
  }
  return withUnit(fmt(v, col.digits, stem.locale), col.unit);
}

/** Saved trials: one button to record a run, a table of rows to compare, and press a row to return. */
export function StemTrials(props: ComponentProps<"div">) {
  const { stem, words } = useBlock();
  const trials = useSnap(stem, () => stem.trials);
  const params = useSnap(stem, (s) => s.params);
  const version = useSnap(stem, (s) => s.version);
  const cols = useMemo(() => trialColumns(stem.block, trials), [stem, version, trials]);
  const full = trials.length >= MAX_TRIALS;
  const usesTime = useMemo(() => trialUsesTime(stem.block), [stem, version]);
  const startRef = useLive<HTMLParagraphElement>(usesTime ? stem : undefined, (el, s) => {
    const hide = s.t > 1e-9;
    if (el.hidden !== hide) el.hidden = hide;
  }, 100);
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
          <div data-slot="stem-trials-wrap">
            <table data-slot="stem-trials-table">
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
              <tbody>
                {trials.map((tr, i) => {
                  const num = i + 1;
                  const now = matchesParams(tr, params);
                  const summary = cols.map((col) => `${said(stem, col.label) || col.key} ${cellText(stem, tr, col)}`).join(", ");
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
                      {cols.map((col) => <td key={col.key}>{cellText(stem, tr, col)}</td>)}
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

/** Numbered dots placed on a parameter-axis plot for saved trials. Hidden while a question waits. */
export function TrialDots({ c, dots, shut }: { c: Chart; dots: readonly TrialDot[]; shut: boolean }) {
  const { stem, words } = useBlock();
  const params = useSnap(stem, (s) => s.params);
  const trials = useSnap(stem, () => stem.trials);
  if (shut || !dots.length) return null;
  const placed: { dot: TrialDot; x: number; y: number; ox: number; oy: number }[] = [];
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
    for (let step = 0; step < 6 && placed.some((q) => Math.hypot(q.x - x, q.y - y) < 16); step++) {
      const a = (step * Math.PI) / 3 - Math.PI / 4;
      x = Math.min(hiX, Math.max(loX, px + Math.cos(a) * 14));
      y = Math.min(hiY, Math.max(loY, py + Math.sin(a) * 14));
    }
    placed.push({ dot, x, y, ox: px, oy: py });
  }
  if (!placed.length) return null;
  const byId = new Map(trials.map((t) => [t.id, t]));
  return (
    <g data-slot="stem-trial-dots">
      {placed.map(({ dot, x, y, ox, oy }) => {
        const tr = byId.get(dot.id);
        const now = tr ? matchesParams(tr, params) : false;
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
