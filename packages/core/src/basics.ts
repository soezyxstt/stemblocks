/**
 * Everyday physical parts that combine into models across high school and engineering:
 * open filling buckets, spinning wheels/gears/impellers, and high-speed particle streams/clouds.
 */
import { rand, type Env, type Fn } from "./expr.ts";
import { expr, f, obj, one, PAINT, place, req, side, text, vec, type Fields } from "./form.ts";
import * as G from "./geo.ts";
import { colorAt, finishOf, materials, onDark, painted, type MapName, type MaterialName, type RGB, type Surface, type Tone } from "./look.ts";
import { clamp, mul, type M4, type V3 } from "./math.ts";
import type { CNode, Draw, End, Props, Vocab } from "./vocab.ts";

// ------------------------------------------------------------------ zero-alloc transform & colour helpers

const M_LOCAL = new Float64Array(16);
const M_WORLD = new Float64Array(16);
const M_AXIS = new Float64Array(16);
const M_BASE = new Float64Array(16);
const RGB_SCRATCH: RGB = [0, 0, 0];
const SPOUT_RGB: RGB = [0, 0, 0];
const PTS_SCRATCH: number[] = [];

/** Static basis rotation placing local z onto the chosen wheel axis. */
function axisBase(m: M4, axis: string | undefined, out: M4): M4 {
  if (axis === "x") {
    // Rotate +90 deg about Y: local z -> +x, local x -> -z, local y -> +y
    M_AXIS[0] = 0; M_AXIS[1] = 0; M_AXIS[2] = -1; M_AXIS[3] = 0;
    M_AXIS[4] = 0; M_AXIS[5] = 1; M_AXIS[6] = 0;  M_AXIS[7] = 0;
    M_AXIS[8] = 1; M_AXIS[9] = 0; M_AXIS[10] = 0; M_AXIS[11] = 0;
    M_AXIS[12] = 0; M_AXIS[13] = 0; M_AXIS[14] = 0; M_AXIS[15] = 1;
    return mul(m, M_AXIS, out);
  }
  if (axis === "y") {
    // Rotate -90 deg about X: local z -> +y, local y -> -z, local x -> +x
    M_AXIS[0] = 1; M_AXIS[1] = 0;  M_AXIS[2] = 0; M_AXIS[3] = 0;
    M_AXIS[4] = 0; M_AXIS[5] = 0;  M_AXIS[6] = -1; M_AXIS[7] = 0;
    M_AXIS[8] = 0; M_AXIS[9] = 1;  M_AXIS[10] = 0; M_AXIS[11] = 0;
    M_AXIS[12] = 0; M_AXIS[13] = 0; M_AXIS[14] = 0; M_AXIS[15] = 1;
    return mul(m, M_AXIS, out);
  }
  return m;
}

/** Writes translation + non-uniform scale into `out` without allocating. */
function setTS(out: M4, tx: number, ty: number, tz: number, sx: number, sy: number, sz: number): M4 {
  out[0] = sx; out[1] = 0;  out[2] = 0;  out[3] = 0;
  out[4] = 0;  out[5] = sy; out[6] = 0;  out[7] = 0;
  out[8] = 0;  out[9] = 0;  out[10] = sz; out[11] = 0;
  out[12] = tx; out[13] = ty; out[14] = tz; out[15] = 1;
  return out;
}

/** Writes translation + Z rotation + scale into `out` without allocating. */
function setTRzS(out: M4, tx: number, ty: number, tz: number, rz: number, sx: number, sy: number, sz: number): M4 {
  const c = Math.cos(rz), s = Math.sin(rz);
  out[0] = c * sx;  out[1] = s * sx;  out[2] = 0;  out[3] = 0;
  out[4] = -s * sy; out[5] = c * sy;  out[6] = 0;  out[7] = 0;
  out[8] = 0;       out[9] = 0;       out[10] = sz; out[11] = 0;
  out[12] = tx;     out[13] = ty;     out[14] = tz; out[15] = 1;
  return out;
}

const num = (f: Fn | undefined, e: Env, d: number): number => {
  if (!f) return d;
  const v = f(e);
  return Number.isFinite(v) ? v : d;
};

