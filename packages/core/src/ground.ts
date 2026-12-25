/**
 * Earth, sea and reservoirs: cross-sections of named strata, wells, piezometers, water tables and waves,
 * floating or sunken hulls, wave orbits and seepage flow. Parts attach to layers by name.
 */
import type { Kit } from "./circuit.ts";
import { spend, type Env, type Fn } from "./expr.ts";
import * as G from "./geo.ts";
import { materials, onDark, painted, rgb, type MaterialName, type RGB, type Surface, type Tone } from "./look.ts";
import { along, clamp, mul, scaled, sub, unit, type M4, type V3 } from "./math.ts";
import { matrixOf } from "./place.ts";
import { expr, f, list, MATERIALS, node, one, req, SHADE, side, TONES } from "./form.ts";
import { evalX, sampled, sampleSegments, slabGeo, type Heights, type Segment } from "./section.ts";
import { compileSlices, drawSlices, slicePort, slicesOf, SLICE_PORTS, slicesType } from "./slices.ts";
import type { SceneNode } from "./types.ts";
import type { CNode, End, Vocab } from "./vocab.ts";

export const STRATA_KINDS = ["sand", "clay", "rock", "water", "oil", "gas", "air"] as const;
export type StratumKind = (typeof STRATA_KINDS)[number];

const LAYER_PORTS = ["top", "mid", "bottom", "left", "right"] as const;
const WELL_PORTS = ["top", "shoe", "open", "bottom"] as const;
const PIPE_PORTS = ["top", "level", "open", "bottom"] as const;
const HULL_PORTS = ["cg", "cb", "keel", "deck", "waterline"] as const;

export function groundPorts(type: string, raw: SceneNode | undefined = undefined): readonly string[] {
  if (type === "stratum" || type === "water") return LAYER_PORTS;
  if (type === "well") return raw?.level !== undefined || raw?.reads !== undefined ? [...WELL_PORTS, "level"] : WELL_PORTS;
  if (type === "piezometer") return PIPE_PORTS;
  if (type === "slices") return SLICE_PORTS;
  if (type === "hull") return HULL_PORTS;
  return [];
}

export type GroundKit = Kit & {
  stroke: (pts: number[], alpha: number, w: number, tone: Tone, dash?: boolean, color?: RGB) => void;
  tag: (at: V3, side: string, text: string, tone: Tone, key: string) => void;
  wordsAt: (at: V3, side: string, tone?: Tone) => void;
  nodeOf: (id: string) => CNode | undefined;
  home: () => object;
  stay: (key: string) => object;
  copy: number;
  small: boolean;
};

type LayerInfo = {
  cx: number;
  width: number;
  depth: number;
  meanTopAt: (x: number) => number;
  topAt: (x: number) => number;
  botAt: (x: number) => number;
  isSea: boolean;
};

/** Offset of `to`'s origin in `from`'s local frame, in x and y. Zero when neither has a placement. */
function relXY(from: CNode, to: CNode, e: Env): [number, number] {
  if (from.chain.every((c) => !c.p.at) && to.chain.every((c) => !c.p.at)) return [0, 0];
  const [mf, mt] = [matrixOf(from, e), matrixOf(to, e)];
  return [mt[12] - mf[12], mt[13] - mf[13]];
}
const shifted = (L: LayerInfo, dx: number, dy: number): LayerInfo =>
  dx === 0 && dy === 0 ? L : { ...L, cx: L.cx + dx, meanTopAt: (x) => L.meanTopAt(x - dx) + dy, topAt: (x) => L.topAt(x - dx) + dy, botAt: (x) => L.botAt(x - dx) + dy };

const num = (f: Fn | undefined, e: Env, d: number) => (f ? f(e) : d);
const atM = (q: V3): M4 => Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...q, 1);
const flatly = (color: RGB): Surface => ({ ...painted, glow: 1, color } as Surface);
const pale = (c: RGB, dark: boolean, k: number): RGB => c.map((v) => v + ((dark ? 0.03 : 0.96) - v) * k) as RGB;

/** Evaluates a node formula with local variables (x, y, d) bound. */
function evalXYD(node: CNode, f: Fn, e: Env, x: number, y: number, d: number): number {
  const sx = node.scope.slots.get("x");
  const sy = node.scope.slots.get("y");
  const sd = node.scope.slots.get("d");
  const [ox, oy, od] = [sx !== undefined ? e[sx] : 0, sy !== undefined ? e[sy] : 0, sd !== undefined ? e[sd] : 0];
  if (sx !== undefined) e[sx] = x;
  if (sy !== undefined) e[sy] = y;
  if (sd !== undefined) e[sd] = d;
  const v = f(e);
  if (sx !== undefined) e[sx] = ox;
  if (sy !== undefined) e[sy] = oy;
  if (sd !== undefined) e[sd] = od;
  return v;
}

/** Resolves a stratum or water layer's vertical profile and extent. */
export function layerOf(node: CNode, e: Env, lookup: (id: string) => CNode | undefined, seen = new Set<string>()): LayerInfo {
  const fallback: LayerInfo = { cx: 0, width: 10, depth: 2.4, meanTopAt: () => 0, topAt: () => 0, botAt: () => -1.5, isSea: false };
  if (seen.has(node.id)) return fallback;
  seen.add(node.id);
  const { p, raw, type } = node;
  const ref = (other: CNode | undefined) => (other ? shifted(layerOf(other, e, lookup, new Set(seen)), ...relXY(node, other, e)) : undefined);
  if (type === "water") {
    const dnNode = typeof raw.above === "string" ? lookup(raw.above) : undefined;
    const acNode = typeof raw.across === "string" ? lookup(raw.across) : undefined;
    const dn = ref(dnNode);
    const ac = ref(acNode);
    const cx = raw.at === undefined ? (dn?.cx ?? ac?.cx ?? 0) : 0;
    const width = Math.max(0.2, num(p.width, e, dn?.width ?? ac?.width ?? 10));
    const depth = Math.max(0.1, num(p.depth, e, dn?.depth ?? ac?.depth ?? 2.4));
    const isSea = raw.kind ? raw.kind === "sea" : !!(dnNode || p.bottom || p.thick || p.wave);
    const meanTopAt = (x: number) => (p.level ? evalX(node, p.level, e, x) : 0);
    const topAt = (x: number) => meanTopAt(x) + (p.wave ? evalX(node, p.wave, e, x) : 0);
    const botAt = (x: number) => {
      const t = topAt(x);
      if (dn) return Math.min(t, dn.topAt(x));
      if (p.bottom) return Math.min(t, evalX(node, p.bottom, e, x));
      if (p.thick) return Math.min(t, meanTopAt(x) - Math.max(0, evalX(node, p.thick, e, x)));
      if (ac) return ac.botAt(x);
      return isSea ? t - 3 : t;
    };
    return { cx, width, depth, meanTopAt, topAt, botAt, isSea };
  }
  const upNode = typeof raw.under === "string" ? lookup(raw.under) : undefined;
  const dnNode = typeof raw.above === "string" ? lookup(raw.above) : undefined;
  const up = ref(upNode);
  const dn = ref(dnNode);
  const cx = raw.at === undefined ? (up?.cx ?? dn?.cx ?? 0) : 0;
  const width = Math.max(0.2, num(p.width, e, up?.width ?? dn?.width ?? 10));
  const depth = Math.max(0.1, num(p.depth, e, up?.depth ?? dn?.depth ?? 2.4));
  let topAt: (x: number) => number;
  let botAt: (x: number) => number;
  if (up) {
    topAt = (x) => up.botAt(x);
    if (p.bottom) botAt = (x) => Math.min(topAt(x), evalX(node, p.bottom, e, x));
    else if (p.thick) botAt = (x) => topAt(x) - Math.max(0, evalX(node, p.thick, e, x));
    else if (dn) botAt = (x) => Math.min(topAt(x), dn.topAt(x));
    else botAt = (x) => topAt(x) - 1.5;
  } else if (dn) {
    botAt = (x) => dn.topAt(x);
    if (p.top) topAt = (x) => Math.max(botAt(x), evalX(node, p.top, e, x));
    else if (p.thick) topAt = (x) => botAt(x) + Math.max(0, evalX(node, p.thick, e, x));
    else topAt = (x) => botAt(x) + 1.5;
  } else if (p.top && p.bottom) {
    topAt = (x) => evalX(node, p.top, e, x);
    botAt = (x) => Math.min(topAt(x), evalX(node, p.bottom, e, x));
  } else if (p.bottom && p.thick) {
    botAt = (x) => evalX(node, p.bottom, e, x);
    topAt = (x) => botAt(x) + Math.max(0, evalX(node, p.thick, e, x));
  } else {
    topAt = (x) => (p.top ? evalX(node, p.top, e, x) : 0);
    botAt = (x) => topAt(x) - Math.max(0, p.thick ? evalX(node, p.thick, e, x) : 1.5);
  }
  const gone = typeof raw.without === "string" ? lookup(raw.without) : undefined;
  if (gone) {
    const body = slicesOf(gone, e);
    const [dx, dy] = relXY(node, gone, e);
    const whole = topAt;
    topAt = (x) => {
      const bx = x - dx;
      return bx > body.from && bx < body.to ? Math.min(whole(x), body.botAt(bx) + dy) : whole(x);
    };
    const under = botAt;
    botAt = (x) => Math.min(topAt(x), under(x));
  }
  return { cx, width, depth, meanTopAt: topAt, topAt, botAt, isSea: false };
}

