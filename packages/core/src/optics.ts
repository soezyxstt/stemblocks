/**
 * Optics: lenses (thin and thick with real radii), mirrors (plane and curved), prisms, slabs,
 * apertures (stops, masks, slits, gratings), screens, beam splitters, polarizers and wave plates,
 * optical fibres, eye, camera, optical objects, traced light rays (single, bundle, fan, principal
 * with real/virtual image construction, Snell refraction, TIR, dispersion, Fresnel power),
 * medium-aware wavefronts, and turning electromagnetic polarization waves.
 */
import { Scope, type Compiled, type Env, type Fn } from "./expr.ts";
import { expr, f, list, node, one, place, side, text, TONES, vec, type Fields } from "./form.ts";
import * as G from "./geo.ts";
import { materials, onDark, painted, rgb, type RGB, type Surface, type Tone } from "./look.ts";
import { along, apply, clamp, compose, cross, dot, ident, invert, len, mix, mul, scaled, sub, turn, unit, type M4, type V3 } from "./math.ts";
import { matrixOf } from "./place.ts";
import type { LineItem } from "./scene.ts";
import type { SceneNode, StemDoc, Text } from "./types.ts";
import type { CNode, Draw, End, NodeType, Row, Vocab, Work, Words } from "./vocab.ts";

const { PI, sin, cos, tan, asin, acos, atan2, sqrt, abs, min, max, floor, ceil } = Math;
const TAU = PI * 2;
const EPS = 1e-6;
const LAMBDA_D = 587.56;
const INV_D2 = 1 / (LAMBDA_D * LAMBDA_D);
const INV_FC = 1 / (486.13 * 486.13) - 1 / (656.27 * 656.27);
const SPECTRUM = [650, 610, 575, 530, 485, 450, 415] as const;

const OPTIC_TYPES = new Set([
  "object", "lens", "mirror", "prism", "slab", "aperture", "screen",
  "splitter", "polarizer", "fibre", "eye", "camera", "ray", "wavefront", "polarization",
]);

const MAX_SEGS = 4096;
const SEG_STRIDE = 11; // x0,y0, x1,y1, power, r,g,b, dashed, rayIdx, tir
const MAX_QUEUE = 512;
const Q_STRIDE = 15; // ox,oy, dx,dy, power, wl, nCur, depth, e0r,e0i,e1r,e1i, unpol, rayIdx, flags
const MAX_HITS = 512;
const HIT_STRIDE = 8; // screenElemIdx, x, y, yLoc, power, r, g, b
const MAX_NORMALS = 256;
const MAX_RAYS = 128;

// ------------------------------------------------------------------ colour & dispersion

const srgbToLin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** Converts a visible wavelength in nm (380..750) into linear RGB, readable on light or dark ground. */
export function wavelengthRGB(nm: number, dark: boolean, out: RGB = [0, 0, 0]): RGB {
  let r = 0, g = 0, b = 0;
  if (nm >= 380 && nm < 440) { r = -(nm - 440) / 60; b = 1; }
  else if (nm >= 440 && nm < 490) { g = (nm - 440) / 50; b = 1; }
  else if (nm >= 490 && nm < 510) { g = 1; b = -(nm - 510) / 20; }
  else if (nm >= 510 && nm < 580) { r = (nm - 510) / 70; g = 1; }
  else if (nm >= 580 && nm < 645) { r = 1; g = -(nm - 645) / 65; }
  else if (nm >= 645 && nm <= 780) { r = 1; }
  else if (nm < 380) { r = 0.55; b = 0.85; }
  else { r = 0.72; }
  const edge = nm < 420 ? 0.35 + 0.65 * clamp((nm - 380) / 40, 0, 1)
    : nm > 700 ? 0.35 + 0.65 * clamp((780 - nm) / 80, 0, 1) : 1;
  // Deepen bright yellow/green on light paper so rays keep strong contrast
  const gain = dark ? 1 : 0.76 - 0.14 * g * r;
  out[0] = srgbToLin(clamp(r * edge * gain, 0, 1));
  out[1] = srgbToLin(clamp(g * edge * gain, 0, 1));
  out[2] = srgbToLin(clamp(b * edge * gain, 0, 1));
  return out;
}

/** Cauchy dispersion n(lambda) anchored at n_d (587.56 nm). */
export function indexAt(nBase: number, abbe: number, dispB: number, lambdaNm: number): number {
  if (!(lambdaNm > 100)) return max(1, nBase);
  const dInv = 1 / (lambdaNm * lambdaNm) - INV_D2;
  if (dispB !== 0) return max(1, nBase + dispB * dInv);
  if (abbe > 0) return max(1, nBase + ((nBase - 1) / (abbe * INV_FC)) * dInv);
  return max(1, nBase);
}

/** Exact thick-lens Lensmaker effective focal length. r = 0 or huge means plano. */
export function thickLensFocal(r1: number, r2: number, thick: number, n: number): number {
  const c1 = abs(r1) > 1e-6 && abs(r1) < 1e6 ? 1 / r1 : 0;
  const c2 = abs(r2) > 1e-6 && abs(r2) < 1e6 ? 1 / r2 : 0;
  const invF = (n - 1) * (c1 - c2 + ((n - 1) * thick * c1 * c2) / max(n, 1e-6));
  return abs(invF) > 1e-9 ? 1 / invF : Infinity;
}

/** Exact thin-lens / mirror Gauss image calculation in world coordinates. */
export function gaussImage(
  objX: number, objYBase: number, objH: number,
  elX: number, elY: number, elCos: number, elSin: number,
  f: number, isMirror: boolean,
) {
  const dx = objX - elX;
  const dy = objYBase - elY;
  const xLoc = dx * elCos + dy * elSin;
  const yBaseLoc = -dx * elSin + dy * elCos;
  // Distance s is positive on the incoming side (-x local)
  const s = -xLoc;
  if (!Number.isFinite(f) || abs(f) < 1e-7 || abs(s) < 1e-7) {
    return { valid: false, real: false, s, sPrime: NaN, mag: NaN, baseX: NaN, baseY: NaN, tipX: NaN, tipY: NaN };
  }
  const denom = s - f;
  if (abs(denom) < 1e-7) {
    return { valid: false, real: false, s, sPrime: Infinity, mag: Infinity, baseX: NaN, baseY: NaN, tipX: NaN, tipY: NaN };
  }
  const sPrime = (s * f) / denom;
  const mag = -sPrime / s;
  const xi = isMirror ? -sPrime : sPrime;
  const yiBase = yBaseLoc;
  const yiTip = yBaseLoc + mag * objH;
  return {
    valid: true,
    real: sPrime > 0,
    s,
    sPrime,
    mag,
    baseX: elX + xi * elCos - yiBase * elSin,
    baseY: elY + xi * elSin + yiBase * elCos,
    tipX: elX + xi * elCos - yiTip * elSin,
    tipY: elY + xi * elSin + yiTip * elCos,
  };
}

// ------------------------------------------------------------------ 2D geometry intersections

type Hit = {
  t: number;
  x: number;
  y: number;
  nx: number; // outward unit normal in world space
  ny: number;
  elem: number;
  part: number; // sub-surface identifier
  yLoc: number; // local coordinate on surface
  n1: number; // inside/other index if relevant
  n2: number;
};

function makeHit(): Hit {
  return { t: Infinity, x: 0, y: 0, nx: 0, ny: 0, elem: -1, part: 0, yLoc: 0, n1: 1, n2: 1 };
}

/** Ray (ox,oy)+t*(dx,dy) vs segment (ax,ay)->(bx,by). Returns t or Infinity. */
function hitSegment(ox: number, oy: number, dx: number, dy: number, ax: number, ay: number, bx: number, by: number): number {
  const sx = bx - ax;
  const sy = by - ay;
  const denom = dx * sy - dy * sx;
  if (abs(denom) < 1e-12) return Infinity;
  const qx = ax - ox;
  const qy = ay - oy;
  const t = (qx * sy - qy * sx) / denom;
  if (t <= EPS) return Infinity;
  const u = (qx * dy - qy * dx) / denom;
  return u >= -1e-9 && u <= 1 + 1e-9 ? t : Infinity;
}

/** Local ray vs vertical segment at x = x0, y in [-hh, hh]. */
function hitVert(lox: number, loy: number, ldx: number, ldy: number, x0: number, hh: number): number {
  if (abs(ldx) < 1e-12) return Infinity;
  const t = (x0 - lox) / ldx;
  if (t <= EPS) return Infinity;
  const y = loy + t * ldy;
  return abs(y) <= hh + 1e-9 ? t : Infinity;
}

/** Local ray vs circular arc centred at (cx,cy) with radius R. Returns closest t > EPS passing test. */
function hitCircleArc(
  lox: number, loy: number, ldx: number, ldy: number,
  cx: number, cy: number, R: number,
  test: (hx: number, hy: number) => boolean,
): number {
  const fx = lox - cx;
  const fy = loy - cy;
  const b = fx * ldx + fy * ldy;
  const c = fx * fx + fy * fy - R * R;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const sq = sqrt(disc);
  const t1 = -b - sq;
  if (t1 > EPS && test(lox + t1 * ldx, loy + t1 * ldy)) return t1;
  const t2 = -b + sq;
  if (t2 > EPS && test(lox + t2 * ldx, loy + t2 * ldy)) return t2;
  return Infinity;
}

/** Fresnel reflectance for s and p polarizations. */
function fresnelReflect(n1: number, n2: number, cosI: number, cosT: number): [number, number] {
  const rsDen = n1 * cosI + n2 * cosT;
  const rpDen = n2 * cosI + n1 * cosT;
  const rs = rsDen > 1e-12 ? (n1 * cosI - n2 * cosT) / rsDen : 1;
  const rp = rpDen > 1e-12 ? (n2 * cosI - n1 * cosT) / rpDen : 1;
  return [rs * rs, rp * rp];
}

// ------------------------------------------------------------------ compiled optical system

type EvalNode = {
  id: string;
  type: string;
  group: string;
  // Compiled expression readers
  atFns: [Fn, Fn, Fn] | null;
  atRef: { id: string; port?: string } | null;
  fromRef: { id: string; port?: string } | null;
  fromFns: [Fn, Fn, Fn] | null;
  throughId: string | null;
  parentAt: [Fn, Fn, Fn][];
  parentRot: [Fn, Fn, Fn][];
  parentShow: Fn[];
  rotZ: Fn | null;
  angle: Fn | null;
  show: Fn | null;
  f: Fn | null;
  r: Fn | null;
  r1: Fn | null;
  r2: Fn | null;
  thick: Fn | null;
  height: Fn | null;
  width: Fn | null;
  size: Fn | [Fn, Fn] | null;
  n: Fn | null;
  nClad: Fn | null;
  abbe: Fn | null;
  disp: Fn | null;
  apex: Fn | null;
  open: Fn | null;
  offset: Fn | null;
  cover: Fn | null;
  count: Fn | null;
  spacing: Fn | null;
  slit: Fn | null;
  pitch: Fn | null;
  orders: Fn | null;
  reflect: Fn | null;
  axis: Fn | null;
  retard: Fn | null;
  length: Fn | null;
  tail: Fn | null;
  core: Fn | null;
  cladding: Fn | null;
  bend: Fn | null;
  pupil: Fn | null;
  sensor: Fn | null;
  aperture: Fn | null;
  spread: Fn | null;
  bounces: Fn | null;
  wl: Fn | null;
  wls: Fn[] | null;
  polAngle: Fn | null;
  // Static strings/flags
  kind: string;
  shape: string;
  side: string;
  thin: boolean;
  twoSided: boolean;
  jacket: boolean;
  spectrum: boolean;
  fresnel: boolean;
  virtual: boolean;
  image: boolean;
  dim: boolean;
  polKind: string;
  hasF: boolean;
  hasR: boolean;
  hasR12: boolean;
  hasSpread: boolean;
  hasWl: boolean;
  hasLength: boolean;
  // Evaluated mutable state (updated in-place per frame/change, zero allocation)
  vis: number;
  x: number;
  y: number;
  z: number;
  ang: number;
  c: number;
  s: number;
  vf: number;
  vr: number;
  vr1: number;
  vr2: number;
  vthick: number;
  vh: number;
  vw: number;
  vn: number;
  vnClad: number;
  vabbe: number;
  vdisp: number;
  vapex: number;
  vopen: number;
  voffset: number;
  vcover: number;
  vcount: number;
  vspacing: number;
  vslit: number;
  vpitch: number;
  vorders: number;
  vreflect: number;
  vaxis: number;
  vretard: number;
  vlength: number;
  vcore: number;
  vcladding: number;
  vbend: number;
  vpupil: number;
  vsensor: number;
  vaperture: number;
  // Precomputed prism vertices in world space (3 points)
  px0: number; py0: number; px1: number; py1: number; px2: number; py2: number;
  // Screen / eye / camera accumulated metrics
  hitCount: number;
  hitPower: number;
  hitYSum: number;
  hitYFirst: number;
  hitYMin: number;
  hitYMax: number;
};

type RayResult = {
  segCount: number;
  segs: Float64Array; // SEG_STRIDE per segment
  normCount: number;
  norms: Float64Array; // 4 per normal: x0, y0, x1, y1
  hitX: number;
  hitY: number;
  angle: number;
  incident: number;
  refract: number;
  deviation: number;
  power: number;
  bounces: number;
  tir: number;
  imgValid: boolean;
  imgReal: boolean;
  imgBaseX: number;
  imgBaseY: number;
  imgTipX: number;
  imgTipY: number;
  imgDist: number;
  imgMag: number;
  imgPower: number;
  rayCount: number;
  rayHitX: Float64Array;
  rayHitY: Float64Array;
  rayAngle: Float64Array;
  rayPower: Float64Array;
  hasScreenHit: boolean;
};

type OpticsRun = Work & {
  deps: Set<number>;
  slots: number[];
  prev: Float64Array;
  ready: boolean;
  nodes: EvalNode[];
  byId: Map<string, EvalNode>;
  rays: Map<string, RayResult>;
  queue: Float64Array;
  hit: Hit;
  hits: Float64Array;
  hitLen: number;
  rgbTmp: RGB;
  eval: (e: Env, dark?: boolean) => OpticsRun;
  lastDark: boolean;
};

function makeRayResult(): RayResult {
  return {
    segCount: 0,
    segs: new Float64Array(MAX_SEGS * SEG_STRIDE),
    normCount: 0,
    norms: new Float64Array(MAX_NORMALS * 4),
    hitX: NaN, hitY: NaN, angle: NaN, incident: NaN, refract: NaN, deviation: NaN,
    power: 0, bounces: 0, tir: 0,
    imgValid: false, imgReal: false, imgBaseX: NaN, imgBaseY: NaN, imgTipX: NaN, imgTipY: NaN,
    imgDist: NaN, imgMag: NaN, imgPower: 1,
    rayCount: 0,
    rayHitX: new Float64Array(MAX_RAYS),
    rayHitY: new Float64Array(MAX_RAYS),
    rayAngle: new Float64Array(MAX_RAYS),
    rayPower: new Float64Array(MAX_RAYS),
    hasScreenHit: false,
  };
}

/** Local coordinates of a named port on an evaluated optical node. */
function localPort(el: EvalNode, port: string | undefined): [number, number] {
  if (!port || port === "center") return [0, 0];
  switch (el.type) {
    case "object":
      if (port === "tip") return [0, el.vh];
      if (port === "mid") return [0, el.vh * 0.5];
      return [0, 0];
    case "lens":
      if (port === "top") return [0, el.vh * 0.5];
      if (port === "bottom") return [0, -el.vh * 0.5];
      if (port === "f1") return [Number.isFinite(el.vf) ? -el.vf : 0, 0];
      if (port === "f2") return [Number.isFinite(el.vf) ? el.vf : 0, 0];
      if (port === "front") return [-el.vthick * 0.5, 0];
      if (port === "back") return [el.vthick * 0.5, 0];
      return [0, 0];
    case "mirror":
      if (port === "top") return [0, el.vh * 0.5];
      if (port === "bottom") return [0, -el.vh * 0.5];
      if (port === "f") return [Number.isFinite(el.vf) ? -el.vf : 0, 0];
      if (port === "c") return [Number.isFinite(el.vf) ? -2 * el.vf : 0, 0];
      return [0, 0];
    case "prism":
      if (port === "apex") return el.kind === "right" ? [-el.vw * 0.5, el.vh * 0.5] : [0, el.vh * 0.55];
      if (port === "base") return [0, -el.vh * 0.45];
      if (port === "left") return [-el.vw * 0.25, 0];
      if (port === "right") return [el.vw * 0.25, 0];
      return [0, 0];
    case "slab":
      if (port === "left") return [-el.vw * 0.5, 0];
      if (port === "right") return [el.vw * 0.5, 0];
      if (port === "top") return [0, el.vh * 0.5];
      if (port === "bottom") return [0, -el.vh * 0.5];
      return [0, 0];
    case "fibre": {
      if (port === "in") return [-el.vlength * 0.5, 0];
      if (port === "out") {
        if (abs(el.vbend) < 1e-4) return [el.vlength * 0.5, 0];
        const R = el.vlength / abs(el.vbend);
        const sgn = el.vbend >= 0 ? 1 : -1;
        return [-el.vlength * 0.5 + R * sin(abs(el.vbend)), sgn * R * (1 - cos(abs(el.vbend)))];
      }
      if (port === "top") return [0, el.vcladding * 0.5];
      if (port === "bottom") return [0, -el.vcladding * 0.5];
      return [0, 0];
    }
    case "eye": {
      const R = el.vh * 0.5;
      if (port === "cornea" || port === "lens") return [-R * 0.72, 0];
      if (port === "retina") return [R * 0.92, 0];
      return [0, 0];
    }
    case "camera": {
      const L = el.vw;
      if (port === "lens") return [-L * 0.5, 0];
      if (port === "sensor") return [-L * 0.5 + el.vsensor, 0];
      return [0, 0];
    }
    case "aperture":
      if (port === "top") return [0, el.vh * 0.5];
      if (port === "bottom") return [0, -el.vh * 0.5];
      if (port === "open") return [0, el.voffset];
      return [0, 0];
    case "screen":
    case "splitter":
    case "polarizer":
      if (port === "top") return [0, el.vh * 0.5];
      if (port === "bottom") return [0, -el.vh * 0.5];
      if (port === "left") return [-el.vh * 0.5, 0];
      if (port === "right") return [el.vh * 0.5, 0];
      return [0, 0];
    default:
      return [0, 0];
  }
}

function worldPort(el: EvalNode, port: string | undefined): [number, number] {
  const [lx, ly] = localPort(el, port);
  return [el.x + lx * el.c - ly * el.s, el.y + lx * el.s + ly * el.c];
}

