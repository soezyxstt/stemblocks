/**
 * The contract of a document, in one table. The validator, the JSON Schema and the reference
 * for agents all come from here, so they cannot disagree.
 */
import { nearest } from "./expr.ts";
import type { Issue } from "./types.ts";

export type Field = {
  t: "expr" | "vec" | "point" | "span" | "text" | "string" | "number" | "bool" | "enum" | "list" | "map" | "object" | "any";
  doc?: string;
  req?: boolean;
  of?: Field;
  values?: readonly string[];
  fields?: Fields;
  /** Another accepted shape */
  or?: Field;
  min?: number;
  max?: number;
  /** Also takes the name of a node, or of one of its ports, instead of three numbers */
  place?: boolean;
};
export type Fields = Record<string, Field>;

const f = (t: Field["t"], doc?: string, more: Partial<Field> = {}): Field => ({ t, doc, ...more });
const req = (x: Field): Field => ({ ...x, req: true });
const expr = (doc?: string) => f("expr", doc);
const vec = (doc?: string) => f("vec", doc);
/** A place in the scene: three numbers, or "pump.out" */
const place = (doc?: string) => f("vec", doc, { place: true });
const text = (doc?: string) => f("text", doc);
const one = (values: readonly string[], doc?: string) => f("enum", doc, { values });
const list = (of: Field, doc?: string, more: Partial<Field> = {}) => f("list", doc, { of, ...more });
const map = (of: Field, doc?: string) => f("map", doc, { of });
const obj = (fields: Fields, doc?: string) => f("object", doc, { fields });

export const MATERIALS = ["aluminium", "steel", "iron", "graphite", "copper", "brass", "white", "glass", "water", "rubber", "concrete", "wood"] as const;
export const TONES = ["ink", "muted", "accent", "force", "reaction", "velocity", "acceleration", "moment", "field", "current", "hot", "cold", "ok", "warn"] as const;
export const MAPS = ["thermal", "signed", "depth", "phase"] as const;

const over = (n: string, count = 1) => req({ ...map(list(expr(), "[from, to] or [from, to, steps]", { min: 2, max: 3 }), n), min: count, max: count });
const curve = (names: string) => obj({ over: over('The running variable and its limits: { "s": [0, "L", 60] }'), at: req(list(expr(), `${names} in the running variable`, { min: 2, max: 3 })) }, "A curve");

const PAINT: Fields = {
  material: one(MATERIALS, "What it is made of"),
  tone: one(TONES, "Meaning instead of material: forces, velocities, fields"),
  color: expr("A value shown as colour, through `map` over `range`"),
  map: one(MAPS, "thermal: cold to hot. signed: compression to tension. depth: low to high. phase: cyclic"),
  range: f("span", "The values at both ends of the colour map"),
  opacity: expr("0 to 1"),
  key: list(text(), 'Words for both ends of the colour map: ["Squeezed", "Pulled"], or ["{Tci}", "{Thi}"]. Shows a key below the scene', { min: 2, max: 2 }),
};
const AXIS = one(["x", "y", "z"], "Direction of the long axis, y by default");
const ENDS: Fields = { from: req(place("One end")), to: req(place("Other end")) };

const ROW = obj({
  value: req(expr("A name of the model or a formula")), label: text("Its name. That of the value by default"), tex: f("string"), unit: f("string", "Found from the formula by default"),
  digits: f("number", "Significant digits, 3 by default"), tone: one(TONES), sign: one(["arrow", "line", "dot", "area"], "The mark in front of it"),
});

export const UI_PARTS = ["title", "views", "keys", "player", "controls", "legend", "story", "readouts", "plots", "equations"] as const;
const PLACES = one(["above", "box", "over", "beside", "below", "more", "none"], "box: under the scene, in its box. over: floats on the scene. more: folded away at the end. none: left out");
const UI_BOX: Field = {
  ...obj({
    place: PLACES, at: one(["top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"], "Where it floats, top-right by default"),
    x: f("number", "Left edge as a share of the width of the scene, 0 to 1, in place of `at`"), y: f("number", "Upper edge as a share of its height"),
    width: f("number", "Pixels"), height: f("number", "Pixels. What does not fit scrolls"), size: one(["small", "medium", "large"], "Of its words and controls"), columns: f("number"),
    order: f("number", "Among the parts at the same place, low first"), open: f("bool", "false starts folded"), fold: f("bool", "false: always open, without the button that folds it"), move: f("bool", "false: readers cannot drag it over the scene"),
  }),
  or: PLACES,
};

export const COMMON: Fields = {
  in: f("string", "The group this belongs to"),
  about: text("What this is and what it does here. Readers and agents both see it"),
  at: place("Position. It can be another node or a port of one: \"joint\", \"pump.out\", \"beam.from\". It then follows that node"),
  rot: vec("Turn about x, y and z, in radians, applied x first"),
  aim: vec("Turns the local x axis towards this direction"),
  scale: f("expr", "Size factor, or one for each axis", { or: vec() }),
  legend: { ...expr('The value it stands for, in the legend under the picture: a name such as "v". "none" leaves it out. Arrows with a unit and machines with `energy` have a row by themselves'), or: ROW },
  show: expr("0 hides, 1 shows, values between fade"),
  only: one(["2d", "3d"], "Drawn only in the flat view (2d), or only in the others (3d). For a bench under a circuit, or a name that one view needs"),
  repeat: map(expr(), 'Copies: { "i": 12 } makes i run from 0 to 11. Two names make a grid'),
  let: map(expr(), "Helper values for each copy, in order"),
  explode: vec("How far it moves when the reader takes the model apart"),
  cut: obj({ at: req(vec("A point on the plane")), normal: req(vec("Keeps the side this points to")) }, "Cuts it open with a plane. Groups pass it on"),
  drag: obj({
    param: req(f("string", "The parameter that dragging changes")),
    along: one(["x", "y", "z", "turn"], "Direction of the drag in the scene, x by default. turn: angle about the node's own origin, seen from the front"),
    handle: vec("Where the handle sits, from the node's origin"),
    gain: f("number", "Change of the parameter for one unit of distance, 1 by default"),
  }, "Lets the reader move it by hand"),
};

const PART: Fields = {
  ...ENDS,
  side: one(["left", "right", "top", "bottom"], "Where its label sits. Above a part that lies and right of one that stands, by default"),
  tone: one(TONES, "Of the label, and of the symbol in the flat view"),
  opacity: expr("0 to 1"),
};
const MACHINE: Fields = {
  size: expr("2 by default"),
  dir: one(["right", "up", "left", "down"], "The way the fluid goes through it. right by default; a loop sets it"),
  run: expr("How far it has run, in turns. Moves the rotor, the bubbles and the drops. t by default"),
  side: one(["left", "right", "top", "bottom"], "Where its name stands. On the inside of a loop by default"),
  opacity: expr("0 to 1"),
};
const WORK: Fields = {
  energy: expr("Work or heat that crosses its side. Draws an arrow with its value. In one plant all these arrows share a scale, so their widths compare"),
  energyLabel: text("Words of that arrow, instead of the usual \"Work out {value}\""),
};
const PORTS = "Its ports are in, out and side.";
const CHIP: Fields = {
  size: expr("1.5 by default. The body is a little smaller"),
  dir: one(["right", "up", "left", "down"], "The way the signal goes through it, right by default. left mirrors it, so what is on top stays there. A flow layout sets it"),
  side: one(["left", "right", "top", "bottom"], "Where its label stands"),
  tone: one(TONES, "Of the label and of the symbol in the flat view"),
  opacity: expr("0 to 1"),
};
const LINK: Fields = {
  from: place('Where it starts, such as "amp.out"'), to: place('Where it ends, such as "load.from". It finds its own way at right angles, round the parts in the same group'),
};
/** Where a field is shown */
const REGION: Fields = {
  x: f("span", "Left and right edge"),
  y: f("span", "Lower and upper edge"),
  where: expr("The map exists only where this is true, in px and py: \"hypot(px, py) > R\" cuts a hole, \"py < h(px)\" gives it a shape"),
};
const ON = f("string", "The `fieldmap` it lies on. It takes the region, the hole and the height of that map, so leave out x, y, where and `in`");
const SHADE: Fields = { color: PAINT.color, map: PAINT.map, range: PAINT.range, key: PAINT.key };

