/** All vocabularies. A new field of study is one more line here, and the file that it names. */
import { axes } from "./axes.ts";
import { basics } from "./basics.ts";
import { circuits } from "./circuit.ts";
import { compartments } from "./compartment.ts";
import { maps } from "./fieldmap.ts";
import { soils } from "./grains.ts";
import { graphs } from "./graph.ts";
import { earth } from "./ground.ts";
import { labware } from "./labware.ts";
import { living } from "./living.ts";
import { marks } from "./marks.ts";
import { matters } from "./matter.ts";
import { optics } from "./optics.ts";
import { plants } from "./plant.ts";
import { probes } from "./probe.ts";
import { processes } from "./process.ts";
import { lines } from "./queue.ts";
import { signals } from "./signal.ts";
import { stats } from "./stats.ts";
import { structures } from "./structure.ts";
import type { Vocab } from "./vocab.ts";

/** In the order in which the documentation and the Studio show them */
export const VOCABS: readonly Vocab[] = [basics, signals, circuits, plants, processes, structures, graphs, lines, stats, axes, marks, maps, probes, compartments, living, earth, soils, labware, matters, optics];

const table = new Map(VOCABS.flatMap((v) => Object.keys(v.types).map((type) => [type, v] as const)));
/** The vocabulary that a type belongs to. None for the basic shapes and marks, which scene.ts draws itself. */
export const vocabOf = (type: string): Vocab | undefined => table.get(type);

/**
 * Calls back for a vocabulary that comes later. Here all of them are there from the start. The site puts another file in
 * the place of this one, which loads a vocabulary with the first document that needs it.
 */
export const later = (_: (v: Vocab) => void): void => {};