const GLASS_DARK: RGB = [0.76, 0.85, 0.9];
const GLASS_LIGHT: RGB = [0.55, 0.65, 0.72];

/** Cached unit open-top cylindrical cup (outer radius 0.5, height 1, centred at y = 0). */
function roundShellGeo(seg: number): G.Geo {
  return G.lathe(
    [[0, -0.5], [0.5, -0.5], [0.5, 0.5], [0.47, 0.5], [0.47, -0.47], [0, -0.47]],
    0,
    Math.PI * 2,
    seg,
  );
}

// ------------------------------------------------------------------ bucket

const BUCKET_PORTS = ["top", "bottom", "left", "right", "surface", "mark", "spout"] as const;

function bucketDims(n: CNode, e: Env): [number, number, number] {
  const s = n.p.size as Fn[] | undefined;
  const w = Math.max(0.1, s ? num(s[0], e, 2) : 2);
  const h = Math.max(0.1, s ? num(s[1], e, 2.4) : 2.4);
  const round = n.raw.shape === "round";
  const d = Math.max(0.05, s && n.raw.size && (n.raw.size as unknown[]).length >= 3 ? num(s[2], e, round ? w : 0.4) : round ? w : 0.4);
  return [w, h, d];
}

function bucketFillHeight(n: CNode, e: Env, h: number): number {
  const pad = Math.min(0.06, h * 0.025);
  const usable = Math.max(0.01, h - pad * 1.4);
  const layers = n.p.layers as Props | undefined;
  if (layers) {
    const count = Math.max(0, Math.min(64, Math.round(num(layers.count, e, 0))));
    const iSlot = n.scope.slots.get("i");
    let total = 0;
    for (let k = 0; k < count; k++) {
      if (iSlot !== undefined) e[iSlot] = k;
      total += Math.max(0, num(layers.height, e, 0));
    }
    return clamp(total, 0, 1) * usable;
  }
  return clamp(num(n.p.level, e, 0.5), 0, 1) * usable;
}

function bucketPlace(n: CNode, port: string | undefined, e: Env): End | null {
  const [w, h] = bucketDims(n, e);
  const hw = w / 2, hh = h / 2;
  const pad = Math.min(0.06, h * 0.025);
  switch (port) {
    case undefined: return { at: [0, 0, 0] };
    case "top": return { at: [0, hh, 0], out: [0, 1, 0] };
    case "bottom": return { at: [0, -hh, 0], out: [0, -1, 0] };
    case "left": return { at: [-hw, 0, 0], out: [-1, 0, 0] };
    case "right": return { at: [hw, 0, 0], out: [1, 0, 0] };
    case "surface": {
      const fh = bucketFillHeight(n, e, h);
      return { at: [0, -hh + pad + fh, 0], out: [0, 1, 0] };
    }
    case "mark": {
      const mk = clamp(num(n.p.mark, e, 0.75), 0, 1);
      return { at: [hw, -hh + pad + mk * (h - pad * 1.4), 0], out: [1, 0, 0] };
    }
    case "spout": {
      const sgn = n.raw.spout === "left" ? -1 : 1;
      const sa = clamp(num(n.p.spoutAt, e, 0.85), 0.03, 0.95);
      const spGap = Math.min(0.28, h * 0.08);
      const spY = Math.max(-hh + spGap * 0.5, -hh + sa * h);
      const spLen = Math.min(0.65, w * 0.32);
      return { at: [sgn * (hw + spLen), spY, 0], out: [sgn, 0, 0] };
    }
    default: return null;
  }
}

