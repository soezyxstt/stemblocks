/**
 * Everyday parts, for a picture of few nodes: a bucket, a wheel, a piston, particles, a falling jet and
 * bars. What flows is in `streams.ts`, the bars are in `bars.ts`, lamps in `bulb.ts`, people and vehicles
 * in `figures.ts`.
 */
import type { Env, Fn } from "./expr.ts";
import { bars, barsLegend, barsPlace, barsPorts, compileBars, drawBars } from "./bars.ts";
import { axisBase, BASE, cup, disc, GLASS_DARK, GLASS_LIGHT, metal, num, piece, PTS, ring, trace } from "./brush.ts";
import { bulb, BULB_PORTS, bulbPlace, drawBulb } from "./bulb.ts";
import { drawPerson, drawVehicle, person, PERSON_PORTS, personPlace, vehicle, VEHICLE_PORTS, vehiclePlace } from "./figures.ts";
import { expr, f, obj, one, PAINT, req, side, text, vec, type Fields } from "./form.ts";
import * as G from "./geo.ts";
import { colorAt, finishOf, materials, painted, type MapName, type MaterialName, type RGB, type Surface, type Tone } from "./look.ts";
import { clamp, mul, type M4, type V3 } from "./math.ts";
import { compileParticles, drawJet, drawParticles, jet, JET_PORTS, jetPlace, particles } from "./streams.ts";
import type { Text } from "./types.ts";
import type { CNode, Draw, End, Props, Vocab } from "./vocab.ts";

const RGB_SCRATCH: RGB = [0, 0, 0];
const SPOUT_RGB: RGB = [0, 0, 0];
const TURN = new Float64Array(16);

// ------------------------------------------------------------------ piston

const PISTON_DIRS = ["up", "down", "right", "left"] as const;
type PistonDir = (typeof PISTON_DIRS)[number];

const PISTON_K = {
  w: 1.6, h: 2.6, d: 0.36, wallT: 0.1, pThick: 0.22,
  gasH: 1.3, sWrist: 0, sCrank: 0, hasCrank: false,
  pinX: 0, pinY: 0, rodLen: 0, crankR: 0, crankAng: 0,
};

/** Proper (+1 det) 2D rotation placing local +y along `dir` (closed head at -hh, open end at +hh). */
function dirBase(m: M4, dir: PistonDir, out: M4): M4 {
  if (dir === "up") return m;
  let c = 1, s = 0;
  if (dir === "down") { c = -1; s = 0; }
  else if (dir === "right") { c = 0; s = -1; }
  else { c = 0; s = 1; }
  TURN[0] = c;  TURN[1] = s;  TURN[2] = 0; TURN[3] = 0;
  TURN[4] = -s; TURN[5] = c;  TURN[6] = 0; TURN[7] = 0;
  TURN[8] = 0;  TURN[9] = 0;  TURN[10] = 1; TURN[11] = 0;
  TURN[12] = 0; TURN[13] = 0; TURN[14] = 0; TURN[15] = 1;
  return mul(m, TURN, out);
}

function dirVec(dir: PistonDir, x: number, y: number, z = 0): V3 {
  if (dir === "down") return [-x, -y, z];
  if (dir === "right") return [y, -x, z];
  if (dir === "left") return [-y, x, z];
  return [x, y, z];
}

function evalPiston(n: CNode, e: Env): typeof PISTON_K {
  const s = n.p.size as Fn[] | undefined;
  const w = Math.max(0.2, s ? num(s[0], e, 1.6) : 1.6);
  const h = Math.max(0.3, s ? num(s[1], e, 2.6) : 2.6);
  const round = n.raw.shape === "round";
  const d = Math.max(0.06, s && n.raw.size && (n.raw.size as unknown[]).length >= 3 ? num(s[2], e, round ? w : 0.36) : round ? w : 0.36);
  const wallT = n.p.wall ? Math.max(0.02, num(n.p.wall, e, 0.1)) : Math.min(0.12, w * 0.075);
  const pThick = Math.min(0.38, Math.max(0.18, w * 0.14));
  const usableH = Math.max(0.05, h - pThick);
  const dir: PistonDir = (n.raw.dir as PistonDir | undefined) ?? "up";
  const crank = n.p.crank as Props | undefined;
  const volFn = n.p.volume as Fn | undefined;

  PISTON_K.w = w; PISTON_K.h = h; PISTON_K.d = d;
  PISTON_K.wallT = wallT; PISTON_K.pThick = pThick;
  PISTON_K.hasCrank = !!crank;

  if (crank) {
    const cr = Math.max(0.05, num(crank.r, e, Math.min(usableH * 0.36, h * 0.28)));
    const rodL = Math.max(cr * 1.15, num(crank.rod, e, cr * 2.8));
    const ang = num(crank.angle, e, 0);
    const cl = crank.clearance !== undefined
      ? Math.max(0.02, num(crank.clearance, e, usableH * 0.15))
      : Math.max(0.06, usableH - 2 * cr);
    const sinA = Math.sin(ang), cosA = Math.cos(ang);
    const under = Math.max(1e-6, rodL * rodL - (cr * sinA) * (cr * sinA));
    const exactGas = cl + cr + rodL - cr * cosA - Math.sqrt(under);
    const gasH = clamp(exactGas, 0.01, usableH);
    const sWrist = -h * 0.5 + gasH + pThick * 0.5;
    const sCrank = -h * 0.5 + cl + cr + rodL + pThick * 0.5;
    const tSign = dir === "down" ? -1 : 1;
    PISTON_K.gasH = gasH;
    PISTON_K.sWrist = sWrist;
    PISTON_K.sCrank = sCrank;
    PISTON_K.pinX = tSign * cr * sinA;
    PISTON_K.pinY = sCrank - cr * cosA;
    PISTON_K.rodLen = rodL;
    PISTON_K.crankR = cr;
    PISTON_K.crankAng = ang;
  } else {
    const v = clamp(num(volFn, e, 0.55), 0.01, 1);
    const gasH = v * usableH;
    PISTON_K.gasH = gasH;
    PISTON_K.sWrist = -h * 0.5 + gasH + pThick * 0.5;
    PISTON_K.rodLen = n.p.rod ? Math.max(0, num(n.p.rod, e, 0)) : 0;
    PISTON_K.sCrank = PISTON_K.sWrist + pThick * 0.5 + PISTON_K.rodLen;
    PISTON_K.pinX = 0; PISTON_K.pinY = PISTON_K.sCrank;
    PISTON_K.crankR = 0; PISTON_K.crankAng = 0;
  }
  return PISTON_K;
}

