"use client";
import { fmt, infoOf, markerOf, samplePlot, ticks, ticksAcross, unitText, withUnit, type CPlot, type Param } from "@stemblocks/core";
import { Button } from "@ui-sdk/react/button";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { NumberInput, NumberInputControl } from "@ui-sdk/react/number-input";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type PointerEvent } from "react";
import { inLocale, said, useBlock, useLive, useSnap } from "./root.tsx";
import { light, Rich, StemTex, symbolOf, unlight } from "./words.tsx";

/** A control for every parameter the reader may change, or for the ones named in `only`. */
export function StemControls({ only, ...props }: { only?: readonly string[] } & ComponentProps<"div">) {
  const { stem, words } = useBlock();
  const doc = useSnap(stem, (s) => s.doc);
  const all = Object.entries(doc.params ?? {}).filter(([n, p]) => !p.hidden && (!only || only.includes(n)));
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
function Control({ name, p }: { name: string; p: Param }) {
  const { stem } = useBlock();
  const value = useSnap(stem, (s) => s.params[name]);
  const id = useId();
  const label = said(stem, p.label) || name;
  if (p.options) {
    return (
      <div data-slot="stem-control">
        <span data-slot="stem-control-label" id={id}>{label}</span>
        <SegmentedControl aria-labelledby={id} value={String(value)} onValueChange={(v) => { if (v === null) return; stem.set({ [name]: +v }); if (stem.shapesStart(name)) { stem.seek(0); stem.play(); } }}>
          <SegmentedControlIndicator />
          {p.options.map((o) => <SegmentedControlItem key={o.value} value={String(o.value)}>{said(stem, o.label)}</SegmentedControlItem>)}
        </SegmentedControl>
      </div>
    );
  }
  const step = p.step ?? (p.max! - p.min!) / 100;
  const digits = Math.max(0, Math.min(6, -Math.floor(Math.log10(step) + 1e-9)));
  const text = (v: number) => withUnit(new Intl.NumberFormat(stem.locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v), p.unit);
  return (
    <div data-slot="stem-control" onPointerEnter={(e) => e.pointerType === "mouse" && !e.buttons && light(stem, name)} onPointerLeave={() => unlight(stem)}>
      <span data-slot="stem-control-label" id={id}>{label} {p.tex && <StemTex>{p.tex}</StemTex>}</span>
      {p.control === "slider"
        ? <output data-slot="stem-control-value">{text(value)}</output>
        : <Field name={name} p={p} step={step} digits={digits} label={label} />}
      {p.control !== "field" && <Slider min={p.min} max={p.max} step={step} value={value} format={text} onValueChange={(v: number) => stem.set({ [name]: v })}>
        <SliderControl><SliderTrack><SliderIndicator /><SliderThumb aria-label={label} /></SliderTrack></SliderControl>
      </Slider>}
    </div>
  );
}
/** The value as a field to type in. It takes finer steps than the slider, and stays between the same ends. */
function Field({ name, p, step, digits, label }: { name: string; p: Param; step: number; digits: number; label: string }) {
  const { stem } = useBlock();
  const value = useSnap(stem, (s) => s.params[name]);
  const format = useMemo(() => ({ minimumFractionDigits: digits, maximumFractionDigits: digits + 3, useGrouping: false }), [digits]);
  const unit = withUnit("", p.unit).trim();
  // On the way to 25 a reader types 2. The model waits for a value it may have
  const type = (v: number | null) => v !== null && v >= p.min! && v <= p.max! && stem.set({ [name]: v });
  const wide = Math.max(...[p.min!, p.max!].map((v) => v.toFixed(digits).length)) + 1;
  return (
    <span data-slot="stem-control-value">
      <NumberInput value={value} min={p.min} max={p.max} step={step} locale={stem.locale} format={format} onValueChange={type}>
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
  const readouts = stem.block.readouts.filter((r) => !only || only.includes(r.id));
  if (!readouts.length) return null;
  return (
    <dl data-slot="stem-readouts" {...props}>
      {readouts.map((r) => (
        <div key={r.id} onPointerEnter={(e) => e.pointerType === "mouse" && light(stem, r.src)} onPointerLeave={() => unlight(stem)}>
          <dt>{said(stem, r.label)} {r.tex && <StemTex>{r.tex}</StemTex>}</dt>
          <Readout f={r.f} digits={r.digits} unit={r.unit} />
        </div>
      ))}
    </dl>
  );
}
function Readout({ f, digits, unit }: { f: (e: Float64Array) => number; digits: number; unit?: string }) {
  const { stem } = useBlock();
  // Decimals follow the largest value so far, so a number that swings through zero stays still
  const top = useRef(0);
  const text = () => {
    const v = f(stem.env);
    top.current = Math.max(Number.isFinite(v) ? Math.abs(v) : 0, top.current);
    return withUnit(fmt(v, top.current || !Number.isFinite(v) ? digits : 1, stem.locale, top.current), unit);
  };
  const ref = useLive<HTMLElement>(stem, (el) => {
    const s = text();
    if (el.textContent !== s) el.textContent = s;
  }, 100);
  return <dd ref={ref} suppressHydrationWarning>{text()}</dd>;
}

/** The equations. Point at a symbol to see its value and where it is in the scene. */
export function StemEquations({ only, ...props }: { only?: readonly string[] } & ComponentProps<"div">) {
  const { stem } = useBlock();
  useSnap(stem, (s) => s.version);
  const equations = stem.block.equations.filter((q) => !only || only.includes(q.id));
  const [hot, setHot] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const over = (e: PointerEvent) => {
    const el = (e.target as Element).closest?.("[data-stem-ref]");
    const name = el?.getAttribute("data-stem-ref") ?? null;
    if (name === hot) return;
    setHot(name);
    if (name) light(stem, name);
    else unlight(stem);
  };
  useEffect(() => {
    box.current?.querySelectorAll("[data-stem-ref]").forEach((el) => el.toggleAttribute("data-hot", el.getAttribute("data-stem-ref") === hot));
  }, [hot]);
  if (!equations.length) return null;
  const info = hot ? infoOf(stem.block.doc, hot) : undefined;
  return (
    <div data-slot="stem-equations" ref={box} onPointerOver={over} onPointerDown={over} onPointerLeave={() => { setHot(null); unlight(stem); }} {...props}>
      {equations.map((q) => (
        <div key={q.id} data-slot="stem-equation">
          <StemTex>{q.raw.tex}</StemTex>
          {q.raw.about && <p><Rich parts={inLocale(q.words, stem.locale)} /></p>}
        </div>
      ))}
      <p data-slot="stem-symbol" data-empty={!hot || undefined}>
        {hot && <><StemTex>{symbolOf(stem, hot)}</StemTex> = <Named name={hot} unit={info?.unit} /> {said(stem, info?.label)}</>}
      </p>
    </div>
  );
}
function Named({ name, unit }: { name: string; unit?: string }) {
  const { stem } = useBlock();
  return <Readout f={() => stem.sim.get(name)} digits={3} unit={unit} />;
}

/** The plots of the block. */
export function StemPlots({ only, ...props }: { only?: readonly string[] } & ComponentProps<"div">) {
  const { stem } = useBlock();
  const version = useSnap(stem, (s) => s.version);
  const plots = stem.block.plots.filter((p) => !only || only.includes(p.id));
  if (!plots.length) return null;
  return <div data-slot="stem-plots" {...props}>{plots.map((p) => <PlotView key={`${p.id}${version}`} plot={p} />)}</div>;
}
const PAD = { l: 44, r: 10, t: 8, b: 24 };
function PlotView({ plot }: { plot: CPlot }) {
  const { stem } = useBlock();
  // The hand on the slider comes first, the curves follow when there is time
  const params = useDeferredValue(useSnap(stem, (s) => s.params));
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(420);
  const [, again] = useState(0);
  const clip = useId();
  const scratch = useMemo(() => new Float64Array(stem.env.length), [stem, plot]);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setW(Math.max(180, Math.round(e.contentRect.width))));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  // The curves depend on settings, and those over a place also on the moment
  const inputs = useRef("");
  const key = () => plot.deps.map((d) => stem.env[d]).join();
  const curves = useMemo(() => {
    stem.sim.at(stem.t);
    inputs.current = key();
    const c = samplePlot(plot, stem.sim, scratch);
    stem.sim.at(stem.t);
    return c;
  }, [plot, stem, scratch, params, inputs.current]);
  const height = plot.raw.equal ? Math.min(300, (w - PAD.l - PAD.r) * ((curves.y[1] - curves.y[0]) / (curves.x[1] - curves.x[0])) + PAD.t + PAD.b) : plot.high;
  const X = (v: number) => PAD.l + ((v - curves.x[0]) / (curves.x[1] - curves.x[0])) * (w - PAD.l - PAD.r);
  const Y = (v: number) => height - PAD.b - ((v - curves.y[0]) / (curves.y[1] - curves.y[0])) * (height - PAD.t - PAD.b);
  const paths = useMemo(() => curves.ys.map((ys, k) => {
    const xs = curves.xss[k];
    let d = "";
    let open = false;
    for (let i = 0; i < ys.length; i++) {
      const ok = Number.isFinite(ys[i]) && Number.isFinite(xs[i]);
      if (ok) d += `${open ? "L" : "M"}${X(xs[i]).toFixed(1)} ${Y(ys[i]).toFixed(1)}`;
      open = ok;
    }
    return d;
  }), [curves, w, height]);
  // What a frame may move, and what each of them says now: only a change is written
  const vals = useRef<(HTMLElement | null)[]>([]);
  const dots = useRef<(SVGCircleElement | null)[]>([]);
  const [mark, rule, past] = [useRef<SVGGElement>(null), useRef<SVGLineElement>(null), useRef<SVGRectElement>(null)];
  const wrote = useRef(new Map<Element, string>());
  const put = (el: Element | null | undefined, name: string, v: string) => {
    if (!el || wrote.current.get(el) === v) return;
    wrote.current.set(el, v);
    if (name) el.setAttribute(name, v);
    else el.textContent = v;
  };
  const read = useRef(-Infinity);
  const root = useLive<SVGSVGElement>(stem, (_, s) => {
    if (plot.kind === "local" ? key() !== inputs.current : false) again((n) => n + 1);
    const m = markerOf(plot, s.sim, scratch);
    s.sim.at(s.t);
    put(mark.current, "visibility", m && m.xs.some(Number.isFinite) ? "visible" : "hidden");
    if (!m) return;
    const x = X(m.x);
    put(rule.current, "transform", `translate(${x.toFixed(1)} 0)`);
    m.y.forEach((v, i) => {
      const y = Y(v);
      put(dots.current[i], "transform", `translate(${Number.isFinite(y) ? X(m.xs[i]).toFixed(1) : -99} ${Number.isFinite(y) ? y.toFixed(1) : -99})`);
    });
    put(past.current, "width", Math.max(0, x).toFixed(1));
    // Numbers that run are read ten times a second at most. At rest they are exact
    const now = performance.now();
    if (s.snap.playing && now - read.current < 100) return;
    read.current = now;
    const top = Math.max(Math.abs(curves.y[0]), Math.abs(curves.y[1]));
    m.y.forEach((v, i) => plot.y[i].mark && put(vals.current[i], "", withUnit(fmt(v, plot.whole && !plot.y[i].unit && Number.isInteger(v) ? 1 : 3, s.locale, top), plot.y[i].unit)));
  });
  // Another size or another curve moves the marker, also at rest
  useEffect(() => stem.touch(), [stem, paths]);
  // The plot is a control too: pull the marker to go to that moment or that setting
  const own = plot.raw.x !== undefined ? undefined : plot.kind === "param" && plot.raw.now === undefined ? plot.name : plot.kind === "local" ? String(plot.raw.now) : undefined;
  const param = own === undefined ? undefined : stem.block.doc.params?.[own];
  const range = snapParam(param);
  const pulls = (plot.kind === "time" && plot.raw.x === undefined) || !!param;
  const pull = (e: PointerEvent<SVGSVGElement>) => {
    if (!pulls || (e.type === "pointermove" && !e.buttons)) return;
    if (e.type === "pointerdown") e.currentTarget.setPointerCapture(e.pointerId);
    const r = e.currentTarget.getBoundingClientRect();
    const v = curves.x[0] + ((e.clientX - r.left - PAD.l) / (w - PAD.l - PAD.r)) * (curves.x[1] - curves.x[0]);
    if (plot.kind === "time") {
      stem.pause();
      stem.seek(v);
    } else stem.set({ [own!]: range ? range(v) : v });
  };
  const [xt, yt] = [ticksAcross(curves.x[0], curves.x[1], w), ticks(curves.y[0], curves.y[1], 3)];
  const zero = curves.y[0] < 0 && curves.y[1] > 0;
  const num = (v: number, all: number[]) => {
    const step = Math.abs((all[1] ?? 1) - (all[0] ?? 0)) || 1;
    return Math.abs(v) >= 1e5 || (v && Math.abs(v) < 1e-3) ? fmt(v, 2, stem.locale) : v.toLocaleString(stem.locale, { maximumFractionDigits: Math.max(0, Math.min(6, 1 - Math.floor(Math.log10(step)))) }).replace("-", "−");
  };
  const title = said(stem, plot.raw.title);
  const xName = said(stem, plot.raw.xLabel) || said(stem, infoOf(stem.block.doc, plot.raw.x === undefined ? plot.name : String(plot.raw.x))?.label);
  return (
    <div data-slot="stem-plot" ref={box}>
      <div data-slot="stem-plot-head">
        {title && <span data-slot="stem-plot-title">{title}</span>}
        {plot.y.map((s, i) => (
          <span key={i} data-slot="stem-plot-key" data-tone={s.tone}>
            <i aria-hidden="true" data-dash={s.dash || undefined} />
            {s.label && (!s.tex || s.named) && !(plot.y.length === 1 && said(stem, s.label) === title) && said(stem, s.label)} {(s.tex || !s.label) && <StemTex title={said(stem, s.label)}>{symbolOf(stem, s.src, s.tex)}</StemTex>} <b ref={(el) => void (vals.current[i] = el)} />
          </span>
        ))}
      </div>
      <svg ref={root} width={w} height={height} viewBox={`0 0 ${w} ${height}`} role="img" aria-label={title || plot.id} data-pulls={pulls || undefined} onPointerDown={pull} onPointerMove={pull}>
        {plot.kind === "time" && <clipPath id={clip}><rect ref={past} x={0} y={0} width={0} height={height} /></clipPath>}
        <g data-slot="stem-plot-grid">
          {yt.map((v) => <g key={v}><line x1={PAD.l} x2={w - PAD.r} y1={Y(v)} y2={Y(v)} data-zero={(zero && v === 0) || undefined} /><text x={PAD.l - 7} y={Y(v)} dy="0.34em" textAnchor="end">{num(v, yt)}</text></g>)}
          {xt.map((v) => <text key={v} x={X(v)} y={height - 7} textAnchor={X(v) > w - PAD.r - 12 ? "end" : "middle"}>{num(v, xt)}</text>)}
        </g>
        {plot.y.map((s, i) => (
          <g key={i} data-tone={s.tone}>
            {s.fill && <path d={`${paths[i]}L${X(curves.xs.at(-1)!).toFixed(1)} ${Y(Math.max(0, curves.y[0])).toFixed(1)}L${X(curves.xs[0]).toFixed(1)} ${Y(Math.max(0, curves.y[0])).toFixed(1)}Z`} data-fill="" clipPath={plot.kind === "time" ? `url(#${clip})` : undefined} />}
            {s.inside && <path d={paths[i]} data-fill="" />}
            {plot.kind === "time" && <path d={paths[i]} data-future="" />}
            <path d={paths[i]} data-curve="" data-dash={s.dash || undefined} clipPath={plot.kind === "time" ? `url(#${clip})` : undefined} />
            {plot.whole && !s.dash && curves.xs.length <= 60 && [...curves.xs].map((x, k) => <circle key={x} cx={X(x)} cy={Y(curves.ys[i][k])} r={2.2} data-point="" />)}
          </g>
        ))}
        {curves.points.map((q) => Number.isFinite(q.x + q.y) && (
          <g key={q.id} data-slot="stem-plot-point" transform={`translate(${X(q.x).toFixed(1)} ${Y(q.y).toFixed(1)})`}>
            <circle r={3.4} />
            <text x={q.side === "left" ? -8 : q.side === "right" ? 8 : 0} y={q.side === "top" ? -8 : q.side === "bottom" ? 17 : 4.5} textAnchor={q.side === "left" ? "end" : q.side === "right" ? "start" : "middle"}>{said(stem, q.label)}</text>
          </g>
        ))}
        <g ref={mark} data-now="">
          {!plot.y.some((s) => s.x) && <line ref={rule} y1={PAD.t} y2={height - PAD.b} />}
          {plot.y.map((s, i) => <circle key={i} ref={(el) => void (dots.current[i] = el)} r={s.x ? 6 : 4} data-tone={s.tone} />)}
        </g>
      </svg>
      {(xName || plot.xUnit) && <span data-slot="stem-plot-x">{xName}{plot.xUnit && plot.xUnit !== "1" ? ` (${unitText(plot.xUnit)})` : ""}</span>}
    </div>
  );
}
const snapParam = (p?: Param) => (p?.step ? (v: number) => Math.round((v - (p.min ?? 0)) / p.step!) * p.step! + (p.min ?? 0) : null);