/** Updates every EvalNode's geometric & optical parameters in-place. */
function updateNodes(run: OpticsRun, e: Env) {
  for (const el of run.nodes) {
    let vis = el.show ? clamp(el.show(e), 0, 1) : 1;
    for (const ps of el.parentShow) vis *= clamp(ps(e), 0, 1);
    el.vis = vis;
    let x = 0, y = 0, z = 0, ang = 0;
    if (el.atFns) {
      x = el.atFns[0](e);
      y = el.atFns[1](e);
      z = el.atFns[2](e);
    }
    if (el.rotZ) ang += el.rotZ(e);
    if (el.angle) ang += el.angle(e);
    el.x = x; el.y = y; el.z = z; el.ang = ang;
    el.c = cos(ang); el.s = sin(ang);

    el.vn = el.n ? max(1, el.n(e)) : el.type === "fibre" ? 1.48 : 1.5;
    el.vnClad = el.nClad ? max(1, el.nClad(e)) : 1.42;
    el.vabbe = el.abbe ? el.abbe(e) : 0;
    el.vdisp = el.disp ? el.disp(e) : 0;
    el.vh = el.height ? max(0.05, el.height(e)) : 2.4;
    el.vw = el.width ? max(0.05, el.width(e)) : 1.4;
    if (el.size) {
      if (Array.isArray(el.size)) {
        el.vw = max(0.05, el.size[0](e));
        el.vh = max(0.05, el.size[1](e));
      } else {
        const sv = max(0.05, el.size(e));
        el.vw = sv;
        el.vh = sv;
      }
    }

    if (el.type === "object") {
      el.vh = el.height ? el.height(e) : 1.0;
    } else if (el.type === "lens") {
      el.vthick = el.thick ? max(0.04, el.thick(e)) : (el.hasR12 ? 0.5 : el.vh * 0.14);
      el.vr1 = el.r1 ? el.r1(e) : 0;
      el.vr2 = el.r2 ? el.r2(e) : 0;
      el.vf = el.hasR12 ? thickLensFocal(el.vr1, el.vr2, el.vthick, el.vn) : (el.f ? el.f(e) : 2.0);
    } else if (el.type === "mirror") {
      if (el.hasF) { el.vf = el.f!(e); el.vr = 2 * el.vf; }
      else if (el.hasR) { el.vr = el.r!(e); el.vf = el.vr * 0.5; }
      else if (el.kind === "concave") { el.vf = 2.0; el.vr = 4.0; }
      else if (el.kind === "convex") { el.vf = -2.0; el.vr = -4.0; }
      else { el.vf = Infinity; el.vr = Infinity; }
    } else if (el.type === "prism") {
      el.vapex = clamp(el.apex ? el.apex(e) : PI / 3, 0.12, PI - 0.15);
      const sz = el.size && !Array.isArray(el.size) ? max(0.1, el.size(e)) : (el.height ? max(0.1, el.height(e)) : 2.2);
      el.vh = sz;
      if (el.kind === "right") {
        el.vw = sz;
        const h2 = sz * 0.5;
        const pts: [number, number][] = [[-h2, -h2], [h2, -h2], [-h2, h2]];
        el.px0 = x + pts[0][0] * el.c - pts[0][1] * el.s; el.py0 = y + pts[0][0] * el.s + pts[0][1] * el.c;
        el.px1 = x + pts[1][0] * el.c - pts[1][1] * el.s; el.py1 = y + pts[1][0] * el.s + pts[1][1] * el.c;
        el.px2 = x + pts[2][0] * el.c - pts[2][1] * el.s; el.py2 = y + pts[2][0] * el.s + pts[2][1] * el.c;
      } else {
        const bw = 2 * sz * tan(el.vapex * 0.5);
        el.vw = bw;
        const yTop = sz * 0.55;
        const yBot = -sz * 0.45;
        const pts: [number, number][] = [[-bw * 0.5, yBot], [bw * 0.5, yBot], [0, yTop]];
        el.px0 = x + pts[0][0] * el.c - pts[0][1] * el.s; el.py0 = y + pts[0][0] * el.s + pts[0][1] * el.c;
        el.px1 = x + pts[1][0] * el.c - pts[1][1] * el.s; el.py1 = y + pts[1][0] * el.s + pts[1][1] * el.c;
        el.px2 = x + pts[2][0] * el.c - pts[2][1] * el.s; el.py2 = y + pts[2][0] * el.s + pts[2][1] * el.c;
      }
    } else if (el.type === "slab") {
      if (!el.size) {
        el.vw = el.width ? max(0.05, el.width(e)) : 1.6;
        el.vh = el.height ? max(0.05, el.height(e)) : 2.8;
      }
    } else if (el.type === "aperture") {
      el.vh = el.height ? max(0.1, el.height(e)) : 2.6;
      el.vopen = el.open ? clamp(el.open(e), 0, el.vh) : el.vh * 0.38;
      el.voffset = el.offset ? el.offset(e) : 0;
      el.vcover = el.cover ? clamp(el.cover(e), 0, 1) : 0.5;
      el.vcount = clamp(Math.round(el.count ? el.count(e) : 2), 1, 16);
      el.vspacing = el.spacing ? max(0.02, el.spacing(e)) : 0.55;
      el.vslit = el.slit ? max(0.01, el.slit(e)) : 0.14;
      el.vpitch = el.pitch ? max(100, el.pitch(e)) : 1500;
      el.vorders = clamp(Math.round(el.orders ? el.orders(e) : (el.kind === "grating" ? 2 : 0)), 0, 4);
    } else if (el.type === "screen") {
      el.vh = el.height ? max(0.2, el.height(e)) : 3.0;
    } else if (el.type === "splitter") {
      el.vh = el.height ? max(0.2, el.height(e)) : (el.kind === "cube" ? 1.5 : 2.0);
      el.vreflect = el.reflect ? clamp(el.reflect(e), 0, 1) : 0.5;
    } else if (el.type === "polarizer") {
      el.vh = el.height ? max(0.2, el.height(e)) : 2.2;
      el.vaxis = el.axis ? el.axis(e) : 0;
      el.vretard = el.kind === "quarter" ? PI * 0.5 : el.kind === "half" ? PI : (el.retard ? el.retard(e) : 0);
    } else if (el.type === "fibre") {
      el.vlength = el.length ? max(0.5, el.length(e)) : 6.0;
      el.vcore = el.core ? max(0.08, el.core(e)) : 0.7;
      el.vcladding = el.cladding ? max(el.vcore + 0.08, el.cladding(e)) : el.vcore * 1.8;
      el.vbend = el.bend ? clamp(el.bend(e), -PI * 0.65, PI * 0.65) : 0;
      el.vw = el.vlength;
      el.vh = el.vcladding;
    } else if (el.type === "eye") {
      el.vh = el.size && !Array.isArray(el.size) ? max(0.6, el.size(e)) : 2.2;
      el.vw = el.vh;
      el.vf = el.f ? el.f(e) : el.vh * 0.82;
      el.vpupil = el.pupil ? clamp(el.pupil(e), 0.05, el.vh * 0.65) : el.vh * 0.34;
    } else if (el.type === "camera") {
      el.vh = el.size && !Array.isArray(el.size) ? max(0.6, el.size(e)) : 2.0;
      el.vf = el.f ? el.f(e) : 1.5;
      el.vsensor = el.sensor ? max(0.2, el.sensor(e)) : el.vf;
      el.vw = max(el.vsensor + 0.35, el.vh * 1.05);
      el.vaperture = el.aperture ? clamp(el.aperture(e), 0.05, el.vh * 0.82) : el.vh * 0.55;
    }

    el.hitCount = 0; el.hitPower = 0; el.hitYSum = 0; el.hitYFirst = NaN; el.hitYMin = Infinity; el.hitYMax = -Infinity;
  }

  // Second pass: resolve node-port `at` references (e.g. ray at "fibre.in")
  for (const el of run.nodes) {
    if (!el.atRef) continue;
    const target = run.byId.get(el.atRef.id);
    if (!target) continue;
    const [wx, wy] = worldPort(target, el.atRef.port);
    el.x = wx;
    el.y = wy;
  }
}

/** Finds the closest optical intersection along (ox,oy)+t*(dx,dy) for elements in `group`. */
function findHit(run: OpticsRun, group: string, ox: number, oy: number, dx: number, dy: number, hit: Hit): boolean {
  hit.t = Infinity;
  hit.elem = -1;
  const nodes = run.nodes;
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (el.vis <= 0.01 || el.group !== group) continue;
    const tp = el.type;
    if (tp === "object" || tp === "ray" || tp === "wavefront" || tp === "polarization") continue;

    // Transform ray to element local frame
    const rx = ox - el.x;
    const ry = oy - el.y;
    const lox = rx * el.c + ry * el.s;
    const loy = -rx * el.s + ry * el.c;
    const ldx = dx * el.c + dy * el.s;
    const ldy = -dx * el.s + dy * el.c;

    const record = (t: number, lnx: number, lny: number, part: number, yLoc: number, n1 = 1, n2 = 1) => {
      if (t >= hit.t) return;
      hit.t = t;
      hit.x = ox + t * dx;
      hit.y = oy + t * dy;
      hit.nx = lnx * el.c - lny * el.s;
      hit.ny = lnx * el.s + lny * el.c;
      hit.elem = i;
      hit.part = part;
      hit.yLoc = yLoc;
      hit.n1 = n1;
      hit.n2 = n2;
    };

    if (tp === "lens") {
      if (!el.hasR12) {
        const t = hitVert(lox, loy, ldx, ldy, 0, el.vh * 0.5);
        if (t < hit.t) record(t, -1, 0, 0, loy + t * ldy);
      } else {
        // Thick lens with two real spherical (or flat) surfaces
        const d2 = el.vthick * 0.5;
        let hh = el.vh * 0.5;
        if (abs(el.vr1) > 1e-6 && abs(el.vr1) < 1e6) hh = min(hh, abs(el.vr1) * 0.96);
        if (abs(el.vr2) > 1e-6 && abs(el.vr2) < 1e6) hh = min(hh, abs(el.vr2) * 0.96);
        // Surface 1 (left, vertex at -d2)
        if (abs(el.vr1) < 1e-6 || abs(el.vr1) >= 1e6) {
          const t = hitVert(lox, loy, ldx, ldy, -d2, hh);
          if (t < hit.t) record(t, -1, 0, 1, loy + t * ldy);
        } else {
          const cx1 = -d2 + el.vr1;
          const R1 = abs(el.vr1);
          const sgn = el.vr1 > 0 ? -1 : 1; // convex left has vertex at cx1 - R1
          const t = hitCircleArc(lox, loy, ldx, ldy, cx1, 0, R1, (hx, hy) => abs(hy) <= hh + 1e-7 && (hx - cx1) * sgn >= 0);
          if (t < hit.t) {
            const hx = lox + t * ldx, hy = loy + t * ldy;
            // Outward normal points away from lens interior (toward -x)
            const k = el.vr1 > 0 ? 1 / R1 : -1 / R1;
            record(t, (hx - cx1) * k, hy * k, 1, hy);
          }
        }
        // Surface 2 (right, vertex at +d2)
        if (abs(el.vr2) < 1e-6 || abs(el.vr2) >= 1e6) {
          const t = hitVert(lox, loy, ldx, ldy, d2, hh);
          if (t < hit.t) record(t, 1, 0, 2, loy + t * ldy);
        } else {
          const cx2 = d2 + el.vr2;
          const R2 = abs(el.vr2);
          const sgn = el.vr2 < 0 ? 1 : -1; // convex right has vertex at cx2 + R2
          const t = hitCircleArc(lox, loy, ldx, ldy, cx2, 0, R2, (hx, hy) => abs(hy) <= hh + 1e-7 && (hx - cx2) * sgn >= 0);
          if (t < hit.t) {
            const hx = lox + t * ldx, hy = loy + t * ldy;
            // Outward normal points toward +x
            const k = el.vr2 < 0 ? 1 / R2 : -1 / R2;
            record(t, (hx - cx2) * k, hy * k, 2, hy);
          }
        }
      }
    } else if (tp === "mirror") {
      const hh = el.vh * 0.5;
      if (el.kind === "plane" || !Number.isFinite(el.vr) || abs(el.vr) >= 1e5 || el.thin) {
        const t = hitVert(lox, loy, ldx, ldy, 0, hh);
        if (t < hit.t) record(t, -1, 0, el.thin && Number.isFinite(el.vf) ? 1 : 0, loy + t * ldy);
      } else {
        const R = abs(el.vr);
        const cx = -el.vr; // concave (R>0) has centre at (-R,0); convex (R<0) at (+|R|,0)
        const hEff = min(hh, R * 0.94);
        const sgn = el.vr > 0 ? 1 : -1; // vertex at (0,0) has x - cx = vr
        const t = hitCircleArc(lox, loy, ldx, ldy, cx, 0, R, (hx, hy) => abs(hy) <= hEff + 1e-7 && (hx - cx) * sgn >= 0);
        if (t < hit.t) {
          const hx = lox + t * ldx, hy = loy + t * ldy;
          // Front normal points toward -x (inside for concave, outside for convex)
          const k = el.vr > 0 ? -1 / R : 1 / R;
          record(t, (hx - cx) * k, hy * k, 2, hy);
        }
      }
    } else if (tp === "prism") {
      // Three world-space edges (CCW winding -> outward normal is (sy, -sx)/len)
      const xs = [el.px0, el.px1, el.px2];
      const ys = [el.py0, el.py1, el.py2];
      for (let k = 0; k < 3; k++) {
        const j = (k + 1) % 3;
        const t = hitSegment(ox, oy, dx, dy, xs[k], ys[k], xs[j], ys[j]);
        if (t < hit.t) {
          const ex = xs[j] - xs[k], ey = ys[j] - ys[k];
          const L = Math.hypot(ex, ey) || 1;
          hit.t = t;
          hit.x = ox + t * dx;
          hit.y = oy + t * dy;
          hit.nx = ey / L;
          hit.ny = -ex / L;
          hit.elem = i;
          hit.part = k;
          hit.yLoc = 0;
        }
      }
    } else if (tp === "slab") {
      const hw = el.vw * 0.5, hh = el.vh * 0.5;
      // Left, right, bottom, top
      const tL = hitVert(lox, loy, ldx, ldy, -hw, hh);
      if (tL < hit.t) record(tL, -1, 0, 0, loy + tL * ldy);
      const tR = hitVert(lox, loy, ldx, ldy, hw, hh);
      if (tR < hit.t) record(tR, 1, 0, 1, loy + tR * ldy);
      if (abs(ldy) > 1e-12) {
        const tB = (-hh - loy) / ldy;
        if (tB > EPS && tB < hit.t && abs(lox + tB * ldx) <= hw + 1e-9) record(tB, 0, -1, 2, lox + tB * ldx);
        const tT = (hh - loy) / ldy;
        if (tT > EPS && tT < hit.t && abs(lox + tT * ldx) <= hw + 1e-9) record(tT, 0, 1, 3, lox + tT * ldx);
      }
    } else if (tp === "fibre") {
      const halfL = el.vlength * 0.5;
      const rc = el.vcore * 0.5;
      const rl = el.vcladding * 0.5;
      if (abs(el.vbend) < 1e-4) {
        // Straight fibre: entrance (-halfL), exit (+halfL), core walls (±rc), cladding walls (±rl)
        const tIn = hitVert(lox, loy, ldx, ldy, -halfL, rl);
        if (tIn < hit.t) {
          const hy = loy + tIn * ldy;
          record(tIn, -1, 0, abs(hy) <= rc ? 0 : 1, hy); // 0 = core end, 1 = clad end
        }
        const tOut = hitVert(lox, loy, ldx, ldy, halfL, rl);
        if (tOut < hit.t) {
          const hy = loy + tOut * ldy;
          record(tOut, 1, 0, abs(hy) <= rc ? 0 : 1, hy);
        }
        if (abs(ldy) > 1e-12) {
          const checkH = (yw: number, ny: number, part: number) => {
            const t = (yw - loy) / ldy;
            if (t > EPS && t < hit.t) {
              const hx = lox + t * ldx;
              if (hx >= -halfL - 1e-9 && hx <= halfL + 1e-9) record(t, 0, ny, part, hx);
            }
          };
          checkH(rc, 1, 2); // core->clad wall
          checkH(-rc, -1, 2);
          checkH(rl, 1, 3); // clad->air wall
          checkH(-rl, -1, 3);
        }
      } else {
        // Bent fibre anchored at (-halfL, 0) curving by el.vbend
        const phi = abs(el.vbend);
        const sgn = el.vbend >= 0 ? 1 : -1;
        const R = max(rl + 0.15, el.vlength / phi);
        const cx = -halfL;
        const cy = sgn * R;
        const a0 = sgn > 0 ? -PI * 0.5 : PI * 0.5;
        const a1 = a0 + el.vbend;
        const aMin = min(a0, a1) - 1e-6;
        const aMax = max(a0, a1) + 1e-6;
        const inArc = (hx: number, hy: number) => {
          const a = atan2(hy - cy, hx - cx);
          return a >= aMin && a <= aMax;
        };
        // Entrance face at x = -halfL
        const tIn = hitVert(lox, loy, ldx, ldy, -halfL, rl);
        if (tIn < hit.t) {
          const hy = loy + tIn * ldy;
          record(tIn, -1, 0, abs(hy) <= rc ? 0 : 1, hy);
        }
        // Exit face along ray from C at angle a1, r in [R - rl, R + rl]
        const ex0 = cx + (R - rl) * cos(a1), ey0 = cy + (R - rl) * sin(a1);
        const ex1 = cx + (R + rl) * cos(a1), ey1 = cy + (R + rl) * sin(a1);
        const tOut = hitSegment(lox, loy, ldx, ldy, ex0, ey0, ex1, ey1);
        if (tOut < hit.t) {
          const hx = lox + tOut * ldx, hy = loy + tOut * ldy;
          const dr = Math.hypot(hx - cx, hy - cy) - R;
          // Outward tangent at exit
          const tx = -sin(a1) * sgn, ty = cos(a1) * sgn;
          record(tOut, tx, ty, abs(dr) <= rc ? 0 : 1, dr);
        }
        // Four concentric walls: part 2 = core->clad (outward away from centreline R), part 3 = clad->air
        const checkArc = (rad: number, outSign: number, part: number) => {
          const t = hitCircleArc(lox, loy, ldx, ldy, cx, cy, rad, inArc);
          if (t < hit.t) {
            const hx = lox + t * ldx, hy = loy + t * ldy;
            record(t, ((hx - cx) / rad) * outSign, ((hy - cy) / rad) * outSign, part, 0);
          }
        };
        checkArc(R + rc, 1, 2);
        checkArc(R - rc, -1, 2);
        checkArc(R + rl, 1, 3);
        checkArc(R - rl, -1, 3);
      }
    } else if (tp === "aperture" || tp === "screen" || tp === "polarizer") {
      const t = hitVert(lox, loy, ldx, ldy, 0, el.vh * 0.5);
      if (t < hit.t) record(t, -1, 0, 0, loy + t * ldy);
    } else if (tp === "splitter") {
      const hh = el.vh * 0.5;
      if (el.kind === "cube") {
        // Outer glass faces (part 0) + diagonal splitting plane (-hh,-hh)->(hh,hh) (part 1)
        const tL = hitVert(lox, loy, ldx, ldy, -hh, hh);
        if (tL < hit.t) record(tL, -1, 0, 0, loy + tL * ldy);
        const tR = hitVert(lox, loy, ldx, ldy, hh, hh);
        if (tR < hit.t) record(tR, 1, 0, 0, loy + tR * ldy);
        if (abs(ldy) > 1e-12) {
          const tB = (-hh - loy) / ldy;
          if (tB > EPS && tB < hit.t && abs(lox + tB * ldx) <= hh + 1e-9) record(tB, 0, -1, 0, 0);
          const tT = (hh - loy) / ldy;
          if (tT > EPS && tT < hit.t && abs(lox + tT * ldx) <= hh + 1e-9) record(tT, 0, 1, 0, 0);
        }
        const tD = hitSegment(lox, loy, ldx, ldy, -hh, -hh, hh, hh);
        if (tD < hit.t) record(tD, -Math.SQRT1_2, Math.SQRT1_2, 1, 0);
      } else {
        const t = hitVert(lox, loy, ldx, ldy, 0, hh);
        if (t < hit.t) record(t, -1, 0, 1, loy + t * ldy);
      }
    } else if (tp === "eye") {
      const R = el.vh * 0.5;
      const lensX = -R * 0.72;
      // Front lens/iris aperture at lensX (part 0 = pupil opening, part 1 = iris stop)
      const tL = hitVert(lox, loy, ldx, ldy, lensX, R * 0.72);
      if (tL < hit.t) {
        const hy = loy + tL * ldy;
        record(tL, -1, 0, abs(hy) <= el.vpupil * 0.5 ? 0 : 1, hy);
      }
      // Curved retina at back (x > -R*0.2, radius R*0.92)
      const rr = R * 0.92;
      const tRet = hitCircleArc(lox, loy, ldx, ldy, 0, 0, rr, (hx) => hx > -R * 0.15);
      if (tRet < hit.t) {
        const hx = lox + tRet * ldx, hy = loy + tRet * ldy;
        record(tRet, -hx / rr, -hy / rr, 2, hy);
      }
    } else if (tp === "camera") {
      const hw = el.vw * 0.5;
      const hh = el.vh * 0.5;
      const lensX = -hw;
      const sensX = lensX + el.vsensor;
      // Front lens/aperture
      const tL = hitVert(lox, loy, ldx, ldy, lensX, hh * 0.92);
      if (tL < hit.t) {
        const hy = loy + tL * ldy;
        record(tL, -1, 0, abs(hy) <= el.vaperture * 0.5 ? 0 : 1, hy);
      }
      // Sensor plane
      const tS = hitVert(lox, loy, ldx, ldy, sensX, hh * 0.8);
      if (tS < hit.t) record(tS, -1, 0, 2, loy + tS * ldy);
      // Camera walls top/bottom
      if (abs(ldy) > 1e-12) {
        const tB = (-hh - loy) / ldy;
        if (tB > EPS && tB < hit.t && lox + tB * ldx >= lensX && lox + tB * ldx <= hw) record(tB, 0, 1, 1, 0);
        const tT = (hh - loy) / ldy;
        if (tT > EPS && tT < hit.t && lox + tT * ldx >= lensX && lox + tT * ldx <= hw) record(tT, 0, -1, 1, 0);
      }
    }
  }
  return hit.elem >= 0;
}

