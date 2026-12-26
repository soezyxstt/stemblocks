/**
 * A vocabulary: the node types of one field of study, and all that the rest of the library has to know
 * about them. The format, the scene, the legend and the Studio look a type up in the table of
 * `vocabularies.ts` and know no field of study by name. A new one is a file with a `Vocab` in it, and a
 * line in that table. Only `types` and `draw` are needed.
 */
import type { Kit } from "./circuit.ts";
import type { Compiled, Env, Fn, Scope } from "./expr.ts";
import type { Field, Fields } from "./form.ts";
import type { Keep } from "./hoist.ts";
import type { RGB, Tone } from "./look.ts";
import type { V3 } from "./math.ts";
import type { Program, Sim } from "./model.ts";
import type { Item, SceneProgram } from "./scene.ts";
import type { Part } from "./text.ts";
import type { SceneNode, StemDoc, Text } from "./types.ts";

/** The fields of a node, with every formula compiled. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Props = Record<string, any>;
/** Words in each language, "" for all of them */
export type Words = Record<string, Part[]>;

export type NodeType = {
  doc: string;
  fields: Fields;
  /** Fields that say the same thing, of which a node has only one */
  oneOf?: string[][];
  /** Names that its formulas may use, and that its drawing sets */
  locals?: readonly string[];
  /** The same, for running variables, which may not mean anything else in the document */
  counts?: readonly string[];
  /** A loop places machines, and a tracer goes from one to the next through a pipe */
  role?: "machine" | "pipe";
  /** Its mark in the legend, a square in the accent colour by default */
  sign?: "arrow" | "line" | "dot" | "area";
  tone?: Tone;
  /** All of its words count as one label */
  whole?: boolean;
  /** For the Studio: what a new one looks like in a scene about 1 wide, beside the needed fields */
  start?: Record<string, unknown>;
  /** Nodes that come along when there is none that it can name */
  with?: Record<string, SceneNode>;
  /** Other words that people look for */
  words?: string;
  /** Heading in the palette, the name of the vocabulary by default */
  group?: string;
};

/** A node, ready to be drawn. */
export type CNode = {
  id: string; type: string; raw: SceneNode; vocab?: Vocab; parent?: CNode; chain: CNode[]; scope: Scope;
  /** All nodes of the scene */
  all: ReadonlyMap<string, CNode>;
  loops: { slot: number; count: Fn }[]; lets: { slot: number; f: Fn }[];
  p: Props; deps: number[]; keep: Keep;
  /** Local names whose value belongs to the copy or the point, whatever the time */
  fixed: Set<number>;
  /** The local names of its type are fixed too */
  firm?: boolean;
  label?: Words; moves: boolean;
  /** Where its words stand, when the author says so */
  side?: (e: Env) => string | undefined;
  /** Which tone it takes, when `tone` is a formula */
  tone?: (e: Env) => Tone;
  /** Looks different in the flat view: a part with a symbol, or something that only one view shows */
  twofold: boolean; only?: "2d" | "3d";
};

/** A place, the way out of the part there, whether a line may leave it in any way, and the size of what is there. */
export type End = { at: V3; out?: V3; loose?: boolean; r?: number };

/** What a vocabulary can use while a node is compiled. */
export type Maker = {
  doc: StemDoc; program: Program; path: string;
  /** Slots that the node depends on */
  deps: Set<number>;
  err: (path: string, message: string, hint?: string) => void;
  formula: (src: unknown, path: string) => Fn;
  /** The place of a node or a port, as three formulas */
  place: (name: string, path: string) => Fn[];
  say: (text: Text | undefined, path: string) => Words | undefined;
  /** Another node, compiled first. This one is worked out again when that one changes */
  follow: (id: string) => CNode | undefined;
  /** Follows all nodes that its fields name, and reports the ones that do not fit */
  followAll: () => void;
  typeOf: (raw: SceneNode) => NodeType | undefined;
  /** Slots that these formulas use */
  slots: (xs: unknown) => number[];
  /** Whether a slot belongs to the document, and whether it changes while the run plays */
  known: (slot: number) => boolean; active: (slot: number) => boolean;
};
export type Linker = {
  program: Program;
  unitOf: (name: string) => string | undefined;
  /** The nodes that a node takes its place or its way from */
  uses: ReadonlyMap<string, ReadonlySet<string>>;
};

/** What the scene lends to a drawing. */
export type Draw = Kit & {
  scene: SceneProgram; sim: Sim;
  /** Opacity without the `opacity` of the node */
  fade: number;
  /** A question of the story waits for its answer */
  asking: boolean;
  width: number; small: boolean; coarse: boolean; locale: string;
  /** Sides of something round of this radius: no more than its size on the page can show */
  beads: (r: number) => number;
  /** Which copy of the node this is, from 1 */
  copy: number;
  /** Resolved tone for this copy, when `tone` is a formula or set */
  tone?: Tone;
  /** Words at a place, its label by default. A key keeps the words of one node apart */
  say: (at: V3, side: string, words?: string | Words, more?: { tone?: Tone; key?: string; alpha?: number; size?: number }) => void;
  stroke: (pts: number[], alpha: number, w: number, tone: Tone, dash?: boolean, color?: RGB) => void;
  /** What stays from frame to frame: for this copy, or under a name */
  home: () => object; stay: (key: string) => object;
  /** Draws other nodes at a given time (current time by default), without their labels */
  snapshot: (ids: readonly string[], t?: number) => Item[];
  /** World position of a node at a given time (current time by default) */
  where: (id: string, t?: number) => V3 | null;
  /** Everything that is drawn, for shapes that are not in the kit */
  out: Item[];
};

