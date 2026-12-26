"use client";
import { alike, askedOf, spread, strands, coveredIn, bandOf, bars, baseOf, edges, fmt, infoOf, isBand, changeOf, decimals, formatTrialParam, plainMaths, rawPick, told, typed, unitNow, unitText, layout, marksOf, markerOf, samplePlot, shownTo, shutIn, sizeOf, spot, stacks, stemOf, stretches, under, wide, windowOf, trialDots, trialTimeCurves, withTrialRange, type Chart, type CPlot, type Param, type Quantity, type Side, type Stem, type TrialCurve, type TrialDot } from "@stemblocks/core";
import { Button } from "@ui-sdk/react/button";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { NumberInput, NumberInputControl } from "@ui-sdk/react/number-input";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";
import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type PointerEvent } from "react";
import { SketchPad } from "./sketch.tsx";
import { StemEquations, usePlotLinks } from "./links.tsx";
import { TrialCurves, TrialDots } from "./trials.tsx";
import { orWait, said, useBlock, useLive, useSnap } from "./root.tsx";
import { light, Maths, Named, StemTex, symbolOf, toned, unlight } from "./words.tsx";
export { StemEquations };

/** A control for every parameter the reader may change, or for the ones named in `only`. */
export function StemControls({ only, ...props }: { only?: readonly string[] } & ComponentProps<"div">) {
  const { stem, words } = useBlock();
  const doc = useSnap(stem, (s) => s.doc);
  const all = Object.entries(doc.params ?? {}).filter(([n, p]) => only ? only.includes(n) : !p.hidden);
  if (!all.length) return null;
  return (
    <div data-slot="stem-controls" role="group" aria-label={words.settings} {...props}>
      {all.map(([n, p]) => <Control key={n} name={n} p={p} />)}
    </div>
  );
}
/** Puts every parameter back where the document has it. */
export function StemReset(props: ComponentProps<typeof Button>) {
  const { stem, words } = useBlock();
  const same = useSnap(stem, (s) => Object.entries(s.doc.params ?? {}).every(([n, p]) => s.params[n] === p.value));
  const all = Object.entries(stem.block.doc.params ?? {});
  return <Button data-kind="reset" disabled={same} onClick={() => stem.set(Object.fromEntries(all.map(([n, p]) => [n, p.value])), 400)} {...props}>{words.reset}</Button>;
}
/** Holds this setting fast, so that the next one can be compared with it, or lets it go. */
export function StemPin(props: ComponentProps<typeof Button>) {
  const { stem, words } = useBlock();
  const on = useSnap(stem, (s) => !!s.pin);
  useSnap(stem, (s) => s.version);
  if (!stem.pins) return null;
  return <Button data-kind="pin" title={on ? words.unpinHint : words.pinHint} onClick={() => (on ? stem.unpin() : stem.pin())} {...props}>{on ? words.unpin : words.pin}</Button>;
}
/** What is pinned, in a line of words. It is the only name that the pale picture has. */
export function StemPinned(props: ComponentProps<"div">) {
  const { stem, words } = useBlock();
  const { pin, params, doc } = useSnap(stem);
  const on = useSnap(stem, () => !!stem.pinned);
  const crowded = useSnap(stem, () => !!stem.pinned?.crowded);
  const many = useSnap(stem, () => stem.ensemble?.of ?? null);
  const own = Object.entries(doc.params ?? {}).filter(([n, p]) => pin && pin.params[n] !== params[n] && !(p.hidden && !p.label));
  const name = pin && (said(stem, pin.label) || own.map(([n, p]) => `${said(stem, p.label) || n} ${valueOf(stem, p, pin.params[n])}`).join(", "));
  return (
    <div data-slot="stem-pinned" role="status" {...props}>
      {on && <p><i aria-hidden="true" />{name ? <span>{words.pinned}: <b>{name}</b>{crowded && <>. {words.crowded}</>}</span> : <span>{words.pinned}. {words.compare}</span>}</p>}
      {many && <p data-runs=""><i aria-hidden="true" /><span>{words.runs}: <b>{said(stem, many.label) || many.runs}</b></span></p>}
    </div>
  );
}
const stepOf = (p: Param) => p.step ?? (p.max! - p.min!) / 100;
const digitsOf = (step: number) => Math.max(0, Math.min(6, -Math.floor(Math.log10(step) + 1e-9)));
/** A value of a parameter as its control writes it. */
function valueOf(stem: Stem, p: Param, v: number): string {
  return formatTrialParam(p, v, stem.locale, stem.env);
}
function Control({ name, p }: { name: string; p: Param }) {
  const { stem } = useBlock();
  useSnap(stem, (s) => s.units);
  const value = useSnap(stem, (s) => s.params[name]);
  const id = useId();
  // A finger that scrolls the page from the slider first moves the knob. The browser then cancels the press, and the value goes back
  const was = useRef(value);
  const label = said(stem, p.label) || name;
  if (p.options) {
    return (
      <div data-slot="stem-control" data-path={`params.${name}`}>
        <span data-slot="stem-control-label" id={id}><Named text={p.label ?? name} /></span>
        <SegmentedControl aria-labelledby={id} value={String(value)} onValueChange={(v) => { if (v === null) return; stem.set({ [name]: +v }); if (stem.shapesStart(name)) { stem.seek(0); stem.play(); } }}>
          <SegmentedControlIndicator />
          {p.options.map((o) => <SegmentedControlItem key={o.value} value={String(o.value)}><Named text={o.label} /></SegmentedControlItem>)}
        </SegmentedControl>
      </div>
    );
  }
  const step = stepOf(p);
  const digits = digitsOf(step);
  const text = (v: number) => valueOf(stem, p, v);
  return (
    <div data-slot="stem-control" data-path={`params.${name}`} onPointerEnter={(e) => e.pointerType === "mouse" && !e.buttons && light(stem, name)} onPointerLeave={() => unlight(stem)}>
      <span data-slot="stem-control-label" id={id}><Named text={p.label ?? name} tex={p.tex} /> {p.tex && <StemTex>{p.tex}</StemTex>}</span>
      {p.control === "slider"
        ? <output data-slot="stem-control-value">{text(value)}</output>
        : <Field name={name} p={p} step={step} digits={digits} label={label} />}
      {p.control !== "field" && <Slider min={p.min} max={p.max} step={step} value={value} format={text} onValueChange={(v: number) => stem.set({ [name]: v })}>
        <SliderControl onPointerDownCapture={() => { was.current = value; }} onPointerCancel={() => scrolled(() => stem.set({ [name]: was.current }))}><SliderTrack><SliderIndicator /><SliderThumb aria-label={label} /></SliderTrack></SliderControl>
      </Slider>}
    </div>
  );
}
/**
 * A finger that scrolls the page may start on a slider, and moves it a little before the browser takes over. That is
 * undone. WebKit also cancels a press that it goes on to count as a tap, and what a tap has set must stay. So the page
 * has to have scrolled.
 */