/** Resolves the vertical span, the open section and the water level of a well or a piezometer from its named layers. */
export function wellSpan(node: CNode, e: Env, lookup: (id: string) => CNode | undefined) {
  const { p, raw } = node;
  const fromNode = typeof raw.from === "string" ? lookup(raw.from) : undefined;
  const toNode = typeof raw.to === "string" ? lookup(raw.to) : undefined;
  const fromL = fromNode ? shifted(layerOf(fromNode, e, lookup), ...relXY(node, fromNode, e)) : undefined;
  const toL = toNode ? shifted(layerOf(toNode, e, lookup), ...relXY(node, toNode, e)) : undefined;
  const x = num(p.x, e, fromL?.cx ?? toL?.cx ?? 0);
  const pipe = node.type === "piezometer";
  const yTop = (p.top ? p.top(e) : fromL ? fromL.topAt(x) : toL ? toL.topAt(x) + 1.5 : 2) + (pipe && !p.top ? Math.max(0, num(p.height, e, 0.35)) : 0);
  let yBot: number;
  if (p.bottom) yBot = p.bottom(e);
  else if (p.depth) yBot = (toL ? toL.topAt(x) : yTop) - Math.max(0.05, p.depth(e));
  else if (toL) {
    const f = clamp(num(p.into, e, pipe ? 0.5 : 0.65), 0, 1);
    const t = toL.topAt(x);
    const b = toL.botAt(x);
    yBot = t - (t - b) * f;
  } else yBot = yTop - 3.5;
  if (yBot > yTop - 0.05) yBot = yTop - 0.05;
  const total = yTop - yBot;
  const open = clamp(num(p.open, e, pipe ? Math.min(0.4, total * 0.2) : Math.min(0.65, total * 0.35)), 0, total);
  const r = Math.max(pipe ? 0.01 : 0.03, num(p.r, e, pipe ? 0.09 : 0.16));
  const depth = fromL?.depth ?? toL?.depth ?? 2.4;
  const attached = !!(fromL || toL);
  const reads = typeof raw.reads === "string" ? lookup(raw.reads) : undefined;
  const readsL = reads ? shifted(layerOf(reads, e, lookup), ...relXY(node, reads, e)) : undefined;
  const level = p.level ? (p.level as Fn)(e) : readsL ? readsL.topAt(x) : undefined;
  /** Water stands no higher than the pipe, and no lower than its end */
  const yLevel = level === undefined ? undefined : clamp(level, yBot, yTop);
  return { x, yTop, yBot, yShoe: yBot + open, open, r, depth, attached, yLevel };
}

/** Resolves a hull's keel, waterline, CG and CB in local coordinates. */
export function hullFrame(node: CNode, e: Env, lookup: (id: string) => CNode | undefined) {
  const { p, raw } = node;
  const w = Math.max(0.2, num(p.width, e, 2.4));
  const h = Math.max(0.15, num(p.height, e, 1.1));
  const onNode = typeof raw.on === "string" ? lookup(raw.on) : undefined;
  const onL = onNode ? shifted(layerOf(onNode, e, lookup), ...relXY(node, onNode, e)) : undefined;
  const x = num(p.x, e, onL?.cx ?? 0);
  const l = Math.max(0.2, num(p.length, e, onL ? onL.depth * 0.72 : w * 0.9));
  const draft = Math.max(0, num(p.draft, e, h * 0.55));
  const heel = num(p.heel, e, 0);
  const yWL = onL ? onL.topAt(x) : draft;
  const yKeel = yWL - draft;
  // Positive heel tilts clockwise (to the right) around the keel centre
  const ch = Math.cos(heel);
  const sh = Math.sin(heel);
  const toWorld = (lx: number, ly: number, lz = 0): V3 => [x + lx * ch + ly * sh, yKeel - lx * sh + ly * ch, lz];
  const pair = (v: unknown, defY: number): [number, number] =>
    Array.isArray(v) ? [(v[0] as Fn)(e), (v[1] as Fn)(e)] : [0, v ? (v as Fn)(e) : defY];
  const cgLocal = pair(p.cg, h * 0.55);
  const cbLocal = pair(p.cb, Math.min(draft, h) * 0.5);
  return {
    x, w, h, l, draft, heel, yWL, yKeel, toWorld,
    cg: toWorld(cgLocal[0], cgLocal[1]),
    cb: toWorld(cbLocal[0], cbLocal[1]),
    keel: toWorld(0, 0),
    deck: toWorld(0, h),
    waterline: [x, yWL, 0] as V3,
    cgLocal, cbLocal,
  };
}

/** Local position and outward direction of a port on a ground-vocabulary node. */
export function groundPort(node: CNode, port: string, e: Env, lookup: (id: string) => CNode | undefined): End | null {
  if (node.type === "stratum" || node.type === "water") {
    const L = layerOf(node, e, lookup);
    const hw = L.width / 2;
    const x0 = L.cx;
    const t0 = L.topAt(x0);
    const b0 = L.botAt(x0);
    switch (port) {
      case "top": return { at: [x0, t0, 0], out: [0, 1, 0] };
      case "mid": return { at: [x0, (t0 + b0) / 2, 0] };
      case "bottom": return { at: [x0, b0, 0], out: [0, -1, 0] };
      case "left": return { at: [x0 - hw, (L.topAt(x0 - hw) + L.botAt(x0 - hw)) / 2, 0], out: [-1, 0, 0] };
      case "right": return { at: [x0 + hw, (L.topAt(x0 + hw) + L.botAt(x0 + hw)) / 2, 0], out: [1, 0, 0] };
    }
    return null;
  }
  if (node.type === "well" || node.type === "piezometer") {
    const w = wellSpan(node, e, lookup);
    switch (port) {
      case "top": return { at: [w.x, w.yTop, 0], out: [0, 1, 0] };
      case "shoe": return { at: [w.x, w.yShoe, 0] };
      case "open": return { at: [w.x, (w.yShoe + w.yBot) / 2, 0] };
      case "bottom": return { at: [w.x, w.yBot, 0], out: [0, -1, 0] };
      case "level": return { at: [w.x, w.yLevel ?? w.yTop, 0] };
    }
    return null;
  }
  if (node.type === "slices") return slicePort(node, port, e);
  if (node.type === "hull") {
    const h = hullFrame(node, e, lookup);
    switch (port) {
      case "cg": return { at: h.cg };
      case "cb": return { at: h.cb };
      case "keel": return { at: h.keel, out: [Math.sin(h.heel), -Math.cos(h.heel), 0] };
      case "deck": return { at: h.deck, out: [Math.sin(h.heel), Math.cos(h.heel), 0] };
      case "waterline": return { at: h.waterline };
    }
    return null;
  }
  return null;
}

// ------------------------------------------------------------------ colours and geometry

type StratumLook = { light: RGB; dark: RGB; inkLight: RGB; inkDark: RGB; rough: number; alpha: number };
const STRATA_LOOK: Record<StratumKind, StratumLook> = {
  sand: { light: rgb("#e6d9be"), dark: rgb("#3c3324"), inkLight: rgb("#7b633c"), inkDark: rgb("#b8a176"), rough: 0.9, alpha: 1 },
  clay: { light: rgb("#d5d9dc"), dark: rgb("#2e3338"), inkLight: rgb("#555f68"), inkDark: rgb("#939fa8"), rough: 0.85, alpha: 1 },
  rock: { light: rgb("#c3c6c9"), dark: rgb("#26292d"), inkLight: rgb("#484e54"), inkDark: rgb("#878f97"), rough: 0.92, alpha: 1 },
  water: { light: rgb("#c4def2"), dark: rgb("#17324a"), inkLight: rgb("#2b74c4"), inkDark: rgb("#66aef5"), rough: 0.12, alpha: 0.62 },
  oil: { light: rgb("#c7a26b"), dark: rgb("#48331c"), inkLight: rgb("#4f3518"), inkDark: rgb("#cc9e62"), rough: 0.55, alpha: 1 },
  gas: { light: rgb("#efe2b8"), dark: rgb("#3f371e"), inkLight: rgb("#96721e"), inkDark: rgb("#d6b85e"), rough: 0.72, alpha: 1 },
  air: { light: rgb("#eff2f5"), dark: rgb("#22262b"), inkLight: rgb("#8b9396"), inkDark: rgb("#6f777b"), rough: 0.95, alpha: 0.25 },
};

const heightsOf = (L: LayerInfo): Heights => (x, out) => {
  out[0] = L.topAt(x);
  out[1] = Math.min(out[0], L.botAt(x));
};

