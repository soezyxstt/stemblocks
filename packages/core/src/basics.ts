/**
 * Everyday physical parts that combine into models across high school and engineering:
 * open filling buckets, spinning wheels/gears/impellers, and high-speed particle streams/clouds.
 */
import type { Env, Fn } from "./expr.ts";
import { expr, f, obj, one, PAINT, req, side, text, vec, type Fields } from "./form.ts";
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
      const sa = clamp(num(n.p.spoutAt, e, 0.85), 0.05, 0.96);
      const spLen = Math.min(0.45, w * 0.25);
      return { at: [sgn * (hw + spLen), -hh + sa * h, 0], out: [sgn, 0, 0] };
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
  const pad = Math.min(0.05, Math.min(w, h) * 0.03);
  const innerW = Math.max(0.02, w - 2 * pad);
  const innerD = Math.max(0.02, d - 2 * pad);
  const usable = Math.max(0.01, h - pad * 1.4);
  const solid = alpha * (1 - flat);
  const drawn = alpha * flat;

  const tone: Tone = kit.tone ?? (n.raw.tone as Tone | undefined) ?? "cold";
  const liquidColor: RGB = kit.shade ?? theme.tones[tone];
  const liquidLook: Surface = n.raw.finish ? (finishOf(n.raw.finish) ?? painted) : { rough: 0.25, metal: 0, glow: flat ? 0.35 : 0.12 };
  const liquidAlpha = alpha * (round ? 0.82 : 0.88);
  const wallColor: RGB = theme.dark ? GLASS_DARK : GLASS_LIGHT;
  const glassLook: Surface = { rough: 0.08, metal: 0, glow: 0 };
  const wallT = Math.min(0.045, Math.min(w, h) * 0.025);

  // 1. Liquid fill (single level or stacked layers)
  const layers = n.p.layers as Props | undefined;
  let topY = -hh + pad;
  const mapName = (n.raw.map as MapName | undefined) ?? "thermal";
  const rng = n.p.range as Fn[] | undefined;
  const rLo = rng ? num(rng[0], e, 0) : 0;
  const rHi = rng ? num(rng[1], e, 1) : 1;
  const rSpan = rHi - rLo || 1;
  const seg = sides(14, 28);

  if (layers) {
    const count = Math.max(0, Math.min(64, Math.round(num(layers.count, e, 0))));
    const iSlot = n.scope.slots.get("i");
    const hasCol = !!layers.color;
    for (let k = 0; k < count; k++) {
      if (iSlot !== undefined) e[iSlot] = k;
      const frac = Math.max(0, num(layers.height, e, 0));
      const lh = Math.min(frac * usable, hh - pad * 0.4 - topY);
      if (lh > 1e-4) {
        let col: RGB = liquidColor;
        if (hasCol) {
          const cv = num(layers.color, e, k);
          col = colorAt(mapName, (cv - rLo) / rSpan, RGB_SCRATCH, 0);
        }
        const cy = topY + lh * 0.5;
        if (round) {
          setTS(M_LOCAL, 0, cy, 0, innerW, lh, innerD);
          put(G.rod(seg), mul(m, M_LOCAL, M_WORLD), liquidAlpha, 0, liquidLook, col);
        } else {
          setTS(M_LOCAL, 0, cy, -0.01, innerW, lh, innerD);
          put(G.box(), mul(m, M_LOCAL, M_WORLD), liquidAlpha, 0.002, liquidLook, col);
        }
        topY += lh;
      }
    }
  } else {
    const lvl = clamp(num(n.p.level, e, 0.5), 0, 1);
    const fh = lvl * usable;
    if (fh > 1e-4) {
      const cy = -hh + pad + fh * 0.5;
      if (round) {
        setTS(M_LOCAL, 0, cy, 0, innerW, fh, innerD);
        put(G.rod(seg), mul(m, M_LOCAL, M_WORLD), liquidAlpha, 0, liquidLook, liquidColor);
      } else {
        setTS(M_LOCAL, 0, cy, -0.01, innerW, fh, innerD);
        put(G.box(), mul(m, M_LOCAL, M_WORLD), liquidAlpha, 0.004, liquidLook, liquidColor);
      }
      topY = -hh + pad + fh;
    }
  }

  // Surface meniscus / optional wave curve
  if (topY > -hh + pad + 1e-4) {
    const zSurf = flat > 0.5 ? 0.04 : innerD * 0.5 + 0.01;
    if (n.p.wave) {
      const pxSlot = n.scope.slots.get("px");
      const steps = sides(12, 24);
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
  const spout = n.raw.spout as "left" | "right" | undefined;
  const sa = spout ? clamp(num(n.p.spoutAt, e, 0.85), 0.08, 0.95) : 0;
  const spY = -hh + sa * h;
  const spGap = Math.min(0.18, h * 0.08);
  const spLen = Math.min(0.45, w * 0.25);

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

  // Crisp U-profile outline (full opacity in 2D, subtle rim framing in 3D)
  const edgeAlpha = drawn + solid * 0.35;
  const edgeW = num(n.p.wall, e, 3.2);
  const zLine = flat > 0.5 ? 0.06 : d * 0.5 + 0.01;
  if (edgeAlpha > 0.01) {
    if (!spout) {
      PTS_SCRATCH.length = 0;
      PTS_SCRATCH.push(-hw, hh, zLine, -hw, -hh, zLine, hw, -hh, zLine, hw, hh, zLine);
      stroke(PTS_SCRATCH, edgeAlpha, edgeW, "ink");
    } else if (spout === "right") {
      PTS_SCRATCH.length = 0;
      PTS_SCRATCH.push(-hw, hh, zLine, -hw, -hh, zLine, hw, -hh, zLine, hw, spY - spGap * 0.5, zLine, hw + spLen, spY - spGap * 0.5, zLine);
      stroke(PTS_SCRATCH, edgeAlpha, edgeW, "ink");
      PTS_SCRATCH.length = 0;
      PTS_SCRATCH.push(hw, hh, zLine, hw, spY + spGap * 0.5, zLine, hw + spLen, spY + spGap * 0.5, zLine);
      stroke(PTS_SCRATCH, edgeAlpha, edgeW, "ink");
    } else {
      PTS_SCRATCH.length = 0;
      PTS_SCRATCH.push(-hw - spLen, spY - spGap * 0.5, zLine, -hw, spY - spGap * 0.5, zLine, -hw, -hh, zLine, hw, -hh, zLine, hw, hh, zLine);
      stroke(PTS_SCRATCH, edgeAlpha, edgeW, "ink");
      PTS_SCRATCH.length = 0;
      PTS_SCRATCH.push(-hw, hh, zLine, -hw, spY + spGap * 0.5, zLine, -hw - spLen, spY + spGap * 0.5, zLine);
      stroke(PTS_SCRATCH, edgeAlpha, edgeW, "ink");
    }
  }

  // 3. Optional target mark line
  if (n.p.mark) {
    const mk = clamp(num(n.p.mark, e, 0.75), 0, 1);
    const my = -hh + pad + mk * usable;
    PTS_SCRATCH.length = 0;
    PTS_SCRATCH.push(-hw * 0.96, my, zLine + 0.01, hw * 0.96, my, zLine + 0.01);
    stroke(PTS_SCRATCH, alpha * 0.8, 1.8, "ink", true);
    if (n.p.markLabel) kit.say([hw + 0.08, my, zLine], "right", n.p.markLabel, { key: ":mark", tone: "muted", size: 0.85 });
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
  const seg = sides(18, 36);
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
    // Outer rim / tire
    setTRzS(M_LOCAL, 0, 0, 0, angle, r, r, thick);
    put(unitRingGeo(innerR / r, seg), mul(base, M_LOCAL, M_WORLD), alpha, 0, mainLook, mainColor);
    if (kind === "tire") {
      // Metallic inner rim band
      const rimInner = Math.max(hubR, innerR * 0.8);
      setTRzS(M_LOCAL, 0, 0, 0, angle, innerR, innerR, thick * 0.85);
      put(unitRingGeo(rimInner / innerR, seg), mul(base, M_LOCAL, M_WORLD), alpha, 0, materials.aluminium, metalColor);
    }
    // Spokes
    const spokeLen = Math.max(0.01, innerR - hubR * 0.6);
    const spokeW = Math.max(0.025, r * 0.055);
    const spokeT = thick * 0.65;
    const step = (Math.PI * 2) / count;
    for (let k = 0; k < count; k++) {
      const a = angle + k * step;
      const isMark = mark && k === 0;
      const mid = hubR * 0.6 + spokeLen * 0.5;
      setTRzS(M_LOCAL, mid * Math.cos(a), mid * Math.sin(a), 0, a, spokeLen, isMark ? spokeW * 1.35 : spokeW, spokeT);
      put(G.box(), mul(base, M_LOCAL, M_WORLD), alpha, 0.003, isMark ? painted : materials.steel, isMark ? accentColor : spokeColor);
    }
    // Hub
    if (hubR > 0.01) {
      setTS(M_LOCAL, 0, 0, 0, hubR, hubR, thick * 1.15);
      put(unitDiscGeo(sides(12, 24)), mul(base, M_LOCAL, M_WORLD), alpha, 0, materials.steel, metalColor);
    }
  } else if (kind === "blades") {
    const bladeLen = Math.max(0.05, r - hubR * 0.7);
    const bladeW = Math.max(0.03, r * 0.11);
    const step = (Math.PI * 2) / count;
    for (let k = 0; k < count; k++) {
      const a = angle + k * step;
      const isMark = mark && k === 0;
      const mid = hubR * 0.7 + bladeLen * 0.5;
      setTRzS(M_LOCAL, mid * Math.cos(a), mid * Math.sin(a), 0, a, bladeLen, bladeW, thick);
      put(G.box(), mul(base, M_LOCAL, M_WORLD), alpha, 0.008, isMark ? painted : mainLook, isMark ? accentColor : mainColor);
    }
    if (hubR > 0.01) {
      setTS(M_LOCAL, 0, 0, 0, hubR, hubR, thick * 1.25);
      put(unitDiscGeo(sides(12, 24)), mul(base, M_LOCAL, M_WORLD), alpha, 0, materials.steel, metalColor);
    }
  } else if (kind === "gear") {
    setTRzS(M_LOCAL, 0, 0, 0, angle, r, r, thick);
    put(unitGearGeo(count, hubR / r), mul(base, M_LOCAL, M_WORLD), alpha, 0, mainLook, mainColor);
    if (mark) {
      const mr = r * 0.6;
      const dotR = Math.max(0.04, r * 0.09);
      setTS(M_LOCAL, mr * Math.cos(angle), mr * Math.sin(angle), thick * 0.52, dotR, dotR, thick * 0.14);
      put(unitDiscGeo(14), mul(base, M_LOCAL, M_WORLD), alpha, 0, painted, accentColor);
    }
  } else {
    // Solid disc with crisp radial reference line & optional rim spot
    setTRzS(M_LOCAL, 0, 0, 0, angle, r, r, thick);
    put(unitDiscGeo(seg), mul(base, M_LOCAL, M_WORLD), alpha, 0, mainLook, mainColor);
    if (hubR > 0.01) {
      setTS(M_LOCAL, 0, 0, 0, hubR * 0.7, hubR * 0.7, thick * 1.16);
      put(unitDiscGeo(sides(10, 20)), mul(base, M_LOCAL, M_WORLD), alpha, 0, materials.iron, theme.dark ? onDark(materials.iron.color) : materials.iron.color);
    }
    if (mark) {
      const zTop = thick * 0.52;
      const barLen = r * 0.78;
      setTRzS(M_LOCAL, barLen * 0.5 * Math.cos(angle), barLen * 0.5 * Math.sin(angle), zTop, angle, barLen, Math.max(0.03, r * 0.07), thick * 0.1);
      put(G.box(), mul(base, M_LOCAL, M_WORLD), alpha, 0, painted, accentColor);
      const dotR = Math.max(0.04, r * 0.1);
      setTS(M_LOCAL, r * 0.8 * Math.cos(angle), r * 0.8 * Math.sin(angle), zTop + 0.005, dotR, dotR, thick * 0.12);
      put(unitDiscGeo(14), mul(base, M_LOCAL, M_WORLD), alpha, 0, painted, accentColor);
    }
  }

  // Subtle rim highlight in 2D flat mode so dark wheels keep a clean outline
  if (flat > 0.5 && kind !== "blades" && kind !== "gear") {
    const nSeg = 32;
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
  },
  compile(n, c) {
    if (n.type === "bucket" && n.raw.markLabel !== undefined) {
      n.p.markLabel = c.say(n.raw.markLabel as string, `${c.path}.markLabel`);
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
  },
};
