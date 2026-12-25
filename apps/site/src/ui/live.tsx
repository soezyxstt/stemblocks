/** Everything that runs a model. Load it with lazy(), so that a page without a model stays small. */
import "@stemblocks/react/styles.css";
import "../styles/live.css";
import { StemBlock, StemDock, StemPlayer, StemPlots, StemReadouts, StemRoot, StemStage, StemUnits, StemViews, useStem, type StemBlockProps, type StemDoc } from "@stemblocks/react";
import { use, useEffect } from "react";
import { docOf } from "../blocks.ts";
import { needs } from "../needs.ts";
import { startOf, STILL } from "../stills.ts";
import { behind } from "./still.tsx";

/** One of the blocks of the library, with all its parts or without some of them. */
export function LiveBlock({ id, doc, still, ...props }: { id?: string; doc?: StemDoc; /** The picture of a document that is not in the library */ still?: string } & Omit<StemBlockProps, "doc" | "id">) {
  if (id) return <Named id={id} {...props} />;
  use(needs(doc));
  return <StemBlock doc={doc!} style={still ? behind(still) : undefined} {...props} />;
}
function Named({ id, style, ...props }: { id: string } & Omit<StemBlockProps, "doc" | "id">) {
  return <StemBlock doc={use(docOf(id))} style={{ ...behind(startOf(id)), ...style }} {...props} />;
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
  use(needs(doc));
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