const PISTON_PORTS = ["head", "open", "face", "gas", "rod", "crank", "pin", "left", "right", "inlet", "exhaust"] as const;

function pistonPlace(n: CNode, port: string | undefined, e: Env): End | null {
  const k = evalPiston(n, e);
  const dir: PistonDir = (n.raw.dir as PistonDir | undefined) ?? "up";
  const hw = k.w * 0.5, hh = k.h * 0.5;
  const v = (x: number, y: number, z = 0) => dirVec(dir, x, y, z);
  const tSign = dir === "down" ? -1 : 1;
  switch (port) {
    case undefined: return { at: [0, 0, 0] };
    case "head": return { at: v(0, -hh - k.wallT), out: v(0, -1) };
    case "open": return { at: v(0, hh), out: v(0, 1) };
    case "face": return { at: v(0, -hh + k.gasH), out: v(0, 1) };
    case "gas": return { at: v(0, -hh + k.gasH * 0.5) };
    case "rod": return { at: v(0, k.hasCrank ? k.sWrist : k.sWrist + k.pThick * 0.5 + k.rodLen), out: v(0, 1) };
    case "crank": return { at: v(0, k.sCrank), out: v(0, 1) };
    case "pin": return { at: v(k.pinX, k.pinY) };
    case "left": return { at: v(-tSign * (hw + k.wallT), 0), out: v(-tSign, 0) };
    case "right": return { at: v(tSign * (hw + k.wallT), 0), out: v(tSign, 0) };
    case "inlet": return { at: v(-tSign * k.w * 0.25, -hh - k.wallT - Math.min(0.32, k.w * 0.2)), out: v(0, -1) };
    case "exhaust": return { at: v(tSign * k.w * 0.25, -hh - k.wallT - Math.min(0.32, k.w * 0.2)), out: v(0, -1) };
    default: return null;
  }
}

