/** What flows: many particles in one node, and a stream of liquid that falls under its weight. */
import { axisBase, BASE, metal, num, piece, ring, trace } from "./brush.ts";
import { rand, type Env, type Fn } from "./expr.ts";
import { expr, f, one, PAINT, place, req, side, vec } from "./form.ts";
import * as G from "./geo.ts";
import { colorAt, finishOf, materials, onDark, painted, type MapName, type MaterialName, type RGB, type Surface, type Tone } from "./look.ts";
import { clamp, type M4, type V3 } from "./math.ts";
import type { CNode, Draw, End, Maker, NodeType } from "./vocab.ts";

const RGB_SCRATCH: RGB = [0, 0, 0];

// ------------------------------------------------------------------ particles

const PARTICLE_KINDS = ["stream", "rise", "gas", "radial"] as const;
type ParticleKind = (typeof PARTICLE_KINDS)[number];
const MAX_PARTICLES = 1200;
const CDF_N = 128;

type ParticleBuf = {
  cap: number;
  seed: number;
  /** Four seeded uniform random numbers per particle: [r0, r1, r2, r3] in [0, 1). */
  rnd: Float64Array;
  /** Reused instanced mesh buffers (zero per-frame allocations). */
  m: Float32Array;
  c: Float32Array;
  b: Float32Array;
  /** Cached cumulative travel-time table when speed varies along px. */
  cdf?: Float64Array;
};

function ensureParticleBuf(home: object, count: number, seed: number): ParticleBuf {
  const buf = home as ParticleBuf;
  if (buf.cap !== undefined && buf.cap >= count && buf.seed === seed) return buf;
  const cap = Math.max(count, buf.cap ?? 0);
  if (!buf.rnd || buf.rnd.length < cap * 4 || buf.seed !== seed) {
    const rnd = buf.rnd && buf.rnd.length >= cap * 4 ? buf.rnd : new Float64Array(cap * 4);
    const s = seed * 97.31;
    for (let i = 0; i < cap; i++) {
      const k = i * 4;
      rnd[k] = rand(i + s, 1);
      rnd[k + 1] = rand(i + s, 2);
      rnd[k + 2] = rand(i + s, 3);
      rnd[k + 3] = rand(i + s, 4);
    }
    buf.rnd = rnd;
    buf.seed = seed;
  }
  if (!buf.m || buf.m.length < cap * 16) {
    buf.m = new Float32Array(cap * 16);
    buf.c = new Float32Array(cap * 4);
    buf.b = new Float32Array(cap);
  }
  buf.cap = cap;
  return buf;
}

/** Triangle bounce 0 -> 1 -> 0 over period 2, inline for hot particle loop. */
const tri01 = (x: number): number => 1 - Math.abs(x - 2 * Math.floor(x * 0.5) - 1);

/** Writes m * translate(x,y,z) * scale(s,s,s) directly into Float32Array `out` at offset `o`. */
function writeInst(out: Float32Array, o: number, m: M4, x: number, y: number, z: number, s: number): void {
  out[o]      = m[0] * s;  out[o + 1]  = m[1] * s;  out[o + 2]  = m[2] * s;  out[o + 3]  = 0;
  out[o + 4]  = m[4] * s;  out[o + 5]  = m[5] * s;  out[o + 6]  = m[6] * s;  out[o + 7]  = 0;
  out[o + 8]  = m[8] * s;  out[o + 9]  = m[9] * s;  out[o + 10] = m[10] * s; out[o + 11] = 0;
  out[o + 12] = m[0] * x + m[4] * y + m[8] * z + m[12];
  out[o + 13] = m[1] * x + m[5] * y + m[9] * z + m[13];
  out[o + 14] = m[2] * x + m[6] * y + m[10] * z + m[14];
  out[o + 15] = 1;
}

