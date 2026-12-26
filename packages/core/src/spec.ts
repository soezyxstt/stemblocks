/**
 * The contract of a document, in one table. The validator, the JSON Schema and the reference
 * for agents all come from here, so they cannot disagree.
 */
import { nearest } from "./expr.ts";
import { DASH, DRAWN, ENDS, expr, f, FINISH, freeSide, freeTone, LABEL_SIZE, list, map, MAPS, MATERIALS, node, obj, one, PAINT, place, req, side, text, TIP, TIP_SIZE, TONES, vec, type Field, type Fields } from "./form.ts";
import { BESIDE, LAYOUT_DOCS, LAYOUT_FIELDS } from "./layout.ts";
import type { Issue } from "./types.ts";
import type { NodeType, Vocab } from "./vocab.ts";
import { later, VOCABS } from "./vocabularies.ts";

export { MAPS, MATERIALS, TONES, type Field, type Fields } from "./form.ts";

const over = (n: string, count = 1) => req({ ...map(list(expr(), "[from, to] or [from, to, steps]", { min: 2, max: 3 }), n), min: count, max: count });
const curve = (names: string) => obj({ over: over('The running variable and its limits: { "s": [0, "L", 60] }'), at: req(list(expr(), `${names} in the running variable`, { min: 2, max: 3 })) }, "A curve");

const AXIS = one(["x", "y", "z"], "Direction of the long axis, y by default");

const ROW = obj({
  value: req(expr("A name of the model or a formula")), label: text("Its name. That of the value by default"), tex: f("string"), unit: f("string", "Found from the formula by default"),
  digits: f("number", "Significant digits, 3 by default"), tone: one(TONES), sign: one(["arrow", "line", "dot", "area"], "The mark in front of it"),
});

export const UI_PARTS = ["title", "views", "mini", "keys", "player", "controls", "legend", "trials", "story", "readouts", "plots", "equations", "units"] as const;
const PLACES = one(["above", "box", "over", "beside", "below", "more", "none"], "box: under the scene, in its box. over: floats on the scene. more: folded away at the end. none: left out");
const UI_BOX: Field = {
  ...obj({
    place: PLACES, at: one(["auto", "top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"], "Where it floats. auto, the default: where the scene is empty over the whole run, or below the scene when it is full"),
    x: f("number", "Left edge as a share of the width of the scene, 0 to 1, in place of `at`"), y: f("number", "Upper edge as a share of its height"),
    width: f("number", "Pixels"), height: f("number", "Pixels. What does not fit scrolls"), size: one(["small", "medium", "large"], "Of its words and controls"), columns: f("number"),
    order: f("number", "Among the parts at the same place, low first"), open: f("bool", "false starts folded"), fold: f("bool", "false: always open, without the button that folds it"), move: f("bool", "false: readers cannot drag it over the scene"),
  }),
  or: PLACES,
};

/** The name of a parameter that a hand changes. One object, so that renaming knows it wherever it stands */
const PARAM_NAME: Field = f("string", "The parameter that dragging changes");
export const COMMON: Fields = {
  in: node(["group"], "The group this belongs to"),
  about: text("What this is and what it does here. Readers and agents both see it"),
  at: place("Position. It can be another node or a port of one: \"joint\", \"pump.out\", \"beam.from\". It then follows that node. Or beside a node: { \"right\": \"pump\" }", { or: BESIDE }),
  rot: vec("Turn about x, y and z, in radians, applied x first"),
  aim: vec("Turns the local x axis towards this direction"),
  scale: f("expr", "Size factor, or one for each axis", { or: vec() }),
  legend: { ...expr('The value it stands for, in the legend under the picture: a name such as "v". "none" leaves it out. Arrows with a unit and machines with `energy` have a row by themselves'), or: ROW },
  show: expr("0 hides, 1 shows, values between fade"),
  only: one(["2d", "3d"], "Drawn only in the flat view (2d), or only in the others (3d). For a bench under a circuit, or a name that one view needs"),
  outline: f("bool", "false leaves out the edge that a basic shape has in the 2d view. For shapes of one colour that together make one thing, such as the bones of a hand. A group passes it on"),
  repeat: map(expr(), 'Copies: { "i": 12 } makes i run from 0 to 11. Two names make a grid'),
  let: map(expr(), "Helper values for each copy, in order"),
  explode: vec("How far it moves when the reader takes the model apart"),
  cut: {
    ...obj({
      at: vec("A point of the plane, or of the edge of the wedge, in the scene. The node's own origin by default"),
      normal: vec("Keeps the side this points to, in the scene. [0, 0, -1] by default: the front half goes. A wedge opens the other way"),
      wedge: expr("Takes out a slice of this angle, in radians, in place of a half: \"pi/2\" opens a quarter"),
      axis: one(["x", "y", "z"], "The edge of the wedge, y by default"),
      amount: expr("0 is whole, 1 is cut all the way. A parameter here makes the cut a slider, and a story can move it"),
      drag: f("bool", "A tab on its rim, for a hand to pull the plane. `amount` follows from one parameter with `min` and `max`. Use it where the cut opens something worth seeing. Not in the 2d view"),
      local: f("bool", "`at` and `normal` are those of the node, so the cut moves and turns with it"),
      face: one(["hatch", "part", "plain"], "The face of the cut. hatch: copper with lines, by default. part: the colour of each part with lines, turned from one part to the next. plain: copper without lines"),
      tone: one(TONES, "Another colour for the face"),
      gap: expr("From one line of the face to the next, in the scene"),
      angle: expr("Slant of those lines, in radians"),
    }, "Opens it with a plane or a wedge, and closes the face. Lines and labels stay. Groups pass it on. \"none\" keeps a part in such a group whole"),
    or: one(["none"]),
  },
  style: { ...f("string", "A style of `styles`, or several: the later one wins. A group passes it on to what is in it. What the node says itself always wins", { style: true }), or: list(f("string", undefined, { style: true })) },
  finish: FINISH,
  drag: obj({
    param: PARAM_NAME,
    tip: { ...list(PARAM_NAME, "On an arrow: the reader takes its free end, and turns and stretches it. true finds the parameters behind `vec` and `len`. When there are more than two, name one or two: a length and an angle, or two components. Each needs `min` and `max`", { min: 1, max: 2 }), or: f("bool") },
    along: one(["x", "y", "z", "turn"], "Direction of the drag in the scene, x by default. turn: angle about the node's own origin, seen from the front"),
    handle: vec("Where the handle sits, from the node's origin"),
    gain: f("number", "Change of the parameter for one unit of distance, 1 by default"),
  }, "Lets the reader move it by hand"),
};

