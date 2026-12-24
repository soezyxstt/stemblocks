export { compileBlock, compiled, infoOf, inLocale, StemError, validateDoc, type Block, type CReadout, type Info, type Words } from "./block.ts";
export { light, dark, type Theme, type Tone } from "./look.ts";
export { applyPatch, diff, merge, print, type Patch } from "./patch.ts";
export { markerOf, samplePlot, ticks, type CPlot, type Curves } from "./plot.ts";
export { onStems, register, stemById, stems } from "./registry.ts";
export { mountStage, type StageOptions } from "./stage.ts";
export { parseCite, Stem, type Cite, type Edit, type Snap } from "./stem.ts";
export { esc, fmt, math, partText, pick, plain, texText, unitText, withUnit, type Part } from "./text.ts";
export type * from "./types.ts";
