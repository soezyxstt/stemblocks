/** What a new part looks like before anybody has touched it. Sizes are for a scene about 1 wide. */
import { NODES, type Field, type SceneNode } from "./core.ts";
import type { Obj } from "./paths.ts";

/** The palette, in groups. A type that is not named here still shows, in the last one. */
const GROUPS: [string, string[]][] = [
  ["Solids", ["box", "sphere", "cylinder", "lathe", "extrude", "sweep", "tube", "surface"]],
  ["Machine parts", ["spring", "damper"]],
  ["Marks", ["arrow", "angle", "dimension", "label", "line"]],
  ["Motion and fields", ["trail", "stream", "flow"]],
  ["Circuit", ["wire", "resistor", "capacitor", "inductor", "source", "switch", "lamp", "ground"]],
  ["Plant", ["pump", "compressor", "turbine", "boiler", "evaporator", "condenser", "valve", "tank", "pipe", "tracer"]],
  ["Statics", ["joint", "support", "member", "load", "cable", "pulley", "slopeBlock", "diagram"]],
  ["Graphs and memory", ["vertex", "edge", "token", "array", "grid"]],
  ["Electronics", ["diode", "led", "ammeter", "voltmeter", "transistor", "opamp", "transformer"]],
  ["Logic and control", ["gate", "transfer", "sum", "takeoff", "terminal", "signal"]],
  ["Structure", ["group"]],
  ["Compartments", ["compartment", "exchange", "membrane", "vessel", "heart", "reactor"]],
  ["Earth and sea", ["stratum", "water", "well", "hull", "orbit", "seepage"]],
  ["Matter", ["atom", "bond", "molecule", "shells", "crystal"]],
];
const known = new Set(GROUPS.flatMap(([, t]) => t));
export const PALETTE: { group: string; types: string[] }[] = [...GROUPS.map(([group, types]) => ({ group, types: types.filter((t) => Object.hasOwn(NODES, t)) })), { group: "More", types: Object.keys(NODES).filter((t) => !known.has(t)) }].filter((g) => g.types.length);

