"use client";
import { Suspense, useId, useState, type ComponentProps } from "react";
import { StemFold } from "./fold.tsx";
import { Icon } from "./icons.tsx";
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
  const doc = useSnap(stem, (s) => s.doc);
  const has = (p: StemPart) => !hide.includes(p);
  const title = useId();
  const beat = useSnap(stem, (s) => s.beat);
  const Title = heading ? (`h${heading}` as const) : "div";
  return (
    <figure data-slot="stem" data-stem={doc.id} id={doc.id} aria-labelledby={has("title") ? title : undefined} {...props}>
      <div data-slot="stem-top">
        {has("title") && <Title id={title} data-slot="stem-title">{said(stem, doc.title)}</Title>}
        {has("views") && <StemViews />}
      </div>
      <div data-slot="stem-body">
        <div data-slot="stem-show">
          <StemStage />
          {has("keys") && <StemKeys />}
          {has("player") && <StemPlayer />}
        </div>
        <Desk has={has} />
      </div>
      {(!has("story") || beat === null) && <More has={has} />}
    </figure>
  );
}
/** Beside the scene, or below it where there is no room. In the story: the words, and under them only what the beat needs. Else the controls, with the rest folded away. */
function Desk({ has }: { has: (p: StemPart) => boolean }) {
  const { stem } = useBlock();
  const beat = useSnap(stem, (s) => s.beat);
  const waits = useSnap(stem, () => !!stem.asking);
  const doc = useSnap(stem, (s) => s.doc);
  // Without the words of the story there is nothing to follow, so everything stays
  const now = has("story") && beat !== null ? stem.block.say.find((x) => x.beat.id === beat)?.show : undefined;
  const controls = has("controls") && Object.values(doc.params ?? {}).some((p) => !p.hidden);
  if (now) {
    return (
      <div data-slot="stem-desk" data-side="">
        <StemStory />
        {/* What stands here could answer the question */}
        {!waits && (
          <div key={beat} data-slot="stem-side">
            {has("plots") && <StemPlots only={now.plots} />}
            {has("equations") && <StemEquations only={now.equations} />}
            {controls && <StemControls only={now.params} />}
            {has("readouts") && <StemReadouts only={now.readouts} />}
          </div>
        )}
      </div>
    );
  }
  return (
    (has("story") || controls) ? (
      <div data-slot="stem-desk" data-side={(has("story") && controls) || undefined}>
        {has("story") && <StemStory />}
        {controls && <div data-slot="stem-side"><StemControls /><StemReset /></div>}
      </div>
    ) : null
  );
}
/** Values, plots and equations, one click away. */
function More({ has }: { has: (p: StemPart) => boolean }) {
  const { stem, words } = useBlock();
  const doc = useSnap(stem, (s) => s.doc);
  const [open, setOpen] = useState(false);
  const all = [has("readouts") && doc.readouts?.length && words.values, has("plots") && Object.keys(doc.plots ?? {}).length && words.plots, has("equations") && Object.keys(doc.equations ?? {}).length && words.equations].filter((x) => typeof x === "string");
  if (!all.length) return null;
  const names = new Intl.ListFormat(stem.locale === "en" ? "en-GB" : stem.locale).format(all);
  return (
    <div data-slot="stem-more">
      <StemFold
        open={open}
        onOpenChange={setOpen}
        trigger={<><Icon name="more" />{open ? words.less : words.more} {names}</>}
        triggerProps={{ "data-kind": "more" }}
      >
        <div data-slot="stem-rest">
          {has("plots") && <StemPlots />}
          {has("equations") && <StemEquations />}
          {has("readouts") && <StemReadouts />}
        </div>
      </StemFold>
    </div>
  );
}

export { StemControls, StemEquations, StemPlots, StemReadouts, StemReset } from "./panels.tsx";
export { askOf, StemIssues, StemRoot, strings, useLive, useSnap, useStem, type Ask, type StemRootProps, type Strings } from "./root.tsx";
export { StemKeys, StemPlayer, StemStage, StemViews } from "./scene.tsx";
export { StemLink, StemRef, StemStory, StemTex, StemValue } from "./words.tsx";
export type { AnyDoc, StemDoc } from "@stemblocks/core";