export function drawParticles(n: CNode, kit: Draw): void {
  const { e, m, theme, alpha, sides, out } = kit;
  if (alpha < 0.004) return;
  const kind: ParticleKind = (n.raw.kind as ParticleKind | undefined) ?? "stream";
  const count = Math.max(0, Math.min(MAX_PARTICLES, Math.round(num(n.p.count, e, 60))));
  if (!count) return;
  const seed = (n.raw.seed as number | undefined) ?? 1;
  const buf = ensureParticleBuf(kit.home(), count, seed);
  const { rnd, m: mOut, c: cOut, b: bOut } = buf;

  const t = e[kit.sim.p.t];
  const hasMoved = !!n.p.moved;
  const movedVal = hasMoved ? num(n.p.moved, e, 0) : 0;
  const speedFn = n.p.speed as Fn | undefined;
  const speedPerP = !!n.p.speedPerP;
  const speedHasPx = !!n.p.speedHasPx;
  const rFn = n.p.r as Fn | undefined;
  const rPerP = !!n.p.rPerP;
  const colFn = n.p.color as Fn | undefined;
  const colPerP = !!n.p.colPerP;
  const toneFn = n.tone;
  const tonePerP = !!n.p.tonePerP;

  const iSlot = n.scope.slots.get("i")!;
  const uSlot = n.scope.slots.get("u")!;
  const pxSlot = n.scope.slots.get("px")!;
  const pySlot = n.scope.slots.get("py")!;

  const baseR = !rPerP ? Math.max(0.004, num(rFn, e, 0.05)) : 0.05;
  const baseSpeed = !speedPerP ? num(speedFn, e, 1) : 1;
  const spread = num(n.p.spread, e, 0);
  const grow = num(n.p.grow, e, 0);
  const gravity = num(n.p.gravity, e, 0);
  const fade = !!n.raw.fade;

  const matName = n.raw.material as MaterialName | undefined;
  const staticTone: Tone = kit.tone ?? (n.raw.tone as Tone | undefined) ?? "cold";
  const mat = matName ? materials[matName] : undefined;
  const finish = n.raw.finish ? finishOf(n.raw.finish) : undefined;
  const look: Surface = finish ?? (mat && !colFn && !toneFn ? mat : painted);
  const mapName = (n.raw.map as MapName | undefined) ?? "thermal";
  const rng = n.p.range as Fn[] | undefined;
  const rLo = rng ? num(rng[0], e, 0) : 0;
  const rHi = rng ? num(rng[1], e, 1) : 1;
  const rInvSpan = 1 / (rHi - rLo || 1);

  let baseC0: number, baseC1: number, baseC2: number;
  if (colFn && !colPerP) {
    colorAt(mapName, (num(colFn, e, 0) - rLo) * rInvSpan, RGB_SCRATCH, 0);
    baseC0 = RGB_SCRATCH[0]; baseC1 = RGB_SCRATCH[1]; baseC2 = RGB_SCRATCH[2];
  } else if (mat && !toneFn && !n.raw.tone) {
    const mc = theme.dark ? onDark(mat.color) : mat.color;
    baseC0 = mc[0]; baseC1 = mc[1]; baseC2 = mc[2];
  } else {
    const tc = theme.tones[staticTone];
    baseC0 = tc[0]; baseC1 = tc[1]; baseC2 = tc[2];
  }

  // Geometry endpoints / box dimensions
  const fromF = n.p.from as Fn[] | undefined;
  const toF = n.p.to as Fn[] | undefined;
  const sizeF = n.p.size as Fn[] | undefined;
  let fx = 0, fy = 0, fz = 0, tx = 0, ty = 0, tz = 0;
  let dx = 1, dy = 0, dz = 0, L = 1;
  let nx = 0, ny = 1, nz = 0, bx = 0, by = 0, bz = 1;
  let width = Math.max(0, num(n.p.width, e, kind === "radial" ? 2.4 : 0.8));
  let boxW = 2, boxH = 2, boxD = 0;

  if (sizeF) {
    boxW = Math.max(0.05, num(sizeF[0], e, 2));
    boxH = Math.max(0.05, num(sizeF[1], e, 2));
    boxD = n.raw.size && (n.raw.size as unknown[]).length >= 3 ? Math.max(0, num(sizeF[2], e, 0)) : 0;
  }
  if (fromF) {
    fx = num(fromF[0], e, 0); fy = num(fromF[1], e, 0); fz = num(fromF[2], e, 0);
  } else if (kind === "stream") {
    fx = -boxW * 0.5; fy = 0; fz = 0;
  } else if (kind === "rise") {
    fx = 0; fy = -boxH * 0.5; fz = 0;
  }
  if (toF) {
    tx = num(toF[0], e, 0); ty = num(toF[1], e, 0); tz = num(toF[2], e, 0);
  } else if (kind === "stream") {
    tx = boxW * 0.5; ty = 0; tz = 0;
  } else if (kind === "rise") {
    tx = 0; ty = boxH * 0.5; tz = 0;
  }
  if (kind === "stream" || kind === "rise") {
    dx = tx - fx; dy = ty - fy; dz = tz - fz;
    L = Math.hypot(dx, dy, dz);
    if (L < 1e-6) { dx = kind === "rise" ? 0 : 1; dy = kind === "rise" ? 1 : 0; dz = 0; L = 1; }
    const ux = dx / L, uy = dy / L, uz = dz / L;
    // Perpendicular basis (nx,ny,nz) in xy-plane when possible, plus depth (bx,by,bz)
    if (Math.abs(uz) > 0.99) {
      nx = 1; ny = 0; nz = 0;
    } else {
      const nl = Math.hypot(uy, ux) || 1;
      nx = -uy / nl; ny = ux / nl; nz = 0;
    }
    bx = uy * nz - uz * ny;
    by = uz * nx - ux * nz;
    bz = ux * ny - uy * nx;
    if (sizeF && !n.p.width) width = kind === "rise" ? boxW : boxH;
  }

  // If speed varies along px in stream/rise, build cumulative transit-time CDF (128 cells, zero alloc)
  let cdf: Float64Array | undefined;
  let totalT = 1;
  let cdfSgn = 1;
  if (speedHasPx && speedFn && (kind === "stream" || kind === "rise")) {
    cdf = buf.cdf ?? (buf.cdf = new Float64Array(CDF_N + 1));
    cdf[0] = 0;
    e[pySlot] = 0;
    for (let k = 0; k < CDF_N; k++) {
      e[pxSlot] = (k + 0.5) / CDF_N;
      const sv = num(speedFn, e, 1);
      if (k === (CDF_N >> 1)) cdfSgn = sv < 0 ? -1 : 1;
      cdf[k + 1] = cdf[k] + 1 / Math.max(1e-4, Math.abs(sv));
    }
    totalT = cdf[CDF_N] || 1;
  }

  let drawn = 0;
  const invL = 1 / L;
  const invCount = 1 / count;

  for (let i = 0; i < count; i++) {
    const rk = i * 4;
    const r0 = rnd[rk];
    const r1 = rnd[rk + 1];
    const r2 = rnd[rk + 2];
    const r3 = rnd[rk + 3];

    let x = 0, y = 0, z = 0;
    let u = 0, px = 0, py = 0;

    if (kind === "stream" || kind === "rise") {
      py = r1 - 0.5;
      const pz = boxD > 0 ? (r2 - 0.5) * boxD : 0;
      let phase: number;
      if (hasMoved) {
        phase = movedVal * invL + (i + 0.5) * invCount;
      } else if (speedHasPx && cdf) {
        const rawP = r0 + (t * cdfSgn) / (totalT * L / CDF_N);
        phase = rawP - Math.floor(rawP);
      } else {
        let v = baseSpeed;
        if (speedPerP && speedFn) {
          e[iSlot] = i; e[uSlot] = r0; e[pxSlot] = r0; e[pySlot] = py;
          v = num(speedFn, e, 1);
        }
        const jitter = kind === "rise" ? 0.75 + 0.5 * r3 : 1;
        phase = r0 + v * jitter * t * invL;
      }
      u = phase - Math.floor(phase);
      if (cdf) {
        // Binary search CDF for exact position matching variable speed v(px)
        const target = u * totalT;
        let lo = 0, hi = CDF_N;
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (cdf[mid] <= target) lo = mid;
          else hi = mid;
        }
        const denom = cdf[lo + 1] - cdf[lo] || 1;
        px = (lo + (target - cdf[lo]) / denom) / CDF_N;
      } else {
        px = u;
      }
      const wNow = width + spread * u;
      const lat = py * wNow;
      x = fx + dx * px + nx * lat + bx * pz;
      y = fy + dy * px + ny * lat + by * pz - gravity * px * px;
      z = fz + dz * px + nz * lat + bz * pz;
    } else if (kind === "gas") {
      const drive = hasMoved ? movedVal : baseSpeed * t;
      const sx = (0.65 + 0.7 * r2) * (r3 < 0.5 ? 1 : -1);
      const sy = (0.65 + 0.7 * r3) * (r2 < 0.5 ? 1 : -1);
      const bx0 = tri01(2 * r0 + drive * sx / Math.max(0.1, boxW));
      const by0 = tri01(2 * r1 + drive * sy / Math.max(0.1, boxH));
      px = bx0; py = by0 - 0.5; u = bx0;
      const padR = baseR * 1.1;
      x = fx + (bx0 - 0.5) * Math.max(0, boxW - 2 * padR);
      y = fy + (by0 - 0.5) * Math.max(0, boxH - 2 * padR);
      z = fz + (boxD > 0 ? (tri01(2 * r2 + drive * 0.5 / Math.max(0.1, boxD)) - 0.5) * Math.max(0, boxD - 2 * padR) : 0);
    } else {
      // radial
      const drive = hasMoved ? movedVal : baseSpeed * t;
      const phase = r0 + drive * (0.75 + 0.5 * r3) / Math.max(0.1, width);
      u = phase - Math.floor(phase);
      px = u; py = r1 - 0.5;
      const ang = r1 * Math.PI * 2;
      const rad = u * width;
      x = fx + rad * Math.cos(ang);
      y = fy + rad * Math.sin(ang);
      z = fz + (boxD > 0 ? (r2 - 0.5) * boxD * u : 0);
    }

    let rad = baseR;
    if (rPerP && rFn) {
      e[iSlot] = i; e[uSlot] = u; e[pxSlot] = px; e[pySlot] = py;
      rad = num(rFn, e, 0.05);
    }
    if (grow !== 0) rad *= Math.max(0.05, 1 + grow * u);
    if (!(rad > 1e-4)) continue;

    let a = alpha;
    if (fade) {
      const fIn = u < 0.08 ? u / 0.08 : 1;
      const fOut = u > 0.75 ? (1 - u) / 0.25 : 1;
      a *= fIn < fOut ? fIn : fOut;
    }
    if (a < 0.01) continue;

    let c0 = baseC0, c1 = baseC1, c2 = baseC2;
    if (colPerP && colFn) {
      e[iSlot] = i; e[uSlot] = u; e[pxSlot] = px; e[pySlot] = py;
      colorAt(mapName, (num(colFn, e, 0) - rLo) * rInvSpan, RGB_SCRATCH, 0);
      c0 = RGB_SCRATCH[0]; c1 = RGB_SCRATCH[1]; c2 = RGB_SCRATCH[2];
    } else if (tonePerP && toneFn) {
      e[iSlot] = i; e[uSlot] = u; e[pxSlot] = px; e[pySlot] = py;
      const tc = theme.tones[toneFn(e)];
      c0 = tc[0]; c1 = tc[1]; c2 = tc[2];
    }

    const dia = rad * 2;
    writeInst(mOut, drawn * 16, m, x, y, z, dia);
    const ck = drawn * 4;
    cOut[ck] = c0; cOut[ck + 1] = c1; cOut[ck + 2] = c2; cOut[ck + 3] = a;
    bOut[drawn] = 0;
    drawn++;
  }

  if (drawn > 0) {
    const seg = count > 250 ? sides(5, 7) : sides(7, 10);
    out.push({ t: "mesh", node: n.id, geo: G.ball(seg), n: drawn, m: mOut, c: cOut, b: bOut, look, glass: alpha < 0.99 || fade });
  }
  if (n.label) {
    const topOff = kind === "stream" ? (width + spread * 0.5) * 0.5 + 0.2 : kind === "rise" ? 0.2 : kind === "gas" ? boxH * 0.5 + 0.2 : width + 0.2;
    const lbl: V3 = kind === "stream"
      ? [(fx + tx) * 0.5, Math.max(fy, ty) + topOff, (fz + tz) * 0.5]
      : kind === "rise"
      ? [tx, Math.max(fy, ty) + topOff, tz]
      : [fx, fy + topOff, fz];
    kit.words(lbl, "top");
  }
}

