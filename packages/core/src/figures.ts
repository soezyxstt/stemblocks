/** People and vehicles, for scale: quiet shapes with a real size in metres, without a face or a badge. */
import { disc, metal, num, piece, ring } from "./brush.ts";
import type { Env, Fn } from "./expr.ts";
import { expr, one, PAINT, side } from "./form.ts";
import * as G from "./geo.ts";
import { finishOf, materials, painted, type MaterialName, type RGB, type Surface, type Tone } from "./look.ts";
import { mul, type M4 } from "./math.ts";
import type { CNode, Draw, End, NodeType } from "./vocab.ts";

const left = (n: CNode) => n.raw.dir === "left";
/** Half a turn about y */
const BACK = Float64Array.of(-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1);
const TURNED = new Float64Array(16);
/** The frame in which the figure looks to the right. */
const facing = (n: CNode, m: M4): M4 => (left(n) ? mul(m, BACK, TURNED) : m);

function paintOf(n: CNode, kit: Draw, own: Tone): [Surface, RGB] {
  const mat = n.raw.material as MaterialName | undefined;
  const tone = kit.tone ?? (n.raw.tone as Tone | undefined);
  return [finishOf(n.raw.finish) ?? (mat ? materials[mat] : painted), kit.shade ?? (mat && !tone ? metal(kit, mat) : kit.theme.tones[tone ?? own])];
}
/** A round bar between two points of the plane, at a depth. */
function bar(kit: Draw, m: M4, ax: number, ay: number, bx: number, by: number, z: number, w: number, look: Surface, color: RGB, seg: number, geo = G.rod(seg)): void {
  const L = Math.hypot(bx - ax, by - ay);
  piece(kit, geo, m, (ax + bx) / 2, (ay + by) / 2, z, w, L, w, look, color, kit.alpha, Math.atan2(ax - bx, by - ay));
}

// ------------------------------------------------------------------ person

const SHADOW: Surface = { rough: 1, metal: 0, glow: 1 };
const POSES = ["stand", "push", "pull", "sit"] as const;
type P2 = readonly [number, number];
type Pose = { hip: P2; neck: P2; head: P2; /** Near and far: knee and ankle, elbow and hand */ legs: readonly [P2, P2, P2, P2]; arms: readonly [P2, P2, P2, P2] };
/** Joints as shares of the height, looking to the right, with the ground at 0. The place is between the feet. */
const POSE: Record<(typeof POSES)[number], Pose> = {
  stand: { hip: [0, 0.52], neck: [0, 0.815], head: [0.01, 0.918], legs: [[0.012, 0.285], [-0.005, 0.045], [0.012, 0.285], [-0.005, 0.045]], arms: [[-0.018, 0.64], [0.02, 0.475], [-0.018, 0.64], [0.02, 0.475]] },
  push: { hip: [-0.03, 0.5], neck: [0.15, 0.735], head: [0.225, 0.81], legs: [[0.13, 0.31], [0.1, 0.05], [-0.13, 0.27], [-0.32, 0.075]], arms: [[0.2, 0.58], [0.4, 0.62], [0.22, 0.6], [0.4, 0.66]] },
  pull: { hip: [-0.14, 0.44], neck: [-0.24, 0.72], head: [-0.238, 0.825], legs: [[0.04, 0.29], [0.17, 0.05], [-0.09, 0.22], [-0.17, 0.045]], arms: [[-0.1, 0.61], [0.1, 0.58], [-0.08, 0.6], [0.13, 0.57]] },
  sit: { hip: [0, 0.29], neck: [-0.012, 0.585], head: [0, 0.688], legs: [[0.235, 0.3], [0.225, 0.045], [0.235, 0.3], [0.225, 0.045]], arms: [[0.03, 0.415], [0.17, 0.355], [0.03, 0.415], [0.17, 0.355]] },
};
const poseOf = (n: CNode): Pose => POSE[(n.raw.pose as keyof typeof POSE | undefined) ?? "stand"];
const tallOf = (n: CNode, e: Env) => Math.max(0.01, num(n.p.height, e, 1.75));