/** Textbook geological pattern drawn on the front cross-section face of a stratum. */
function drawPattern(kind: StratumKind, L: LayerInfo, segs: Segment[], z: number, color: RGB, alpha: number, kit: GroundKit) {
  if (alpha < 0.02 || kind === "air") return;
  const hw = L.width / 2;
  const [xLo, xHi] = [L.cx - hw, L.cx + hw];
  let yLo = Infinity;
  let yHi = -Infinity;
  for (const s of segs) for (let i = 0; i < s.xs.length; i++) {
    yLo = Math.min(yLo, s.bot[i]);
    yHi = Math.max(yHi, s.top[i]);
  }
  if (!Number.isFinite(yLo) || yHi - yLo < 0.08) return;
  const step = Math.max(0.28, Math.min(0.55, L.width / 20));
  const pad = Math.min(0.08, step * 0.22);
  const inside = (x: number, y: number) => y > L.botAt(x) + pad && y < L.topAt(x) - pad;

  if (kind === "sand") {
    // Classic stippled sandstone dots in a staggered grid
    const sx = step * 0.85;
    const sy = step * 0.65;
    const r = Math.min(0.036, step * 0.085);
    const dotGeo = G.rod(kit.sides(6, 10));
    const look = flatly(color);
    let row = 0;
    for (let y = Math.ceil(yLo / sy) * sy; y < yHi; y += sy, row++) {
      const off = (row % 2) * sx * 0.5;
      for (let x = xLo + sx * 0.4 + off; x < xHi - sx * 0.2; x += sx) {
        const jx = x + (Math.sin(row * 17.3 + x * 11.1) * 0.16) * sx;
        const jy = y + (Math.cos(row * 9.7 + x * 19.3) * 0.16) * sy;
        if (!inside(jx, jy)) continue;
        kit.put(dotGeo, mul(kit.m, along([jx, jy, z], [0, 0, 1], 1, [2 * r, 0.004, 2 * r])), alpha * 0.85, 0, look, color);
      }
    }
    return;
  }

  if (kind === "clay") {
    // Classic staggered horizontal shale/clay bedding dashes
    const sy = step * 0.62;
    const sx = step * 1.45;
    const dash = sx * 0.46;
    let row = 0;
    for (let y = Math.ceil(yLo / sy) * sy; y < yHi; y += sy, row++) {
      const off = (row % 2) * sx * 0.5;
      for (let x = xLo + off + 0.12; x + dash < xHi - 0.08; x += sx) {
        const x1 = x + dash;
        if (inside(x, y) && inside((x + x1) / 2, y) && inside(x1, y)) {
          kit.stroke([x, y, z, x1, y, z], alpha * 0.72, 1.35, "ink", false, color);
        }
      }
    }
    return;
  }

  if (kind === "rock") {
    // Classic limestone/bedrock masonry: horizontal bedding lines with staggered vertical joints
    const sy = step * 0.92;
    const sx = step * 1.65;
    let row = 0;
    const sampleDx = Math.max(0.12, L.width / 48);
    for (let y = Math.ceil(yLo / sy) * sy; y < yHi; y += sy, row++) {
      // Horizontal bedding line clipped to inside
      let run: number[] = [];
      const flush = () => {
        if (run.length >= 6) kit.stroke(run, alpha * 0.68, 1.25, "ink", false, color);
        run = [];
      };
      for (let x = xLo + 0.05; x <= xHi - 0.05; x += sampleDx) {
        if (inside(x, y)) run.push(x, y, z);
        else flush();
      }
      flush();
      // Staggered vertical joints between this row and the next
      const yNext = y + sy;
      const off = (row % 2) * sx * 0.5;
      for (let x = xLo + sx * 0.5 + off; x < xHi - 0.1; x += sx) {
        const ya = Math.max(y, L.botAt(x) + pad * 0.6);
        const yb = Math.min(yNext, L.topAt(x) - pad * 0.6);
        if (yb - ya > sy * 0.25) kit.stroke([x, ya, z, x, yb, z], alpha * 0.62, 1.2, "ink", false, color);
      }
    }
    return;
  }

  if (kind === "water") {
    // Gentle broken horizontal ripple lines
    const sy = step * 0.95;
    const sx = step * 2.1;
    const wlen = sx * 0.52;
    let row = 0;
    for (let y = Math.ceil(yLo / sy) * sy; y < yHi; y += sy, row++) {
      const off = (row % 2) * sx * 0.5;
      for (let x = xLo + 0.15 + off; x + wlen < xHi - 0.1; x += sx) {
        if (!inside(x, y) || !inside(x + wlen / 2, y) || !inside(x + wlen, y)) continue;
        const pts: number[] = [];
        for (let k = 0; k <= 6; k++) {
          const f = k / 6;
          pts.push(x + f * wlen, y + Math.sin(f * Math.PI * 2) * step * 0.08, z);
        }
        kit.stroke(pts, alpha * 0.52, 1.2, "cold", false, color);
      }
    }
    return;
  }

  if (kind === "oil") {
    // Classic diagonal hatch lines with subtle oil ticks
    const gap = step * 1.05;
    const dx = Math.max(0.12, L.width / 48);
    for (let c = yLo - xHi; c <= yHi - xLo; c += gap) {
      let run: number[] = [];
      const flush = () => {
        if (run.length >= 6) kit.stroke(run, alpha * 0.62, 1.25, "ink", false, color);
        run = [];
      };
      for (let x = xLo + 0.05; x <= xHi - 0.05; x += dx) {
        const y = x + c;
        if (inside(x, y)) run.push(x, y, z);
        else flush();
      }
      flush();
    }
    return;
  }

  if (kind === "gas") {
    // Classic open gas-bubble circles in a staggered grid
    const sx = step * 1.15;
    const sy = step * 0.9;
    const r = Math.min(0.085, step * 0.19);
    const segsCircle = 10;
    let row = 0;
    for (let y = Math.ceil(yLo / sy) * sy; y < yHi; y += sy, row++) {
      const off = (row % 2) * sx * 0.5;
      for (let x = xLo + sx * 0.5 + off; x < xHi - sx * 0.3; x += sx) {
        if (!inside(x, y + r) || !inside(x, y - r)) continue;
        const pts: number[] = [];
        for (let k = 0; k <= segsCircle; k++) {
          const a = (k / segsCircle) * Math.PI * 2;
          pts.push(x + Math.cos(a) * r, y + Math.sin(a) * r, z);
        }
        kit.stroke(pts, alpha * 0.72, 1.25, "ink", false, color);
      }
    }
  }
}

/** Draws a textbook inverted-triangle waterline/water-table mark touching (x, y, z). */
function drawWaterMark(x: number, y: number, z: number, s: number, alpha: number, kit: GroundKit, tone: Tone = "cold") {
  const h = s * 0.92;
  const w = s * 0.62;
  kit.stroke([x, y, z, x - w, y + h, z, x + w, y + h, z, x, y, z], alpha, 1.75, tone);
  kit.stroke([x - w * 0.62, y - s * 0.28, z, x + w * 0.62, y - s * 0.28, z], alpha * 0.85, 1.4, tone);
  kit.stroke([x - w * 0.32, y - s * 0.52, z, x + w * 0.32, y - s * 0.52, z], alpha * 0.75, 1.25, tone);
}

// ------------------------------------------------------------------ main draw dispatch

export function drawGround(node: CNode, e: Env, kit: GroundKit): void {
  switch (node.type) {
    case "stratum": return drawStratum(node, e, kit);
    case "water": return drawWater(node, e, kit);
    case "well": return drawWell(node, e, kit);
    case "piezometer": return drawPipe(node, e, kit);
    case "slices": return drawSlices(node, e, kit);
    case "hull": return drawHull(node, e, kit);
    case "orbit": return drawOrbit(node, e, kit);
    case "seepage": return drawSeepage(node, e, kit);
  }
}

function drawStratum(node: CNode, e: Env, kit: GroundKit): void {
  const { raw } = node;
  const { theme, flat, alpha } = kit;
  const kind = (raw.kind as StratumKind) ?? "sand";
  const L = layerOf(node, e, kit.nodeOf);
  const segs = sampleSegments(L.cx - L.width / 2, L.cx + L.width / 2, kit.sides(36, 72), heightsOf(L));
  if (!segs.length) return;

  const lookInfo = STRATA_LOOK[kind];
  const fillCol = kit.shade ?? (theme.dark ? lookInfo.dark : lookInfo.light);
  const patCol = theme.dark ? lookInfo.inkDark : lookInfo.inkLight;
  const [solid, drawn] = [alpha * (1 - flat), alpha * flat];
  const glass = kind === "water" || kind === "air";
  const surf3d: Surface = kind === "water" ? materials.water : { rough: lookInfo.rough, metal: 0, glow: 0 };
  const zFace = flat > 0.5 ? 0.008 : L.depth / 2 + 0.01;
  const home = kit.home();

  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (solid > 0) {
      const geo = slabGeo(seg, L.depth);
      if (i === 0) geo.home = home;
      kit.put(geo, kit.m, solid * lookInfo.alpha, 0, surf3d, fillCol, glass);
    }
    if (drawn > 0) {
      const geo = slabGeo(seg, 0.004);
      if (i === 0) geo.home = home;
      kit.put(geo, kit.m, drawn * (kind === "air" ? 0.45 : 1), 0, flatly(fillCol), fillCol, kind === "air");
    }
    // Crisp geological contact lines on the front cross-section face
    const topPts: number[] = [];
    const botPts: number[] = [];
    for (let k = 0; k < seg.xs.length; k++) {
      topPts.push(seg.xs[k], seg.top[k], zFace + 0.004);
      botPts.push(seg.xs[k], seg.bot[k], zFace + 0.004);
    }
    const edgeA = alpha * (flat > 0.5 ? 0.85 : 0.45);
    kit.stroke(topPts, edgeA, flat > 0.5 ? 1.8 : 1.25, "ink");
    kit.stroke(botPts, edgeA, flat > 0.5 ? 1.8 : 1.25, "ink");
    // Vertical left/right border ticks in 2D
    if (drawn > 0) {
      for (const idx of [0, seg.xs.length - 1]) {
        if (seg.top[idx] - seg.bot[idx] > 1e-3) {
          kit.stroke([seg.xs[idx], seg.bot[idx], zFace + 0.004, seg.xs[idx], seg.top[idx], zFace + 0.004], drawn * 0.55, 1.25, "ink");
        }
      }
    }
  }

  // Textbook pattern on the front cross-section face
  drawPattern(kind, L, segs, zFace, patCol, alpha * (flat > 0.5 ? 1 : 0.72), kit);

  // Label placed cleanly inside the thickest (or requested) region of the layer
  const side = (raw.side as string | undefined) ?? "center";
  const wantX = L.cx + (side === "left" ? -L.width * 0.44 : side === "right" ? L.width * 0.44 : 0);
  let bestX = wantX;
  let align = side === "left" ? "right" : side === "right" ? "left" : "center";
  let bestThick = L.topAt(wantX) - L.botAt(wantX);
  if (bestThick < 0.25) {
    align = "center";
    for (const s of segs) {
      for (let i = 0; i < s.xs.length; i++) {
        const th = s.top[i] - s.bot[i];
        if (th > bestThick) {
          bestThick = th;
          bestX = s.xs[i];
        }
      }
    }
  }
  if (bestThick > 0.08) {
    const yMid = (L.topAt(bestX) + L.botAt(bestX)) / 2;
    kit.wordsAt([bestX, yMid, zFace + 0.04], align);
  }
}

