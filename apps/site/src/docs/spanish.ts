/** The scene of the tutorial with a second language, for the page about translation. */
import { applyPatch, type StemDoc } from "@stemblocks/core";
import { firstBlock } from "./first-block.ts";

export function spanish(): StemDoc {
  const { story: _, ...doc } = applyPatch(firstBlock(4), {
    id: "docs-spanish",
    title: { en: "The spring always pulls to the middle", es: "El resorte siempre tira hacia el centro" },
    about: { en: "A block slides on a smooth table. One swing takes {T:2}.", es: "Un bloque se desliza sobre una mesa lisa. Una oscilación dura {T:2}." },
    params: { m: { label: { en: "Mass", es: "Masa" } }, k: { label: { en: "Stiffness", es: "Rigidez del resorte" } }, A: { label: { en: "Start", es: "Posición inicial" } } },
    nodes: { force: { label: { en: "force", es: "fuerza" } } },
  });
  return doc as StemDoc;
}
