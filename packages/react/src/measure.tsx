"use client";
/** Quiet ruler and protractor toggles for scenes that declare a true-to-scale `view.scale`. */
import { scaleOf } from "@stemblocks/core";
import { Toggle } from "@ui-sdk/react/toggle";
import type { ComponentProps } from "react";
import { Icon } from "./icons.tsx";
import { useBlock, useSnap } from "./root.tsx";

/** Offers the ruler and protractor only when the document declares a true length scale. */
export function StemMeasure(props: ComponentProps<"div">) {
  const { stem, words } = useBlock();
  const doc = useSnap(stem, (s) => s.doc);
  const tool = useSnap(stem, (s) => s.measure);
  const waits = useSnap(stem, () => !!stem.asking);
  if (waits || !scaleOf(doc)) return null;
  return (
    <div data-slot="stem-measure" role="group" aria-label={words.measure} {...props}>
      <Toggle
        data-kind="round"
        data-of="ruler"
        pressed={tool === "ruler"}
        aria-label={words.ruler}
        title={words.ruler}
        onPressedChange={(on: boolean) => stem.setMeasure(on ? "ruler" : null)}
      >
        <Icon name="ruler" />
      </Toggle>
      <Toggle
        data-kind="round"
        data-of="protractor"
        pressed={tool === "protractor"}
        aria-label={words.protractor}
        title={words.protractor}
        onPressedChange={(on: boolean) => stem.setMeasure(on ? "protractor" : null)}
      >
        <Icon name="protractor" />
      </Toggle>
    </div>
  );
}