export const PERSON_PORTS = ["feet", "top", "eyes", "hands", "hip"] as const;
export function personPlace(n: CNode, port: string | undefined, e: Env): End | null {
  const p = poseOf(n), H = tallOf(n, e), s = left(n) ? -1 : 1;
  const at = (q: P2, dx = 0, dy = 0): End["at"] => [s * H * (q[0] + dx), H * (q[1] + dy), 0];
  switch (port) {
    case undefined: case "feet": return { at: [0, 0, 0], out: [0, -1, 0] };
    case "top": return { at: at(p.head, 0, 0.076), out: [0, 1, 0] };
    case "eyes": return { at: at(p.head, 0.055, 0.012), out: [s, 0, 0] };
    case "hands": return { at: at(p.arms[1], 0.025, (p.arms[3][1] - p.arms[1][1]) / 2), out: [s, 0, 0] };
    case "hip": return { at: at(p.hip) };
  }
  return null;
}
/** A limb gets thinner on its way: 1 wide where it begins and THIN where it ends */
const THIN = 0.75;
const LIMB: [number, number][] = [[0, -0.5], [0.5, -0.5], [0.5 * THIN, 0.5], [0, 0.5]];
/** Chest and belly along y from the hip to the neck, 1 high and 1 wide */
const TRUNK: [number, number][] = [[0, -0.54], [0.3, -0.5], [0.42, -0.36], [0.4, -0.12], [0.47, 0.18], [0.5, 0.32], [0.4, 0.44], [0.16, 0.51], [0, 0.52]];

export function drawPerson(n: CNode, kit: Draw): void {
  if (kit.alpha < 0.004) return;
  const H = tallOf(n, kit.e), p = poseOf(n), m = facing(n, kit.m);
  const [stuff, color] = paintOf(n, kit, "muted");
  // Drawn flat it is one silhouette, so nothing shades where two limbs meet
  const look = kit.flat > 0.5 ? SHADOW : stuff;
  // No more sides than its size on the page can show: a line of twenty people has hundreds of limbs
  const seg = Math.min(kit.sides(10, 18), kit.beads(0.05 * H)), thin = G.lathe(LIMB, 0, Math.PI * 2, seg);
  const joint = (x: number, y: number, z: number, w: number) => piece(kit, G.ball(Math.min(20, kit.beads((w * H) / 2))), m, x * H, y * H, z * H, w * H, w * H, w * H, look, color);
  const limb = (a: P2, b: P2, z: number, w: number) => {
    bar(kit, m, a[0] * H, a[1] * H, b[0] * H, b[1] * H, z * H, w * H, look, color, seg, thin);
    joint(b[0], b[1], z, w * THIN);
  };
  // In the drawing both sides of the body lie in one plane, and the far limbs only show when they stand apart
  const wide = kit.flat > 0.5 ? 0.02 : 1;
  const apart = (q: Pose["legs"]) => q.some((v, i) => v[0] !== q[(i + 2) % 4][0] || v[1] !== q[(i + 2) % 4][1]);
  const both = kit.flat <= 0.5 || apart(p.legs) || apart(p.arms) ? 2 : 1;
  for (let k = 0; k < both; k++) {
    const z = (k ? -1 : 1) * wide, [knee, foot] = [p.legs[k * 2], p.legs[k * 2 + 1]], [elbow, hand] = [p.arms[k * 2], p.arms[k * 2 + 1]];
    joint(p.hip[0], p.hip[1], z * 0.048, 0.11);
    limb(p.hip, knee, z * 0.048, 0.108);
    limb(knee, foot, z * 0.048, 0.081);
    // The foot points forward, and stands on its toes when it pushes off
    const toe = foot[1] > 0.06 ? 0.02 : 0.024;
    bar(kit, m, foot[0] * H, (foot[1] - 0.012) * H, (foot[0] + 0.085) * H, toe * H, z * 0.048 * H, 0.05 * H, look, color, seg);
    joint(foot[0] + 0.085, toe, z * 0.048, 0.05);
    const sx = p.neck[0] + (p.hip[0] - p.neck[0]) * 0.1, sy = p.neck[1] + (p.hip[1] - p.neck[1]) * 0.1;
    joint(sx, sy, z * 0.112, 0.076);
    bar(kit, m, sx * H, sy * H, elbow[0] * H, elbow[1] * H, z * 0.112 * H, 0.074 * H, look, color, seg, thin);
    joint(elbow[0], elbow[1], z * 0.112, 0.0555);
    limb(elbow, hand, z * 0.112, 0.056);
  }
  const [dx, dy] = [p.neck[0] - p.hip[0], p.neck[1] - p.hip[1]];
  piece(kit, G.lathe(TRUNK, 0, Math.PI * 2, Math.min(kit.sides(14, 24), kit.beads(0.0875 * H))), m, (p.hip[0] + dx / 2) * H, (p.hip[1] + dy / 2) * H, 0, 0.175 * H, Math.hypot(dx, dy) * H, 0.255 * H, look, color, kit.alpha, Math.atan2(-dx, dy));
  bar(kit, m, p.neck[0] * H, p.neck[1] * H, p.head[0] * H, p.head[1] * H, 0, 0.075 * H, look, color, seg);
  piece(kit, G.ball(Math.min(20, kit.beads(0.075 * H))), m, p.head[0] * H, p.head[1] * H, 0, 0.116 * H, 0.15 * H, 0.108 * H, look, color);
  words(n, kit, 0.2 * H, personTop(p) * H);
}
const personTop = (p: Pose) => p.head[1] + 0.076;

