"use client";
import { mountStage, unitText, type Mode } from "@stemblocks/core";
import { still } from "@stemblocks/core/still";
import { Button } from "@ui-sdk/react/button";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";
import { Toggle } from "@ui-sdk/react/toggle";
import { useEffect, useId, useRef, useState, type ComponentProps, type CSSProperties } from "react";
import { Icon } from "./icons.tsx";
import { inLocale, said, useBlock, useLive, useSnap } from "./root.tsx";
import { Rich } from "./words.tsx";

/** The scene. Drag to turn it, click a part to name it, take a handle to move it. */
export function StemStage({ children, style, ...props }: ComponentProps<"div">) {
  const { stem, tex, words } = useBlock();
  const host = useRef<HTMLDivElement>(null);
  const help = useId();
  const snap = useSnap(stem);
  // The server sends a picture; the browser only makes one when it has to
  const [first] = useState(() => (typeof window === "undefined" ? still(stem) : ""));
  useEffect(() => mountStage(stem, host.current!, { tex, handleLabel: () => words.drag }), [stem, tex, words]);
  return (
    <div data-slot="stem-stage" style={{ "--stem-aspect": stem.aspect, ...style } as CSSProperties} {...props}>
      <div ref={host} data-slot="stem-scene" data-flat={snap.mode === "2d" || undefined} role="group" aria-roledescription="interactive scene" tabIndex={0} aria-label={said(stem, snap.doc.title)} aria-describedby={help}>
        <div data-slot="stem-still" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: first }} />
      </div>
      <span id={help} data-slot="stem-said">{said(stem, snap.doc.about)} {words.keys}</span>
      {children}
    </div>
  );
}

/** What the colours in the scene mean. */
export function StemKeys(props: ComponentProps<"div">) {
  const { stem } = useBlock();
  useSnap(stem);
  const { keys } = stem.block;
  if (!keys.length) return null;
  return (
    <div data-slot="stem-keys" {...props}>
      {keys.map((k) => (
        <span key={k.id} data-slot="stem-key">
          <Rich parts={inLocale(k.ends[0], stem.locale)} /><i aria-hidden="true" style={{ background: k.paint }} /><Rich parts={inLocale(k.ends[1], stem.locale)} />
        </span>
      ))}
    </div>
  );
}

/** Switches between the flat drawing, the isometric view and the full scene, and takes the model apart. */
export function StemViews(props: ComponentProps<"div">) {
  const { stem, words } = useBlock();
  const snap = useSnap(stem);
  const modes = snap.doc.view?.modes ?? [];
  const name: Record<Mode, string> = { "2d": words.flat, iso: words.iso, "3d": words.deep };
  if (modes.length < 2 && !stem.block.scene.explodes) return null;
  return (
    <div data-slot="stem-views" {...props}>
      {stem.block.scene.explodes && (
        <Toggle pressed={snap.explode > 0} onPressedChange={(on: boolean) => stem.explode(on ? 1 : 0)}>{snap.explode > 0 ? words.together : words.apart}</Toggle>
      )}
      {modes.length > 1 && (
        <SegmentedControl aria-label={words.view} value={snap.mode} onValueChange={(v) => v && stem.look(v as Mode)}>
          <SegmentedControlIndicator />
          {modes.map((m) => <SegmentedControlItem key={m} value={m}>{name[m]}</SegmentedControlItem>)}
        </SegmentedControl>
      )}
    </div>
  );
}

const SPEEDS = [1, 0.5, 0.25];
/** Plays, pauses, and goes to any moment, in both directions. */
export function StemPlayer(props: ComponentProps<"div">) {
  const { stem, words } = useBlock();
  const snap = useSnap(stem);
  const { time } = snap.doc;
  if (!time) return null;
  const on = snap.playing;
  return (
    <div data-slot="stem-player" {...props}>
      <Button data-kind="round" aria-label={on ? words.pause : words.play} onClick={() => stem.toggle()}><Icon name={on ? "pause" : "play"} /></Button>
      <TimeSlider />
      <Button data-kind="quiet" aria-label={`${words.speed} ${snap.speed}`} onClick={() => stem.setSpeed(SPEEDS[(SPEEDS.indexOf(snap.speed) + 1) % SPEEDS.length] ?? 1)}>{`${snap.speed}×`}</Button>
      <Button data-kind="round" aria-label={words.restart} onClick={() => { stem.seek(0); stem.play(); }}><Icon name="restart" /></Button>
    </div>
  );
}
function TimeSlider() {
  const { stem, words } = useBlock();
  const d = stem.duration;
  const step = d / 500;
  const [t, setT] = useState(stem.t);
  const own = stem.block.doc.time?.unit ?? "s";
  const unit = own === "1" ? "" : `\u202f${unitText(own)}`;
  const digits = d < 2 ? 3 : d < 20 ? 2 : d < 200 ? 1 : 0;
  // One small component follows the clock; nothing else renders for it
  const ref = useLive<HTMLDivElement>(stem, (_, s) => setT(Math.round(s.t / step) * step), 30);
  return (
    <div data-slot="stem-time" ref={ref}>
      <Slider min={0} max={d} step={step} largeStep={d / 10} value={Math.min(t, d)} format={(v: number) => `${v.toFixed(digits)}${unit}`} onValueChange={(v: number) => { stem.pause(); stem.seek(v); setT(v); }}>
        <SliderControl><SliderTrack><SliderIndicator /><SliderThumb aria-label={words.time} /></SliderTrack></SliderControl>
      </Slider>
      <output data-slot="stem-clock">{t.toFixed(digits)}{unit}</output>
    </div>
  );
}
