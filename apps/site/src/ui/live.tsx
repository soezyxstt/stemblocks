/** Everything that runs a model. Load it with lazy(), so that a page without a model stays small. */
import "@stemblocks/react/styles.css";
import "../styles/live.css";
import { StemBlock, StemDock, StemPlayer, StemPlots, StemReadouts, StemRoot, StemStage, StemUnits, StemViews, useStem, type StemBlockProps, type StemDoc } from "@stemblocks/react";
import { use, useEffect } from "react";
import { docOf } from "../blocks.ts";
import { STILL } from "../stills.ts";
import { demoOf } from "../elements/demos.ts";
import { behind } from "./still.tsx";

/** One of the blocks of the library, with all its parts or without some of them. */
export function LiveBlock({ id, doc, still, ...props }: { id?: string; doc?: StemDoc; /** The picture of a document that is not in the library */ still?: string } & Omit<StemBlockProps, "doc" | "id">) {
  return id ? <Named id={id} {...props} /> : <StemBlock doc={doc!} style={still ? behind(still) : undefined} {...props} />;
}
function Named({ id, style, ...props }: { id: string } & Omit<StemBlockProps, "doc" | "id">) {
  return <StemBlock doc={use(docOf(id))} style={{ ...behind(STILL[id] ? `start-${id}` : id), ...style }} {...props} />;
}
/** Only the scene, playing from the moment that its picture shows. */
export function LiveScene({ id }: { id: string }) {
  return (
    <StemRoot doc={use(docOf(id))}>
      <figure data-slot="stem" data-preview="" style={behind(id)}><StemStage /></figure>
      <From t={STILL[id] ?? 0} />
    </StemRoot>
  );
}
export function From({ t }: { t: number }) {
  const stem = useStem();
  useEffect(() => {
    stem.seek(t);
    if (!stem.calm) stem.play();
  }, [stem, t]);
  return null;
}
/** A scene with its controls below, for a document that stands in the page. */
export function LiveDoc({ doc, still }: { doc: StemDoc; still?: string }) {
  return (
    <StemRoot doc={doc}>
      <figure data-slot="stem" data-stem={doc.id} style={still ? behind(still) : undefined}>
        <StemStage />
        {doc.time && <StemPlayer />}
        <StemViews />
        <StemDock parts={["controls", "legend"]} />
        <StemPlots />
        <StemReadouts />
        {doc.units && <StemUnits />}
      </figure>
    </StemRoot>
  );
}
/** The demo of an element without its controls. It turns once to show itself. */
export function LiveElement({ type }: { type: string }) {
  const doc = demoOf(type);
  return doc && (
    <StemRoot doc={doc}>
      <figure data-slot="stem" data-preview="" style={behind(`el-${type}`)}><StemStage /></figure>
      <Sway />
    </StemRoot>
  );
}
/** What moves in time plays. What does not, swings its first setting there and back. */
function Sway() {
  const stem = useStem();
  useEffect(() => {
    if (stem.duration) return stem.play();
    const own = Object.entries(stem.snap.doc.params ?? {}).find(([, p]) => !p.options);
    if (!own) return;
    const [name, p] = own;
    const [lo, hi] = [p.min ?? p.value, p.max ?? p.value];
    const half = Math.min(p.value - lo, hi - p.value) || (hi - lo) / 2;
    const mid = Math.min(hi - half, Math.max(lo + half, p.value));
    const begin = performance.now();
    let frame = requestAnimationFrame(function go(t) {
      const s = Math.max(0, t - begin) / 1000;
      stem.set({ [name]: mid + half * 0.9 * Math.sin(s * 1.9) + (p.value - mid) * Math.exp(-s * 3) }, 0);
      frame = requestAnimationFrame(go);
    });
    return () => cancelAnimationFrame(frame);
  }, [stem]);
  return null;
}
