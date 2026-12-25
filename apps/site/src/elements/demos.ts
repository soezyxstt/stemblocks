/**
 * A small scene for each element, with one or two things to change. `main` is the element itself. In the
 * snippet beside it, a value that is the name of a parameter is written as the number it has now.
 */
import type { StemDoc } from "@stemblocks/core";

export type Pick = { field: string; label: string; values: (string | number | boolean)[] };
export type Demo = { main: string; say: string; doc: Omit<Partial<StemDoc>, "nodes"> & { nodes: Record<string, unknown> }; pick?: Pick[] };

const p = (value: number, min: number, max: number, step: number, label: string) => ({ value, min, max, step, label });
const METALS: Pick = { field: "material", label: "Material", values: ["aluminium", "steel", "copper", "brass", "graphite", "glass", "wood"] };
const both: StemDoc["view"] = { mode: "3d", modes: ["2d", "3d"] };
const table: StemDoc["view"] = { mode: "2d", modes: ["2d", "3d"], pitch: 38, yaw: -24 };
const flat: StemDoc["view"] = { mode: "2d", modes: ["2d", "3d"] };
const PAIR = { V: { args: ["x", "y"], expr: "1/hypot(x + a, y) - 1/hypot(x - a, y)" } };
const PLATE = { type: "box", at: [0, -0.62, 0], size: [2.4, 0.08, 0.9], material: "graphite" };
const wires = (half: number) => ({ left: { type: "wire", points: [[-1.5, 0, 0], [-half, 0, 0]] }, right: { type: "wire", points: [[half, 0, 0], [1.5, 0, 0]] } });