function drawWater(node: CNode, e: Env, kit: GroundKit): void {
  const { p, raw } = node;
  const { theme, flat, alpha } = kit;
  const L = layerOf(node, e, kit.nodeOf);
  /** The level of the pressure in a confined layer: a line above it, and no water stands there */
  const pressure = raw.kind === "pressure";
  const tone = (raw.tone as Tone | undefined) ?? (pressure ? "accent" : "cold");
  const waveCol = theme.tones[tone];
  const fillCol = kit.shade ?? (theme.dark ? rgb("#16344e") : pale(waveCol, false, 0.72));
  const [solid, drawn] = [alpha * (1 - flat), alpha * flat];
  const n = kit.sides(44, 88);
  const hw = L.width / 2;
  const [xLo, xHi] = [L.cx - hw, L.cx + hw];

  // Surface curve and still-water reference
  const surfPts: number[] = [];
  const meanPts: number[] = [];
  let maxDev = 0;
  // The pressure level runs over the pipes that show it
  const zFace = flat > 0.5 ? (pressure ? 0.06 : 0.014) : L.depth / 2 + 0.016;
  const line = sampled(xLo, xHi, n, (x, out) => {
    out[0] = L.topAt(x);
    out[1] = L.meanTopAt(x);
  });
  for (let i = 0; i < line.xs.length; i++) {
    const [x, yt, ym] = [line.xs[i], line.top[i], line.bot[i]];
    maxDev = Math.max(maxDev, Math.abs(yt - ym));
    surfPts.push(x, yt, zFace);
    meanPts.push(x, ym, zFace - 0.002);
  }

  if (L.isSea) {
    const segs = sampleSegments(xLo, xHi, n, heightsOf(L));
    const home = kit.home();
    for (let i = 0; i < segs.length; i++) {
      const seg = segs[i];
      if (solid > 0) {
        const geo = slabGeo(seg, L.depth);
        if (i === 0) geo.home = home;
        kit.put(geo, kit.m, solid * 0.42, 0, materials.water, fillCol, true);
      }
      if (drawn > 0) {
        const geo = slabGeo(seg, 0.004);
        if (i === 0) geo.home = home;
        kit.put(geo, kit.m, drawn * 0.92, 0, flatly(fillCol), fillCol, false);
      }
    }
    // Dashed still-water level when waving
    if (maxDev > 0.025) kit.stroke(meanPts, alpha * 0.45, 1.25, tone, true);
    // Bold wavy surface line on front (and back rim in 3D)
    kit.stroke(surfPts, alpha, flat > 0.5 ? 2.6 : 2.2, tone);
    if (solid > 0) {
      const backPts = surfPts.map((v, idx) => (idx % 3 === 2 ? -L.depth / 2 : v));
      kit.stroke(backPts, solid * 0.5, 1.3, tone);
    }
    // Label neatly inside or beside the water
    const side = (raw.side as string | undefined) ?? "left";
    const lx = L.cx + (side === "right" ? L.width * 0.44 : side === "center" ? 0 : -L.width * 0.44);
    const align = side === "left" ? "right" : side === "right" ? "left" : side;
    const ly = L.meanTopAt(lx) - Math.min(0.65, (L.meanTopAt(lx) - L.botAt(lx)) * 0.25);
    kit.wordsAt([lx, ly, zFace + 0.04], align);
  } else {
    // Groundwater table (phreatic line) across strata
    if (solid > 0) {
      // Thin translucent blue phreatic sheet in 3D
      const m = line.xs.length;
      const pos = new Float32Array(m * 2 * 3);
      for (let i = 0; i < m; i++) {
        const [x, y] = [line.xs[i], line.top[i]];
        const k0 = i * 3;
        const k1 = (m + i) * 3;
        pos[k0] = x; pos[k0 + 1] = y; pos[k0 + 2] = -L.depth / 2;
        pos[k1] = x; pos[k1 + 1] = y; pos[k1 + 2] = L.depth / 2;
      }
      const geo = G.sheet(pos, m - 1, 1);
      geo.home = kit.home();
      kit.put(geo, kit.m, solid * (pressure ? 0.22 : 0.35), 0, materials.water, waveCol, true);
    }
    kit.stroke(surfPts, alpha, Math.max(0.5, num(p.line, e, pressure ? 3.2 : 2.4)), tone, (raw.dash as boolean | undefined) ?? !pressure);
    const mx = clamp(num(p.mark, e, L.cx + L.width * 0.28), L.cx - hw * 0.85, L.cx + hw * 0.85);
    const my = L.topAt(mx);
    const ms = Math.max(0.2, Math.min(0.38, L.width * 0.032));
    const side = (raw.side as string | undefined) ?? "top";
    if (pressure) return kit.wordsAt([mx, my + (side === "bottom" ? -0.06 : side === "top" ? 0.06 : 0), zFace + 0.04], side, tone);
    drawWaterMark(mx, my, zFace + 0.005, ms, alpha, kit, tone);
    kit.words([mx, my + ms * 1.2, zFace + 0.04], side);
  }
}

