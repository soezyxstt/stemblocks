import { StemControls, StemEquations, StemKeys, StemLegend, StemMeasure, StemMini, StemPin, StemPinned, StemPlayer, StemPlots, StemReadouts, StemReset, StemRoot, StemStage, StemStory, StemViews, useSnap, useStem } from "@stemblocks/react";
import type { Stem } from "@stemblocks/core";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTheme } from "../ui/theme.tsx";
import { useDesk, useStudio } from "./context.tsx";
import { Icon } from "./icons.tsx";
import { rangeOf } from "./model/json.ts";
import { entryOf, get, split } from "./model/paths.ts";

/** The live block. It shows the last version without new errors, and turns into the next one. */
export function Stage({ onStem, reader }: { onStem: (s: Stem | null) => void; reader: HTMLElement | null }) {
  const { desk, show, go, add } = useStudio();
  const v = useDesk();
  const empty = !Object.keys(v.shown.nodes ?? {}).length;
  const theme = useTheme();
  const errorIssues = v.issues.filter((i) => i.level === "error");
  const errors = errorIssues.length + +!!v.slip;
  const firstError = errorIssues[0] ?? null;
  const jumpToError = () => {
    if (v.slip) return (show("json"), go(`@${v.slip.at}`));
    if (!firstError) return show("problems");
    const entry = entryOf(firstError.path);
    if (entry && (entry === "block" || get(v.doc, entry) !== undefined)) return go(firstError.path);
    show("json");
    go(`@${rangeOf(v.places, firstError.path)?.from ?? 0}`);
  };
  const [turn, setTurn] = useState(0);
  const prevShown = useRef(v.shown);
  useEffect(() => {
    if (prevShown.current === v.shown) return;
    prevShown.current = v.shown;
    setTurn((n) => n + 1);
  }, [v.shown]);
  const heldText = v.partial
    ? "Showing the scene as far as it compiles."
    : empty ? "This version cannot be shown yet." : "Showing the last version without errors.";
  return (
    <section className="st-stage" aria-label="Scene" data-state={v.state} data-turn={turn % 2} data-undo={v.motion ? `${v.motion.kind}-${v.motion.n % 2}` : undefined}>
      <StemRoot key={v.session} doc={v.shown} onDocChange={(d) => desk.edit(d, "Edit from an agent of the browser")}>
        <Sync onStem={onStem} />
        <div data-slot="stem" data-scheme={theme} className="st-scene">
          <div className="st-views"><StemViews /><StemMeasure /></div>
          <StemStage><StemMini className="st-mini" /></StemStage>
          <StemKeys />
          <StemLegend />
          {v.shown.time && <StemPlayer />}
        </div>
        {reader && createPortal(<Reader theme={theme} />, reader)}
      </StemRoot>
      {empty && v.state !== "checking" && !errors && (
        <div className="st-empty">
          <p>The scene is empty. Add a part, or write to the assistant what you want to build.</p>
          <div><button type="button" className="st-button" onClick={add}><Icon name="plus" />Add a part</button><button type="button" className="st-button" onClick={() => show("assistant")}>Ask the assistant</button></div>
        </div>
      )}
      <div className="st-held" role="status" data-on={v.state === "held" || undefined}>
        {v.state === "held" && (
          <>
            <Icon name="alert" />
            <span>{heldText}</span>
            <button type="button" onClick={jumpToError}>Jump to problem</button>
            {errors > 1 && <button type="button" onClick={() => show("problems")}>See all {errors}</button>}
          </>
        )}
      </div>
    </section>
  );
}

/** Keeps the selection of the scene and of the desk the same. */
function Sync({ onStem }: { onStem: (s: Stem | null) => void }) {
  const stem = useStem();
  const { desk } = useStudio();
  const selected = useDesk((v) => v.selected);
  const inScene = useSnap(stem, (s) => s.selected);
  const version = useSnap(stem, (s) => s.version);
  const own = useRef<string | null>(null);
  const lastScene = useRef(inScene);
  useEffect(() => {
    onStem(stem);
    return () => onStem(null);
  }, [stem, onStem]);
  useEffect(() => {
    const [section, key] = split(selected ?? "");
    const node = section === "nodes" ? stem.block.doc.nodes[key] : undefined;
    // A group has no shape of its own, so the rest of the scene steps back instead
    const group = node?.type === "group";
    if (section === "story") {
      const beat = stem.beats[+key];
      if (beat && stem.snap.beat !== beat.id) stem.goto(beat.id);
    } else if (stem.snap.beat === null || node) {
      const want = group ? [key] : [];
      const cur = stem.snap.focus;
      if (cur.length !== want.length || cur.some((x, i) => x !== want[i])) stem.focus(want);
    }
    own.current = node && !group ? key : null;
    if (stem.snap.selected !== own.current) stem.select(own.current);
  }, [selected, stem, version]);
  useEffect(() => {
    if (inScene === lastScene.current) return;
    lastScene.current = inScene;
    if (inScene === own.current) return;
    own.current = inScene;
    desk.select(inScene === null ? null : `nodes.${inScene}`);
  }, [inScene, desk]);
  return null;
}

/** What a reader has beside the scene. */
function Reader({ theme }: { theme: string }) {
  const stem = useStem();
  const doc = useSnap(stem, (s) => s.doc);
  const has = (o: object | undefined) => !!o && Object.keys(o).length > 0;
  const controls = Object.values(doc.params ?? {}).some((p) => !p.hidden);
  if (!controls && !has(doc.story) && !has(doc.plots) && !has(doc.equations) && !has(doc.readouts)) return <p className="st-quiet">Readers get controls, plots, values and a story here. Add parameters, plots or a story in the Model panel.</p>;
  return (
    <div data-slot="stem" data-scheme={theme} className="st-reader">
      {has(doc.story) && <div><StemStory /></div>}
      {controls && <div><StemControls /><StemReset /><StemPin /><StemPinned /></div>}
      {has(doc.plots) && <div><StemPlots /></div>}
      {has(doc.readouts) && <div><StemReadouts /></div>}
      {has(doc.equations) && <div><StemEquations /></div>}
    </div>
  );
}