function drawBucket(n: CNode, kit: Draw): void {
  const { e, m, theme, alpha, flat, sides, put, stroke } = kit;
  if (alpha < 0.004) return;
  const [w, h, d] = bucketDims(n, e);
  const hw = w / 2, hh = h / 2;
  const round = n.raw.shape === "round";
  const wallT = Math.min(0.045, Math.min(w, h) * 0.025);
  const is2d = flat > 0.5;
  // In 2D flat mode liquid touches walls and floor flush behind the wall outline; in 3D it sits inside the walls.
  const padX = is2d ? 0 : round ? wallT * 1.1 : wallT * 0.85;
  const padY = is2d ? 0 : wallT * 0.85;
  const innerW = Math.max(0.02, w - 2 * padX);
  const innerD = Math.max(0.02, d - 2 * padX);
  const floorY = -hh + padY;
  const usable = Math.max(0.01, h - padY * 1.15);
  const solid = alpha * (1 - flat);
  const drawn = alpha * flat;

  const tone: Tone = kit.tone ?? (n.raw.tone as Tone | undefined) ?? "cold";
  const liquidColor: RGB = kit.shade ?? theme.tones[tone];
  const liquidLook: Surface = n.raw.finish ? (finishOf(n.raw.finish) ?? painted) : is2d ? painted : { rough: 0.25, metal: 0, glow: 0.12 };
  const liquidAlpha = alpha * (round && !is2d ? 0.85 : 1);
  const wallColor: RGB = theme.dark ? GLASS_DARK : GLASS_LIGHT;
  const glassLook: Surface = { rough: 0.08, metal: 0, glow: 0 };

  const spout = n.raw.spout as "left" | "right" | undefined;
  const sa = spout ? clamp(num(n.p.spoutAt, e, 0.85), 0.03, 0.95) : 0;
  const spGap = Math.min(0.28, h * 0.08);
  const spY = Math.max(-hh + spGap * 0.5, -hh + sa * h);
  const spLen = Math.min(0.65, w * 0.32);

  // 1. Liquid fill (single level or stacked layers)
  const layers = n.p.layers as Props | undefined;
  let topY = floorY;
  const mapName = (n.raw.map as MapName | undefined) ?? "thermal";
  const rng = n.p.range as Fn[] | undefined;
  const rLo = rng ? num(rng[0], e, 0) : 0;
  const rHi = rng ? num(rng[1], e, 1) : 1;
  const rSpan = rHi - rLo || 1;
  const seg = sides(20, 48);
  let spoutCol: RGB = liquidColor;
  let hasSpoutCol = false;

  if (layers) {
    const count = Math.max(0, Math.min(64, Math.round(num(layers.count, e, 0))));
    const iSlot = n.scope.slots.get("i");
    const hasCol = !!layers.color;
    for (let k = 0; k < count; k++) {
      if (iSlot !== undefined) e[iSlot] = k;
      const frac = Math.max(0, num(layers.height, e, 0));
      const lh = Math.min(frac * usable, hh - padY * 0.2 - topY);
      if (lh > 1e-4) {
        let col: RGB = liquidColor;
        if (hasCol) {
          const cv = num(layers.color, e, k);
          col = colorAt(mapName, (cv - rLo) / rSpan, RGB_SCRATCH, 0);
        }
        if (spout && (!hasSpoutCol || (topY <= spY && topY + lh >= spY))) {
          SPOUT_RGB[0] = col[0]; SPOUT_RGB[1] = col[1]; SPOUT_RGB[2] = col[2];
          spoutCol = SPOUT_RGB;
          hasSpoutCol = true;
        }
        const cy = topY + lh * 0.5;
        if (round) {
          setTS(M_LOCAL, 0, cy, 0, innerW, lh, innerD);
          put(G.rod(seg), mul(m, M_LOCAL, M_WORLD), liquidAlpha, 0, liquidLook, col);
        } else {
          setTS(M_LOCAL, 0, cy, -0.01, innerW, lh, innerD);
          put(G.box(), mul(m, M_LOCAL, M_WORLD), liquidAlpha, 0, liquidLook, col);
        }
        topY += lh;
      }
    }
  } else {
    const lvl = clamp(num(n.p.level, e, 0.5), 0, 1);
    const fh = lvl * usable;
    if (fh > 1e-4) {
      const cy = floorY + fh * 0.5;
      if (round) {
        setTS(M_LOCAL, 0, cy, 0, innerW, fh, innerD);
        put(G.rod(seg), mul(m, M_LOCAL, M_WORLD), liquidAlpha, 0, liquidLook, liquidColor);
      } else {
        setTS(M_LOCAL, 0, cy, -0.01, innerW, fh, innerD);
        put(G.box(), mul(m, M_LOCAL, M_WORLD), liquidAlpha, 0, liquidLook, liquidColor);
      }
      topY = floorY + fh;
    }
  }

  // Fill the side spout cleanly whenever liquid reaches its opening
  if (spout && topY > spY - spGap * 0.5 + 1e-4) {
    const sgn = spout === "left" ? -1 : 1;
    const fillBot = spY - spGap * 0.5;
    const fillTop = Math.min(spY + spGap * 0.5, topY);
    const fillH = Math.max(0.004, fillTop - fillBot);
    const overlap = 0.03;
    setTS(M_LOCAL, sgn * (hw + (spLen - overlap) * 0.5), (fillBot + fillTop) * 0.5, -0.01, spLen + overlap, fillH, is2d ? innerD : spGap * 0.72);
    put(G.box(), mul(m, M_LOCAL, M_WORLD), liquidAlpha, 0, liquidLook, spoutCol);
  }

  // Surface meniscus / optional wave curve
  if (topY > floorY + 1e-4) {
    const zSurf = is2d ? 0.04 : innerD * 0.5 + 0.01;
    if (n.p.wave) {
      const pxSlot = n.scope.slots.get("px");
      const steps = sides(16, 28);
      PTS_SCRATCH.length = 0;
      for (let k = 0; k <= steps; k++) {
        const s = k / steps;
        if (pxSlot !== undefined) e[pxSlot] = s;
        const dy = num(n.p.wave, e, 0);
        PTS_SCRATCH.push(-innerW * 0.5 + innerW * s, topY + dy, zSurf);
      }
      stroke(PTS_SCRATCH, alpha * 0.9, 2.2, tone, false, liquidColor);
    } else if (drawn > 0.01) {
      PTS_SCRATCH.length = 0;
      PTS_SCRATCH.push(-innerW * 0.5, topY, zSurf, innerW * 0.5, topY, zSurf);
      stroke(PTS_SCRATCH, drawn * 0.85, 2, tone, false, liquidColor);
    }
  }

  // 2. Container walls (2D U-outline + 3D translucent shell)

  if (solid > 0.004) {
    if (round) {
      setTS(M_LOCAL, 0, 0, 0, w, h, d);
      put(roundShellGeo(seg), mul(m, M_LOCAL, M_WORLD), solid * 0.24, 0, glassLook, wallColor, true);
    } else {
      // Bottom, left, right, back translucent panels
      setTS(M_LOCAL, 0, -hh + wallT * 0.5, 0, w, wallT, d);
      put(G.box(), mul(m, M_LOCAL, M_WORLD), solid * 0.85, 0.005, materials.steel, theme.dark ? onDark(materials.steel.color) : materials.steel.color);
      setTS(M_LOCAL, -hw + wallT * 0.5, 0, 0, wallT, h, d);
      put(G.box(), mul(m, M_LOCAL, M_WORLD), solid * 0.35, 0.004, glassLook, wallColor, true);
      setTS(M_LOCAL, hw - wallT * 0.5, 0, 0, wallT, h, d);
      put(G.box(), mul(m, M_LOCAL, M_WORLD), solid * 0.35, 0.004, glassLook, wallColor, true);
      setTS(M_LOCAL, 0, 0, -d * 0.5 + wallT * 0.3, w - wallT, h - wallT, wallT * 0.6);
      put(G.box(), mul(m, M_LOCAL, M_WORLD), solid * 0.18, 0, glassLook, wallColor, true);
    }
    if (spout) {
      const sgn = spout === "left" ? -1 : 1;
      setTS(M_LOCAL, sgn * (hw + spLen * 0.5), spY, 0, spLen, spGap, spGap);
      put(G.box(), mul(m, M_LOCAL, M_WORLD), solid * 0.75, 0.005, materials.steel, theme.dark ? onDark(materials.steel.color) : materials.steel.color);
    }
  }

  // Crisp U-profile outline in 2D flat mode
  const edgeW = num(n.p.wall, e, 3.2);
  const zLine = flat > 0.5 ? 0.06 : d * 0.5 + 0.01;
  if (drawn > 0.01) {
    if (!spout) {
      PTS_SCRATCH.length = 0;
      PTS_SCRATCH.push(-hw, hh, zLine, -hw, -hh, zLine, hw, -hh, zLine, hw, hh, zLine);
      stroke(PTS_SCRATCH, drawn, edgeW, "ink");
    } else if (spout === "right") {
      PTS_SCRATCH.length = 0;
      PTS_SCRATCH.push(-hw, hh, zLine, -hw, -hh, zLine, hw, -hh, zLine, hw, spY - spGap * 0.5, zLine, hw + spLen, spY - spGap * 0.5, zLine);
      stroke(PTS_SCRATCH, drawn, edgeW, "ink");
      PTS_SCRATCH.length = 0;
      PTS_SCRATCH.push(hw, hh, zLine, hw, spY + spGap * 0.5, zLine, hw + spLen, spY + spGap * 0.5, zLine);
      stroke(PTS_SCRATCH, drawn, edgeW, "ink");
    } else {
      PTS_SCRATCH.length = 0;
      PTS_SCRATCH.push(-hw - spLen, spY - spGap * 0.5, zLine, -hw, spY - spGap * 0.5, zLine, -hw, -hh, zLine, hw, -hh, zLine, hw, hh, zLine);
      stroke(PTS_SCRATCH, drawn, edgeW, "ink");
      PTS_SCRATCH.length = 0;
      PTS_SCRATCH.push(-hw, hh, zLine, -hw, spY + spGap * 0.5, zLine, -hw - spLen, spY + spGap * 0.5, zLine);
      stroke(PTS_SCRATCH, drawn, edgeW, "ink");
    }
  }

  // 3. Optional target mark line
  if (n.p.mark) {
    const mk = clamp(num(n.p.mark, e, 0.75), 0, 1);
    const my = floorY + mk * usable;
    PTS_SCRATCH.length = 0;
    PTS_SCRATCH.push(-hw * 0.96, my, zLine + 0.01, hw * 0.96, my, zLine + 0.01);
    stroke(PTS_SCRATCH, alpha * 0.8, 1.8, "ink", true);
    if (n.p.markLabel) {
      const onLeft = spout === "right";
      kit.say([onLeft ? -hw - 0.1 : hw + 0.1, my, zLine], onLeft ? "left" : "right", n.p.markLabel, { key: ":mark", tone: "muted", size: 0.85 });
    }
  }

  kit.words([0, -hh - 0.14 * Math.max(0.8, h * 0.5), zLine], "bottom");
}