function drawWell(node: CNode, e: Env, kit: GroundKit): void {
  const { p, raw } = node;
  const { theme, flat, alpha } = kit;
  const w = wellSpan(node, e, kit.nodeOf);
  const [solid, drawn] = [alpha * (1 - flat), alpha * flat];
  const tone = (raw.tone as Tone | undefined) ?? "cold";
  const fluidCol = kit.shade ?? theme.tones[tone];
  const steel = theme.dark ? onDark(materials.steel.color) : materials.steel.color;
  const darkMetal = theme.dark ? onDark(materials.iron.color) : materials.iron.color;
  const casingLen = Math.max(0, w.yTop - w.yShoe);
  const z2 = 0.025;

  // Wellhead collar at surface
  const headH = w.r * 1.4;
  const headW = w.r * 3.4;
  const z3 = w.attached ? w.depth / 2 : 0;
  if (solid > 0) {
    // 3D casing cylinder at the front cutaway face when attached to a layer
    if (casingLen > 1e-4) {
      const casing = mul(kit.m, along([w.x, (w.yTop + w.yShoe) / 2, z3], [0, 1, 0], 1, [w.r * 2.15, casingLen, w.r * 2.15]));
      // With a water level inside, the casing is a glass one, so that the water can be seen
      if (w.yLevel === undefined) kit.put(G.rod(kit.sides(14, 28)), casing, solid, w.r * 0.08, materials.iron, darkMetal);
      else kit.put(G.rod(kit.sides(14, 28)), casing, solid * 0.3, 0, materials.glass, steel, true);
    }
    if (w.yLevel !== undefined && w.yLevel - w.yBot > 1e-4) kit.put(G.rod(kit.sides(14, 28)), mul(kit.m, along([w.x, (w.yLevel + w.yBot) / 2, z3], [0, 1, 0], 1, [w.r * 1.7, w.yLevel - w.yBot, w.r * 1.7])), solid * 0.85, 0, materials.water, fluidCol);
    // 3D open / screened interval with slotted rings
    if (w.open > 1e-4) {
      kit.put(G.rod(kit.sides(14, 24)), mul(kit.m, along([w.x, (w.yShoe + w.yBot) / 2, z3], [0, 1, 0], 1, [w.r * 1.75, w.open, w.r * 1.75])), solid * 0.55, 0, materials.glass, fluidCol, true);
      const rings = Math.max(2, Math.min(12, Math.round(w.open / (w.r * 1.1))));
      for (let i = 0; i <= rings; i++) {
        const y = w.yBot + (w.open * i) / rings;
        kit.put(G.rod(kit.sides(12, 24)), mul(kit.m, along([w.x, y, z3], [0, 1, 0], 1, [w.r * 2.1, w.r * 0.25, w.r * 2.1])), solid, 0, materials.steel, steel);
      }
    }
    // Wellhead flange
    kit.put(G.box(), scaled(mul(kit.m, atM([w.x, w.yTop + headH * 0.5, z3])), headW, headH, headW), solid, headH * 0.15, materials.iron, darkMetal);
  }

  if (drawn > 0) {
    const boreCol = pale(fluidCol, theme.dark, 0.58);
    // Borehole interior fill, up to the water level when there is one
    const full = w.yLevel ?? w.yTop;
    if (w.yLevel !== undefined) emptyBore(w, w.r * 1.85, z2 - 0.002, drawn, kit);
    if (full - w.yBot > 1e-4) kit.put(G.box(), scaled(mul(kit.m, atM([w.x, (full + w.yBot) / 2, z2])), w.r * 1.85, full - w.yBot, 0.004), drawn, 0, flatly(boreCol), boreCol);
    if (w.yLevel !== undefined) kit.stroke([w.x - w.r * 0.92, full, z2 + 0.007, w.x + w.r * 0.92, full, z2 + 0.007], drawn, 2.4, tone);
    // Double-wall casing above shoe
    const wall = Math.max(0.045, w.r * 0.34);
    if (casingLen > 1e-4) {
      for (const s of [-1, 1]) {
        kit.put(G.box(), scaled(mul(kit.m, atM([w.x + s * (w.r + wall * 0.45), (w.yTop + w.yShoe) / 2, z2 + 0.004])), wall, casingLen, 0.004), drawn, 0, flatly(darkMetal), darkMetal);
        kit.stroke([w.x + s * w.r, w.yTop, z2 + 0.008, w.x + s * w.r, w.yShoe, z2 + 0.008], drawn, 2, "ink");
      }
      // Casing shoe triangles (textbook symbol!)
      const sh = w.r * 0.7;
      for (const s of [-1, 1]) {
        const x0 = w.x + s * (w.r + wall * 0.9);
        kit.stroke([x0, w.yShoe, z2 + 0.01, x0 + s * sh, w.yShoe, z2 + 0.01, x0, w.yShoe + sh * 1.1, z2 + 0.01], drawn, 1.8, "ink");
      }
    }
    // Open / perforated screen below shoe
    if (w.open > 1e-4) {
      for (const s of [-1, 1]) {
        kit.stroke([w.x + s * w.r, w.yShoe, z2 + 0.008, w.x + s * w.r, w.yBot, z2 + 0.008], drawn, 1.8, "ink", true);
      }
      const slots = Math.max(3, Math.min(14, Math.round(w.open / (w.r * 0.85))));
      for (let i = 1; i < slots; i++) {
        const y = w.yBot + (w.open * i) / slots;
        // Perforation ticks pointing into the formation
        for (const s of [-1, 1]) {
          kit.stroke([w.x + s * w.r * 0.85, y, z2 + 0.01, w.x + s * w.r * 1.7, y, z2 + 0.01], drawn * 0.9, 1.6, "ink");
        }
      }
      kit.stroke([w.x - w.r, w.yBot, z2 + 0.008, w.x + w.r, w.yBot, z2 + 0.008], drawn, 2, "ink");
    }
    // Surface wellhead flange
    kit.put(G.box(), scaled(mul(kit.m, atM([w.x, w.yTop + headH * 0.45, z2 + 0.006])), headW, headH * 0.9, 0.004), drawn, 0, flatly(darkMetal), darkMetal);
    kit.stroke([w.x - headW / 2, w.yTop, z2 + 0.01, w.x + headW / 2, w.yTop, z2 + 0.01], drawn, 2.2, "ink");
  }

  // Animated flow chevrons inside the borehole when flow is set (including at t = 0)
  const hasFlow = p.flow !== undefined && raw.flow !== 0 && num(p.on, e, 1) > 0;
  const flow = num(p.flow, e, 0);
  if (hasFlow && Number.isFinite(flow)) {
    // In a well with a water level nothing flows through the air above it
    const total = Math.max(1e-6, (w.yLevel ?? w.yTop) - w.yBot);
    const gap = Math.max(0.45, w.r * 3.6);
    const n = Math.max(1, Math.min(30, Math.round(total / gap)));
    const dir = flow < 0 ? -1 : 1;
    const zFlow = flat > 0.5 ? z2 + 0.012 : z3 + w.r * 1.15;
    const c = fluidCol;
    const cone = G.cone(kit.sides(8, 14));
    for (let k = 0; k < n; k++) {
      let s = (k / n) * total + flow;
      s -= Math.floor(s / total) * total;
      const edge = clamp(Math.min(s, total - s) / (w.r * 1.2), 0, 1);
      if (edge < 0.08) continue;
      const y = w.yBot + s;
      const ch = w.r * 1.35 * edge;
      kit.put(cone, mul(kit.m, along([w.x, y - dir * ch * 0.5, zFlow], [0, dir, 0], 1, [w.r * 1.15 * edge, ch, w.r * 0.4])), alpha, 0, flatly(c), c);
    }
  }

  const side = (raw.side as string | undefined) ?? "top";
  kit.words([w.x, w.yTop + headH + 0.14, flat > 0.5 ? z2 + 0.04 : z3 + w.r + 0.06], side);
}

/** The inside of a pipe above its water. */
function emptyBore(w: ReturnType<typeof wellSpan>, wide: number, z: number, alpha: number, kit: GroundKit): void {
  const air: RGB = kit.theme.dark ? [0.085, 0.092, 0.1] : [1, 1, 1];
  kit.put(G.box(), scaled(mul(kit.m, atM([w.x, (w.yTop + w.yBot) / 2, z])), wide, w.yTop - w.yBot, 0.004), alpha, 0, flatly(air), air);
}

/** A narrow open pipe that shows how high the water of a layer stands. */
function drawPipe(node: CNode, e: Env, kit: GroundKit): void {
  const { raw } = node;
  const { theme, flat, alpha } = kit;
  const w = wellSpan(node, e, kit.nodeOf);
  const level = w.yLevel ?? w.yTop;
  const [solid, drawn] = [alpha * (1 - flat), alpha * flat];
  const tone = (raw.tone as Tone | undefined) ?? "cold";
  const water = kit.shade ?? theme.tones[tone];
  const steel = theme.dark ? onDark(materials.steel.color) : materials.steel.color;
  const z = 0.03;
  const z3 = w.attached ? w.depth / 2 : 0;
  const tall = w.yTop - w.yBot;
  if (solid > 0) {
    const rod = G.rod(kit.sides(12, 24));
    const tube = (y0: number, y1: number, r: number) => mul(kit.m, along([w.x, (y0 + y1) / 2, z3], [0, 1, 0], 1, [2 * r, y1 - y0, 2 * r]));
    if (level - w.yBot > 1e-4) kit.put(rod, tube(w.yBot, level, w.r * 0.74), solid, 0, { ...painted, rough: 0.25 }, water);
    kit.put(rod, tube(w.yShoe, w.yTop, w.r), solid * 0.42, 0, materials.glass, steel, true);
    const rings = Math.max(2, Math.min(8, Math.round(w.open / (w.r * 1.4))));
    if (w.open > 1e-4) for (let i = 0; i <= rings; i++) {
      const y = w.yBot + (w.open * i) / rings;
      kit.put(rod, tube(y - w.r * 0.12, y + w.r * 0.12, w.r), solid, 0, materials.steel, steel);
    }
    kit.put(rod, tube(w.yTop - w.r * 0.2, w.yTop + w.r * 0.2, w.r * 1.12), solid, 0, materials.steel, steel);
  }
  if (drawn > 0) {
    emptyBore(w, w.r * 2, z - 0.002, drawn, kit);
    if (level - w.yBot > 1e-4) kit.put(G.box(), scaled(mul(kit.m, atM([w.x, (level + w.yBot) / 2, z])), w.r * 2, level - w.yBot, 0.004), drawn, 0, flatly(water), water);
    for (const s of [-1, 1]) {
      const x = w.x + s * w.r;
      kit.stroke([x, w.yTop, z + 0.006, x, w.yShoe, z + 0.006], drawn, 1.8, "ink");
      if (w.open < 1e-4) continue;
      // Slots where the water comes in
      const slots = Math.max(2, Math.min(8, Math.round(w.open / (w.r * 1.3))));
      for (let i = 0; i < slots; i++) {
        const y = w.yBot + (w.open * (i + 0.5)) / slots;
        kit.stroke([x - w.r * 0.35, y, z + 0.006, x + w.r * 0.35, y, z + 0.006], drawn, 1.5, "ink");
      }
    }
    kit.stroke([w.x - w.r, w.yBot, z + 0.006, w.x + w.r, w.yBot, z + 0.006], drawn, 1.8, "ink");
  }
  const side = (raw.side as string | undefined) ?? "top";
  const [lx, ly] = side === "left" ? [-w.r * 1.3, -Math.min(0.2, tall / 2)] : side === "right" ? [w.r * 1.3, -Math.min(0.2, tall / 2)] : [0, side === "bottom" ? -tall - 0.1 : 0.1];
  kit.words([w.x + lx, w.yTop + ly, flat > 0.5 ? z + 0.04 : z3 + w.r + 0.04], side);
}