function drawPiston(n: CNode, kit: Draw): void {
  const { e, theme, alpha, flat, sides } = kit;
  if (alpha < 0.004) return;
  const k = evalPiston(n, e);
  const dir: PistonDir = (n.raw.dir as PistonDir | undefined) ?? "up";
  const base = dirBase(kit.m, dir, BASE);
  const drawn = flat > 0.5;
  // The flat view is a cut through the middle, the same for a round one and a square one
  const round = n.raw.shape === "round" && !drawn;
  const deep = drawn ? 0.3 : k.d;
  const hw = k.w / 2, hh = k.h / 2, t = k.wallT;
  const seg = sides(24, 56);
  const steel = metal(kit, "steel"), dark = metal(kit, "iron");
  const plate = G.box();
  const drum = G.rod(seg);

  // Gas. It fills the bore from wall to wall
  const gas = clamp(num(n.p.gasOpacity, e, drawn ? 0.92 : 0.78), 0, 1) * alpha;
  const gasColor: RGB = kit.shade ?? theme.tones[kit.tone ?? (n.raw.tone as Tone | undefined) ?? "hot"];
  const gasLook: Surface = finishOf(n.raw.finish) ?? (drawn ? painted : { rough: 0.35, metal: 0, glow: 0.14 });
  if (k.gasH > 1e-4) piece(kit, round ? drum : plate, base, 0, -hh + k.gasH / 2, drawn ? -0.1 : 0, k.w * (round ? 0.985 : 1), k.gasH, deep * (round ? 0.985 : drawn ? 0.3 : 0.92), gasLook, gasColor, gas);

  // Walls and head
  const wide = k.w + 2 * t;
  if (round) {
    piece(kit, cup(seg), base, 0, 0, 0, wide, k.h, k.d + 2 * t, GLASS, theme.dark ? GLASS_DARK : GLASS_LIGHT, alpha * 0.28, 0, 0, true);
    piece(kit, drum, base, 0, -hh - t / 2, 0, wide, t, k.d + 2 * t, materials.steel, steel);
  } else {
    for (let q = -1; q <= 1; q += 2) piece(kit, plate, base, q * (hw + t / 2), -t / 2, 0, t, k.h + t, deep, materials.steel, steel, alpha, 0, 0.004);
    piece(kit, plate, base, 0, -hh - t / 2, 0, wide, t, deep, materials.steel, steel, alpha, 0, 0.004);
  }

  // Valves in the head: a duct, and a disc on a stem that opens into the cylinder
  const valves = n.p.valves as Fn[] | undefined;
  if (valves) {
    const s = dir === "down" ? -1 : 1;
    const duct = k.w * 0.22, long = Math.min(0.32, k.w * 0.2), most = Math.min(0.28, k.h * 0.11);
    const thin = Math.max(0.045, t * 0.58);
    for (let q = 0; q < 2; q++) {
      const open = clamp(num(valves[q], e, 0), 0, 1);
      const x = (q ? 1 : -1) * s * k.w * 0.25;
      const y = -hh - t - long / 2;
      const dz = round ? duct : deep;
      const shape = round ? G.rod(sides(16, 32)) : plate;
      piece(kit, shape, base, x, y, 0, duct + t * 0.9, long, round ? duct + t * 0.9 : deep * 0.9, materials.steel, steel);
      // What goes through while it is open: cold on its way in, hot on its way out
      if (!round) piece(kit, plate, base, x, y + t / 2, 0.01, duct * 0.76, long + t * 1.05, deep, painted, open > 0.04 ? theme.tones[q ? "hot" : "cold"] : dark, alpha * (open > 0.04 ? 0.4 + 0.6 * open : 0.7));
      const top = -hh + thin / 2 + open * most;
      const stem = t + long * 1.25;
      const front = drawn ? 0.09 : round ? 0 : 0.02;
      piece(kit, shape, base, x, top - stem / 2, front, Math.max(0.035, k.w * 0.032), stem, round ? Math.max(0.035, k.w * 0.032) : dz, materials.iron, dark);
      piece(kit, shape, base, x, top, front, duct * 1.18, thin, round ? duct * 1.18 : dz, materials.iron, dark, alpha, 0, 0.004);
    }
  }

  // The piston, with the grooves of its two rings
  const alum = metal(kit, "aluminium");
  piece(kit, round ? drum : plate, base, 0, k.sWrist, 0, k.w * 0.985, k.pThick, deep * (round ? 0.985 : 1.02), materials.aluminium, alum, alpha, 0, 0.008);
  const groove = Math.max(0.014, k.pThick * 0.08);
  for (let q = -1; q <= 1; q += 2) piece(kit, round ? drum : plate, base, 0, k.sWrist - k.pThick * 0.08 + q * k.pThick * 0.14, 0, k.w * 0.99, groove, deep * (round ? 0.99 : 1.04), materials.graphite, dark, alpha * 0.55);

  if (k.hasCrank) {
    // Crank from the shaft to its pin, then the rod from there to the piston, one in front of the other
    const arm = Math.max(0.1, k.w * 0.115), rod = Math.max(0.08, k.w * 0.09);
    const z = drawn || !round ? deep / 2 + 0.04 : 0;
    const th = drawn ? 0.03 : arm * 0.8;
    const few = sides(14, 28);
    const [cx, cy] = [k.pinX, k.pinY - k.sCrank];
    piece(kit, plate, base, cx / 2, k.sCrank + cy / 2, z, Math.hypot(cx, cy), arm, th, materials.steel, steel, alpha, Math.atan2(cy, cx), 0.012);
    const [rx, ry] = [-k.pinX, k.sWrist - k.pinY];
    piece(kit, plate, base, k.pinX + rx / 2, k.pinY + ry / 2, z + th, Math.hypot(rx, ry), rod, th, materials.steel, steel, alpha, Math.atan2(ry, rx), 0.012);
    const pin = rod * 0.48;
    piece(kit, disc(few), base, 0, k.sWrist, z + th, pin, pin, th * 1.3, materials.iron, dark);
    piece(kit, disc(few), base, k.pinX, k.pinY, z + th, pin * 1.1, pin * 1.1, th * 1.3, materials.iron, dark);
    const hub = Math.max(0.12, arm * 0.9);
    piece(kit, disc(few), base, 0, k.sCrank, z, hub, hub, th * 1.3, materials.brass, metal(kit, "brass"));
  } else if (k.rodLen > 1e-4) {
    const rod = Math.max(0.08, k.w * 0.1);
    piece(kit, round ? G.rod(sides(12, 24)) : plate, base, 0, k.sWrist + (k.pThick + k.rodLen) / 2, 0, rod, k.rodLen, round ? rod : deep * 0.65, materials.steel, steel, alpha, 0, 0.006);
  }

  if (n.label) {
    const where = dir === "down" ? "top" : dir === "right" ? "left" : dir === "left" ? "right" : "bottom";
    kit.words(dirVec(dir, 0, -hh - t - (valves ? Math.min(0.45, k.w * 0.28) : 0.18), 0.12), where);
  }
}

// ------------------------------------------------------------------ bucket