export const person: NodeType = {
  doc: "A quiet figure of a person, for scale and for who does what. Its place is on the ground between the feet. Ports: feet, top, eyes, hands, hip.",
  start: { height: 1.75, pose: "stand" },
  words: "human man woman people figure worker walker scale",
  fields: {
    height: expr("Height when standing, in scene units. 1.75 by default, for a scene in metres"),
    pose: one(POSES, "stand by default. push leans on what `hands` touch, pull leans back, sit has its seat at 0.24 of the height"),
    dir: one(["right", "left"], "The way it looks, right by default"),
    side: side("Where the label stands, above by default"),
    ...PAINT,
  },
};

// ------------------------------------------------------------------ vehicle

const KINDS = ["car", "truck", "bicycle", "cart"] as const;
type Kind = (typeof KINDS)[number];
/** Sizes in metres. The place is on the ground, in the middle between the axles. */
type Build = { long: number; from: number; high: number; /** Half the way between the axles */ axle: number; wheel: number; wide: number; /** Where a rope or a load goes */ deck: number };
const BUILD: Record<Kind, Build> = {
  car: { long: 4.26, from: -2.13, high: 1.45, axle: 1.3, wheel: 0.33, wide: 1.74, deck: 1.45 },
  truck: { long: 8, from: -4.3, high: 3.2, axle: 2.65, wheel: 0.5, wide: 2.4, deck: 3.2 },
  bicycle: { long: 1.74, from: -0.87, high: 1, axle: 0.53, wheel: 0.34, wide: 0.45, deck: 0.92 },
  cart: { long: 1.3, from: -0.65, high: 0.55, axle: 0.4, wheel: 0.2, wide: 0.9, deck: 0.55 },
};
const CAR: [number, number][] = [[-2.1, 0.3], [2.08, 0.3], [2.13, 0.6], [1.98, 0.8], [1.02, 0.93], [0.36, 1.41], [0.1, 1.45], [-0.95, 1.45], [-1.2, 1.38], [-1.8, 0.96], [-2.13, 0.88]];
const CAR_FRONT: [number, number][] = [[0, 0.95], [0.82, 0.95], [0.27, 1.35], [0, 1.37]];
const CAR_REAR: [number, number][] = [[-1.5, 0.95], [-0.1, 0.95], [-0.1, 1.37], [-0.95, 1.37]];
const CAB: [number, number][] = [[1.8, 0.62], [3.7, 0.62], [3.7, 1.55], [3.42, 2.6], [1.8, 2.6]];
const CAB_GLASS: [number, number][] = [[2.45, 1.6], [3.5, 1.6], [3.28, 2.38], [2.45, 2.38]];
const FRAME: readonly (readonly [number, number, number, number])[] = [
  [-0.08, 0.3, -0.2, 0.84], [-0.08, 0.3, 0.36, 0.7], [-0.172, 0.72, 0.34, 0.78], [-0.53, 0.34, -0.08, 0.3],
  [-0.53, 0.34, -0.172, 0.72], [0.53, 0.34, 0.33, 0.9], [0.33, 0.9, 0.42, 0.95],
];
const kindOf = (n: CNode): Kind => (n.raw.kind as Kind | undefined) ?? "car";
const sizeOf = (n: CNode, e: Env) => Math.max(0.001, num(n.p.length, e, BUILD[kindOf(n)].long)) / BUILD[kindOf(n)].long;