/** Hull cross-section outline in local hull coordinates (origin at keel centre). */
function hullOutline(shape: string, w: number, h: number): [number, number][] {
  const hw = w / 2;
  if (shape === "barge") return [[-hw, 0], [hw, 0], [hw, h], [-hw, h]];
  if (shape === "sub") {
    const pts: [number, number][] = [];
    const n = 24;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push([Math.cos(a) * hw, h / 2 + Math.sin(a) * (h / 2)]);
    }
    return pts;
  }
  // Classic ship/boat cross-section: flat bottom, rounded bilges, gently flared sides, deck
  return [
    [-hw * 0.62, 0], [hw * 0.62, 0], [hw * 0.84, h * 0.12], [hw * 0.94, h * 0.34],
    [hw, h], [-hw, h], [-hw * 0.94, h * 0.34], [-hw * 0.84, h * 0.12],
  ];
}

function drawHull(node: CNode, e: Env, kit: GroundKit): void {
  const { raw } = node;
  const { theme, flat, alpha } = kit;
  const H = hullFrame(node, e, kit.nodeOf);
  const shape = (raw.shape as string | undefined) ?? "ship";
  const [solid, drawn] = [alpha * (1 - flat), alpha * flat];
  const matName = (raw.material as MaterialName | undefined) ?? "steel";
  const mat = materials[matName];
  const bodyCol = kit.shade ?? (theme.dark ? onDark(mat.color) : mat.color);
  const fill2d = theme.dark ? pale(bodyCol, true, 0.35) : pale(bodyCol, false, 0.45);
  const pts = hullOutline(shape, H.w, H.h);
  // Local-to-world matrix for the heeled hull (positive heel = clockwise)
  const ch = Math.cos(H.heel);
  const sh = Math.sin(H.heel);
  const hullM = mul(kit.m, Float64Array.of(ch, -sh, 0, 0, sh, ch, 0, 0, 0, 0, 1, 0, H.x, H.yKeel, 0, 1));
  const zFace = flat > 0.5 ? 0.03 : H.l / 2 + 0.025;

  if (solid > 0) {
    kit.put(G.extrude(pts, [], H.l), hullM, solid * 0.88, 0, mat, bodyCol);
    // Subtle cabin/bridge detail on ship deck in 3D for unmistakable silhouette
    if (shape === "sub") {
      kit.put(G.box(), scaled(mul(hullM, atM([0, H.h * 1.12, 0])), H.w * 0.18, H.h * 0.32, H.l * 0.35), solid, H.h * 0.03, mat, bodyCol);
    }
  }
  if (drawn > 0) {
    kit.put(G.extrude(pts, [], 0.004), mul(hullM, atM([0, 0, 0.022])), drawn, 0, flatly(fill2d), fill2d);
    if (shape === "sub") {
      const tw = H.w * 0.1;
      const th = H.h * 0.28;
      const tower: [number, number][] = [[-tw, H.h * 0.96], [tw, H.h * 0.96], [tw, H.h * 0.96 + th], [-tw, H.h * 0.96 + th]];
      kit.put(G.extrude(tower, [], 0.004), mul(hullM, atM([0, 0, 0.022])), drawn, 0, flatly(fill2d), fill2d);
      const tPts = [...tower, tower[0]].flatMap(([a, b]) => H.toWorld(a, b, zFace));
      kit.stroke(tPts, drawn, 2.2, "ink");
    }
    const ring = [...pts, pts[0]].flatMap(([a, b]) => H.toWorld(a, b, zFace));
    kit.stroke(ring, drawn, 2.4, "ink");
    // Centreline of the hull (dashed, tilted with heel — essential for metacentre & stability!)
    const cl0 = H.toWorld(0, -H.h * 0.08, zFace + 0.002);
    const cl1 = H.toWorld(0, H.h * 1.12, zFace + 0.002);
    kit.stroke([...cl0, ...cl1], drawn * 0.45, 1.2, "muted", true);
  }

  // Waterline across the hull + inverted-triangle waterline mark
  const wlSpan = H.w * 0.78;
  kit.stroke([H.x - wlSpan, H.yWL, zFace + 0.004, H.x + wlSpan, H.yWL, zFace + 0.004], alpha * 0.9, 1.8, "cold", true);
  const ms = Math.max(0.14, Math.min(0.26, H.w * 0.1));
  drawWaterMark(H.x + wlSpan * 0.78, H.yWL, zFace + 0.005, ms, alpha, kit, "cold");

  // Centre of gravity G and Centre of buoyancy B markers
  const mr = Math.max(0.065, Math.min(0.13, Math.min(H.w, H.h) * 0.095));
  const bgCol: RGB = theme.dark ? [0.05, 0.05, 0.05] : [1, 1, 1];
  const marker = (pt: V3, tone: Tone, ringOnly = false) => {
    const q: V3 = [pt[0], pt[1], zFace + 0.01];
    const c = theme.tones[tone];
    if (flat > 0.5) {
      kit.put(G.rod(kit.sides(14, 24)), mul(kit.m, along(q, [0, 0, 1], 1, [2.3 * mr, 0.004, 2.3 * mr])), alpha, 0, flatly(bgCol), bgCol);
      kit.put(G.rod(kit.sides(14, 24)), mul(kit.m, along([q[0], q[1], q[2] + 0.003], [0, 0, 1], 1, [1.65 * mr, 0.004, 1.65 * mr])), alpha, 0, flatly(c), c);
      if (ringOnly) {
        kit.put(G.rod(kit.sides(12, 20)), mul(kit.m, along([q[0], q[1], q[2] + 0.006], [0, 0, 1], 1, [0.8 * mr, 0.004, 0.8 * mr])), alpha, 0, flatly(bgCol), bgCol);
      }
    } else {
      kit.put(G.ball(kit.sides(12, 24)), scaled(mul(kit.m, atM(q)), 2 * mr, 2 * mr, 2 * mr), alpha, 0, { ...painted, glow: 0.4 }, c);
    }
  };
  marker(H.cg, "force", false);
  marker(H.cb, "cold", true);

  // Place G and B labels on opposite sides so they never overlap even when close
  const gRight = H.cg[0] >= H.cb[0];
  const off = mr * 1.9;
  kit.tag([H.cg[0] + (gRight ? off : -off), H.cg[1], zFace + 0.04], gRight ? "right" : "left", "G", "force", "G");
  kit.tag([H.cb[0] + (gRight ? -off : off), H.cb[1], zFace + 0.04], gRight ? "left" : "right", "B", "cold", "B");

  // Optional hull name above the deck
  const side = (raw.side as string | undefined) ?? "top";
  const topPt = H.toWorld(0, H.h + (shape === "sub" ? H.h * 0.36 : 0.14), zFace + 0.04);
  kit.words(topPt, side);
}

function drawOrbit(node: CNode, e: Env, kit: GroundKit): void {
  const { p, raw } = node;
  const { theme, flat, alpha } = kit;
  const layerNode = typeof raw.layer === "string" ? kit.nodeOf(raw.layer) : undefined;
  if (!layerNode) return;
  const L = shifted(layerOf(layerNode, e, kit.nodeOf), ...relXY(node, layerNode, e));
  const cols = clamp(Math.round(num(p.cols, e, 5)), 1, 16);
  const depthsList = Array.isArray(p.depths) ? (p.depths as Fn[]).map((f) => f(e)) : null;
  const rows = depthsList ? depthsList.length : clamp(Math.round(num(p.rows, e, 4)), 1, 12);
  spend(e, rows * cols * 48);

  const tone = (raw.tone as Tone | undefined) ?? "accent";
  const beadCol = kit.shade ?? theme.tones[tone];
  const ringTone: Tone = tone === "accent" ? "cold" : tone;
  const r = Math.max(0.028, num(p.r, e, Math.max(kit.u * 0.68, Math.min(0.084, L.width * 0.0075))));
  const z = flat > 0.5 ? 0.025 : L.depth / 2 + 0.028;
  const ballGeo = G.ball(kit.sides(10, 18));
  const segs = kit.sides(20, 36);

  for (let c = 0; c < cols; c++) {
    const x0 = L.cx + (cols === 1 ? 0 : L.width * (-0.38 + (0.76 * c) / (cols - 1)));
    const yTop = L.meanTopAt(x0);
    const yBot = L.botAt(x0);
    const H = yTop - yBot;
    if (!(H > 0.1)) continue;
    for (let row = 0; row < rows; row++) {
      const d = depthsList ? depthsList[row] : H * (0.14 + (0.74 * row) / Math.max(1, rows - 1));
      if (d < 0 || d > H + 1e-4) continue;
      const y0 = yTop - d;
      const rx = Math.max(0, evalXYD(node, p.rx, e, x0, y0, d));
      const ry = Math.max(0, p.ry ? evalXYD(node, p.ry, e, x0, y0, d) : rx);
      const phase = p.phase ? evalXYD(node, p.phase, e, x0, y0, d) : 0;
      if (!Number.isFinite(rx + ry + phase)) continue;

      // Orbit ellipse ring (drawn when large enough to see)
      if (Math.max(rx, ry) > r * 0.2) {
        const pts: number[] = [];
        for (let k = 0; k <= segs; k++) {
          const a = (k / segs) * Math.PI * 2;
          pts.push(x0 + Math.cos(a) * rx, y0 + Math.sin(a) * ry, z - 0.004);
        }
        kit.stroke(pts, alpha * 0.58, 1.45, ringTone);
      }

      // Particle position: matches surface wave eta = A*cos(k*x - w*t) with clockwise orbits
      const px = x0 - rx * Math.sin(phase);
      const py = y0 + ry * Math.cos(phase);

      // Subtle radius spoke from rest centre to bead so phase and shrinking radius read at a glance
      if (Math.hypot(px - x0, py - y0) > r * 0.5) {
        kit.stroke([x0, y0, z - 0.002, px, py, z - 0.002], alpha * 0.45, 1.2, tone);
      }
      kit.put(ballGeo, scaled(mul(kit.m, atM([px, py, z])), 2 * r, 2 * r, 2 * r), alpha, 0, { ...painted, glow: 0.35 + 0.65 * flat }, beadCol);
    }
  }
  const yMid = (L.meanTopAt(L.cx) + L.botAt(L.cx)) / 2;
  kit.words([L.cx, yMid, z + 0.04], (raw.side as string | undefined) ?? "right");
}

