import type { Stem } from "@stemblocks/core";
import { StemLink, StemPlayer, StemRoot, StemStage, useLive, useSnap, useStem } from "@stemblocks/react";
import { use, useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Link } from "react-router";
import { engineDoc } from "../blocks.ts";
import { ON_NPM, REPO, SPONSOR } from "../site.ts";
import { Copy } from "@stemblocks/studio/ui/copy";
import { useCalm } from "@stemblocks/studio/ui/hooks";
import { GitHub, Heart } from "../ui/icons.tsx";
import { json, pretty } from "../ui/json.ts";
import { behind } from "../ui/still.tsx";
import { Outcome, useEdit } from "./edit.tsx";
import { clamp, ease, useApart, type Shot } from "./rig.ts";

/** One engine for three chapters: it comes together, scrolling takes it apart, and an edit changes it. */
export function Machine() {
  return <StemRoot doc={use(engineDoc())}><Chapters /></StemRoot>;
}

const shotFor = (part: string | null): Shot => {
  if (!part) return null;
  if (part === "liner") return "whole";
  if (part === "body" || part === "rings" || part === "wrist") return "piston";
  return "crank";
};

function Chapters() {
  const stem = useStem();
  const parts = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [activePart, setActivePart] = useState<string | null>(null);
  const position = useRef(0);
  const wanted = useCallback(() => {
    const r = parts.current?.getBoundingClientRect();
    const p = position.current = r ? clamp((innerHeight * 0.7 - r.top) / Math.max(1, r.height - innerHeight * 0.15)) : 0;
    return ease(clamp(p / 0.18)) * (1 - ease(clamp((p - 0.88) / 0.12)));
  }, []);
  const seen = useCallback((k: number) => void stage.current?.toggleAttribute("data-apart", k > 0.7), []);
  useApart(stem, wanted, shotFor(activePart), seen);
  return (
    <div className="machine">
      <Lead />
      <div className="stage" ref={stage}>
        <figure data-slot="stem" data-stem={stem.id} style={behind("hero")}>
          <StemStage>
            <svg className="engine-lines" viewBox="0 0 1080 800" aria-hidden="true" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: "" }} />
          </StemStage>
          <Dials />
        </figure>
      </div>
      <Parts position={position} box={parts} onActive={setActivePart} />
      <Change />
    </div>
  );
}

// ------------------------------------------------------------------ the first screen

const COMMAND = ON_NPM ? "pnpm add @stemblocks/react" : `git clone ${REPO}`;
function Lead() {
  return (
    <section className="lead">
      <div className="lead-top">
        <h1>Interactive physics models</h1>
        <p className="what">StemBlocks is a React library for building models from JSON. <StemLink href="stem:slider-crank?t=0.207">Pause the engine</StemLink> when the piston is moving close to its top speed.</p>
        <div className="actions">
          <div className="actions-main">
            <Link className="button main" to="/docs" viewTransition>Get started</Link>
            <a className="button" href={REPO}><GitHub />View on GitHub</a>
          </div>
          <a className="button quiet lead-sponsor" href={SPONSOR}><Heart />Sponsor</a>
        </div>
      </div>
      <div className="lead-extra">
        <div className="command"><code tabIndex={0} role="group" aria-label="Clone command">{COMMAND}</code><Copy text={COMMAND} label="Copy the command" /></div>
      </div>
    </section>
  );
}
/** A value with as many digits all the time, so it does not jump while the engine runs. */
function Reading({ name, digits, unit }: { name: string; digits: number; unit: string }) {
  const text = (s: Stem) => `${(s.sim.get(name) || 0).toFixed(digits).replace(/^-(?=0(\.0*)?$)/, "").replace("-", "−")}${unit}`;
  const stem = useStem();
  const ref = useLive<HTMLSpanElement>(stem, (el, s) => {
    const t = text(s);
    if (el.textContent !== t) el.textContent = t;
  }, 80);
  return <span className="reading" ref={ref} suppressHydrationWarning>{text(stem)}</span>;
}
/** Live values in the size of an instrument. */
function Dials() {
  return (
    <div className="dials">
      <dl>
        <div><dt>Crank angle</dt><dd><Reading name="deg" digits={0} unit="°" /></dd></div>
        <div><dt>Piston velocity</dt><dd data-tone="velocity"><Reading name="v" digits={1} unit=" m/s" /></dd></div>
        <div><dt>Acceleration</dt><dd data-tone="acceleration"><Reading name="acc" digits={0} unit=" m/s²" /></dd></div>
      </dl>
      <StemPlayer />
    </div>
  );
}