const GLASS: Surface = { rough: 0.08, metal: 0, glow: 0 };
const BUCKET_PORTS = ["top", "bottom", "left", "right", "surface", "mark", "spout"] as const;

function bucketDims(n: CNode, e: Env): [number, number, number] {
  const s = n.p.size as Fn[] | undefined;
  const w = Math.max(0.1, s ? num(s[0], e, 2) : 2);
  const h = Math.max(0.1, s ? num(s[1], e, 2.4) : 2.4);
  const round = n.raw.shape === "round";
  const d = Math.max(0.05, s && n.raw.size && (n.raw.size as unknown[]).length >= 3 ? num(s[2], e, round ? w : 0.4) : round ? w : 0.4);
  return [w, h, d];
}

/** The share of the bucket that is full. The liquid stands at this share of the height in every view. */
function fullness(n: CNode, e: Env): number {
  const layers = n.p.layers as Props | undefined;
  if (!layers) return clamp(num(n.p.level, e, 0.5), 0, 1);
  const count = clamp(Math.round(num(layers.count, e, 0)), 0, 64);
  const i = n.scope.slots.get("i")!;
  let total = 0;
  for (let k = 0; k < count; k++) {
    e[i] = k;
    total += Math.max(0, num(layers.height, e, 0));
  }
  return clamp(total, 0, 1);
}
/** The spout: its height, its opening and how far it sticks out */
const spoutY = (n: CNode, e: Env, h: number): number => -h / 2 + Math.max(spoutGap(h) / 2, clamp(num(n.p.spoutAt, e, 0.85), 0, 1) * h);
const spoutGap = (h: number): number => Math.min(0.28, h * 0.08);
const spoutLong = (w: number): number => Math.min(0.65, w * 0.32);

function bucketPlace(n: CNode, port: string | undefined, e: Env): End | null {
  const [w, h] = bucketDims(n, e);
  const hw = w / 2, hh = h / 2;
  switch (port) {
    case undefined: return { at: [0, 0, 0] };
    case "top": return { at: [0, hh, 0], out: [0, 1, 0] };
    case "bottom": return { at: [0, -hh, 0], out: [0, -1, 0] };
    case "left": return { at: [-hw, 0, 0], out: [-1, 0, 0] };
    case "right": return { at: [hw, 0, 0], out: [1, 0, 0] };
    case "surface": return { at: [0, -hh + fullness(n, e) * h, 0], out: [0, 1, 0] };
    case "mark": return { at: [hw, -hh + clamp(num(n.p.mark, e, 0.75), 0, 1) * h, 0], out: [1, 0, 0] };
    case "spout": {
      const to = n.raw.spout === "left" ? -1 : 1;
      return { at: [to * (hw + spoutLong(w)), spoutY(n, e, h), 0], out: [to, 0, 0] };
    }
    default: return null;
  }
}