function drawSeepage(node: CNode, e: Env, kit: GroundKit): void {
  const { p, raw } = node;
  const { theme, flat, alpha } = kit;
  const layerNode = typeof raw.layer === "string" ? kit.nodeOf(raw.layer) : undefined;
  if (!layerNode) return;
  const L = shifted(layerOf(layerNode, e, kit.nodeOf), ...relXY(node, layerNode, e));
  const count = clamp(Math.round(num(p.lines, e, 6)), 1, 20);
  const beads = clamp(Math.round(num(p.beads, e, 4)), 0, 16);
  const from = (raw.from as string | undefined) ?? "left";
  const moved = num(p.moved, e, 0);
  const tone = (raw.tone as Tone | undefined) ?? "cold";
  const c = kit.shade ?? theme.tones[tone];
  const r = Math.max(0.025, num(p.r, e, Math.max(kit.u * 0.65, Math.min(0.085, L.width * 0.009))));
  const z = flat > 0.5 ? 0.024 : L.depth / 2 + 0.026;
  const field = p.field as Fn[];
  const hw = L.width / 2;
  const [xLo, xHi] = [L.cx - hw, L.cx + hw];
  const steps = kit.sides(48, 84);
  const stepLen = Math.max(L.width, 4) / steps;
  spend(e, count * steps * 24);

  const inside = (x: number, y: number) => x >= xLo - 1e-4 && x <= xHi + 1e-4 && y >= L.botAt(x) - 1e-4 && y <= L.topAt(x) + 1e-4;
  const dirAt = (x: number, y: number): [number, number] | null => {
    const d = Math.max(0, L.topAt(x) - y);
    const vx = evalXYD(node, field[0], e, x, y, d);
    const vy = evalXYD(node, field[1], e, x, y, d);
    const m = Math.hypot(vx, vy);
    return Number.isFinite(m) && m > 1e-7 ? [vx / m, vy / m] : null;
  };

  // Seed starting points strictly inside the named layer
  const seeds: [number, number][] = [];
  const seedEdge = (sx: number, n: number) => {
    const yt = L.topAt(sx);
    const yb = L.botAt(sx);
    if (yt - yb < 0.06) return;
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      seeds.push([sx, yb + (yt - yb) * (0.1 + 0.8 * f)]);
    }
  };
  if (from === "left") seedEdge(xLo + 0.04, count);
  else if (from === "right") seedEdge(xHi - 0.04, count);
  else if (from === "edges") {
    const half = Math.max(1, Math.ceil(count / 2));
    seedEdge(xLo + 0.04, half);
    seedEdge(xHi - 0.04, Math.max(1, count - half));
  } else if (from === "bottom" || from === "top") {
    for (let i = 0; i < count; i++) {
      const f = (i + 0.5) / count;
      const sx = L.cx - hw * 0.88 + L.width * 0.88 * f;
      const yt = L.topAt(sx);
      const yb = L.botAt(sx);
      if (yt - yb < 0.06) continue;
      seeds.push([sx, from === "bottom" ? yb + Math.min(0.06, (yt - yb) * 0.1) : yt - Math.min(0.06, (yt - yb) * 0.1)]);
    }
  }

  const cone = G.cone(kit.sides(8, 14));
  const ball = G.ball(kit.sides(8, 14));
  const look = { ...painted, glow: 0.35 + 0.65 * flat };
  let labelAt: V3 | null = null;

  for (let sIdx = 0; sIdx < seeds.length; sIdx++) {
    const pts: V3[] = [[seeds[sIdx][0], seeds[sIdx][1], z]];
    const dists: number[] = [0];
    let prevDir: [number, number] | null = null;
    for (let k = 0; k < steps; k++) {
      const q = pts[k];
      const d0 = dirAt(q[0], q[1]);
      if (!d0) break;
      // Stop cleanly at sinks where direction reverses sharply
      if (prevDir && d0[0] * prevDir[0] + d0[1] * prevDir[1] < -0.2) break;
      const dm = dirAt(q[0] + d0[0] * stepLen * 0.5, q[1] + d0[1] * stepLen * 0.5);
      if (!dm) break;
      const nx = q[0] + dm[0] * stepLen;
      const ny = q[1] + dm[1] * stepLen;
      if (!inside(nx, ny)) {
        // Clip last step to layer boundary so lines meet contacts cleanly
        const hx = clamp(nx, xLo, xHi);
        const hy = clamp(ny, L.botAt(hx), L.topAt(hx));
        const seg = Math.hypot(hx - q[0], hy - q[1]);
        if (seg > 1e-3) {
          pts.push([hx, hy, z]);
          dists.push(dists[k] + seg);
        }
        break;
      }
      pts.push([nx, ny, z]);
      dists.push(dists[k] + stepLen);
      prevDir = dm;
    }
    const S = dists.at(-1)!;
    if (pts.length < 2 || S < 0.08) continue;
    if (!labelAt) labelAt = pts[pts.length >> 1];
    kit.stroke(pts.flat(), alpha * 0.58, 1.5, tone);

    // Moving droplets / direction cones along each seepage line
    if (beads > 0) {
      for (let b = 0; b < beads; b++) {
        let s = (b / beads) * S + moved + (sIdx * 0.37 * S) / beads;
        s -= Math.floor(s / S) * S;
        const edge = clamp(Math.min(s, S - s) / (r * 2), 0, 1);
        if (edge < 0.08) continue;
        let i = 0;
        while (i + 2 < dists.length && dists[i + 1] < s) i++;
        const f = (s - dists[i]) / (dists[i + 1] - dists[i] || 1);
        const q: V3 = [
          pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f,
          pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f,
          z + 0.004,
        ];
        const d = unit(sub(pts[i + 1], pts[i]));
        if (b % 2 === 0) {
          const ch = r * 2.5 * edge;
          kit.put(cone, mul(kit.m, along([q[0] - d[0] * ch * 0.5, q[1] - d[1] * ch * 0.5, q[2]], d, 1, [r * 1.9 * edge, ch, r * 0.8])), alpha, 0, look, c);
        } else {
          kit.put(ball, scaled(mul(kit.m, atM(q)), 1.5 * r * edge, 1.5 * r * edge, 1.5 * r * edge), alpha, 0, look, c);
        }
      }
    }
  }
  if (labelAt) kit.words(labelAt, (raw.side as string | undefined) ?? "top");
}

// ------------------------------------------------------------------ the vocabulary

/** Where a node is when no port is named */
const MAIN: Record<string, string> = { well: "top", piezometer: "top", hull: "waterline" };

