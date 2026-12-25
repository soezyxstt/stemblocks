"use client";
import { mountMini, uiOf, type Face } from "@stemblocks/core";
import { Button } from "@ui-sdk/react/button";
import { Toggle } from "@ui-sdk/react/toggle";
import { useEffect, useRef, type ComponentProps, type CSSProperties } from "react";
import { Icon } from "./icons.tsx";
import { useBlock, useSnap } from "./root.tsx";

const SIDES: readonly Face[] = ["front", "top", "side"];

/** Straight from the front, the top or the side, and back. Only for a scene that has depth. */
export function StemSides(props: ComponentProps<"div">) {
  const { stem, words } = useBlock();
  const doc = useSnap(stem, (s) => s.doc);
  const flat = useSnap(stem, (s) => s.mode === "2d");
  const face = useSnap(stem, (s) => s.face);
  const away = useSnap(stem, (s) => !!s.face || s.turned);
  const mini = useSnap(stem, () => !!stem.mini);
  if (flat) return null;
  return (
    <div data-slot="stem-sides" role="group" aria-label={words.from} {...props}>
      {/* It keeps its place, so that nothing moves when it comes */}
      <Button data-kind="round" data-idle={away ? undefined : ""} disabled={!away} aria-label={words.home} title={words.home} onClick={() => stem.from(null)}><Icon name="home" /></Button>
      {SIDES.map((f) => <Toggle key={f} pressed={face === f} onPressedChange={() => stem.from(face === f ? null : f)}>{words[f]}</Toggle>)}
      {doc.view?.mini && uiOf(doc, "mini").place !== "none" && (
        <Toggle data-kind="round" data-of="mini" pressed={mini} aria-label={words.small} title={words.small} onPressedChange={(on: boolean) => stem.showMini(on)}><Icon name="small" /></Toggle>
      )}
    </div>
  );
}

/** The same moment from another side, small, with a mark where the large picture looks from. A press swaps the two. */
export function StemMini({ style, ...props }: ComponentProps<"div">) {
  const { stem, words, tex } = useBlock();
  const shows = useSnap(stem, () => stem.mini);
  const mode = useSnap(stem, (s) => s.mode);
  const host = useRef<HTMLSpanElement>(null);
  const on = shows !== null;
  useEffect(() => (on ? mountMini(stem, host.current!, { tex }) : undefined), [stem, on, tex]);
  if (!shows) return null;
  const name = shows === "own" ? (mode === "iso" ? words.iso : words.deep) : words[shows];
  const close = (el: HTMLElement) => {
    // The button that opens it again gets the focus
    const back = el.closest("[data-slot=stem]")?.querySelector<HTMLElement>("[data-of=mini]");
    stem.showMini(false);
    back?.focus();
  };
  return (
    <div data-slot="stem-mini" style={{ "--stem-mini": Math.min(Math.max(stem.aspect, 1), 1.7), ...style } as CSSProperties} {...props}>
      <Button data-kind="mini" aria-label={words.smallHow.replace("{view}", name)} onClick={() => stem.trade()}>
        <span ref={host} data-slot="stem-mini-scene" aria-hidden="true" />
        <span data-slot="stem-mini-name">{name}</span>
      </Button>
      <Button data-kind="shut" aria-label={`${words.close}: ${words.small}`} onClick={(e) => close(e.currentTarget)}><Icon name="close" /></Button>
    </div>
  );
}