const WAVES = 32;
type Water = { geo: G.Geo; other: G.Geo; c: Float32Array };
/** Water with a surface that moves, between glass walls. Its buffers stay. */
function waterOf(home: Partial<Water>): Water {
  if (!home.c) {
    const b = new G.Builder();
    const N = WAVES + 1;
    for (let q = 0; q < 6; q++) for (let k = 0; k < N; k++) b.add([0, 0, 0], q < 2 ? [0, 0, 1] : q < 4 ? [0, 0, -1] : [0, 1, 0]);
    for (let k = 0; k < WAVES; k++) {
      b.quad(k, k + 1, N + k + 1, N + k, true);
      b.quad(2 * N + k + 1, 2 * N + k, 3 * N + k, 3 * N + k + 1, true);
      b.quad(4 * N + k, 4 * N + k + 1, 5 * N + k + 1, 5 * N + k, true);
    }
    home.geo = b.done({ home, solid: false }); // It has no ends and no floor
    home.other = { ...home.geo };
    home.c = home.geo.c;
  }
  // Two shapes with the same buffers take turns, so that the painter sees that they are new
  [home.geo, home.other] = [home.other!, home.geo!];
  return home as Water;
}
function drawBucket(n: CNode, kit: Draw): void {
  const { e, theme, alpha, flat, sides } = kit;
  if (alpha < 0.004) return;
  const [w, h, d] = bucketDims(n, e);
  const hw = w / 2, hh = h / 2;
  const drawn = flat > 0.5;
  const round = n.raw.shape === "round" && !drawn;
  const deep = drawn ? Math.min(d, 0.4) : d;
  const t = Math.min(0.045, Math.min(w, h) * 0.025);
  // Drawn flat, the liquid goes up to the middle of the lines. In the round it stands inside the glass
  const pad = drawn ? 0 : t;
  const [wide, thick] = [w - 2 * pad, deep - 2 * pad];
  const body = round ? G.rod(sides(24, 56)) : G.box();

  const stuff = kit.tone || n.raw.tone ? undefined : (n.raw.material as MaterialName | undefined);
  const own = kit.shade ?? (stuff ? metal(kit, stuff) : theme.tones[kit.tone ?? (n.raw.tone as Tone | undefined) ?? "cold"]);
  const look: Surface = finishOf(n.raw.finish) ?? (drawn ? painted : { rough: 0.25, metal: 0, glow: 0.12 });
  // Drawn flat, lines and floats in the water have to stand out. Layers keep the colours of their map
  const wet = alpha * (round ? 0.85 : drawn && !n.p.layers ? 0.8 : 1);

  // Liquid, from the floor up
  const spout = n.raw.spout as "left" | "right" | undefined;
  const [gap, long] = [spoutGap(h), spoutLong(w)];
  const spY = spout ? spoutY(n, e, h) : 0;
  let top = -hh;
  let last: RGB = own;
  const fill = (from: number, to: number, color: RGB) => {
    const y = Math.max(from, -hh + pad);
    if (to - y > 1e-4) piece(kit, body, kit.m, 0, (y + to) / 2, 0, wide, to - y, thick, look, color, wet);
  };
  const layers = n.p.layers as Props | undefined;
  if (layers) {
    const i = n.scope.slots.get("i")!;
    const [lo, hi] = [num((n.p.range as Fn[] | undefined)?.[0], e, 0), num((n.p.range as Fn[] | undefined)?.[1], e, 1)];
    const count = clamp(Math.round(num(layers.count, e, 0)), 0, 64);
    for (let k = 0; k < count && top < hh; k++) {
      e[i] = k;
      const up = Math.min(hh, top + Math.max(0, num(layers.height, e, 0)) * h);
      if (up - top <= 1e-4) continue;
      const color = layers.color ? colorAt((n.raw.map as MapName | undefined) ?? "thermal", (num(layers.color, e, 0) - lo) / (hi - lo || 1), RGB_SCRATCH) : own;
      fill(top, up, color);
      // The spout has the colour of what lies in front of it
      if (spout && top <= spY) {
        for (let c = 0; c < 3; c++) SPOUT_RGB[c] = color[c];
        last = SPOUT_RGB;
      }
      top = up;
    }
  } else {
    top += fullness(n, e) * h;
    const px = n.scope.slots.get("px")!;
    if (n.p.wave && !round && top - -hh > 1e-3) {
      // A surface that moves
      const { geo, c } = waterOf(kit.home() as Partial<Water>);
      for (let k = 0; k <= WAVES; k++) {
        e[px] = k / WAVES;
        const y = clamp(top + num(n.p.wave, e, 0), -hh + pad, hh);
        // Front and back from the floor to the surface, and the surface from front to back
        for (let q = 0; q < 6; q++) {
          const o = (q * (WAVES + 1) + k) * 3;
          c[o] = (k / WAVES - 0.5) * wide;
          c[o + 1] = q === 0 || q === 2 ? -hh + pad : y;
          c[o + 2] = ((q < 2 || q === 4 ? 1 : -1) * thick) / 2;
        }
      }
      geo.r = Math.hypot(hw, hh, thick);
      kit.put(geo, kit.m, wet, 0, look, own);
    } else fill(-hh, top, own);
  }
  const to = spout === "left" ? -1 : 1;
  const low = spY - gap / 2;
  if (spout && top > low + 1e-4) {
    const up = Math.min(spY + gap / 2, top);
    piece(kit, G.box(), kit.m, to * (hw + long / 2 - pad), (low + up) / 2, 0, long + 2 * pad, up - low, drawn ? thick : gap - t, look, last, drawn ? wet : alpha);
  }

  if (drawn) {
    // The walls as one line, open at the top and where the spout is
    const z = deep / 2 + 0.02, width = num(n.p.wall, e, 3.2);
    if (!spout) trace(kit, [-hw, hh, -hw, -hh, hw, -hh, hw, hh], z, alpha, width);
    else {
      trace(kit, [-to * hw, hh, -to * hw, -hh, to * hw, -hh, to * hw, low, to * (hw + long), low], z, alpha, width);
      trace(kit, [to * hw, hh, to * hw, low + gap, to * (hw + long), low + gap], z, alpha, width);
    }
  } else {
    const glass = theme.dark ? GLASS_DARK : GLASS_LIGHT;
    const steel = metal(kit, "steel");
    if (round) piece(kit, cup(sides(24, 56)), kit.m, 0, 0, 0, w, h, d, GLASS, glass, alpha * 0.24, 0, 0, true);
    else {
      piece(kit, G.box(), kit.m, 0, -hh + t / 2, 0, w, t, d, materials.steel, steel, alpha * 0.85, 0, 0.005);
      for (let q = -1; q <= 1; q += 2) piece(kit, G.box(), kit.m, q * (hw - t / 2), 0, 0, t, h, d, GLASS, glass, alpha * 0.35, 0, 0.004, true);
      piece(kit, G.box(), kit.m, 0, 0, -d / 2 + t * 0.3, w - t, h - t, t * 0.6, GLASS, glass, alpha * 0.18, 0, 0, true);
    }
    // A gutter: a floor and two sides, so that one sees whether something runs in it
    if (spout) {
      const x = to * (hw + long / 2);
      piece(kit, G.box(), kit.m, x, low - t / 2, 0, long, t, gap + t, materials.steel, steel, alpha, 0, 0.004);
      for (let q = -1; q <= 1; q += 2) piece(kit, G.box(), kit.m, x, spY - gap * 0.1, (q * gap) / 2, long, gap * 0.8, t, materials.steel, steel, alpha, 0, 0.004);
    }
  }

  if (n.p.mark) {
    const y = -hh + clamp(num(n.p.mark, e, 0.75), 0, 1) * h;
    const z = deep / 2 + 0.03;
    trace(kit, [-hw * 0.96, y, hw * 0.96, y], z, alpha * 0.8, 1.8, "ink", true);
    const left = spout === "right";
    if (n.p.markLabel) kit.say([left ? -hw - 0.1 : hw + 0.1, y, z], left ? "left" : "right", n.p.markLabel, { key: ":mark", tone: "muted", size: 0.85 });
  }
  kit.words([0, -hh - 0.14 * Math.max(0.8, h * 0.5), deep / 2], "bottom");
}