export function compileParticles(n: CNode, c: Maker): void {
  if (n.raw.moved === undefined) c.deps.add(c.program.t);
  const own = new Set(["i", "u", "px", "py"].map((k) => n.scope.slots.get(k)!));
  const uses = (src: unknown) => src !== undefined && c.slots(src).some((s) => own.has(s));
  n.p.speedPerP = uses(n.raw.speed);
  n.p.speedHasPx = n.raw.speed !== undefined && c.slots(n.raw.speed).includes(n.scope.slots.get("px")!);
  n.p.rPerP = uses(n.raw.r);
  n.p.colPerP = uses(n.raw.color);
  n.p.tonePerP = !!n.tone && uses(n.raw.tone);
}

export const particles: NodeType = {
  doc: "Many small things that move, in one node: specks in a flow, bubbles, drops, gas, smoke. `speed`, `r`, `color` and `tone` may use i, u (0 to 1 on the way), px (0 to 1 along) and py (-0.5 to 0.5 across).",
  locals: ["i", "u", "px", "py"],
  sign: "dot",
  tone: "cold",
  start: { kind: "stream", from: [-1.4, 0, 0], to: [1.4, 0, 0], width: 0.7, count: 80, r: 0.045, speed: 1.4, tone: "cold" },
  words: "dots specks bubbles drops spray gas cloud smoke puff flow drift",
  fields: {
    kind: one(PARTICLE_KINDS, "stream: along a channel. rise: bubbles that rise, or drops that fall. gas: they bounce inside a box. radial: outwards from one place. stream by default"),
    count: expr("How many, 60 by default, up to 1200"),
    from: place("Where they start, or the middle of a gas or a burst"),
    to: place("Where they go"),
    width: expr("Width of the stream, 0.8 by default, or how far a burst reaches"),
    size: vec("[width, height] or [width, height, depth] of the box of a gas"),
    r: expr("Radius of each, 0.05 by default"),
    speed: expr("In scene units for each unit of time, 1 by default. With py it changes across the stream, with px along it"),
    moved: expr("How far they have gone so far. Use it instead of `speed` when the speed changes in time, or they jump"),
    spread: expr("How much wider the stream is at its end, 0 by default"),
    grow: expr("How much larger each one is at the end: r*(1 + grow*u)"),
    gravity: expr("How far the way has bent down at its end, 0 by default"),
    fade: f("bool", "They fade in and out at the ends"),
    seed: f("number", "Another number gives other places, 1 by default"),
    side: side("Where the label stands"),
    ...PAINT,
  },
};