/** Traces one ray node and fills its RayResult in-place (zero allocations). */
function traceRayNode(run: OpticsRun, rayEl: EvalNode, res: RayResult, e: Env, dark: boolean) {
  res.segCount = 0;
  res.normCount = 0;
  res.hitX = NaN; res.hitY = NaN; res.angle = NaN;
  res.incident = NaN; res.refract = NaN; res.deviation = NaN;
  res.power = 0; res.bounces = 0; res.tir = 0;
  res.imgValid = false; res.imgReal = false;
  res.imgBaseX = NaN; res.imgBaseY = NaN; res.imgTipX = NaN; res.imgTipY = NaN;
  res.imgDist = NaN; res.imgMag = NaN; res.imgPower = 1;
  res.rayCount = 0;
  res.hasScreenHit = false;

  if (rayEl.vis <= 0.01) return;

  const group = rayEl.group;
  const maxLen = rayEl.length ? max(0.5, rayEl.length(e)) : 12;
  const tailExplicit = rayEl.tail ? max(0.2, rayEl.tail(e)) : NaN;
  const maxBounces = clamp(Math.round(rayEl.bounces ? rayEl.bounces(e) : 12), 1, 32);

  // Locate optical object if referenced by `from` or needed by `principal`
  let objEl: EvalNode | undefined;
  if (rayEl.fromRef) {
    const candidate = run.byId.get(rayEl.fromRef.id);
    if (candidate?.type === "object") objEl = candidate;
  } else if (rayEl.kind === "principal") {
    objEl = run.nodes.find((q) => q.type === "object" && q.group === group && q.vis > 0.01);
  }

  // Locate primary imaging lens/mirror for principal rays or object-fan imaging
  let imagingEl: EvalNode | undefined;
  if (rayEl.throughId) {
    imagingEl = run.byId.get(rayEl.throughId);
  } else if (objEl) {
    const [ox] = worldPort(objEl, "base");
    let bestDx = Infinity;
    for (const q of run.nodes) {
      if (q.group !== group || q.vis <= 0.01) continue;
      if (q.type === "lens" || (q.type === "mirror" && Number.isFinite(q.vf))) {
        const d = q.x - ox;
        if (d > 1e-4 && d < bestDx) { bestDx = d; imagingEl = q; }
      }
    }
    if (!imagingEl) {
      imagingEl = run.nodes.find((q) => q.group === group && q.vis > 0.01 && (q.type === "lens" || (q.type === "mirror" && Number.isFinite(q.vf))));
    }
  }

  // Compute Gauss image if we have an object + imaging element
  if (objEl && imagingEl) {
    const [obx, oby] = worldPort(objEl, "base");
    const g = gaussImage(obx, oby, objEl.vh, imagingEl.x, imagingEl.y, imagingEl.c, imagingEl.s, imagingEl.vf, imagingEl.type === "mirror");
    if (g.valid) {
      res.imgValid = true;
      res.imgReal = g.real;
      res.imgBaseX = g.baseX; res.imgBaseY = g.baseY;
      res.imgTipX = g.tipX; res.imgTipY = g.tipY;
      res.imgDist = g.sPrime; res.imgMag = g.mag;
    }
  }

  // Initial polarization state
  let e0r = 1, e0i = 0, e1r = 0, e1i = 0, unpol = 1;
  if (rayEl.polKind === "vertical") { e0r = 1; e0i = 0; e1r = 0; e1i = 0; unpol = 0; }
  else if (rayEl.polKind === "horizontal") { e0r = 0; e0i = 0; e1r = 1; e1i = 0; unpol = 0; }
  else if (rayEl.polKind === "linear") {
    const a = rayEl.polAngle ? rayEl.polAngle(e) : 0;
    e0r = cos(a); e0i = 0; e1r = sin(a); e1i = 0; unpol = 0;
  } else if (rayEl.polKind === "right") { e0r = Math.SQRT1_2; e0i = 0; e1r = 0; e1i = Math.SQRT1_2; unpol = 0; }
  else if (rayEl.polKind === "left") { e0r = Math.SQRT1_2; e0i = 0; e1r = 0; e1i = -Math.SQRT1_2; unpol = 0; }

  // Wavelength list (reuse scratch without allocating per trace)
  const wls: number[] = [];
  if (rayEl.spectrum) {
    for (let i = 0; i < SPECTRUM.length; i++) wls.push(SPECTRUM[i]);
  } else if (rayEl.wls) {
    for (let i = 0; i < rayEl.wls.length; i++) wls.push(rayEl.wls[i](e));
  } else {
    wls.push(rayEl.wl ? rayEl.wl(e) : 589);
  }
  const useSpecColor = rayEl.spectrum || !!rayEl.wls || rayEl.hasWl;

  // Starting position & direction
  let startX = rayEl.x, startY = rayEl.y;
  if (objEl) {
    [startX, startY] = worldPort(objEl, "tip");
  } else if (rayEl.fromRef) {
    const t = run.byId.get(rayEl.fromRef.id);
    if (t) [startX, startY] = worldPort(t, rayEl.fromRef.port);
  } else if (rayEl.fromFns) {
    startX = rayEl.fromFns[0](e);
    startY = rayEl.fromFns[1](e);
  }
  const baseAng = rayEl.ang;

  const q = run.queue;
  let qHead = 0, qTail = 0;
  const pushRay = (
    ox: number, oy: number, dx: number, dy: number, power: number, wl: number, nCur: number, depth: number,
    p0r: number, p0i: number, p1r: number, p1i: number, up: number, rIdx: number, flags: number,
  ) => {
    if (qTail >= MAX_QUEUE || power < 0.004 || depth > maxBounces) return;
    const L = Math.hypot(dx, dy);
    if (!(L > 1e-12)) return;
    const o = qTail * Q_STRIDE;
    q[o] = ox; q[o + 1] = oy; q[o + 2] = dx / L; q[o + 3] = dy / L;
    q[o + 4] = power; q[o + 5] = wl; q[o + 6] = nCur; q[o + 7] = depth;
    q[o + 8] = p0r; q[o + 9] = p0i; q[o + 10] = p1r; q[o + 11] = p1i;
    q[o + 12] = up; q[o + 13] = rIdx; q[o + 14] = flags;
    qTail++;
  };

  const addSeg = (x0: number, y0: number, x1: number, y1: number, power: number, wl: number, dashed: number, rIdx: number, tir: number) => {
    if (res.segCount >= MAX_SEGS) return;
    const o = res.segCount * SEG_STRIDE;
    res.segs[o] = x0; res.segs[o + 1] = y0; res.segs[o + 2] = x1; res.segs[o + 3] = y1;
    res.segs[o + 4] = power;
    if (useSpecColor) {
      wavelengthRGB(wl, dark, run.rgbTmp);
      res.segs[o + 5] = run.rgbTmp[0]; res.segs[o + 6] = run.rgbTmp[1]; res.segs[o + 7] = run.rgbTmp[2];
    } else {
      res.segs[o + 5] = -1; res.segs[o + 6] = -1; res.segs[o + 7] = -1;
    }
    res.segs[o + 8] = dashed;
    res.segs[o + 9] = rIdx;
    res.segs[o + 10] = tir;
    res.segCount++;
  };

  // Seed initial rays according to kind
  const kind = rayEl.kind;
  let initialRays = 0;
  let launchAngle0 = baseAng;
  if (kind === "principal" && imagingEl) {
    const ec = imagingEl.c, es = imagingEl.s;
    const isMir = imagingEl.type === "mirror";
    const f = imagingEl.vf;
    // 1. Parallel ray along optical axis
    pushRay(startX, startY, ec, es, 1, wls[0], 1, 0, e0r, e0i, e1r, e1i, unpol, 0, 1);
    launchAngle0 = atan2(es, ec);
    // 2. Central ray through optical centre / vertex
    pushRay(startX, startY, imagingEl.x - startX, imagingEl.y - startY, 1, wls[0], 1, 0, e0r, e0i, e1r, e1i, unpol, 1, 1);
    // 3. Focal ray through near focal point (or toward far focal point for diverging)
    if (Number.isFinite(f) && abs(f) > 1e-5) {
      const fx = isMir ? imagingEl.x - f * ec : (f > 0 ? imagingEl.x - f * ec : imagingEl.x - f * ec);
      const fy = isMir ? imagingEl.y - f * es : (f > 0 ? imagingEl.y - f * es : imagingEl.y - f * es);
      let fdx = fx - startX, fdy = fy - startY;
      // Ensure ray travels toward the element (if object is inside F, aim away from F toward element!)
      if (fdx * (imagingEl.x - startX) + fdy * (imagingEl.y - startY) < 0) {
        fdx = -fdx; fdy = -fdy;
      }
      // Only add focal ray if it actually reaches the element aperture
      if (abs(fdx * ec + fdy * es) > 1e-4) {
        const tToEl = ((imagingEl.x - startX) * ec + (imagingEl.y - startY) * es) / (fdx * ec + fdy * es);
        const hy = ((startY + tToEl * fdy) - imagingEl.y) * ec - ((startX + tToEl * fdx) - imagingEl.x) * es;
        if (tToEl > 0 && abs(hy) <= imagingEl.vh * 0.5) {
          pushRay(startX, startY, fdx, fdy, 1, wls[0], 1, 0, e0r, e0i, e1r, e1i, unpol, 2, 1);
        }
      }
    }
    initialRays = qTail;
  } else if (kind === "bundle") {
    const cnt = clamp(Math.round(rayEl.count ? rayEl.count(e) : 5), 1, MAX_RAYS);
    const sp = rayEl.spread ? rayEl.spread(e) : 1.4;
    const dx = cos(baseAng), dy = sin(baseAng);
    const px = -dy, py = dx;
    let rIdx = 0;
    for (let k = 0; k < cnt; k++) {
      const u = cnt === 1 ? 0 : k / (cnt - 1) - 0.5;
      for (let wi = 0; wi < wls.length; wi++) {
        pushRay(startX + px * u * sp, startY + py * u * sp, dx, dy, 1, wls[wi], 1, 0, e0r, e0i, e1r, e1i, unpol, rIdx++, 0);
      }
    }
    initialRays = rIdx;
  } else if (kind === "fan") {
    const cnt = clamp(Math.round(rayEl.count ? rayEl.count(e) : 7), 1, MAX_RAYS);
    let aMin = baseAng - (rayEl.spread ? rayEl.spread(e) * 0.5 : 0.24);
    let aMax = baseAng + (rayEl.spread ? rayEl.spread(e) * 0.5 : 0.24);
    // Auto-span the aperture of the primary lens/mirror when launched from an object
    if (objEl && imagingEl && !rayEl.hasSpread) {
      const hh = imagingEl.vh * 0.44;
      const topX = imagingEl.x - hh * imagingEl.s, topY = imagingEl.y + hh * imagingEl.c;
      const botX = imagingEl.x + hh * imagingEl.s, botY = imagingEl.y - hh * imagingEl.c;
      aMax = atan2(topY - startY, topX - startX);
      aMin = atan2(botY - startY, botX - startX);
    }
    let rIdx = 0;
    for (let k = 0; k < cnt; k++) {
      const u = cnt === 1 ? 0.5 : k / (cnt - 1);
      const a = aMin + (aMax - aMin) * u;
      for (let wi = 0; wi < wls.length; wi++) {
        pushRay(startX, startY, cos(a), sin(a), 1, wls[wi], 1, 0, e0r, e0i, e1r, e1i, unpol, rIdx++, 0);
      }
    }
    initialRays = rIdx;
    launchAngle0 = (aMin + aMax) * 0.5;
  } else {
    // Single ray (possibly polychromatic / spectrum)
    for (let wi = 0; wi < wls.length; wi++) {
      pushRay(startX, startY, cos(baseAng), sin(baseAng), 1, wls[wi], 1, 0, e0r, e0i, e1r, e1i, unpol, wi, 0);
    }
    initialRays = wls.length;
  }

  res.rayCount = min(initialRays, MAX_RAYS);
  for (let i = 0; i < res.rayCount; i++) {
    res.rayHitX[i] = NaN; res.rayHitY[i] = NaN; res.rayAngle[i] = NaN; res.rayPower[i] = 0;
  }

  const hit = run.hit;
  let passedImaging = 0;
  let totalPowerEnd = 0;
  let firstBounceDone = false;

  // Trace loop (BFS over pre-allocated flat queue, zero allocation)
  while (qHead < qTail) {
    const o = qHead * Q_STRIDE;
    const ox = q[o], oy = q[o + 1], dx = q[o + 2], dy = q[o + 3];
    const power = q[o + 4], wl = q[o + 5], nCur = q[o + 6], depth = q[o + 7];
    const p0r = q[o + 8], p0i = q[o + 9], p1r = q[o + 10], p1i = q[o + 11];
    const up = q[o + 12], rIdx = q[o + 13], flags = q[o + 14];
    qHead++;

    const isChief = rIdx === 0 && (flags & 2) === 0;
    const found = findHit(run, group, ox, oy, dx, dy, hit);
    if (!found || hit.t > maxLen) {
      let segLen = depth > 0 && Number.isFinite(tailExplicit) ? tailExplicit : maxLen;
      if (depth > 0 && !Number.isFinite(tailExplicit) && !rayEl.hasLength) {
        if (res.imgValid && res.imgReal) {
          const toImg = (res.imgTipX - ox) * dx + (res.imgTipY - oy) * dy;
          if (toImg > 0) segLen = min(maxLen, toImg + 1.4);
        } else if (res.imgValid && !res.imgReal) {
          segLen = min(maxLen, 3.6);
        }
      }
      const ex = ox + dx * segLen;
      const ey = oy + dy * segLen;
      addSeg(ox, oy, ex, ey, power, wl, 0, rIdx, 0);
      const ang = atan2(dy, dx);
      if (rIdx < MAX_RAYS && (flags & 2) === 0) {
        if (!Number.isFinite(res.rayHitX[rIdx])) { res.rayHitX[rIdx] = ex; res.rayHitY[rIdx] = ey; }
        res.rayAngle[rIdx] = ang;
        res.rayPower[rIdx] += power;
      }
      if (isChief) {
        if (!res.hasScreenHit) { res.hitX = ex; res.hitY = ey; }
        res.angle = ang;
        res.deviation = abs(atan2(sin(ang - launchAngle0), cos(ang - launchAngle0)));
        res.power = power;
        res.bounces = depth;
      }
      totalPowerEnd += power;
      continue;
    }

    const el = run.nodes[hit.elem];
    const hx = hit.x, hy = hit.y;
    const nx = hit.nx, ny = hit.ny;
    addSeg(ox, oy, hx, hy, power, wl, 0, rIdx, 0);

    // Record normal line if useful
    if (res.normCount < MAX_NORMALS && (el.type === "slab" || el.type === "prism" || el.type === "mirror" || el.type === "fibre" || (el.type === "lens" && el.hasR12))) {
      const no = res.normCount * 4;
      const nLen = 0.55;
      res.norms[no] = hx - nx * nLen; res.norms[no + 1] = hy - ny * nLen;
      res.norms[no + 2] = hx + nx * nLen; res.norms[no + 3] = hy + ny * nLen;
      res.normCount++;
    }

    // Track chief incidence angle on first surface hit
    const dn = dx * nx + dy * ny;
    const inx = dn < 0 ? nx : -nx;
    const iny = dn < 0 ? ny : -ny;
    const cosI = clamp(-(dx * inx + dy * iny), 0, 1);
    const thetaI = acos(cosI);
    if (isChief && !firstBounceDone) {
      res.incident = thetaI;
    }

    const recordTerminal = (screenLike: boolean) => {
      const ang = atan2(dy, dx);
      if (rIdx < MAX_RAYS && (flags & 2) === 0) {
        res.rayHitX[rIdx] = hx; res.rayHitY[rIdx] = hy;
        res.rayAngle[rIdx] = ang;
        res.rayPower[rIdx] += power;
      }
      if (isChief && (screenLike || !res.hasScreenHit)) {
        res.hitX = hx; res.hitY = hy;
        res.angle = ang;
        res.deviation = abs(atan2(sin(ang - launchAngle0), cos(ang - launchAngle0)));
        res.power = power;
        res.bounces = depth + 1;
        if (screenLike) res.hasScreenHit = true;
      }
      if (screenLike) totalPowerEnd += power;
    };

    const recordSurfaceHit = () => {
      el.hitCount++;
      el.hitPower += power;
      el.hitYSum += hit.yLoc;
      if (!Number.isFinite(el.hitYFirst)) el.hitYFirst = hit.yLoc;
      if (hit.yLoc < el.hitYMin) el.hitYMin = hit.yLoc;
      if (hit.yLoc > el.hitYMax) el.hitYMax = hit.yLoc;
      if (run.hitLen < MAX_HITS) {
        const ho = run.hitLen * HIT_STRIDE;
        run.hits[ho] = hit.elem; run.hits[ho + 1] = hx; run.hits[ho + 2] = hy;
        run.hits[ho + 3] = hit.yLoc; run.hits[ho + 4] = power;
        if (useSpecColor) {
          wavelengthRGB(wl, dark, run.rgbTmp);
          run.hits[ho + 5] = run.rgbTmp[0]; run.hits[ho + 6] = run.rgbTmp[1]; run.hits[ho + 7] = run.rgbTmp[2];
        } else {
          run.hits[ho + 5] = -1; run.hits[ho + 6] = -1; run.hits[ho + 7] = -1;
        }
        run.hitLen++;
      }
    };

    // --- Element-specific physics ---
    if (el.type === "screen") {
      recordSurfaceHit();
      recordTerminal(true);
      firstBounceDone = true;
      continue;
    }

    if (el.type === "aperture") {
      const y = hit.yLoc;
      const hh = el.vh * 0.5;
      let blocked = false;
      if (el.kind === "stop") {
        blocked = abs(y - el.voffset) > el.vopen * 0.5;
      } else if (el.kind === "mask") {
        if (el.side === "top") blocked = y >= hh - el.vcover * el.vh;
        else if (el.side === "bottom") blocked = y <= -hh + el.vcover * el.vh;
        else blocked = abs(y) <= el.vcover * el.vh * 0.5;
      } else if (el.kind === "slit") {
        blocked = true;
        for (let k = 0; k < el.vcount; k++) {
          const yc = (k - (el.vcount - 1) * 0.5) * el.vspacing;
          if (abs(y - yc) <= el.vslit * 0.5) { blocked = false; break; }
        }
      }
      if (blocked) {
        recordTerminal(false);
        firstBounceDone = true;
        continue;
      }
      // Transmitted through opening (possibly diffracting for grating or slit with orders > 0)
      if (el.kind === "grating" || (el.kind === "slit" && el.vorders > 0)) {
        const ldx = dx * el.c + dy * el.s;
        const ldy = -dx * el.s + dy * el.c;
        const sgnX = ldx >= 0 ? 1 : -1;
        const sinIn = ldy / (Math.hypot(ldx, ldy) || 1);
        const M = el.vorders;
        const validOrders: number[] = [];
        for (let m = -M; m <= M; m++) {
          const sinOut = sinIn + (m * wl) / el.vpitch;
          if (abs(sinOut) < 0.995) validOrders.push(m);
        }
        const share = power / max(1, validOrders.length);
        for (const m of validOrders) {
          const sinOut = sinIn + (m * wl) / el.vpitch;
          const cosOut = sqrt(max(0, 1 - sinOut * sinOut)) * sgnX;
          const wdx = cosOut * el.c - sinOut * el.s;
          const wdy = cosOut * el.s + sinOut * el.c;
          pushRay(hx + wdx * 1e-4, hy + wdy * 1e-4, wdx, wdy, share, wl, nCur, depth + 1, p0r, p0i, p1r, p1i, up, rIdx, m === 0 ? flags : (flags | 2));
        }
      } else {
        pushRay(hx + dx * 1e-4, hy + dy * 1e-4, dx, dy, power, wl, nCur, depth, p0r, p0i, p1r, p1i, up, rIdx, flags);
      }
      continue;
    }

    if (el.type === "lens" && !el.hasR12) {
      // Thin lens exact slope deflection
      const ldx = dx * el.c + dy * el.s;
      const ldy = -dx * el.s + dy * el.c;
      if (abs(ldx) < 1e-9) { recordTerminal(false); continue; }
      const sgn = ldx > 0 ? 1 : -1;
      const nLam = indexAt(el.vn, el.vabbe, el.vdisp, wl);
      const fEff = el.vabbe > 0 || el.vdisp !== 0 ? el.vf * ((el.vn - 1) / max(0.01, nLam - 1)) : el.vf;
      const slopeIn = ldy / ldx;
      const slopeOut = slopeIn - (sgn * hit.yLoc) / fEff;
      const outLdx = sgn;
      const outLdy = slopeOut * sgn;
      const L = Math.hypot(outLdx, outLdy);
      const wdx = (outLdx / L) * el.c - (outLdy / L) * el.s;
      const wdy = (outLdx / L) * el.s + (outLdy / L) * el.c;
      if (isChief && !firstBounceDone) {
        res.refract = acos(clamp(abs(outLdx / L), 0, 1));
        firstBounceDone = true;
      }
      if (el === imagingEl) {
        passedImaging++;
        // Virtual backward extension dashed line
        if (res.imgValid && !res.imgReal && rayEl.virtual) {
          addSeg(hx, hy, res.imgTipX, res.imgTipY, power * 0.65, wl, 1, rIdx, 0);
        }
      }
      pushRay(hx + wdx * 1e-4, hy + wdy * 1e-4, wdx, wdy, power, wl, nCur, depth + 1, p0r, p0i, p1r, p1i, up, rIdx, flags);
      continue;
    }

    if (el.type === "mirror") {
      // Back side absorbs unless twoSided
      if (dn > 0 && !el.twoSided) {
        recordTerminal(false);
        firstBounceDone = true;
        continue;
      }
      let wdx: number, wdy: number;
      if (hit.part === 1 && Number.isFinite(el.vf)) {
        // Paraxial thin curved mirror
        const ldx = dx * el.c + dy * el.s;
        const ldy = -dx * el.s + dy * el.c;
        const slopeIn = ldy / (abs(ldx) > 1e-9 ? ldx : 1e-9);
        const slopeOut = hit.yLoc / el.vf - slopeIn;
        const sgn = ldx >= 0 ? -1 : 1;
        const L = Math.hypot(1, slopeOut);
        const outLdx = sgn / L;
        const outLdy = (sgn * slopeOut) / L;
        wdx = outLdx * el.c - outLdy * el.s;
        wdy = outLdx * el.s + outLdy * el.c;
      } else {
        // Exact reflection
        wdx = dx + 2 * cosI * inx;
        wdy = dy + 2 * cosI * iny;
      }
      if (isChief && !firstBounceDone) firstBounceDone = true;
      if (el === imagingEl) {
        passedImaging++;
        if (res.imgValid && !res.imgReal && rayEl.virtual) {
          addSeg(hx, hy, res.imgTipX, res.imgTipY, power * 0.65, wl, 1, rIdx, 0);
        }
      }
      pushRay(hx + wdx * 1e-4, hy + wdy * 1e-4, wdx, wdy, power, wl, nCur, depth + 1, p0r, p0i, p1r, p1i, up, rIdx, flags);
      continue;
    }

    if (el.type === "eye" || el.type === "camera") {
      if (hit.part === 1) {
        // Blocked by iris / housing
        recordTerminal(false);
        firstBounceDone = true;
        continue;
      }
      if (hit.part === 2) {
        // Hit retina / sensor
        recordSurfaceHit();
        recordTerminal(true);
        firstBounceDone = true;
        continue;
      }
      // Refract through eye / camera front lens
      const ldx = dx * el.c + dy * el.s;
      const ldy = -dx * el.s + dy * el.c;
      if (abs(ldx) < 1e-9) { recordTerminal(false); continue; }
      const sgn = ldx > 0 ? 1 : -1;
      const slopeOut = ldy / ldx - (sgn * hit.yLoc) / el.vf;
      const L = Math.hypot(1, slopeOut);
      const outLdx = sgn / L, outLdy = (sgn * slopeOut) / L;
      const wdx = outLdx * el.c - outLdy * el.s;
      const wdy = outLdx * el.s + outLdy * el.c;
      if (isChief && !firstBounceDone) { res.refract = acos(clamp(abs(outLdx), 0, 1)); firstBounceDone = true; }
      pushRay(hx + wdx * 1e-4, hy + wdy * 1e-4, wdx, wdy, power, wl, nCur, depth + 1, p0r, p0i, p1r, p1i, up, rIdx, flags);
      continue;
    }

    if (el.type === "splitter" && hit.part === 1) {
      const R = el.vreflect;
      const rdx = dx + 2 * cosI * inx;
      const rdy = dy + 2 * cosI * iny;
      if (1 - R > 0.004) pushRay(hx + dx * 1e-4, hy + dy * 1e-4, dx, dy, power * (1 - R), wl, nCur, depth + 1, p0r, p0i, p1r, p1i, up, rIdx, flags);
      if (R > 0.004) pushRay(hx + rdx * 1e-4, hy + rdy * 1e-4, rdx, rdy, power * R, wl, nCur, depth + 1, p0r, p0i, p1r, p1i, up, rIdx, flags | 2);
      firstBounceDone = true;
      continue;
    }

    if (el.type === "polarizer") {
      const ca = cos(el.vaxis), sa = sin(el.vaxis);
      if (el.kind === "linear") {
        if (up > 0.5) {
          // Unpolarized -> 50% linearly polarized along axis
          pushRay(hx + dx * 1e-4, hy + dy * 1e-4, dx, dy, power * 0.5, wl, nCur, depth + 1, ca, 0, sa, 0, 0, rIdx, flags);
        } else {
          // Malus's law via exact Jones projection
          const dr = p0r * ca + p1r * sa;
          const di = p0i * ca + p1i * sa;
          const frac = dr * dr + di * di;
          const newP = power * frac;
          if (newP > 0.004) {
            const norm = 1 / sqrt(frac);
            pushRay(hx + dx * 1e-4, hy + dy * 1e-4, dx, dy, newP, wl, nCur, depth + 1, dr * norm * ca, di * norm * ca, dr * norm * sa, di * norm * sa, 0, rIdx, flags);
          } else {
            recordTerminal(false);
            if (isChief) res.power = 0;
          }
        }
      } else {
        // Wave plate (quarter / half / custom retarder): phase shift slow axis by vretard
        if (up > 0.5) {
          pushRay(hx + dx * 1e-4, hy + dy * 1e-4, dx, dy, power, wl, nCur, depth + 1, p0r, p0i, p1r, p1i, 1, rIdx, flags);
        } else {
          const fr = p0r * ca + p1r * sa, fi = p0i * ca + p1i * sa;
          const sr = -p0r * sa + p1r * ca, si = -p0i * sa + p1i * ca;
          const cd = cos(el.vretard), sd = sin(el.vretard);
          const sr2 = sr * cd - si * sd, si2 = sr * sd + si * cd;
          const n0r = fr * ca - sr2 * sa, n0i = fi * ca - si2 * sa;
          const n1r = fr * sa + sr2 * ca, n1i = fi * sa + si2 * ca;
          pushRay(hx + dx * 1e-4, hy + dy * 1e-4, dx, dy, power, wl, nCur, depth + 1, n0r, n0i, n1r, n1i, 0, rIdx, flags);
        }
      }
      firstBounceDone = true;
      continue;
    }

    // --- Dielectric interface (prism, slab, thick lens, splitter cube outer, fibre) ---
    let n1 = 1, n2 = 1;
    const entering = dn < 0; // dot(d, outwardNormal) < 0 means going from outside into inside
    if (el.type === "fibre") {
      // Protective buffer jacket absorbs rays that leak through the cladding wall
      if (hit.part === 3 && !entering && el.jacket) {
        recordTerminal(false);
        if (isChief) res.power = 0;
        firstBounceDone = true;
        continue;
      }
      const nCore = indexAt(el.vn, el.vabbe, el.vdisp, wl);
      const nClad = el.vnClad;
      if (hit.part === 0) { // core end <-> air
        n1 = entering ? 1 : nCore;
        n2 = entering ? nCore : 1;
      } else if (hit.part === 1) { // clad end <-> air
        n1 = entering ? 1 : nClad;
        n2 = entering ? nClad : 1;
      } else if (hit.part === 2) { // core <-> cladding (outward normal points from core to clad)
        n1 = entering ? nClad : nCore;
        n2 = entering ? nCore : nClad;
      } else { // cladding <-> air (when jacket: false)
        n1 = entering ? 1 : nClad;
        n2 = entering ? nClad : 1;
      }
    } else {
      const nMat = indexAt(el.vn, el.vabbe, el.vdisp, wl);
      n1 = entering ? 1 : nMat;
      n2 = entering ? nMat : 1;
    }

    const eta = n1 / n2;
    const sin2T = eta * eta * max(0, 1 - cosI * cosI);
    const rdx = dx + 2 * cosI * inx;
    const rdy = dy + 2 * cosI * iny;

    if (sin2T >= 1 - 1e-12) {
      // Total internal reflection!
      if (isChief) {
        res.tir = 1;
        if (!firstBounceDone) { res.refract = NaN; firstBounceDone = true; }
      }
      // Mark segment as TIR bounce
      if (res.segCount > 0) res.segs[(res.segCount - 1) * SEG_STRIDE + 10] = 1;
      pushRay(hx + rdx * 1e-4, hy + rdy * 1e-4, rdx, rdy, power, wl, n1, depth + 1, p0r, p0i, p1r, p1i, up, rIdx, flags);
    } else {
      const cosT = sqrt(max(0, 1 - sin2T));
      const k = eta * cosI - cosT;
      const tdx = eta * dx + k * inx;
      const tdy = eta * dy + k * iny;
      if (isChief && !firstBounceDone) {
        res.refract = acos(clamp(cosT, 0, 1));
        firstBounceDone = true;
      }
      let R = 0;
      if (rayEl.fresnel) {
        const [Rs, Rp] = fresnelReflect(n1, n2, cosI, cosT);
        if (up > 0.5) R = 0.5 * (Rs + Rp);
        else {
          const iP = p0r * p0r + p0i * p0i;
          const iS = p1r * p1r + p1i * p1i;
          const tot = iP + iS || 1;
          R = (iP * Rp + iS * Rs) / tot;
        }
      }
      const T = 1 - R;
      if (T > 0.004) pushRay(hx + tdx * 1e-4, hy + tdy * 1e-4, tdx, tdy, power * T, wl, n2, depth + 1, p0r, p0i, p1r, p1i, up, rIdx, flags);
      if (R > 0.004) pushRay(hx + rdx * 1e-4, hy + rdy * 1e-4, rdx, rdy, power * R, wl, n1, depth + 1, p0r, p0i, p1r, p1i, up, rIdx, flags | 2);
    }
  }

  // Average transmitted power for fan/bundle (especially half-covered lens!)
  if (objEl && imagingEl && initialRays > 0) {
    res.imgPower = clamp(passedImaging / initialRays, 0, 1);
    if (kind === "fan" || kind === "bundle") res.power = res.imgPower;
  } else if ((kind === "bundle" || kind === "fan") && initialRays > 0 && !rayEl.fresnel) {
    res.power = clamp(totalPowerEnd / initialRays, 0, 1);
  }
}