// ------------------------------------------------------------------ wheel

const WHEEL_PORTS = ["center", "top", "bottom", "left", "right", "rim", "mark"] as const;
const WHEEL_KINDS = ["spokes", "blades", "gear", "disc", "tyre"] as const;
type WheelKind = (typeof WHEEL_KINDS)[number];

/** A blade along x from 0 to 1: narrow at the hub, wide outside, with one full side, as in a fan. */
const blade = (): G.Geo => G.shape("wblade", () => {
  const p: [number, number][] = [];
  const m = 12;
  for (let k = 0; k <= m; k++) p.push([(k / m) * (1 - 0.06 * (k / m) ** 6), -0.05 - 0.05 * (k / m)]);
  for (let k = m; k >= 0; k--) p.push([(k / m) * (1 - 0.02 * (k / m) ** 6), 0.05 + 0.2 * Math.sin((k / m) * Math.PI * 0.62)]);
  return G.extrude(p, [], 1);
});

/** Unit spur gear outline with `teeth` trapezoidal teeth (outer radius 1) and central bore `bore`. */
function unitGearGeo(teeth: number, bore: number): G.Geo {
  const n = Math.max(6, Math.min(48, Math.round(teeth)));
  const q = Math.max(0, Math.min(0.65, Math.round(bore * 40) / 40));
  return G.shape(`wgear${n},${q}`, () => {
    const rRoot = 1 - Math.min(0.24, 1.9 / n);
    const rTip = 1;
    const step = (Math.PI * 2) / n;
    const pts: [number, number][] = [];
    for (let k = 0; k < n; k++) {
      const a = k * step;
      const a0 = a - step * 0.34;
      const a1 = a - step * 0.18;
      const a2 = a + step * 0.18;
      const a3 = a + step * 0.34;
      pts.push(
        [rRoot * Math.cos(a0), rRoot * Math.sin(a0)],
        [rTip * Math.cos(a1), rTip * Math.sin(a1)],
        [rTip * Math.cos(a2), rTip * Math.sin(a2)],
        [rRoot * Math.cos(a3), rRoot * Math.sin(a3)],
      );
    }
    return G.extrude(pts, q > 0.04 ? [G.circle(0, 0, q, 24)] : [], 1);
  });
}

function axisVec(axis: string | undefined, x: number, y: number, z: number): V3 {
  if (axis === "x") return [z, y, -x];
  if (axis === "y") return [x, z, -y];
  return [x, y, z];
}

function wheelPlace(n: CNode, port: string | undefined, e: Env): End | null {
  const r = Math.max(0.05, num(n.p.r, e, 1));
  const a = num(n.p.angle, e, 0);
  const ax = n.raw.axis as string | undefined;
  const v = (x: number, y: number, z = 0) => axisVec(ax, x, y, z);
  switch (port) {
    case undefined:
    case "center": return { at: [0, 0, 0] };
    case "top": return { at: v(0, r), out: v(0, 1) };
    case "bottom": return { at: v(0, -r), out: v(0, -1) };
    case "left": return { at: v(-r, 0), out: v(-1, 0) };
    case "right": return { at: v(r, 0), out: v(1, 0) };
    case "rim": return { at: v(r * Math.cos(a), r * Math.sin(a)), out: v(Math.cos(a), Math.sin(a)) };
    case "mark": return { at: v(0.78 * r * Math.cos(a), 0.78 * r * Math.sin(a)), out: v(Math.cos(a), Math.sin(a)) };
    default: return null;
  }
}