// ------------------------------------------------------------------ jet

export const JET_PORTS = ["from", "land", "mid"] as const;
const [STEPS, ROUND] = [32, 10];
const COS = Float64Array.from({ length: ROUND }, (_, j) => Math.cos((j / ROUND) * Math.PI * 2));
const SIN = Float64Array.from({ length: ROUND }, (_, j) => Math.sin((j / ROUND) * Math.PI * 2));

/** The flight of the jet that is looked at now: start, speed there, gravity, radius, and how long it falls. */
const J = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 9.81, r: 0.08, T: 0 };
function flight(n: CNode, e: Env): typeof J {
  const from = n.p.from as Fn[], to = n.p.to as Fn[] | undefined;
  J.x = num(from[0], e, 0);
  J.y = num(from[1], e, 0);
  J.z = num(from[2], e, 0);
  J.vy = num(n.p.vy, e, 0);
  J.g = Math.max(1e-3, num(n.p.g, e, 9.81));
  J.r = Math.max(0, num(n.p.r, e, 0.08));
  // A port works out all three when it is asked for the first, so they are read in that order
  const [tx, ty, tz] = to ? [num(to[0], e, J.x), num(to[1], e, J.y - 2), num(to[2], e, J.z)] : [0, num(n.p.floor, e, J.y - 2), 0];
  const drop = J.y - ty;
  const under = J.vy * J.vy + 2 * J.g * drop;
  J.T = under > 0 ? Math.max(0, (J.vy + Math.sqrt(under)) / J.g) : 0;
  J.vx = num(n.p.vx, e, 0);
  J.vz = 0;
  if (to && !n.p.vx && J.T > 1e-5) {
    J.vx = (tx - J.x) / J.T;
    J.vz = (tz - J.z) / J.T;
  }
  return J;
}
/** The radius after a while: the same flow goes through each cross-section, so a faster jet is thinner. */
function radius(k: typeof J, s: number): number {
  // What leaves with no speed at all is as slow as a rim lets it be
  const v0 = Math.max(Math.hypot(k.vx, k.vy, k.vz), Math.sqrt(k.g * k.r));
  return k.r * Math.min(1, Math.sqrt(v0 / Math.max(v0, Math.hypot(k.vx, k.vy - k.g * s, k.vz))));
}
const jetAt = (k: typeof J, s: number): V3 => [k.x + k.vx * s, k.y + k.vy * s - (k.g * s * s) / 2, k.z + k.vz * s];