// ------------------------------------------------------------------ wheel

const WHEEL_PORTS = ["center", "top", "bottom", "left", "right", "rim", "mark"] as const;
const WHEEL_KINDS = ["spokes", "blades", "gear", "disc", "tire"] as const;
type WheelKind = (typeof WHEEL_KINDS)[number];

/** Quantised unit ring in x-y plane with thickness 1 along z. */
function unitRingGeo(ratio: number, seg: number): G.Geo {
  const q = Math.max(0.05, Math.min(0.95, Math.round(ratio * 40) / 40));
  return G.shape(`wring${seg},${q}`, () => G.extrude(G.circle(0, 0, 1, seg), [G.circle(0, 0, q, seg)], 1));
}

/** Unit solid disc in x-y plane with thickness 1 along z. */
function unitDiscGeo(seg: number): G.Geo {
  return G.shape(`wdisc${seg}`, () => G.extrude(G.circle(0, 0, 1, seg), [], 1));
}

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
  const { e, m, theme, alpha, flat, sides, put, stroke } = kit;
  if (alpha < 0.004) return;
  const r = Math.max(0.05, num(n.p.r, e, 1));
  const kind: WheelKind = (n.raw.kind as WheelKind | undefined) ?? "spokes";
  const angle = num(n.p.angle, e, 0);
  const thick = Math.max(0.02, num(n.p.thick, e, r * 0.16));
  const defaultCount = kind === "gear" ? 12 : kind === "blades" ? 8 : 6;
  const count = Math.max(1, Math.min(48, Math.round(num(n.p.count, e, defaultCount))));
  const hubR = Math.max(0, Math.min(r * 0.65, num(n.p.hub, e, kind === "blades" ? r * 0.24 : kind === "gear" ? r * 0.2 : r * 0.18)));
  const innerDefault = kind === "tire" ? r * 0.62 : r * 0.82;
  const innerR = Math.max(hubR, Math.min(r * 0.94, num(n.p.inner, e, innerDefault)));
  const mark = n.raw.mark !== undefined ? Boolean(n.raw.mark) : kind === "disc";

  const base = axisBase(m, n.raw.axis as string | undefined, M_BASE);
  const seg = sides(28, 72);
  const hubSeg = sides(20, 48);
  const matName = n.raw.material as MaterialName | undefined;
  const tone = kit.tone ?? (n.raw.tone as Tone | undefined);
  const mat = materials[matName ?? (kind === "tire" ? "rubber" : kind === "gear" ? "steel" : "graphite")];
  const own = !matName && (!!tone || !!kit.shade);
  const finish = n.raw.finish ? finishOf(n.raw.finish) : undefined;
  const mainLook: Surface = finish ?? (own ? painted : mat);
  const mainColor: RGB = kit.shade ?? (own ? theme.tones[tone ?? "ink"] : theme.dark ? onDark(mat.color) : mat.color);
  const metalColor: RGB = theme.dark ? onDark(materials.aluminium.color) : materials.aluminium.color;
  const accentColor: RGB = theme.tones.accent;
  const spokeColor: RGB = kind === "tire" ? metalColor : theme.tones.muted;

  if (kind === "spokes" || kind === "tire") {
    // Outer rim / tire (high-segment smooth circle on both outer and inner edges)
    setTRzS(M_LOCAL, 0, 0, 0, angle, r, r, thick);
    put(unitRingGeo(innerR / r, seg), mul(base, M_LOCAL, M_WORLD), alpha, 0, mainLook, mainColor);
    if (kind === "tire") {
      // Metallic inner rim band
      const rimInner = Math.max(hubR, innerR * 0.8);
      setTRzS(M_LOCAL, 0, 0, 0, angle, innerR, innerR, thick * 0.85);
      put(unitRingGeo(rimInner / innerR, seg), mul(base, M_LOCAL, M_WORLD), alpha, 0, materials.aluminium, metalColor);
    }
    // Spokes embedded firmly into both hub and rim so no gap ever shows from any 3D angle
    const spokeStart = hubR * 0.45;
    const spokeEnd = innerR + (r - innerR) * 0.35;
    const spokeLen = Math.max(0.01, spokeEnd - spokeStart);
    const spokeW = Math.max(0.025, r * 0.055);
    const spokeT = thick * 0.65;
    const step = (Math.PI * 2) / count;
    const mid = (spokeStart + spokeEnd) * 0.5;
    for (let k = 0; k < count; k++) {
      const a = angle + k * step;
      const isMark = mark && k === 0;
      setTRzS(M_LOCAL, mid * Math.cos(a), mid * Math.sin(a), 0, a, spokeLen, isMark ? spokeW * 1.35 : spokeW, spokeT);
      put(G.box(), mul(base, M_LOCAL, M_WORLD), alpha, 0.003, isMark ? painted : materials.steel, isMark ? accentColor : spokeColor);
    }
    // Hub
    if (hubR > 0.01) {
      setTS(M_LOCAL, 0, 0, 0, hubR, hubR, thick * 1.15);
      put(unitDiscGeo(hubSeg), mul(base, M_LOCAL, M_WORLD), alpha, 0, materials.steel, metalColor);
    }
  } else if (kind === "blades") {
    const bladeStart = hubR * 0.45;
    const bladeLen = Math.max(0.05, r - bladeStart);
    const bladeW = Math.max(0.03, r * 0.11);
    const step = (Math.PI * 2) / count;
    const mid = bladeStart + bladeLen * 0.5;
    for (let k = 0; k < count; k++) {
      const a = angle + k * step;
      const isMark = mark && k === 0;
      setTRzS(M_LOCAL, mid * Math.cos(a), mid * Math.sin(a), 0, a, bladeLen, bladeW, thick);
      put(G.box(), mul(base, M_LOCAL, M_WORLD), alpha, 0.008, isMark ? painted : mainLook, isMark ? accentColor : mainColor);
    }
    if (hubR > 0.01) {
      setTS(M_LOCAL, 0, 0, 0, hubR, hubR, thick * 1.25);
      put(unitDiscGeo(hubSeg), mul(base, M_LOCAL, M_WORLD), alpha, 0, materials.steel, metalColor);
    }
  } else if (kind === "gear") {
    setTRzS(M_LOCAL, 0, 0, 0, angle, r, r, thick);
    put(unitGearGeo(count, hubR / r), mul(base, M_LOCAL, M_WORLD), alpha, 0, mainLook, mainColor);
    if (mark) {
      const mr = r * 0.6;
      const dotR = Math.max(0.035, r * 0.09);
      setTS(M_LOCAL, mr * Math.cos(angle), mr * Math.sin(angle), thick * 0.52, dotR, dotR, thick * 0.14);
      put(unitDiscGeo(24), mul(base, M_LOCAL, M_WORLD), alpha, 0, painted, accentColor);
    }
  } else {
    // Solid disc with a clean dot near the edge so rotation reads clearly at any size
    setTRzS(M_LOCAL, 0, 0, 0, angle, r, r, thick);
    put(unitDiscGeo(seg), mul(base, M_LOCAL, M_WORLD), alpha, 0, mainLook, mainColor);
    if (hubR > 0.01) {
      setTS(M_LOCAL, 0, 0, 0, hubR * 0.65, hubR * 0.65, thick * 1.16);
      put(unitDiscGeo(hubSeg), mul(base, M_LOCAL, M_WORLD), alpha, 0, materials.iron, theme.dark ? onDark(materials.iron.color) : materials.iron.color);
    }
    if (mark) {
      const zTop = thick * 0.53;
      const dotR = Math.max(0.028, r * 0.14);
      const mr = r * 0.66;
      setTS(M_LOCAL, mr * Math.cos(angle), mr * Math.sin(angle), zTop, dotR, dotR, thick * 0.12);
      put(unitDiscGeo(24), mul(base, M_LOCAL, M_WORLD), alpha, 0, painted, accentColor);
    }
  }

  // Subtle rim highlight in 2D flat mode so dark wheels keep a clean outline
  if (flat > 0.5 && kind !== "blades" && kind !== "gear") {
    const nSeg = 64;
    PTS_SCRATCH.length = 0;
    const zRim = thick * 0.55;
    for (let k = 0; k <= nSeg; k++) {
      const a = (k / nSeg) * Math.PI * 2;
      const q = axisVec(n.raw.axis as string | undefined, r * Math.cos(a), r * Math.sin(a), zRim);
      PTS_SCRATCH.push(q[0], q[1], q[2]);
    }
    stroke(PTS_SCRATCH, alpha * 0.45, 1.5, "ink");
  }

  const lbl = axisVec(n.raw.axis as string | undefined, 0, -r - 0.14 * Math.max(0.8, r), 0);
  kit.words(lbl, "bottom");
}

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