function scrolled(undo: () => void) {
  const stop = () => removeEventListener("scroll", back, true);
  const back = () => {
    stop();
    undo();
  };
  addEventListener("scroll", back, true);
  setTimeout(stop, 400);
}
/** The value as a field to type in. It takes finer steps than the slider, and stays between the same ends. */
function Field({ name, p, step: steps, digits: few, label }: { name: string; p: Param; step: number; digits: number; label: string }) {
  const { stem } = useBlock();
  const own = useSnap(stem, (s) => s.params[name]);
  useSnap(stem, (s) => s.units);
  // The field works in the unit that the reader chose. What it gives back is in the unit of the document
  const c = changeOf(p, stem.env);
  const there = (v: number) => (c ? +(v * c.k + c.b).toPrecision(12) : v);
  const [value, min, max] = [own, p.min!, p.max!].map(there);
  const step = c ? +(steps * c.k).toPrecision(9) : steps;
  const digits = c ? decimals(step) : few;
  const format = useMemo(() => ({ minimumFractionDigits: digits, maximumFractionDigits: digits + 3, useGrouping: false }), [digits]);
  const unit = p.unit === "1" ? "" : unitText(unitNow(p, stem.env));
  // On the way to 25 a reader types 2. The model waits for a value it may have
  const type = (v: number | null) => {
    if (v === null || v === value) return;
    const to = typed(v, p, stem.env, [own, p.min!, p.max!]);
    if (to >= p.min! && to <= p.max!) stem.set({ [name]: to });
  };
  // A value can be finer than the steps, 623.15 between 600 and 900, and is read whole
  const wide = Math.max(...[min, max].map((v) => v.toFixed(digits).length), ...[there(p.value), value].map((v) => String(+v.toFixed(digits + 3)).length)) + 1;
  return (
    <span data-slot="stem-control-value">
      <NumberInput value={value} min={min} max={max} step={step} locale={stem.locale} format={format} onValueChange={type}>
        <NumberInputControl aria-label={unit ? `${label}, ${unit}` : label} style={{ width: `calc(${wide}ch + 0.75rem)` }} />
      </NumberInput>
      {unit && <span aria-hidden="true">{unit}</span>}
    </span>
  );
}