const GROUP: Record<string, Field> = {};
const LAYOUTS: Record<string, string> = {};
const forGroups = (v: Vocab) => {
  for (const [k, l] of Object.entries(v.layouts ?? {})) LAYOUTS[k] = l.doc;
  // Two vocabularies may use one field of a group. Then each says what it is for
  for (const [k, x] of Object.entries(v.group ?? {})) GROUP[k] = GROUP[k] ? { ...GROUP[k], doc: `${GROUP[k].doc} ${x.doc}` } : x;
};
VOCABS.forEach(forGroups);
Object.assign(LAYOUTS, LAYOUT_DOCS);
Object.assign(GROUP, LAYOUT_FIELDS);
LAYOUTS.table = "table: it faces the reader in 2d and lies down in 3d, so that its z points up. For maps that rise";

const layoutField = () => one(Object.keys(LAYOUTS), Object.values(LAYOUTS).filter(Boolean).join(" "));

/** Every type of node: the basic shapes and marks, and those of the vocabularies */
export const NODES: Record<string, NodeType> = {
  group: {
    doc: "Moves, turns and repeats what is `in` it. With `layout` it also places its machines, gates or blocks.",
    fields: {
      layout: layoutField(), ...GROUP,
      magnify: obj({
        on: req(place("The spot that is looked at, in the scene. A ring marks it")),
        r: expr("Radius of the ring, in the scene"),
        at: req(place("Middle of the round picture, in the scene. On a phone it stands below the scene, unless `below` is false")),
        size: req(expr("Radius of the round picture, in the scene")),
        label: text("Words below the round picture. Say here how much is enlarged or exaggerated"),
        drag: PARAM_NAME,
        below: f("bool", "false keeps the round picture at `at` on a phone too, where it has free room beside the object. Then the scene stays low and the words of the story fit below it"),
      }, "Makes the group a zoom lens: what is in it is a small world, drawn only in a round picture beside the object. There the middle is [0, 0, 0] and the radius is 1. Let its parts follow from the value of the model at the spot. `drag` names the parameter that `on` follows from, and a reader then moves the ring"),
    },
  },
  box: { doc: "A block with softened edges.", fields: { size: req(vec("Width, height, depth")), round: expr("Edge radius"), ...PAINT } },
  sphere: { doc: "A ball. With `repeat` it is the bead for flows, clouds and particles.", fields: { r: req(expr("Radius")), ...PAINT } },
  cylinder: {
    doc: "A rod, disc or pipe, from `from` to `to`, or centred at `at` with height `h`.",
    fields: { r: req(expr("Radius")), h: expr("Length, when there is no from and to"), axis: AXIS, from: place("One end"), to: place("Other end"), inner: expr("Radius of the bore"), arc: f("span", "[start, sweep] in radians, to leave it open"), ...PAINT },
    oneOf: [["h", "from"], ["axis", "from"]],
  },
  lathe: {
    doc: "A profile turned about an axis: flanges, domes, pistons, nozzles.",
    fields: { profile: req(f("list", "Points [radius, height], or a curve", { of: f("point"), min: 2, or: curve("[radius, height]") })), axis: AXIS, arc: f("span", "[start, sweep] in radians"), ...PAINT },
  },
  extrude: {
    doc: "A flat outline with thickness: links, plates, gears, brackets. The outline is in x and y, the thickness is centred on z.",
    fields: {
      points: list(f("point"), "Corners of the outline", { min: 3 }),
      curve: curve("[x, y]"),
      link: obj({ length: req(expr("Between the two eyes")), r0: req(expr("Radius at the origin")), r1: req(expr("Radius at the far end")) }, "Two eyes joined by tangents"),
      rect: obj({ w: req(expr()), h: req(expr()), round: expr("Corner radius") }, "A rectangle centred on the origin"),
      disc: expr("Radius of a round plate"),
      holes: list(obj({ at: f("point", "Centre, the origin by default"), r: req(expr("Radius")), count: expr("Copies around the origin"), ring: expr("Radius of the circle those copies lie on") }), "Round holes"),
      depth: req(expr("Thickness")),
      ...PAINT,
    },
    oneOf: [["points", "curve", "link", "rect", "disc"]],
  },
  sweep: {
    doc: "An outline carried along a path: beams that bend, shafts that twist, rails, ducts. The outline is [across, up] and stands upright on the path; use a few dozen steps so that it bends smoothly.",
    fields: {
      path: req(curve("[x, y, z]")),
      points: list(f("point"), "Corners of the outline", { min: 3 }),
      curve: curve("[across, up]"),
      rect: obj({ w: req(expr()), h: req(expr()), round: expr("Corner radius") }, "A rectangle centred on the path"),
      disc: expr("Radius of a round section"),
      twist: expr("Turn of the outline in radians, in the running variable of the path"),
      size: expr("Size factor, in the running variable of the path"),
      ...PAINT,
      color: expr("A value shown as colour. May use the running variable of the path, and px (across) and py (up) in the outline"),
    },
  },
  tube: { doc: "A round wire or pipe along a path.", fields: { points: list(place(), "Points of the path", { min: 2 }), curve: curve("[x, y, z]"), r: req(expr("Radius")), closed: f("bool"), ...PAINT }, oneOf: [["points", "curve"]] },
  surface: {
    doc: "A sheet over two variables. `color` may use them.",
    fields: { over: over('Two running variables: { "r": [0, 1, 12], "th": [0, "tau", 48] }', 2), point: req(vec("[x, y, z] in the two variables")), grid: f("bool", "Draws the lines where one variable is constant"), ...PAINT },
  },
  arrow: {
    doc: "A vector: force, velocity, field. Tail at `at`, unless `head` is true.",
    fields: { vec: req(vec("Components, in the unit of the quantity")), len: expr("Length in the scene for one unit of the quantity, 1 by default"), head: f("bool", "The tip, not the tail, is at `at`"), r: expr("Radius of the shaft"), body: node([], "The body this force acts on, for free-body diagrams"),
      labelAt: one(["tip", "middle", "tail"], "Where along the arrow its label stands, past the tip by default"),
      side: freeSide('Side of the label. By default it is chosen so that it keeps off lines and other words. A word, or a formula such as "F < 0 ? left : right"'), tip: TIP, tipSize: TIP_SIZE, ...PAINT },
  },
  spring: { doc: "A coil spring between two points.", fields: { ...ENDS, r: expr("Radius of the coil"), wire: expr("Radius of the wire"), turns: f("number", "8 by default"), ...PAINT } },
  damper: { doc: "A dashpot between two points: cylinder, piston and rod.", fields: { ...ENDS, r: expr("Radius of the cylinder"), ...PAINT } },
  flow: {
    doc: "Charge that moves along a path, as beads. Its speed follows the current, and it goes back when the current does. End the path at a gap that charge cannot cross.",
    fields: { along: list(place(), "The parts and wires it runs through, in this order: [\"source\", \"w1\", \"diode\", \"w2\"]. Through a part with ports name both: \"q.collector\", \"q.emitter\"", { min: 1 }), points: list(place(), "Points of the path, with right angles between them as in a wire", { min: 2 }), curve: curve("[x, y, z]"), closed: f("bool", "Goes round and round"), moved: req(expr("How far the beads have gone: the charge that has passed, times a length for one unit of it")), gap: expr("From one bead to the next"), r: expr("Radius of the beads"), size: expr("Size factor of each bead. May use its place px, py and pz, to leave out beads in an open switch"), tone: freeTone("current by default"), opacity: expr("0 to 1") },
    oneOf: [["points", "curve", "along"]],
  },
  line: { doc: "A thin line, always as wide on screen.", fields: { points: list(place(), "Corners", { min: 2 }), curve: curve("[x, y, z]"), width: f("number", "In pixels, 1.5 by default"), dash: DASH, closed: f("bool"), tone: freeTone(), color: expr("A value for each point, may use the running variable"), map: one(MAPS), range: f("span"), opacity: expr() }, oneOf: [["points", "curve"]] },
  trail: {
    doc: "The path of `at`: where it has been over the last `last` seconds, optionally faded with age, and where it will go as a dashed line with `future`.",
    fields: {
      last: expr("Seconds of past path to keep, everything since the start by default"),
      future: f("expr", "Seconds ahead to draw as a dashed path, or true for the whole rest of the run", { or: f("bool") }),
      fade: f("expr", "Fade older parts of the trail with age: true (or 1) fades the tail out, 0 keeps it solid", { or: f("bool") }),
      width: f("number", "Line width in pixels, 2 by default"),
      dash: DASH,
      tone: freeTone("velocity by default"),
      color: expr("A value shown as colour along the trail, through `map` over `range`"),
      map: one(MAPS),
      range: f("span"),
      opacity: expr("0 to 1"),
      side: side("Where its label stands"),
    },
  },
  stream: {
    doc: "A field line: follows `field` from `at`. The field uses px, py and pz.",
    fields: { field: req(vec("Direction at the point (px, py, pz)")), length: req(expr("Length of the line")), steps: f("number", "80 by default"), beads: f("number", "Beads that travel along it"), speed: expr("Distance the beads travel in one second"), r: expr("Radius of the beads"), stop: expr("Ends the line where this is not 0"), width: f("number"), tone: freeTone(), color: expr("May use px, py and pz"), map: one(MAPS), range: f("span"), opacity: expr() },
  },
  angle: { doc: "An arc that shows an angle or a turning moment, in the local x-y plane.", fields: { from: req(expr("Radians from the x axis")), to: req(expr("Radians")), r: req(expr("Radius")), arrow: f("bool", "Arrowhead at the end"), width: f("number"), tone: freeTone(), opacity: expr() } },
  dimension: { doc: "A dimension line with end marks, as on a drawing.", fields: { ...ENDS, offset: vec("Moves the line away from what it measures"), tone: freeTone(), opacity: expr() } },
  label: { doc: "Words, a symbol or a value in the scene. It stays upright and readable.", fields: { text: text("Text. $...$ is maths, \\$ a dollar sign, {name} is a value"), tone: freeTone(), side: { ...one(["center", "left", "right", "top", "bottom"], "Where the words sit, seen from the point. A word, or a formula such as \"x < 0 ? left : right\""), or: expr() } } },
  ...Object.assign({}, ...VOCABS.map((v) => v.types)),
};
// A label can sit on anything
const withLabels = (types: Record<string, NodeType>) => {
  for (const [k, n] of Object.entries(types)) if (k !== "group") {
    if (k !== "label") n.fields.label ??= text("Words next to it. $...$ is maths, \\$ a dollar sign, {name} is a value");
    n.fields.labelSize ??= LABEL_SIZE;
  }
};
withLabels(NODES);
later((v) => {
  forGroups(v);
  Object.assign(GROUP, LAYOUT_FIELDS);
  Object.assign(NODES.group.fields, GROUP);
  NODES.group.fields.layout = layoutField();
  withLabels(v.types);
  Object.assign(NODES, v.types);
});