export function jetPlace(n: CNode, port: string | undefined, e: Env): End | null {
  const k = flight(n, e);
  if (port === undefined || port === "from") return { at: jetAt(k, 0) };
  if (port === "land") return { at: jetAt(k, k.T), out: [0, 1, 0] };
  return port === "mid" ? { at: jetAt(k, k.T / 2) } : null;
}

type Skin = { a: G.Geo; b: G.Geo; turn: boolean };
let index: Uint32Array | undefined;
let faces: number[][][] = [];
/** The skin of a jet. Its buffers stay, and two shapes that share them tell the painter that they are new. */
function skinOf(home: Partial<Skin>): Skin {
  if (home.a) return home as Skin;
  if (!index) {
    const b = new G.Builder();
    for (let k = 0; k < STEPS; k++) for (let j = 0; j < ROUND; j++) {
      const [p, q] = [k * ROUND + j, k * ROUND + ((j + 1) % ROUND)];
      b.quad(p, q, q + ROUND, p + ROUND, true);
    }
    const [first, end] = [(STEPS + 1) * ROUND, STEPS * ROUND];
    for (let j = 0; j < ROUND; j++) {
      b.tri(first, (j + 1) % ROUND, j);
      b.tri(first + 1, end + j, end + ((j + 1) % ROUND));
    }
    index = Uint32Array.from(b.i);
    faces = b.faces;
  }
  const size = ((STEPS + 1) * ROUND + 2) * 3;
  const one: G.Geo = { c: new Float32Array(size), n: new Float32Array(size), i: index, inset: 0, solid: true, r: 1, faces, home };
  home.a = one;
  home.b = { ...one };
  home.turn = false;
  return home as Skin;
}

