"use client";
import { bars, edges, fmt, infoOf, inside, layout, markerOf, open, samplePlot, seen, sizeOf, stacks, stretches, withUnit, type Chart, type CPlot, type Param, type Side } from "@stemblocks/core";
import { Button } from "@ui-sdk/react/button";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { NumberInput, NumberInputControl } from "@ui-sdk/react/number-input";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";
import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type PointerEvent } from "react";
import { inLocale, said, useBlock, useLive, useSnap } from "./root.tsx";
import { light, Rich, StemTex, symbolOf, toned, unlight } from "./words.tsx";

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

/** The plots of the block. Those that share an x axis stand below each other. */
export function StemPlots({ only, ...props }: { only?: readonly string[] } & ComponentProps<"div">) {
  const { stem } = useBlock();
  const version = useSnap(stem, (s) => s.version);
  const plots = stem.block.plots.filter((p) => !only || only.includes(p.id));
  if (!plots.length) return null;
  return <div data-slot="stem-plots" {...props}>{stacks(plots).map((all) => <PlotStack key={`${all.map((p) => p.id).join()}${version}`} plots={all} />)}</div>;
}
/** What the frames of one chart move. */
type Moving = { mark: SVGGElement | null; rule: SVGLineElement | null; past: SVGRectElement | null; vals: (HTMLElement | null)[]; dots: (SVGCircleElement | null)[]; lines: (SVGPathElement | null)[]; points: (SVGGElement | null)[]; singles: (SVGGElement | null)[] };
const still = (): Moving => ({ mark: null, rule: null, past: null, vals: [], dots: [], lines: [], points: [], singles: [] });