/** What a style can say. Each node takes what its type knows. */
export const STYLE: Fields = {
  tone: PAINT.tone, material: PAINT.material, finish: FINISH, map: PAINT.map, opacity: PAINT.opacity,
  width: f("number", "Of lines, in pixels"), dash: DASH, labelSize: LABEL_SIZE, tip: TIP, tipSize: TIP_SIZE,
  hatch: obj({ face: (COMMON.cut.fields!).face, tone: COMMON.cut.fields!.tone, gap: COMMON.cut.fields!.gap, angle: COMMON.cut.fields!.angle }, "The face of a cut, for nodes that have one"),
  about: text("What it is for"),
};

/** What an input of an own part can be, and how it is written */
export const KINDS: Record<string, Field> = {
  number: expr("A number or a formula"), place: place("Three numbers, or a node such as \"pump.out\""), text: text("Words. {name} in a text of the part puts them there"),
  tone: one(TONES, "A colour of meaning"), material: one(MATERIALS, "A material"), word: f("any", "Any other plain value, such as \"left\" or true"),
};
/**
 * Whether a field of this type is the common one. A type may use its name for something of its own: the `scale`
 * beside a map is a place, the `drag` on grains is a friction. A place stays a place, in whatever way it is given.
 */
export const isCommon = (type: string, k: string): boolean =>
  Object.hasOwn(COMMON, k) && (k === "at" || !Object.hasOwn(NODES, type) || !Object.hasOwn(NODES[type].fields, k) || NODES[type].fields[k].t === COMMON[k].t);
/** Names that an input cannot have: every node has these fields */
export const TAKEN = new Set(["type", ...Object.keys(COMMON)]);
export const inputKind = (x: unknown): string => (isObj(x) && typeof x.kind === "string" ? x.kind : "number");
const made = new WeakMap<object, NodeType>();
/** An own part as a type of node. */
export function ownType(doc: unknown, name: unknown): NodeType | undefined {
  const parts = isObj(doc) ? doc.parts : undefined;
  if (typeof name !== "string" || !isObj(parts) || !Object.hasOwn(parts, name) || Object.hasOwn(NODES, name)) return undefined;
  const def = parts[name];
  if (!isObj(def)) return undefined;
  let t = made.get(def);
  if (!t) {
    const say = (v: unknown) => (typeof v === "string" ? v : isObj(v) ? String(v.en ?? Object.values(v)[0] ?? "") : "");
    const fields = Object.fromEntries(Object.entries(isObj(def.inputs) ? def.inputs : {}).map(([k, x]): [string, Field] => {
      const q = isObj(x) ? x : { value: x };
      const doc = [say(q.label), q.unit ? `in ${String(q.unit)}` : "", say(q.about), q.value === undefined ? "" : `${JSON.stringify(q.value)} by default`].filter(Boolean).join(". ");
      return [k, { ...(KINDS[inputKind(x)] ?? KINDS.number), doc, req: q.value === undefined }];
    }));
    made.set(def, (t = { doc: say(def.about) || `A part of this document`, fields: { ...fields, label: fields.label ?? text("Words next to it, at the port `label` if there is one") } }));
  }
  return t;
}
export const typeIn = (doc: unknown, name: unknown): NodeType | undefined => (typeof name === "string" && Object.hasOwn(NODES, name) ? NODES[name] : ownType(doc, name));
/** The words that a field accepts in this document: those of the format, and its own tones and maps. */
export function choices(doc: unknown, f: Field): readonly string[] {
  const own = isObj(doc) ? (f.values === TONES ? doc.tones : f.values === MAPS ? doc.maps : undefined) : undefined;
  return isObj(own) ? [...new Set([...f.values!, ...Object.keys(own)])] : (f.values ?? []);
}