/** A row of the legend. Without a unit there is none. */
export type Row = { src: string[]; /** Its name */ label?: Text; /** Its name when the quantity has none */ or?: Text; unit?: string; tone?: Tone; /** Its sign says something. By default the row shows the size */ signed?: boolean };
/** What dragging a node changes */
export type Pull = { param: string; along: string; gain: number };
export type Layout = { doc: string; /** What the group adds to the nodes in it that have no place */ place?: (doc: StemDoc, group: string, typeOf: (n: SceneNode) => NodeType | undefined) => Record<string, Partial<SceneNode>> };
/** Something that a node works out for formulas, such as a run of an algorithm */
export type Work = { /** What is wrong with the values now */ valid?: (e: Env) => string | undefined; /** The field at fault. `run` when nothing is said */ at?: string;
  /** For a run that takes long. A page solves it in slices between two pictures, and all else waits for it */
  slow?: {
    /** A slot that changes when more of it is known. Everything that reads the run depends on it */
    slot: number;
    /** The moment up to which it is known, Infinity at the end */
    solved: (e: Env) => number;
    /** Works for about so many milliseconds. True while there is more to do */
    ahead: (e: Env, ms: number) => boolean;
  } };

export type Vocab = {
  name: string;
  types: Record<string, NodeType>;
  /** Values of `layout`, and more fields, for a group */
  layouts?: Record<string, Layout>;
  group?: Record<string, Field>;
  /** Functions for the formulas of the document, before these are compiled. They are named `<node>_<ending>` */
  model?: (doc: StemDoc, scope: Scope, compile: (src: unknown, path: string) => Compiled | null, err: (path: string, message: string) => void) => Map<string, Work>;
  gives?: readonly string[];

  // Compiling. In this order, and each only when it is there
  /** Defaults that follow from the whole document. Called once, then for each node */
  plan?: (doc: StemDoc) => (id: string, raw: SceneNode) => SceneNode;
  /** The node that carries this one, in place of its group */
  carrier?: (raw: SceneNode, c: Pick<Maker, "doc" | "path" | "err"> & { make: (id: string) => CNode | undefined }) => CNode | undefined;
  /** When these formulas do not change in time, what depends only on the local names is kept */
  frozen?: (raw: SceneNode) => unknown[];
  /** After the fields of the node are compiled */
  compile?: (n: CNode, c: Maker) => void;
  /** After all nodes are compiled. For nodes that share a scale, or go round each other */
  link?: (nodes: readonly CNode[], c: Linker) => void;

  // Places, in the space of the node. Without these: from, to and mid for what has two ends
  ports?: (n: CNode) => readonly string[] | undefined;
  place?: (n: CNode, port: string | undefined, e: Env) => End | null | undefined;
  /** The way of a pipe or a wire, in its group */
  way?: (n: CNode, e: Env) => V3[] | null;
  /** The way inside a part from one port to another */
  through?: (n: CNode, a: string, b: string, e: Env, flat: number) => V3[];

  /** Its size follows the screen and not the scene, so the picture is measured until it settles */
  screen?: (n: CNode) => boolean;
  /** Draws both looks. At `kit.flat` 1 it is a drawing: the standard symbol of the field, if there is one. See "Every element has a 2D look" in AGENTS.md */
  draw: (n: CNode, kit: Draw) => void;
  /**
   * Types that turn from the solid thing into the drawing by themselves, bit by bit with `flat`, or all of them. For the
   * others the scene fades from the look at 0 into the look at 1, and does not ask for anything between.
   */
  turns?: true | readonly string[];
  /** Optional post-pass over all drawn items of a frame */
  post?: (nodes: readonly CNode[], items: Item[], e: Env, o: { width: number; flat: number }) => Item[];

  // Readers
  legend?: (n: CNode, /** Its label, when that is a plain name */ name?: Text) => Row[];
  /** Values that a reader and an agent can read off it. A secret one is hidden while a question waits */
  reads?: (n: CNode) => { src: string; unit?: string; secret?: boolean }[];
  /** Where a hand takes hold of it, when that is not its own place */
  hold?: (n: CNode, stay: (key: string) => object | undefined) => V3;
  pulls?: (doc: StemDoc, id: string) => Pull[];
  /** New values for its parameters when a hand holds it on a line of sight, given in its own space. In place of the straight way of `pulls` */
  reach?: (doc: StemDoc, n: CNode, from: V3, dir: V3, e: Env, /** Works out the variables again after a parameter in a copy of `e` has changed */ fill?: (e: Env) => void) => Record<string, number> | null;
};
