/**
 * Everyday physical parts that combine into models across high school and engineering:
 * open filling buckets, spinning wheels/gears/impellers, and high-speed particle streams/clouds.
 */
import type { Env, Fn } from "./expr.ts";
import { expr, obj, one, PAINT, req, side, text, vec, type Fields } from "./form.ts";
import * as G from "./geo.ts";
import { colorAt, finishOf, materials, onDark, painted, type MapName, type RGB, type Surface, type Tone } from "./look.ts";
import { clamp, mul, type M4 } from "./math.ts";
import type { CNode, Draw, End, Props, Vocab } from "./vocab.ts";

// ------------------------------------------------------------------ zero-alloc transform & colour helpers

const M_LOCAL = new Float64Array(16);
const M_WORLD = new Float64Array(16);
const RGB_SCRATCH: RGB = [0, 0, 0];
const PTS_SCRATCH: number[] = [];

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
  },
  compile(n, c) {
    if (n.type === "bucket" && n.raw.markLabel !== undefined) {
      n.p.markLabel = c.say(n.raw.markLabel as string, `${c.path}.markLabel`);
    }
  },
  ports(n) {
    if (n.type === "bucket") return BUCKET_PORTS;
    return undefined;
  },
  place(n, port, e) {
    if (n.type === "bucket") return bucketPlace(n, port, e);
    return undefined;
  },
  draw(n, kit) {
    if (n.type === "bucket") drawBucket(n, kit);
  },
};
