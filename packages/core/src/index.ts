export { compileBlock, compiled, infoOf, inLocale, StemError, validateDoc, type Block, type CReadout, type Info, type Words } from "./block.ts";
export { light, dark, type Theme } from "./look.ts";
export type { CLegend, Sign } from "./legend.ts";
export { applyPatch, diff, merge, print, type Patch } from "./patch.ts";
export { markerOf, samplePlot, stacks, ticks, ticksAcross, type CPlot, type Curves } from "./plot.ts";
export { bars, edges, inside, layout, open, seen, sizeOf, stretches, type Chart, type PointName } from "./chart.ts";
export type { Side } from "./side.ts";
export { onStems, register, stemById, stems } from "./registry.ts";
export { mountStage, type StageOptions } from "./stage.ts";
export { parseCite, Stem, type Answer, type Cite, type Edit, type Snap } from "./stem.ts";
export { esc, fmt, math, partText, pick, plain, texNow, texText, unitText, withUnit, type Part } from "./text.ts";
export type { CAsk, Shown } from "./story.ts";
export type * from "./types.ts";
export { UI, uiOf } from "./ui.ts";
export { aspectOf, phoneAspect } from "./layout.ts";
export type { Panel, Room } from "./float.ts";
/** Room for panels on the scene. It comes when it is asked for, because few blocks need it. */
export const roomFinder = () => import("./float.ts");
export { conversion, convert } from "./units.ts";