export const VEHICLE_PORTS = ["ground", "front", "back", "top", "axle1", "axle2"] as const;
export function vehiclePlace(n: CNode, port: string | undefined, e: Env): End | null {
  const b = BUILD[kindOf(n)], k = sizeOf(n, e), s = left(n) ? -1 : 1;
  const low = kindOf(n) === "cart" ? 0.42 : kindOf(n) === "truck" ? 0.8 : 0.6;
  switch (port) {
    case undefined: case "ground": return { at: [0, 0, 0], out: [0, -1, 0] };
    case "front": return { at: [s * k * (b.from + b.long), k * low, 0], out: [s, 0, 0] };
    case "back": return { at: [s * k * b.from, k * low, 0], out: [-s, 0, 0] };
    case "top": return { at: [s * k * (kindOf(n) === "truck" ? -1.35 : 0), k * b.deck, 0], out: [0, 1, 0] };
    case "axle1": return { at: [-s * k * b.axle, 0, 0], out: [0, -1, 0] };
    case "axle2": return { at: [s * k * b.axle, 0, 0], out: [0, -1, 0] };
  }
  return null;
}

/** A wheel on its axle. Five holes, or the spokes of a bicycle, show how far it has turned. */
function wheel(kit: Draw, m: M4, x: number, z: number, r: number, thick: number, turn: number, thin: boolean): void {
  const seg = kit.sides(24, 48), rubber = metal(kit, "rubber"), alum = metal(kit, "aluminium");
  if (thin) {
    piece(kit, ring(0.9, seg), m, x, r, z, r, r, thick, materials.rubber, rubber);
    for (let k = 0; k < 6; k++) piece(kit, G.box(), m, x, r, z, r * 1.86, r * 0.022, thick * 0.25, painted, kit.theme.tones.muted, kit.alpha, turn + (k * Math.PI) / 6);
    piece(kit, disc(14), m, x, r, z, r * 0.1, r * 0.1, thick * 1.6, materials.steel, alum);
    return;
  }
  piece(kit, disc(seg), m, x, r, z, r, r, thick, materials.rubber, rubber);
  piece(kit, disc(seg), m, x, r, z, r * 0.66, r * 0.66, thick * 1.04, materials.aluminium, alum);
  for (let k = 0; k < 5; k++) {
    const a = turn + (k * Math.PI * 2) / 5;
    piece(kit, disc(12), m, x + r * 0.4 * Math.cos(a), r + r * 0.4 * Math.sin(a), z, r * 0.14, r * 0.14, thick * 1.08, materials.rubber, rubber);
  }
}