/** Evaluates the entire optical system once per environment change. */
function evaluateOptics(run: OpticsRun, e: Env, dark = false): OpticsRun {
  let same = run.ready && run.lastDark === dark;
  const slots = run.slots;
  const prev = run.prev;
  for (let i = 0; i < slots.length; i++) {
    const v = e[slots[i]];
    if (prev[i] !== v) { same = false; prev[i] = v; }
  }
  if (same) return run;
  run.ready = true;
  run.lastDark = dark;
  run.hitLen = 0;
  updateNodes(run, e);
  for (const el of run.nodes) {
    if (el.type === "ray") traceRayNode(run, el, run.rays.get(el.id)!, e, dark);
  }
  return run;
}

// ------------------------------------------------------------------ Vocab.model

function opticsModel(
  doc: StemDoc,
  scope: Scope,
  compile: (src: unknown, path: string) => Compiled | null,
  _err: (path: string, message: string) => void,
): Map<string, Work> {
  const entries = Object.entries(doc.nodes);
  if (!entries.some(([, n]) => OPTIC_TYPES.has(n.type))) return new Map();

  const deps = new Set<number>();
  const num = (v: unknown, path: string): Fn | null => {
    if (v === undefined) return null;
    const c = compile(v, path);
    if (!c) return null;
    c.deps.forEach((d) => deps.add(d));
    return c.f;
  };
  const vec3 = (v: unknown, path: string): [Fn, Fn, Fn] | null => {
    if (!Array.isArray(v)) return null;
    const a = num(v[0] ?? 0, `${path}.0`) ?? (() => 0);
    const b = num(v[1] ?? 0, `${path}.1`) ?? (() => 0);
    const c = num(v[2] ?? 0, `${path}.2`) ?? (() => 0);
    return [a, b, c];
  };
  const parseRef = (v: unknown): { id: string; port?: string } | null => {
    if (typeof v !== "string") return null;
    const [id, port] = v.split(".");
    return doc.nodes[id] ? { id, port } : null;
  };

  const nodes: EvalNode[] = [];
  const byId = new Map<string, EvalNode>();
  const rays = new Map<string, RayResult>();

  for (const [id, raw] of entries) {
    if (!OPTIC_TYPES.has(raw.type)) continue;
    const path = `nodes.${id}`;
    // Collect parent group transforms
    const parentAt: [Fn, Fn, Fn][] = [];
    const parentRot: [Fn, Fn, Fn][] = [];
    const parentShow: Fn[] = [];
    let gid = raw.in;
    const seen = new Set<string>();
    while (gid && doc.nodes[gid] && !seen.has(gid)) {
      seen.add(gid);
      const g = doc.nodes[gid];
      if (Array.isArray(g.at)) parentAt.push(vec3(g.at, `nodes.${gid}.at`)!);
      else parentAt.push([() => 0, () => 0, () => 0]);
      if (Array.isArray(g.rot)) parentRot.push(vec3(g.rot, `nodes.${gid}.rot`)!);
      else parentRot.push([() => 0, () => 0, () => 0]);
      const gs = num(g.show, `nodes.${gid}.show`);
      if (gs) parentShow.push(gs);
      gid = g.in;
    }

    const r = raw as Record<string, unknown>;
    const sizeVal = Array.isArray(r.size)
      ? ([num(r.size[0], `${path}.size.0`) ?? (() => 1), num(r.size[1], `${path}.size.1`) ?? (() => 1)] as [Fn, Fn])
      : num(r.size, `${path}.size`);
    const wls = Array.isArray(r.wavelengths) ? r.wavelengths.map((w, i) => num(w, `${path}.wavelengths.${i}`) ?? (() => 589)) : null;

    const kindDefault = raw.type === "mirror"
      ? (r.f !== undefined || r.r !== undefined ? "concave" : "plane")
      : raw.type === "aperture" ? "stop"
      : raw.type === "splitter" ? "plate"
      : raw.type === "polarizer" ? "linear"
      : raw.type === "prism" ? "isosceles"
      : raw.type === "ray" ? (r.count !== undefined ? "bundle" : "single")
      : "";

    const el: EvalNode = {
      id,
      type: raw.type,
      group: raw.in ?? "",
      atFns: Array.isArray(raw.at) ? vec3(raw.at, `${path}.at`) : null,
      atRef: parseRef(raw.at),
      fromRef: parseRef(r.from),
      fromFns: Array.isArray(r.from) ? vec3(r.from, `${path}.from`) : null,
      throughId: typeof r.through === "string" && doc.nodes[r.through] ? r.through : null,
      parentAt,
      parentRot,
      parentShow,
      rotZ: Array.isArray(raw.rot) ? num(raw.rot[2], `${path}.rot.2`) : null,
      angle: num(r.angle, `${path}.angle`),
      show: num(raw.show, `${path}.show`),
      f: num(r.f, `${path}.f`),
      r: num(r.r, `${path}.r`),
      r1: num(r.r1, `${path}.r1`),
      r2: num(r.r2, `${path}.r2`),
      thick: num(r.thick, `${path}.thick`),
      height: num(r.height, `${path}.height`),
      width: num(r.width, `${path}.width`),
      size: sizeVal,
      n: num(r.n, `${path}.n`),
      nClad: num(r.nClad, `${path}.nClad`),
      abbe: num(r.abbe, `${path}.abbe`),
      disp: num(r.dispersion, `${path}.dispersion`),
      apex: num(r.apex, `${path}.apex`),
      open: num(r.open, `${path}.open`),
      offset: num(r.offset, `${path}.offset`),
      cover: num(r.cover, `${path}.cover`),
      count: num(r.count, `${path}.count`),
      spacing: num(r.spacing, `${path}.spacing`),
      slit: num(r.slit, `${path}.slit`),
      pitch: num(r.pitch, `${path}.pitch`),
      orders: num(r.orders, `${path}.orders`),
      reflect: num(r.reflect, `${path}.reflect`),
      axis: num(r.axis, `${path}.axis`),
      retard: num(r.retard, `${path}.retard`),
      length: num(r.length, `${path}.length`),
      tail: num(r.tail, `${path}.tail`),
      core: num(r.core, `${path}.core`),
      cladding: num(r.cladding, `${path}.cladding`),
      bend: num(r.bend, `${path}.bend`),
      pupil: num(r.pupil, `${path}.pupil`),
      sensor: num(r.sensor, `${path}.sensor`),
      aperture: num(r.aperture, `${path}.aperture`),
      spread: num(r.spread, `${path}.spread`),
      bounces: num(r.bounces, `${path}.bounces`),
      wl: num(r.wavelength, `${path}.wavelength`),
      wls,
      polAngle: num(r.polAngle, `${path}.polAngle`),
      kind: String(r.kind ?? kindDefault),
      shape: String(r.shape ?? ""),
      side: String(r.side ?? "top"),
      thin: r.thin === true,
      twoSided: r.twoSided === true,
      jacket: r.jacket !== false,
      spectrum: r.spectrum === true,
      fresnel: r.fresnel === true,
      virtual: r.virtual !== false,
      image: r.image !== false,
      dim: r.dim !== false,
      polKind: String(r.polarization ?? "unpolarized"),
      hasF: r.f !== undefined,
      hasR: r.r !== undefined,
      hasR12: r.r1 !== undefined || r.r2 !== undefined,
      hasSpread: r.spread !== undefined,
      hasWl: r.wavelength !== undefined,
      hasLength: r.length !== undefined,
      vis: 1, x: 0, y: 0, z: 0, ang: 0, c: 1, s: 0,
      vf: 2, vr: 4, vr1: 0, vr2: 0, vthick: 0.4, vh: 2.4, vw: 1.4, vn: 1.5, vnClad: 1.42,
      vabbe: 0, vdisp: 0, vapex: PI / 3, vopen: 1, voffset: 0, vcover: 0.5, vcount: 2,
      vspacing: 0.55, vslit: 0.14, vpitch: 1500, vorders: 0, vreflect: 0.5, vaxis: 0, vretard: 0,
      vlength: 6, vcore: 0.7, vcladding: 1.3, vbend: 0, vpupil: 0.7, vsensor: 1.5, vaperture: 1,
      px0: 0, py0: 0, px1: 0, py1: 0, px2: 0, py2: 0,
      hitCount: 0, hitPower: 0, hitYSum: 0, hitYFirst: NaN, hitYMin: Infinity, hitYMax: -Infinity,
    };
    nodes.push(el);
    byId.set(id, el);
    if (raw.type === "ray") rays.set(id, makeRayResult());
  }

  const slots = [...deps];
  const run: OpticsRun = {
    deps,
    slots,
    prev: new Float64Array(slots.length).fill(NaN),
    ready: false,
    lastDark: false,
    nodes,
    byId,
    rays,
    queue: new Float64Array(MAX_QUEUE * Q_STRIDE),
    hit: makeHit(),
    hits: new Float64Array(MAX_HITS * HIT_STRIDE),
    hitLen: 0,
    rgbTmp: [0, 0, 0],
    eval: (e, dark = false) => evaluateOptics(run, e, dark),
  };

  // Register formula reader functions on scope
  const reg0 = (id: string, suffix: string, read: (r: OpticsRun) => number) => {
    const name = `${id.replaceAll("-", "_")}_${suffix}`;
    if (scope.fns.has(name) || scope.has(name)) return;
    scope.fns.set(name, { args: [], slots: [], deps, native: true, ast: { k: "sym", name: "none", pos: 0 }, body: (e) => read(run.eval(e, run.lastDark)) });
  };
  const reg1 = (id: string, suffix: string, argName: string, read: (r: OpticsRun, a: number) => number) => {
    const name = `${id.replaceAll("-", "_")}_${suffix}`;
    if (scope.fns.has(name) || scope.has(name)) return;
    const inner = new Scope(scope);
    const s0 = inner.add(argName);
    scope.fns.set(name, { args: [argName], slots: [s0], deps, native: true, ast: { k: "sym", name: "none", pos: 0 }, body: (e) => read(run.eval(e, run.lastDark), e[s0]) });
  };

  const runs = new Map<string, Work>();
  for (const el of nodes) {
    runs.set(el.id, run);
    if (el.type === "ray") {
      const res = rays.get(el.id)!;
      reg0(el.id, "hitX", () => res.hitX);
      reg0(el.id, "hitY", () => res.hitY);
      reg0(el.id, "angle", () => res.angle);
      reg0(el.id, "incident", () => res.incident);
      reg0(el.id, "refract", () => res.refract);
      reg0(el.id, "deviation", () => res.deviation);
      reg0(el.id, "power", () => res.power);
      reg0(el.id, "bounces", () => res.bounces);
      reg0(el.id, "tir", () => res.tir);
      reg0(el.id, "imageX", () => res.imgBaseX);
      reg0(el.id, "imageY", () => res.imgTipY);
      reg0(el.id, "imageDist", () => res.imgDist);
      reg0(el.id, "mag", () => res.imgMag);
      reg1(el.id, "rayHitX", "i", (_, i) => { const k = Math.round(i); return k >= 0 && k < res.rayCount ? res.rayHitX[k] : NaN; });
      reg1(el.id, "rayHitY", "i", (_, i) => { const k = Math.round(i); return k >= 0 && k < res.rayCount ? res.rayHitY[k] : NaN; });
      reg1(el.id, "rayAngle", "i", (_, i) => { const k = Math.round(i); return k >= 0 && k < res.rayCount ? res.rayAngle[k] : NaN; });
      reg1(el.id, "rayPower", "i", (_, i) => { const k = Math.round(i); return k >= 0 && k < res.rayCount ? res.rayPower[k] : NaN; });
    } else if (el.type === "lens" || el.type === "mirror") {
      const findObjImg = () => {
        const obj = run.nodes.find((q) => q.type === "object" && q.group === el.group && q.vis > 0.01);
        if (!obj) return null;
        const [ox, oy] = worldPort(obj, "base");
        return gaussImage(ox, oy, obj.vh, el.x, el.y, el.c, el.s, el.vf, el.type === "mirror");
      };
      reg0(el.id, "f", () => el.vf);
      reg0(el.id, "imageX", () => findObjImg()?.baseX ?? NaN);
      reg0(el.id, "imageY", () => findObjImg()?.tipY ?? NaN);
      reg0(el.id, "imageDist", () => findObjImg()?.sPrime ?? NaN);
      reg0(el.id, "mag", () => findObjImg()?.mag ?? NaN);
    } else if (el.type === "fibre") {
      reg0(el.id, "critical", () => (el.vnClad <= el.vn ? asin(clamp(el.vnClad / el.vn, 0, 1)) : NaN));
      reg0(el.id, "na", () => (el.vn > el.vnClad ? sqrt(el.vn * el.vn - el.vnClad * el.vnClad) : 0));
      reg0(el.id, "accept", () => {
        const na = el.vn > el.vnClad ? sqrt(el.vn * el.vn - el.vnClad * el.vnClad) : 0;
        return asin(clamp(na, 0, 1));
      });
    } else if (el.type === "screen") {
      reg0(el.id, "hits", () => el.hitCount);
      reg0(el.id, "power", () => el.hitPower);
      reg0(el.id, "hitY", () => (el.hitCount > 0 ? el.hitYSum / el.hitCount : NaN));
    } else if (el.type === "eye" || el.type === "camera") {
      const findObjImg = () => {
        const obj = run.nodes.find((q) => q.type === "object" && q.group === el.group && q.vis > 0.01);
        if (!obj) return null;
        const [ox, oy] = worldPort(obj, "base");
        const [lx, ly] = worldPort(el, "lens");
        return gaussImage(ox, oy, obj.vh, lx, ly, el.c, el.s, el.vf, false);
      };
      reg0(el.id, "f", () => el.vf);
      reg0(el.id, "imageDist", () => findObjImg()?.sPrime ?? NaN);
      reg0(el.id, "blur", () => (el.hitCount >= 2 ? el.hitYMax - el.hitYMin : 0));
    }
  }
  return runs;
}