export function drawJet(n: CNode, kit: Draw): void {
  const { e, theme, alpha, flat } = kit;
  const k = flight(n, e);
  if (alpha < 0.004 || !(k.T > 1e-4) || !(k.r > 1e-4)) return;
  const skin = skinOf(kit.home());
  const { c, n: out } = skin.a;
  const t = e[kit.sim.p.t];
  // Waves run down with the liquid. The time between two of them is a power of two, so it rarely changes
  const beat = 2 ** Math.round(Math.log2(k.T / 3));
  // A short and thick jet has no room for waves, and would only look torn
  const wavy = 0.07 * clamp((Math.hypot(k.vx * k.T, k.vy * k.T - (k.g * k.T * k.T) / 2, k.vz * k.T) / k.r - 6) / 12, 0, 1);
  const low = k.y + k.vy * k.T - (k.g * k.T * k.T) / 2;
  let far = 0;
  for (let q = 0; q <= STEPS; q++) {
    const s = (q / STEPS) * k.T;
    const [x, y, z] = [k.x + k.vx * s, k.y + k.vy * s - (k.g * s * s) / 2, k.z + k.vz * s];
    const vy = k.vy - k.g * s;
    const v = Math.hypot(k.vx, vy, k.vz) || 1;
    const [ux, uy, uz] = [k.vx / v, vy / v || (k.vx || k.vz ? 0 : -1), k.vz / v];
    // Across the jet: one way in the plane of the scene, one way out of it
    const flatly = Math.hypot(ux, uy);
    const [ax, ay] = flatly > 1e-5 ? [-uy / flatly, ux / flatly] : [1, 0];
    const [bx, by, bz] = [-uz * ay, uz * ax, ux * ay - uy * ax];
    const grow = Math.min(1, q / 5);
    const r = radius(k, s) * (1 + wavy * grow * Math.sin(((s - t) / beat) * Math.PI * 2));
    far = Math.max(far, Math.hypot(x, y, z) + r);
    for (let j = 0, o = q * ROUND * 3; j < ROUND; j++, o += 3) {
      const nx = ax * COS[j] + bx * SIN[j], ny = ay * COS[j] + by * SIN[j], nz = bz * SIN[j];
      const px = x + r * nx, py = y + r * ny, pz = z + r * nz;
      // It is cut by the surface it lands on: what would reach below slides back along the jet
      const back = uy < -0.15 && (q === STEPS || (py < low && q > STEPS / 2)) ? (low - py) / uy : 0;
      c[o] = px + ux * back;
      c[o + 1] = py + uy * back;
      c[o + 2] = pz + uz * back;
      out[o] = nx;
      out[o + 1] = ny;
      out[o + 2] = nz;
    }
    // The middle of both ends
    if (q === 0 || q === STEPS) {
      const o = ((STEPS + 1) * ROUND + (q ? 1 : 0)) * 3, w = q ? 1 : -1;
      c[o] = x; c[o + 1] = y; c[o + 2] = z;
      const cut = q > 0 && uy < -0.15;
      out[o] = cut ? 0 : ux * w; out[o + 1] = cut ? -1 : uy * w; out[o + 2] = cut ? 0 : uz * w;
    }
  }
  skin.turn = !skin.turn;
  const geo = skin.turn ? skin.b : skin.a;
  geo.r = far;

  const mat = n.raw.material as MaterialName | undefined;
  const look: Surface = finishOf(n.raw.finish) ?? (flat > 0.5 ? painted : mat ? materials[mat] : { rough: 0.18, metal: 0, glow: 0.1 });
  const color: RGB = kit.shade ?? (mat && !n.raw.tone ? metal(kit, mat) : theme.tones[kit.tone ?? (n.raw.tone as Tone | undefined) ?? "cold"]);
  kit.put(geo, kit.m, alpha, 0, look, color);

  if (n.raw.splash !== false) {
    const [x, y, z] = jetAt(k, k.T);
    const r = radius(k, k.T);
    const wide = r * 3 + 0.05;
    const age = t / beat - Math.floor(t / beat);
    if (flat > 0.5) trace(kit, [x - wide, y, x + wide, y], z + r + 0.02, alpha * 0.9, 2.4, "cold", false, color);
    else {
      const base = axisBase(kit.m, "y", BASE);
      for (let q = 0; q < 2; q++) {
        const s = (age + q) / 2, w = wide * (0.5 + s);
        piece(kit, ring(0.8, 28), base, x, -z, y + 0.012, w, w, 0.02, painted, color, alpha * 0.8 * (1 - s));
      }
    }
    // Drops that jump up where it lands
    for (let q = 0; q < 6; q++) {
      const s = age + q / 6 - Math.floor(age + q / 6);
      const a = q * 2.4;
      const w = wide * (0.35 + 0.9 * s);
      const d = 2 * r * 0.6 * (1 - 0.5 * s);
      piece(kit, G.ball(kit.sides(8, 12)), kit.m, x + (flat > 0.5 ? (q % 2 ? 1 : -1) * (0.6 + 0.4 * Math.abs(Math.sin(a))) : Math.cos(a)) * w, y + d / 2 + wide * (0.7 + 0.5 * Math.sin(a * 3)) * 4 * s * (1 - s), z + Math.sin(a) * w * (flat > 0.5 ? 0.1 : 1), d, d, d, look, color);
    }
  }
  if (n.label) {
    const [x, y, z] = jetAt(k, k.T / 2);
    kit.words([x + k.r * 1.5, y, z], "right");
  }
}