const SYMBOL: Fields = { label: text("Name for readers"), tex: f("string", "Symbol in TeX, as in \\omega_n"), unit: f("string", 'Unit, as in "N/m". Formulas are checked with it'), about: text("Meaning") };
const NUMS = map(f("number"));

const END = obj({ value: expr("Held at this value"), slope: expr("Given this slope, du/dx. 0 lets nothing through"), to: expr("Coupled to surroundings at this value"), by: expr("How strongly, with `to`: h/k for a wall in air"), open: f("bool", "A wave leaves without coming back") }, "What happens at this end. Held at 0 by default");

/** The row of an own part. Its tone may be an input, which is looked at when the part is used */
const PART_ROW: Field = { ...ROW, fields: { ...ROW.fields, tone: { ...ROW.fields!.tone, doc: "A tone, or an input that is one. By default the first input that is one", or: f("string") } } };

/** Compared with the setting around it */
const PIN = (doc: string) => obj({
  set: map(f("number"), "Parameters that differ from the setting it is compared with. Without it, the pin is that setting itself, and the controls move away from it"),
  label: text("What this setting is called, such as \"Thin wall\". By default its values are named"),
  scene: f("bool", "false: only in the charts and beside the values. true: in the scene even when many parts change. By default a crowded scene leaves it out"),
}, doc);

/** Its formulas know k, the number of the run: see walk.ts */
export const VARY = map(expr(), 'The parameters that differ, each with a formula in k, the number of the run from 0: { "seed": "seed + 1 + k" }, { "m": "m*(1 + 0.1*randn(k))" }. It may read the parameters of now');
const ENSEMBLE = (doc: string) => obj({
  runs: req(f("number", "How many, 2 to 24. About ten show a spread")),
  vary: req(VARY),
  nodes: list(node(DRAWN, "A node"), "What of the scene is drawn for every run, pale: usually one trail and the thing that leaves it. Without it only the charts show the runs"),
  label: text("What the runs are, such as \"12 patients\""),
}, doc);