// ------------------------------------------------------------------ drawing helpers

const GLASS_LIGHT: RGB = rgb("#88bfe0");
const GLASS_DARK: RGB = rgb("#6cb8e6");
const CLAD_LIGHT: RGB = rgb("#b8ccd8");
const CLAD_DARK: RGB = rgb("#4c6473");
const MIRROR_FACE: RGB = rgb("#dce3e8");
const SCREEN_LIGHT: RGB = rgb("#fcfcfa");
const SCREEN_DARK: RGB = rgb("#34373b");
const FLAT_SURF: Surface = { ...painted, glow: 0.92 };
const GLASS_SURF: Surface = { rough: 0.06, metal: 0.04, glow: 0.1 };
const SILVER_SURF: Surface = { rough: 0.12, metal: 0.92, glow: 0.05 };

const rotZM = (a: number): M4 => Float64Array.of(cos(a), sin(a), 0, 0, -sin(a), cos(a), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);

function arrowMesh(kit: Draw, m: M4, from: V3, to: V3, r: number, alpha: number, color: RGB, flat: number) {
  const d = sub(to, from);
  const L = len(d);
  if (!(L > r * 0.6) || !Number.isFinite(L) || alpha < 0.004) return;
  const h = min(r * 6.0, L * 0.45);
  const w = min(r * 2.4, h * 0.48) * 2;
  const dir = unit(d);
  const neck: V3 = [from[0] + dir[0] * (L - h), from[1] + dir[1] * (L - h), from[2] + dir[2] * (L - h)];
  const mid: V3 = [(from[0] + neck[0]) * 0.5, (from[1] + neck[1]) * 0.5, (from[2] + neck[2]) * 0.5];
  const look: Surface = { ...painted, glow: 0.3 + 0.7 * flat };
  if (L - h > 1e-6) kit.put(G.rod(kit.sides(8, 16)), mul(m, along(mid, d, 1, [2 * r, L - h, 2 * r])), alpha, 0, look, color);
  kit.put(G.cone(kit.sides(10, 20)), mul(m, along(neck, d, 1, [w, h, w])), alpha, 0, look, color);
}

function makeWords(s: string): Words {
  const parts: { t: "text" | "tex"; s: string }[] = [];
  let i = 0;
  for (const m of s.matchAll(/\$([^$]+)\$/g)) {
    if (m.index! > i) parts.push({ t: "text", s: s.slice(i, m.index!) });
    parts.push({ t: "tex", s: m[1] });
    i = m.index! + m[0].length;
  }
  if (i < s.length) parts.push({ t: "text", s: s.slice(i) });
  return { "": parts };
}
const W_F = makeWords("$F$");
const W_FP = makeWords("$F'$");
const W_C = makeWords("$C$");
const W_IMG = makeWords("Image");
const W_RET = makeWords("Retina");
const W_SENS = makeWords("Sensor");

/** Draws a focal/centre dot + label on the optical axis. */
function drawAxisMark(kit: Draw, m: M4, x: number, r: number, alpha: number, label: Words | null, key: string, tone: Tone, u: number) {
  const c = kit.theme.tones[tone];
  kit.put(G.ball(kit.sides(10, 18)), mul(m, compose([x, 0, 0.02], [0, 0, 0], [r * 2, r * 2, r * 2])), alpha, 0, FLAT_SURF, c);
  if (label) kit.say([x, -r * 2.2 - u * 1.1, 0.04], "bottom", label, { tone, key, alpha, size: 0.9 });
}

/** Lens 2D cross-section outline (half-height hh, thickness d, left/right sags). */
function lensOutline(hh: number, d: number, r1: number, r2: number, isThick: boolean, f: number, shape: string, seg = 22): [number, number][] {
  const pts: [number, number][] = [];
  if (!isThick) {
    const conv = shape ? !shape.includes("concave") : f >= 0;
    const planoL = shape === "plano-convex" || shape === "plano-concave";
    const sag = conv ? d * 0.48 : -d * 0.34;
    const edge = conv ? max(d * 0.14, hh * 0.02) : d * 0.56;
    // Left curve bottom -> top
    for (let i = 0; i <= seg; i++) {
      const u = (i / seg) * 2 - 1; // -1..1
      const y = u * hh;
      const xL = planoL ? -edge * 0.5 : -(edge * 0.5 + sag * (1 - u * u));
      pts.push([xL, y]);
    }
    // Right curve top -> bottom
    for (let i = seg; i >= 0; i--) {
      const u = (i / seg) * 2 - 1;
      const y = u * hh;
      const xR = edge * 0.5 + sag * (1 - u * u);
      pts.push([xR, y]);
    }
    return pts;
  }
  const d2 = d * 0.5;
  let hEff = hh;
  if (abs(r1) > 1e-6 && abs(r1) < 1e6) hEff = min(hEff, abs(r1) * 0.94);
  if (abs(r2) > 1e-6 && abs(r2) < 1e6) hEff = min(hEff, abs(r2) * 0.94);
  const xAt = (v: number, r: number, y: number) => {
    if (abs(r) < 1e-6 || abs(r) >= 1e6) return v;
    const R = abs(r);
    const sag = R - sqrt(max(0, R * R - y * y));
    return v + (r > 0 ? sag : -sag);
  };
  for (let i = 0; i <= seg; i++) {
    const y = ((i / seg) * 2 - 1) * hEff;
    pts.push([xAt(-d2, r1, y), y]);
  }
  for (let i = seg; i >= 0; i--) {
    const y = ((i / seg) * 2 - 1) * hEff;
    pts.push([xAt(d2, r2, y), y]);
  }
  return pts;
}

/** Builds a 3D revolved lens profile [radius, axialX] for G.lathe (revolved about y then rotated to x). */
function lensLatheProfile(hh: number, d: number, r1: number, r2: number, isThick: boolean, f: number, shape: string, seg = 16): [number, number][] {
  const out: [number, number][] = [];
  if (!isThick) {
    const conv = shape ? !shape.includes("concave") : f >= 0;
    const planoL = shape === "plano-convex" || shape === "plano-concave";
    const sag = conv ? d * 0.48 : -d * 0.34;
    const edge = conv ? max(d * 0.14, hh * 0.02) : d * 0.56;
    for (let i = 0; i <= seg; i++) {
      const u = i / seg;
      const xL = planoL ? -edge * 0.5 : -(edge * 0.5 + sag * (1 - u * u));
      out.push([u * hh, xL]);
    }
    for (let i = seg; i >= 0; i--) {
      const u = i / seg;
      const xR = edge * 0.5 + sag * (1 - u * u);
      out.push([u * hh, xR]);
    }
    return out;
  }
  const d2 = d * 0.5;
  let hEff = hh;
  if (abs(r1) > 1e-6 && abs(r1) < 1e6) hEff = min(hEff, abs(r1) * 0.94);
  if (abs(r2) > 1e-6 && abs(r2) < 1e6) hEff = min(hEff, abs(r2) * 0.94);
  const xAt = (v: number, r: number, y: number) => {
    if (abs(r) < 1e-6 || abs(r) >= 1e6) return v;
    const R = abs(r);
    const sag = R - sqrt(max(0, R * R - y * y));
    return v + (r > 0 ? sag : -sag);
  };
  for (let i = 0; i <= seg; i++) {
    const y = (i / seg) * hEff;
    out.push([y, xAt(-d2, r1, y)]);
  }
  for (let i = seg; i >= 0; i--) {
    const y = (i / seg) * hEff;
    out.push([y, xAt(d2, r2, y)]);
  }
  return out;
}

// ------------------------------------------------------------------ node drawing