export const jet: NodeType = {
  doc: "A stream of liquid that leaves an opening, falls under its weight and gets thinner as it gets faster. It ends where it lands. Ports: from, land, mid.",
  oneOf: [["to", "floor"]],
  sign: "line",
  tone: "cold",
  start: { from: [-0.6, 0.6, 0], vx: 1.6, g: 6, floor: -0.6, r: 0.07, tone: "cold" },
  words: "stream pour water tap nozzle spout fall leak outflow",
  fields: {
    from: req(place("The opening: \"tank.spout\"")),
    to: place("Where it lands: \"cup.surface\". With `vx`, only the height of this place counts"),
    floor: expr("The height where it lands, instead of `to`. 2 below the opening by default"),
    vx: expr("Speed to the right at the opening, in scene units for each unit of time. Without it the jet goes to `to`, or straight down"),
    vy: expr("Speed upwards at the opening, 0 by default. A tap that points down has a negative one"),
    g: expr("Gravity in scene units for each unit of time squared, 9.81 by default. A drawn fall is often slower"),
    r: expr("Radius at the opening, 0.08 by default. Grows with the square root of the flow. 0 is a closed tap"),
    splash: f("bool", "Rings and drops where it lands, true by default"),
    side: side("Where the label stands"),
    ...PAINT,
  },
};