function PlotStack({ plots }: { plots: readonly CPlot[] }) {
  const { stem } = useBlock();
  // The hand on the slider comes first, the curves follow when there is time
  const params = useDeferredValue(useSnap(stem, (s) => s.params));
  // Before the answer the charts keep to themselves what comes
  const ahead = useSnap(stem, () => stem.ahead);
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(420);
  const [, again] = useState(0);
  const scratch = useMemo(() => new Float64Array(stem.env.length), [stem, plots]);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setW(Math.max(180, Math.round(e.contentRect.width))));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  // The curves depend on settings, and those over a place also on the moment
  const inputs = useRef("");
  const key = () => plots.map((p) => p.deps.map((d) => stem.env[d]).join()).join("|");
  const lively = plots.some((p) => p.kind === "local");
  const curves = useMemo(() => {
    stem.sim.at(stem.t);
    inputs.current = key();
    return plots.map((plot) => {
      const c = samplePlot(plot, stem.sim, scratch);
      stem.sim.at(stem.t);
      return c;
    });
  }, [plots, stem, scratch, params, inputs.current]);
  const sides = useRef(plots.map(() => new Map<string, Side>()));
  const charts = useMemo(() => layout(plots.map((plot, i) => ({ plot, curves: ahead && plot.kind === "time" && !plot.raw.future ? open(plot, curves[i]) : curves[i], sides: sides.current[i] })), w, { doc: stem.block.doc, locale: stem.locale }), [plots, curves, w, ahead, stem]);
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
    if (lively && key() !== inputs.current) again((n) => n + 1);
    // Numbers that run are read ten times a second at most. At rest they are exact
    const now = performance.now();
    const fresh = !s.snap.playing || now - read.current >= 100;
    if (fresh) read.current = now;
    charts.forEach((c, k) => {
      const { plot } = c;
      const at = parts.current[k];
      const m = markerOf(plot, s.sim, scratch);
      s.sim.at(s.t);
      put(at.mark, "visibility", m && m.xs.some(Number.isFinite) ? "visible" : "hidden");
      if (!m) return;
      const x = c.X(m.x);
      put(at.rule, "transform", `translate(${x.toFixed(1)} 0)`);
      m.y.forEach((v, i) => {
        const [px, y] = [c.X(m.xs[i]), seen(c, v)];
        const ok = Number.isFinite(px + y);
        put(at.dots[i], "transform", `translate(${ok ? px.toFixed(1) : -99} ${ok ? y.toFixed(1) : -99})`);
      });
      if (plot.kind === "time") {
        put(at.past, "width", Math.max(0, x).toFixed(1));
        const { run } = c.curves;
        // A curve that goes back and forth is not cut by a clip but where time is now
        at.lines.forEach((el, i) => {
          if (!el || !roams(plot, i)) return;
          const n = Math.floor(((s.t - run[0]) / (run[run.length - 1] - run[0])) * (run.length - 1) + 1e-6);
          const { d, ends } = traced(c, i);
          const [px, y] = [c.X(m.xs[i]), seen(c, m.y[i])];
          const on = ends[n] && Number.isFinite(px + y + seen(c, c.curves.ys[i][n]));
          put(el, "d", `${d.slice(0, ends[Math.max(0, Math.min(ends.length - 1, n))]) || "M0 0"}${on ? `L${px.toFixed(1)} ${y.toFixed(1)}` : ""}`);
        });
        at.points.forEach((el, i) => put(el, "visibility", shuts(c) && plot.raw.x === undefined && c.points[i].x > x + 1 ? "hidden" : "visible"));
        at.singles.forEach((g) => {
          if (!g) return;
          for (const el of g.children) put(el, "data-late", +el.getAttribute("data-at")! > s.t + 1e-9 * run[run.length - 1] ? "true" : "false");
        });
      }
      if (!fresh) return;
      const top = Math.max(Math.abs(c.curves.y[0]), Math.abs(c.curves.y[1]));
      m.y.forEach((v, i) => plot.y[i].mark && put(at.vals[i], "", withUnit(fmt(v, plot.whole && !plot.y[i].unit && Number.isInteger(v) ? 1 : 3, s.locale, top), plot.y[i].unit)));
    });
  });
  const shuts = (c: Chart) => ahead && c.plot.kind === "time" && !c.plot.raw.future;
  // Another size or another curve moves the marker, also at rest
  useEffect(() => stem.touch(), [stem, charts]);
  const hold = useCallback((el: HTMLDivElement | null) => {
    box.current = el;
    return root(el);
  }, [root]);
  return (
    <div data-slot="stem-plot-stack" ref={hold}>
      {charts.map((c, k) => <PlotView key={c.plot.id} c={c} shut={shuts(c)} at={parts.current[k]} />)}
    </div>
  );
}
/** Over time, with a horizontal value of its own: it need not run to the right. */
const roams = (plot: CPlot, i: number) => plot.kind === "time" && (plot.raw.x !== undefined || !!plot.y[i].x);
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
  return `M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}${base === undefined ? "" : `L${b} ${base.toFixed(1)}L${a} ${base.toFixed(1)}`}Z`;
}).join("");
function PlotView({ c, shut, at }: { c: Chart; shut: boolean; at: Moving }) {
  const { stem } = useBlock();
  const { plot, curves, w, h } = c;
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
    const v = c.xAt(e.clientX - e.currentTarget.getBoundingClientRect().left);
    if (time) {
      stem.pause();
      stem.seek(v);
    } else stem.set({ [own!]: range ? range(v) : v });
  };
  const zero = curves.y[0] < 0 && curves.y[1] > 0;
  const title = said(stem, plot.raw.title);
  const draw = (i: number) => {
    const s = plot.y[i];
    const size = sizeOf(s.as, s.width?.(env));
    const [xs, ys] = [curves.xss[i], curves.ys[i]];
    if (s.as === "bars") {
      const real = [...ys.keys()].filter((n) => Number.isFinite(ys[n]) && Number.isFinite(xs[n]));
      return <g ref={(el) => void (at.singles[i] = time ? el : null)} data-single="">{bars(c, i, env).map(([x0, y0, x1, y1], n) => <rect key={n} data-at={time ? curves.run[real[n]] : undefined} x={x0} y={y0} width={Math.max(0.5, x1 - x0)} height={y1 - y0} data-bar="" />)}</g>;
    }
    if (s.as !== "line") return (
      <g ref={(el) => void (at.singles[i] = time ? el : null)} data-single="">
        {[...ys].map((v, n) => {
          const [x, y] = [c.X(xs[n]), inside(c, v)];
          return Number.isFinite(x + y) && <g key={n} data-at={time ? curves.run[n] : undefined}>{s.as === "stems" && <line x1={x} x2={x} y1={c.base} y2={y} strokeWidth={size} />}{Number.isFinite(seen(c, v)) && <circle cx={x} cy={y} r={s.as === "stems" ? size + 1.4 : size} />}</g>;
        })}
      </g>
    );
    const { d } = traced(c, i);
    const cut = time && !roams(plot, i) ? `url(#${clip})` : undefined;
    const wide = s.width && { strokeWidth: size };
    return (
      <>
        {s.fill && <path d={areaOf(c, i, c.base)} data-fill="" clipPath={cut} />}
        {s.inside && !shut && <path d={areaOf(c, i)} data-fill="" />}
        {time && !shut && <path d={d} data-future="" style={wide} />}
        <path ref={(el) => void (at.lines[i] = el)} d={shut && roams(plot, i) ? "M0 0" : d} data-curve="" data-dash={s.dash || undefined} clipPath={cut} style={wide} />
        {plot.whole && !s.dash && xs.length <= 60 && [...xs].map((x, n) => Number.isFinite(seen(c, ys[n])) && <circle key={n} cx={c.X(x)} cy={seen(c, ys[n])} r={2.2} data-point="" />)}
      </>
    );
  };
  return (
    <div data-slot="stem-plot">
      <div data-slot="stem-plot-head">
        {title && <span data-slot="stem-plot-title">{title}</span>}
        {plot.y.map((s, i) => (
          <span key={i} data-slot="stem-plot-key" data-tone={s.tone} style={toned(stem.block.doc, s.tone)}>
            <i aria-hidden="true" data-dash={s.dash || undefined} data-as={s.as === "line" ? undefined : s.as} />
            {s.label && (!s.tex || s.named) && !(plot.y.length === 1 && said(stem, s.label) === title) && said(stem, s.label)} {(s.tex || !s.label) && <StemTex title={said(stem, s.label)}>{symbolOf(stem, s.src, s.tex)}</StemTex>} <b ref={(el) => void (at.vals[i] = el)} />
          </span>
        ))}
      </div>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={title || plot.id} data-pulls={pulls || undefined} data-shut={shut || undefined} onPointerDown={pull} onPointerMove={pull}>
        {time && <clipPath id={clip}><rect ref={(el) => void (at.past = el)} x={0} y={0} width={0} height={h} /></clipPath>}
        <g data-slot="stem-plot-grid">
          {c.yt.map((q) => <g key={q.v}><line x1={c.l} x2={c.r} y1={q.at} y2={q.at} data-zero={(zero && q.v === 0) || undefined} /><text x={c.l - 7} y={q.at} dy="0.34em" textAnchor="end">{q.s}</text></g>)}
          {c.xt.map((q) => <g key={q.v}>{(plot.log.x || !q.s) && <line x1={q.at} x2={q.at} y1={c.t} y2={c.b} />}<text x={q.at} y={h - 7} textAnchor={q.end ? "end" : "middle"}>{q.s}</text></g>)}
          {(c.small.x.length > 0 || c.small.y.length > 0) && <path data-small="" d={[...c.small.x.map((x) => `M${x.toFixed(1)} ${c.b}v-4`), ...c.small.y.map((y) => `M${c.l} ${y.toFixed(1)}h4`)].join("")} />}
          {c.yName && <text x={0} y={11}>{c.yName}</text>}
        </g>
        {plot.y.map((s, i) => <g key={i} data-tone={s.tone} style={toned(stem.block.doc, s.tone)}>{draw(i)}</g>)}
        {c.points.map((q, i) => (
          <g key={q.id} ref={(el) => void (at.points[i] = el)} data-slot="stem-plot-point">
            <circle cx={q.x} cy={q.y} r={3.4} />
            <text x={q.tx} y={q.ty} textAnchor={q.anchor}>{q.s}</text>
          </g>
        ))}
        <g ref={(el) => void (at.mark = el)} data-now="">
          {!plot.y.some((s) => s.x) && <line ref={(el) => void (at.rule = el)} y1={c.t} y2={c.b} />}
          {plot.y.map((s, i) => <circle key={i} ref={(el) => void (at.dots[i] = el)} r={s.x ? 6 : 4} data-tone={s.tone} style={toned(stem.block.doc, s.tone)} />)}
        </g>
      </svg>
      {c.xName && <span data-slot="stem-plot-x">{c.xName}</span>}
    </div>
  );
}
const snapParam = (p?: Param) => (p?.step ? (v: number) => Math.round((v - (p.min ?? 0)) / p.step!) * p.step! + (p.min ?? 0) : null);
