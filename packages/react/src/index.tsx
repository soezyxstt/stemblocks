"use client";
import { Suspense, useId, type ComponentProps } from "react";
import { StemControls, StemEquations, StemPlots, StemReadouts, StemReset } from "./panels.tsx";
import { said, StemRoot, useBlock, useSnap, type StemRootProps } from "./root.tsx";
import { StemKeys, StemPlayer, StemStage, StemViews } from "./scene.tsx";
import { StemStory } from "./words.tsx";

export type StemPart = "title" | "views" | "keys" | "player" | "story" | "controls" | "readouts" | "plots" | "equations";
export type StemBlockProps = Omit<StemRootProps, "children"> & {
  /** Leaves parts out, for a figure in the middle of a text */
  hide?: readonly StemPart[];
  /** Makes the title a heading of this level, for a page or a section that is about this block */
  heading?: 1 | 2 | 3 | 4 | 5 | 6;
} & Omit<ComponentProps<"figure">, "children">;

/** A whole block: scene, player, story, controls, plots and equations, from one document. */
export function StemBlock({ doc, locale, strings, onAsk, onDocChange, renderTex, fallback, hide = [], heading, ...props }: StemBlockProps) {
  return (
    // A boundary of its own: on a page from a server each block wakes up by itself, the one that is touched first
    <Suspense>
      <StemRoot {...{ doc, locale, strings, onAsk, onDocChange, renderTex, fallback }}>
        <Layout hide={hide} heading={heading} {...props} />
      </StemRoot>
    </Suspense>
  );
}
function Layout({ hide, heading, ...props }: Pick<StemBlockProps, "heading"> & { hide: readonly StemPart[] } & ComponentProps<"figure">) {
  const { stem } = useBlock();
  const { doc } = useSnap(stem);
  const has = (p: StemPart) => !hide.includes(p);
  const title = useId();
  const Title = heading ? (`h${heading}` as const) : "div";
  const side = (has("controls") && Object.values(doc.params ?? {}).some((p) => !p.hidden)) || (has("readouts") && !!doc.readouts?.length) ;
  return (
    <figure data-slot="stem" data-stem={doc.id} id={doc.id} aria-labelledby={has("title") ? title : undefined} {...props}>
      <div data-slot="stem-top">
        {has("title") && <Title id={title} data-slot="stem-title">{said(stem, doc.title)}</Title>}
        {has("views") && <StemViews />}
      </div>
      <div data-slot="stem-show">
        <StemStage />
        {has("keys") && <StemKeys />}
        {has("player") && <StemPlayer />}
      </div>
      <div data-slot="stem-desk" data-side={side || undefined}>
        <div data-slot="stem-words">
          {has("story") && <StemStory />}
          {has("equations") && <StemEquations />}
        </div>
        {side && (
          <div data-slot="stem-side">
            {has("controls") && <StemControls />}
            {has("readouts") && <StemReadouts />}
            {has("controls") && <StemReset />}
          </div>
        )}
        {has("plots") && <StemPlots />}
      </div>
    </figure>
  );
}

export { StemControls, StemEquations, StemPlots, StemReadouts, StemReset } from "./panels.tsx";
export { askOf, StemIssues, StemRoot, strings, useLive, useSnap, useStem, type Ask, type StemRootProps, type Strings } from "./root.tsx";
export { StemKeys, StemPlayer, StemStage, StemViews } from "./scene.tsx";
export { StemLink, StemRef, StemStory, StemTex, StemValue } from "./words.tsx";
export type { AnyDoc, StemDoc } from "@stemblocks/core";