function drawWheel(n: CNode, kit: Draw): void {
  const { e, theme, alpha, flat, sides } = kit;
  if (alpha < 0.004) return;
  const r = Math.max(0.05, num(n.p.r, e, 1));
  const kind: WheelKind = (n.raw.kind as WheelKind | undefined) ?? "spokes";
  const angle = num(n.p.angle, e, 0);
  const thick = Math.max(0.02, num(n.p.thick, e, r * 0.16));
  const count = clamp(Math.round(num(n.p.count, e, kind === "gear" ? 12 : kind === "blades" ? 8 : 6)), 1, 48);
  const hub = clamp(num(n.p.hub, e, r * (kind === "blades" ? 0.24 : kind === "gear" ? 0.2 : 0.18)), 0, r * 0.65);
  const inner = clamp(num(n.p.inner, e, r * (kind === "tyre" ? 0.62 : 0.82)), hub, r * 0.94);
  const mark = n.raw.mark !== undefined ? Boolean(n.raw.mark) : kind === "disc";

  const base = axisBase(kit.m, n.raw.axis as string | undefined, BASE);
  const seg = sides(32, 72), few = sides(20, 48);
  const named = n.raw.material as MaterialName | undefined;
  const tone = kit.tone ?? (n.raw.tone as Tone | undefined);
  const stuff: MaterialName = named ?? (kind === "tyre" ? "rubber" : kind === "gear" ? "steel" : "graphite");
  const free = !named && (!!tone || !!kit.shade);
  const look: Surface = finishOf(n.raw.finish) ?? (free ? painted : materials[stuff]);
  const color: RGB = kit.shade ?? (free ? theme.tones[tone ?? "ink"] : metal(kit, stuff));
  const alum = metal(kit, "aluminium");
  const accent = theme.tones.accent;
  const step = (Math.PI * 2) / count;

  if (kind === "spokes" || kind === "tyre") {
    piece(kit, ring(inner / r, seg), base, 0, 0, 0, r, r, thick, look, color, alpha, angle);
    if (kind === "tyre") piece(kit, ring(Math.max(hub, inner * 0.8) / inner, seg), base, 0, 0, 0, inner, inner, thick * 0.85, materials.aluminium, alum, alpha, angle);
    // A spoke starts inside the hub and ends inside the rim, so no gap shows from any side
    const from = hub * 0.45, to = inner + (r - inner) * 0.35;
    const wide = Math.max(0.025, r * 0.055);
    for (let k = 0; k < count; k++) {
      const a = angle + k * step, own = mark && k === 0;
      piece(kit, G.box(), base, ((from + to) / 2) * Math.cos(a), ((from + to) / 2) * Math.sin(a), 0, to - from, own ? wide * 1.35 : wide, thick * 0.65, own ? painted : materials.steel, own ? accent : kind === "tyre" ? alum : theme.tones.muted, alpha, a, 0.003);
    }
    if (hub > 0.01) piece(kit, disc(few), base, 0, 0, 0, hub, hub, thick * 1.15, materials.steel, alum);
  } else if (kind === "blades") {
    // Few blades are wide, many are narrow, and they never touch
    const wide = Math.min(r, r * step * 0.95);
    for (let k = 0; k < count; k++) piece(kit, blade(), base, 0, 0, 0, r, wide, thick * 0.7, mark && k === 0 ? painted : look, mark && k === 0 ? accent : color, alpha, angle + k * step);
    if (hub > 0.01) piece(kit, disc(few), base, 0, 0, 0, hub, hub, thick * 1.25, materials.steel, alum);
  } else {
    if (kind === "gear") piece(kit, unitGearGeo(count, hub / r), base, 0, 0, 0, r, r, thick, look, color, alpha, angle);
    else {
      piece(kit, disc(seg), base, 0, 0, 0, r, r, thick, look, color, alpha, angle);
      if (hub > 0.01) piece(kit, disc(few), base, 0, 0, 0, hub * 0.65, hub * 0.65, thick * 1.16, materials.steel, alum);
    }
    if (mark) {
      const at = r * (kind === "gear" ? 0.6 : 0.66), dot = Math.max(0.03, r * (kind === "gear" ? 0.09 : 0.14));
      piece(kit, disc(24), base, at * Math.cos(angle), at * Math.sin(angle), thick * 0.52, dot, dot, thick * 0.14, painted, accent);
    }
  }

  // A thin line round a dark wheel, so that it keeps its edge on a dark page
  if (flat > 0.5 && kind !== "blades" && kind !== "gear") {
    PTS.length = 0;
    const ax = n.raw.axis as string | undefined;
    for (let k = 0; k <= 64; k++) {
      const [x, y, z] = [r * Math.cos((k / 32) * Math.PI), r * Math.sin((k / 32) * Math.PI), thick * 0.6];
      if (ax === "x") PTS.push(z, y, -x);
      else if (ax === "y") PTS.push(x, z, -y);
      else PTS.push(x, y, z);
    }
    kit.stroke(PTS, alpha * 0.45, 1.5, "ink");
  }
  kit.words(axisVec(n.raw.axis as string | undefined, 0, -r - 0.14 * Math.max(0.8, r), 0), "bottom");
}

// ------------------------------------------------------------------ the vocabulary

const LAYER_FIELDS: Fields = {
  count: req(expr("Number of stacked layers, 1 to 64")),
  height: req(expr("Share of the bucket height for layer i (0 to count - 1)")),
  color: expr("Colour value for layer i, mapped through the node's `map` and `range`"),
};

const CRANK_FIELDS: Fields = {
  r: req(expr("Crank arm radius in scene units")),
  rod: expr("Connecting rod length in scene units, 2.8*r by default"),
  angle: expr("Crank angle in radians, 0 where the gas is smallest. A wheel at the port `crank` turns with it with the angle A - pi/2 when `dir` is up, and pi/2 - A when it is down"),
  clearance: expr("Gas height at top dead centre in scene units, optional"),
};

