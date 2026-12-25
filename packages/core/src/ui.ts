/**
 * Where the parts of the interface stand. A document says it in `ui`, a page in the prop `ui` of a
 * block, and the page has the last word. What nobody says is as in DEFAULTS.
 */
import type { StemDoc, Ui, UiBox, UiPart, UiPlace } from "./types.ts";

const DEFAULTS: Record<UiPart, UiPlace> = {
  title: "above", views: "above", mini: "over", keys: "box", player: "box", controls: "box", legend: "box", trials: "box", story: "beside", readouts: "more", plots: "more", equations: "more", units: "more",
};
export const UI = Object.keys(DEFAULTS) as UiPart[];
export type Placed = UiBox & { place: UiPlace; /** Nobody chose the place */ free: boolean };

const box = (x: UiPlace | UiBox | undefined): UiBox => (typeof x === "string" ? { place: x } : (x ?? {}));
export function uiOf(doc: StemDoc, part: UiPart, page?: Ui): Placed {
  const own = { ...box(doc.ui?.[part]), ...box(page?.[part]) };
  // A place on the scene is a wish to float there
  const floats = own.at !== undefined || own.x !== undefined || own.y !== undefined;
  return { ...own, ...(part === "trials" && own.open === undefined && { open: false }), place: own.place ?? (floats ? "over" : DEFAULTS[part]), free: own.place === undefined && !floats };
}