export const NODES: Record<string, { doc: string; fields: Fields }> = {
  group: {
    doc: "Moves, turns and repeats what is `in` it. With `layout` it also places its machines, gates or blocks.",
    fields: {
      run: one(["bfs", "dfs", "dijkstra", "prim", "kruskal"], "Visit vertices in this group by named edges. Dijkstra needs nonnegative weights. Prim and Kruskal need undirected edges. For a group net use net_steps(), net_comparisons(s) and net_distance(i,s), with vertex index i from zero in document order"),
      start: f("string", "First vertex by default"),
      step: expr("Edge inspection number from zero, t by default. A fraction moves the token"),
      layout: one(["loop", "flow", "tree", "layered", "circle", "table"], "For vertex children, tree grows down, layered goes right and circle follows document order. Connect parents to children with edge. loop: the machines in it stand around a rectangle, clockwise from the left, in the order of the document. flow: gates, blocks and op-amps stand from left to right, as the wires and signals between them say, and feedback goes below. Leave out their `at` and `dir`. table: it faces the reader in 2d and lies down in 3d, so that its z points up. For maps that rise"),
      size: f("point", "Width and height of the loop, [9, 6] by default. For a flow: from the middle of the first part to that of the last. It follows from the parts by default"),
    },
  },
  box: { doc: "A block with softened edges.", fields: { size: req(vec("Width, height, depth")), round: expr("Edge radius"), ...PAINT } },
  sphere: { doc: "A ball. With `repeat` it is the bead for flows, clouds and particles.", fields: { r: req(expr("Radius")), ...PAINT } },
  cylinder: {
    doc: "A rod, disc or pipe, from `from` to `to`, or centred at `at` with height `h`.",
    fields: { r: req(expr("Radius")), h: expr("Length, when there is no from and to"), axis: AXIS, from: place("One end"), to: place("Other end"), inner: expr("Radius of the bore"), arc: f("span", "[start, sweep] in radians, to leave it open"), ...PAINT },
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
  tube: { doc: "A round wire or pipe along a path.", fields: { points: list(place(), "Points of the path", { min: 2 }), curve: curve("[x, y, z]"), r: req(expr("Radius")), closed: f("bool"), ...PAINT } },
  surface: {
    doc: "A sheet over two variables. `color` may use them.",
    fields: { over: over('Two running variables: { "r": [0, 1, 12], "th": [0, "tau", 48] }', 2), point: req(vec("[x, y, z] in the two variables")), grid: f("bool", "Draws the lines where one variable is constant"), ...PAINT },
  },
  arrow: {
    doc: "A vector: force, velocity, field. Tail at `at`, unless `head` is true.",
    fields: { vec: req(vec("Components, in the unit of the quantity")), len: expr("Length in the scene for one unit of the quantity, 1 by default"), head: f("bool", "The tip, not the tail, is at `at`"), r: expr("Radius of the shaft"), ...PAINT },
  },
  spring: { doc: "A coil spring between two points.", fields: { ...ENDS, r: expr("Radius of the coil"), wire: expr("Radius of the wire"), turns: f("number", "8 by default"), ...PAINT } },
  damper: { doc: "A dashpot between two points: cylinder, piston and rod.", fields: { ...ENDS, r: expr("Radius of the cylinder"), ...PAINT } },
  wire: {
    doc: "A wire of a circuit. With `from` and `to` it finds its own way round the parts, and gets a dot where it leaves another wire. With `points` it goes along x first, then y, then z.",
    fields: { ...LINK, points: list(place(), "Where it starts, passes and ends, instead of from and to", { min: 2 }), bit: expr("A logic value. Writes 0 or 1 at the wire and colours it when it is 1"), side: one(["left", "right", "top", "bottom"], "Where its label or its bit stands"), r: expr("Radius"), dots: one(["start", "end", "both"], "A dot where it meets another wire"), material: one(MATERIALS, "steel by default"), tone: one(TONES, "Of the line in the flat view, and of the wire itself"), opacity: expr("0 to 1") },
  },
  resistor: { doc: "A resistor. The circuit parts are real things in 3d and IEC symbols in 2d.", fields: { ...PART, size: expr("Its thickness"), value: expr("Resistance in ohms. Paints the colour bands for it"), ...SHADE } },
  capacitor: { doc: "A capacitor with two plates.", fields: { ...PART, size: expr("Width of the plates"), gap: expr("Between the plates"), charge: expr("How full the plates are, -1 to 1. Above 0 the plate at `from` is positive") } },
  inductor: { doc: "A coil on an iron core.", fields: { ...PART, size: expr("Diameter of the coil"), turns: f("number", "9 by default, in 3d"), ...SHADE } },
  source: { doc: "A source of voltage. Its minus end is `from`, its plus end is `to`.", fields: { ...PART, size: expr("Its thickness"), kind: one(["battery", "dc", "ac"], "battery by default. dc and ac are supplies, drawn as a circle") } },
  switch: { doc: "A switch with a blade that turns.", fields: { ...PART, size: expr("Its thickness"), on: req(expr("1 closed, 0 open. The blade turns in between")) } },
  lamp: { doc: "A lamp with a filament.", fields: { ...PART, size: expr("Diameter of the glass"), light: expr("How bright it is, 0 to 1") } },
  ground: { doc: "A connection to earth. `from` is on the circuit, `to` is in the ground.", fields: { ...PART, size: expr("Its width") } },
  flow: {
    doc: "Charge that moves along a path, as beads. Its speed follows the current, and it goes back when the current does. End the path at a gap that charge cannot cross.",
    fields: { along: list(place(), "The parts and wires it runs through, in this order: [\"source\", \"w1\", \"diode\", \"w2\"]. Through a part with ports name both: \"q.collector\", \"q.emitter\"", { min: 1 }), points: list(place(), "Points of the path, with right angles between them as in a wire", { min: 2 }), curve: curve("[x, y, z]"), closed: f("bool", "Goes round and round"), moved: req(expr("How far the beads have gone: the charge that has passed, times a length for one unit of it")), gap: expr("From one bead to the next"), r: expr("Radius of the beads"), size: expr("Size factor of each bead. May use its place px, py and pz, to leave out beads in an open switch"), tone: one(TONES, "current by default"), opacity: expr("0 to 1") },
  },
  pump: { doc: `A pump: raises the pressure of a liquid. ${PORTS}`, fields: { ...MACHINE, ...WORK } },
  compressor: { doc: `A compressor for gas: wide at the inlet, narrow at the outlet. ${PORTS}`, fields: { ...MACHINE, ...WORK } },
  turbine: { doc: `A turbine: narrow at the inlet, wide at the outlet. ${PORTS}`, fields: { ...MACHINE, ...WORK } },
  boiler: { doc: `A vessel where liquid boils on a hot tube. ${PORTS}`, fields: { ...MACHINE, ...WORK } },
  evaporator: { doc: `A vessel where cold liquid boils and takes in heat, as in a refrigerator. ${PORTS}`, fields: { ...MACHINE, ...WORK } },
  condenser: { doc: `A vessel where vapour turns to liquid on a cooled tube. ${PORTS}`, fields: { ...MACHINE, ...WORK } },
  valve: { doc: `A valve, or anything else that throttles. ${PORTS}`, fields: MACHINE },
  tank: { doc: `A closed tank with liquid. ${PORTS}`, fields: { ...MACHINE, level: expr("How full it is, 0 to 1") } },
  pipe: {
    doc: "A pipe with the fluid that moves in it. Between two ports it finds its own way at right angles.",
    fields: {
      ...ENDS, via: list(place(), "Corners it has to pass"), r: expr("Radius"),
      moved: expr("How far the fluid has gone. t by default"), dry: expr("Share of vapour: 0 liquid, 1 vapour. In between, slugs of liquid move with the vapour"),
      tone: one(TONES, "cold by default"), ...SHADE, side: one(["left", "right", "top", "bottom"], "Where its label stands"), opacity: expr("0 to 1"),
    },
  },
  tracer: {
    doc: "A marked bit of fluid that goes round a loop. Give a chart the same place with passed(s), and both move together.",
    fields: { loop: req(f("string", "The group with `layout`")), s: req(expr("Its place. From k to k + 1 it passes machine number k, counted from 0; at whole numbers it is in the middle of a pipe")), r: expr("Radius"), tone: one(TONES, "accent by default"), opacity: expr("0 to 1") },
  },
  diode: { doc: "A diode. Current goes from `from` to `to` only.", fields: { ...PART, size: expr("Its height"), on: expr("How strongly it conducts, 0 to 1. Fills the symbol and the body with the colour of current") } },
  led: { doc: "A light emitting diode. Current goes from `from` to `to`.", fields: { ...PART, size: expr("Its height"), light: expr("How bright it is, 0 to 1"), glow: one(["red", "green", "blue", "yellow", "white"], "The colour of its light, red by default") } },
  ammeter: { doc: "Measures the current through it, so it stands in the line. Give the reading in its label: \"{i:2}\".", fields: { ...PART, size: expr("Its diameter"), value: expr("The reading. Moves the needle in 3d"), max: expr("The reading at full scale, 1 by default"), both: f("bool", "Zero is in the middle, for a value that changes sign") } },
  voltmeter: { doc: "Measures the voltage between its two ends, so it stands beside a part. Give the reading in its label: \"{v:2}\".", fields: { ...PART, size: expr("Its diameter"), value: expr("The reading. Moves the needle in 3d"), max: expr("The reading at full scale, 1 by default"), both: f("bool", "Zero is in the middle, for a value that changes sign") } },
  transistor: { doc: "A transistor at `at`. Ports of npn and pnp: base, collector, emitter. Ports of nmos and pmos: gate, drain, source. The control port is on the left and current runs downwards, so pnp and pmos have their emitter or source on top.", fields: { ...CHIP, kind: one(["npn", "pnp", "nmos", "pmos"], "npn by default"), on: expr("How strongly it conducts, 0 to 1. Colours the way of the current") } },
  opamp: { doc: "An operational amplifier. Its ports are plus, minus and out.", fields: { ...CHIP, top: one(["minus", "plus"], "Which input is on top, minus by default") } },
  transformer: { doc: "Two coils on one core. Its ports are p1 (top) and p2 of the primary coil on the left, s1 (top) and s2 of the secondary coil on the right.", fields: { ...CHIP, turns: f("point", "Turns of both coils as they are drawn, [6, 6] by default. [8, 4] halves the voltage") } },
  gate: { doc: "A logic gate. Its inputs are the ports a, b, c and d from the top, its output is out. Work out its output in `vars`, such as \"a && b\", and show it with `bit` on the wires.", fields: { ...CHIP, kind: req(one(["and", "or", "not", "nand", "nor", "xor", "xnor", "buffer"])), inputs: f("number", "2 to 4, 2 by default. not and buffer have one, a") } },
  transfer: { doc: "A block of a block diagram, with its transfer function in it. Its ports are in, out, top and bottom.", fields: { ...CHIP, text: req(text("What the block does to its signal, short: \"$K$\", \"$1/(s+1)$\"")) } },
  sum: { doc: "A summing point of a block diagram. Its ports are in, out, top and bottom.", fields: { ...CHIP, signs: obj({ in: one(["+", "-"]), top: one(["+", "-"]), bottom: one(["+", "-"]) }, "The sign of each input. in is + and bottom is - by default") } },
  takeoff: { doc: "A point where a signal splits. Its ports are in, out, top and bottom, all at the dot.", fields: { ...CHIP } },
  terminal: { doc: "Where a signal or a wire comes in or goes out: an input, an output, a supply. Its label names it. Its ports are in, out, top and bottom.", fields: { ...CHIP } },
  signal: { doc: "A line with an arrowhead between two blocks. It finds its own way round the parts of its group.", fields: { from: req(LINK.from), to: req(LINK.to), side: one(["left", "right", "top", "bottom"], "Where its label stands"), r: expr("Radius in 3d"), tone: one(TONES, "ink by default"), opacity: expr("0 to 1") } },
  line: { doc: "A thin line, always as wide on screen.", fields: { points: list(place(), "Corners", { min: 2 }), curve: curve("[x, y, z]"), width: f("number", "In pixels, 1.5 by default"), dash: f("bool"), closed: f("bool"), tone: one(TONES), color: expr("A value for each point, may use the running variable"), map: one(MAPS), range: f("span"), opacity: expr() } },
  trail: { doc: "Where a point has been: the path of `at` over the last `last` seconds.", fields: { last: expr("Seconds, everything since the start by default"), width: f("number"), dash: f("bool"), tone: one(TONES), opacity: expr() } },
  stream: {
    doc: "A field line: follows `field` from `at`. The field uses px, py and pz.",
    fields: { field: req(vec("Direction at the point (px, py, pz)")), length: req(expr("Length of the line")), steps: f("number", "80 by default"), beads: f("number", "Beads that travel along it"), speed: expr("Distance the beads travel in one second"), r: expr("Radius of the beads"), stop: expr("Ends the line where this is not 0"), width: f("number"), tone: one(TONES), color: expr("May use px, py and pz"), map: one(MAPS), range: f("span"), opacity: expr() },
  },
  angle: { doc: "An arc that shows an angle or a turning moment, in the local x-y plane.", fields: { from: req(expr("Radians from the x axis")), to: req(expr("Radians")), r: req(expr("Radius")), arrow: f("bool", "Arrowhead at the end"), width: f("number"), tone: one(TONES), opacity: expr() } },
  dimension: { doc: "A dimension line with end marks, as on a drawing.", fields: { ...ENDS, offset: vec("Moves the line away from what it measures"), tone: one(TONES), opacity: expr() } },
  fieldmap: {
    doc: "A map of a quantity over a plane region: colours with a scale, and contour lines with their values. Temperature, stress, potential, pressure, height of land. Flat in 2d; with `height` it rises as a surface in 3d.",
    fields: {
      ...REGION, x: req(REGION.x), y: req(REGION.y),
      value: req(expr("The quantity at the point (px, py). May use t")), unit: f("string", 'Unit of the value, as in "kPa". Stands at the scale and in a probe'),
      map: one(MAPS, "thermal by default. signed for values on both sides of zero, depth for land and other heights, phase for angles"),
      range: f("span", "Values at both ends of the colours. Found from the whole run by default, and then it changes with the settings. Give it when readers compare settings"),
      levels: { ...expr("About how many contour lines, 8 by default. 0 draws none"), or: list(expr(), "The values that get a line") },
      values: f("bool", "false: no numbers on the lines"),
      scale: one(["right", "left", "bottom", "none"], "Where the scale stands. Right by default, and below the map on a phone. The label of the map is its title"),
      height: expr("How far the map rises in 3d for one unit of the value. Put it in a group with the layout `table`"),
      n: f("number", "Cells across, 80 by default, at most 200"), opacity: expr("0 to 1"),
    },
  },
  vectors: {
    doc: "A vector field as arrows on an even grid. Their length is the size of the vector, and the longest just fits between its neighbours.",
    fields: {
      on: ON, ...REGION, field: req(vec("[along x, along y] at the point (px, py)")), gap: expr("From one arrow to the next"),
      most: expr("Size of the vector that gets the longest arrow. Found from the whole run by default. Larger ones do not get longer"),
      equal: f("bool", "All arrows are as long, for the direction alone. Good near a point where the field has no limit"),
      unit: f("string", "Unit of the vector. Draws one arrow above the field with its value"),
      tone: one(TONES, "velocity by default. On a map without a tone: dark on light colours, light on dark ones"), ...SHADE, color: expr("A value shown as colour, may use px and py"), opacity: expr("0 to 1"),
    },
  },
  streamlines: {
    doc: "Many lines that follow a vector field, with heads that show the way. They fill the region evenly, or start where you say. Use it for flow, field lines and paths of steepest descent.",
    fields: {
      on: ON, ...REGION, field: req(vec("[along x, along y] at the point (px, py)")),
      from: { ...list(obj({ at: req(f("point", "Centre")), r: expr("Radius of the circle on which the lines start"), lines: expr("How many, 12 by default. Give charges lines in proportion to their size") }), "Circles where lines start, such as charges and wells"), or: one(["even", "left", "right", "top", "bottom"], "even fills the region. An edge starts them there at equal distances: where a uniform flow comes in, lines that come close then mean faster flow") },
      gap: expr("Distance between two lines, at their start or everywhere"),
      run: expr('Sends particles along the lines at the speed of the field, and says for how long they have moved. "t" for a steady flow. Leave it out for field lines where nothing moves'),
      width: f("number", "In pixels, 1.5 by default"), tone: one(TONES, "field by default. On a map without a tone: dark on light colours, light on dark ones"), ...SHADE, color: expr("A value shown as colour, may use px and py"), opacity: expr("0 to 1"),
    },
  },
  probe: {
    doc: "A mark that reads a map at its place. When `at` is made of two parameters, as in [\"qx\", \"qy\"], a reader can drag it over the map. Without a label it shows the value of the map.",
    fields: { on: req(f("string", "The `fieldmap` that it reads")), tone: one(TONES, "accent by default"), side: one(["left", "right", "top", "bottom"], "Where its words stand"), opacity: expr("0 to 1") },
  },
  label: { doc: "Words, a symbol or a value in the scene. It stays upright and readable.", fields: { text: text("Text. $...$ is maths, {name} is a value"), tone: one(TONES), side: one(["center", "left", "right", "top", "bottom"], "Where the words sit, seen from the point") } },
  joint: { doc: "A named hinge. Use its name as an end of a member or cable.", fields: { r: expr("Pin radius") } },
  support: { doc: "Support at a joint. Rotate about z to change the bearing face.", fields: { kind: req(one(["pin", "roller", "fixed"], "Fixed wall faces right")), size: expr("Symbol height"), rx: expr("Horizontal force, positive right"), ry: expr("Vertical force, positive up"), moment: expr("Reaction moment, positive anticlockwise") } },
  member: { doc: "A bar between joints. Set color to its axial force and give a range. Places .from, .mid, .to and .station follow the bend.", fields: { ...ENDS, size: expr("Thickness"), bend: expr("Vertical displacement at fraction px from 0 to 1. Use zero at both ends"), s: expr("Fraction for .station, default 0.5"), ...SHADE } },
  load: { doc: "Distributed load between places such as beam.from and beam.to.", fields: { ...ENDS, w: req(expr("Load per length at fraction px from 0 to 1. Positive points down")) } },
  pulley: { doc: "Wheel at its axle with cable places .left, .right, .top and .bottom.", fields: { r: req(expr("Wheel radius")) } },
  cable: { doc: "A cable between places. Use wheel.left and wheel.right for tangent legs with an automatic wrap.", fields: { ...ENDS, sag: expr("Vertical drop at midspan"), r: expr("Cable radius") } },
  diagram: { doc: "Filled signed graph along a member, with its largest absolute value. Add a section with s.", fields: { member: req(f("string", "Member name")), value: req(expr("Ordinate at fraction px from 0 to 1")), row: f("number", "0 on the chord, 1 below, 2 below that. Defaults to order on this member"), s: expr("Mark and read this fraction along the member"), tone: one(TONES) } },
  slopeBlock: { doc: "A ramp and a block resting on it in the xy plane. Name the node to attach at the block centre.", fields: { ...ENDS, s: expr("Fraction along ramp, default 0.5"), size: expr("Block width, default one fifth of ramp length"), weight: expr("Weight force down"), normal: expr("Normal force out"), friction: expr("Friction force, positive towards to") } },
  vertex: { doc: "A graph node. Put it in a group with layout tree, layered or circle. Leave out at. Its name is the default label.", fields: {
    visited: expr("Nonzero marks a settled node"), current: expr("Nonzero highlights this node"), distance: expr("Value beside the name. A custom label replaces both"), tone: one(TONES),
  } },
  edge: { doc: "Link two vertices by name. Routes around a middle vertex and separates opposite directions. A link to itself makes a loop.", fields: {
    from: req(place("Start vertex")), to: req(place("End vertex")), directed: f("bool","Arrow at the end"), weight: expr("Cost or probability, shown unless label is given"), bend: expr("Signed distance of the midpoint to the left of the straight line"), current: expr("Nonzero highlights this link"), tone: one(TONES),
  } },
  token: { doc: "A marker on an edge. Put both in the same group.", fields: { edge: req(f("string","Name of the edge")), s: req(expr("From 0 at the start to 1 at the end")), tone: one(TONES), opacity: expr() } },
  array: { doc: "A row of memory cells. Address the first place as row.cell0. Use head alone for a stack or both pointers for a queue.", fields: {
    run: one(["bubble", "insertion", "selection", "quick", "merge", "binary"], "Sort or search. For row use row_steps(), row_comparisons(s), row_value(i,s) or row_found(s) for binary search"),
    step: expr("Comparison or move from zero, t by default. Fractions animate swaps"), count: expr("Use this many leading cells"), target: expr("Value to find with binary search on ascending values"),
    values: req(list(expr(),"One formula per cell. none leaves a blank",{ min: 1 })), head: expr("Index from zero, above the row"), tail: expr("Index below the row"), swap: list(expr(),"[first index, second index, progress from 0 to 1]. Keep values in their original order",{ min: 3, max: 3 }), tone: one(TONES),
  } },
  grid: { doc: "A table or image. Give the names of the rows and columns. The formula runs over i (row) and j (column), both from zero.", fields: {
    rows: req(list(f("string"), "Row names, empty strings hide them", { min: 1, max: 64 })),
    columns: req(list(f("string"), "Column names", { min: 1, max: 64 })),
    value: req(expr("Entry as a function of i and j, none for blank")), map: one(MAPS), range: f("span","Colour limits, [0,1] by default"), numbers: f("bool","False for an image"),
    current: f("point","Highlighted [row,column]"), depends: list(f("point"),"Arrows from these [row,column] addresses to current"),
  } },
  compartment: {
    doc: "A named pool or volume whose amount or concentration shows as liquid fill, countable particles, or both. Ports: left, right, top, bottom, in, out, side.",
    fields: { size: f("point", "Width and height, [2.2, 1.8] by default"), level: expr("Liquid fill height, 0 to 1"), count: expr("Number of countable particles inside, 0 to 200"), run: expr("Moves the particles gently. t by default"), dir: one(["right", "up", "left", "down"], "Flow direction in a loop. right by default"), tone: one(TONES, "cold by default"), ...SHADE, side: one(["left", "right", "top", "bottom"], "Where its label stands. top by default"), opacity: expr("0 to 1") },
  },
  exchange: {
    doc: "A transfer arrow between two compartments or places whose shaft width follows `rate`. Opposite arrows between the same pair shift apart automatically.",
    fields: { ...ENDS, rate: req(expr("Transfer rate. Sets the width of the arrow; a negative value reverses it")), max: expr("Rate at full arrow width. If left out, exchanges in the same group share the largest current rate"), width: expr("Full shaft width in scene units"), moved: expr("How far chevrons travel along the shaft. Leave out for a steady ribbon"), shift: expr("Sideways offset from the straight line. Set automatically for two opposite arrows"), tone: one(TONES, "cold by default"), ...SHADE, side: one(["left", "right", "top", "bottom"], "Where its label stands"), opacity: expr("0 to 1") },
  },
  membrane: {
    doc: "A phospholipid bilayer between `from` and `to` with passive channels and active pumps that particles cross. Ports: from, to, out, in.",
    fields: {
      ...ENDS, thickness: expr("Thickness of the bilayer, 0.42 by default"),
      channels: list(obj({ at: expr("Place along the membrane, 0 to 1"), open: expr("Gate opening, 0 closed to 1 open. 1 by default"), flux: expr("Crossing rate; positive moves to the upper/left side, negative the other way"), moved: expr("Cumulative travel of particles, flux * t by default"), tone: one(TONES, "cold by default"), label: f("string", "Short name of the channel") }), "Passive channels"),
      pumps: list(obj({ at: expr("Place along the membrane, 0 to 1"), rate: expr("Pumping rate; 0 stops the pump"), moved: expr("Cumulative pump cycles, rate * t by default"), tone: one(TONES, "accent by default"), outTone: one(TONES, "Colour of particles pumped to the upper/left side"), inTone: one(TONES, "Colour of particles pumped to the lower/right side"), label: f("string", "Short name of the pump") }), "Active pumps"),
      tone: one(TONES, "Colour of the lipid bilayer. muted by default"), side: one(["left", "right", "top", "bottom"], "Where its label stands"), opacity: expr("0 to 1"),
    },
  },
  vessel: {
    doc: "A blood or fluid vessel between `from` and `to` whose radius follows a formula and pulses. Ports: from, to, mid.",
    fields: { ...ENDS, via: list(place(), "Points it curves through"), r: expr("Mean inner radius, 0.24 by default. May be a formula"), pulse: expr("Relative wall expansion of a travelling pulse wave, 0 by default"), phase: expr("Position of the pulse peak along the vessel, 0 to 1. t by default"), moved: expr("How far blood or fluid markers travel. t by default"), wall: expr("Relative wall thickness, 0.18 by default"), tone: one(TONES, "hot by default"), ...SHADE, side: one(["left", "right", "top", "bottom"], "Where its label stands"), opacity: expr("0 to 1") },
  },
  heart: {
    doc: "A four-chambered heart with valves that open by formula. Ports: vc (vena cava), pa (pulmonary artery), pv (pulmonary vein), ao (aorta), in, out.",
    fields: { size: expr("Overall size, 2.6 by default"), ra: expr("Right atrium fill, 0 to 1"), rv: expr("Right ventricle fill, 0 to 1"), la: expr("Left atrium fill, 0 to 1"), lv: expr("Left ventricle fill, 0 to 1"), tricuspid: expr("Tricuspid valve (RA to RV): 0 closed, 1 open"), pulmonary: expr("Pulmonary valve (RV to PA): 0 closed, 1 open"), mitral: expr("Mitral valve (LA to LV): 0 closed, 1 open"), aortic: expr("Aortic valve (LV to aorta): 0 closed, 1 open"), side: one(["left", "right", "top", "bottom"], "Where its label stands. bottom by default"), opacity: expr("0 to 1") },
  },
  reactor: {
    doc: "A stirred tank reactor with an agitator, liquid level and optional thermal jacket. Works in plant loops. Ports: in, out, side, left, right, top, bottom.",
    fields: { size: expr("2 by default"), dir: one(["right", "up", "left", "down"], "Flow direction, right by default; a loop sets it"), level: expr("Liquid fill height, 0 to 1. 0.72 by default"), run: expr("Turns of the stirrer shaft. t by default"), jacket: expr("Thermal jacket: positive warms, negative cools, 0 hides it"), tone: one(TONES, "cold by default"), ...SHADE, side: one(["left", "right", "top", "bottom"], "Where its label stands"), opacity: expr("0 to 1") },
  },
  stratum: {
    doc: "A layer of rock, soil or fluid in a cross-section, with a textbook pattern and its name inside. Its ports are top, mid, bottom, left and right.",
    fields: {
      kind: req(one(["sand", "clay", "rock", "water", "oil", "gas", "air"], "Material and textbook hatch pattern")),
      under: f("string", "Name of the stratum or water directly above this layer"),
      above: f("string", "Name of the stratum directly below this layer"),
      top: expr("Top elevation, may be a formula of x for folds and faults"),
      bottom: expr("Bottom elevation, may be a formula of x"),
      thick: expr("Thickness, may be a formula of x. 1.5 by default"),
      width: expr("Width of the cross-section. Inherited from under/above, or 10"),
      depth: expr("Depth in z for the 3d block. Inherited from under/above, or 2.4"),
      side: one(["center", "left", "right"], "Where its name sits inside the layer, center by default"),
      ...SHADE, opacity: expr("0 to 1"),
    },
  },
  water: {
    doc: "A sea surface with waves by formula, or a groundwater table across layers. Its ports are top, mid, bottom, left and right.",
    fields: {
      kind: one(["sea", "table"], "sea: water body down to the seabed. table: groundwater table line with inverted triangle"),
      level: expr("Still-water level or phreatic elevation, may be a formula of x. 0 by default"),
      wave: expr("Surface wave displacement above level, as a formula of x and t"),
      above: f("string", "Name of the seabed stratum directly below the water"),
      across: f("string", "Name of a stratum this water table crosses, to inherit its width"),
      bottom: expr("Bottom elevation for a sea without an above stratum"),
      thick: expr("Water depth below level when neither above nor bottom is set. 3 by default"),
      width: expr("Width across x. Inherited from above/across, or 10"),
      depth: expr("Depth in z in 3d. Inherited from above/across, or 2.4"),
      mark: expr("x position of the water-table triangle mark"),
      tone: one(TONES, "cold by default"),
      side: one(["center", "left", "right", "top", "bottom"], "Where its label sits"),
      ...SHADE, opacity: expr("0 to 1"),
    },
  },
  well: {
    doc: "A borehole or well with steel casing and an open or perforated bottom part that attaches to named layers. Its ports are top, shoe, open and bottom.",
    fields: {
      x: expr("Horizontal position in the cross-section, 0 by default"),
      from: f("string", "Name of the top layer where the wellhead sits"),
      to: f("string", "Name of the target layer the well reaches"),
      top: expr("Wellhead elevation, overrides from"),
      bottom: expr("Bottom elevation, overrides to and depth"),
      depth: expr("Penetration below to's top (or below wellhead when to is omitted)"),
      into: expr("Fraction of the target layer thickness to penetrate (0 to 1, 0.65 by default)"),
      open: expr("Length of the open or perforated part at the bottom"),
      r: expr("Borehole radius, 0.16 by default"),
      flow: expr("Fluid travel inside the borehole: positive flows up, negative injects down"),
      tone: one(TONES, "Fluid colour, cold by default"),
      side: one(["top", "left", "right", "bottom"], "Where its label stands, top by default"),
      ...SHADE, opacity: expr("0 to 1"),
    },
  },
  hull: {
    doc: "A floating or sunken hull with waterline, centre of gravity (G) and centre of buoyancy (B). Its ports are cg, cb, keel, deck and waterline.",
    fields: {
      on: f("string", "Name of the water or stratum whose surface sets the waterline"),
      x: expr("Horizontal position, 0 by default"),
      width: expr("Beam of the hull, 2.4 by default"),
      height: expr("Depth from keel to deck, 1.1 by default"),
      length: expr("Length along z in 3d"),
      draft: expr("Submerged depth from waterline to keel. Greater than height means sunken"),
      heel: expr("Heel angle in radians, positive tilts clockwise (to the right)"),
      cg: f("expr", "Centre of gravity height above keel (KG), or [x, y] in hull coordinates", { or: f("point") }),
      cb: f("expr", "Centre of buoyancy height above keel (KB), or [x, y] in hull coordinates", { or: f("point") }),
      shape: one(["ship", "barge", "sub"], "Cross-section shape, ship by default"),
      material: one(MATERIALS, "steel by default"),
      side: one(["top", "left", "right", "bottom"], "Where its label sits, top by default"),
      ...SHADE, opacity: expr("0 to 1"),
    },
  },
  orbit: {
    doc: "Water particles moving in wave orbits inside a named water or stratum layer. Formulas may use x, y and d (depth below mean surface).",
    fields: {
      layer: req(f("string", "Name of the water or stratum layer that holds the particles")),
      rows: expr("Number of depth rows, 4 by default"),
      cols: expr("Number of columns across the layer, 5 by default"),
      depths: list(expr("Depth below the layer's mean surface"), "Explicit depths instead of evenly spaced rows", { min: 1 }),
      rx: req(expr("Horizontal orbit semi-axis, may use x, y and d")),
      ry: expr("Vertical orbit semi-axis, may use x, y and d. Equals rx by default"),
      phase: expr("Orbit phase in radians (e.g. k*x - w*t), may use x, y and d"),
      r: expr("Radius of each particle bead"),
      tone: one(TONES, "accent by default"),
      side: one(["left", "right", "top", "bottom"], "Where its label sits"),
      ...SHADE, opacity: expr("0 to 1"),
    },
  },
  seepage: {
    doc: "Streamlines and moving droplets seeping through a named stratum or water layer. Field formulas may use x, y and d (depth below top).",
    fields: {
      layer: req(f("string", "Name of the stratum or water layer the fluid seeps through")),
      field: req(f("point", "Seepage velocity [vx, vy] at (x, y) with depth d")),
      from: one(["left", "right", "edges", "bottom", "top"], "Boundary where streamlines start, left by default"),
      lines: expr("Number of streamlines, 6 by default"),
      beads: expr("Moving droplets per line, 4 by default"),
      moved: expr("Distance droplets have travelled along each line, t by default"),
      r: expr("Radius of droplets"),
      tone: one(TONES, "cold by default"),
      side: one(["left", "right", "top", "bottom"], "Where its label sits"),
      ...SHADE, opacity: expr("0 to 1"),
    },
  },
  atom: {
    doc: "One atom. The element sets its colour and relative size, and charge shows an ion or partial charge. Its ports are left, right, top and bottom.",
    fields: {
      element: req(f("string", 'Element symbol or name, such as "O", "H", "Na", "Cl", "Fe"')),
      r: expr("Radius. Relative to the element when left out"),
      charge: expr('Net or partial charge: 1 shows "+", -2 shows "2−", 0.35 shows "δ+", -0.7 shows "δ−"'),
      symbol: f("bool", "Shows the element symbol on the atom. true by default"),
      tone: one(TONES, "Overrides the element colour when a meaning matters more"),
      ...SHADE,
      side: one(["left", "right", "top", "bottom"], "Where its label stands"),
      opacity: expr("0 to 1"),
    },
  },
  bond: {
    doc: "A chemical bond between two atoms or places: single, double, triple, partly formed, hydrogen or ionic. Its ports are from, to and mid.",
    fields: {
      ...ENDS,
      order: expr("Bond order as a formula: 1 single, 2 double, 3 triple, 0 to 1 partly formed, 1.5 resonance. 1 by default"),
      kind: one(["covalent", "hydrogen", "ionic"], "covalent by default. hydrogen draws a dotted attraction"),
      r: expr("Radius of one rod in 3d"),
      tone: one(TONES),
      ...SHADE,
      side: one(["left", "right", "top", "bottom"], "Where its label stands"),
      opacity: expr("0 to 1"),
    },
  },
  molecule: {
    doc: "A molecule with real bond lengths and angles, given by a known formula or a short list of atoms and bonds. Each atom id is a port, plus mid.",
    fields: {
      formula: f("string", 'Known molecule such as "H2O", "CO2", "CH4", "NH3", "O2", "N2", "C2H4", "C2H2", "C2H6", "C6H6", "HCl", "HF", "NaCl", "MgO", "BF3", "SO2", "CH2O", "SF6"'),
      atoms: list(obj({ id: f("string", "Name for bonds and ports"), element: req(f("string", "Element symbol or name")), at: vec("Position; worked out from bonds when left out"), charge: expr("Net or partial charge") }), "Custom atoms when formula is not used", { min: 1 }),
      bonds: list(obj({ from: req(f("string", "Atom id")), to: req(f("string", "Other atom id")), order: expr("1 single, 2 double, 3 triple, 0 to 1 partly formed"), kind: one(["covalent", "hydrogen", "ionic"]) }), "Bonds between custom atoms"),
      angle: expr("Overrides the main bond angle in radians, for triatomic or pyramidal molecules such as H2O or NH3"),
      length: expr("Overrides the bond length in Angstroms"),
      charges: f("bool", "Shows partial or ionic charge marks on a known molecule. true for ionic pairs, false otherwise"),
      symbols: f("bool", "Shows element symbols on the atoms. true by default"),
      tone: one(TONES),
      side: one(["left", "right", "top", "bottom"], "Where its label stands"),
      opacity: expr("0 to 1"),
    },
  },
  shells: {
    doc: "A Bohr-like picture of an atom and its electron shells. Its ports are inner, outer, valence, left, right, top and bottom.",
    fields: {
      element: req(f("string", 'Element symbol or name, such as "C", "O", "Na", "Cl"')),
      charge: expr("Net charge as a formula: 1 removes one outer electron, -1 adds one. 0 by default"),
      counts: list(expr("Electrons in this shell"), "Explicit electron counts from inner shell outward, such as [2, 8, 1]", { min: 1, max: 7 }),
      run: expr("Turns the electrons around the nucleus, in radians. 0 by default"),
      r: expr("Radius of the innermost shell, 0.58 by default"),
      step: expr("Gap between shells, 0.42 by default"),
      nucleus: f("bool", "Shows the nucleus at the centre. true by default"),
      valence: f("bool", "Highlights the outermost occupied shell. true by default"),
      tone: one(TONES),
      side: one(["left", "right", "top", "bottom"], "Where its label stands"),
      opacity: expr("0 to 1"),
    },
  },
  crystal: {
    doc: "A crystal lattice with its unit cell, an optional Miller plane, and rigid slip or a gliding edge dislocation. Its ports are plane, core, cell, left, right, top and bottom.",
    fields: {
      kind: req(one(["sc", "bcc", "fcc", "hcp", "NaCl", "diamond"], "Crystal structure")),
      a: expr("Lattice constant (edge length of one unit cell). 2 by default"),
      cells: vec("Unit cells along x, y and z, such as [2, 2, 1]. [1, 1, 1] by default"),
      element: f("string", 'Element of the atoms, such as "Cu", "Fe", "Si", "Na"'),
      other: f("string", 'Second element for two-species lattices such as NaCl ("Cl" by default)'),
      packing: expr("Atom radius as a share of touching hard spheres: 0.45 ball-and-stick, 1 space-filling. 0.55 by default"),
      cell: f("bool", "Draws the unit cell outline. true by default"),
      bonds: f("bool", "Draws nearest-neighbour bonds. true for diamond and NaCl, false for metals"),
      plane: vec("Miller indices [h, k, l] of a highlighted plane, such as [1, 1, 1] or [1, 0, 0]"),
      slip: expr("Shift of the upper half along the slip plane, in Burgers vectors. 0 by default"),
      slipDir: vec("Slip direction [u, v, w] in the plane. Shortest lattice vector in the plane by default"),
      lift: expr("Normal lift of the upper half off the slip plane, in units of a. 0 by default"),
      dislocation: expr("Position of a gliding edge dislocation along the slip direction, 0 to 1"),
      tone: one(TONES),
      ...SHADE,
      side: one(["left", "right", "top", "bottom"], "Where its label stands"),
      opacity: expr("0 to 1"),
    },
  },
};
for (const [type, keys] of Object.entries({ support: ["rx", "ry", "moment"], load: ["w"], slopeBlock: ["weight", "normal", "friction", "angle"], diagram: ["value"] })) {
  for (const key of keys) NODES[type].fields[key + "Label"] = f("string", "Name before the " + key + " value and its unit");
}
// A label can sit on anything
for (const [k, n] of Object.entries(NODES)) if (k !== "label" && k !== "group") n.fields.label = text(`Words next to it. $...$ is maths, {name} is a value${k === "probe" ? ". px and py are its place" : ""}`);

const SYMBOL: Fields = { label: text("Name for readers"), tex: f("string", "Symbol in TeX, as in \\omega_n"), unit: f("string", 'Unit, as in "N/m". Formulas are checked with it'), about: text("Meaning") };
const NUMS = map(f("number"));

const END = obj({ value: expr("Held at this value"), slope: expr("Given this slope, du/dx. 0 lets nothing through"), to: expr("Coupled to surroundings at this value"), by: expr("How strongly, with `to`: h/k for a wall in air"), open: f("bool", "A wave leaves without coming back") }, "What happens at this end. Held at 0 by default");

export const DOC: Fields = {
  $schema: f("string"),
  stem: req(f("number", "Version of the format: 1")),
  id: req(f("string", "Kebab case")),
  title: req(text("The phenomenon, not the topic")),
  about: req(text("What it shows, in one or two sentences. Read aloud by screen readers")),
  topics: list(f("string")),
  params: map(obj({ value: req(f("number", "Where it starts")), min: f("number", "Needed, with max, unless there are options or it is hidden"), max: f("number"), step: f("number"), options: list(obj({ value: req(f("number")), label: req(text()) }), "A choice instead of a slider"), control: one(["both", "slider", "field"], "A slider with a field to type in by default, or one of the two"), hidden: f("bool", "No control for readers"), ...SYMBOL }), "What a reader can change"),
  vars: map({ ...obj({ expr: req(expr()), ...SYMBOL }), or: expr() }, "Named formulas. Order does not matter"),
  fns: map(obj({ args: req(list(f("string"))), expr: req(expr()), about: text() }), "Functions, for shapes and curves"),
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
  events: list(obj({ when: req(f("string", "Acts when this crosses zero")), dir: one(["up", "down", "any"], "Direction of the crossing, down by default"), set: req(map(expr(), "New values of states")), about: text() }), "Impacts, switches, stops"),
  time: obj({ duration: req(f("number", "Length of the run, in the unit of t")), rate: f("number", "Units of t for one real second, 1 by default"), maxStep: f("number", "Longest step of the solver. Only for events that are over in less than a thousandth of the run"), loop: f("bool", "true by default"), autoplay: f("bool", "true by default"), label: text(), tex: f("string"), unit: f("string", "s by default") }),
  view: obj({
    mode: one(["2d", "iso", "3d"], "Opening view, 3d by default"),
    modes: list(one(["2d", "iso", "3d"]), "Views on offer"),
    center: list(f("number"), "Point in the middle of the picture. Leave center and width out: the whole run is measured and framed", { min: 3, max: 3 }),
    width: f("number", "Scene units across the picture"),
    aspect: f("number", "Width over height, 1.6 by default"),
    yaw: f("number", "Degrees around the vertical"),
    pitch: f("number", "Degrees above the horizon"),
    flat: obj({ yaw: f("number"), pitch: f("number") }, "Direction of the 2d view, from the front by default"),
    ground: f("number", "Height of the floor that catches shadows"),
  }),
  nodes: req(map(f("any", "A scene node"), "The scene, by id. x is right, y is up, z points at the reader")),
  plots: map(obj({
    title: text(),
    over: { ...map(f("span"), 'The variable that runs along the curve: { "s": [0, "L"] }. Time by default. It may be a parameter'), min: 1, max: 1 },
    x: expr("Horizontal value, the running variable by default"),
    xLabel: text(), xUnit: f("string"),
    y: req(list({ ...obj({ expr: req(expr()), label: text(), tex: f("string"), unit: f("string"), tone: one(TONES), x: expr("Horizontal value of this curve alone, instead of the `x` of the plot"), fill: f("bool", "Area to zero"), inside: f("bool", "Fills what the curve goes around"), mark: f("bool", "false: no marker and no value, for a curve that only gives the background"), dash: f("bool") }), or: f("string") }, "Curves: a name or a formula")),
    points: map(obj({ x: req(expr()), y: req(expr()), label: text(), side: one(["left", "right", "top", "bottom"], "top by default") }), "Marked points with a name, such as the states 1 to 4 of a cycle"),
    high: f("number", "Height in pixels, 148 by default. 220 suits a diagram that is read like a map"),
    yLabel: text(), yUnit: f("string"),
    now: expr("Where the marker is, in the running variable"),
    range: f("span", "Fixed vertical range"),
    equal: f("bool", "Same scale on both axes"),
    about: text(),
  })),
  readouts: list({ ...obj({ expr: req(expr()), label: text(), tex: f("string"), unit: f("string"), digits: f("number", "Significant digits, 3 by default") }), or: f("string") }, "Values shown next to the scene: names or formulas"),
  legend: list({ ...ROW, or: f("string") }, "More rows for the legend, beside those that the nodes make themselves"),
  ui: obj({
    ...Object.fromEntries(UI_PARTS.map((p) => [p, UI_BOX])),
    scene: obj({ share: f("number", "Its share of the width when something stands beside it, 0.3 to 0.85"), side: one(["left", "right"], "left by default"), height: f("number", "Pixels"), frame: f("bool", "false leaves out the line around the box") }),
  }, "Where the parts of the interface stand and how large they are. All of it can be left out"),
  equations: map(obj({ tex: req(f("string", "\\sym{k} links a symbol to the model")), about: text() })),
  story: list(obj({
    id: req(f("string")), title: req(text()), say: req(text("What to notice. {name} is a live value, $...$ is maths, [words](node) points at a part")),
    ask: obj({
      question: req(text("What the reader predicts before the scene runs. It must be answerable from the picture")),
      options: req(list(obj({
        text: req(text("What the reader may expect")),
        reply: req(text("Shown after this choice. For a wrong one: the idea it comes from, and what the scene shows instead")),
        right: f("bool", "True for exactly one option"),
      }), 'The choices, as { "text", "reply" }. The right one also has "right": true', { min: 2, max: 4 })),
      set: map(f("number"), "Parameters while the question waits. Those in the beat's own `set` come after the choice"),
    }, "Asks first. The scene waits at `at`, or at 0, and plays on once the reader has chosen or skipped"),
    show: list(f("string"), "Plots, equations, parameters and readouts to show during this beat, by name. A readout goes by its formula. Without `show`: the controls of the parameters that the beat changes"),
    set: map(f("number"), "Parameters move to these values"),
    at: f("number", "Jumps to this time"), until: f("number", "Plays to this time and stops"), play: f("bool"),
    view: obj({ mode: one(["2d", "iso", "3d"]), at: f("string", "Node to look at, for this beat"), zoom: f("number", "How much closer than the full view, for this beat"), yaw: f("number"), pitch: f("number"), center: list(f("number"), undefined, { min: 3, max: 3 }), width: f("number") }),
    focus: list(f("string"), "Nodes that stay bright while the rest fades"),
    explode: f("number", "0 assembled, 1 apart"), hold: f("number", "Seconds before the next beat"),
  }), "A guided run, like the chapters of a video"),
  checks: list(obj({
    about: req(f("string", "The law, in words")), expr: req(expr("Must be true, or equal `equals`, or stay `constant`")),
    equals: expr(), constant: f("bool", "Does not change over time"), scale: expr("Size to compare the error with"), tol: f("number", "Relative, 0.001 by default"),
    with: { ...NUMS, doc: "Parameters held at these values" }, at: f("number", "Only at this time"),
  }), "Physics that must hold for every setting. The checker runs them"),
};

export const SCHEMA_URL = "https://raw.githubusercontent.com/soezyxstt/stemblocks/main/packages/core/schema.json";

// ------------------------------------------------------------------ validation

/** A node, or a port of one: pump, pump.out, water.H1 */
export const PLACE = /^[A-Za-z_][A-Za-z0-9_-]*(\.[A-Za-z0-9_]+)?$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const NAME = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const WANT: Record<Field["t"], string> = {
  expr: "a number or a formula", vec: "[x, y] or [x, y, z]", point: "[x, y]", span: "[from, to]", text: "text", string: "text", number: "a number", bool: "true or false",
  enum: "", list: "a list", map: "an object of names", object: "an object", any: "",
};

export function validate(v: unknown, x: Field, path: string, out: Issue[]): void {
  const err = (message: string, hint?: string, at = path) => void out.push({ level: "error", path: at, message, hint });
  const isExpr = (e: unknown) => (typeof e === "number" && Number.isFinite(e)) || typeof e === "string";
  const tuple = (lo: number, hi: number) => Array.isArray(v) && v.length >= lo && v.length <= hi && v.every(isExpr);
  const bad = () => err(`Expected ${WANT[x.t]}`, x.doc);
  if (x.or) {
    const a: Issue[] = [];
    const b: Issue[] = [];
    validate(v, { ...x, or: undefined }, path, a);
    if (a.length) validate(v, x.or, path, b);
    // Report against the shape the author seems to have meant
    if (a.length && b.length) out.push(...(isObj(v) === (x.t === "object") || (Array.isArray(v) && x.t === "list") ? a : b));
    return;
  }
  switch (x.t) {
    case "any": return;
    case "expr": return isExpr(v) ? undefined : bad();
    case "vec": return tuple(2, 3) || (x.place && typeof v === "string" && PLACE.test(v)) ? undefined : bad();
    case "point": case "span": return tuple(2, 2) ? undefined : bad();
    case "string": return typeof v === "string" ? undefined : bad();
    case "text": return typeof v === "string" || (isObj(v) && Object.values(v).every((s) => typeof s === "string")) ? undefined : bad();
    case "number": return typeof v === "number" && Number.isFinite(v) ? undefined : bad();
    case "bool": return typeof v === "boolean" ? undefined : bad();
    case "enum": {
      if (typeof v === "string" && x.values!.includes(v)) return;
      const near = typeof v === "string" ? nearest(v, x.values!) : undefined;
      return err(`"${String(v)}" is not one of ${x.values!.join(", ")}`, near && `Did you mean "${near}"?`);
    }
    case "list":
      if (!Array.isArray(v)) return bad();
      if (v.length < (x.min ?? 0) || v.length > (x.max ?? Infinity)) err(`Needs ${x.min === x.max ? x.min : x.max ? `${x.min ?? 0} to ${x.max}` : `at least ${x.min}`} entries, has ${v.length}`, x.doc);
      return v.forEach((e, i) => validate(e, x.of!, `${path}.${i}`, out));
    case "map":
      if (!isObj(v)) return bad();
      for (const k in v) {
        if (!NAME.test(k)) err(`"${k}" is not a valid name`, "Use letters, digits, _ and -", `${path}.${k}`);
        validate(v[k], x.of!, `${path}.${k}`, out);
      }
      const n = Object.keys(v).length;
      if (n < (x.min ?? 0) || n > (x.max ?? Infinity)) err(`Needs ${x.min} name${x.min === 1 ? "" : "s"}, has ${n}`, x.doc);
      return;
    case "object":
      if (!isObj(v)) return bad();
      return fields(v, x.fields!, path, out);
  }
}
export function fields(v: Record<string, unknown>, x: Fields, path: string, out: Issue[]): void {
  const at = (k: string) => (path ? `${path}.${k}` : k);
  for (const k in v) {
    if (Object.hasOwn(x, k)) validate(v[k], x[k], at(k), out);
    else {
      const near = nearest(k, Object.keys(x));
      out.push({ level: "error", path: at(k), message: `Unknown field "${k}"`, hint: near ? `Did you mean "${near}"?` : `Known fields: ${Object.keys(x).join(", ")}` });
    }
  }
  for (const k in x) if (x[k].req && !(k in v)) out.push({ level: "error", path: at(k), message: `Missing "${k}"`, hint: x[k].doc });
}
export function validateNode(v: unknown, path: string, out: Issue[]): void {
  if (!isObj(v)) return void out.push({ level: "error", path, message: "Expected an object with a type" });
  const { type, ...rest } = v;
  if (typeof type !== "string" || !Object.hasOwn(NODES, type)) {
    const near = typeof type === "string" ? nearest(type, Object.keys(NODES)) : undefined;
    return void out.push({ level: "error", path: `${path}.type`, message: `Unknown node type "${String(type)}"`, hint: near ? `Did you mean "${near}"?` : `Types: ${Object.keys(NODES).join(", ")}` });
  }
  fields(rest, { ...COMMON, ...NODES[type].fields }, path, out);
  // One shape can be given in several ways, but only in one at a time. After a patch the old way may still be there
  for (const ways of ONE_OF[type] ?? []) {
    const has = ways.filter((w) => w in rest);
    if (has.length > 1) out.push({ level: "error", path: `${path}.${has[1]}`, message: `Has ${has.join(" and ")}, which say the same thing twice`, hint: `Keep one. In a patch, set the other to null` });
  }
}
const ONE_OF: Record<string, string[][]> = { extrude: [["points", "curve", "link", "rect", "disc"]], line: [["points", "curve"]], flow: [["points", "curve", "along"]], wire: [["points", "from"]], tube: [["points", "curve"]], cylinder: [["h", "from"], ["axis", "from"]], molecule: [["formula", "atoms"]] };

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
    case "string": return { ...d, type: "string" };
    case "number": return { ...d, type: "number" };
    case "bool": return { ...d, type: "boolean" };
    case "enum": return { ...d, enum: x.values };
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
      oneOf: Object.entries(NODES).map(([type, n]) => {
        const o = objectOf({ ...COMMON, ...n.fields }) as { properties: Record<string, unknown>; required: string[] };
        return { description: n.doc, ...o, properties: { type: { const: type }, ...o.properties }, required: ["type", ...o.required] };
      }),
    },
  };
  return { $schema: "https://json-schema.org/draft/2020-12/schema", $id: SCHEMA_URL, title: "StemBlocks document", ...doc };
}