function drawOptics(n: CNode, kit: Draw): void {
  const { e, theme, u, flat } = kit;
  const { type, p, raw } = n;
  const run = p.opticsRun as OpticsRun | undefined;
  if (run) run.eval(e, theme.dark);
  const el = run?.byId.get(n.id);
  const alpha = kit.fade * (p.opacity ? clamp((p.opacity as Fn)(e), 0, 1) : 1);
  if (alpha < 0.004) return;

  const ang = p.angle ? (p.angle as Fn)(e) : 0;
  const m = ang ? mul(kit.m, rotZM(ang)) : kit.m;
  const glassCol = theme.dark ? GLASS_DARK : GLASS_LIGHT;
  const cladCol = theme.dark ? CLAD_DARK : CLAD_LIGHT;
  const ink = theme.tones.ink;
  const accent = theme.tones.accent;
  const tone = (raw.tone as Tone | undefined) ?? "ink";
  const depth = p.depth ? max(0.06, (p.depth as Fn)(e)) : 0.7;

  // Helper: draw stroke in rotated local space m
  const localLine = (pts: number[], a: number, w: number, t: Tone, dash = false, col?: RGB) => {
    if (pts.length < 6 || a < 0.004) return;
    const out = new Float32Array(pts.length);
    for (let i = 0; i < pts.length; i += 3) {
      const x = pts[i], y = pts[i + 1], z = pts[i + 2];
      out[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
      out[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      out[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    }
    const c = col ?? theme.tones[t];
    kit.out.push({ t: "line", node: n.id, p: out, c: [c[0], c[1], c[2], a], width: w, dash });
  };

  const outlineLoop = (pts: [number, number][], z: number): number[] => {
    const arr: number[] = [];
    for (const [x, y] of pts) arr.push(x, y, z);
    if (pts.length) arr.push(pts[0][0], pts[0][1], z);
    return arr;
  };

  // ---- 1. object ----
  if (type === "object") {
    const h = el ? el.vh : (p.height ? (p.height as Fn)(e) : 1.0);
    const col = theme.tones[(raw.tone as Tone | undefined) ?? "velocity"];
    const r = max(u * 0.52, abs(h) * 0.036);
    arrowMesh(kit, m, [0, 0, 0], [0, h, 0], r, alpha, col, flat);
    // Small base tick on optical axis
    localLine([-r * 2.5, 0, 0.01, r * 2.5, 0, 0.01], alpha * 0.7, 1.8, "ink");
    kit.words([0, h >= 0 ? h + u * 1.4 : h - u * 1.4, 0], h >= 0 ? "top" : "bottom");
    return;
  }

  // ---- 2. lens ----
  if (type === "lens") {
    const hh = (el ? el.vh : 2.4) * 0.5;
    const f = el ? el.vf : 2.0;
    const isThick = !!el?.hasR12;
    const d = el ? el.vthick : hh * 0.28;
    const r1 = el?.vr1 ?? 0;
    const r2 = el?.vr2 ?? 0;
    const shape = el?.shape ?? "";

    // Optical axis line (dashed muted line)
    if (raw.axis !== false) {
      const span = Number.isFinite(f) ? max(abs(f) * 2.5, hh * 2.8) : hh * 3.0;
      localLine([-span, 0, -0.02, span, 0, -0.02], alpha * 0.42, 1.2, "muted", true);
    }

    if (flat >= 0.5) {
      const pts = lensOutline(hh, d, r1, r2, isThick, f, shape, 20);
      const geo = G.extrude(pts, [], 0.04);
      kit.put(geo, m, alpha * 0.26, 0, FLAT_SURF, glassCol, true);
      localLine(outlineLoop(pts, 0.03), alpha * 0.9, 1.9, "field");
      // Thin lens vertical centre line + schematic arrowheads at tips
      if (!isThick) {
        localLine([0, -hh, 0.03, 0, hh, 0.03], alpha * 0.35, 1.1, "field", true);
        const tick = min(hh * 0.1, u * 1.8);
        const dir = f >= 0 ? 1 : -1;
        localLine([-tick, hh - dir * tick, 0.03, 0, hh, 0.03, tick, hh - dir * tick, 0.03], alpha * 0.85, 1.8, "field");
        localLine([-tick, -hh + dir * tick, 0.03, 0, -hh, 0.03, tick, -hh + dir * tick, 0.03], alpha * 0.85, 1.8, "field");
      }
    } else {
      const prof = lensLatheProfile(hh, d, r1, r2, isThick, f, shape, 16);
      const seg = kit.sides(20, 36);
      const geo = G.lathe(prof, 0, TAU, seg);
      // Lathe revolves around y; rotate -pi/2 around z so axis aligns with x
      const mLens = mul(m, rotZM(-PI * 0.5));
      kit.put(geo, mLens, alpha * 0.32, 0, GLASS_SURF, glassCol, true);
      // Crisp equatorial outline in x-y plane so lens reads clearly in 3D too
      const pts = lensOutline(hh, d, r1, r2, isThick, f, shape, 20);
      localLine(outlineLoop(pts, 0), alpha * 0.65, 1.4, "field");
    }

    // Focal point markers F and F'
    if (raw.focal !== false && Number.isFinite(f) && abs(f) > 1e-4 && abs(f) < 1e4) {
      const dotR = max(u * 0.55, hh * 0.032);
      const showLabels = raw.marks !== "none";
      drawAxisMark(kit, m, -f, dotR, alpha * 0.9, showLabels ? W_F : null, "f1", "accent", u);
      drawAxisMark(kit, m, f, dotR, alpha * 0.9, showLabels ? W_FP : null, "f2", "accent", u);
    }
    kit.words([0, hh + u * 1.5, 0], "top");
    return;
  }

  // ---- 3. mirror ----
  if (type === "mirror") {
    const hh = (el ? el.vh : 2.4) * 0.5;
    const f = el ? el.vf : Infinity;
    const R = el ? el.vr : Infinity;
    const curved = Number.isFinite(R) && abs(R) < 1e4 && !el?.thin;
    const hEff = curved ? min(hh, abs(R) * 0.92) : hh;

    if (raw.axis !== false && Number.isFinite(f) && abs(f) < 1e4) {
      const span = max(abs(f) * 2.5, hh * 2.6);
      localLine([-span, 0, -0.02, span, 0, -0.02], alpha * 0.42, 1.2, "muted", true);
    }

    const seg = 24;
    const frontPts: [number, number][] = [];
    const backPts: [number, number][] = [];
    const thick = max(u * 0.9, hh * 0.06);
    for (let i = 0; i <= seg; i++) {
      const y = ((i / seg) * 2 - 1) * hEff;
      let x = 0;
      if (curved) {
        const RR = abs(R);
        const sag = RR - sqrt(max(0, RR * RR - y * y));
        x = R > 0 ? -sag : sag;
      }
      frontPts.push([x, y]);
      backPts.push([x + thick, y]);
    }
    const poly: [number, number][] = [...frontPts, ...backPts.slice().reverse()];
    if (flat >= 0.5) {
      kit.put(G.extrude(poly, [], 0.04), m, alpha * 0.92, 0, FLAT_SURF, theme.dark ? rgb("#4c5258") : rgb("#cfd4d8"));
      // Bright reflective front face line
      localLine(frontPts.flatMap(([x, y]) => [x, y, 0.03]), alpha, 2.6, "field");
      // Classic textbook diagonal hatch lines on the back of the mirror
      const hatch: number[] = [];
      const nH = max(5, Math.round(hEff * 5));
      for (let k = 0; k < nH; k++) {
        const u0 = (k + 0.5) / nH;
        const idx = min(seg - 1, floor(u0 * seg));
        const [bx, by] = backPts[idx];
        hatch.push(bx, by, 0.03, bx + thick * 1.15, by - thick * 1.15, 0.03);
      }
      if (hatch.length >= 6) {
        const out = new Float32Array(hatch.length);
        for (let i = 0; i < hatch.length; i += 3) {
          out[i] = m[0] * hatch[i] + m[4] * hatch[i + 1] + m[12];
          out[i + 1] = m[1] * hatch[i] + m[5] * hatch[i + 1] + m[13];
          out[i + 2] = m[2] * hatch[i] + m[6] * hatch[i + 1] + m[14] + 0.03;
        }
        kit.out.push({ t: "line", node: n.id, p: out, c: [ink[0], ink[1], ink[2], alpha * 0.55], width: 1.2, dash: false, pieces: true });
      }
    } else {
      kit.put(G.extrude(poly, [], depth), m, alpha, 0, SILVER_SURF, MIRROR_FACE);
      // Dark backing plate
      const backBar = backPts.map(([x, y]): [number, number] => [x + thick * 0.5, y]);
      const backPoly: [number, number][] = [...backPts, ...backBar.reverse()];
      kit.put(G.extrude(backPoly, [], depth * 0.98), m, alpha, 0, materials.graphite, theme.dark ? onDark(materials.graphite.color) : materials.graphite.color);
      localLine(frontPts.flatMap(([x, y]) => [x, y, depth * 0.51]), alpha * 0.85, 1.8, "field");
    }

    if (raw.focal !== false && Number.isFinite(f) && abs(f) > 1e-4 && abs(f) < 1e4) {
      const dotR = max(u * 0.55, hh * 0.032);
      const showLabels = raw.marks !== "none";
      drawAxisMark(kit, m, -f, dotR, alpha * 0.9, showLabels ? W_F : null, "f", "accent", u);
      drawAxisMark(kit, m, -2 * f, dotR * 0.9, alpha * 0.75, showLabels ? W_C : null, "c", "muted", u);
    }
    kit.words([thick, hEff + u * 1.5, 0], "top");
    return;
  }

  // ---- 4. prism ----
  if (type === "prism") {
    const sz = el ? el.vh : 2.2;
    const apex = el ? el.vapex : PI / 3;
    const pts: [number, number][] = el?.kind === "right"
      ? [[-sz * 0.5, -sz * 0.5], [sz * 0.5, -sz * 0.5], [-sz * 0.5, sz * 0.5]]
      : [[-sz * tan(apex * 0.5), -sz * 0.45], [sz * tan(apex * 0.5), -sz * 0.45], [0, sz * 0.55]];
    const d3 = flat >= 0.5 ? 0.04 : depth;
    kit.put(G.extrude(pts, [], d3), m, alpha * (flat >= 0.5 ? 0.25 : 0.30), 0, flat >= 0.5 ? FLAT_SURF : GLASS_SURF, glassCol, true);
    localLine(outlineLoop(pts, d3 * 0.5 + 0.01), alpha * 0.9, 1.9, "field");
    if (flat < 0.5) localLine(outlineLoop(pts, -d3 * 0.5 - 0.01), alpha * 0.45, 1.2, "field");
    kit.words([0, pts[2][1] + u * 1.5, 0], "top");
    return;
  }

  // ---- 5. slab ----
  if (type === "slab") {
    const w = el ? el.vw : 1.6;
    const h = el ? el.vh : 2.8;
    const pts: [number, number][] = [[-w * 0.5, -h * 0.5], [w * 0.5, -h * 0.5], [w * 0.5, h * 0.5], [-w * 0.5, h * 0.5]];
    const d3 = flat >= 0.5 ? 0.04 : depth;
    const col = raw.tone ? theme.tones[tone] : glassCol;
    kit.put(G.extrude(pts, [], d3), m, alpha * (flat >= 0.5 ? 0.25 : 0.28), 0, flat >= 0.5 ? FLAT_SURF : GLASS_SURF, col, true);
    localLine(outlineLoop(pts, d3 * 0.5 + 0.01), alpha * 0.88, 1.8, raw.tone ? tone : "field");
    if (flat < 0.5) localLine(outlineLoop(pts, -d3 * 0.5 - 0.01), alpha * 0.4, 1.1, raw.tone ? tone : "field");
    kit.words([0, h * 0.5 + u * 1.4, 0], "top");
    return;
  }

  // ---- 6. aperture (stop, mask, slit, grating) ----
  if (type === "aperture") {
    const h = el ? el.vh : 2.6;
    const hh = h * 0.5;
    const bw = max(u * 1.1, h * 0.036);
    const d3 = flat >= 0.5 ? 0.06 : depth * 0.85;
    const barCol = theme.dark ? onDark(materials.graphite.color) : materials.graphite.color;
    const barSurf = flat >= 0.5 ? FLAT_SURF : materials.graphite;
    const bar = (y0: number, y1: number) => {
      const lenY = y1 - y0;
      if (lenY <= 1e-4) return;
      kit.put(G.box(), mul(m, compose([0, (y0 + y1) * 0.5, 0], [0, 0, 0], [bw, lenY, d3])), alpha, 0.01, barSurf, barCol);
    };
    const kind = el?.kind ?? "stop";
    if (kind === "stop") {
      const o0 = (el?.voffset ?? 0) - (el?.vopen ?? 1) * 0.5;
      const o1 = (el?.voffset ?? 0) + (el?.vopen ?? 1) * 0.5;
      bar(-hh, min(hh, o0));
      bar(max(-hh, o1), hh);
    } else if (kind === "mask") {
      const cov = el?.vcover ?? 0.5;
      if (cov > 1e-4) {
        if (el?.side === "bottom") bar(-hh, -hh + cov * h);
        else if (el?.side === "center") bar(-cov * hh, cov * hh);
        else bar(hh - cov * h, hh);
      }
    } else if (kind === "slit") {
      const cnt = el?.vcount ?? 2;
      const sp = el?.vspacing ?? 0.55;
      const sw = el?.vslit ?? 0.14;
      let cur = -hh;
      for (let k = 0; k < cnt; k++) {
        const yc = (k - (cnt - 1) * 0.5) * sp;
        const a = max(-hh, yc - sw * 0.5);
        const b = min(hh, yc + sw * 0.5);
        if (a > cur) bar(cur, a);
        cur = max(cur, b);
      }
      if (cur < hh) bar(cur, hh);
    } else {
      // Grating: thin glass/metal ruled plate with horizontal groove ticks
      kit.put(G.box(), mul(m, compose([0, 0, 0], [0, 0, 0], [bw * 0.7, h, d3])), alpha * 0.35, 0, GLASS_SURF, glassCol, true);
      const ticks: number[] = [];
      const nT = 18;
      for (let k = 0; k <= nT; k++) {
        const y = -hh + (k / nT) * h;
        ticks.push(-bw * 0.7, y, d3 * 0.5 + 0.01, bw * 0.7, y, d3 * 0.5 + 0.01);
      }
      const out = new Float32Array(ticks.length);
      for (let i = 0; i < ticks.length; i += 3) {
        out[i] = m[0] * ticks[i] + m[4] * ticks[i + 1] + m[12];
        out[i + 1] = m[1] * ticks[i] + m[5] * ticks[i + 1] + m[13];
        out[i + 2] = m[2] * ticks[i] + m[6] * ticks[i + 1] + m[14] + ticks[i + 2];
      }
      kit.out.push({ t: "line", node: n.id, p: out, c: [ink[0], ink[1], ink[2], alpha * 0.78], width: 1.4, dash: false, pieces: true });
    }
    kit.words([0, hh + u * 1.4, 0], "top");
    return;
  }

  // ---- 7. screen ----
  if (type === "screen") {
    const h = el ? el.vh : 3.0;
    const hh = h * 0.5;
    const bw = max(u * 1.1, h * 0.032);
    const d3 = flat >= 0.5 ? 0.06 : depth * 1.1;
    const faceCol = theme.dark ? SCREEN_DARK : SCREEN_LIGHT;
    kit.put(G.box(), mul(m, compose([bw * 0.5, 0, 0], [0, 0, 0], [bw, h, d3])), alpha, 0.01, flat >= 0.5 ? FLAT_SURF : materials.white, faceCol);
    localLine([0, -hh, d3 * 0.5 + 0.01, 0, hh, d3 * 0.5 + 0.01], alpha * 0.9, 2.2, "ink");
    // Scale ticks
    if (raw.ticks !== false) {
      const nT = 6;
      const pts: number[] = [];
      for (let k = -nT; k <= nT; k++) {
        const y = (k / nT) * hh * 0.9;
        const tl = k === 0 ? bw * 1.4 : bw * 0.75;
        pts.push(0, y, d3 * 0.5 + 0.02, tl, y, d3 * 0.5 + 0.02);
      }
      const out = new Float32Array(pts.length);
      for (let i = 0; i < pts.length; i += 3) {
        out[i] = m[0] * pts[i] + m[4] * pts[i + 1] + m[12];
        out[i + 1] = m[1] * pts[i] + m[5] * pts[i + 1] + m[13];
        out[i + 2] = m[2] * pts[i] + m[6] * pts[i + 1] + m[14] + pts[i + 2];
      }
      kit.out.push({ t: "line", node: n.id, p: out, c: [ink[0], ink[1], ink[2], alpha * 0.5], width: 1.1, dash: false, pieces: true });
    }
    // Glowing ray hit dots on the screen
    if (raw.hits !== false && run && el) {
      const idx = run.nodes.indexOf(el);
      const dotR = max(u * 0.75, h * 0.025);
      for (let k = 0; k < run.hitLen; k++) {
        const o = k * HIT_STRIDE;
        if (run.hits[o] !== idx) continue;
        const yLoc = run.hits[o + 3];
        const pow = clamp(run.hits[o + 4], 0.15, 1);
        const hc: RGB = run.hits[o + 5] >= 0 ? [run.hits[o + 5], run.hits[o + 6], run.hits[o + 7]] : accent;
        kit.put(G.ball(kit.sides(10, 16)), mul(m, compose([0, yLoc, d3 * 0.25], [0, 0, 0], [dotR * 2, dotR * 2, dotR * 2])), alpha * (0.35 + 0.65 * pow), 0, FLAT_SURF, hc);
      }
    }
    kit.words([bw, hh + u * 1.4, 0], "top");
    return;
  }

  // ---- 8. splitter ----
  if (type === "splitter") {
    const h = el ? el.vh : 1.8;
    const hh = h * 0.5;
    const d3 = flat >= 0.5 ? 0.04 : depth;
    if (el?.kind === "cube") {
      const pts: [number, number][] = [[-hh, -hh], [hh, -hh], [hh, hh], [-hh, hh]];
      kit.put(G.extrude(pts, [], d3), m, alpha * 0.24, 0, flat >= 0.5 ? FLAT_SURF : GLASS_SURF, glassCol, true);
      localLine(outlineLoop(pts, d3 * 0.5 + 0.01), alpha * 0.85, 1.7, "field");
      localLine([-hh, -hh, d3 * 0.5 + 0.02, hh, hh, d3 * 0.5 + 0.02], alpha * 0.92, 2.1, "accent", true);
    } else {
      const bw = max(u * 0.65, h * 0.03);
      kit.put(G.box(), mul(m, compose([0, 0, 0], [0, 0, 0], [bw, h, d3])), alpha * 0.35, 0, GLASS_SURF, glassCol, true);
      localLine([0, -hh, d3 * 0.5 + 0.02, 0, hh, d3 * 0.5 + 0.02], alpha * 0.9, 2.0, "field", true);
    }
    kit.words([0, hh + u * 1.4, 0], "top");
    return;
  }

  // ---- 9. polarizer & wave plates ----
  if (type === "polarizer") {
    const h = el ? el.vh : 2.2;
    const hh = h * 0.5;
    const bw = max(u * 0.9, h * 0.045);
    const d3 = flat >= 0.5 ? 0.06 : depth * 0.9;
    const isPlate = el?.kind !== "linear";
    const plateCol = isPlate ? theme.tones.reaction : theme.tones.field;
    kit.put(G.box(), mul(m, compose([0, 0, 0], [0, 0, 0], [bw, h, d3])), alpha * 0.28, 0, flat >= 0.5 ? FLAT_SURF : GLASS_SURF, plateCol, true);
    localLine([-bw * 0.5, -hh, d3 * 0.5 + 0.01, bw * 0.5, -hh, d3 * 0.5 + 0.01, bw * 0.5, hh, d3 * 0.5 + 0.01, -bw * 0.5, hh, d3 * 0.5 + 0.01, -bw * 0.5, -hh, d3 * 0.5 + 0.01], alpha * 0.9, 1.7, isPlate ? "reaction" : "field");
    // Transmission axis / fast axis double-headed arrow beside top
    const ax = el?.vaxis ?? 0;
    const ar = min(hh * 0.34, u * 4.5);
    const ay = cos(ax) * ar;
    const az = sin(ax) * ar;
    if (flat < 0.5) {
      // In 3D show actual orientation of axis in y-z plane, clipped cleanly to the plate box!
      const nR = 7;
      const ca = cos(ax), sa = sin(ax);
      const hyLim = hh * 0.93, hzLim = d3 * 0.46;
      for (let k = -nR; k <= nR; k++) {
        const s = (k / (nR + 1)) * max(hyLim, hzLim) * 1.15;
        const oy = s * sa, oz = -s * ca;
        // Ray (oy, oz) + t * (ca, sa) clipped to [-hyLim, hyLim] x [-hzLim, hzLim]
        let t0 = -1e6, t1 = 1e6;
        const clip1 = (p0: number, d0: number, lim: number) => {
          if (abs(d0) < 1e-9) return abs(p0) <= lim;
          const a = (-lim - p0) / d0, b = (lim - p0) / d0;
          t0 = max(t0, min(a, b)); t1 = min(t1, max(a, b));
          return t0 <= t1;
        };
        if (clip1(oy, ca, hyLim) && clip1(oz, sa, hzLim) && t1 - t0 > 0.04) {
          localLine([0, oy + t0 * ca, oz + t0 * sa, 0, oy + t1 * ca, oz + t1 * sa], alpha * 0.55, 1.2, isPlate ? "reaction" : "ink");
        }
      }
    } else {
      // In 2D show compact orientation badge above plate
      const bx = 0, by = hh + ar * 1.15;
      localLine([bx - az * 0.7, by - ay * 0.7, 0.03, bx + az * 0.7, by + ay * 0.7, 0.03], alpha * 0.85, 1.8, isPlate ? "reaction" : "accent");
    }
    kit.words([0, hh + (flat >= 0.5 ? ar * 2.1 : u * 1.6), 0], "top");
    return;
  }

  // ---- 10. fibre ----
  if (type === "fibre") {
    const L = el ? el.vlength : 6.0;
    const halfL = L * 0.5;
    const rc = (el ? el.vcore : 0.7) * 0.5;
    const rl = (el ? el.vcladding : 1.3) * 0.5;
    const bend = el ? el.vbend : 0;

    if (abs(bend) < 1e-4) {
      if (flat >= 0.5) {
        // Cladding bands above and below core
        const topClad: [number, number][] = [[-halfL, rc], [halfL, rc], [halfL, rl], [-halfL, rl]];
        const botClad: [number, number][] = [[-halfL, -rl], [halfL, -rl], [halfL, -rc], [-halfL, -rc]];
        const coreBox: [number, number][] = [[-halfL, -rc], [halfL, -rc], [halfL, rc], [-halfL, rc]];
        kit.put(G.extrude(topClad, [], 0.03), m, alpha * 0.34, 0, FLAT_SURF, cladCol, true);
        kit.put(G.extrude(botClad, [], 0.03), m, alpha * 0.34, 0, FLAT_SURF, cladCol, true);
        kit.put(G.extrude(coreBox, [], 0.04), m, alpha * 0.24, 0, FLAT_SURF, glassCol, true);
        // Core-cladding boundary lines (sharp!)
        localLine([-halfL, rc, 0.03, halfL, rc, 0.03], alpha * 0.9, 1.9, "field");
        localLine([-halfL, -rc, 0.03, halfL, -rc, 0.03], alpha * 0.9, 1.9, "field");
        // Outer cladding outline
        localLine([-halfL, -rl, 0.03, halfL, -rl, 0.03, halfL, rl, 0.03, -halfL, rl, 0.03, -halfL, -rl, 0.03], alpha * 0.65, 1.4, "muted");
      } else {
        const seg = kit.sides(18, 32);
        const mCyl = mul(m, rotZM(-PI * 0.5));
        kit.put(G.rod(seg), mul(mCyl, compose([0, 0, 0], [0, 0, 0], [rc * 2, L, rc * 2])), alpha * 0.26, 0, GLASS_SURF, glassCol, true);
        kit.put(G.rod(seg), mul(mCyl, compose([0, 0, 0], [0, 0, 0], [rl * 2, L, rl * 2])), alpha * 0.16, 0, GLASS_SURF, cladCol, true);
        localLine([-halfL, rc, 0, halfL, rc, 0], alpha * 0.75, 1.6, "field");
        localLine([-halfL, -rc, 0, halfL, -rc, 0], alpha * 0.75, 1.6, "field");
        localLine([-halfL, rl, 0, halfL, rl, 0], alpha * 0.45, 1.1, "muted");
        localLine([-halfL, -rl, 0, halfL, -rl, 0], alpha * 0.45, 1.1, "muted");
      }
      kit.words([0, rl + u * 1.5, 0], "top");
    } else {
      // Bent fibre: smooth curved ribbon strips
      const phi = abs(bend);
      const sgn = bend >= 0 ? 1 : -1;
      const R = max(rl + 0.15, L / phi);
      const cx = -halfL, cy = sgn * R;
      const a0 = sgn > 0 ? -PI * 0.5 : PI * 0.5;
      const seg = 28;
      const arcStrip = (rIn: number, rOut: number): [number, number][] => {
        const pts: [number, number][] = [];
        for (let i = 0; i <= seg; i++) {
          const a = a0 + (bend * i) / seg;
          pts.push([cx + rIn * cos(a), cy + rIn * sin(a)]);
        }
        for (let i = seg; i >= 0; i--) {
          const a = a0 + (bend * i) / seg;
          pts.push([cx + rOut * cos(a), cy + rOut * sin(a)]);
        }
        return pts;
      };
      const arcLine = (rad: number, z: number): number[] => {
        const pts: number[] = [];
        for (let i = 0; i <= seg; i++) {
          const a = a0 + (bend * i) / seg;
          pts.push(cx + rad * cos(a), cy + rad * sin(a), z);
        }
        return pts;
      };
      const dCore = flat >= 0.5 ? 0.04 : rc * 1.4;
      const dClad = flat >= 0.5 ? 0.03 : rl * 1.4;
      kit.put(G.extrude(arcStrip(R - rl, R - rc), [], dClad), m, alpha * 0.26, 0, flat >= 0.5 ? FLAT_SURF : GLASS_SURF, cladCol, true);
      kit.put(G.extrude(arcStrip(R + rc, R + rl), [], dClad), m, alpha * 0.26, 0, flat >= 0.5 ? FLAT_SURF : GLASS_SURF, cladCol, true);
      kit.put(G.extrude(arcStrip(R - rc, R + rc), [], dCore), m, alpha * 0.24, 0, flat >= 0.5 ? FLAT_SURF : GLASS_SURF, glassCol, true);
      const zL = dClad * 0.5 + 0.02;
      localLine(arcLine(R - rc, zL), alpha * 0.9, 1.9, "field");
      localLine(arcLine(R + rc, zL), alpha * 0.9, 1.9, "field");
      localLine(arcLine(R - rl, zL), alpha * 0.6, 1.3, "muted");
      localLine(arcLine(R + rl, zL), alpha * 0.6, 1.3, "muted");
      const aMid = a0 + bend * 0.5;
      const topR = sgn > 0 ? R - rl - u * 2.4 : R + rl + u * 2.4;
      kit.words([cx + topR * cos(aMid), cy + topR * sin(aMid), 0], "top");
    }
    return;
  }

  // ---- 11. eye ----
  if (type === "eye") {
    const R = (el ? el.vh : 2.2) * 0.5;
    const pupil = (el ? el.vpupil : R * 0.68) * 0.5;
    const lensX = -R * 0.72;
    const d3 = flat >= 0.5 ? 0.04 : depth * 0.7;
    // Eyeball outer sclera circle
    const ring: number[] = [];
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * TAU;
      ring.push(R * cos(a), R * sin(a), d3 * 0.5 + 0.01);
    }
    const bodyPts = G.circle(0, 0, R, 36);
    kit.put(G.extrude(bodyPts, [], d3 * 0.6), mul(m, compose([0, 0, -d3 * 0.3], [0, 0, 0], [1, 1, 1])), alpha * 0.14, 0, flat >= 0.5 ? FLAT_SURF : GLASS_SURF, theme.dark ? SCREEN_DARK : SCREEN_LIGHT, true);
    localLine(ring, alpha * 0.85, 2.0, "ink");
    // Retina arc (warm accent arc on right back wall)
    const ret: number[] = [];
    for (let i = 0; i <= 24; i++) {
      const a = -PI * 0.42 + (i / 24) * PI * 0.84;
      ret.push(R * 0.92 * cos(a), R * 0.92 * sin(a), d3 * 0.5 + 0.02);
    }
    localLine(ret, alpha * 0.95, 3.0, "accent");
    // Crystalline lens
    const lPts = lensOutline(R * 0.52, R * 0.24, 0, 0, false, 1, "biconvex", 14).map(([x, y]): [number, number] => [x + lensX, y]);
    kit.put(G.extrude(lPts, [], d3 * 0.8), m, alpha * 0.36, 0, flat >= 0.5 ? FLAT_SURF : GLASS_SURF, glassCol, true);
    localLine(outlineLoop(lPts, d3 * 0.5 + 0.02), alpha * 0.9, 1.6, "field");
    // Iris bars above/below pupil
    const irisX = lensX - R * 0.16;
    localLine([irisX, pupil, d3 * 0.5 + 0.02, irisX, R * 0.68, d3 * 0.5 + 0.02], alpha * 0.9, 3.2, "ink");
    localLine([irisX, -pupil, d3 * 0.5 + 0.02, irisX, -R * 0.68, d3 * 0.5 + 0.02], alpha * 0.9, 3.2, "ink");
    if (raw.marks !== "none") kit.say([R * 0.92 + u * 1.4, 0, 0.04], "right", W_RET, { tone: "accent", key: "ret", alpha: alpha * 0.9, size: 0.85 });
    kit.words([0, R + u * 1.5, 0], "top");
    return;
  }

  // ---- 12. camera ----
  if (type === "camera") {
    const w = el ? el.vw : 2.1;
    const h = el ? el.vh : 2.0;
    const hw = w * 0.5, hh = h * 0.5;
    const lensX = -hw;
    const sensX = lensX + (el ? el.vsensor : 1.5);
    const ap = (el ? el.vaperture : h * 0.55) * 0.5;
    const d3 = flat >= 0.5 ? 0.06 : depth * 0.9;
    const bodyCol = theme.dark ? onDark(materials.graphite.color) : materials.graphite.color;
    // Open box body (top, bottom, back walls so rays inside are visible!)
    const wt = max(u * 1.0, h * 0.05);
    kit.put(G.box(), mul(m, compose([0, hh, 0], [0, 0, 0], [w + wt, wt, d3])), alpha * 0.9, 0.01, flat >= 0.5 ? FLAT_SURF : materials.graphite, bodyCol);
    kit.put(G.box(), mul(m, compose([0, -hh, 0], [0, 0, 0], [w + wt, wt, d3])), alpha * 0.9, 0.01, flat >= 0.5 ? FLAT_SURF : materials.graphite, bodyCol);
    kit.put(G.box(), mul(m, compose([hw, 0, 0], [0, 0, 0], [wt, h, d3])), alpha * 0.9, 0.01, flat >= 0.5 ? FLAT_SURF : materials.graphite, bodyCol);
    // Front lens & aperture blades
    const lPts = lensOutline(hh * 0.82, h * 0.12, 0, 0, false, 1, "biconvex", 14).map(([x, y]): [number, number] => [x + lensX, y]);
    kit.put(G.extrude(lPts, [], d3 * 0.85), m, alpha * 0.34, 0, flat >= 0.5 ? FLAT_SURF : GLASS_SURF, glassCol, true);
    localLine(outlineLoop(lPts, d3 * 0.5 + 0.02), alpha * 0.9, 1.7, "field");
    localLine([lensX + wt, ap, d3 * 0.5 + 0.02, lensX + wt, hh, d3 * 0.5 + 0.02], alpha * 0.9, 3.0, "ink");
    localLine([lensX + wt, -ap, d3 * 0.5 + 0.02, lensX + wt, -hh, d3 * 0.5 + 0.02], alpha * 0.9, 3.0, "ink");
    // Movable sensor plate
    kit.put(G.box(), mul(m, compose([sensX, 0, 0], [0, 0, 0], [wt * 0.85, h * 0.78, d3 * 0.85])), alpha, 0.01, FLAT_SURF, accent);
    if (raw.marks !== "none") kit.say([sensX, -hh - u * 1.4, 0.04], "bottom", W_SENS, { tone: "accent", key: "sens", alpha: alpha * 0.9, size: 0.85 });
    kit.words([0, hh + u * 1.6, 0], "top");
    return;
  }

  // ---- 13. ray (draws all traced segments, chevrons, normals, and image arrow!) ----
  if (type === "ray") {
    const res = run?.rays.get(n.id);
    if (!res) return;
    const baseW = (raw.width as number | undefined) ?? 2.0;
    const defaultCol = theme.tones[(raw.tone as Tone | undefined) ?? "accent"];
    const showArrows = raw.arrows !== false;
    const chev = max(u * 1.05, 0.09);
    const pm = n.parent ? matrixOf(n.parent, e) : ident();
    const z = el ? el.z + 0.03 : 0.03;

    // Reusable per-copy typed arrays (zero per-ray allocation per frame)
    type RayBuf = {
      p: Float32Array; c: Float32Array; n: number;
      dp: Float32Array; dc: Float32Array; dn: number;
      fp: Float32Array; fc: Float32Array; fn: number;
      np: Float32Array;
    };
    const home = kit.home() as { rb?: RayBuf };
    const need = max(64, res.segCount * 18);
    if (!home.rb || home.rb.p.length < need) {
      home.rb = {
        p: new Float32Array(need), c: new Float32Array(need), n: 0,
        dp: new Float32Array(need), dc: new Float32Array(need), dn: 0,
        fp: new Float32Array(need), fc: new Float32Array(need), fn: 0,
        np: new Float32Array(MAX_NORMALS * 6),
      };
    }
    const rb = home.rb;
    rb.n = 0; rb.dn = 0; rb.fn = 0;

    const pushSeg = (pBuf: Float32Array, cBuf: Float32Array, idx: number, ax: number, ay: number, bx: number, by: number, cr: number, cg: number, cb: number): number => {
      pBuf[idx] = pm[0] * ax + pm[4] * ay + pm[8] * z + pm[12];
      pBuf[idx + 1] = pm[1] * ax + pm[5] * ay + pm[9] * z + pm[13];
      pBuf[idx + 2] = pm[2] * ax + pm[6] * ay + pm[10] * z + pm[14];
      pBuf[idx + 3] = pm[0] * bx + pm[4] * by + pm[8] * z + pm[12];
      pBuf[idx + 4] = pm[1] * bx + pm[5] * by + pm[9] * z + pm[13];
      pBuf[idx + 5] = pm[2] * bx + pm[6] * by + pm[10] * z + pm[14];
      cBuf[idx] = cr; cBuf[idx + 1] = cg; cBuf[idx + 2] = cb;
      cBuf[idx + 3] = cr; cBuf[idx + 4] = cg; cBuf[idx + 5] = cb;
      return idx + 6;
    };

    const segs = res.segs;
    let hasSpec = false;
    let faintSum = 0, faintCnt = 0;
    for (let k = 0; k < res.segCount; k++) {
      const o = k * SEG_STRIDE;
      const x0 = segs[o], y0 = segs[o + 1], x1 = segs[o + 2], y1 = segs[o + 3];
      const pow = segs[o + 4];
      const dashed = segs[o + 8] > 0.5;
      const cr = segs[o + 5] >= 0 ? segs[o + 5] : defaultCol[0];
      const cg = segs[o + 5] >= 0 ? segs[o + 6] : defaultCol[1];
      const cb = segs[o + 5] >= 0 ? segs[o + 7] : defaultCol[2];
      if (segs[o + 5] >= 0) hasSpec = true;

      if (dashed) {
        rb.dn = pushSeg(rb.dp, rb.dc, rb.dn, x0, y0, x1, y1, cr, cg, cb);
      } else if (pow < 0.65) {
        rb.fn = pushSeg(rb.fp, rb.fc, rb.fn, x0, y0, x1, y1, cr, cg, cb);
        faintSum += pow; faintCnt++;
        if (showArrows && pow > 0.1) {
          const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
          if (L > chev * 4.5) {
            const ux = dx / L, uy = dy / L, mx = (x0 + x1) * 0.5, my = (y0 + y1) * 0.5;
            const px = -uy * chev * 0.52, py = ux * chev * 0.52, bx = mx - ux * chev, by = my - uy * chev;
            rb.fn = pushSeg(rb.fp, rb.fc, rb.fn, bx + px, by + py, mx, my, cr, cg, cb);
            rb.fn = pushSeg(rb.fp, rb.fc, rb.fn, bx - px, by - py, mx, my, cr, cg, cb);
          }
        }
      } else {
        rb.n = pushSeg(rb.p, rb.c, rb.n, x0, y0, x1, y1, cr, cg, cb);
        if (showArrows) {
          const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy);
          if (L > chev * 4.5) {
            const ux = dx / L, uy = dy / L, mx = (x0 + x1) * 0.5, my = (y0 + y1) * 0.5;
            const px = -uy * chev * 0.52, py = ux * chev * 0.52, bx = mx - ux * chev, by = my - uy * chev;
            rb.n = pushSeg(rb.p, rb.c, rb.n, bx + px, by + py, mx, my, cr, cg, cb);
            rb.n = pushSeg(rb.p, rb.c, rb.n, bx - px, by - py, mx, my, cr, cg, cb);
          }
        }
      }
    }

    if (rb.n >= 6) {
      kit.out.push({
        t: "line", node: n.id, p: rb.p.subarray(0, rb.n), col: hasSpec ? rb.c.subarray(0, rb.n) : undefined,
        c: [defaultCol[0], defaultCol[1], defaultCol[2], alpha], width: baseW, dash: false, pieces: true,
      });
    }
    if (rb.fn >= 6) {
      const avgP = faintCnt ? faintSum / faintCnt : 0.35;
      const fa = alpha * clamp(0.2 + 0.75 * sqrt(avgP), 0.18, 0.85);
      kit.out.push({
        t: "line", node: n.id, p: rb.fp.subarray(0, rb.fn), col: hasSpec ? rb.fc.subarray(0, rb.fn) : undefined,
        c: [defaultCol[0], defaultCol[1], defaultCol[2], fa], width: max(1.2, baseW * 0.8), dash: false, pieces: true,
      });
    }
    if (rb.dn >= 6) {
      kit.out.push({
        t: "line", node: n.id, p: rb.dp.subarray(0, rb.dn), col: hasSpec ? rb.dc.subarray(0, rb.dn) : undefined,
        c: [defaultCol[0], defaultCol[1], defaultCol[2], alpha * 0.65], width: max(1.3, baseW * 0.78), dash: true, pieces: true,
      });
    }

    // Optional surface normals at reflection/refraction hits
    if (raw.normal === true && res.normCount > 0) {
      const nz = z - 0.01;
      for (let k = 0; k < res.normCount; k++) {
        const o = k * 4, j = k * 6;
        const ax = res.norms[o], ay = res.norms[o + 1], bx = res.norms[o + 2], by = res.norms[o + 3];
        rb.np[j] = pm[0] * ax + pm[4] * ay + pm[8] * nz + pm[12];
        rb.np[j + 1] = pm[1] * ax + pm[5] * ay + pm[9] * nz + pm[13];
        rb.np[j + 2] = pm[2] * ax + pm[6] * ay + pm[10] * nz + pm[14];
        rb.np[j + 3] = pm[0] * bx + pm[4] * by + pm[8] * nz + pm[12];
        rb.np[j + 4] = pm[1] * bx + pm[5] * by + pm[9] * nz + pm[13];
        rb.np[j + 5] = pm[2] * bx + pm[6] * by + pm[10] * nz + pm[14];
      }
      const mc = theme.tones.muted;
      kit.out.push({ t: "line", node: n.id, p: rb.np.subarray(0, res.normCount * 6), c: [mc[0], mc[1], mc[2], alpha * 0.75], width: 1.3, dash: true, pieces: true });
    }

    // Automatic real (solid) or virtual (dashed) image arrow!
    if (res.imgValid && el?.image && Number.isFinite(res.imgBaseX + res.imgTipY)) {
      const dimMul = el.dim ? clamp(0.18 + 0.82 * res.imgPower, 0.18, 1) : 1;
      const imgAlpha = alpha * dimMul;
      const imgTone: Tone = (raw.imageTone as Tone | undefined) ?? (res.imgReal ? "reaction" : "accent");
      const imgCol = theme.tones[imgTone];
      const bx = res.imgBaseX, by = res.imgBaseY, tx = res.imgTipX, ty = res.imgTipY;
      const imgH = Math.hypot(tx - bx, ty - by);
      const r = max(u * 0.52, min(imgH * 0.04, u * 0.9));
      if (res.imgReal) {
        arrowMesh(kit, pm, [bx, by, z], [tx, ty, z], r, imgAlpha, imgCol, flat);
      } else {
        const pb = apply(pm, bx, by, z);
        const pt = apply(pm, tx, ty, z);
        kit.out.push({ t: "line", node: n.id, p: Float32Array.of(...pb, ...pt), c: [imgCol[0], imgCol[1], imgCol[2], imgAlpha * 0.92], width: 2.6, dash: true });
        if (imgH > 1e-4) {
          const ux = (tx - bx) / imgH, uy = (ty - by) / imgH;
          const hs = min(imgH * 0.35, r * 4.5);
          const px = -uy * hs * 0.55, py = ux * hs * 0.55;
          const pL = apply(pm, tx - ux * hs + px, ty - uy * hs + py, z);
          const pR = apply(pm, tx - ux * hs - px, ty - uy * hs - py, z);
          kit.out.push({
            t: "line", node: n.id,
            p: Float32Array.of(...pL, ...pt, ...pR),
            c: [imgCol[0], imgCol[1], imgCol[2], imgAlpha * 0.95], width: 2.6, dash: false,
          });
        }
      }
      if (raw.imageLabel !== "") {
        const w = (p.imageWords as Words | undefined) ?? W_IMG;
        const up = ty >= by;
        const objNear = !res.imgReal && up && run?.nodes.some((q) => q.type === "object" && q.group === el.group && abs(q.x - bx) < max(1.8, u * 22) && abs(ty - (q.y + q.vh)) < max(0.75, u * 8));
        const invM = invert(kit.m);
        const ly = objNear ? by - u * 1.5 : (up ? ty + u * 1.4 : ty - u * 1.4);
        const wt = apply(pm, objNear ? bx : tx, ly, z);
        const lp = apply(invM, ...wt);
        kit.say(lp, objNear ? "bottom" : (up ? "top" : "bottom"), w, { tone: imgTone, key: "img", alpha: imgAlpha });
      }
    }
    return;
  }

  // ---- 14. wavefront ----
  if (type === "wavefront") {
    const kind = String(raw.kind ?? "plane");
    const lam0 = max(0.08, p.wavelength ? (p.wavelength as Fn)(e) : 0.7);
    const nBase = max(1, p.n ? (p.n as Fn)(e) : 1);
    const phase = p.phase ? (p.phase as Fn)(e) : e[kit.sim.p.t];
    const width = p.width ? max(0.2, (p.width as Fn)(e)) : 3.2;
    const length = p.length ? max(0.5, (p.length as Fn)(e)) : 6.0;
    const spread = p.spread ? (p.spread as Fn)(e) : PI * 0.65;
    const wfTone: Tone = (raw.tone as Tone | undefined) ?? "field";
    const col = theme.tones[wfTone];
    const lineW = (raw.widthPx as number | undefined) ?? 2.0;

    // Sample local refractive index from any slabs in the scene so wavefronts compress & bend in media!
    const localN = (wx: number, wy: number): number => {
      if (!run) return nBase;
      for (const q of run.nodes) {
        if (q.type !== "slab" || q.vis <= 0.01) continue;
        const rx = wx - q.x, ry = wy - q.y;
        const lx = rx * q.c + ry * q.s;
        const ly = -rx * q.s + ry * q.c;
        if (abs(lx) <= q.vw * 0.5 && abs(ly) <= q.vh * 0.5) return q.vn;
      }
      return nBase;
    };

    if (kind === "plane") {
      // Exact analytic OPL integration across slabs -> smooth, alias-free bent & compressed wavefronts!
      const slabs = run ? run.nodes.filter((q) => q.type === "slab" && q.vis > 0.01) : [];
      const nStrips = 36;
      const wx0 = el?.x ?? 0, wy0 = el?.y ?? 0, wc = el?.c ?? 1, ws = el?.s ?? 0;
      const spans: { s0: number; s1: number; dn: number }[][] = [];
      let maxOpl = length * nBase;
      for (let j = 0; j <= nStrips; j++) {
        const ly = ((j / nStrips) - 0.5) * width;
        const ox = wx0 - ly * ws, oy = wy0 + ly * wc;
        const listSp: { s0: number; s1: number; dn: number }[] = [];
        let extra = 0;
        for (const q of slabs) {
          const rx = ox - q.x, ry = oy - q.y;
          const lox = rx * q.c + ry * q.s, loy = -rx * q.s + ry * q.c;
          const ldx = wc * q.c + ws * q.s, ldy = -wc * q.s + ws * q.c;
          let t0 = 0, t1 = length;
          const clipAxis = (o0: number, d0: number, half: number) => {
            if (abs(d0) < 1e-12) return abs(o0) <= half;
            const a = (-half - o0) / d0, b = (half - o0) / d0;
            t0 = max(t0, min(a, b)); t1 = min(t1, max(a, b));
            return t0 < t1;
          };
          if (clipAxis(lox, ldx, q.vw * 0.5) && clipAxis(loy, ldy, q.vh * 0.5)) {
            listSp.push({ s0: t0, s1: t1, dn: q.vn - nBase });
            extra += (t1 - t0) * (q.vn - nBase);
          }
        }
        listSp.sort((a, b) => a.s0 - b.s0);
        spans.push(listSp);
        maxOpl = max(maxOpl, length * nBase + extra);
      }
      const xForOpl = (listSp: { s0: number; s1: number; dn: number }[], target: number): number => {
        let curX = 0, curOpl = 0;
        for (const sp of listSp) {
          const pre = (sp.s0 - curX) * nBase;
          if (curOpl + pre >= target) return curX + (target - curOpl) / nBase;
          curOpl += pre; curX = sp.s0;
          const nIn = nBase + sp.dn;
          const inside = (sp.s1 - sp.s0) * nIn;
          if (curOpl + inside >= target) return curX + (target - curOpl) / nIn;
          curOpl += inside; curX = sp.s1;
        }
        const rem = curX + (target - curOpl) / nBase;
        return rem <= length + 1e-6 ? rem : NaN;
      };
      const frac = ((phase / TAU) % 1 + 1) % 1;
      const nCrests = min(44, ceil(maxOpl / lam0) + 1);
      for (let k = 0; k < nCrests; k++) {
        const target = (k + frac) * lam0;
        if (target <= 0 || target > maxOpl) continue;
        const pts: number[] = [];
        for (let j = 0; j <= nStrips; j++) {
          const lx = xForOpl(spans[j], target);
          if (!Number.isFinite(lx)) continue;
          const ly = ((j / nStrips) - 0.5) * width;
          pts.push(lx, ly, 0.02);
        }
        if (pts.length >= 6) localLine(pts, alpha * 0.85, lineW, wfTone, false, col);
      }
    } else {
      // Circular (diverging) or converging spherical wavefront arcs
      const lam = lam0 / nBase;
      const converging = kind === "converging";
      const frac = (((converging ? -phase : phase) / TAU) % 1 + 1) % 1;
      const nCrests = min(24, ceil(length / lam));
      const a0 = -spread * 0.5, a1 = spread * 0.5;
      const seg = max(12, Math.round(spread * 16));
      for (let k = 0; k < nCrests; k++) {
        const r = (k + frac) * lam;
        if (r < lam * 0.15 || r > length) continue;
        const pts: number[] = [];
        for (let i = 0; i <= seg; i++) {
          const a = a0 + ((a1 - a0) * i) / seg;
          pts.push(r * cos(a), r * sin(a), 0.02);
        }
        localLine(pts, alpha * clamp(1 - (r / length) * 0.35, 0.3, 0.9), lineW, wfTone, false, col);
      }
    }
    kit.words([kind === "plane" ? length * 0.5 : 0, width * 0.5 + u * 1.4, 0], "top");
    return;
  }

  // ---- 15. polarization ----
  if (type === "polarization") {
    const L = p.length ? max(0.5, (p.length as Fn)(e)) : 6.0;
    const lam = max(0.2, p.wavelength ? (p.wavelength as Fn)(e) : 2.2);
    const phase = p.phase ? (p.phase as Fn)(e) : e[kit.sim.p.t] * 2.5;
    const amp = p.amplitude ? (p.amplitude as Fn)(e) : 0.9;
    const kind = String(raw.kind ?? "linear");
    const polAng = p.polAngle ? (p.polAngle as Fn)(e) : 0;
    let ex = p.ex ? (p.ex as Fn)(e) : (kind === "linear" ? amp * cos(polAng) : amp);
    let ey = p.ey ? (p.ey as Fn)(e) : (kind === "linear" ? amp * sin(polAng) : kind === "circular" ? amp : amp * 0.55);
    let delta = p.delta ? (p.delta as Fn)(e) : (kind === "circular" || kind === "elliptical" ? PI * 0.5 : 0);
    const nArr = clamp(Math.round(p.arrows ? (p.arrows as Fn)(e) : 24), 4, 60);
    const eTone: Tone = (raw.tone as Tone | undefined) ?? "accent";
    const eCol = theme.tones[eTone];
    const bCol = theme.tones.field;
    const showB = raw.magnetic === true;

    // Collect polarizers/waveplates along the local x-axis [-L/2, L/2] in sorted x order
    const plates: { lx: number; kind: string; axis: number; retard: number }[] = [];
    if (run) {
      const invM = invert(m);
      for (const q of run.nodes) {
        if (q.type !== "polarizer" || q.vis <= 0.01) continue;
        const lp = apply(invM, q.x, q.y, q.z);
        if (lp[0] > -L * 0.5 + 0.05 && lp[0] < L * 0.5 - 0.05 && abs(lp[1]) < q.vh * 0.6) {
          plates.push({ lx: lp[0], kind: q.kind, axis: q.vaxis, retard: q.vretard });
        }
      }
      plates.sort((a, b) => a.lx - b.lx);
    }

    // Jones state along propagation axis x (y-component = index 0, z-component = index 1)
    const stateAt = (lx: number): [number, number, number, number] => {
      let j0r = ex, j0i = 0, j1r = ey * cos(delta), j1i = ey * sin(delta);
      for (const pl of plates) {
        if (lx < pl.lx) break;
        const ca = cos(pl.axis), sa = sin(pl.axis);
        if (pl.kind === "linear") {
          const dr = j0r * ca + j1r * sa;
          const di = j0i * ca + j1i * sa;
          j0r = dr * ca; j0i = di * ca;
          j1r = dr * sa; j1i = di * sa;
        } else {
          const fr = j0r * ca + j1r * sa, fi = j0i * ca + j1i * sa;
          const sr = -j0r * sa + j1r * ca, si = -j0i * sa + j1i * ca;
          const cd = cos(pl.retard), sd = sin(pl.retard);
          const sr2 = sr * cd - si * sd, si2 = sr * sd + si * cd;
          j0r = fr * ca - sr2 * sa; j0i = fi * ca - si2 * sa;
          j1r = fr * sa + sr2 * ca; j1i = fi * sa + si2 * ca;
        }
      }
      return [j0r, j0i, j1r, j1i];
    };

    const fieldAt = (lx: number): [number, number] => {
      const [j0r, j0i, j1r, j1i] = stateAt(lx);
      const phi = (TAU * (lx + L * 0.5)) / lam - phase;
      const cp = cos(phi), sp = sin(phi);
      // Re(J * exp(i * phi))
      return [j0r * cp - j0i * sp, j1r * cp - j1i * sp];
    };

    // Propagation axis line
    localLine([-L * 0.5, 0, 0, L * 0.5, 0, 0], alpha * 0.55, 1.5, "muted");
    // Envelope tip curves (split at polarizer plates so jumps stay crisp!)
    const segsN = 96;
    let eCurve: number[] = [];
    let bCurve: number[] = [];
    let prevPlate = -1;
    for (let i = 0; i <= segsN; i++) {
      const lx = -L * 0.5 + (L * i) / segsN;
      let pi = 0;
      while (pi < plates.length && lx >= plates[pi].lx) pi++;
      if (pi !== prevPlate && eCurve.length >= 6) {
        localLine(eCurve, alpha * 0.9, 2.2, eTone, false, eCol);
        if (showB) localLine(bCurve, alpha * 0.65, 1.6, "field", false, bCol);
        eCurve = [];
        bCurve = [];
      }
      prevPlate = pi;
      const [fy, fz] = fieldAt(lx);
      eCurve.push(lx, fy, fz);
      if (showB) bCurve.push(lx, -fz * 0.85, fy * 0.85);
    }
    if (eCurve.length >= 6) {
      localLine(eCurve, alpha * 0.9, 2.2, eTone, false, eCol);
      if (showB) localLine(bCurve, alpha * 0.65, 1.6, "field", false, bCol);
    }

    // Transverse E (and optional B) field arrows
    const arR = max(u * 0.32, amp * 0.028);
    for (let i = 0; i <= nArr; i++) {
      const lx = -L * 0.5 + (L * i) / nArr;
      const [fy, fz] = fieldAt(lx);
      const mag = Math.hypot(fy, fz);
      if (mag > arR * 1.4) arrowMesh(kit, m, [lx, 0, 0], [lx, fy, fz], arR, alpha * 0.92, eCol, flat);
      if (showB && mag > arR * 1.8) arrowMesh(kit, m, [lx, 0, 0], [lx, -fz * 0.85, fy * 0.85], arR * 0.8, alpha * 0.55, bCol, flat);
    }

    // Front-view polarization ellipse at the exit end (x = +L/2)
    if (raw.ellipse !== false) {
      const endX = L * 0.5;
      const [j0r, j0i, j1r, j1i] = stateAt(endX);
      const ell: number[] = [];
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * TAU;
        const ca = cos(a), sa = sin(a);
        ell.push(endX, j0r * ca - j0i * sa, j1r * ca - j1i * sa);
      }
      localLine(ell, alpha * 0.65, 1.6, eTone, true, eCol);
      const [fy, fz] = fieldAt(endX);
      kit.put(G.ball(kit.sides(10, 16)), mul(m, compose([endX, fy, fz], [0, 0, 0], [arR * 4.5, arR * 4.5, arR * 4.5])), alpha, 0, FLAT_SURF, eCol);
    }
    kit.words([0, amp + u * 1.8, 0], "top");
  }
}