export const basics: Vocab = {
  name: "Everyday parts",
  turns: ["particles"],
  types: {
    bucket: {
      doc: "An open container that fills from the bottom, with optional stacked layers, surface wave, target mark and side spout. Ports: top, bottom, left, right, surface, mark, spout.",
      locals: ["i", "px"],
      sign: "area",
      tone: "cold",
      start: { size: [1.4, 1.6], level: 0.65, tone: "cold" },
      words: "cup beaker tank container vessel reservoir basin fill liquid",
      fields: {
        size: vec("Width, height, and optional depth. [2, 2.4] by default"),
        shape: one(["rect", "round"], "rect by default"),
        level: expr("How full it is, 0 to 1. 0.5 by default. `layers` take its place"),
        layers: obj(LAYER_FIELDS, "Stacked layers from the bottom up, using local variable i"),
        wave: expr("How much higher the surface stands at px, 0 to 1 across, in scene units: \"0.03*sin(8*px - 4*t)\""),
        mark: expr("Target level from 0 to 1, drawn as a dashed line"),
        markLabel: text("Words beside the target mark"),
        spout: one(["left", "right"], "Side overflow or drain spout"),
        spoutAt: expr("Height of the spout as a share from 0 to 1, 0.85 by default"),
        wall: expr("Wall line width in 2D, 3.2 by default"),
        side: side("Where the label stands"),
        ...PAINT,
      },
    },
    wheel: {
      doc: "A turning wheel, flywheel, turbine impeller, gear, disc or tyre whose spin is easy to read from its spokes, blades, teeth or mark. Ports: center, top, bottom, left, right, rim, mark.",
      start: { r: 0.7, kind: "spokes", count: 6, mark: true },
      words: "flywheel gear rotor impeller fan pulley tyre disc spin",
      fields: {
        r: req(expr("Outer radius")),
        inner: expr("Inner radius of the rim, optional"),
        thick: expr("Thickness along the axis, 0.16*r by default"),
        kind: one(WHEEL_KINDS, "spokes, blades, gear, disc or tyre. spokes by default"),
        count: expr("Number of spokes, blades or teeth"),
        angle: expr("Turn in radians, counter-clockwise"),
        axis: one(["x", "y", "z"], "Rotation axis, z by default"),
        hub: expr("Central hub radius, optional"),
        mark: f("bool", "Highlights one spoke, blade or rim spot in accent colour"),
        side: side("Where the label stands"),
        ...PAINT,
      },
    },
    particles,
    piston: {
      doc: "A cylinder, moving piston head, coloured gas chamber, straight rod or slider-crank linkage, and optional intake/exhaust valves. Ports: head, open, face, gas, rod, crank (the shaft), pin (the end of the crank arm), left, right, inlet, exhaust.",
      sign: "area",
      tone: "hot",
      start: { size: [1.4, 2.2], volume: 0.55, rod: 1.0, tone: "hot" },
      words: "cylinder engine compressor syringe gas stroke crank valve",
      fields: {
        size: vec("Inner bore width, cylinder height, and optional depth. [1.6, 2.6] by default"),
        shape: one(["rect", "round"], "rect by default"),
        dir: one(PISTON_DIRS, "Direction the piston opens and rod extends: up (default), down, right, or left"),
        volume: expr("How far the piston stands from the closed head, 0 to 1. 0.55 by default. A `crank` moves it instead"),
        rod: expr("Length of a straight piston rod extending past the piston"),
        crank: obj(CRANK_FIELDS, "Optional slider-crank linkage driven by crank angle"),
        valves: vec("Optional [intake, exhaust] valve openings from 0 (closed) to 1 (open)"),
        gasOpacity: expr("Opacity of the gas fill, 0.92 in 2D / 0.78 in 3D by default"),
        wall: expr("Cylinder wall thickness in scene units"),
        side: side("Where the label stands"),
        ...PAINT,
      },
    },
    jet,
    bars,
    bulb,
    person,
    vehicle,
  },
  compile(n, c) {
    if (n.type === "bucket" && n.raw.markLabel !== undefined) n.p.markLabel = c.say(n.raw.markLabel as Text, `${c.path}.markLabel`);
    if (n.type === "particles") compileParticles(n, c);
    if (n.type === "jet") c.deps.add(c.program.t);
    if (n.type === "bars") compileBars(n, c);
  },
  ports: (n) => PORTS[n.type]?.(n),
  place: (n, port, e) => PLACES[n.type]?.(n, port, e),
  draw: (n, kit) => DRAWS[n.type](n, kit),
  legend: (n) => (n.type === "bars" ? barsLegend(n) : []),
};

const PORTS: Record<string, (n: CNode) => readonly string[]> = { bucket: () => BUCKET_PORTS, wheel: () => WHEEL_PORTS, piston: () => PISTON_PORTS, jet: () => JET_PORTS, bars: barsPorts, bulb: () => BULB_PORTS, person: () => PERSON_PORTS, vehicle: () => VEHICLE_PORTS };
const PLACES: Record<string, (n: CNode, port: string | undefined, e: Env) => End | null> = { bucket: bucketPlace, wheel: wheelPlace, piston: pistonPlace, jet: jetPlace, bars: barsPlace, bulb: bulbPlace, person: personPlace, vehicle: vehiclePlace };
const DRAWS: Record<string, (n: CNode, kit: Draw) => void> = { bucket: drawBucket, wheel: drawWheel, piston: drawPiston, particles: drawParticles, jet: drawJet, bars: drawBars, bulb: drawBulb, person: drawPerson, vehicle: drawVehicle };
