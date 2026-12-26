import { StemControls, StemEquations, StemKeys, StemLegend, StemMeasure, StemMini, StemPinned, StemPlayer, StemPlots, StemReadouts, StemRoot, StemStage, StemStory, StemViews, useSnap, useStem } from "@stemblocks/react";
import type { Stem, StemDoc } from "@stemblocks/core";
import { Component, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { hiddenUi } from "../model/simple.ts";
import { scalePlots } from "./scale.ts";
import { keyParams } from "./steps.ts";

/** "auto": as the step wants it. true and false: as the teacher wants it, until the next step */
export type Turn = "auto" | boolean;
type Props = { doc: StemDoc; step: number; theme: "light" | "dark"; controls: Turn; plots: Turn; legend: boolean; /** What is open now, for the keys that turn it around */ shown: RefObject<{ controls: boolean; plots: boolean }>; player: HTMLElement | null; views: HTMLElement | null; onStem: (s: Stem | null) => void; children: ReactNode };
const WORDS = { skip: "Show the answer" };

/** One running model with the words of its step. It goes away as a whole, so there is never a second one. */
export function Live({ onBroken, ...p }: Props & { onBroken: () => void }): ReactNode {
  return (
    <Guard onBroken={onBroken}>
      <StemRoot doc={p.doc} strings={WORDS} fallback={() => <Broken tell={onBroken} />}><Body {...p} /></StemRoot>
    </Guard>
  );
}
function Broken({ tell }: { tell: () => void }) {
  useEffect(tell, [tell]);
  return null;
}
class Guard extends Component<{ onBroken: () => void; children: ReactNode }, { bad: boolean }> {
  override state = { bad: false };
  static getDerivedStateFromError() {
    return { bad: true };
  }
  override componentDidCatch() {
    this.props.onBroken();
  }
  override render() {
    return this.state.bad ? null : this.props.children;
  }
}

function Body({ step, theme, controls, plots, legend, shown, player, views, onStem, children }: Props) {
  const stem = useStem();
  const beat = stem.beats[step]?.id ?? null;
  useLayoutEffect(() => {
    if (beat !== null) stem.goto(beat);
  }, [stem, beat]);
  useEffect(() => {
    onStem(stem);
    return () => onStem(null);
  }, [stem, onStem]);
  const doc = useSnap(stem, (s) => s.doc);
  // What the author has switched off stays away, whatever a step or a key asks for
  const off = useMemo(() => hiddenUi(doc), [doc]);
  const waits = useSnap(stem, () => !!stem.asking);
  const part = useSnap(stem, (s) => s.selected !== null);
  const [all, setAll] = useState(false);
  const side = useRef<HTMLElement>(null);
  useEffect(() => scalePlots(side.current!), []);
  useEffect(() => {
    setAll(false);
    side.current!.scrollTop = 0;
  }, [beat]);

  const now = beat === null ? undefined : stem.block.say.find((x) => x.beat.id === beat);
  const show = now?.show;
  const sketch = now?.ask?.guess?.kind === "sketch" ? now.ask.guess.plot.id : undefined;
  const open = Object.entries(doc.params ?? {}).filter(([, q]) => !q.hidden).map(([n]) => n);
  const mine = keyParams(doc, show?.params ?? [], step);
  // What stands here could answer the question, so it comes after the choice
  const on = {
    controls: !waits && mine.length > 0 && (controls === "auto" ? !show || show.params.length > 0 : controls),
    plots: !waits && !off.has("plots") && (plots === "auto" ? (show?.plots ?? []).some((q) => q !== sketch) : plots),
  };
  shown.current = on;
  // What the teacher opens can stand below long words, so it comes into view
  const bring = (slot: string, block: "start" | "nearest" = "nearest") => side.current?.querySelector(slot)?.scrollIntoView({ block });
  useEffect(() => {
    if (plots !== true) return undefined;
    // The charts get their size after they have come
    const t = setTimeout(() => bring('[data-slot="stem-plots"]', "start"), 80);
    return () => clearTimeout(t);
  }, [plots]);
  useEffect(() => {
    if (controls === true) bring(".st-teach-controls");
  }, [controls]);
  useEffect(() => {
    if (legend) bring('[data-slot="stem-legend"]');
  }, [legend]);
  const some = plots === true ? Object.keys(doc.plots ?? {}) : (show?.plots ?? []);
  return (
    <>
      <div data-slot="stem" data-scheme={theme} className="st-teach-body">
        <div className="st-teach-scene">
          <div className="st-teach-stage"><StemStage />{children}</div>
          {!off.has("keys") && <StemKeys />}
          <StemPinned />
        </div>
        <aside ref={side} className="st-teach-side" data-part={part || undefined} data-waits={waits || undefined} aria-label="This step" tabIndex={-1}>
          <StemStory />
          {waits && <Think key={beat} />}
          {!waits && !part && show && !off.has("equations") && show.equations.length > 0 && <StemEquations only={show.equations} />}
          {!waits && !part && show && !off.has("readouts") && show.readouts.length > 0 && <StemReadouts only={show.readouts} />}
          {on.plots && <StemPlots only={some.filter((q) => q !== sketch)} />}
          {on.controls && (
            <section className="st-teach-controls" aria-label="Controls">
              <StemControls only={all ? [...new Set([...mine, ...open])] : mine} />
              {open.some((n) => !mine.includes(n)) && <button type="button" className="st-swap" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Fewer controls" : "All controls"}</button>}
            </section>
          )}
          {legend && !waits && !off.has("legend") && <StemLegend />}
          <StemMini />
        </aside>
      </div>
      {player && doc.time && createPortal(<div data-slot="stem" data-scheme={theme}><StemPlayer /></div>, player)}
      {views && createPortal(<div data-slot="stem" data-scheme={theme}><StemViews /><StemMeasure /></div>, views)}
    </>
  );
}

const THINK = 30;
/** Time to think before the answer. The teacher starts it, and it only tells when it is over. */
function Think() {
  const [left, setLeft] = useState<number | null>(null);
  const runs = left !== null && left > 0;
  useEffect(() => {
    if (!runs) return undefined;
    const end = performance.now() + THINK * 1000;
    const t = setInterval(() => setLeft(Math.max(0, Math.ceil((end - performance.now()) / 1000))), 200);
    return () => clearInterval(t);
  }, [runs]);
  return (
    <div className="st-teach-think">
      {left === null ? <button type="button" className="st-button" onClick={() => setLeft(THINK)}>Think first: {THINK} seconds</button>
        : runs ? <><b role="timer" aria-label="Seconds to think">{left}</b><span>seconds to think</span><button type="button" className="st-swap" onClick={() => setLeft(null)}>Stop</button></>
        : <><span role="status">Time is up.</span><button type="button" className="st-swap" onClick={() => setLeft(THINK)}>Another {THINK} seconds</button></>}
    </div>
  );
}