const ENDS: Obj = { from: [-0.2, 0, 0], to: [0.2, 0, 0] };
/** Only where the smallest valid part, made from the format, would not be a good start. */
const START: Record<string, Obj> = {
  joint: { r: 0.02 },
  support: { kind: "roller", ry: 0.16 },
  member: { ...ENDS, size: 0.02 },
  load: { ...ENDS, w: "0.12*px" },
  cable: { ...ENDS, sag: 0.08 },
  pulley: { r: 0.08 },
  diagram: { member: "beam", value: "1-2*px" },
  slopeBlock: { ...ENDS, to: [0.2, 0.16, 0] },
  group: { at: [0, 0, 0] },
  box: { size: [0.3, 0.2, 0.2], round: 0.012, material: "aluminium" },
  sphere: { r: 0.1, material: "steel" },
  cylinder: { r: 0.06, h: 0.3, material: "steel" },
  lathe: { profile: [[0, -0.12], [0.14, -0.12], [0.14, -0.06], [0.06, -0.02], [0.06, 0.12], [0, 0.12]], material: "steel" },
  extrude: { rect: { w: 0.4, h: 0.2, round: 0.02 }, depth: 0.03, material: "aluminium" },
  sweep: { path: { over: { s: [0, 1, 30] }, at: ["(s - 0.5)*0.5", "0.06*sin(pi*s)", 0] }, rect: { w: 0.06, h: 0.04 }, material: "steel" },
  tube: { points: [[-0.2, 0, 0], [0, 0.1, 0], [0.2, 0, 0]], r: 0.015, material: "copper" },
  surface: { over: { u: [-0.25, 0.25, 24], w: [-0.25, 0.25, 24] }, point: ["u", "0.05*cos(12*hypot(u, w))", "w"], grid: true, material: "white" },
  arrow: { vec: [0.25, 0, 0], tone: "force" },
  angle: { from: 0, to: "pi/3", r: 0.2, tone: "moment", arrow: true },
  dimension: { ...ENDS, offset: [0, -0.08, 0], tone: "muted" },
  label: { text: "Name", tone: "ink" },
  line: { points: [[-0.2, 0, 0], [0.2, 0, 0]], tone: "muted" },
  trail: { at: ["0.2*cos(t)", "0.2*sin(t)", 0], last: 2, tone: "accent" },
  stream: { field: [1, "0.4*cos(12*px)", 0], length: 0.5, at: [-0.25, 0, 0], tone: "field" },
  spring: { ...ENDS, r: 0.035, wire: 0.005, turns: 8, material: "steel" },
  damper: { ...ENDS, r: 0.03, material: "aluminium" },
  wire: { ...ENDS },
  switch: { ...ENDS, on: 0 },
  lamp: { ...ENDS, light: 1 },
  ground: { from: [0, 0, 0], to: [0, -0.08, 0] },
  ...Object.fromEntries(["pump", "compressor", "turbine", "boiler", "evaporator", "condenser", "valve", "tank"].map((k) => [k, { size: 0.4 }])),
  pipe: { ...ENDS, r: 0.02, dry: 0 },
  grid: { rows: ["A", "B"], columns: ["X", "Y"], value: "i+j", range: [0,2] },
  vertex: { label: "A" }, edge: { from: "A", to: "B", directed: true }, token: { edge: "link", s: 0.5 }, array: { values: [4, 2, 6], head: 0 },
  tracer: { loop: "loop", s: "t" },
  diode: { ...ENDS, on: 1 },
  led: { ...ENDS, light: 1 },
  ...Object.fromEntries(["transistor", "opamp", "transformer", "sum", "takeoff", "terminal"].map((k) => [k, { size: 0.4 }])),
  gate: { size: 0.4, kind: "and" },
  transfer: { size: 0.4, text: "$G$" },
  signal: { ...ENDS },
  flow: { points: [[-0.2, 0, 0], [0.2, 0, 0]], moved: 0, gap: 0.05, r: 0.008 },
  compartment: { size: [0.44, 0.36], level: 0.6, count: 12 },
  exchange: { ...ENDS, rate: 1, max: 1, width: 0.08 },
  membrane: { ...ENDS, thickness: 0.1, channels: [{ at: 0.35, open: 1, flux: 1 }], pumps: [{ at: 0.72, rate: 1 }] },
  vessel: { ...ENDS, r: 0.05, pulse: 0.25 },
  heart: { size: 0.55, ra: 0.6, rv: 0.6, la: 0.6, lv: 0.6, tricuspid: 1, mitral: 1, pulmonary: 0, aortic: 0 },
  reactor: { size: 0.42, level: 0.7, jacket: 0.6 },
  stratum: { kind: "sand", width: 1, thick: 0.25, depth: 0.3 },
  water: { kind: "sea", width: 1, level: 0, thick: 0.4, depth: 0.3 },
  well: { top: 0.3, bottom: -0.3, open: 0.2, r: 0.03 },
  hull: { width: 0.45, height: 0.22, draft: 0.12, shape: "ship" },
  orbit: { layer: "sea", rows: 3, cols: 4, rx: "0.06*exp(-3*d)", phase: "8*x - t" },
  seepage: { layer: "sand", field: [1, 0], from: "left", lines: 4, beads: 3 },
  atom: { element: "O", r: 0.14 },
  bond: { ...ENDS, order: 1 },
  molecule: { formula: "H2O", scale: 0.25 },
  shells: { element: "Na", r: 0.16, step: 0.11 },
  crystal: { kind: "fcc", a: 0.4, plane: [1, 1, 1] },
  fieldmap: { x: [-0.4, 0.4], y: [-0.25, 0.25], value: "sin(6*px)*cos(8*py)", map: "signed" },
  vectors: { x: [-0.4, 0.4], y: [-0.25, 0.25], field: ["-py", "px"], tone: "velocity" },
  streamlines: { x: [-0.4, 0.4], y: [-0.25, 0.25], field: [1, "cos(8*px)"], tone: "field" },
  probe: { on: "map", at: [0.1, 0.05] },
};
export function starter(type: string): SceneNode {
  const { fields } = NODES[type];
  const needed: Obj = {};
  for (const [k, f] of Object.entries(fields)) if (f.req) needed[k] = blank(f, k);
  return { type, ...needed, ...structuredClone(START[type] ?? {}) };
}

/** The smallest value that a field accepts. */
export function blank(f: Field, name = ""): unknown {
  switch (f.t) {
    case "expr": return name === "expr" || name === "init" || name === "rate" ? 0 : 0.1;
    case "vec": return ENDS[name] ?? [0, 0, 0];
    case "point": return [0, 0];
    case "span": return [0, 1];
    case "text": case "string": return "";
    case "number": return f.min ?? 1;
    case "bool": return true;
    case "enum": return f.values![0];
    case "list": return Array.from({ length: f.min ?? 0 }, (_, i) => blank(f.of!, String(i)));
    case "map": return f.min ? { s: blank(f.of!) } : {};
    case "object": return Object.fromEntries(Object.entries(f.fields!).filter(([, x]) => x.req).map(([k, x]) => [k, blank(x, k)]));
    case "any": return {};
  }
}