const network = { net: { type: "group", layout: "layered" }, A: { type: "vertex", in: "net" }, B: { type: "vertex", in: "net" }, link: { type: "edge", from: "A", to: "B", directed: true } };
export const DEMOS: Record<string, Demo> = {
  vertex: { main: "B", say: "A vertex can hold the best distance found so far.", doc: { view: both, params: { d: p(4, 1, 9, 1, "Distance") }, nodes: { ...network, B: { ...network.B, current: 1, distance: "d" } } } },
  edge: { main: "link", say: "Name the two ends. A weight can stand for cost or probability.", doc: { view: both, params: { w: p(0.5, 0, 1, 0.05, "Probability") }, nodes: { ...network, link: { ...network.link, weight: "w" } } } },
  token: { main: "dot", say: "A token follows the edge from start to end.", doc: { view: both, params: { s: p(0.4, 0, 1, 0.01, "Progress") }, nodes: { ...network, dot: { type: "token", edge: "link", s: "s" } } } },
  grid: { main: "table", say: "A cell adds the counts above and to the left. Follow the arrows.", doc: { view: both, nodes: { table: { type: "grid", rows: ["A","B","C"], columns: ["X","Y","Z"], value: "i*j+1+(i==2 && j==2)", current: [2,2], depends: [[1,2],[2,1]], range: [1,6] } } } },
  queue: {
    main: "desk", say: "Raise the arrivals towards one per minute, which is all that one server can do. Then open a second desk.",
    doc: { view: flat, time: { duration: 60, rate: 2, unit: "min" }, params: { a: p(0.8, 0.2, 1.2, 0.05, "Arrivals per minute"), c: p(1, 1, 3, 1, "Servers") }, nodes: { desk: { type: "queue", arrive: "a", work: 1, servers: "c", label: "{desk_waiting(t):1} waiting" } } },
    pick: [{ field: "look", label: "Look", values: ["people", "boxes"] }],
  },
  schedule: {
    main: "plan", say: "Four jobs on one processor. A long turn is fair to nobody, and a very short one makes everybody late.",
    doc: { view: flat, time: { duration: 26, rate: 3 }, params: { q: p(3, 1, 9, 1, "Longest turn") }, nodes: { cpu: { type: "queue", arrive: [0, 1, 2, 3], work: [8, 4, 9, 5], slice: "q", look: "boxes", names: ["A", "B", "C", "D"], rows: 1, tones: ["velocity", "force", "reaction", "moment"] }, plan: { type: "schedule", of: "cpu", at: { below: "cpu", gap: 0.5 } } } },
    pick: [{ field: "rows", label: "Rows", values: ["customers", "servers"] }],
  },
  array: { main: "row", say: "Swap the outer values. The pointers stay at their addresses.", doc: { view: both, params: { s: p(0.45, 0, 1, 0.01, "Swap") }, nodes: { row: { type: "array", values: [8, 3, 5, 2], head: 0, tail: 3, swap: [0, 3, "s"] } } } },
  box: {
    main: "block", pick: [METALS], say: "A beam, a table, a cart or a wall. The rounded edges catch the light, so a box never looks like cardboard.",
    doc: { params: { w: p(1.5, 0.5, 2, 0.05, "Width"), h: p(0.8, 0.3, 1.4, 0.05, "Height"), q: p(0.06, 0, 0.15, 0.01, "Edge radius") }, nodes: { block: { type: "box", size: ["w", "h", 0.8], round: "q", material: "aluminium" } } },
  },
  sphere: {
    main: "ball", pick: [METALS, { field: "finish", label: "Finish", values: ["matt", "satin", "gloss", "metal", "glow"] }], say: "A ball bearing, a bob or a planet. With repeat it becomes the bead of a flow, a cloud of electrons or a gas.",
    doc: { params: { r: p(0.6, 0.25, 0.9, 0.05, "Radius") }, nodes: { ball: { type: "sphere", r: "r", material: "copper", finish: "metal" } } },
  },
  cylinder: {
    main: "pipe", pick: [METALS], say: "A shaft, a disc or a pipe. Give two ends, or a height. An inner radius makes it hollow, and an arc leaves it open.",
    doc: { params: { h: p(1.4, 0.2, 2, 0.05, "Height"), r: p(0.6, 0.4, 0.9, 0.02, "Radius"), b: p(0.34, 0, 0.38, 0.02, "Radius of the bore"), a: p(4.7, 1, 6.28, 0.05, "Sweep in radians") }, nodes: { pipe: { type: "cylinder", h: "h", r: "r", inner: "b", arc: [0.3, "a"], material: "steel" } } },
  },
  lathe: {
    main: "nozzle", pick: [METALS], say: "Anything that comes from a lathe: pistons, flanges, nozzles, domes. Draw half of the section, and it turns around the axis. The cut takes a slice out, so you see how thick the wall is.",
    doc: { params: { n: p(0.24, 0.14, 0.45, 0.01, "Radius of the throat"), m: p(0.55, 0.3, 0.8, 0.01, "Radius of the mouth"), c: p(1, 0, 1, 0.02, "How far it is cut open") }, nodes: { nozzle: { type: "lathe", profile: [[0.42, 0], [0.75, 0], [0.75, 0.12], [0.5, 0.12], [0.46, 0.4], ["n", 0.75], ["m", 1.5], ["m - 0.06", 1.5], ["n - 0.06", 0.75], [0.4, 0.4], [0.42, 0]], cut: { wedge: "2*pi/3", amount: "c" }, material: "steel" } } },
  },
  extrude: {
    main: "link", pick: [METALS], say: "A flat outline with a thickness: links, plates, gears, brackets. The outline can be corners, a curve, a rectangle, a disc or a link with two eyes.",
    doc: { params: { L: p(1.5, 0.9, 2, 0.05, "Between the eyes"), d: p(0.22, 0.05, 0.5, 0.01, "Thickness"), e: p(0.2, 0.08, 0.28, 0.01, "Radius of the hole") }, nodes: { link: { type: "extrude", link: { length: "L", r0: 0.42, r1: 0.26 }, holes: [{ r: "e" }, { at: ["L", 0], r: 0.13 }], depth: "d", material: "steel" } } },
  },
  sweep: {
    main: "beam", pick: [METALS], say: "An outline that follows a path: a beam that bends, a rail, a duct. The colour may show a stress on every point of the section.",
    doc: { params: { f: p(0.35, 0, 0.6, 0.01, "Sag"), k: p(0, 0, 1.6, 0.05, "Twist in radians") }, nodes: { beam: { type: "sweep", path: { over: { s: [0, 1, 40] }, at: ["2.6*s - 1.3", "-4*f*s*(1 - s)", 0] }, points: [[-0.2, -0.24], [0.2, -0.24], [0.2, -0.17], [0.04, -0.17], [0.04, 0.17], [0.2, 0.17], [0.2, 0.24], [-0.2, 0.24], [-0.2, 0.17], [-0.04, 0.17], [-0.04, -0.17], [-0.2, -0.17]], twist: "k*s", material: "steel" } } },
  },
  tube: {
    main: "pipe", pick: [METALS], say: "A round wire or pipe along any path: a coil, a handle, a hose, a winding.",
    doc: { params: { n: p(3, 1, 6, 0.25, "Turns"), r: p(0.07, 0.02, 0.12, 0.005, "Radius") }, nodes: { pipe: { type: "tube", curve: { over: { s: [0, 1, 160] }, at: ["0.55*cos(tau*n*s)", "1.4*s - 0.7", "0.55*sin(tau*n*s)"] }, r: "r", material: "copper" } } },
  },
  spring: {
    main: "spring", pick: [{ field: "turns", label: "Turns", values: [5, 8, 12] }], say: "Give it two ends. When they move, the coil stretches and keeps its number of turns.",
    doc: { params: { L: p(1.5, 0.8, 2.4, 0.02, "Length"), r: p(0.24, 0.12, 0.34, 0.01, "Radius of the coil") }, nodes: { spring: { type: "spring", from: [-1.2, 0, 0], to: ["L - 1.2", 0, 0], r: "r", wire: 0.03, turns: 8, material: "steel" }, wall: { type: "box", at: [-1.26, 0, 0], size: [0.12, 0.9, 0.9], material: "graphite" }, cart: { type: "box", at: ["L - 1.2 + 0.3", 0, 0], size: [0.6, 0.6, 0.6], material: "copper", drag: { param: "L", along: "x" } } } },
  },
  damper: {
    main: "damper", say: "A cylinder with a piston in oil. The rod slides out of the cylinder when the two ends move apart.",
    doc: { params: { L: p(1.6, 1.1, 2.1, 0.02, "Length"), r: p(0.16, 0.1, 0.26, 0.01, "Radius of the cylinder") }, nodes: { damper: { type: "damper", from: [-1.2, 0, 0], to: ["L - 1.2", 0, 0], r: "r", material: "aluminium" }, wall: { type: "box", at: [-1.26, 0, 0], size: [0.12, 0.9, 0.9], material: "graphite" }, cart: { type: "box", at: ["L - 1.2 + 0.3", 0, 0], size: [0.6, 0.6, 0.6], material: "copper", drag: { param: "L", along: "x" } } } },
  },
  wire: {
    main: "wire", pick: [{ field: "dots", label: "Dots", values: ["start", "end", "both"] }], say: "It turns at right angles by itself: along x first, then y, then z. A dot shows where wires meet.",
    doc: { view: both, params: { x: p(1.1, 0.2, 1.4, 0.05, "End, across"), y: p(0.7, -0.7, 0.9, 0.05, "End, up") }, nodes: { wire: { type: "wire", points: [[-1.2, -0.3, 0], ["x", "y", 0]], dots: "both", r: 0.035 } } },
  },
  joint: { main: "part", say: "Use the joint name as the end of each bar that meets here.", doc: { view: both, nodes: {"part": {"type": "joint", "r": 0.06}, "arm": {"type": "member", "from": "part", "to": [1,0,0]}, "brace": {"type": "member", "from": "part", "to": [0.8,0.6,0]}} } },
  support: { main: "part", pick: [{ field: "kind", label: "Bearing", values: ["pin", "roller", "fixed"] }], say: "The arrow shows the vertical reaction. Change the bearing below it.", doc: { view: both, nodes: {"part": {"type": "support", "kind": "pin", "ry": 12, "size": 0.12}, "beam": {"type": "member", "from": [-0.5,0,0], "to": [0.5,0,0]}} } },
  member: { main: "part", say: "The bend follows a sine curve between the joints.", doc: { view: both, nodes: {"part": {"type": "member", "to": [1, 0, 0], "from": [-1, 0, 0], "bend": "-0.3*sin(pi*px)", "size": 0.08}} } },
  load: { main: "part", say: "The load increases from left to right. Arrow lengths follow the formula.", doc: { view: both, nodes: {"part": {"type": "load", "to": [1, 0, 0], "from": [-1, 0, 0], "w": "0.2+0.6*px"}, "bar": {"type": "member", "to": [1, 0, 0], "from": [-1, 0, 0]}} } },
  cable: { main: "part", say: "The cable dips most at midspan.", doc: { view: both, nodes: {"part": {"type": "cable", "to": [1, 0, 0], "from": [-1, 0, 0], "sag": 0.45}} } },
  pulley: { main: "part", say: "Connect each cable to a named point on the rim.", doc: { view: both, nodes: {"part": {"type": "pulley", "r": 0.5}, "left": {"type": "cable", "to": "part.left", "from": [-1.2, -1, 0]}, "right": {"type": "cable", "to": "part.right", "from": [1.2, -1, 0]}} } },
  diagram: { main: "graph", say: "Move the section to read the shear below the beam. The fill changes colour at zero.", doc: { view: both, params: { s: p(0.3, 0, 1, 0.05, "Section"), R: { value: 12, unit: "kN", hidden: true } }, nodes: { beam: { type: "member", from: [-2,0,0], to: [2,0,0], s: "s" }, cut: { type: "joint", at: "beam.station" }, graph: { type: "diagram", member: "beam", value: "R*(1-2*px)", s: "s", valueLabel: "V max" } } } },
  slopeBlock: { main: "part", say: "The block turns with the ramp. Friction acts along the surface.", doc: { view: both, nodes: {"part": {"type": "slopeBlock", "to": [1, 1, 0], "from": [-1, 0, 0], "friction": 0.42, "normal": 0.84, "weight": 0.94}} } },
  resistor: {
    main: "resistor", say: "In 3D the colour bands follow the resistance. In the flat view it is the usual rectangle.",
    doc: { view: both, params: { R: { value: 4700, label: "Resistance", unit: "ohm", options: [{ value: 220, label: "220 Ω" }, { value: 4700, label: "4.7 kΩ" }, { value: 1000000, label: "1 MΩ" }] } }, nodes: { resistor: { type: "resistor", from: [-0.7, 0, 0], to: [0.7, 0, 0], value: "R", label: "$R$" }, ...wires(0.7) } },
  },
  capacitor: {
    main: "capacitor", say: "The plates show how much charge they hold, and which plate is positive.",
    doc: { view: both, params: { q: p(0.7, -1, 1, 0.05, "Charge"), g: p(0.3, 0.12, 0.5, 0.01, "Gap") }, nodes: { capacitor: { type: "capacitor", from: [-0.7, 0, 0], to: [0.7, 0, 0], gap: "g", size: 0.9, charge: "q", label: "$C$" }, ...wires(0.7) } },
  },
  inductor: {
    main: "coil", pick: [{ field: "turns", label: "Turns", values: [5, 9, 14] }], say: "A coil on an iron core. In the flat view it is a row of arcs.",
    doc: { view: both, params: { d: p(0.45, 0.25, 0.6, 0.01, "Diameter") }, nodes: { coil: { type: "inductor", from: [-0.8, 0, 0], to: [0.8, 0, 0], size: "d", turns: 9, label: "$L$" }, ...wires(0.8) } },
  },
  source: {
    main: "source", pick: [{ field: "kind", label: "Kind", values: ["battery", "dc", "ac"] }], say: "A battery or a supply. The plus end is `to`, so the current leaves there. No part here has a typed place: the wires between them say where each one stands.",
    doc: {
      view: { ...table, pitch: 24 }, params: { U: { ...p(9, 1, 12, 0.5, "Voltage"), unit: "V" } },
      nodes: {
        source: { type: "source", kind: "battery", side: "left", label: "{U:2}" }, resistor: { type: "resistor", value: 470, label: "$R$" }, lamp: { type: "lamp", light: "(U/12)^2", label: "Lamp" }, meter: { type: "voltmeter", label: "{U*0.6:2|V}" },
        a: { type: "wire", from: "source.to", to: "resistor.from" }, b: { type: "wire", from: "resistor.to", to: "lamp.from" }, c: { type: "wire", from: "lamp.to", to: "source.from" }, d: { type: "wire", from: "resistor.to", to: "meter.from" }, e: { type: "wire", from: "meter.to", to: "source.from" },
      },
    },
  },
  switch: {
    main: "switch", say: "The blade turns between open and closed. Connect `on` to an event, and the circuit reacts.",
    doc: { view: both, params: { k: p(0.35, 0, 1, 0.01, "Closed") }, nodes: { switch: { type: "switch", from: [-0.7, 0, 0], to: [0.7, 0, 0], on: "k" }, ...wires(0.7) } },
  },
  lamp: {
    main: "lamp", say: "Tie `light` to the power in the lamp, and it is as bright as the model says.",
    doc: { view: both, params: { k: p(0.7, 0, 1, 0.01, "Light") }, nodes: { lamp: { type: "lamp", from: [-0.7, 0, 0], to: [0.7, 0, 0], light: "k", size: 0.7 }, ...wires(0.7) } },
  },
  ground: {
    main: "ground", say: "The place where the voltage is zero.",
    doc: { view: both, params: { z: p(0.6, 0.3, 0.9, 0.02, "Width") }, nodes: { ground: { type: "ground", from: [0, 0.2, 0], to: [0, -0.4, 0], size: "z" }, line: { type: "wire", points: [[-1.2, 0.2, 0], [1.2, 0.2, 0]] } } },
  },
  flow: {
    main: "charge", say: "Beads that move as far as the charge has moved. They slow down, stop and turn around with the current.",
    doc: { view: both, time: { duration: 60 }, states: { q: { init: 0, rate: "i", live: true } }, params: { i: p(0.5, -1, 1, 0.05, "Current") }, nodes: { charge: { type: "flow", points: [[-1.1, -0.6, 0], [1.1, -0.6, 0], [1.1, 0.6, 0], [-1.1, 0.6, 0]], closed: true, moved: "q", gap: 0.3, r: 0.055 }, loop: { type: "wire", points: [[-1.1, -0.6, 0], [1.1, -0.6, 0], [1.1, 0.6, 0], [-1.1, 0.6, 0], [-1.1, -0.6, 0]], opacity: 0.45 } } },
  },
  // Plants: each machine with a pipe on both sides, so that the direction shows
  ...Object.fromEntries((
    [
      ["pump", "Raises the pressure of a liquid. In the flat view the triangle points the way the liquid goes.", "Work in", 0, 0],
      ["compressor", "Squeezes a gas. It gets narrower because the gas needs less room.", "Work in", 1, 1],
      ["turbine", "Gas expands and turns the blades. It gets wider because the gas needs more room.", "Work out", 1, 0.9],
      ["boiler", "Liquid comes in, heat makes it boil, and vapour leaves.", "Heat in", 0, 1],
      ["evaporator", "Boils a cold liquid with the heat of a room. This is the cold side of a refrigerator.", "Heat in", 0.2, 1],
      ["condenser", "Vapour gives its heat to a cooled tube and leaves as liquid.", "Heat out", 1, 0],
    ] as const
  ).map(([type, say, label, a, b]): [string, Demo] => [type, {
    main: type, say,
    doc: { view: both, time: { duration: 60 }, params: { E: p(40, 0, 100, 5, label), z: p(2, 1.4, 2.4, 0.1, "Size") }, nodes: { [type]: { type, energy: "E", size: "z" }, before: { type: "pipe", from: [-2.6, 0, 0], to: `${type}.in`, dry: a }, after: { type: "pipe", from: `${type}.out`, to: [2.6, 0, 0], dry: b } } },
  }])),
  valve: {
    main: "valve", pick: [{ field: "kind", label: "Kind", values: ["gate", "globe", "ball", "check", "control", "relief"] }], say: "The narrow place takes pressure away and gives no work back. In a refrigerator part of the liquid boils here.",
    doc: { view: both, time: { duration: 60 }, params: { z: p(2, 1.4, 2.4, 0.1, "Size"), x: p(0.3, 0, 1, 0.05, "Vapour after it") }, nodes: { valve: { type: "valve", size: "z" }, before: { type: "pipe", from: [-2.6, 0, 0], to: "valve.in" }, after: { type: "pipe", from: "valve.out", to: [2.6, 0, 0], dry: "x" } } },
  },
  tank: {
    main: "tank", pick: [{ field: "kind", label: "Kind", values: ["closed", "storage", "open", "sphere"] }], say: "Holds liquid between two parts of a plant.",
    doc: { view: both, time: { duration: 60 }, params: { f: p(0.6, 0, 1, 0.05, "How full") }, nodes: { tank: { type: "tank", level: "f" }, before: { type: "pipe", from: [-2.6, 0, 0], to: "tank.in" }, after: { type: "pipe", from: "tank.out", to: [2.6, 0, 0] } } },
  },
  pipe: {
    main: "pipe", pick: [{ field: "look", label: "Look", values: ["pipe", "line"] }], say: "Give it two ports and it finds its way at right angles. `dry` says how much of the fluid is vapour.",
    doc: { view: both, time: { duration: 60 }, params: { x: p(0.4, 0, 1, 0.05, "Share of vapour"), y: p(1, -1, 1.4, 0.1, "Height of the tank") }, nodes: { pipe: { type: "pipe", from: "pump.out", to: "tank.in", dry: "x" }, pump: { type: "pump", at: [-2, 0, 0] }, tank: { type: "tank", at: [2, "y", 0] } } },
  },
  tracer: {
    main: "drop", say: "One marked bit of fluid. A chart that uses `passed(s)` moves its marker together with it.",
    doc: { view: both, params: { s: p(0.5, 0, 4, 0.05, "Place in the loop") }, nodes: { drop: { type: "tracer", loop: "plant", s: "s" }, plant: { type: "group", layout: "loop" }, pump: { type: "pump", in: "plant", run: 0 }, boiler: { type: "boiler", in: "plant", run: 0 }, turbine: { type: "turbine", in: "plant", run: 0 }, condenser: { type: "condenser", in: "plant", run: 0 }, a: { type: "pipe", in: "plant", from: "pump.out", to: "boiler.in", moved: 0 }, b: { type: "pipe", in: "plant", from: "boiler.out", to: "turbine.in", dry: 1, moved: 0 }, c: { type: "pipe", in: "plant", from: "turbine.out", to: "condenser.in", dry: 0.9, moved: 0 }, d: { type: "pipe", in: "plant", from: "condenser.out", to: "pump.in", moved: 0 } } },
  },
  // Process units
  tubeReactor: {
    main: "pfr", say: "Slices of fluid travel along and never mix with each other, so a species fades on the way. With `packed` it is a bed of catalyst.",
    doc: { view: both, time: { duration: 60 }, params: { k: p(3, 0, 6, 0.2, "Rate times time") }, nodes: { pfr: { type: "tubeReactor", run: "0.6*t", mix: { A: "exp(-k*px)" } }, feed: { type: "pipe", from: [-2.8, 0, 0], to: "pfr.in", tone: "accent" }, out: { type: "pipe", from: "pfr.out", to: [2.8, 0, 0] } } },
  },
  distillation: {
    main: "column", say: "Vapour rises through the trays and liquid runs down from one to the next. `color` and `mix` may use `px`, the height from 0 to 1.",
    doc: { view: both, time: { duration: 60 }, params: { n: p(8, 3, 16, 1, "Trays"), f: p(4, 1, 8, 1, "Feed tray") }, nodes: { column: { type: "distillation", size: 2.6, trays: "n", feed: "min(f, n)", mix: { Light: "0.1 + 0.8*px", Heavy: "0.9 - 0.8*px" } } } },
  },
  absorber: {
    main: "tower", say: "Gas rises through the packing, and liquid that trickles down takes one species out of it.",
    doc: { view: both, time: { duration: 60 }, params: { n: p(2.5, 0, 5, 0.25, "How well it washes") }, nodes: { tower: { type: "absorber", size: 2.6, mix: { SO2: "0.8*exp(-n*px)" } } } },
  },
  flash: {
    main: "drum", say: "A hot feed parts into vapour and liquid. Give each of them its own shares.",
    doc: { view: both, time: { duration: 60 }, params: { f: p(0.45, 0.1, 0.9, 0.05, "Level"), x: p(0.3, 0, 1, 0.05, "Light part in the liquid") }, nodes: { drum: { type: "flash", size: 2.4, level: "f", mix: { Light: "x", Heavy: "1 - x" }, vapour: { Light: "2.5*x/(1 + 1.5*x)", Heavy: "1 - 2.5*x/(1 + 1.5*x)" } } } },
  },
  mixer: {
    main: "tee", say: "Two streams become one. `share` is the part that comes in above, and sets the widths.",
    doc: { view: both, time: { duration: 60 }, params: { s: p(0.5, 0.1, 0.9, 0.05, "Share of the upper stream") }, nodes: { tee: { type: "mixer", share: "s" } } },
  },
  divider: {
    main: "tee", say: "One stream becomes two with the same composition, for example for a recycle.",
    doc: { view: both, time: { duration: 60 }, params: { s: p(0.7, 0.1, 0.9, 0.05, "Share that goes up") }, nodes: { tee: { type: "divider", share: "s" } } },
  },
  membraneUnit: {
    main: "module", say: "Water passes the membrane, and most of the salt stays behind and gets stronger along the way.",
    doc: { view: both, time: { duration: 60 }, params: { r: p(0.6, 0, 0.8, 0.05, "Water that passes") }, nodes: { module: { type: "membraneUnit", mix: { Salt: "min(1, 0.15/(1 - r*px))" }, permeate: { Salt: 0.02 } } } },
  },
  crystalliser: {
    main: "vessel", say: "Crystals grow in a stirred vessel and sink into the cone.",
    doc: { view: both, time: { duration: 60 }, params: { n: p(50, 0, 150, 5, "Crystals"), g: p(0.1, 0.04, 0.2, 0.01, "Size of a crystal") }, nodes: { vessel: { type: "crystalliser", crystals: "n", grain: "g" } } },
  },
  filter: {
    main: "filter", say: "The cloth holds the solid back. The cake grows, and clear liquid runs out below.",
    doc: { view: both, time: { duration: 60 }, params: { c: p(0.4, 0, 1, 0.05, "Cake"), f: p(0.5, 0, 1, 0.05, "Filtrate") }, nodes: { filter: { type: "filter", cake: "c", level: "f", mix: { Solid: 0.5 } } } },
  },
  shares: {
    main: "bar", say: "The key to the dots of a mixture: a bar cut into shares, with the names in their colours.",
    doc: { view: both, params: { x: p(0.6, 0, 1, 0.05, "Share of A") }, nodes: { bar: { type: "shares", size: [3, 0.4], values: true, mix: { A: "x", B: "1 - x" } } } },
  },
  // Laboratory
  glassware: {
    main: "glass", pick: [{ field: "kind", label: "Vessel", values: ["beaker", "conical", "round", "volumetric", "cylinder", "tube", "dish"] }], say: "Give the volume, and the level follows from the shape. Vessels without `size` share one scale, so equal volumes look equal.",
    doc: { view: both, time: { duration: 60 }, params: { V: p(60, 0, 100, 5, "Volume") }, nodes: { glass: { type: "glassware", kind: "beaker", volume: "V" } } },
  },
  burette: {
    main: "burette", say: "The scale starts at 0 at the top, and `used` is what has run out. Drops fall while the tap is open.",
    doc: { view: both, time: { duration: 60 }, params: { V: p(18, 0, 50, 1, "Volume used"), q: p(0.4, 0, 1, 0.05, "Tap open") }, nodes: { flask: { type: "glassware", kind: "conical", size: 1.3, volume: "30 + V", at: [0, -1.2, 0] }, burette: { type: "burette", at: [0, 1.2, 0], used: "V", open: "q", to: "flask.surface" } } },
  },
  pipette: {
    main: "pipette", say: "Holds one exact volume, up to the mark on its neck.",
    doc: { view: both, time: { duration: 60 }, params: { V: p(25, 0, 25, 1, "Volume") }, nodes: { pipette: { type: "pipette", volume: "V" } } },
  },
  burner: {
    main: "burner", say: "With air the flame is blue and hot. Close the hole, and it turns yellow.",
    doc: { view: both, time: { duration: 60 }, params: { f: p(1, 0, 1.5, 0.05, "Flame"), a: p(1, 0, 1, 0.05, "Air") }, nodes: { burner: { type: "burner", flame: "f", air: "a" } } },
  },
  balance: {
    main: "balance", pick: [{ field: "kind", label: "Kind", values: ["digital", "beam"] }], say: "A digital balance shows a value of the model. A beam balance tilts by an angle.",
    doc: { view: both, params: { m: p(0.05, -0.2, 0.2, 0.01, "Tilt and reading") }, nodes: { balance: { type: "balance", value: "m", tilt: "m" } } },
  },
  liebig: {
    main: "condenser", say: "Vapour turns into drops in the inner tube, while cooling water runs around it.",
    doc: { view: both, time: { duration: 60 }, params: { v: p(0.7, 0, 1, 0.05, "Vapour") }, nodes: { condenser: { type: "liebig", from: [-1.6, 0.6, 0], to: [1.6, -0.6, 0], vapour: "v" } } },
  },
  gasSyringe: {
    main: "syringe", say: "The plunger stands where the volume says, and the number of molecules stays the same.",
    doc: { view: both, time: { duration: 60 }, params: { V: p(60, 20, 100, 5, "Volume of the gas") }, nodes: { syringe: { type: "gasSyringe", volume: "V", count: 30 } } },
  },
  electrocell: {
    main: "cell", pick: [{ field: "kind", label: "Kind", values: ["galvanic", "electrolytic"] }], say: "Electrons run through the wire, and ions through the liquid and the bridge. `moved` drives all of them.",
    doc: { view: both, time: { duration: 60 }, params: { w: p(0, 0, 1, 0.05, "Plates used up") }, nodes: { cell: { type: "electrocell", moved: "1.5*t", wear: "w", right: "1 - w" } } },
  },
  // Electronics, logic and control
  diode: {
    main: "diode", say: "Lets current through from `from` to `to` only. It fills with colour while it conducts.",
    doc: { view: both, params: { i: p(0.8, 0, 1, 0.05, "Conducts") }, nodes: { diode: { type: "diode", from: [-0.7, 0, 0], to: [0.7, 0, 0], size: 0.6, on: "i" }, ...wires(0.7) } },
  },
  led: {
    main: "led", pick: [{ field: "glow", label: "Light", values: ["red", "green", "blue", "yellow", "white"] }], say: "A diode that shines. The current sets how bright it is.",
    doc: { view: both, params: { i: p(0.8, 0, 1, 0.05, "Brightness") }, nodes: { led: { type: "led", from: [-0.7, 0, 0], to: [0.7, 0, 0], size: 0.6, light: "i", glow: "red" }, ...wires(0.7) } },
  },
  ammeter: {
    main: "meter", say: "Stands in the line, because it measures the current that runs through it.",
    doc: { view: both, params: { i: p(0.6, 0, 1, 0.05, "Current") }, nodes: { meter: { type: "ammeter", from: [-0.7, 0, 0], to: [0.7, 0, 0], size: 0.9, value: "i", label: "{i:2} A" }, ...wires(0.7) } },
  },
  voltmeter: {
    main: "meter", say: "Stands beside a part, because it measures the voltage between two places.",
    doc: { view: both, params: { v: p(6, 0, 12, 0.5, "Voltage") }, nodes: { meter: { type: "voltmeter", from: [-0.7, 0.9, 0], to: [0.7, 0.9, 0], size: 0.8, value: "v", max: 12, label: "{v:2} V" }, part: { type: "resistor", from: [-0.7, 0, 0], to: [0.7, 0, 0], size: 0.4 }, a: { type: "wire", from: "part.from", to: "meter.from", dots: "start" }, b: { type: "wire", from: "part.to", to: "meter.to", dots: "start" }, ...wires(0.7) } },
  },
  transistor: {
    main: "q", pick: [{ field: "kind", label: "Kind", values: ["npn", "pnp", "nmos", "pmos"] }], say: "A small signal on the left controls the current that runs down on the right. Its ports have names, such as `q.base` or `q.drain`.",
    doc: { view: both, params: { i: p(0.8, 0, 1, 0.05, "Conducts") }, nodes: { q: { type: "transistor", kind: "npn", on: "i" } } },
  },
  opamp: {
    main: "amp", pick: [{ field: "top", label: "Input on top", values: ["minus", "plus"] }], say: "The triangle of every amplifier circuit. Here the output goes back to the minus input.",
    doc: { view: both, params: { z: p(1.5, 1, 2, 0.1, "Size") }, nodes: { amp: { type: "opamp", size: "z", top: "minus" }, back: { type: "wire", from: "amp.out", to: "amp.minus" }, in: { type: "terminal", at: [-1.7, -0.33, 0], label: "in", side: "left" }, out: { type: "terminal", at: [1.7, 0, 0], label: "out", side: "right" }, a: { type: "wire", from: "in.out", to: "amp.plus" }, b: { type: "wire", from: "amp.out", to: "out.in" } } },
  },
  transformer: {
    main: "coils", say: "Two coils on one iron core. The numbers of turns set the ratio of the voltages.",
    doc: { view: both, params: { a: p(8, 2, 12, 1, "Turns on the left"), b: p(4, 2, 12, 1, "Turns on the right") }, nodes: { coils: { type: "transformer", size: 2, turns: ["a", "b"] } } },
  },
  gate: {
    main: "g", pick: [{ field: "kind", label: "Kind", values: ["and", "or", "nand", "nor", "xor", "xnor"] }], say: "Two inputs and an output. The block works out the output with a formula, and the wires show 0 or 1.",
    doc: { view: both, params: { a: p(1, 0, 1, 1, "Input a"), b: p(0, 0, 1, 1, "Input b") }, nodes: { g: { type: "gate", kind: "and" }, a: { type: "wire", from: [-1.8, 0.27, 0], to: "g.a", bit: "a" }, b: { type: "wire", from: [-1.8, -0.27, 0], to: "g.b", bit: "b", side: "bottom" } } },
  },
  ...Object.fromEntries((
    [
      ["transfer", "motor", "Holds what a part of a system does to its signal."],
      ["sum", "error", "Adds and subtracts signals. Here it compares what is wanted with what is there."],
      ["takeoff", "split", "The signal goes on, and also back. Both ways carry the same value."],
      ["terminal", "want", "Where a signal comes in or goes out."],
      ["signal", "back", "An arrow between two blocks. It finds its own way, also back to the start."],
    ] as const
  ).map(([type, main, say]): [string, Demo] => [type, { main, say, doc: { view: both, nodes: {
    loop: { type: "group", layout: "flow" }, want: { type: "terminal", in: "loop", label: "Wanted" }, error: { type: "sum", in: "loop" }, motor: { type: "transfer", in: "loop", text: "$G$", label: "Motor" }, split: { type: "takeoff", in: "loop" }, speed: { type: "terminal", in: "loop", label: "Speed" },
    a: { type: "signal", in: "loop", from: "want.out", to: "error.in" }, b: { type: "signal", in: "loop", from: "error.out", to: "motor.in" }, c: { type: "signal", in: "loop", from: "motor.out", to: "split.in" }, d: { type: "signal", in: "loop", from: "split.out", to: "speed.in" }, back: { type: "signal", in: "loop", from: "split.bottom", to: "error.bottom" },
  } } }])),
  arrow: {
    main: "push", pick: [{ field: "labelAt", label: "Place of the name", values: ["tip", "middle", "tail"] }, { field: "tone", label: "Meaning", values: ["force", "velocity", "acceleration", "field"] }, { field: "tip", label: "Tip", values: ["cone", "bar", "dot", "both", "none"] }], say: "Its components are in the unit of the quantity, and `len` turns them into a length. The colour says what kind of quantity it is.",
    doc: { params: { x: p(1.1, -1.4, 1.4, 0.05, "To the right"), y: p(0.7, -0.6, 1.2, 0.05, "Up") }, nodes: { push: { type: "arrow", at: [0, 0, 0], vec: ["x", "y", 0], tone: "force", tip: "cone", r: 0.045, label: "$F$" }, ball: { type: "sphere", r: 0.22, material: "graphite" } } },
  },
  angle: {
    main: "turn", pick: [{ field: "arrow", label: "Arrowhead", values: [true, false] }], say: "Shows an angle, or a turning moment when it has an arrowhead.",
    doc: { params: { a: p(0.9, 0.1, 5.5, 0.05, "Angle in radians") }, nodes: { turn: { type: "angle", from: 0, to: "a", r: 0.75, arrow: true, tone: "accent", label: "$\\theta$" }, base: { type: "line", points: [[0, 0, 0], [1.4, 0, 0]], tone: "muted" }, arm: { type: "cylinder", from: [0, 0, 0], to: ["1.3*cos(a)", "1.3*sin(a)", 0], r: 0.045, material: "steel" }, hub: { type: "sphere", r: 0.1, material: "graphite" } } },
  },
  dimension: {
    main: "size", say: "A measuring line as on a drawing. `offset` moves it away from the part.",
    doc: { params: { L: { ...p(1.6, 0.6, 2.2, 0.05, "Length"), tex: "L", unit: "m" } }, view: both, nodes: { size: { type: "dimension", from: ["-L/2", 0.3, 0.3], to: ["L/2", 0.3, 0.3], offset: [0, 0.35, 0], label: "$L$ = {L}" }, part: { type: "box", size: ["L", 0.6, 0.6], material: "aluminium" } } },
  },
  label: {
    main: "note", pick: [{ field: "side", label: "Side", values: ["left", "right", "top", "bottom"] }], say: "A name, a symbol or a live value. It stays upright and readable from every side.",
    doc: { params: { m: { ...p(2, 0.5, 5, 0.1, "Mass"), unit: "kg" } }, nodes: { note: { type: "label", at: [0, 0.65, 0], text: "$m$ = {m}", side: "top" }, load: { type: "cylinder", h: 0.9, r: "0.3 + 0.06*m", material: "brass" } } },
  },
  line: {
    main: "wave", pick: [{ field: "dash", label: "Dashed", values: [false, true] }], say: "It has the same width on the screen at every distance. Use it for axes, paths and graphs in space.",
    doc: { params: { A: p(0.45, 0.05, 0.8, 0.01, "Height"), n: p(2, 0.5, 5, 0.1, "Waves") }, nodes: { wave: { type: "line", curve: { over: { s: [0, 1, 200] }, at: ["2.8*s - 1.4", "A*sin(tau*n*s)", 0] }, width: 3, dash: false, tone: "accent" }, axis: { type: "line", points: [[-1.5, 0, 0], [1.5, 0, 0]], tone: "muted" } } },
  },
  trail: {
    main: "path", pick: [{ field: "fade", label: "Fade tail", values: [true, false] }, { field: "future", label: "Dashed future", values: [true, false] }], say: "Draws where a point has been and where it will go. Fade older parts with `fade` and show the future as a dashed line with `future`.",
    doc: { time: { duration: 12.566 }, params: { s: p(2.5, 0.3, 6, 0.1, "Seconds it lasts"), k: { value: 3, label: "Pattern", options: [{ value: 2, label: "2 to 1" }, { value: 3, label: "3 to 1" }, { value: 1.5, label: "3 to 2" }] } }, view: { center: [0, 0, 0], width: 3.2 }, nodes: { path: { type: "trail", at: ["1.2*cos(t)", "0.7*sin(k*t)", 0], last: "s", fade: true, future: true, width: 3, tone: "accent" }, ball: { type: "sphere", at: ["1.2*cos(t)", "0.7*sin(k*t)", 0], r: 0.1, material: "copper" } } },
  },
  stream: {
    main: "lines", say: "Follows a field from a starting point, here water around a pillar. The beads travel along the line.",
    doc: { time: { duration: 40 }, params: { v: p(0.6, 0, 1.6, 0.05, "Speed of the beads"), R: p(0.5, 0.1, 0.7, 0.01, "Radius of the pillar") }, view: { yaw: -18, pitch: 26 }, nodes: { lines: { type: "stream", repeat: { i: 9 }, at: [-1.7, "(i - 4)*0.22 + 0.01", 0], field: ["1 - R^2*(px^2 - py^2)/(px^2 + py^2)^2", "-2*R^2*px*py/(px^2 + py^2)^2", 0], length: 3.4, beads: 5, speed: "v", r: 0.03, tone: "field" }, pillar: { type: "cylinder", axis: "z", h: 0.5, r: "R", material: "aluminium" } } },
  },
  surface: {
    main: "sheet", pick: [{ field: "map", label: "Colours", values: ["signed", "thermal", "depth", "phase", "incandescent"] }], say: "A sheet over two variables: a graph, a membrane, a potential. The colour can show the height or any other value.",
    doc: { time: { duration: 6.283 }, params: { A: p(0.32, 0, 0.6, 0.01, "Height"), n: p(2, 1, 4, 0.1, "Waves") }, view: { yaw: -35, pitch: 28 }, nodes: { sheet: { type: "surface", over: { x: [-1.2, 1.2, 40], z: [-1.2, 1.2, 40] }, point: ["x", "A*sin(n*hypot(x, z)*2.6 - t)", "z"], color: "sin(n*hypot(x, z)*2.6 - t)", map: "signed", range: [-1, 1], grid: true } } },
  },
  fieldmap: {
    main: "map", pick: [{ field: "map", label: "Colours", values: ["signed", "thermal", "depth"] }, { field: "values", label: "Numbers on the lines", values: [true, false] }], say: "The value at every place of a region, as a colour. The contour lines, their numbers and the scale come with it. In 3D the map can rise.",
    doc: { view: table, params: { a: p(1.2, 0.4, 2, 0.05, "Distance of the charges"), n: p(8, 0, 16, 1, "Contour lines") }, fns: PAIR, nodes: { stand: { type: "group", layout: "table" }, map: { type: "fieldmap", in: "stand", x: [-3, 3], y: [-2, 2], value: "V(px, py)", range: [-3, 3], levels: "n", height: 0.4, map: "signed", unit: "V", label: "Potential" } } },
  },
  vectors: {
    main: "arrows", pick: [{ field: "equal", label: "All of one length", values: [false, true] }], say: "Arrows that stand evenly over a region. The longest one just fits between its neighbours, so they never cross. With a unit, one arrow shows the measure.",
    doc: { view: flat, params: { w: p(1, -2, 2, 0.1, "Speed of the turn"), u: p(0.6, 0, 2, 0.1, "Wind"), g: p(0.4, 0.25, 0.8, 0.05, "Distance of the arrows") }, nodes: { arrows: { type: "vectors", x: [-3, 3], y: [-2, 2], field: ["u - w*py", "w*px"], gap: "g", most: 6, unit: "m/s" } } },
  },
  streamlines: {
    main: "lines", pick: [{ field: "from", label: "Start", values: ["left", "even"] }], say: "Many lines that follow a field, from one part. They fill the region evenly, or start at an edge or around a point. The dots travel with the speed of the field.",
    doc: { view: flat, time: { duration: 20 }, params: { R: p(0.8, 0.3, 1.3, 0.05, "Radius of the pillar"), g: p(0.32, 0.2, 0.6, 0.02, "Distance of the lines") }, nodes: { lines: { type: "streamlines", x: [-3, 3], y: [-2, 2], where: "hypot(px, py) > R", field: ["1 - R^2*(px^2 - py^2)/(px^2 + py^2)^2", "-2*R^2*px*py/(px^2 + py^2)^2"], from: "left", gap: "g", run: "t", tone: "field" }, pillar: { type: "cylinder", axis: "z", h: 0.1, r: "R", material: "aluminium" } } },
  },
  probe: {
    main: "probe", pick: [{ field: "look", label: "Look", values: ["thermometer", "gauge", "ring"] }], say: "An instrument that reads one place. Drag it along the rod. It also shows the difference with the mark at the cold end.",
    doc: {
      view: both, params: { x: p(-0.8, -1.8, 1.4, 0.05, "Place on the rod"), k: p(0.8, 0.2, 2, 0.1, "How fast the rod cools") }, fns: { T: { args: ["x"], expr: "20 + 60*exp(-k*(x + 2))" } },
      nodes: { probe: { type: "probe", label: "Rod", value: "T(px)", unit: "°C", look: "thermometer", at: ["x", 0.14, 0], slide: "x", range: [0, 100], minus: "end" }, end: { type: "probe", label: "End", value: "T(px)", unit: "°C", at: [2, 0.14, 0], tone: "ink", side: "right" }, rod: { type: "cylinder", axis: "x", h: 4, r: 0.14, material: "steel" }, fire: { type: "box", at: [-2.25, 0, 0], size: [0.5, 0.7, 0.7], round: 0.04, tone: "hot" } },
    },
  },
  axes: {
    main: "frame", pick: [{ field: "system", label: "System", values: ["spherical", "cylindrical", "polar", "cartesian", "complex"] }], say: "Axes with names, ticks and a grid that suit the system. In a group they turn with a body. Points and phasors stand on them.",
    doc: { view: { mode: "3d", modes: ["3d", "2d"], yaw: 24, pitch: 22 }, params: { r: p(2, 1, 4, 0.5, "Range"), q: p(0, -1.5, 1.5, 0.05, "Turned by") }, nodes: { frame: { type: "axes", system: "spherical", r: "r", size: 3, rot: [0, 0, "q"] } } },
  },
  point: {
    main: "P", pick: [{ field: "drop", label: "Projections", values: ["foot", "axes", "box", "none"] }], say: "Give the coordinates in the system of the axes. The point draws its angles, its projections and the unit vectors there. Drag it.",
    doc: { view: { mode: "3d", modes: ["3d", "2d"], yaw: 24, pitch: 22 }, params: { th: p(50, 5, 175, 1, "Angle from the pole in degrees"), ph: p(60, 0, 360, 1, "Angle around in degrees"), l: p(0.35, 0, 0.6, 0.05, "Unit vectors") }, nodes: { frame: { type: "axes", system: "spherical", grid: true }, P: { type: "point", on: "frame", at: [1, "th*pi/180", "ph*pi/180"], drop: "foot", basis: "l", label: "$P$" } } },
  },
  phasor: {
    main: "sum", pick: [{ field: "work", label: "Show how", values: [true, false] }], say: "A complex number by its size and angle, or made from others: a sum, a product, a conjugate or a root. The axes turn all of them and draw their waves.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, time: { duration: 8 }, params: { f: p(1.2, -3.1, 3.1, 0.05, "Angle between them"), V: p(0.8, 0.2, 1.2, 0.05, "Size of the second") }, nodes: { plane: { type: "axes", system: "complex", r: 2, circle: 0, turn: "pi/2*t", wave: 5 }, a: { type: "phasor", on: "plane", polar: [1, 0], label: "$V_1$" }, b: { type: "phasor", on: "plane", polar: ["V", "f"], tone: "field", label: "$V_2$" }, sum: { type: "phasor", on: "plane", sum: ["a", "b"], work: true, label: "$V$" } } },
  },
  group: {
    main: "set", pick: [{ field: "layout", label: "Layout", values: ["row", "column", "grid"] }],
    say: "Holds other elements, and moves and turns them as one. With `layout` it also places them by their real size, names included, so nothing overlaps.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { w: p(0.9, 0.4, 2, 0.05, "Width of the block"), a: p(0, -0.6, 0.6, 0.05, "Turn of the group") }, nodes: { set: { type: "group", layout: "row", wrap: true, room: "run", rot: [0, 0, "a"] }, block: { type: "box", in: "set", size: ["w", 0.7, 0.6], material: "wood", label: "Block" }, ball: { type: "sphere", in: "set", r: 0.4, material: "steel", label: "Ball" }, rod: { type: "cylinder", in: "set", r: 0.2, h: 1.2, material: "copper", label: "Rod" }, pair: { type: "group", in: "set", layout: "column", gap: 0.1 }, top: { type: "box", in: "pair", size: [0.5, 0.3, 0.4], material: "aluminium" }, low: { type: "box", in: "pair", size: [0.8, 0.3, 0.4], material: "graphite", label: "Two in a column" } } },
  },
  compartment: {
    main: "pool", say: "A well-mixed organ, fluid space or chemical holdup. Shows its amount as liquid fill, countable particles, or both, with ports on every side.",
    doc: { view: both, time: { duration: 60 }, params: { f: p(0.65, 0, 1, 0.05, "Fill level"), n: p(18, 0, 40, 1, "Particles") }, nodes: { pool: { type: "compartment", size: [2.2, 1.7], level: "f", count: "n", tone: "cold", label: "Blood" } } },
  },
  exchange: {
    main: "fwd", say: "A transfer arrow whose shaft width follows a rate formula. Two opposite arrows between the same pair shift into separate lanes by themselves.",
    doc: { view: both, params: { f: p(35, 0, 60, 1, "Forward rate"), r: p(12, 0, 60, 1, "Return rate") }, nodes: { a: { type: "compartment", at: [-2.2, 0, 0], size: [1.7, 1.5], level: 0.7, count: 16, tone: "cold", label: "Blood" }, b: { type: "compartment", at: [2.2, 0, 0], size: [1.7, 1.5], level: 0.3, count: 6, tone: "reaction", label: "Tissue" }, fwd: { type: "exchange", from: "a.right", to: "b.left", rate: "f", max: 60, tone: "accent", label: "In {f}" }, rev: { type: "exchange", from: "b.left", to: "a.right", rate: "r", max: 60, tone: "reaction", label: "Back {r}" } } },
  },
  livingCell: {
    main: "cell", say: "Take water out: an animal cell shrivels, and a plant cell comes off its wall.",
    doc: { view: { ...flat, aspect: 1.9 }, params: { v: p(1, 0.4, 1.6, 0.05, "Volume") }, nodes: { cell: { type: "livingCell", volume: "v", names: true } } },
    pick: [{ field: "kind", label: "Kind", values: ["animal", "plant", "bacterium"] }],
  },
  ions: {
    main: "salts", say: "Potassium is crowded inside, sodium outside. One dot stands for a fixed amount, so you can count.",
    doc: { view: { ...flat, width: 7 }, time: { duration: 60 }, params: { k: p(4, 2, 60, 1, "Potassium outside") }, nodes: { wall: { type: "membrane", from: [-2.4, 0, 0], to: [2.4, 0, 0] }, salts: { type: "ions", from: "wall.from", to: "wall.to", unit: "mM", per: 5, kinds: [{ name: "K+", up: "k", down: 140 }, { name: "Na+", up: 145, down: 12 }] } } },
  },
  neuron: {
    main: "nerve", say: "Below 15 mV the push fades near the body. Above it the spike is always the same.",
    doc: { view: flat, time: { duration: 6 }, params: { q: p(20, 5, 40, 1, "Push in mV"), m: p(4, 0, 8, 1, "Sleeves of myelin") }, nodes: { nerve: { type: "neuron", from: [-2.4, 0, 0], to: [2.4, 0, 0], fire: [0.3, 3.2], push: "q", myelin: "m", ions: true } } },
  },
  blood: {
    main: "vessel", say: "Narrow the middle. The same blood has to pass each second, so the cells hurry there.",
    doc: { view: flat, time: { duration: 60 }, params: { n: p(0.3, 0, 0.42, 0.01, "Narrowing") }, nodes: { vessel: { type: "blood", from: [-2.6, 0, 0], to: [2.6, 0, 0], r: "0.65 - n*exp(-((px - 0.5)/0.1)^2)", moved: "0.4*t" } } },
    pick: [{ field: "profile", label: "Profile", values: ["parabolic", "plug"] }],
  },
  membrane: {
    main: "wall", say: "A phospholipid bilayer with gated passive channels and active pumps. Particles cross according to your formulas.",
    doc: { view: both, time: { duration: 60 }, params: { g: p(1, 0, 1, 0.05, "Channel gate"), r: p(1, 0, 2, 0.1, "Pump rate") }, nodes: { wall: { type: "membrane", from: [-2.4, 0, 0], to: [2.4, 0, 0], channels: [{ at: 0.25, open: "g", flux: 1, tone: "cold", label: "K+" }, { at: 0.52, open: "1 - g", flux: -1, tone: "hot", label: "Na+" }], pumps: [{ at: 0.8, rate: "r", outTone: "hot", inTone: "cold", label: "Pump" }] } } },
  },
  vessel: {
    main: "artery", say: "A blood or fluid vessel whose width follows a formula and carries a travelling pulse wave.",
    doc: { view: both, time: { duration: 60 }, params: { r: p(0.24, 0.12, 0.4, 0.02, "Radius"), w: p(0.32, 0, 0.5, 0.02, "Pulse") }, nodes: { artery: { type: "vessel", from: [-2.4, 0, 0], to: [2.4, 0, 0], r: "r", pulse: "w", tone: "hot", label: "Artery" } } },
  },
  heart: {
    main: "heart", say: "Four chambers and four valves driven by your formulas, with ports for the great vessels.",
    doc: { view: both, params: { s: p(0.8, 0, 1, 0.05, "Systole") }, nodes: { heart: { type: "heart", size: 2.6, ra: "0.4 + 0.4*s", rv: "0.9 - 0.55*s", la: "0.4 + 0.4*s", lv: "0.9 - 0.55*s", tricuspid: "1 - s", mitral: "1 - s", pulmonary: "s", aortic: "s" }, aorta: { type: "vessel", from: "heart.ao", to: [2.1, 1.8, 0], r: 0.14, tone: "hot" }, vc: { type: "vessel", from: [-2.3, 0.52, 0], to: "heart.vc", r: 0.14, tone: "cold" } } },
  },
  reactor: {
    main: "cstr", say: "A stirred tank reactor with an agitator, baffles and an optional thermal jacket. Connects directly to pipes and plant loops.",
    doc: { view: both, time: { duration: 60 }, params: { f: p(0.72, 0.1, 0.95, 0.05, "Level"), j: p(0.8, -1, 1, 0.1, "Jacket heat") }, nodes: { cstr: { type: "reactor", level: "f", jacket: "j", tone: "accent" }, feed: { type: "pipe", from: [-2.6, 0, 0], to: "cstr.in" }, out: { type: "pipe", from: "cstr.out", to: [2.6, 0, 0], tone: "accent" } } },
  },
  stratum: {
    main: "oil", pick: [{ field: "kind", label: "Layer", values: ["sand", "clay", "rock", "water", "oil", "gas", "air"] }], say: "A geological or fluid layer with a textbook hatch pattern and its name inside. Stack layers with `under` or `above`, and write `top` or `bottom` as a formula of `x` for folds and faults.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { f: p(0.45, 0, 0.9, 0.05, "Fold height") }, nodes: { cap: { type: "stratum", kind: "clay", width: 8, top: "2.2 + f*cos(0.65*x)", thick: 0.9, label: "Cap clay" }, oil: { type: "stratum", kind: "oil", under: "cap", bottom: 0.3, label: "Oil sand" }, aquifer: { type: "stratum", kind: "water", under: "oil", bottom: -1.4, label: "Water" }, base: { type: "stratum", kind: "rock", under: "aquifer", thick: 0.9, label: "Bedrock" } } },
  },
  water: {
    main: "sea", pick: [{ field: "kind", label: "Kind", values: ["sea", "table", "pressure"] }], say: "A wavy sea surface over a seabed, a groundwater table line with the inverted triangle mark, or the pressure level of a confined layer.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, time: { duration: 12 }, params: { A: p(0.35, 0, 0.7, 0.05, "Wave amplitude") }, nodes: { bed: { type: "stratum", kind: "sand", width: 10, top: -2.6, thick: 1.0, label: "Sand" }, sea: { type: "water", kind: "sea", above: "bed", level: 0, wave: "A*cos(1.1*x - 1.5*t)", label: "Sea" } } },
  },
  well: {
    main: "well", say: "A borehole with steel casing, casing shoe and an open or perforated bottom part that attaches directly to named layers.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, time: { duration: 12 }, params: { d: p(1.2, 0.4, 1.8, 0.1, "Penetration"), q: p(1.2, -1.5, 2, 0.1, "Flow speed") }, nodes: { cap: { type: "stratum", kind: "clay", width: 8, top: 2, thick: 0.9, side: "left", label: "Clay" }, oil: { type: "stratum", kind: "oil", under: "cap", thick: 2.0, side: "left", label: "Oil" }, water: { type: "stratum", kind: "water", under: "oil", thick: 1.1, side: "left", label: "Water" }, well: { type: "well", from: "cap", to: "oil", depth: "d", open: 0.55, flow: "q*t", tone: "accent", label: "Well" } } },
  },
  piezometer: {
    main: "near", say: "A narrow pipe that stands in a layer and shows how high the water there rises. It reads the pressure level drawn `across` its layer.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { s: p(0.35, 0, 0.6, 0.05, "Pumping") }, nodes: { clay: { type: "stratum", kind: "clay", width: 9, top: 1.6, thick: 2.1, side: "left", label: "Clay" }, sand: { type: "stratum", kind: "sand", under: "clay", thick: 1.5, side: "left", label: "Sand" }, rock: { type: "stratum", kind: "rock", under: "sand", thick: 0.6 }, level: { type: "water", kind: "pressure", across: "sand", level: "1.2 + s*ln(max(abs(x), 0.05)/4.5)", label: "Pressure level", mark: -2.9 }, well: { type: "well", from: "clay", to: "sand", into: 0.9, r: 0.12, reads: "level", side: "left", label: "Well" }, near: { type: "piezometer", x: 1.2, to: "sand" }, far: { type: "piezometer", x: 3.4, to: "sand" } } },
  },
  slices: {
    main: "body", say: "The part of a slope above a slip circle, cut into upright slices. It finds its ends by itself, can hold water, and turns along the circle. The layer below leaves it out with `without`.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { n: p(10, 4, 20, 1, "Slices"), m: p(0.4, 0, 1, 0.05, "Water"), a: p(0, 0, 0.3, 0.02, "Slide"), k: p(4, 0, 10, 1, "Chosen slice") }, fns: { ground: { args: ["x"], expr: "3*clamp(x/5, 0, 1)" } }, nodes: { soil: { type: "stratum", kind: "clay", width: 16, top: "ground(x)", bottom: -1.6, without: "body" }, body: { type: "slices", top: "ground(x)", circle: { at: [1.6, 5.6], r: 6 }, count: "n", wet: "m", turn: "a", chosen: "k" } } },
  },
  grains: {
    main: "sand", pick: [{ field: "look", label: "Look", values: ["grains", "balls"] }], say: "Sand or soil as grains with calculated physics. They fall, press, rub and come to rest. The lines show the forces between them. Friction and corners set how steep the heap gets.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, time: { duration: 4 }, params: { mu: p(0.5, 0.05, 0.9, 0.05, "Friction"), roll: p(0.3, 0, 0.6, 0.05, "Corners"), c: p(1, 0, 1, 0.1, "Force lines") }, nodes: { sand: { type: "grains", fill: [-1, 1], top: "1.5", floor: [-2.6, 2.6], count: 160, friction: "mu", roll: "roll", chains: "c", layers: 3, walls: [[[-1, "max(0, 1.6 - 0.8*t)"], [-1, 0]], [[1, "max(0, 1.6 - 0.8*t)"], [1, 0]]] } } },
  },
  hull: {
    main: "boat", pick: [{ field: "shape", label: "Shape", values: ["ship", "barge", "sub"] }], say: "A floating or sunken hull with waterline, centre of gravity (G) and centre of buoyancy (B). Attach `on` a water node to ride its waves.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { d: p(0.65, 0.25, 1.8, 0.05, "Draft"), h: p(0.18, -0.4, 0.4, 0.02, "Heel") }, nodes: { sea: { type: "water", kind: "sea", width: 8, level: 0, thick: 2.6 }, boat: { type: "hull", on: "sea", width: 2.4, height: 1.1, draft: "d", heel: "h", cg: 0.62, cb: ["0.35*sin(h)", "min(d, 1.1)*0.48"], shape: "ship" } } },
  },
  orbit: {
    main: "drops", say: "Water particles moving in wave orbits inside a named water layer. Formulas for `rx`, `ry` and `phase` may use `x`, `y` and depth `d`.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, time: { duration: 12 }, params: { A: p(0.36, 0.1, 0.55, 0.02, "Wave amplitude") }, nodes: { bed: { type: "stratum", kind: "sand", width: 10, top: -3.4, thick: 0.9, label: "Seabed" }, sea: { type: "water", above: "bed", level: 0, wave: "A*cos(0.9*x - 1.6*t)" }, drops: { type: "orbit", layer: "sea", rows: 4, cols: 5, rx: "A*cosh(0.9*(3.4 - d))/sinh(0.9*3.4)", ry: "A*sinh(0.9*(3.4 - d))/sinh(0.9*3.4)", phase: "0.9*x - 1.6*t" } } },
  },
  seepage: {
    main: "flow", pick: [{ field: "from", label: "Starts at", values: ["edges", "left", "bottom"] }], say: "Streamlines and moving droplets clipped cleanly inside a named stratum. Field formulas may use `x`, `y` and depth `d`.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, time: { duration: 12 }, params: { q: p(1, 0.2, 2, 0.1, "Flow speed") }, nodes: { cap: { type: "stratum", kind: "clay", width: 9, top: 2.2, thick: 0.9, side: "left", label: "Cap clay" }, sand: { type: "stratum", kind: "sand", under: "cap", thick: 2.4, side: "left", label: "Aquifer" }, rock: { type: "stratum", kind: "rock", under: "sand", thick: 0.9, side: "left", label: "Bedrock" }, well: { type: "well", from: "cap", to: "sand", depth: 1.4, open: 0.6, flow: "q*t", label: "Well" }, flow: { type: "seepage", layer: "sand", from: "edges", field: ["-x/(x^2 + (y - 0.2)^2 + 0.15)", "-(y - 0.2)/(x^2 + (y - 0.2)^2 + 0.15)"], lines: 6, beads: 4, moved: "q*t" } } },
  },
  atom: {
    main: "ion", pick: [{ field: "element", label: "Element", values: ["O", "H", "C", "Na", "Cl", "Fe"] }], say: "One atom. The element sets its colour and relative size, and `charge` marks an ion or a partial charge.",
    doc: { view: both, params: { q: p(0, -2, 2, 0.5, "Charge") }, nodes: { ion: { type: "atom", element: "O", charge: "q" } } },
  },
  bond: {
    main: "link", pick: [{ field: "kind", label: "Kind", values: ["covalent", "hydrogen", "ionic"] }], say: "Connects two atoms by name. `order` can be a formula: 1 single, 2 double, 3 triple, or between 0 and 1 for a bond that is forming.",
    doc: { view: both, params: { n: p(2, 0, 3, 0.25, "Bond order") }, nodes: { a: { type: "atom", element: "C", at: [-0.85, 0, 0] }, b: { type: "atom", element: "O", at: [0.85, 0, 0] }, link: { type: "bond", from: "a", to: "b", order: "n" } } },
  },
  molecule: {
    main: "mol", pick: [{ field: "formula", label: "Molecule", values: ["H2O", "CO2", "CH4", "NH3", "C2H4", "NaCl"] }], say: "A known molecule with its real bond lengths and angles, or a custom list of atoms and bonds. Every atom is a port.",
    doc: { view: both, params: { a: p(104.5, 90, 180, 0.5, "Bond angle") }, nodes: { mol: { type: "molecule", formula: "H2O", angle: "a*pi/180", charges: true } } },
  },
  shells: {
    main: "bohr", pick: [{ field: "element", label: "Element", values: ["C", "O", "Na", "Cl"] }], say: "A Bohr-like picture of electron shells. Changing `charge` adds or removes outer electrons.",
    doc: { view: both, params: { q: p(0, -1, 1, 1, "Net charge") }, nodes: { bohr: { type: "shells", element: "Na", charge: "q" } } },
  },
  crystal: {
    main: "lat", pick: [{ field: "kind", label: "Lattice", values: ["sc", "bcc", "fcc", "hcp", "NaCl", "diamond"] }], say: "A crystal lattice with its unit cell, a chosen Miller plane, and shift of the upper half for slip or a gliding edge dislocation.",
    doc: { view: { modes: ["3d", "2d"], mode: "3d", yaw: -32, pitch: 22 }, params: { s: p(0, 0, 1, 0.05, "Slip"), pack: p(0.55, 0.35, 0.95, 0.05, "Packing") }, nodes: { lat: { type: "crystal", kind: "fcc", plane: [1, 1, 1], slip: "s", packing: "pack" } } },
  },
  ghosts: {
    main: "strobe", pick: [{ field: "ticks", label: "Ticks", values: ["x", "path", false] }, { field: "velocity", label: "Velocity", values: [true, false] }], say: "Stroboscopic copies of any node or group from the solved run, with optional tick marks and velocity arrows.",
    doc: { view: both, time: { duration: 2.2 }, params: { dt: p(0.35, 0.2, 0.6, 0.05, "Time step") }, nodes: { ball: { type: "sphere", r: 0.18, at: ["2.2*t - 2.4", "2.6*t - 1.1*t^2", 0], material: "copper" }, strobe: { type: "ghosts", of: "ball", step: "dt", all: true, ticks: "x", velocity: true } } },
  },
  mark: {
    main: "sym", pick: [{ field: "kind", label: "Mark", values: ["com", "pivot", "hinge", "node", "antinode", "fixed", "right-angle", "equal", "instant"] }], say: "Standard diagram marks drawn on top of a scene. With `of`, a `com` mark finds the centre of mass of weighted bodies itself.",
    doc: { view: both, params: { m2: p(2, 0.5, 4, 0.25, "Right mass") }, nodes: { a: { type: "sphere", r: 0.16, at: [-1.1, 0, 0], material: "steel" }, b: { type: "sphere", r: "0.14 + 0.05*m2", at: [1.1, 0, 0], material: "copper" }, rod: { type: "line", points: ["a", "b"], tone: "muted", width: 2 }, sym: { type: "mark", kind: "com", of: [{ at: "a", mass: 1 }, { at: "b", mass: "m2" }], from: "a", to: [0, 1.1, 0], rays: ["a", "b"], tone: "accent" } } },
  },
  projection: {
    main: "parts", pick: [{ field: "values", label: "Values", values: [true, false] }], say: "Resolves any arrow into components along scene axes, turned axes (`angle`), or along and normal to a slope or path (`along`).",
    doc: { view: both, params: { a: { ...p(25, 0, 60, 5, "Axis angle"), unit: "deg" } }, nodes: { vec: { type: "arrow", at: [-0.8, -0.6, 0], vec: [1.8, 1.3, 0], tone: "force", label: "$F$" }, parts: { type: "projection", of: "vec", angle: "a*pi/180", values: true } } },
  },
  fbd: {
    main: "diagram", pick: [{ field: "sum", label: "Net force", values: [true, false] }], say: "Free-body diagram mode: isolates a body in place (fading the rest) or moves a copy aside, placing all force tails on the body with an optional net force arrow.",
    doc: { view: both, params: { on: { value: 1, label: "Mode", options: [{ value: 0, label: "Full scene" }, { value: 1, label: "FBD" }] } }, nodes: { floor: { type: "box", size: [4.2, 0.2, 1.4], at: [0, -0.5, 0], material: "concrete" }, crate: { type: "box", size: [0.9, 0.8, 0.8], at: [0, 0, 0], material: "copper" }, W: { type: "arrow", at: "crate", vec: [0, -1.2, 0], tone: "force", label: "$W$" }, N: { type: "arrow", at: [0, -0.4, 0], body: "crate", vec: [0, 1.2, 0], tone: "reaction", label: "$N$" }, P: { type: "arrow", at: [-0.45, 0, 0], body: "crate", vec: [1.1, 0, 0], tone: "moment", label: "$P$" }, diagram: { type: "fbd", of: "crate", show: "on", sum: true } } },
  },
  object: {
    main: "obj", say: "An upright optical object arrow on the axis. Pair it with a lens or mirror and a principal ray node to build real and virtual images automatically.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { s: p(3.0, 0.8, 4.2, 0.1, "Object distance") }, nodes: { obj: { type: "object", at: ["-s", 0], height: 0.9, label: "Object" }, L: { type: "lens", at: [0, 0], f: 1.5, height: 2.4 }, rays: { type: "ray", from: "obj", kind: "principal" } } },
  },
  lens: {
    main: "L", pick: [{ field: "shape", label: "Shape", values: ["biconvex", "biconcave", "plano-convex", "plano-concave"] }], say: "A thin lens (by focal length f) or a thick spherical lens (by radii r1, r2, thickness and index n).",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { f: p(1.8, -2.5, 2.5, 0.1, "Focal length") }, nodes: { L: { type: "lens", at: [0, 0], f: "abs(f) < 0.35 ? 0.35 : f", height: 2.4, shape: "biconvex" }, beam: { type: "ray", at: [-3.2, 0], kind: "bundle", count: 5, spread: 1.5 } } },
  },
  mirror: {
    main: "M", pick: [{ field: "kind", label: "Kind", values: ["concave", "convex", "plane"] }], say: "A plane, concave or convex mirror with exact spherical reflection or ideal paraxial reflection.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { f: p(1.8, 1.0, 3.0, 0.1, "Focal length") }, nodes: { M: { type: "mirror", at: [1.6, 0], kind: "concave", f: "f", height: 2.4 }, beam: { type: "ray", at: [-2.8, 0], kind: "bundle", count: 5, spread: 1.4 } } },
  },
  prism: {
    main: "P", pick: [{ field: "kind", label: "Kind", values: ["isosceles", "right"] }], say: "A triangular glass prism that refracts, reflects by TIR and splits white light into spectral colours.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { a: p(12, -15, 35, 1, "Beam angle") }, nodes: { P: { type: "prism", at: [0, 0], size: 2.2, n: 1.62, abbe: 34 }, beam: { type: "ray", at: [-2.6, -0.45], angle: "a*pi/180", spectrum: true, tail: 3.6 } } },
  },
  slab: {
    main: "S", say: "A flat refractive block that shifts rays laterally by Snell's law and splits optional Fresnel reflections.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { a: p(32, 0, 60, 2, "Angle"), n: p(1.52, 1.1, 2.2, 0.02, "Index n") }, nodes: { S: { type: "slab", at: [0, 0], width: 1.8, height: 2.8, n: "n" }, beam: { type: "ray", at: [-2.4, "-1.5*tan(a*pi/180)"], angle: "a*pi/180", normal: true, fresnel: true, tail: 2.4 } } },
  },
  aperture: {
    main: "A", pick: [{ field: "kind", label: "Kind", values: ["stop", "mask", "slit", "grating"] }], say: "An opaque stop, half-lens cover mask, multi-slit plate or diffraction grating.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { c: p(0.5, 0, 1, 0.05, "Cover / open") }, nodes: { A: { type: "aperture", at: [0, 0], kind: "mask", height: 2.6, cover: "c", open: "0.3 + 1.8*c", orders: 2 }, beam: { type: "ray", at: [-2.8, 0], kind: "bundle", count: 7, spread: 2.0, wavelength: 550 } } },
  },
  screen: {
    main: "Sc", say: "A viewing screen that catches rays, marks hit spots and exposes hit positions and power to formulas.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { x: p(2.4, 1.2, 3.6, 0.1, "Screen position") }, nodes: { L: { type: "lens", at: [-0.8, 0], f: 2.0, height: 2.2 }, Sc: { type: "screen", at: ["x", 0], height: 2.6, label: "Screen" }, beam: { type: "ray", at: [-3.2, 0], kind: "bundle", count: 5, spread: 1.4 } } },
  },
  splitter: {
    main: "BS", pick: [{ field: "kind", label: "Kind", values: ["cube", "plate"] }], say: "A plate or cube beam splitter that divides incoming light into reflected and transmitted branches.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { r: p(0.5, 0.1, 0.9, 0.05, "Reflect share") }, nodes: { BS: { type: "splitter", at: [0, 0], kind: "cube", reflect: "r", height: 1.6, angle: 0 }, beam: { type: "ray", at: [-2.6, 0], angle: 0, length: 5 } } },
  },
  polarizer: {
    main: "Pol", pick: [{ field: "kind", label: "Kind", values: ["linear", "quarter", "half"] }], say: "A linear polarizer (Malus's law) or wave plate (quarter-wave, half-wave or retarder) using Jones calculus.",
    doc: { view: both, time: { duration: 6 }, params: { a: p(45, 0, 180, 5, "Axis angle") }, nodes: { Pol: { type: "polarizer", at: [0, 0], kind: "quarter", axis: "a*pi/180", height: 2.2 }, wave: { type: "polarization", at: [0, 0], kind: "linear", length: 5.5, wavelength: 2.2, phase: "t*2.4" } } },
  },
  fibre: {
    main: "F", say: "A step-index optical fibre with core, cladding, exact Snell entry, total internal reflection and optional bend.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { a: p(18, 2, 38, 1, "Launch angle"), b: p(0, 0, 48, 2, "Bend") }, nodes: { F: { type: "fibre", at: [0.3, 0], length: 5.4, core: 0.8, cladding: 1.5, n: 1.52, nClad: 1.458, bend: "b*pi/180" }, beam: { type: "ray", at: ["-2.4 - 1.1*cos(a*pi/180)", "-1.1*sin(a*pi/180)"], angle: "a*pi/180", wavelength: 635, bounces: 20, tail: 1.3 } } },
  },
  eye: {
    main: "E", say: "A schematic human eye with crystalline lens, iris pupil and retina showing accommodation, myopia and hyperopia.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { f: p(1.8, 1.1, 2.6, 0.05, "Lens focus") }, nodes: { E: { type: "eye", at: [1.0, 0], f: "f", size: 2.2, label: "Eye" }, beam: { type: "ray", at: [-2.8, 0], kind: "bundle", count: 5, spread: 0.65 } } },
  },
  camera: {
    main: "C", say: "A simple camera with a front lens, adjustable aperture and movable sensor plane.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { d: p(1.6, 1.0, 2.2, 0.05, "Sensor distance") }, nodes: { C: { type: "camera", at: [1.0, 0], f: 1.6, sensor: "d", size: 2.0, label: "Camera" }, beam: { type: "ray", at: [-2.8, 0], kind: "bundle", count: 5, spread: 0.9 } } },
  },
  ray: {
    main: "rays", pick: [{ field: "kind", label: "Kind", values: ["bundle", "fan", "single", "principal"] }], say: "Light traced automatically through every optical part it meets, with reflection, Snell refraction, TIR, dispersion and Fresnel power.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, params: { a: p(0, -25, 25, 2, "Angle") }, nodes: { L: { type: "lens", at: [0.4, 0], f: 1.8, height: 2.4 }, rays: { type: "ray", at: [-2.8, 0], kind: "bundle", count: 5, spread: 1.4, angle: "a*pi/180" } } },
  },
  wavefront: {
    main: "wf", pick: [{ field: "kind", label: "Kind", values: ["plane", "circular", "converging"] }], say: "Propagating wave crests that slow down and compress inside refractive slabs.",
    doc: { view: { mode: "2d", modes: ["2d", "3d"] }, time: { duration: 6 }, params: { n: p(1.6, 1.0, 2.2, 0.05, "Slab index") }, nodes: { S: { type: "slab", at: [0.2, 0], width: 1.8, height: 3.0, n: "n", angle: 0.25 }, wf: { type: "wavefront", at: [-2.8, 0], kind: "plane", wavelength: 0.6, width: 2.6, length: 5.6, phase: "t*2.5" } } },
  },
  polarization: {
    main: "wave", pick: [{ field: "kind", label: "Kind", values: ["circular", "linear", "elliptical"] }], say: "A transverse electromagnetic wave with turning E-field arrows, optional B-field and live polarization ellipse.",
    doc: { view: both, time: { duration: 6 }, params: { d: p(90, 0, 180, 10, "Phase shift") }, nodes: { wave: { type: "polarization", at: [0, 0], kind: "circular", delta: "d*pi/180", length: 5.5, wavelength: 2.2, phase: "t*2.5", magnetic: true } } },
  },
  bucket: {
    main: "cup",
    pick: [{ field: "shape", label: "Shape", values: ["rect", "round"] }],
    say: "An open container that fills from the bottom. Fill it past the spout and it runs over. It can also have layers, waves and a mark.",
    doc: {
      view: both, time: { duration: 6 },
      params: { h: p(0.6, 0, 0.9, 0.05, "Fill level") },
      nodes: {
        cup: { type: "bucket", size: [1.8, 2.2], shape: "rect", level: "min(h, 0.8)", spout: "right", spoutAt: 0.8, mark: 0.5, markLabel: "Half full", wave: "0.02*sin(8*px - 4*t)", tone: "cold" },
        bench: { type: "box", at: [0.6, -1.18, 0], size: [4.4, 0.12, 2.2], material: "wood" },
        over: { type: "jet", from: "cup.spout", vx: 0.7, g: 5, r: "h > 0.8 ? 0.07 : 0", floor: -1.12, tone: "cold" },
      },
    },
  },
  wheel: {
    main: "wheel",
    pick: [{ field: "kind", label: "Kind", values: ["spokes", "blades", "gear", "disc", "tyre"] }],
    say: "A flywheel, fan, gear, disc or tyre. One marked spoke or spot shows how far it has turned.",
    doc: {
      view: both, time: { duration: 6 },
      params: { w: p(1.5, -4, 4, 0.25, "Spin speed"), n: p(6, 3, 16, 1, "Spokes, blades or teeth") },
      nodes: {
        wheel: { type: "wheel", at: [0, 0.2, 0], r: 1, kind: "spokes", count: "n", angle: "w*t", mark: true },
        axle: { type: "cylinder", at: [0, 0.2, -0.22], r: 0.07, h: 0.4, axis: "z", material: "steel" },
        post: { type: "box", at: [0, -0.5, -0.36], size: [0.22, 1.6, 0.14], material: "wood" },
        foot: { type: "box", at: [0, -1.32, -0.16], size: [1.8, 0.1, 1], material: "wood" },
      },
    },
  },
  particles: {
    main: "flow",
    pick: [{ field: "count", label: "How many", values: [80, 200, 400] }],
    say: "Specks in the oil of a pipe, in one node. The speed may change across the stream: the middle is fast, and at the wall it rests. Bubbles, gas and bursts work too.",
    doc: {
      view: flat, time: { duration: 6 },
      params: { v: p(2, 0.2, 4, 0.2, "Speed in the middle") },
      nodes: {
        oil: { type: "box", at: [0, 0, -0.15], size: [4.8, 1.4, 0.05], tone: "cold", opacity: 0.14 },
        top: { type: "box", at: [0, 0.79, 0], size: [4.8, 0.18, 0.25], material: "steel" },
        bottom: { type: "box", at: [0, -0.79, 0], size: [4.8, 0.18, 0.25], material: "steel" },
        flow: { type: "particles", kind: "stream", from: [-2.35, 0, 0.05], to: [2.35, 0, 0.05], width: 1.3, count: 200, r: 0.045, speed: "v*(1 - (2*py)^2)", fade: true, tone: "cold" },
      },
    },
  },
  piston: {
    main: "engine",
    pick: [{ field: "shape", label: "Shape", values: ["rect", "round"] }],
    say: "A cylinder with a piston and its gas. Give it a crank, as here, or a `volume` for a plain piston. A wheel on the port `crank` turns with the shaft.",
    doc: {
      view: both, time: { duration: 8 },
      params: { w: p(1.5, 0.2, 4, 0.1, "Shaft speed"), r: p(0.5, 0.25, 0.6, 0.05, "Crank arm") },
      vars: { A: "w*t" },
      nodes: {
        engine: { type: "piston", at: [0, 0.75, 0], size: [1.3, 1.9], dir: "down", shape: "rect", crank: { r: "r", rod: 2.1, angle: "A", clearance: 0.25 }, tone: "hot" },
        wheel: { type: "wheel", at: "engine.crank", r: 0.72, angle: "pi/2 - A", mark: false },
      },
    },
  },
  jet: {
    main: "leak",
    pick: [{ field: "splash", label: "Splash", values: [true, false] }],
    say: "Water leaves a hole in a tank, falls and lands in a tray. The higher the water stands above the hole, the farther it goes.",
    doc: {
      view: both, time: { duration: 6 },
      params: { h: p(1.1, 0.1, 1.5, 0.05, "Water above the hole"), r: p(0.07, 0.03, 0.1, 0.01, "Radius of the hole") },
      nodes: {
        tank: { type: "bucket", at: [-1.7, 0.4, 0], size: [1.4, 2.2], level: "(h + 0.5)/2.2", spout: "right", spoutAt: 0.2273, tone: "cold" },
        stand: { type: "box", at: [-1.7, -1.02, 0], size: [1.2, 0.56, 1], material: "wood" },
        tray: { type: "bucket", at: [0.95, -1.05, 0], size: [3, 0.5], level: 0.5, tone: "cold" },
        leak: { type: "jet", from: "tank.spout", to: "tray.surface", vx: "sqrt(2*3*h)", g: 3, r: "r", splash: true, tone: "cold" },
      },
    },
  },
  bulb: {
    main: "lamp",
    pick: [{ field: "socket", label: "Socket", values: ["up", "down", "none"] }],
    say: "A lamp over a table. Its glass, its halo and the length of its rays follow the power, so it can be read without colour too.",
    doc: {
      view: both,
      params: { P: p(40, 0, 60, 1, "Power in watts") },
      nodes: {
        lamp: { type: "bulb", at: [0, 0.5, 0], r: 0.4, power: "P/60", socket: "up" },
        cord: { type: "line", points: [[0, 1.19, 0], [0, 2, 0]], width: 3, tone: "ink" },
        table: { type: "box", at: [0, -1.1, 0], size: [2.6, 0.1, 1.2], material: "wood" },
        legs: { type: "box", repeat: { i: 2 }, at: ["2.2*i - 1.1", -1.45, 0], size: [0.1, 0.6, 1], material: "wood" },
      },
    },
  },
  person: {
    main: "worker",
    pick: [{ field: "pose", label: "Pose", values: ["push", "pull", "stand", "sit"] }],
    say: "A quiet figure with a real height, for scale or for who does the work. Join things to the port `hands`.",
    doc: {
      view: both,
      params: { h: p(1.75, 1.2, 2, 0.05, "Height in metres"), c: p(1.3, 0.8, 1.6, 0.1, "Size of the crate") },
      nodes: {
        worker: { type: "person", at: ["-0.43*h - 0.2", 0, 0], height: "h", pose: "push" },
        crate: { type: "box", at: ["c/2 - 0.2", "c/2", 0], size: ["c", "c", "c"], material: "wood" },
        floor: { type: "box", at: [0.1, -0.06, 0], size: [4, 0.12, 2], material: "concrete" },
      },
    },
  },
  vehicle: {
    main: "ride",
    pick: [{ field: "kind", label: "Kind", values: ["car", "truck", "bicycle", "cart"] }, { field: "dir", label: "Way", values: ["right", "left"] }],
    say: "A car, a truck, a bicycle or a cart in its real size. The wheels turn exactly as far as it goes. The person beside it is 1.75 m tall.",
    doc: {
      view: both, time: { duration: 6 },
      params: { v: p(0.6, -1, 1, 0.1, "Speed") },
      nodes: {
        ride: { type: "vehicle", at: ["v*(t - 3)", 0, 0], kind: "car", dir: "right", moved: "v*t", tone: "velocity" },
        person: { type: "person", at: [-5.4, 0, 0], height: 1.75 },
        road: { type: "box", at: [-0.2, -0.08, 0], size: [12.4, 0.16, 3], material: "graphite" },
      },
    },
  },
  bars: {
    main: "energy",
    pick: [{ field: "dir", label: "Way", values: ["up", "right"] }],
    say: "Bars in the scene, next to the thing they measure. Here a cart on a spring swaps motion for tension, and the sum stays.",
    doc: {
      view: flat, time: { duration: 8 },
      params: { a: p(0.9, 0.2, 1, 0.05, "Pull at the start"), k: p(6, 1, 8, 0.5, "Stiffness") },
      vars: { x: "a*cos(sqrt(k)*t)", Es: "0.5*k*x^2", Em: "0.5*k*a^2 - Es" },
      nodes: {
        energy: { type: "bars", at: [0, 0.1, 0], size: [2.6, 1.4], dir: "up", values: ["Em", "Es", "Em + Es"], max: 4, labels: ["Motion", "Spring", "Sum"], tone: "pick(i, velocity, force, ink)" },
        floor: { type: "box", at: [0, -1.3, 0], size: [4.6, 0.12, 1.2], material: "graphite" },
        wall: { type: "box", at: [-2.2, -0.85, 0], size: [0.16, 0.8, 1], material: "graphite" },
        cart: { type: "box", at: ["0.4 + x", -0.88, 0], size: [0.9, 0.4, 0.5], material: "aluminium" },
        rear: { type: "wheel", at: ["0.12 + x", -1.1, 0.32], r: 0.14, kind: "tyre", angle: "-x/0.14" },
        front: { type: "wheel", at: ["0.68 + x", -1.1, 0.32], r: 0.14, kind: "tyre", angle: "-x/0.14" },
        spring: { type: "spring", from: [-2.12, -0.88, 0], to: ["-0.05 + x", -0.88, 0], r: 0.14 },
      },
    },
  },
  springFit: {
    main: "rig",
    pick: [
      { field: "mode", label: "Mode", values: ["rod", "trolley"] },
      { field: "loss", label: "Pull", values: ["l2", "l1"] },
    ],
    say: "A rod on guide posts (or a trolley on a rail) pulled by springs to measured points. Vertical Hooke springs settle on the exact least-squares line; slide the copper point out to see its leverage.",
    doc: {
      view: flat,
      time: { duration: 4, rate: 1, unit: "s" },
      params: {
        xOut: p(7.6, 1.5, 8.5, 0.5, "Copper point x"),
        yOut: p(0.8, 0, 7.5, 0.5, "Copper point y"),
      },
      nodes: {
        rig: {
          type: "springFit",
          x: [0.2, 0.8, 1.4, 2.0, 2.6, 3.2, 3.8, "xOut"],
          y: [1.5, 3.0, 1.8, 3.9, 2.7, 5.0, 3.9, "yOut"],
          xRange: [-0.4, 9],
          yRange: [-0.4, 7.2],
          anchor: 1.0,
          mark: 7,
          ghost: true,
          settle: "t",
          label: "Spring energy {rig_energy():2}",
        },
      },
    },
  },
  crowd: {
    main: "pop",
    pick: [{ field: "look", label: "Look", values: ["people", "dots", "boxes", "parts"] }],
    say: "Discrete items packed into rooms that move smoothly between them, carry a class colour and sort into sub-piles.",
    doc: {
      view: flat,
      time: { duration: 6, rate: 1, unit: "s" },
      params: {
        share: p(0.4, 0.1, 0.85, 0.05, "Share moving right"),
      },
      lists: {
        dest: { count: 80, expr: "hash01(i, 3) < share ? 1 : 0" },
        cls: { count: 80, expr: "hash01(i, 9) < (dest[i] ? 0.7 : 0.2) ? 1 : 0" },
      },
      nodes: {
        pop: {
          type: "crowd",
          count: 80,
          look: "people",
          rooms: [
            { id: "left", at: [-2.0, 0], size: [3.2, 2.2], label: "Left" },
            { id: "right", at: [2.0, 0], size: [3.2, 2.2], label: "Right" },
          ],
          where: "dest[i]",
          from: "0",
          progress: "smooth(0.2 + 0.5*hash01(i, 5), 2.5 + 0.5*hash01(i, 5), t)",
          kind: "cls[i]",
          sort: "smooth(3.2, 4.4, t)",
          counts: true,
        },
      },
    },
  },
  pile: {
    main: "draws",
    pick: [{ field: "look", label: "Look", values: ["balls", "blocks"] }],
    say: "Drawn values fall into stacked columns along a floor, coloured by a threshold gate and compared against a theoretical density curve.",
    doc: {
      view: flat,
      time: { duration: 6, rate: 1, unit: "s" },
      params: {
        gate: p(1.2, -2, 2.4, 0.2, "Threshold"),
        mu: p(0, -1.2, 1.2, 0.1, "Mean"),
      },
      lists: {
        xs: { count: 160, expr: "mu + rnorm(i, 11)" },
      },
      nodes: {
        draws: {
          type: "pile",
          values: "xs[i]",
          count: 160,
          shown: "160*clamp(t/5, 0.05, 1)",
          range: [-4, 4],
          step: 0.4,
          cut: "gate",
          mark: "mu",
          density: "exp(-0.5*(px - mu)^2)/sqrt(tau)",
          label: "{draws_above():1} above {gate:2}",
        },
      },
    },
  },
};
/** The demo as a whole document. */
export function demoOf(type: string): StemDoc | null {
  const d = DEMOS[type];
  if (!d) return null;
  return { stem: 1, id: `el-${type}`, title: `The element ${type}`, about: d.say.replace(/`/g, ""), ...d.doc, view: { aspect: 1.5, yaw: -28, pitch: 16, ...d.doc.view } } as unknown as StemDoc;
}