const shapeOf = (name: string, outline: [number, number][]) => G.shape(`vehicle-${name}`, () => G.extrude(outline, [], 1));
export function drawVehicle(n: CNode, kit: Draw): void {
  if (kit.alpha < 0.004) return;
  const { e, theme } = kit, kind = kindOf(n), b = BUILD[kind], k = sizeOf(n, e);
  const m = facing(n, kit.m);
  const [look, color] = paintOf(n, kit, "muted");
  const glass: RGB = theme.dark ? [0.03, 0.04, 0.05] : [0.12, 0.15, 0.18];
  const dark = metal(kit, "graphite");
  const drawn = kit.flat > 0.5, w = drawn && kind !== "bicycle" ? Math.min(b.wide, 0.4) : b.wide;
  const body = (name: string, outline: [number, number][], wide: number, s: Surface, c: RGB) => piece(kit, shapeOf(name, outline), m, 0, 0, 0, k, k, wide * k, s, c);

  if (kind === "car") {
    body("car", CAR, w, look, color);
    body("carfront", CAR_FRONT, w + 0.02, materials.graphite, glass);
    body("carrear", CAR_REAR, w + 0.02, materials.graphite, glass);
  } else if (kind === "truck") {
    piece(kit, G.box(), m, -0.3 * k, 0.8 * k, 0, 7.8 * k, 0.22 * k, w * 0.6 * k, materials.graphite, dark);
    piece(kit, G.box(), m, -1.32 * k, 2.05 * k, 0, 6 * k, 2.3 * k, w * k, look, color, kit.alpha, 0, 0.05 * k);
    body("cab", CAB, w * 0.96, look, color);
    body("cabglass", CAB_GLASS, w * 0.96 + 0.02, materials.graphite, glass);
  } else if (kind === "cart") {
    piece(kit, G.box(), m, 0, 0.42 * k, 0, 1.3 * k, 0.26 * k, w * k, look, color, kit.alpha, 0, 0.05 * k);
  } else {
    const seg = kit.sides(8, 14);
    for (const [x0, y0, x1, y1] of FRAME) bar(kit, m, x0 * k, y0 * k, x1 * k, y1 * k, 0, 0.036 * k, look, color, seg);
    piece(kit, G.box(), m, -0.21 * k, 0.87 * k, 0, 0.24 * k, 0.05 * k, 0.12 * k, materials.rubber, dark, kit.alpha, 0, 0.015 * k);
    if (!drawn) piece(kit, G.box(), m, 0.42 * k, 0.95 * k, 0, 0.03 * k, 0.03 * k, 0.5 * k, materials.rubber, dark);
  }

  const r = b.wheel * k, turn = -num(n.p.moved as Fn | undefined, e, 0) / r;
  const thin = kind === "bicycle", thick = (thin ? 0.04 : kind === "car" ? 0.2 : kind === "truck" ? 0.28 : 0.08) * k;
  const z = thin ? 0 : (w / 2 + (kind === "cart" ? -0.02 : 0.01)) * k - (drawn ? 0 : thick * 0.4);
  for (const x of AXLES) {
    wheel(kit, m, x * b.axle * k, z, r, thick, turn, thin);
    if (!thin && !drawn) wheel(kit, m, x * b.axle * k, -z, r, thick, turn, thin);
  }
  words(n, kit, (b.long / 2) * k, b.high * k);
}
const AXLES = [-1, 1];

export const vehicle: NodeType = {
  doc: "A car, a truck, a bicycle or a cart with wheels that turn as far as it goes. Its place is on the ground, in the middle between the axles. Ports: ground, front, back, top, axle1 (rear) and axle2 (front), both on the ground.",
  start: { kind: "car", length: 2.4 },
  words: "car truck lorry bicycle bike cart wagon traffic drive wheels scale",
  fields: {
    kind: one(KINDS, "car by default. A cart is a low flat one, for a load or a rope"),
    length: expr("Length in scene units. The real one in metres by default: car 4.26, truck 8, bicycle 1.74, cart 1.3"),
    moved: expr("How far it has gone forward, in scene units. The wheels turn that far"),
    dir: one(["right", "left"], "The way it drives, right by default"),
    side: side("Where the label stands, above by default"),
    ...PAINT,
  },
};

function words(n: CNode, kit: Draw, half: number, high: number): void {
  if (!n.label) return;
  const at = (n.raw.side as string | undefined) ?? "top";
  kit.words([at === "right" ? half : at === "left" ? -half : 0, at === "top" ? high * 1.04 : at === "bottom" ? -0.04 * high : high / 2, 0], at);
}