// ------------------------------------------------------------------ node type definitions

const COMMON_OPTIC: Fields = {
  angle: expr("Tilt angle in radians about z, 0 by default"),
  depth: expr("3D thickness along z"),
  tone: one(TONES),
  opacity: expr("0 to 1"),
  side: side("Where its label stands"),
};

const TYPES: Record<string, NodeType> = {
  object: {
    doc: "An optical object: an upright arrow on the optical axis whose image a lens or mirror forms.",
    fields: {
      height: expr("Height of the object arrow, 1 by default"),
      tone: one(TONES, "velocity by default"),
      opacity: expr("0 to 1"),
      side: side("Where its label stands"),
    },
    tone: "velocity",
    start: { at: [-3, 0], height: 1.0, label: "Object" },
    words: "arrow source subject candle pin bench image",
  },
  lens: {
    doc: "A thin lens (give `f`) or a thick spherical lens (give `r1` and `r2`, `thick` and `n`). Positive `f` converges, negative diverges.",
    fields: {
      f: expr("Focal length of a thin lens (positive converging, negative diverging), 2 by default"),
      r1: expr("Front radius of curvature of a thick lens (positive convex toward left, 0 flat)"),
      r2: expr("Back radius of curvature of a thick lens (negative convex toward right, 0 flat)"),
      thick: expr("Centre thickness of a thick lens"),
      height: expr("Lens diameter, 2.4 by default"),
      n: expr("Refractive index (find values with `stemblocks data`), 1.5 by default"),
      abbe: expr("Abbe number for chromatic dispersion (e.g. 64 crown, 36 flint)"),
      dispersion: expr("Cauchy dispersion coefficient B in nm^2"),
      shape: one(["biconvex", "biconcave", "plano-convex", "plano-concave", "meniscus"], "Profile look for a thin lens"),
      focal: f("bool", "Mark focal points F and F', true by default"),
      axis: f("bool", "Draw the dashed optical axis, true by default"),
      marks: one(["f", "none"], "Show F and F' labels, or hide them"),
      ...COMMON_OPTIC,
    },
    tone: "field",
    start: { at: [0, 0], f: 2, height: 2.4 },
    words: "convex concave converging diverging thin thick lensmaker focal",
  },
  mirror: {
    doc: "A plane, concave or convex mirror. Give `f` or `r` for a curved mirror; set `thin: true` for ideal paraxial reflection.",
    fields: {
      kind: one(["plane", "concave", "convex"], "plane by default, or inferred from f/r"),
      f: expr("Focal length (positive concave, negative convex)"),
      r: expr("Radius of curvature, 2*f"),
      height: expr("Mirror height, 2.4 by default"),
      thin: f("bool", "Paraxial reflection at the mirror plane, false by default (real spherical arc)"),
      twoSided: f("bool", "Reflect from both sides, false by default"),
      focal: f("bool", "Mark F and C for curved mirrors, true by default"),
      axis: f("bool", "Draw the optical axis for curved mirrors, true by default"),
      marks: one(["f", "none"], "Show F and C labels, or hide them"),
      ...COMMON_OPTIC,
    },
    tone: "field",
    start: { at: [2, 0], kind: "concave", f: 1.8, height: 2.4 },
    words: "plane concave convex reflector spherical curvature",
  },
  prism: {
    doc: "A triangular glass prism that refracts, reflects (TIR) and disperses light by wavelength.",
    fields: {
      kind: one(["isosceles", "right"], "isosceles by default; right is a 45-45-90 TIR prism"),
      apex: expr("Apex angle in radians, pi/3 (60 deg) by default"),
      size: expr("Prism height, 2.2 by default"),
      n: expr("Refractive index at 588 nm, 1.5 by default"),
      abbe: expr("Abbe number for dispersion (e.g. 64 crown, 36 flint)"),
      dispersion: expr("Cauchy dispersion coefficient B in nm^2"),
      ...COMMON_OPTIC,
    },
    tone: "field",
    start: { at: [0, 0], n: 1.52, abbe: 36, size: 2.2 },
    words: "dispersion rainbow spectrum deviation snell triangle glass",
  },
  slab: {
    doc: "A flat refractive block or medium slab with exact Snell refraction, TIR and optional dispersion.",
    fields: {
      width: expr("Slab width along x, 1.6 by default"),
      height: expr("Slab height along y, 2.8 by default"),
      size: f("point", "[width, height] shorthand"),
      n: expr("Refractive index, 1.5 by default"),
      abbe: expr("Abbe number for dispersion"),
      dispersion: expr("Cauchy dispersion coefficient B in nm^2"),
      ...COMMON_OPTIC,
    },
    tone: "field",
    start: { at: [0, 0], width: 1.6, height: 2.8, n: 1.52 },
    words: "glass water block medium interface snell refraction",
  },
  aperture: {
    doc: "An opaque stop, half-lens cover mask, single/double slit, or diffraction grating.",
    fields: {
      kind: one(["stop", "mask", "slit", "grating"], "stop by default"),
      height: expr("Total plate height, 2.6 by default"),
      open: expr("Opening height for a stop, 1 by default"),
      offset: expr("Vertical offset of a stop opening"),
      cover: expr("Covered fraction 0 to 1 for a mask, 0.5 by default"),
      side: one(["top", "bottom", "center"], "Which part a mask covers, top by default"),
      count: expr("Number of slits, 2 by default"),
      spacing: expr("Centre-to-centre slit spacing in scene units"),
      slit: expr("Width of each slit in scene units"),
      pitch: expr("Grating groove pitch in nm, 1500 by default"),
      orders: expr("Max diffraction order m to trace (0 to 4)"),
      ...COMMON_OPTIC,
    },
    tone: "ink",
    start: { at: [-0.2, 0], kind: "mask", height: 2.5, cover: 0.5 },
    words: "stop diaphragm mask cover slit diffraction grating",
  },
  screen: {
    doc: "A viewing screen or detector that stops rays, marks hit spots and exposes hit positions to formulas.",
    fields: {
      height: expr("Screen height, 3 by default"),
      hits: f("bool", "Draw glowing spots where rays land, true by default"),
      ticks: f("bool", "Draw subtle scale ticks, true by default"),
      ...COMMON_OPTIC,
    },
    tone: "ink",
    start: { at: [3.2, 0], height: 3.0, label: "Screen" },
    words: "detector sensor wall target hit spot",
  },
  splitter: {
    doc: "A plate or cube beam splitter that divides each incoming ray into reflected and transmitted branches.",
    fields: {
      kind: one(["plate", "cube"], "plate by default"),
      height: expr("Plate height or cube side, 1.8 by default"),
      reflect: expr("Reflected power fraction 0 to 1, 0.5 by default"),
      n: expr("Glass index of a cube splitter, 1.5 by default"),
      ...COMMON_OPTIC,
    },
    tone: "field",
    start: { at: [0, 0], kind: "cube", reflect: 0.5, height: 1.5 },
    words: "beam splitter interferometer michelson half-silvered cube",
  },
  polarizer: {
    doc: "A linear polarizer (Malus's law) or a wave plate (quarter-wave, half-wave or custom retarder) using Jones calculus.",
    fields: {
      kind: one(["linear", "quarter", "half", "retarder"], "linear by default"),
      axis: expr("Transmission or fast axis angle in radians from y, 0 by default"),
      retard: expr("Phase retardance in radians for kind: retarder"),
      height: expr("Plate height, 2.2 by default"),
      ...COMMON_OPTIC,
    },
    tone: "field",
    start: { at: [0, 0], kind: "linear", axis: 0, height: 2.2 },
    words: "polariser malus waveplate quarter-wave half-wave retarder jones",
  },
  fibre: {
    doc: "A step-index optical fibre with core and cladding, exact Snell entry, total internal reflection and optional bend.",
    fields: {
      length: expr("Fibre length, 6 by default"),
      core: expr("Core diameter, 0.7 by default"),
      cladding: expr("Outer cladding diameter, 1.3 by default"),
      n: expr("Core refractive index, 1.48 by default"),
      nClad: expr("Cladding refractive index, 1.42 by default"),
      abbe: expr("Core Abbe number for dispersion"),
      dispersion: expr("Core Cauchy dispersion B in nm^2"),
      bend: expr("Total bend angle in radians (0 straight)"),
      jacket: f("bool", "Absorb leaked cladding rays at the outer jacket wall, true by default"),
      ...COMMON_OPTIC,
    },
    tone: "field",
    start: { at: [0, 0], length: 5.5, core: 0.7, cladding: 1.3, n: 1.52, nClad: 1.458 },
    words: "fiber waveguide tir total internal reflection cladding core numerical aperture",
  },
  eye: {
    doc: "A schematic human eye with cornea/lens, pupil iris and retina. Rays focus on, before or behind the retina.",
    fields: {
      f: expr("Effective focal length of cornea and lens"),
      pupil: expr("Pupil diameter"),
      size: expr("Eyeball diameter, 2.2 by default"),
      marks: one(["f", "none"], "Show Retina label, or hide it"),
      ...COMMON_OPTIC,
    },
    tone: "accent",
    start: { at: [2.2, 0], f: 1.8, size: 2.2, label: "Eye" },
    words: "vision retina cornea myopia hyperopia accommodation pupil",
  },
  camera: {
    doc: "A simple camera with a front lens, adjustable aperture stop and movable sensor plane.",
    fields: {
      f: expr("Lens focal length, 1.5 by default"),
      sensor: expr("Distance from lens to sensor, f by default"),
      aperture: expr("Aperture opening diameter"),
      size: expr("Camera body height, 2 by default"),
      marks: one(["f", "none"], "Show Sensor label, or hide it"),
      ...COMMON_OPTIC,
    },
    tone: "ink",
    start: { at: [2.2, 0], f: 1.5, sensor: 1.5, size: 2.0, label: "Camera" },
    words: "sensor focus depth of field aperture blur pinhole",
  },
  ray: {
    doc: "Light traced automatically through every optical part it meets: single ray, parallel bundle, diverging fan, or principal rays with real/virtual image.",
    fields: {
      kind: one(["single", "bundle", "fan", "principal"], "single by default"),
      from: place("Start point or an `object` node name"),
      through: node(["lens", "mirror"], "Specific lens or mirror for principal ray construction"),
      angle: expr("Launch direction in radians from +x, 0 by default"),
      count: expr("Number of rays in a bundle or fan"),
      spread: expr("Beam width for a bundle, or cone angle in radians for a fan"),
      length: expr("Maximum travel distance when hitting nothing, 12 by default"),
      tail: expr("Maximum length of the final outgoing ray segment after its last hit"),
      bounces: expr("Maximum bounces per ray, 12 by default"),
      wavelength: expr("Wavelength in nm (380 to 750) for spectral colour and dispersion"),
      wavelengths: list(expr(), "List of wavelengths in nm for polychromatic dispersion"),
      spectrum: f("bool", "Trace seven visible wavelengths as white light"),
      fresnel: f("bool", "Split dielectric hits into reflected and transmitted Fresnel power shares"),
      polarization: one(["unpolarized", "vertical", "horizontal", "linear", "right", "left"], "Initial polarization state"),
      polAngle: expr("Initial linear polarization angle in radians from y"),
      arrows: f("bool", "Draw small direction chevrons along rays, true by default"),
      normal: f("bool", "Draw dashed surface normals at hits, false by default"),
      virtual: f("bool", "Draw dashed virtual backward extensions, true by default"),
      image: f("bool", "Draw the real (solid) or virtual (dashed) image arrow when starting from an object, true by default"),
      dim: f("bool", "Dim the image arrow when rays are partly blocked, true by default"),
      imageLabel: text("Label on the constructed image arrow; empty string hides it"),
      imageTone: one(TONES, "Tone of the image arrow"),
      width: f("number", "Line width in pixels, 2 by default"),
      tone: one(TONES, "accent by default when no wavelength is set"),
      opacity: expr("0 to 1"),
    },
    sign: "line",
    tone: "accent",
    start: { at: [-3, 0], kind: "bundle", count: 5, spread: 1.4 },
    words: "light beam laser principal rays refraction reflection tir dispersion fresnel",
  },
  wavefront: {
    doc: "Propagating wave crests (plane, circular or converging) that slow down and compress inside refractive slabs.",
    fields: {
      kind: one(["plane", "circular", "converging"], "plane by default"),
      wavelength: expr("Wavelength in scene units, 0.7 by default"),
      phase: expr("Phase in radians (e.g. w*t); defaults to t"),
      width: expr("Transverse width of plane wavefronts, 3.2 by default"),
      length: expr("Propagation distance, 6 by default"),
      spread: expr("Angular span in radians for circular/converging wavefronts"),
      n: expr("Ambient refractive index, 1 by default"),
      widthPx: f("number", "Line width in pixels, 2 by default"),
      ...COMMON_OPTIC,
    },
    sign: "line",
    tone: "field",
    start: { at: [-3, 0], kind: "plane", wavelength: 0.65, width: 3.0, length: 6.0 },
    words: "wave crests huygens phase refractive medium",
  },
  polarization: {
    doc: "A propagating transverse electromagnetic wave with turning E-field arrows, optional B-field and live polarization ellipse. Responds to polarizer and wave plate nodes along its path.",
    fields: {
      kind: one(["linear", "circular", "elliptical"], "linear by default"),
      length: expr("Wave length along propagation axis, 6 by default"),
      wavelength: expr("Spatial wavelength in scene units, 2.2 by default"),
      phase: expr("Phase advance in radians (e.g. w*t)"),
      amplitude: expr("Field arrow amplitude, 0.9 by default"),
      polAngle: expr("Linear polarization angle in radians from y"),
      ex: expr("Amplitude along y"),
      ey: expr("Amplitude along z"),
      delta: expr("Phase shift between Ey and Ez in radians (pi/2 = circular)"),
      arrows: expr("Number of E-field arrows along the wave, 24 by default"),
      magnetic: f("bool", "Also draw perpendicular B-field wave, false by default"),
      ellipse: f("bool", "Draw the front-view polarization trace at the end, true by default"),
      ...COMMON_OPTIC,
    },
    sign: "arrow",
    tone: "accent",
    start: { at: [0, 0], kind: "circular", length: 5.5, wavelength: 2.2, amplitude: 0.85 },
    words: "polarisation electromagnetic wave circular linear elliptical electric field jones",
  },
};