export const DOC: Fields = {
  $schema: f("string"),
  stem: req(f("number", "Version of the format: 1")),
  id: req(f("string", "Kebab case")),
  title: req(text("The phenomenon, not the topic")),
  about: req(text("What it shows, in one or two sentences. Read aloud by screen readers")),
  topics: list(f("string")),
  params: map(obj({ value: req(f("number", "Where it starts")), min: f("number", "Needed, with max, unless there are options or it is hidden"), max: f("number"), step: f("number"), options: list(obj({ value: req(f("number")), label: req(text()) }), "A choice instead of a slider"), control: one(["both", "slider", "field"], "A slider with a field to type in by default, or one of the two"), hidden: f("bool", "No control for readers, except in a beat that names it in `show`"), ...SYMBOL }), "What a reader can change"),
  vars: map({ ...obj({ expr: req(expr()), ...SYMBOL }), or: expr() }, "Named formulas. Order does not matter"),
  fns: map(obj({ args: req(list(f("string"))), expr: expr("Use either expr or table"), about: text(),
    table: obj({ x: req(list(f("number"))), y: req(list(f("number"))), input: req(f("string")), output: req(f("string")) }, "Linear interpolation, one argument. Give increasing x and matching y, with units. No extrapolation.") }), "Functions, for shapes and curves"),
  states: map(obj({ init: req(expr("Value at t = 0")), rate: req(expr("Its derivative")), count: f("number", "Makes it a row of this many values: cells of a wall, masses of a chain, points of a wave. Read one as T[i]; T[2.5] lies halfway between two"), index: f("string", "Name of the running number inside init and rate, i by default"), live: f("bool", "Adds up while playing and never jumps when a parameter changes. For the phase of flows"), ...SYMBOL }), "Quantities that follow a differential equation"),
  fields: map(obj({
    kind: req(one(["heat", "wave", "quantum"], "heat: du/dt = d/dx(c du/dx) + v. wave: d2u/dt2 = c^2 d2u/dx2 + v - damp du/dt. quantum: i dpsi/dt = -c/2 d2psi/dx2 + v psi, where c is hbar/m and v the potential over hbar")),
    over: req({ ...map(f("span"), 'The place and its two ends: { "x": [0, "L"] }'), min: 1, max: 1 }),
    n: f("number", "Points along it, 200 by default, at most 1200. A quantum wave needs 12 or more for each wavelength"),
    c: req(expr("Diffusivity, speed of the wave, or hbar/m. May use the place, so layers of materials work, except in quantum")),
    v: expr("Source, load or potential. May use the place and t"),
    damp: expr("Damping of a wave"),
    start: req({ ...list(expr(), "Two values: the start and the speed at the start of a wave, or the real and the imaginary part", { min: 2, max: 2 }), or: expr("The values at t = 0, in the place") }),
    left: END, right: END, ...SYMBOL,
  }), "Values along a line that change with time, solved for you. A heat or wave field T is read as T(x) and T_x(x), its slope, a wave also as T_t(x). A quantum field psi is read as psi_re(x), psi_im(x) and psi_p(x), the chance per length"),
  lists: map(obj({
    count: req(f("number", "How many values, a whole number up to 2000. It cannot be a formula: to use fewer, read only the first ones")),
    index: f("string", "Name of the running number inside expr, i by default. It starts at 0"),
    expr: req(expr("One value. It may read parameters, formulas that do not change with time, other lists, and its own earlier values")), ...SYMBOL,
  }), "Numbers worked out once for each setting, such as 500 random draws: { \"draw\": { \"count\": 500, \"expr\": \"rand(i)\" } }. Read one as draw[i], add them up with sum(k, 0, 499, draw[k])"),
  events: list(obj({
    when: req(f("string", "Acts when this crosses zero")), dir: one(["up", "down", "any"], "Direction of the crossing, down by default"), set: req(map(expr(), "New values of states")),
    label: text("Short name on the time bar, and beside the speed when play slows here"),
    slow: { ...f("bool", "false keeps normal speed here; true or a speed factor slows here"), or: f("number", "Speed factor while slowed, between 0.05 and 1") },
    about: text(),
  }), "Impacts, switches, stops"),
  time: obj({
    duration: req(expr("Length of the run, in the unit of t. It may be a formula of the parameters: \"3*T\"")), rate: f("number", "Units of t for one real second, 1 by default"), maxStep: f("number", "Longest step of the solver. Only for events that are over in less than a thousandth of the run"), tol: f("number", "Largest error of one step of the solver, for each state beside its size and 1. 1e-8 by default. 0.001 solves a run of many bodies several times faster, when it is only looked at. Not for a run whose numbers must be exact"), loop: f("bool", "true by default"), autoplay: f("bool", "true by default"),
    slow: {
      ...obj({
        factor: f("number", "Speed factor while slowed, between 0.05 and 1 (0.2 by default)"),
        span: f("number", "Length of the slowed window, in the unit of t"),
        before: f("number", "Time before the moment where slowing begins, in the unit of t"),
        after: f("number", "Time after the moment before normal speed returns, in the unit of t"),
        events: f("bool", "false slows only at `moments`, not at solver events"),
      }, "Slows play briefly around events and named moments. Off by default"),
      or: { ...f("bool", "true slows at events and moments; false switches slowing off"), or: f("number", "Speed factor while slowed, between 0.05 and 1") },
    },
    moments: list(obj({
      at: req(expr("Time of the moment, in the unit of t. May use parameters")),
      label: req(text("Short name on the time bar")),
      slow: { ...f("bool", "false keeps normal speed here; true or a speed factor slows here"), or: f("number", "Speed factor while slowed, between 0.05 and 1") },
      span: f("number", "Length of the slowed window here, in the unit of t"),
      before: f("number", "Lead-in before this moment, in the unit of t"),
      after: f("number", "Follow-through after this moment, in the unit of t"),
      about: text(),
    }), "Named moments on the time bar, in addition to solver events"),
    label: text(), tex: f("string"), unit: f("string", "s by default"),
  }),
  view: obj({
    mode: one(["2d", "iso", "3d"], "Opening view, 3d by default"),
    modes: list(one(["2d", "iso", "3d"]), "Views on offer"),
    center: list(f("number"), "Point in the middle of the picture. Leave center and width out: the whole run is measured and framed", { min: 3, max: 3 }),
    width: f("number", "Scene units across the picture"),
    aspect: f("number", "Width over height, 1.6 by default"),
    phone: f("number", "Width over height on a phone, `aspect` by default, and a square when a group may wrap. Below 1 is a picture that stands"),
    yaw: f("number", "Degrees around the vertical"),
    pitch: f("number", "Degrees above the horizon"),
    flat: obj({ yaw: f("number"), pitch: f("number") }, "Direction of the 2d view, from the front by default"),
    ground: f("number", "Height of the floor that catches shadows"),
    mini: one(["front", "top", "side"], "A second, small picture of the same moment from there, in a free corner, with a mark that shows from where the large one looks. For a scene where two angles or depths are easily mixed up. Not in the 2d view, and on a phone only when the reader asks for it"),
    scale: obj({
      per: f("number", "Physical units per one scene unit, 1 by default"),
      unit: req(f("string", "Length unit of the scene, such as m, cm or mm. Without this, measuring tools are not offered")),
      plane: one(["xy", "xz", "yz"], "Measuring plane in 3D, xz when view.flat looks from above, otherwise xy"),
      at: f("number", "Position of the measuring plane along its normal, 0 by default"),
    }, "True-to-scale calibration for the reader's ruler and protractor. Set only when both axes are true to scale"),
  }),
  pin: PIN("A second setting to compare with, there from the start: pale in the scene, dashed in the charts, and as a difference beside each value, all at the same time t. Readers can pin a setting themselves in every block, so use it only where the comparison is the point"),
  ensemble: ENSEMBLE("The same model run many times with slightly different settings, all at the same time t: thin and pale in the charts over time, and in the scene for the nodes that are named. For a spread where one path would mislead"),
  nodes: req(map(f("any", "A scene node"), "The scene, by id. x is right, y is up, z points at the reader")),
  plots: map(obj({
    title: text(),
    over: { ...map(list(expr(), "[from, to] or [from, to, steps]", { min: 2, max: 3 }), 'The variable that runs along the curve: { "s": [0, "L"] }. Time by default. It may be a parameter. A third number is how many steps it takes. Stems and bars take whole numbers by themselves'), min: 1, max: 1 },
    x: expr("Horizontal value, the running variable by default"),
    xLabel: text(), xUnit: f("string"),
    y: req(list({ ...obj({ expr: req(expr()), label: text("Its name in the key. Without one the key shows the symbol of the quantity, such as T, or its label if it has no `tex`"), tex: f("string"), unit: f("string"), tone: one(TONES), x: expr("Horizontal value of this curve alone, instead of the `x` of the plot"), fill: f("bool", "Area to zero"), inside: f("bool", "Fills what the curve goes around"), mark: f("bool", "false: no marker and no value, for a curve that only gives the background"), dash: f("bool"), as: one(["line", "stems", "bars", "dots", "boxes"], "How it is drawn, line by default. stems: a line from zero with a dot, for samples and spectra. bars: for counts and shares. dots: points alone. boxes: a box plot of the values that `sample` runs through"), width: expr("Of a line, a stem or a dot in pixels. Of a bar in the unit of the x axis; by default bars fill most of the room between them"),
      to: expr("The other end. With a line it shades the region between `expr` and `to`, without an outline: a tail with 0, the room between two curves, the values that are allowed. With bars or stems they begin there and not at zero. With dots it draws a thin line from the dot to there: a residual"),
      between: f("span", "Only this part of the running variable: [\"zc\", 4] with `to` 0 shades the tail of a distribution"),
      err: { ...expr("Half the length of an error bar, up and down. On a line it is a shaded band around it"), or: f("span", "[down, up]") },
      errX: { ...expr("The same along x"), or: f("span", "[left, right]") },
      sample: { ...map(expr(), 'The values of one box: { "i": 20 } runs i from 0 to 19 in `expr`, such as "score[i + 20*k]". The box holds the middle half with a line at the median. Whiskers reach the last value within 1.5 boxes, and what is farther out is a dot'), min: 1, max: 1 },
      axis: one(["left", "right"], "right: against the second axis, see `right`"),
    }), or: f("string") }, "Curves: a name or a formula")),
    points: map(obj({ x: req(expr()), y: req(expr()), label: text("{name} is a value"), side: freeSide('Where the name stands. Chosen by itself so that it stays inside the chart and off the curves. A word, or a formula such as "a < 1 ? left : right"') }), "Marked points with a name, such as the states 1 to 4 of a cycle"),
    high: f("number", "Height in pixels, 148 by default. 220 suits a diagram that is read like a map"),
    log: one(["x", "y", "both"], "Axes that go up in powers of ten. Values that are not above 0 leave a gap"),
    under: f("string", "Name of the plot that this one stands below. Both share one x axis and its marker"),
    future: f("bool", "A chart over time shows only what has been played while a question of the story lies ahead, so that it cannot give the answer away. false does so outside the story too. true shows the whole run anyway"),
    yLabel: text("Name of the vertical axis, above it"), yUnit: f("string"),
    now: expr("Where the marker is, in the running variable"),
    range: f("span", "Fixed vertical range"),
    equal: f("bool", "Same scale on both axes"),
    right: obj({ label: text("Its name, above it"), unit: f("string", "That of its first curve by default"), range: f("span", "Fixed range"), log: f("bool", "In powers of ten") }, 'A second axis on the right, for curves with `"axis": "right"`. Only for a quantity with another unit'),
    polar: { ...obj({
      zero: one(["right", "top"], "Where the angle is 0, right by default"), clockwise: f("bool", "Angles go round like a clock"), angles: one(["degrees", "radians", "none"], "Numbers around the rim"),
    }), or: f("bool", "true: a round chart. The running variable, or `x`, is an angle in radians and each `y` is the distance from the middle, as for a directivity or a Nyquist curve. `range` sets the values in the middle and at the rim, such as [-40, 0] for decibels. With `log` \"x\" the running variable goes up in powers of ten") },
    names: list(text(), "Names under the axis for the first, the second, ... whole number, for bars, boxes and dots"),
    about: text(),
  })),
  readouts: list({ ...obj({ expr: req(expr()), label: text(), tex: f("string"), unit: f("string"), digits: f("number", "Significant digits, 3 by default") }), or: f("string") }, "Values shown next to the scene: names or formulas"),
  log: list({ ...obj({ expr: req(expr()), label: text(), tex: f("string"), unit: f("string"), digits: f("number", "Significant digits, 3 by default") }), or: f("string") }, "Columns of the Trials table: parameter names, \"t\", readouts or formulas. Left out: what the reader changed and the main readouts"),
  legend: list({ ...ROW, or: f("string") }, "More rows for the legend, beside those that the nodes make themselves"),
  units: { ...map(list(f("string"), "Other units of the same kind"), 'Other units that a reader can have the values shown in, for each unit of the document: { "kPa": ["bar", "psi"], "deg": [] }. An empty list offers none. Left out, common units have choices of their own, such as km/h for m/s. The model, the checks and the trials keep the units of the document. `"ui": { "units": "none" }` leaves the panel out'), units: true },
  ui: obj({
    ...Object.fromEntries(UI_PARTS.map((p) => [p, UI_BOX])),
    scene: obj({ share: f("number", "Its share of the width when something stands beside it, 0.3 to 0.85"), side: one(["left", "right"], "left by default"), height: f("number", "Pixels"), frame: f("bool", "false leaves out the line around the box"), full: f("bool", "false leaves out the button for the full screen"), float: f("bool", "false leaves out the button that keeps the picture in a corner of the window while the reader scrolls") }),
  }, "Where the parts of the interface stand and how large they are. All of it can be left out"),
  parts: map(obj({
    about: text("What it is. Readers see it when they click one"),
    inputs: map({ ...obj({
      value: f("any", "Used when a part does not say it. Without it, every part must"),
      kind: one(Object.keys(KINDS), "number by default. place: where something of it goes. text: words for a label. tone, material: a colour. word: any other plain value"),
      ...SYMBOL,
    }), or: f("number") }, "What each one is given: { \"V\": { \"value\": 3.7, \"unit\": \"V\" }, \"r\": 0.2 }. The formulas inside use these names"),
    vars: map({ ...obj({ expr: req(expr()), ...SYMBOL }), or: expr() }, "Formulas over the inputs, for use inside. Order does not matter"),
    nodes: req(map(f("any", "A scene node"), "What it is made of. Places are seen from its own origin. Other own parts may stand in it")),
    ports: map(place(), 'Places that lines and other parts can join: { "plus": [0, 1, 0], "minus": "plate.from" }. A port `label` holds the words of the part'),
    legend: { ...expr("The value of its row in the legend"), or: PART_ROW },
  }), 'Parts of your own, used like the types of the format: { "type": "cell", "V": 4 }. A name inside never meets a name outside'),
  styles: map(f("any", "Fields of a style"), "Looks by name. `all` is for every node, the name of a type (`arrow`, or a part of your own) for all of that type, any other name for the nodes that ask for it with `style`"),
  tones: map({ ...obj({ light: req(f("string", "On a light page, as #rrggbb", { hex: true })), dark: f("string", "On a dark page. The same by default", { hex: true }), about: text("What it stands for") }), or: f("string", "One colour for both pages, as #rrggbb", { hex: true }) }, "Colours of your own, for every `tone`. The name of a tone of the format changes that tone"),
  maps: map(list({ ...f("string", "#rrggbb", { hex: true }), or: list(f("any"), "[place from 0 to 1, colour]", { min: 2, max: 2 }) }, undefined, { min: 2, max: 32 }), 'Colour maps of your own, from low to high: { "ice": ["#ffffff", "#7fb4d8", "#123a63"] }, or with places: [[0, "#ffffff"], [0.2, "#7fb4d8"], [1, "#123a63"]]'),
  equations: map(obj({
    tex: req(f("string", "\\sym{k} links a symbol to the model; \\term{id}{...} groups a term")),
    about: text(),
    sum: expr("Formula that the terms in `terms` must add up to, checked over all settings"),
    terms: map(obj({
      expr: expr("Value of this term, in the unit of the equation. Defaults to the term id if it is a name in the model"),
      label: text("Short name for readers and screen readers"),
      unit: f("string", "Unit of the term, checked against `expr`"),
      digits: f("number", "Significant digits, 3 by default"),
      nodes: list(node([], "Scene nodes this term belongs to, when dependencies alone are not enough")),
      series: list(f("string", 'Plot curves this term belongs to: "Ec", "energy.Ec", or a single-curve plot id')),
    }), "Terms marked with \\term{id}{...} in `tex`"),
  })),
  story: list(obj({
    id: req(f("string")), title: req(text()), say: req(text("What to notice. {name} is a live value, $...$ is maths, [words](node) points at a part")),
    ask: obj({
      question: req(text("What the reader predicts before the scene runs. It must be answerable from the picture")),
      options: list(obj({
        text: req(text("What the reader may expect")),
        reply: req(text("Shown after this choice. For a wrong one: the idea it comes from, and what the scene shows instead")),
        right: f("bool", "True for exactly one option"),
      }), 'The choices, as { "text", "reply" }. The right one also has "right": true. Or let the reader draw or point: `sketch`, `place`', { min: 2, max: 4 }),
      sketch: obj({
        plot: req(f("string", "A plot over time: it stands under the question, blank from `at` to `until`. Or one over a place or a parameter with a fixed `range`: it is all blank")),
        curve: expr("Which of its curves, by its formula. The first one by default"),
      }, 'Instead of options: the reader draws a curve, or how it goes on, and then the real one comes over it. { "plot": "vel", "curve": "vx" }'),
      place: obj({
        of: req(place("What will be somewhere at the end of the beat: a node, or [x, y, z] as formulas")),
        start: req(f("vec", "Where the mark waits. Not at the answer")),
        over: one(["x", "y", "z", "xy", "xz", "yz"], "Along what the mark moves, xy by default. xz for something on a table"),
      }, 'Instead of options: the reader drags a mark to where something will end. { "of": "puck", "start": [0, 0, 0], "over": "xz" }'),
      replies: list(obj({
        when: expr("A formula over the answer. A sketch gives my_start, my_end, my_max, my_max_at, my_min, my_min_at, my_mean and my_slope, a mark my_x, my_y and my_z. true_... are the same for what really happens, and `miss` is how far off the answer is. The names of the model have their values at the end of the beat"),
        text: req(text("What the reader reads then. For a wrong idea: where it comes from, and what the scene shows. {miss:2} and the other numbers work here")),
        right: f("bool", "True where the idea is right"),
      }), "Answers to a sketch or a mark. The first one that is true is read, and the last one has no `when`", { min: 2, max: 8 }),
      set: map(f("number"), "Parameters while the question waits. Name every one that the question says will change, with its value before: what stands only in the `set` of the beat is there already while the reader thinks"),
    }, "Asks first, with `options`, `sketch` or `place`. The scene waits at `at`, or at 0, and plays on once the reader has answered or skipped"),
    show: list(f("string"), "Plots, equations, parameters and readouts to show during this beat, by name. A readout goes by its formula. Without `show`: the controls of the parameters that the beat changes"),
    set: map(f("number"), "Parameters move to these values"),
    at: f("number", "Jumps to this time"), until: f("number", "Plays to this time and stops. The same number as `at` keeps the scene still"), play: f("bool"),
    view: obj({ mode: one(["2d", "iso", "3d"]), at: f("string", "Node to look at, for this beat"), zoom: f("number", "How much closer than the full view, for this beat"), yaw: f("number"), pitch: f("number"), center: list(f("number"), undefined, { min: 3, max: 3 }), width: f("number") }),
    focus: list(f("string"), "Nodes that stay bright while the rest fades"),
    look: f("string", 'Term or symbol to highlight across equations, scene and plots, such as "left.link" or "kc"'),
    explode: f("number", "0 assembled, 1 apart"), hold: f("number", "Seconds before the next beat"),
    pin: PIN("A second setting to compare this beat with, as { \"set\": { \"w\": 0.4 } }. It belongs to this beat alone, and waits until a question is answered"),
    ensemble: ENSEMBLE("Many runs of the model beside the one of this beat. They belong to this beat alone, and wait until a question is answered"),
  }), "A guided run, like the chapters of a video"),
  checks: list(obj({
    about: req(f("string", "The law, in words")), expr: req(expr("Must be true, or equal `equals`, or stay `constant`")),
    equals: expr(), constant: f("bool", "Does not change over time"), scale: expr("Size to compare the error with"), tol: f("number", "Relative, 0.001 by default"),
    with: { ...NUMS, doc: "Parameters held at these values" }, at: f("number", "Only at this time"),
  }), "Physics that must hold for every setting. The checker runs them"),
};