/** The numbers that matter, live. All of them, or the ones named in `only` by their formula. */
export function StemReadouts({ only, ...props }: { only?: readonly string[] } & ComponentProps<"dl">) {
  const { stem } = useBlock();
  useSnap(stem, (s) => s.version);
  const places = useMemo(() => new Map((stem.block.doc.readouts ?? []).map((x, i) => [String(typeof x === "string" ? x : x.expr), i])), [stem.block]);
  const readouts = stem.block.readouts.filter((r) => !only || only.includes(r.id));
  if (!readouts.length) return null;
  return (
    <dl data-slot="stem-readouts" {...props}>
      {readouts.map((r) => (
        <div key={r.id} data-path={`readouts.${places.get(r.id) ?? -1}`} onPointerEnter={(e) => e.pointerType === "mouse" && light(stem, r.src)} onPointerLeave={() => unlight(stem)}>
          <dt><Named text={r.label} tex={r.tex} /> {r.tex && <StemTex>{r.tex}</StemTex>}</dt>
          <Readout f={r.f} digits={r.digits} unit={r.unit} gap={r.gap} />
        </div>
      ))}
    </dl>
  );
}
function Readout({ f, digits, unit, gap, alone }: { f: (e: Float64Array) => number; digits: number; unit?: string; gap?: Quantity["gap"]; /** Without the difference from a pinned setting */ alone?: boolean }) {
  const { stem, words } = useBlock();
  // Decimals follow the largest value so far, so a number that swings through zero stays still
  const top = useRef(0);
  const text = () => {
    const v = f(stem.env);
    top.current = Math.max(Number.isFinite(v) ? Math.abs(v) : 0, top.current);
    return orWait(stem, words, v, told(v, top.current || !Number.isFinite(v) ? digits : 1, { unit, gap }, stem.env, stem.locale, top.current));
  };
  const ref = useLive<HTMLElement>(stem, (el) => {
    const s = text();
    if (el.textContent !== s) el.textContent = s;
  }, 100);
  return <>{!alone && <Difference f={f} digits={digits} unit={unit} top={top} />}<dd ref={ref} suppressHydrationWarning>{text()}</dd></>;
}
/** How far a value is from the pinned one at the same time. Nothing stands here while nothing is pinned. */
export function Difference({ f, digits, unit, top }: { f: (e: Float64Array) => number; digits: number; /** With it the difference follows the unit that the reader chose */ unit?: string; top: { current: number } }) {
  const { stem } = useBlock();
  const on = useSnap(stem, (s) => !!stem.pinned && !stem.pinned.same(s.params));
  return on ? <Apart f={f} digits={digits} unit={unit} top={top} /> : null;
}
function Apart({ f, digits, unit, top }: { f: (e: Float64Array) => number; digits: number; unit?: string; top: { current: number } }) {
  const { stem, words } = useBlock();
  const text = () => {
    const pin = stem.pinned;
    if (!pin) return "";
    const [v, was] = [f(stem.env), f(pin.at(stem.t))];
    if (!Number.isFinite(v - was)) return "";
    // As many decimals as the value beside it, and nothing left of rounding
    const k = changeOf({ unit, gap: true }, stem.env)?.k ?? 1;
    const most = Math.max(top.current, Math.abs(was)) * k;
    const d = Math.abs(v - was) * k < most * 1e-6 ? 0 : (v - was) * k;
    const s = fmt(Math.abs(d), most ? digits : 1, stem.locale, most);
    return `Δ\u202f${/[1-9]/.test(s) ? (d < 0 ? "−" : "+") : ""}${s}`;
  };
  const ref = useLive<HTMLElement>(stem, (el) => {
    const s = text();
    const at = el.lastChild!;
    if (at.textContent !== s) at.textContent = s;
  }, 100);
  return <dd ref={ref} data-slot="stem-difference" suppressHydrationWarning><span data-slot="stem-said">{words.difference} </span><span suppressHydrationWarning>{text()}</span></dd>;
}

/** The plots of the block. Those that share an x axis stand below each other. */
export function StemPlots({ only, ...props }: { only?: readonly string[] } & ComponentProps<"div">) {
  const { stem } = useBlock();
  const version = useSnap(stem, (s) => s.version);
  // The same lists for as long as the block stays the same: a new list has all its curves worked out again
  const wanted = only?.join();
  const all = useMemo(() => stacks(stem.block.plots.filter((p) => wanted === undefined || wanted.split(",").includes(p.id))), [stem, stem.block, version, wanted]);
  if (!all.length) return null;
  return <div data-slot="stem-plots" {...props}>{all.map((plots) => <PlotStack key={`${plots.map((p) => p.id).join()}${version}`} plots={plots} />)}</div>;
}
const settingsOf = ({ p, e }: Stem["sim"]) => p.params.map((q) => e[q.slot]).join();
/** What the frames of one chart move. */
type Moving = { mark: SVGGElement | null; rule: SVGLineElement | null; past: SVGRectElement | null; vals: (HTMLElement | null)[]; dots: (SVGCircleElement | null)[]; /** The places of the pinned setting */ was: (SVGCircleElement | null)[]; lines: (SVGPathElement | null)[]; points: (SVGGElement | null)[]; singles: (SVGGElement | null)[] };
const still = (): Moving => ({ mark: null, rule: null, past: null, vals: [], dots: [], was: [], lines: [], points: [], singles: [] });