function drawParticles(n: CNode, kit: Draw): void {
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

// ------------------------------------------------------------------ vocabulary export

const LAYER_FIELDS: Fields = {
  count: req(expr("Number of stacked layers, 1 to 64")),
  height: req(expr("Share of the bucket height for layer i (0 to count - 1)")),
  color: expr("Colour value for layer i, mapped through the node's `map` and `range`"),
};

export const basics: Vocab = {
  name: "Everyday parts",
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
        level: expr("Fill fraction from 0 to 1, 0.5 by default. Ignored when `layers` is given"),
        layers: obj(LAYER_FIELDS, "Stacked layers from the bottom up, using local variable i"),
        wave: expr("Surface wave offset in scene units, may use px from 0 to 1"),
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
      doc: "A turning wheel, flywheel, turbine impeller, gear, disc or tire whose spin is easy to read from its spokes, blades, teeth or mark. Ports: center, top, bottom, left, right, rim, mark.",
      start: { r: 0.7, kind: "spokes", count: 6, mark: true },
      words: "flywheel gear rotor impeller fan pulley tire disc spin",
      fields: {
        r: req(expr("Outer radius")),
        inner: expr("Inner radius of the rim, optional"),
        thick: expr("Thickness along the axis, 0.16*r by default"),
        kind: one(WHEEL_KINDS, "spokes, blades, gear, disc or tire. spokes by default"),
        count: expr("Number of spokes, blades or teeth"),
        angle: expr("Turn in radians, counter-clockwise"),
        axis: one(["x", "y", "z"], "Rotation axis, z by default"),
        hub: expr("Central hub radius, optional"),
        mark: f("bool", "Highlights one spoke, blade or rim spot in accent colour"),
        side: side("Where the label stands"),
        ...PAINT,
      },
    },
    particles: {
      doc: "Fast flowing, rising, bouncing or radiating particles (specks, bubbles, drops, gas, smoke) in one node. Formulas for `speed`, `r`, `color` and `tone` may use local `i`, `u` (0 to 1), `px` (0 to 1 along) and `py` (-0.5 to 0.5 across).",
      locals: ["i", "u", "px", "py"],
      sign: "dot",
      tone: "cold",
      start: { kind: "stream", from: [-1.4, 0, 0], to: [1.4, 0, 0], width: 0.7, count: 80, r: 0.045, speed: 1.4, tone: "cold" },
      words: "dots specks bubbles drops spray gas cloud smoke puff flow drift",
      fields: {
        kind: one(PARTICLE_KINDS, "stream: along a channel; rise: rising bubbles or falling drops; gas: bouncing inside a box; radial: spreading outward. stream by default"),
        count: expr("Number of particles, 60 by default, up to 1200"),
        from: place("Start of a stream, or source centre"),
        to: place("End of a stream"),
        width: expr("Width of a stream or reach of a radial burst, 0.8 by default"),
        size: vec("Box [width, height] or [width, height, depth] for gas or rise"),
        r: expr("Radius of each particle, 0.05 by default. May use u, px, py, i"),
        speed: expr("Speed (may use py for shear or px for variable-speed channels), 1 by default"),
        moved: expr("Distance or phase travelled so far, for state-driven motion without jumps"),
        spread: expr("Extra widening from u = 0 to u = 1, 0 by default"),
        grow: expr("Extra radius factor with u: r * (1 + grow * u), 0 by default"),
        gravity: expr("Downward parabolic bend at u = 1, 0 by default"),
        fade: f("bool", "Smoothly fades particles in and out near the ends"),
        seed: f("number", "Random seed, 1 by default"),
        side: side("Where the label stands"),
        ...PAINT,
      },
    },
  },
  compile(n, c) {
    if (n.type === "bucket" && n.raw.markLabel !== undefined) {
      n.p.markLabel = c.say(n.raw.markLabel as string, `${c.path}.markLabel`);
    }
    if (n.type === "particles") {
      if (n.raw.moved === undefined) c.deps.add(c.program.t);
      const localSlots = new Set(["i", "u", "px", "py"].map((k) => n.scope.slots.get(k)!));
      const pxSlot = n.scope.slots.get("px")!;
      const usesLocal = (src: unknown) => src !== undefined && c.slots(src).some((s) => localSlots.has(s));
      n.p.speedPerP = usesLocal(n.raw.speed);
      n.p.speedHasPx = n.raw.speed !== undefined && c.slots(n.raw.speed).includes(pxSlot);
      n.p.rPerP = usesLocal(n.raw.r);
      n.p.colPerP = usesLocal(n.raw.color);
      n.p.tonePerP = !!n.tone && c.slots(n.raw.tone).some((s) => localSlots.has(s));
    }
  },
  ports(n) {
    if (n.type === "bucket") return BUCKET_PORTS;
    if (n.type === "wheel") return WHEEL_PORTS;
    return undefined;
  },
  place(n, port, e) {
    if (n.type === "bucket") return bucketPlace(n, port, e);
    if (n.type === "wheel") return wheelPlace(n, port, e);
    return undefined;
  },
  draw(n, kit) {
    if (n.type === "bucket") drawBucket(n, kit);
    else if (n.type === "wheel") drawWheel(n, kit);
    else if (n.type === "particles") drawParticles(n, kit);
  },
};