// ------------------------------------------------------------------ the parts

const PARTS = ["liner", "body", "rings", "wrist", "beam", "shell", "pin", "webs", "journals"];
const SHOT_LABEL: Record<Exclude<Shot, null>, string> = {
  whole: "Whole engine",
  piston: "Piston and pin",
  crank: "Crank and bearing",
};
function Parts({ position, box, onActive }: { position: RefObject<number>; box: RefObject<HTMLElement | null>; onActive: (id: string | null) => void }) {
  const stem = useStem();
  const nodes = useSnap(stem, (s) => s.doc.nodes);
  const selected = useSnap(stem, (s) => s.selected);
  const [pinned, setPinned] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const applied = useRef<string | null>(null);

  const [at, setAt] = useState(-1);
  const scrolling = useRef(false);
  useEffect(() => {
    // A timer alone can expire between two wheel events on a busy GPU.
    let frame = 0, last = 0, stable = 0;
    const settle = (t: number) => {
      if (++stable < 4 || t - last < 165) {
        frame = requestAnimationFrame(settle);
        return;
      }
      frame = 0;
      scrolling.current = false;
      const p = position.current;
      const index = p < 0.16 || p > 0.88 ? -1 : Math.min(PARTS.length - 1, Math.floor(((p - 0.16) / 0.72) * PARTS.length));
      setOver(null);
      setAt(index);
      if (index < 0) setPinned(null);
    };
    const scroll = () => {
      scrolling.current = true;
      stable = 0;
      last = performance.now();
      if (!frame) frame = requestAnimationFrame(settle);
    };
    scroll();
    addEventListener("scroll", scroll, { passive: true });
    addEventListener("resize", scroll);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener("scroll", scroll);
      removeEventListener("resize", scroll);
    };
  }, [position]);

  // If the reader clicks a part directly in the 3D scene, pin that part
  useEffect(() => {
    if (selected !== applied.current && selected && PARTS.includes(selected)) {
      setPinned(selected);
    }
  }, [selected]);

  const now = over ?? pinned ?? PARTS[at] ?? null;

  useEffect(() => {
    onActive(now);
    applied.current = now;
    stem.focus(now ? [now] : []);
    stem.select(now);
  }, [stem, now, onActive]);

  const about = now && nodes[now]?.about;
  const idx = now ? PARTS.indexOf(now) + 1 : 0;
  const shot = shotFor(now);
  const fill = idx / PARTS.length;

  return (
    <section className="parts" ref={box} aria-labelledby="parts">
      <div className="parts-in">
        <div className="parts-head">
          <h2 id="parts">Engine parts in JSON</h2>
          <div className="parts-meter" aria-hidden="true">
            <span className="parts-count">{idx ? `${idx} / ${PARTS.length}` : `0 / ${PARTS.length}`}{shot ? ` · ${SHOT_LABEL[shot]}` : ""}</span>
            <span className="parts-track"><span style={{ transform: `scaleX(${fill})` }} /></span>
          </div>
        </div>
        <p>Point at a line to highlight the engine part. Click that part to highlight its line.</p>
        <div className="code nodes">
          <div className="nodes-in">
            {PARTS.map((id) => {
              const { about: _, ...node } = nodes[id] as unknown as Record<string, unknown>;
              return (
                <button key={id} type="button" className="line" data-mark={now === id ? "hl" : undefined} aria-pressed={pinned === id} onPointerMove={(e) => { if (!scrolling.current && e.pointerType === "mouse" && (e.movementX || e.movementY)) setOver(id); }} onPointerLeave={() => { if (!scrolling.current) setOver(null); }} onFocus={(e) => e.currentTarget.matches(":focus-visible") && setOver(id)} onBlur={() => setOver(null)} onClick={() => setPinned((p) => (p === id ? null : id))}
                  dangerouslySetInnerHTML={{ __html: json(`"${id}": ${pretty(node, 1e4)}`).lines[0] }} />
              );
            })}
          </div>
        </div>
        <p className="about" aria-live="off">{now ? typeof about === "string" && about : <span>The list shows {PARTS.length} engine parts.</span>}</p>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ the edit

const EDITS: { name: string; said: string; patch: Record<string, unknown>; /** Letters in a line. A short edit is narrow, so that it still has the shape of a document */ wide?: number }[] = [
  { name: "Make the rod longer", said: "The longer rod tilts less. The difference in piston acceleration between the top and bottom is now smaller.", patch: { params: { l: { value: 0.22 } } } },
  {
    name: "Add a flywheel", wide: 62, said: "The flywheel now turns with the shaft. It slides off when the engine comes apart.",
    patch: { nodes: { flywheel: { type: "extrude", in: "shaft", at: [0, 0, -0.092], disc: 0.064, holes: [{ r: 0.01, count: 5, ring: 0.041 }], depth: 0.018, material: "steel", explode: [0, 0, -0.14], about: "The flywheel turns with the crankshaft." } } },
  },
  { name: "Try a wrong piston formula", said: "StemBlocks kept the original formula. The new one would make the rod change length as the crank turns.", patch: { vars: { x: { expr: "r*cos(th) + l" } } } },
];
function Change() {
  const stem = useStem();
  const calm = useCalm();
  const { answer, clear, apply, undo } = useEdit(stem);
  const canUndo = useSnap(stem, (s) => s.canUndo);
  const [at, setAt] = useState(0);
  const [typed, setTyped] = useState(Infinity);
  const [busy, setBusy] = useState(false);
  const [back, setBack] = useState(false);
  const run = useRef(0);
  const box = useRef<HTMLElement>(null);
  const text = pretty(EDITS[at].patch, EDITS[at].wide ?? 34);
  /** Types the edit, then gives it to the block. A new choice stops the one before. */
  const go = useCallback(async (i: number) => {
    const mine = ++run.current;
    const src = pretty(EDITS[i].patch, EDITS[i].wide ?? 34);
    setAt(i);
    clear();
    setBack(false);
    setBusy(true);
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const begin = performance.now();
      const ms = Math.min(1100, 350 + src.length * 5);
      for (;;) {
        const t = await new Promise<number>(requestAnimationFrame);
        if (run.current !== mine) return;
        const s = (t - begin) / ms;
        if (s >= 1) break;
        setTyped(Math.max(0, Math.floor(s * src.length)));
      }
    }
    setTyped(Infinity);
    await apply(EDITS[i].patch);
    if (run.current === mine) setBusy(false);
  }, []);
  useEffect(() => {
    if (calm) return;
    // The first edit writes itself, once, when the reader gets here
    const sight = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      sight.disconnect();
      if (!run.current) void go(0);
    }, { threshold: 0.6 });
    sight.observe(box.current!.querySelector(".patch")!);
    return () => sight.disconnect();
  }, [calm, go]);
  const shown = json(text).lines;
  let left = typed;
  return (
    <section className="change" ref={box} aria-labelledby="change">
      <h2 id="change">Edit the engine model</h2>
      <p>Each example changes part of the JSON. StemBlocks checks the names and units, then tests rules such as whether the rod stays the same length.</p>
      <div className="picks" role="group" aria-label="Edits to try">
        {EDITS.map((e, i) => <button key={e.name} type="button" className="button" aria-pressed={at === i} onClick={() => void go(i)}>{e.name}</button>)}
      </div>
      <div className="try">
      <div className="code patch" data-typing={typed !== Infinity || undefined}>
        <pre tabIndex={0} role="group" aria-label="The edit"><code>
          {text.split("\n").map((l, i) => {
            const n = Math.max(0, Math.min(l.length, left));
            left -= l.length + 1;
            return <span key={`${at}-${i}`} className="line" data-caret={typed !== Infinity && n < l.length && n >= 0 && left < 0 && left + l.length + 1 >= 0 ? "" : undefined} dangerouslySetInnerHTML={{ __html: `${typed === Infinity || n === l.length ? shown[i] : json(l.slice(0, n)).lines[0]}\n` }} />;
          })}
        </code></pre>
      </div>
      <div className="result">
        {busy && typed === Infinity ? <p className="answer">Checking the engine model</p> : back ? <p className="answer" role="status">Undid the last engine edit.</p> : <Outcome answer={answer} said={EDITS[at].said} />}
        {canUndo && !busy && <button type="button" className="button quiet undo" onClick={() => { setBack(true); void undo(); }}>Undo</button>}
      </div>
      </div>
    </section>
  );
}
