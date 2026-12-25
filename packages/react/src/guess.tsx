"use client";
import { inLocale, replyOf, type CAsk } from "@stemblocks/core";
import { Button } from "@ui-sdk/react/button";
import { useId } from "react";
import { StemPlots } from "./panels.tsx";
import { useBlock, useSnap } from "./root.tsx";
import { Rich } from "./words.tsx";

/** A question that is answered with a drawing in a chart, or with a mark in the scene. */
export function Guessing({ ask, guess, keep }: { ask: CAsk; guess: NonNullable<CAsk["guess"]>; keep: () => void }) {
  const { stem, words } = useBlock();
  const waits = useSnap(stem, () => !!stem.asking);
  const ready = useSnap(stem, () => stem.ready);
  const answer = useSnap(stem, (s) => (s.beat === null ? undefined : s.answers[s.beat]));
  const id = useId();
  const how = useId();
  const reply = replyOf(stem);
  return (
    <div data-slot="stem-ask" data-kind={guess.kind} role="group" aria-labelledby={id}>
      <p id={id} data-slot="stem-question"><small>{words.predict}</small> <Rich parts={inLocale(ask.question, stem.locale)} /></p>
      {/* The same chart before and after, so that the real curve runs over the line */}
      {guess.kind === "sketch" && <StemPlots only={[guess.plot.id]} />}
      {waits && <p id={how} data-slot="stem-how">{guess.kind === "sketch" ? words.drawHow : words.markHow}</p>}
      {waits && (
        <div data-slot="stem-hand">
          <Button data-kind="main" aria-describedby={how} disabled={!ready} focusableWhenDisabled onClick={() => { keep(); stem.answer(stem.snap.draft!); }}>{words.check}</Button>
          <Button data-kind="skip" onClick={() => { keep(); stem.answer("skipped"); }}>{words.skip}</Button>
        </div>
      )}
      {reply && <p key={JSON.stringify(answer)} data-slot="stem-reply">{reply.right && <b>{words.right}</b>} <Rich parts={inLocale(reply.words, stem.locale)} /></p>}
      {!waits && <div data-slot="stem-hand"><Button data-kind="skip" onClick={() => { keep(); stem.again(); }}>{words.again}</Button></div>}
    </div>
  );
}