export const optics: Vocab = {
  name: "Optics",
  types: TYPES,
  model: opticsModel,
  gives: [
    "f", "hitX", "hitY", "angle", "incident", "refract", "deviation", "power", "bounces", "tir",
    "imageX", "imageY", "imageDist", "mag", "critical", "na", "accept", "hits", "blur",
    "rayHitX", "rayHitY", "rayAngle", "rayPower",
  ],
  compile: (n, c) => {
    const run = c.program.runs.get(n.id) as OpticsRun | undefined;
    if (run) n.p.opticsRun = run;
    if (n.type === "ray" && n.raw.imageLabel !== undefined) {
      n.p.imageWords = c.say(n.raw.imageLabel as Text, "imageLabel");
    }
    if (n.type === "ray" && typeof n.raw.from === "string") {
      const target = n.raw.from.split(".")[0];
      if (c.doc.nodes[target]) c.follow(target);
    }
    if (n.type === "ray" && typeof n.raw.through === "string" && c.doc.nodes[n.raw.through]) {
      c.follow(n.raw.through);
    }
  },
  link: (nodes) => {
    // Share dependencies so moving ANY optical part re-traces rays, screens, wavefronts and polarization waves
    const optNodes = nodes.filter((n) => OPTIC_TYPES.has(n.type));
    if (!optNodes.length) return;
    const sharedDeps = new Set<number>();
    for (const n of optNodes) {
      for (const d of n.deps) sharedDeps.add(d);
      const run = n.p.opticsRun as OpticsRun | undefined;
      if (run) for (const d of run.deps) sharedDeps.add(d);
    }
    for (const n of optNodes) {
      if (n.type === "ray" || n.type === "screen" || n.type === "wavefront" || n.type === "polarization") {
        n.deps = [...new Set([...n.deps, ...sharedDeps])];
      }
    }
  },
  ports: (n) => {
    switch (n.type) {
      case "object": return ["base", "tip", "mid"];
      case "lens": return ["center", "top", "bottom", "f1", "f2", "front", "back"];
      case "mirror": return (n.raw.f !== undefined || n.raw.r !== undefined || n.raw.kind === "concave" || n.raw.kind === "convex") ? ["center", "top", "bottom", "f", "c"] : ["center", "top", "bottom"];
      case "prism": return ["center", "apex", "left", "right", "base"];
      case "slab": return ["center", "left", "right", "top", "bottom"];
      case "aperture": return ["center", "top", "bottom", "open"];
      case "screen": return ["center", "top", "bottom"];
      case "splitter": return ["center", "top", "bottom", "left", "right"];
      case "polarizer": return ["center", "top", "bottom"];
      case "fibre": return ["in", "out", "center", "top", "bottom"];
      case "eye": return ["cornea", "lens", "retina", "center"];
      case "camera": return ["lens", "sensor", "center"];
      case "ray": return ["start", "hit", "image"];
      case "wavefront": return ["start", "end"];
      case "polarization": return ["from", "to", "mid"];
      default: return undefined;
    }
  },
  place: (n, port, e): End | null | undefined => {
    const run = n.p.opticsRun as OpticsRun | undefined;
    if (run) run.eval(e, run.lastDark);
    const el = run?.byId.get(n.id);
    if (n.type === "ray") {
      const res = run?.rays.get(n.id);
      if (port === "image" && res?.imgValid && Number.isFinite(res.imgBaseX + res.imgTipY)) {
        const inv = invert(matrixOf(n, e));
        return { at: apply(inv, res.imgBaseX, res.imgTipY, el?.z ?? 0) };
      }
      if (port === "hit" && res && Number.isFinite(res.hitX + res.hitY)) {
        const inv = invert(matrixOf(n, e));
        return { at: apply(inv, res.hitX, res.hitY, el?.z ?? 0) };
      }
      return { at: [0, 0, 0] };
    }
    if (n.type === "wavefront") {
      const L = n.p.length ? (n.p.length as Fn)(e) : 6;
      const a = n.p.angle ? (n.p.angle as Fn)(e) : 0;
      return { at: port === "end" ? [L * cos(a), L * sin(a), 0] : [0, 0, 0] };
    }
    if (n.type === "polarization") {
      const L = n.p.length ? (n.p.length as Fn)(e) : 6;
      const a = n.p.angle ? (n.p.angle as Fn)(e) : 0;
      const s = port === "from" ? -L * 0.5 : port === "to" ? L * 0.5 : 0;
      return { at: [s * cos(a), s * sin(a), 0] };
    }
    if (!el) return { at: [0, 0, 0] };
    const [lx, ly] = localPort(el, port);
    const a = n.p.angle ? (n.p.angle as Fn)(e) : 0;
    const ca = cos(a), sa = sin(a);
    return { at: [lx * ca - ly * sa, lx * sa + ly * ca, 0] };
  },
  draw: drawOptics,
  legend: (n, name): Row[] => {
    const raw = n.raw as Record<string, unknown>;
    if (n.type === "lens" && raw.f !== undefined) return [{ src: [String(raw.f)], label: name ?? "Focal length", tone: "field", signed: true }];
    if (n.type === "mirror" && raw.f !== undefined) return [{ src: [String(raw.f)], label: name ?? "Focal length", tone: "field", signed: true }];
    if (n.type === "ray" && raw.wavelength !== undefined) return [{ src: [String(raw.wavelength)], label: name ?? "Wavelength", tone: "accent" }];
    return [];
  },
};