export const earth: Vocab = {
  name: "Earth and sea",
  types: {
    stratum: {
      doc: "A layer of rock, soil or fluid in a cross-section, with a textbook pattern and its name inside. Its ports are top, mid, bottom, left and right.",
      fields: {
        kind: req(one(["sand", "clay", "rock", "water", "oil", "gas", "air"], "Material and textbook hatch pattern")),
        under: node(["stratum", "water"], "Name of the stratum or water directly above this layer"),
        above: node(["stratum", "water"], "Name of the stratum directly below this layer"),
        top: expr("Top elevation, may be a formula of x for folds and faults"),
        bottom: expr("Bottom elevation, may be a formula of x"),
        thick: expr("Thickness, may be a formula of x. 1.5 by default"),
        without: node(["slices"], "Name of `slices` that is taken out of the top of this layer, so that it can move away"),
        width: expr("Width of the cross-section. Inherited from under/above, or 10"),
        depth: expr("Depth in z for the 3d block. Inherited from under/above, or 2.4"),
        side: one(["center", "left", "right"], "Where its name sits inside the layer, center by default"),
        ...SHADE, opacity: expr("0 to 1"),
      },
      locals: ["x"], start: { kind: "sand", width: 1, thick: 0.25, depth: 0.3 },
    },
    water: {
      doc: "A sea surface with waves by formula, a groundwater table across layers, or the pressure level of a confined layer. Its ports are top, mid, bottom, left and right.",
      fields: {
        kind: one(["sea", "table", "pressure"], "sea: water body down to the seabed. table: groundwater table, a dashed line with an inverted triangle. pressure: how high the water of a confined layer would stand in a pipe, a solid line above that layer"),
        level: expr("Still-water level or phreatic elevation, may be a formula of x. 0 by default"),
        wave: expr("Surface wave displacement above level, as a formula of x and t"),
        above: node(["stratum"], "Name of the seabed stratum directly below the water"),
        across: node(["stratum"], "Name of the stratum that a water table crosses, or whose pressure a pressure level shows. Gives the width"),
        bottom: expr("Bottom elevation for a sea without an above stratum"),
        thick: expr("Water depth below level when neither above nor bottom is set. 3 by default"),
        width: expr("Width across x. Inherited from above/across, or 10"),
        depth: expr("Depth in z in 3d. Inherited from above/across, or 2.4"),
        mark: expr("x position of the triangle mark, and of the label"),
        dash: f("bool", "Dashed line. A water table is dashed by default, a pressure level is solid"),
        line: expr("Thickness of the line in pixels, 2.4 for a water table and 3.2 for a pressure level by default"),
        tone: one(TONES, "cold by default, accent for a pressure level"),
        side: one(["center", "left", "right", "top", "bottom"], "Where its label sits"),
        ...SHADE, opacity: expr("0 to 1"),
      },
      locals: ["x"], start: { kind: "sea", width: 1, level: 0, thick: 0.4, depth: 0.3 },
    },
    well: {
      doc: "A borehole or well with steel casing and an open or perforated bottom part that attaches to named layers. Give `level` for the water that stands in it. Its ports are top, shoe, open, bottom, and level when it has one.",
      fields: {
        x: expr("Horizontal position in the cross-section, 0 by default"),
        from: node(["stratum", "water"], "Name of the top layer where the wellhead sits"),
        to: node(["stratum", "water"], "Name of the target layer the well reaches"),
        top: expr("Wellhead elevation, overrides from"),
        bottom: expr("Bottom elevation, overrides to and depth"),
        depth: expr("Penetration below to's top (or below wellhead when to is omitted)"),
        into: expr("Fraction of the target layer thickness to penetrate (0 to 1, 0.65 by default)"),
        open: expr("Length of the open or perforated part at the bottom"),
        r: expr("Borehole radius, 0.16 by default"),
        flow: expr("Fluid travel inside the borehole: positive flows up, negative injects down"),
        on: expr("Its flow arrows show only while this is above 0, such as a pumping rate. 1 by default"),
        level: expr("Elevation of the water surface inside the well. Above it the well is empty. Without it the well is full"),
        reads: node(["water"], "Name of the water whose level stands in the well, in place of `level`"),
        tone: one(TONES, "Fluid colour, cold by default"),
        side: one(["top", "left", "right", "bottom"], "Where its label stands, top by default"),
        ...SHADE, opacity: expr("0 to 1"),
      },
      oneOf: [["level", "reads"]],
      start: { top: 0.3, bottom: -0.3, open: 0.2, r: 0.03 },
    },
    piezometer: {
      doc: "A narrow observation pipe that stands in a layer and shows how high the water there rises. It is open only at its lower end. Its ports are top, level, open and bottom.",
      fields: {
        x: expr("Horizontal position in the cross-section, 0 by default"),
        to: req(node(["stratum", "water"], "Name of the layer whose water it shows")),
        reads: node(["water"], "Name of the water table or pressure level that stands in it. By default the one `across` its layer, when there is only one"),
        level: expr("Elevation of the water in it, in place of `reads`"),
        from: node(["stratum", "water"], "Name of the layer at the ground. By default the highest one above `to`"),
        height: expr("How far it stands out of the ground, 0.35 by default"),
        top: expr("Elevation of its upper end, overrides from and height"),
        into: expr("How far it reaches into its layer, as a fraction of the thickness from 0 to 1, 0.5 by default"),
        bottom: expr("Elevation of its lower end, overrides into"),
        open: expr("Length of the open part at its lower end"),
        r: expr("Radius of the pipe, 0.09 by default"),
        tone: one(TONES, "Colour of the water, cold by default"),
        side: one(["top", "left", "right", "bottom"], "Where its label stands, top by default"),
        ...SHADE, opacity: expr("0 to 1"),
      },
      oneOf: [["level", "reads"]],
      words: "observation well standpipe pressure head manometer",
      with: { sand: { type: "stratum", kind: "sand", width: 1, thick: 0.25, depth: 0.3 } }, start: { to: "sand", level: 0.08, height: 0.15, r: 0.02 },
    },
    slices: slicesType,
    hull: {
      doc: "A floating or sunken hull with waterline, centre of gravity (G) and centre of buoyancy (B). Its ports are cg, cb, keel, deck and waterline.",
      fields: {
        on: node(["water", "stratum"], "Name of the water or stratum whose surface sets the waterline"),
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
      start: { width: 0.45, height: 0.22, draft: 0.12, shape: "ship" },
    },
    orbit: {
      doc: "Water particles moving in wave orbits inside a named water or stratum layer. Formulas may use x, y and d (depth below mean surface).",
      fields: {
        layer: req(node(["water", "stratum"], "Name of the water or stratum layer that holds the particles")),
        rows: expr("Number of depth rows, 4 by default"),
        cols: expr("Number of columns across the layer, 5 by default"),
        depths: list(expr("Depth below the layer's mean surface"), "Explicit depths instead of evenly spaced rows", { min: 1 }),
        rx: req(expr("Horizontal orbit semi-axis, may use x, y and d")),
        ry: expr("Vertical orbit semi-axis, may use x, y and d. Equals rx by default"),
        phase: expr("Orbit phase in radians (e.g. k*x - w*t), may use x, y and d"),
        r: expr("Radius of each particle bead"),
        tone: one(TONES, "accent by default"),
        side: side("Where its label sits"),
        ...SHADE, opacity: expr("0 to 1"),
      },
      locals: ["x", "y", "d"], with: { sea: { type: "water", kind: "sea", width: 1, level: 0, thick: 0.4, depth: 0.3 } }, start: { layer: "sea", rows: 3, cols: 4, rx: "0.06*exp(-3*d)", phase: "8*x - t" },
    },
    seepage: {
      doc: "Streamlines and moving droplets seeping through a named stratum or water layer. Field formulas may use x, y and d (depth below top).",
      fields: {
        layer: req(node(["stratum", "water"], "Name of the stratum or water layer the fluid seeps through")),
        field: req(f("point", "Seepage velocity [vx, vy] at (x, y) with depth d")),
        from: one(["left", "right", "edges", "bottom", "top"], "Boundary where streamlines start, left by default"),
        lines: expr("Number of streamlines, 6 by default"),
        beads: expr("Moving droplets per line, 4 by default"),
        moved: expr("Distance droplets have travelled along each line, t by default"),
        r: expr("Radius of droplets"),
        tone: one(TONES, "cold by default"),
        side: side("Where its label sits"),
        ...SHADE, opacity: expr("0 to 1"),
      },
      locals: ["x", "y", "d"], with: { sand: { type: "stratum", kind: "sand", width: 1, thick: 0.25, depth: 0.3 } }, start: { layer: "sand", field: [1, 0], from: "left", lines: 4, beads: 3, moved: "t" },
    },
  },
  plan: (doc) => (_, raw) => {
    if (raw.type === "seepage" && raw.moved === undefined) return { ...raw, moved: "t" };
    if (raw.type !== "piezometer") return raw;
    const out: SceneNode = { ...raw };
    if (raw.level === undefined && raw.reads === undefined) {
      const levels = Object.keys(doc.nodes).filter((id) => doc.nodes[id].type === "water" && doc.nodes[id].across === raw.to);
      if (levels.length === 1) out.reads = levels[0];
    }
    if (raw.from === undefined && raw.top === undefined) {
      const seen = new Set<string>();
      let up = raw.to as string;
      while (!seen.has(up) && typeof doc.nodes[up]?.under === "string") {
        seen.add(up);
        up = doc.nodes[up].under as string;
      }
      if (doc.nodes[up]?.type === "stratum") out.from = up;
    }
    return out;
  },
  compile: (n, c) => {
    c.followAll();
    if (n.type === "piezometer" && n.raw.level === undefined && n.raw.reads === undefined) {
      const levels = Object.keys(c.doc.nodes).filter((id) => c.doc.nodes[id].type === "water" && c.doc.nodes[id].across === n.raw.to);
      c.err(c.path, "A piezometer needs the level of the water in it", levels.length ? `Several levels are drawn across "${String(n.raw.to)}": give \`reads\`, one of ${levels.join(", ")}` : `Give \`level\`, an elevation, or draw { "type": "water", "kind": "pressure", "across": "${String(n.raw.to)}", "level": … }`);
    }
    if (n.type === "slices") compileSlices(n, c);
  },
  ports: (n) => groundPorts(n.type, n.raw),
  place: (n, port, e) => groundPort(n, port ?? MAIN[n.type] ?? "mid", e, (id) => n.all.get(id)) ?? { at: [0, 0, 0] },
  draw: (n, kit) => drawGround(n, kit.e, {
    ...kit, nodeOf: (id) => n.all.get(id),
    tag: (at, side, text, tone, key) => kit.say(at, side, text, { tone, key }),
    wordsAt: (at, side, tone) => kit.say(at, side, undefined, { key: "in", tone }),
  }),
};