function PlotStack({ plots }: { plots: readonly CPlot[] }) {
  const { stem } = useBlock();
  // The hand on the slider comes first, the curves follow when there is time
  const params = useDeferredValue(useSnap(stem, (s) => s.params));
  const units = useSnap(stem, (s) => s.units);
  // Before the answer the charts keep to themselves what comes
  const ahead = useSnap(stem, () => stem.ahead);
  // The chart that the reader draws in, while time is in the part to draw
  const drawn = useSnap(stem, () => {
    const q = askedOf(stem);
    return q?.guess.kind === "sketch" && plots.includes(q.guess.plot) ? q : null;
  });
  const sketching = !!drawn;
  const end = drawn ? windowOf(stem, plots) : undefined;
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(420);
  const [, again] = useState(0);
  const scratch = useMemo(() => new Float64Array(stem.env.length), [stem, plots]);
  useEffect(() => {
    let next = 0;
    // The height follows the width. In the same frame that would call the observer once more, which a browser reports as an error
    const o = new ResizeObserver(([e]) => {
      cancelAnimationFrame(next);
      next = requestAnimationFrame(() => setW(Math.max(180, Math.round(e.contentRect.width))));
    });
    o.observe(box.current!);
    return () => {
      cancelAnimationFrame(next);
      o.disconnect();
    };
  }, []);
  // The curves depend on settings, and those over a place also on the moment
  const inputs = useRef("");
  const key = () => plots.map((p) => p.deps.map((d) => stem.env[d]).join()).join("|");
  const lively = plots.some((p) => p.lively);
  // A setting comes through `params`, so that the curves can wait for the hand
  const now = lively ? (inputs.current = key()) : "";
  const { curves, made } = useMemo(() => {
    stem.sim.at(stem.t);
    // A setting may still be on its way, so what they were made for is read here
    const made = settingsOf(stem.sim);
    return { made, curves: plots.map((plot) => {
      const c = samplePlot(plot, stem.sim, scratch);
      stem.sim.at(stem.t);
      return c;
    }) };
  }, [plots, stem, scratch, params, now]);
  // The pinned setting has curves of its own, and the axes hold both. At the moment of the pin they are the same ones
  const pin = useSnap(stem, () => stem.pinned);
  const trials = useSnap(stem, () => stem.trials);
  const dots = useMemo(() => plots.map((plot) => trialDots(stem.block, plot, trials)), [stem, plots, trials]);
  const timeCurves = useMemo(() => plots.map((plot) => trialTimeCurves(plot, trials)), [plots, trials]);
  const held = useMemo(() => pin && plots.map((plot, i) => pin.curves(plot, stem.t, settingsOf(pin.sim) === made ? curves[i] : undefined)), [pin, plots, stem, curves, made]);
  const many = useSnap(stem, () => (stem.ensemble?.whole ? stem.ensemble : null));
  const runs = useMemo(() => plots.map((plot) => many?.curves(plot, stem.t) ?? []), [many, plots, stem]);
  const sides = useRef(plots.map(() => new Map<string, Side>()));
  const charts = useMemo(() => layout(plots.map((plot, i) => ({ plot, curves: shownTo(stem, plot, withTrialRange(spread(held ? wide(curves[i], held[i]) : curves[i], runs[i]), plot, dots[i], timeCurves[i]), end), sides: sides.current[i] })), w, { doc: stem.block.doc, locale: stem.locale, env: stem.env }), [plots, units, curves, held, runs, dots, timeCurves, w, ahead, stem, sketching, end]);
  const pales = useMemo(() => held && charts.map((c, i): Chart => ({ ...c, curves: { ...held[i], x: c.curves.x, y: c.curves.y, y2: c.curves.y2 } })), [held, charts]);
  const parts = useRef<Moving[]>(plots.map(still));
  // What each of them says now: only a change is written. A new drawing starts from nothing
  const wrote = useMemo(() => new Map<Element, string>(), [charts]);
  const put = (el: Element | null | undefined, name: string, v: string) => {
    if (!el || wrote.get(el) === v) return;
    wrote.set(el, v);
    if (name) el.setAttribute(name, v);
    else el.textContent = v;
  };
  const read = useRef(-Infinity);
  const root = useLive<HTMLDivElement>(stem, (_, s) => {
    if ((lively && key() !== inputs.current) || (drawn && windowOf(s, plots) !== end)) again((n) => n + 1);
    // Numbers that run are read ten times a second at most. At rest they are exact
    const now = performance.now();
    const fresh = !s.snap.playing || now - read.current >= 100;
    if (fresh) read.current = now;
    charts.forEach((c, k) => {
      const { plot } = c;
      const at = parts.current[k];
      const m = markerOf(plot, s.sim, scratch);
      s.sim.at(s.t);
      const was = pin && !pin.same(s.snap.params) ? pin.marker(plot, s.t) : null;
      at.was.forEach((el, i) => {
        const [px, y] = was ? spot(c, was.xs[i], was.y[i], i) : [NaN, NaN];
        put(el, "transform", `translate(${Number.isFinite(px + y) ? `${px.toFixed(1)} ${y.toFixed(1)}` : "-99 -99"})`);
      });
      const covered = coveredIn(s, plot, c.curves.ys);
      put(at.mark, "visibility", !covered && m && m.xs.some(Number.isFinite) ? "visible" : "hidden");
      if (!m) return;
      const x = c.X(m.x);
      // A chart that has nothing to mark says so with a place that is no number
      if (Number.isFinite(x)) put(at.rule, "transform", c.round ? `translate(${c.round.cx} ${c.round.cy}) rotate(${c.round.turn(m.x).toFixed(1)})` : `translate(${x.toFixed(1)} 0)`);
      m.y.forEach((v, i) => {
        const [px, y] = spot(c, m.xs[i], v, i);
        const ok = Number.isFinite(px + y);
        put(at.dots[i], "transform", `translate(${ok ? px.toFixed(1) : -99} ${ok ? y.toFixed(1) : -99})`);
      });
      if (plot.kind === "time") {
        put(at.past, "width", Math.max(0, x || 0).toFixed(1));
        const { run } = c.curves;
        // A curve that goes back and forth is not cut by a clip but where time is now
        at.lines.forEach((el, i) => {
          if (!el || !roams(plot, i)) return;
          const n = Math.floor(((s.t - run[0]) / (run[run.length - 1] - run[0])) * (run.length - 1) + 1e-6);
          const { d, ends } = traced(c, i);
          const [px, y] = spot(c, m.xs[i], m.y[i], i);
          const on = ends[n] && Number.isFinite(px + y + spot(c, c.curves.xss[i][n], c.curves.ys[i][n], i)[1]);
          put(el, "d", `${d.slice(0, ends[Math.max(0, Math.min(ends.length - 1, n))]) || "M0 0"}${on ? `L${px.toFixed(1)} ${y.toFixed(1)}` : ""}`);
        });
        at.points.forEach((el, i) => put(el, "visibility", shuts(c) && plot.raw.x === undefined && !c.round && c.points[i].x > x + 1 ? "hidden" : "visible"));
        at.singles.forEach((g) => {
          if (!g) return;
          for (const el of g.children) put(el, "data-late", +el.getAttribute("data-at")! > s.t + 1e-9 * run[run.length - 1] ? "true" : "false");
        });
      }
      if (!fresh) return;
      const top = Math.max(Math.abs(c.curves.y[0]), Math.abs(c.curves.y[1]));
      m.y.forEach((v, i) => plot.y[i].mark && put(at.vals[i], "", covered ? "" : told(v, plot.whole && !plot.y[i].unit && Number.isInteger(v) ? 1 : 3, plot.y[i], s.env, s.locale, top)));
    });
  });
  const shuts = (c: Chart) => shutIn(stem, c.plot);
  // Another size or another curve moves the marker, also at rest
  useEffect(() => stem.touch(), [stem, charts]);
  const hold = useCallback((el: HTMLDivElement | null) => {
    box.current = el;
    return root(el);
  }, [root]);
  return (
    <div data-slot="stem-plot-stack" ref={hold}>
      {charts.map((c, k) => <PlotView key={c.plot.id} c={c} pale={pales?.[k]} runs={runs[k]} dots={dots[k]} timeCurves={timeCurves[k]} shut={shuts(c)} at={parts.current[k]} />)}
    </div>
  );
}
/** Over time, with a horizontal value of its own: it need not run to the right. */
const roams = (plot: CPlot, i: number) => plot.kind === "time" && (plot.raw.x !== undefined || !!plot.y[i].x || !!plot.polar);
const paths = new WeakMap<Chart, { d: string; ends: Uint32Array }[]>();
/** The path of a curve, and how much of it there is after each sample. */
function traced(c: Chart, i: number): { d: string; ends: Uint32Array } {
  let all = paths.get(c);
  if (!all) paths.set(c, (all = []));
  if (all[i]) return all[i];
  const ends = new Uint32Array(c.curves.ys[i].length);
  let d = "";
  let n = 0;
  for (const { p, at } of stretches(c, i)) p.forEach(([x, y], k) => {
    while (n < at[k]) ends[n++] = d.length;
    d += `${k ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
  });
  while (n < ends.length) ends[n++] = d.length;
  return (all[i] = { d, ends });
}
/** An area under a curve, or inside it when it has no `base`. */
const areaOf = (c: Chart, i: number, base?: number) => edges(c, i).filter(({ p }) => p.length > 1).map(({ p }) => {
  const [a, b] = [p[0][0].toFixed(1), p[p.length - 1][0].toFixed(1)];
  if (c.round && base !== undefined) return `M${c.round.cx} ${c.round.cy}L${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`;
  return `M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}${base === undefined ? "" : `L${b} ${base.toFixed(1)}L${a} ${base.toFixed(1)}`}Z`;
}).join("");
/** A pinned curve in one path: a line as it is, bars as outlines, dots and the ends of stems as rings. */
const paleOf = (c: Chart, i: number, env: Float64Array): string => {
  const { as } = c.plot.y[i];
  const n1 = (v: number) => v.toFixed(1);
  if (as === "line") return traced(c, i).d;
  if (as === "bars") return bars(c, i, env).map(([x0, y0, x1, y1]) => `M${n1(x0)} ${n1(y0)}H${n1(x1)}V${n1(y1)}H${n1(x0)}Z`).join("");
  return [...c.curves.ys[i]].map((_, n) => {
    const { foot, tip: [x, y] } = stemOf(c, i, n);
    return Number.isFinite(x + y) ? `${as === "stems" ? `M${n1(foot[0])} ${n1(foot[1])}L${n1(x)} ${n1(y)}` : ""}M${n1(x - 3)} ${n1(y)}a3 3 0 1 0 6 0a3 3 0 1 0 -6 0` : "";
  }).join("");
};
const bandPath = (c: Chart, i: number) => bandOf(c, i).map((p) => `M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`).join("");
/** Error bars, residual lines and boxes, each with its moment when the chart runs over time. */
const around = (c: Chart, i: number, env: Float64Array, time: boolean) => marksOf(c, i, env).map((q, k) => {
  const late = time ? c.curves.run[q.n] : undefined;
  if (q.t === "dot") return <circle key={`m${k}`} data-at={late} cx={q.p[0]} cy={q.p[1]} r={q.r} />;
  const d = `M${q.p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}`;
  return q.t === "area" ? <path key={`m${k}`} data-at={late} d={`${d}Z`} data-bar="" fillOpacity={q.alpha / 0.75} /> : <path key={`m${k}`} data-at={late} d={d} data-around={c.plot.y[i].as} strokeWidth={q.w} />;
});
/** The lines and the numbers of a round chart. */
function Round({ round }: { round: NonNullable<Chart["round"]> }) {
  return (
    <>
      <path data-ray="" d={round.rays.map(([x, y]) => `M${round.cx} ${round.cy}L${x.toFixed(1)} ${y.toFixed(1)}`).join("")} />
      {round.rings.map((r) => <circle key={r} cx={round.cx} cy={round.cy} r={r} />)}
      <circle cx={round.cx} cy={round.cy} r={round.R} data-rim="" />
      {round.rim.map((q) => <text key={q.s} x={q.x} y={q.y} textAnchor={q.anchor}>{q.s}</text>)}
    </>
  );
}
function PlotView({ c, pale, runs, dots, timeCurves, shut, at }: { c: Chart; pale?: Chart; runs: readonly Omit<Chart["curves"], "now">[]; dots: readonly TrialDot[]; timeCurves: readonly { id: number; curve: TrialCurve }[]; shut: boolean; at: Moving }) {
  const { stem } = useBlock();
  const { plot, curves, w, h } = c;
  const { root: plotRoot, keyProps, svgOver, svgLeave } = usePlotLinks(stem, plot.id, plot.y.length, !!pale || timeCurves.length > 0);
  // A chart in the window keeps the block going, also where the scene has left it: the run goes on in its curves
  useEffect(() => {
    let on = false;
    const tell = (now: boolean) => {
      if (now !== on) stem.show((on = now));
    };
    const sight = new IntersectionObserver((all) => tell(all[all.length - 1].isIntersecting));
    sight.observe(plotRoot.current!);
    return () => {
      sight.disconnect();
      tell(false);
    };
  }, [stem, plotRoot]);
  const clip = useId();
  const time = plot.kind === "time";
  const env = stem.env;
  // The plot is a control too: pull the marker to go to that moment or that setting
  const own = plot.raw.x !== undefined ? undefined : plot.kind === "param" && plot.raw.now === undefined ? plot.name : plot.kind === "local" ? String(plot.raw.now) : undefined;
  const param = own === undefined ? undefined : stem.block.doc.params?.[own];
  const range = snapParam(param);
  const pulls = (time && plot.raw.x === undefined) || !!param;
  const pull = (e: PointerEvent<SVGSVGElement>) => {
    if (!pulls || (e.type === "pointermove" && !e.buttons)) return;
    if (e.type === "pointerdown") e.currentTarget.setPointerCapture(e.pointerId);
    const box = e.currentTarget.getBoundingClientRect();
    const v = under(c, e.clientX - box.left, e.clientY - box.top, time ? stem.t : stem.snap.params[own!]);
    if (time) {
      stem.pause();
      stem.seek(v);
    } else stem.set({ [own!]: range ? range(v) : v });
  };
  const covered = coveredIn(stem, plot, curves.ys);
  const zero = curves.y[0] < 0 && curves.y[1] > 0;
  const symTex = (n: string) => infoOf(stem.block.doc, n)?.tex;
  const titleRaw = rawPick(plot.raw.title, stem.locale);
  const title = plainMaths(titleRaw, symTex);
  const draw = (i: number) => {
    const s = plot.y[i];
    const size = sizeOf(s.as, s.width?.(env));
    const [xs, ys] = [curves.xss[i], curves.ys[i]];
    if (s.band || covered?.[i]) return null;
    if (s.as === "boxes") return <g ref={(el) => void (at.singles[i] = time ? el : null)} data-single="">{around(c, i, env, time)}</g>;
    if (s.as === "bars") {
      const real = [...ys.keys()].filter((n) => Number.isFinite(ys[n]) && Number.isFinite(xs[n]));
      return <g ref={(el) => void (at.singles[i] = time ? el : null)} data-single="">{bars(c, i, env).map(([x0, y0, x1, y1], n) => <rect key={n} data-at={time ? curves.run[real[n]] : undefined} x={x0} y={y0} width={Math.max(0.5, x1 - x0)} height={y1 - y0} data-bar="" />)}{around(c, i, env, time)}</g>;
    }
    if (s.as !== "line") return (
      <g ref={(el) => void (at.singles[i] = time ? el : null)} data-single="">
        {around(c, i, env, time)}
        {[...ys].map((v, n) => {
          const { foot, tip: [x, y] } = stemOf(c, i, n);
          return Number.isFinite(x + y) && <g key={n} data-at={time ? curves.run[n] : undefined}>{s.as === "stems" && <line x1={foot[0]} x2={x} y1={foot[1]} y2={y} strokeWidth={size} />}{Number.isFinite(spot(c, xs[n], v, i)[1]) && <circle cx={x} cy={y} r={s.as === "stems" ? size + 1.4 : size} />}</g>;
        })}
      </g>
    );
    const { d } = traced(c, i);
    const cut = time && !roams(plot, i) ? `url(#${clip})` : undefined;
    const wide = s.width && { strokeWidth: size };
    return (
      <>
        {s.fill && <path d={areaOf(c, i, baseOf(c, i))} data-fill="" clipPath={cut} />}
        {s.inside && !shut && <path d={areaOf(c, i)} data-fill="" />}
        {time && !shut && <path d={d} data-future="" style={wide} />}
        <path ref={(el) => void (at.lines[i] = el)} d={shut && roams(plot, i) ? "M0 0" : d} data-curve="" data-dash={s.dash || undefined} clipPath={cut} style={wide} />
        {plot.whole && !s.dash && xs.length <= 60 && [...xs].map((x, n) => {
          const p = spot(c, x, ys[n], i);
          return Number.isFinite(p[0] + p[1]) && <circle key={n} cx={p[0]} cy={p[1]} r={2.2} data-point="" />;
        })}
      </>
    );
  };
  /** With two axes the numbers have the colour of their curve, when it is the only one */
  const only = (right: boolean) => {
    const mine = plot.y.filter((s) => s.right === right && !s.band);
    return c.y2 && mine.length === 1 ? { "data-tone": mine[0].tone, "data-own": "", style: toned(stem.block.doc, mine[0].tone) } : {};
  };
  const asked = useSnap(stem, () => askedOf(stem));
  const picture = (
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={title || plot.id} data-pulls={pulls || undefined} data-shut={shut || undefined} onPointerDown={pull} onPointerMove={pull} onPointerOver={svgOver} onPointerLeave={svgLeave}>
        {time && <clipPath id={clip}><rect ref={(el) => void (at.past = el)} x={0} y={0} width={0} height={h} /></clipPath>}
        <g data-slot="stem-plot-grid">
          {c.yt.map((q) => <g key={q.v}><line x1={c.l} x2={c.r} y1={q.at} y2={q.at} data-zero={(zero && q.v === 0) || undefined} /><text x={c.l - 7} y={q.at} dy="0.34em" textAnchor="end" {...only(false)}>{q.s}</text></g>)}
          {c.round && <Round round={c.round} />}
          {c.y2?.ticks.map((q) => <text key={`r${q.v}`} x={c.r + 7} y={q.at} dy="0.34em" {...only(true)}>{q.s}</text>)}
          {c.xt.map((q) => <g key={q.v}>{(plot.log.x || !q.s) && <line x1={q.at} x2={q.at} y1={c.t} y2={c.b} />}<text x={q.at} y={h - 7} textAnchor={q.end ? "end" : "middle"}>{q.s}</text></g>)}
          {(c.small.x.length > 0 || c.small.y.length > 0 || c.y2) && <path data-small="" d={[...c.small.x.map((x) => `M${x.toFixed(1)} ${c.b}v-4`), ...c.small.y.map((y) => `M${c.l} ${y.toFixed(1)}h4`), ...(c.y2?.ticks ?? []).map((q) => `M${c.r} ${q.at.toFixed(1)}h-4`)].join("")} />}
          {c.yName && <text x={0} y={11} {...only(false)}>{c.yName}</text>}
          {c.y2?.name && <text x={w} y={11} textAnchor="end" {...only(true)}>{c.y2.name}</text>}
        </g>
        {plot.y.map((s, i) => isBand(c, i) && !covered?.[i] && !(shut && roams(plot, i)) && (
          <g key={`b${i}`} data-series={i} data-tone={s.tone} style={toned(stem.block.doc, s.tone)}>
            {time && !shut && <path d={bandPath(c, i)} data-band="ahead" />}
            <path d={bandPath(c, i)} data-band="" clipPath={time && !roams(plot, i) ? `url(#${clip})` : undefined} />
          </g>
        ))}
        <TrialCurves c={c} curves={timeCurves} pale={pale} covered={covered} shut={shut} />
        {runs.length > 0 && plot.y.map((s, i) => (
          <g key={`r${i}`} data-runs="" data-series={i} data-tone={s.tone} style={toned(stem.block.doc, s.tone)} clipPath={`url(#${clip})`}><path d={strands(plot, curves, runs, i).map((q) => traced({ ...c, curves: { ...q, x: curves.x, y: curves.y, y2: curves.y2 } }, i).d).join("")} /></g>
        ))}
        {pale && plot.y.map((s, i) => !s.band && s.as !== "boxes" && !(shut && (roams(plot, i) || s.as !== "line")) && !alike(c.curves, pale.curves, i) && (
          <g key={`p${i}`} data-pinned="" data-series={i} data-tone={s.tone} style={toned(stem.block.doc, s.tone)} clipPath={shut ? `url(#${clip})` : undefined}><path d={paleOf(pale, i, env)} data-as={s.as} /></g>
        ))}
        {plot.y.map((s, i) => <g key={i} data-series={i} data-tone={s.tone} style={toned(stem.block.doc, s.tone)}>{draw(i)}</g>)}
        {c.round && <g data-slot="stem-plot-grid" data-over="">{c.round.words.map((q) => <text key={q.s} x={q.x} y={q.y} textAnchor={q.anchor}>{q.s}</text>)}</g>}
        {!covered && c.points.map((q, i) => (
          <g key={q.id} ref={(el) => void (at.points[i] = el)} data-slot="stem-plot-point">
            <circle cx={q.x} cy={q.y} r={3.4} />
            <text x={q.tx} y={q.ty} textAnchor={q.anchor}>{q.s}</text>
          </g>
        ))}
        {pale && <g data-was="">{plot.y.map((s, i) => <circle key={i} data-series={i} ref={(el) => void (at.was[i] = el)} r={3.6} transform="translate(-99 -99)" data-tone={s.tone} style={toned(stem.block.doc, s.tone)} />)}</g>}
        <g ref={(el) => void (at.mark = el)} data-now="">
          {!plot.y.some((s) => s.x) && <line ref={(el) => void (at.rule = el)} {...(c.round ? { x2: c.round.R } : { y1: c.t, y2: c.b })} />}
          {plot.y.map((s, i) => <circle key={i} data-series={i} ref={(el) => void (at.dots[i] = el)} r={s.x ? 6 : 4} data-tone={s.tone} style={toned(stem.block.doc, s.tone)} />)}
        </g>
        <TrialDots c={c} dots={dots} shut={shut} />
      </svg>
  );
  return (
    <div data-slot="stem-plot" data-path={`plots.${plot.id}`} ref={plotRoot}>
      <div data-slot="stem-plot-head">
        {titleRaw && <span data-slot="stem-plot-title"><Maths text={titleRaw} /></span>}
        {plot.y.map((s, i) => {
          if (covered?.[i] && (asked!.guess as { curve: number }).curve !== i) return null;
          const labelRaw = rawPick(s.label, stem.locale);
          const labelPlain = plainMaths(labelRaw, symTex);
          return (
            <span key={i} data-slot="stem-plot-key" data-tone={s.tone} style={toned(stem.block.doc, s.tone)} {...keyProps(i)}>
              <i aria-hidden="true" data-dash={s.dash || undefined} data-as={s.band ? "band" : s.as === "line" ? undefined : s.as} />
              {s.label && (!s.tex || s.named) && !(plot.y.length === 1 && labelPlain === title) && <Maths text={labelRaw} />} {(s.tex || !s.label) && <StemTex title={labelPlain}>{symbolOf(stem, s.src, s.tex)}</StemTex>} {s.mark && <b ref={(el) => void (at.vals[i] = el)} />}
            </span>
          );
        })}
      </div>
      {asked?.guess.kind === "sketch" && asked.guess.plot === plot ? <SketchPad c={c} asked={asked} curve={asked.guess.curve}>{picture}</SketchPad> : picture}
      {c.xName && <span data-slot="stem-plot-x"><Maths text={c.xNameRaw ?? c.xName} /></span>}
    </div>
  );
}
const snapParam = (p?: Param) => (p?.step ? (v: number) => Math.round((v - (p.min ?? 0)) / p.step!) * p.step! + (p.min ?? 0) : null);