export const SCHEMA_URL = "https://raw.githubusercontent.com/soezyxstt/stemblocks/main/packages/core/schema.json";

// ------------------------------------------------------------------ validation

/** A node, or a port of one: pump, pump.out, water.H1. What is inside an own part is "cell1/plate" */
export const PLACE = /^[A-Za-z_][A-Za-z0-9_-]*(\/@?[A-Za-z_][A-Za-z0-9_-]*)*(\.[A-Za-z0-9_]+)?$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const WANT: Record<Field["t"], string> = {
  expr: "a number or a formula", vec: "[x, y] or [x, y, z]", point: "[x, y]", span: "[from, to]", text: "text", string: "text", number: "a number", bool: "true or false",
  enum: "", list: "a list", map: "an object of names", object: "an object", any: "",
};

/** `doc` tells which own tones, maps and parts there are. */
export function validate(v: unknown, x: Field, path: string, out: Issue[], doc?: unknown): void {
  const err = (message: string, hint?: string, at = path) => void out.push({ level: "error", path: at, message, hint });
  const isExpr = (e: unknown) => (typeof e === "number" && Number.isFinite(e)) || typeof e === "string";
  const tuple = (lo: number, hi: number) => Array.isArray(v) && v.length >= lo && v.length <= hi && v.every(isExpr);
  const bad = () => err(`Expected ${WANT[x.t]}`, x.doc);
  if (x.or) {
    const a: Issue[] = [];
    const b: Issue[] = [];
    validate(v, { ...x, or: undefined }, path, a, doc);
    if (a.length) validate(v, x.or, path, b, doc);
    // Report against the shape the author seems to have meant
    if (a.length && b.length) out.push(...(isObj(v) === (x.t === "object") || (Array.isArray(v) && x.t === "list") ? a : b));
    return;
  }
  switch (x.t) {
    case "any": return;
    case "expr": return isExpr(v) ? undefined : bad();
    case "vec": return tuple(2, 3) || (x.place && typeof v === "string" && PLACE.test(v)) ? undefined : bad();
    case "point": case "span": return tuple(2, 2) ? undefined : bad();
    case "string":
      if (x.hex && typeof v === "string" && !/^#[0-9a-f]{6}$/i.test(v)) return err(`"${v}" is not a colour`, "Write it as #rrggbb, such as #2a7fd0");
      return typeof v === "string" ? undefined : bad();
    case "text": return typeof v === "string" || (isObj(v) && Object.values(v).every((s) => typeof s === "string")) ? undefined : bad();
    case "number": return typeof v === "number" && Number.isFinite(v) ? undefined : bad();
    case "bool": return typeof v === "boolean" ? undefined : bad();
    case "enum": {
      const values = choices(doc, x);
      if (typeof v === "string" && values.includes(v)) return;
      const near = typeof v === "string" ? nearest(v, values) : undefined;
      return err(`"${String(v)}" is not one of ${values.join(", ")}`, near && `Did you mean "${near}"?`);
    }
    case "list":
      if (!Array.isArray(v)) return bad();
      if (v.length < (x.min ?? 0) || v.length > (x.max ?? Infinity)) err(`Needs ${x.min === x.max ? x.min : x.max ? `${x.min ?? 0} to ${x.max}` : `at least ${x.min}`} entries, has ${v.length}`, x.doc);
      return v.forEach((e, i) => validate(e, x.of!, `${path}.${i}`, out, doc));
    case "map":
      if (!isObj(v)) return bad();
      for (const k in v) {
        if (!x.units && !NAME.test(k)) err(`"${k}" is not a valid name`, "Use letters, digits, _ and -", `${path}.${k}`);
        validate(v[k], x.of!, `${path}.${k}`, out, doc);
      }
      const n = Object.keys(v).length;
      if (n < (x.min ?? 0) || n > (x.max ?? Infinity)) err(`Needs ${x.min} name${x.min === 1 ? "" : "s"}, has ${n}`, x.doc);
      return;
    case "object":
      if (!isObj(v)) return bad();
      return fields(v, x.fields!, path, out, doc);
  }
}
export function fields(v: Record<string, unknown>, x: Fields, path: string, out: Issue[], doc?: unknown): void {
  const at = (k: string) => (path ? `${path}.${k}` : k);
  for (const k in v) {
    if (Object.hasOwn(x, k)) validate(v[k], x[k], at(k), out, doc);
    else {
      const near = nearest(k, Object.keys(x));
      out.push({ level: "error", path: at(k), message: `Unknown field "${k}"`, hint: near ? `Did you mean "${near}"?` : `Known fields: ${Object.keys(x).join(", ")}` });
    }
  }
  for (const k in x) if (x[k].req && !(k in v)) out.push({ level: "error", path: at(k), message: `Missing "${k}"`, hint: x[k].doc });
}
export function validateNode(v: unknown, path: string, out: Issue[], doc?: unknown): void {
  if (!isObj(v)) return void out.push({ level: "error", path, message: "Expected an object with a type" });
  const { type, ...rest } = v;
  const kind = typeIn(doc, type);
  if (!kind) {
    const all = [...(isObj(doc) && isObj(doc.parts) ? Object.keys(doc.parts) : []), ...Object.keys(NODES)];
    const near = typeof type === "string" ? nearest(type, all) : undefined;
    return void out.push({ level: "error", path: `${path}.type`, message: `Unknown node type "${String(type)}"`, hint: near ? `Did you mean "${near}"?` : `Types: ${all.join(", ")}` });
  }
  // What an own part needs may also come from a style, so that is looked at when it is written out
  const own = Object.hasOwn(NODES, type as string) ? kind.fields : Object.fromEntries(Object.entries(kind.fields).map(([k, f]) => [k, { ...f, req: false }]));
  fields(rest, { ...COMMON, ...own }, path, out, doc);
  // One shape can be given in several ways, but only in one at a time. After a patch the old way may still be there
  for (const ways of kind.oneOf ?? []) {
    const has = ways.filter((w) => w in rest);
    if (has.length > 1) out.push({ level: "error", path: `${path}.${has[1]}`, message: `Has ${has.join(" and ")}, which say the same thing twice`, hint: `Keep one. In a patch, set the other to null` });
  }
}

// ------------------------------------------------------------------ JSON Schema

function schemaOf(x: Field): Record<string, unknown> {
  const d = x.doc ? { description: x.doc } : {};
  if (x.or) return { ...d, anyOf: [schemaOf({ ...x, or: undefined, doc: undefined }), schemaOf(x.or)] };
  const E = { type: ["number", "string"] };
  switch (x.t) {
    case "expr": return { ...d, ...E };
    case "vec": {
      const three = { type: "array", items: E, minItems: 2, maxItems: 3 };
      return x.place ? { ...d, anyOf: [three, { type: "string", pattern: PLACE.source }] } : { ...d, ...three };
    }
    case "point": case "span": return { ...d, type: "array", items: E, minItems: 2, maxItems: 2 };
    case "text": return { ...d, anyOf: [{ type: "string" }, { type: "object", additionalProperties: { type: "string" } }] };
    case "string": return { ...d, type: "string", ...(x.hex && { pattern: "^#[0-9a-fA-F]{6}$" }) };
    case "number": return { ...d, type: "number" };
    case "bool": return { ...d, type: "boolean" };
    // A document may have tones and maps of its own
    case "enum": return x.values === TONES || x.values === MAPS ? { ...d, $ref: x.values === TONES ? "#/$defs/tone" : "#/$defs/map" } : { ...d, enum: x.values };
    case "list": return { ...d, type: "array", items: schemaOf(x.of!), ...(x.min ? { minItems: x.min } : {}), ...(x.max ? { maxItems: x.max } : {}) };
    case "map": return { ...d, type: "object", additionalProperties: schemaOf(x.of!), ...(x.min ? { minProperties: x.min } : {}), ...(x.max ? { maxProperties: x.max } : {}) };
    case "object": return { ...d, ...objectOf(x.fields!) };
    case "any": return d;
  }
}
function objectOf(x: Fields): Record<string, unknown> {
  return {
    type: "object",
    properties: Object.fromEntries(Object.entries(x).map(([k, v]) => [k, schemaOf(v)])),
    required: Object.keys(x).filter((k) => x[k].req),
    additionalProperties: false,
  };
}
const named = (values: readonly string[], section: string) => ({ anyOf: [{ enum: values }, { type: "string", pattern: NAME.source, description: `A name of \`${section}\`` }] });
/** JSON Schema of a document, for editors and for structured output. */
export function docSchema(): Record<string, unknown> {
  const doc = objectOf(DOC) as { properties: Record<string, unknown> };
  doc.properties.stem = { const: 1, description: DOC.stem.doc };
  // Names that formulas use, and what a parameter needs to have a control
  for (const k of ["params", "vars", "fns", "states", "fields"]) Object.assign(doc.properties[k] as object, { propertyNames: { pattern: "^[A-Za-z_][A-Za-z0-9_]*$" } });
  const param = (doc.properties.params as { additionalProperties: Record<string, unknown> }).additionalProperties;
  param.anyOf = [{ required: ["min", "max"] }, { required: ["options"] }, { required: ["hidden"] }];
  doc.properties.nodes = {
    description: DOC.nodes.doc, type: "object",
    additionalProperties: {
      oneOf: [...Object.entries(NODES).map(([type, n]) => {
        const o = objectOf({ ...COMMON, ...n.fields }) as { properties: Record<string, unknown>; required: string[] };
        return { description: n.doc, ...o, properties: { type: { const: type }, ...o.properties }, required: ["type", ...o.required] };
      }), {
        description: "A part of `parts`. It takes the inputs of that part as well",
        ...objectOf(COMMON), properties: { type: { type: "string", not: { enum: Object.keys(NODES) } }, label: schemaOf(text()), ...(objectOf(COMMON) as { properties: object }).properties }, required: ["type"], additionalProperties: true,
      }],
    },
  };
  return { $schema: "https://json-schema.org/draft/2020-12/schema", $id: SCHEMA_URL, title: "StemBlocks document", ...doc,
    $defs: { tone: named(TONES, "tones"), map: named(MAPS, "maps") } };
}
