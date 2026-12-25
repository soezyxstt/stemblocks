/** The demos of all elements, for the pictures that wake up in the list of elements. */
import { StemRoot, StemStage, useStem } from "@stemblocks/react";
import { use, useEffect } from "react";
import { demoOf } from "../elements/demos.ts";
import { needs } from "../needs.ts";
import { behind } from "./still.tsx";

/** The demo of an element without its controls. It turns once to show itself. */
export function LiveElement({ type }: { type: string }) {
  const doc = demoOf(type);
  use(needs(doc));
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
