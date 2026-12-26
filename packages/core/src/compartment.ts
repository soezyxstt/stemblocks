/**
 * Biomedical, chemical and process parts: compartments, rate-scaled exchanges,
 * membranes with channels and pumps, pulsing vessels, a four-chambered heart,
 * and a stirred tank reactor. Reuses the routing and visual language of plant.ts.
 */
import { rand, type Fn } from "./expr.ts";
import { bent, type Kit } from "./circuit.ts";
import * as G from "./geo.ts";
import { materials, onDark, painted, type RGB, type Surface, type Tone } from "./look.ts";
import { along, clamp, cross, dot, len, mix, mul, scaled, sub, unit, type M4, type V3 } from "./math.ts";
import { ENDS, expr, f, list, obj, one, place, req, SHADE, side, TONES } from "./form.ts";
import { lengthOf, onWay } from "./place.ts";
import { DIRS, pipeOf } from "./plant.ts";
import { mixField, MIX_TONES, mixOf, penOf, type Share } from "./apparatus.ts";
import type { Vocab } from "./vocab.ts";

type P2 = [number, number];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;

const TURN: P2[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const turnOf = (raw: { dir?: unknown }) => Math.max(0, DIRS.indexOf(raw.dir as "right"));
const spun = (k: number, [a, b]: P2): P2 => [TURN[k][0] * a - TURN[k][1] * b, TURN[k][1] * a + TURN[k][0] * b];

const at = (q: V3): M4 => Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...q, 1);
const flatly = (color: RGB): Surface & { color: RGB } => ({ ...painted, glow: 1, color });
const pale = (c: RGB, dark: boolean, k: number): RGB => c.map((v) => v + ((dark ? 0.02 : 0.95) - v) * k) as RGB;

/** Ports of each compartment-family node, for validation and routing. */
export function portsOf(type: string): readonly string[] {
  switch (type) {
    case "compartment": return ["left", "right", "top", "bottom", "in", "out", "side"];
    case "reactor": return ["in", "out", "side", "left", "right", "top", "bottom"];
    case "heart": return ["vc", "pa", "pv", "ao", "in", "out"];
    case "membrane": return ["from", "to", "out", "in"];
    case "vessel": case "exchange": return ["from", "to", "mid"];
    default: return [];
  }
}

/** Local position and outward direction of a port on a compartment, reactor, heart or membrane. */
export function compPort(type: string, p: Props, raw: Props, e: Parameters<Fn>[0], port: string): { at: V3; out: V3 } | null {
  const num = (f: Fn | undefined, d: number) => (f ? f(e) : d);
  if (type === "compartment") {
    const w = (p.size ? (p.size as Fn[])[0](e) : 2.2) / 2;
    const h = (p.size ? (p.size as Fn[])[1](e) : 1.8) / 2;
    const k = turnOf(raw);
    const fixed: Record<string, P2> = { left: [-1, 0], right: [1, 0], top: [0, 1], bottom: [0, -1] };
    if (port in fixed) {
      const q = fixed[port];
      return { at: [q[0] * w, q[1] * h, 0], out: [q[0], q[1], 0] };
    }
    const rel: Record<string, P2> = { in: [-1, 0], out: [1, 0], side: [0, 1] };
    const r = rel[port];
    if (!r) return null;
    const d = spun(k, r);
    return { at: [d[0] * w, d[1] * h, 0], out: [d[0], d[1], 0] };
  }
  if (type === "reactor") {
    const S = num(p.size, 2);
    const [w, h] = [0.52 * S, 0.56 * S];
    const k = turnOf(raw);
    const fixed: Record<string, P2> = { left: [-1, 0], right: [1, 0], top: [0, 1], bottom: [0, -1] };
    if (port in fixed) {
      const q = fixed[port];
      return { at: [q[0] * w, q[1] * h, 0], out: [q[0], q[1], 0] };
    }
    const rel: Record<string, P2> = { in: [-1, 0], out: [1, 0], side: [0, 1] };
    const r = rel[port];
    if (!r) return null;
    const d = spun(k, r);
    return { at: [d[0] * w, d[1] * h, 0], out: [d[0], d[1], 0] };
  }
  if (type === "heart") {
    const S = num(p.size, 2.6);
    const map: Record<string, [P2, P2]> = {
      vc: [[-0.48, 0.2], [-1, 0]],
      in: [[-0.48, 0.2], [-1, 0]],
      pa: [[-0.17, 0.56], [0, 1]],
      pv: [[0.48, 0.2], [1, 0]],
      ao: [[0.17, 0.56], [0, 1]],
      out: [[0.17, 0.56], [0, 1]],
    };
    const hit = map[port];
    if (!hit) return null;
    return { at: [hit[0][0] * S, hit[0][1] * S, 0], out: [hit[1][0], hit[1][1], 0] };
  }
  if (type === "membrane") {
    const v3 = (f: Fn[]): V3 => [f[0](e), f[1](e), f[2](e)];
    const [a, b] = [v3(p.from), v3(p.to)];
    if (port === "from") return { at: a, out: unit(sub(a, b)) };
    if (port === "to") return { at: b, out: unit(sub(b, a)) };
    if (port !== "out" && port !== "in") return null;
    const d = sub(b, a);
    const L = len(d);
    if (!(L > 1e-6)) return { at: a, out: [0, port === "out" ? 1 : -1, 0] };
    const x = unit(d);
    const up: V3 = Math.abs(x[2]) > 0.99 ? [1, 0, 0] : [0, 0, 1];
    const z = unit(up.map((v, i) => v - x[i] * dot(up, x)) as V3);
    const y = cross(z, x);
    const s = port === "out" ? 1 : -1;
    const half = num(p.thickness, 0.42) * 0.5 + 0.08;
    const mid = a.map((v, i) => (v + b[i]) / 2 + y[i] * s * half) as V3;
    return { at: mid, out: [y[0] * s, y[1] * s, y[2] * s] };
  }
  return null;
}

/** Half-extents [hw, hh] of a rectangular compartment-like node, so bare-node exchanges trim to its border. */
export function halfBoxOf(type: string, p: Props, e: Parameters<Fn>[0]): P2 | null {
  const num = (f: Fn | undefined, d: number) => (f ? f(e) : d);
  if (type === "compartment") return [(p.size ? (p.size as Fn[])[0](e) : 2.2) / 2, (p.size ? (p.size as Fn[])[1](e) : 1.8) / 2];
  if (type === "reactor") {
    const S = num(p.size, 2);
    return [0.52 * S, 0.56 * S];
  }
  if (type === "heart") {
    const S = num(p.size, 2.6);
    return [0.46 * S, 0.48 * S];
  }
  return null;
}

export type CompKit = Kit & {
  /** Current simulation time */
  t: number;
  /** Largest abs(rate) among exchanges in the same group */
  most: number;
  /** Automatic sideways shift when two exchanges run opposite between the same ends */
  autoShift: number;
  /** Border half-extents of bare compartment/reactor endpoints [fromHalf, toHalf] */
  trim?: [P2 | null, P2 | null];
  /** Pre-routed way for a vessel */
  way?: V3[];
  /** Emit a plain label for sub-elements such as membrane channels and pumps */
  note: (at: V3, side: string, text: string, tone: Tone, key: string) => void;
  /** Buffer home for animated sweep/sheet geometry */
  home: () => object;
};

/** Unit triangular arrowhead pointing along +y: base at y = 0 from x = -0.5 to 0.5, tip at y = 1. */
const headGeo = () => G.shape("comp-head", () => G.extrude([[-0.5, 0], [0.5, 0], [0, 1]], [], 1));

export function drawCompartment(type: string, p: Props, raw: Props, kit: CompKit): void {
  switch (type) {
    case "compartment": return drawPool(p, raw, kit);
    case "exchange": return drawExchange(p, raw, kit);
    case "membrane": return drawMembrane(p, raw, kit);
    case "vessel": return drawVessel(p, raw, kit);
    case "heart": return drawHeart(p, raw, kit);
    case "reactor": return drawReactor(p, raw, kit);
  }
}

// ------------------------------------------------------------------ compartment

function drawPool(p: Props, raw: Props, kit: CompKit): void {
  const { e, theme, sides, flat } = kit;
  const num = (f: Fn | undefined, d: number) => (f ? f(e) : d);
  const W = p.size ? (p.size as Fn[])[0](e) : 2.2;
  const H = p.size ? (p.size as Fn[])[1](e) : 1.8;
  if (!(W > 0.05) || !(H > 0.05)) return;
  const [hw, hh] = [W / 2, H / 2];
  const depth = Math.min(W, H) * 0.55;
  const [solid, drawn] = [kit.alpha * (1 - flat), kit.alpha * flat];
  const tone = (raw.tone as Tone | undefined) ?? "cold";
  const c = kit.shade ?? theme.tones[tone];
  const { ink } = theme.tones;
  const page: RGB = theme.dark ? pale(ink, true, 0.9) : [0.93, 0.94, 0.94];
  const glass = theme.dark ? 0.16 : 0.2;
  const rad = Math.min(W, H) * 0.08;
  const inset = Math.min(W, H) * 0.025;

  const hasLevel = p.level !== undefined || p.count === undefined;
  const level = hasLevel ? clamp(num(p.level, 0.55), 0, 1) : 0;
  const count = p.count !== undefined ? clamp(num(p.count, 0), 0, 200) : 0;
  const run = num(p.run, kit.t);

  // Outer shell
  const shell = G.rect(W, H, rad, sides(4, 8)) as P2[];
  const fillBg = hasLevel ? page : pale(c, theme.dark, 0.88);
  if (drawn > 0.004) {
    kit.put(G.extrude(shell, [], 0.004), kit.m, drawn, 0, flatly(fillBg), fillBg);
    kit.line([...shell, shell[0]].flatMap((q) => [q[0], q[1], 0.05]), drawn, 2.25, "ink");
  }
  if (solid > 0.004) {
    kit.put(G.box(), scaled(kit.m, W, H, depth), solid * glass, rad * 0.6, materials.glass, materials.glass.color, true);
    // Crisp corner rails in 3D so the vessel silhouette reads cleanly on light and dark
    const rim = Math.min(W, H) * 0.018;
    const frameC = pale(ink, theme.dark, 0.55);
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) kit.put(G.box(), scaled(mul(kit.m, at([0, sy * hh, sz * depth * 0.5])), W, rim, rim), solid * 0.45, 0, painted, frameC);
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) kit.put(G.box(), scaled(mul(kit.m, at([sx * hw, 0, sz * depth * 0.5])), rim, H, rim), solid * 0.45, 0, painted, frameC);
    }
  }

  // Liquid fill (rounded bottom corners using cached box + corner discs, zero per-frame allocations)
  const fillCol = pale(c, theme.dark, 0.42);
  if (hasLevel && level > 0.005) {
    const lh = Math.max(1e-4, (H - 2 * inset) * level);
    const cy = -hh + inset + lh / 2;
    const topY = -hh + inset + lh;
    if (drawn > 0.004) {
      const iw = W - 2 * inset;
      const cr = Math.min(Math.max(0, rad - inset), lh * 0.5, iw * 0.45);
      if (cr > 0.01 && lh > cr + 0.005) {
        kit.put(G.box(), scaled(mul(kit.m, at([0, -hh + inset + cr + (lh - cr) / 2, 0.012])), iw, lh - cr, 0.004), drawn, 0, flatly(fillCol), fillCol);
        kit.put(G.box(), scaled(mul(kit.m, at([0, -hh + inset + cr / 2, 0.012])), iw - 2 * cr, cr, 0.004), drawn, 0, flatly(fillCol), fillCol);
        for (const sx of [-1, 1]) {
          kit.put(G.rod(sides(10, 16)), mul(kit.m, along([sx * (iw / 2 - cr), -hh + inset + cr, 0.012], [0, 0, 1], 1, [2 * cr, 0.004, 2 * cr])), drawn, 0, flatly(fillCol), fillCol);
        }
      } else {
        kit.put(G.box(), scaled(mul(kit.m, at([0, cy, 0.012])), iw - cr, lh, 0.004), drawn, 0, flatly(fillCol), fillCol);
      }
      kit.line([[-hw + inset, topY, 0.035], [hw - inset, topY, 0.035]].flat(), drawn * 0.9, 1.75, tone);
    }
    if (solid > 0.004) {
      kit.put(G.box(), scaled(mul(kit.m, at([0, cy, 0])), W - 2 * inset, lh, depth - 2 * inset), solid * 0.48, inset, materials.water, fillCol, true);
    }
  }

  // Countable particles (smoothly scaling the last partial particle)
  if (count > 0.02) {
    const whole = Math.ceil(count);
    const maxY = hasLevel ? -hh + inset + Math.max(0.18, (H - 2 * inset) * level) : hh - inset;
    const minY = -hh + inset;
    const spanX = Math.max(0.1, W - 2 * inset);
    const spanY = Math.max(0.1, maxY - minY);
    const pr = clamp(Math.sqrt((spanX * spanY) / Math.max(18, whole * 10)) * 0.42, 0.038, Math.min(W, H) * 0.075);
    const padX = Math.min(pr * 1.4, spanX * 0.4);
    const padY = Math.min(pr * 1.4, spanY * 0.4);
    const amp = Math.min(pr * 0.7, spanX * 0.04, spanY * 0.04);
    for (let k = 0; k < whole; k++) {
      const s = clamp(count - k, 0, 1);
      if (s < 0.05) continue;
      // Golden-ratio quasi-random spread so particles fill evenly at any count
      const ux = (k * 0.61803398875 + 0.17) % 1;
      const uy = rand(k, 7);
      const uz = rand(k, 13);
      const dx = amp * Math.sin(run * (0.9 + 0.6 * rand(k, 2)) + k * 2.1);
      const dy = amp * Math.cos(run * (0.8 + 0.5 * rand(k, 3)) + k * 1.7);
      const x = clamp(-hw + inset + padX + ux * Math.max(0, spanX - 2 * padX) + dx, -hw + inset + pr, hw - inset - pr);
      const y = clamp(minY + padY + uy * Math.max(0, spanY - 2 * padY) + dy, minY + pr, maxY - pr);
      const z = solid > 0 ? (uz - 0.5) * (depth - 2 * inset - 2 * pr) * (1 - flat) : 0;
      const d = 2 * pr * s;
      if (drawn > 0.004) {
        kit.put(G.rod(sides(10, 16)), mul(kit.m, along([x, y, 0.04], [0, 0, 1], 1, [d, 0.004, d])), drawn, 0, flatly(c), c);
      }
      if (solid > 0.004) {
        kit.put(G.ball(sides(8, 14)), scaled(mul(kit.m, at([x, y, z])), d, d, d), solid, 0, painted, c);
      }
    }
  }

  // Label sits outside, above by default
  const side = (raw.side as string) ?? "top";
  const lift = Math.min(W, H) * 0.08 + 0.06;
  const off: Record<string, V3> = { top: [0, hh + lift, 0.06], bottom: [0, -hh - lift, 0.06], left: [-hw - lift, 0, 0.06], right: [hw + lift, 0, 0.06] };
  kit.words(off[side] ?? off.top, side);
}

// ------------------------------------------------------------------ exchange

function drawExchange(p: Props, raw: Props, kit: CompKit): void {
  const { e, theme, flat, u } = kit;
  const num = (f: Fn | undefined, d: number) => (f ? f(e) : d);
  const v3 = (f: Fn[]): V3 => [f[0](e), f[1](e), f[2](e)];
  const [from0, to0] = [v3(p.from), v3(p.to)];
  const rate = num(p.rate, 0);
  if (!Number.isFinite(rate)) return;

  const rawDir = sub(to0, from0);
  const rawLen = len(rawDir);
  if (!(rawLen > 1e-5)) return;
  const x0 = unit(rawDir);
  const up: V3 = Math.abs(x0[2]) > 0.99 ? [1, 0, 0] : [0, 0, 1];
  const z0 = unit(up.map((v, i) => v - x0[i] * dot(up, x0)) as V3);
  const y0 = cross(z0, x0);

  // Trim to compartment borders when connected to bare node names
  const border = (half: P2 | null | undefined, dir: V3) => {
    if (!half) return 0.06;
    const dx = Math.abs(dir[0]);
    const dy = Math.abs(dir[1]);
    const t = Math.min(dx > 1e-6 ? half[0] / dx : Infinity, dy > 1e-6 ? half[1] / dy : Infinity);
    return (Number.isFinite(t) ? t : 0) + 0.1;
  };
  const cutA = border(kit.trim?.[0], x0);
  const cutB = border(kit.trim?.[1], x0);
  const shift = p.shift !== undefined ? num(p.shift, 0) : kit.autoShift;

  const start = from0.map((v, i) => v + x0[i] * cutA + y0[i] * shift) as V3;
  const end = to0.map((v, i) => v - x0[i] * cutB + y0[i] * shift) as V3;
  const span = sub(end, start);
  const L = len(span);
  if (!(L > 0.08)) return;

  const rev = rate < 0;
  const a = rev ? end : start;
  const b = rev ? start : end;
  const dir = unit(sub(b, a));
  const y = cross(z0, dir);
  const ref = p.max !== undefined ? Math.abs(num(p.max, 1)) : kit.most;
  const share = clamp(Math.abs(rate) / (ref || 1), 0, 1);
  const tone = (raw.tone as Tone | undefined) ?? "cold";
  const c = kit.shade ?? theme.tones[tone];
  const maxW = num(p.width, Math.min(0.36, L * 0.24));
  const mid = a.map((v, i) => (v + b[i]) / 2) as V3;
  const look: Surface = { ...painted, glow: 0.3 + 0.7 * flat };
  const depth = 0.005 + 0.065 * (1 - flat);

  if (share < 0.012) {
    // Near-zero rate: subtle thin guide line so the pathway remains legible
    kit.line([...a, ...b], kit.alpha * 0.32, 1.25, tone);
  } else {
    const wide = Math.max(maxW * share, 0.032);
    const wing = Math.max(wide * 0.92, Math.min(0.14, maxW * 0.45));
    const head = Math.min(L * 0.42, Math.max(wide * 0.95, 0.22));
    const shaft = Math.max(0.02, L - head);
    const sMid = a.map((v, i) => v + dir[i] * (shaft / 2)) as V3;
    const hBase = a.map((v, i) => v + dir[i] * shaft) as V3;
    const negY: V3 = [-y[0], -y[1], -y[2]];
    const basis = (orig: V3): M4 => Float64Array.of(...negY, 0, ...dir, 0, ...z0, 0, ...orig, 1);
    kit.put(G.box(), mul(kit.m, scaled(basis(sMid), wide, shaft, depth)), kit.alpha, 0, look, c);
    kit.put(headGeo(), mul(kit.m, scaled(basis(hBase), 2 * wing, head, depth)), kit.alpha, 0, look, c);

    // Optional flow chevrons along the shaft when `moved` is provided
    if (p.moved !== undefined && shaft > 0.25) {
      const moved = num(p.moved, 0);
      const gap = Math.max(0.35, wide * 1.9);
      const n = Math.max(1, Math.min(24, Math.floor(shaft / gap)));
      const lightC: RGB = theme.dark ? [0.04, 0.04, 0.04] : [1, 1, 1];
      for (let k = 0; k < n; k++) {
        let s = (k / n) * shaft + moved;
        s -= Math.floor(s / shaft) * shaft;
        const edge = clamp(Math.min(s, shaft - s) / 0.12, 0, 1);
        if (edge < 0.1) continue;
        const q = a.map((v, i) => v + dir[i] * s + z0[i] * (depth * 0.6)) as V3;
        kit.put(headGeo(), mul(kit.m, scaled(basis(q), wide * 0.65 * edge, Math.min(0.14, wide * 0.7) * edge, 0.004)), kit.alpha * 0.75, 0, flatly(lightC), lightC);
      }
    }
  }

  // Place label cleanly outside the arrow (using actual world-space shift direction)
  const horiz = Math.abs(x0[0]) >= Math.abs(x0[1]);
  const wShiftX = y0[0] * shift;
  const wShiftY = y0[1] * shift;
  const defSide = horiz ? (wShiftY < -0.02 ? "bottom" : "top") : (wShiftX < -0.02 ? "left" : "right");
  const side = (raw.side as string) ?? defSide;
  const pad = Math.max(maxW * 0.58, 0.16) + u * 1.6;
  const o: Record<string, V3> = { top: [0, pad, 0.08], bottom: [0, -pad, 0.08], left: [-pad, 0, 0.08], right: [pad, 0, 0.08] };
  const dLab = o[side] ?? o.top;
  kit.words([mid[0] + dLab[0], mid[1] + dLab[1], mid[2] + dLab[2]], side);
}

// ------------------------------------------------------------------ membrane

function drawMembrane(p: Props, raw: Props, kit: CompKit): void {
  const { e, theme, sides, flat, u } = kit;
  const num = (f: Fn | undefined, d: number) => (f ? f(e) : d);
  const v3 = (f: Fn[]): V3 => [f[0](e), f[1](e), f[2](e)];
  const [from, to] = [v3(p.from), v3(p.to)];
  const d = sub(to, from);
  const L = len(d);
  if (!(L > 0.2)) return;

  const x = unit(d);
  const up: V3 = Math.abs(x[2]) > 0.99 ? [1, 0, 0] : [0, 0, 1];
  const z = unit(up.map((v, i) => v - x[i] * dot(up, x)) as V3);
  const y = cross(z, x);
  const mid = from.map((v, i) => (v + to[i]) / 2) as V3;
  const T = mul(kit.m, Float64Array.of(...x, 0, ...y, 0, ...z, 0, ...mid, 1));
  const [solid, drawn] = [kit.alpha * (1 - flat), kit.alpha * flat];

  const thick = clamp(num(p.thickness, 0.42), 0.14, L * 0.45);
  const halfT = thick / 2;
  const depth = thick * 1.8;
  const baseTone = (raw.tone as Tone | undefined) ?? "muted";
  const headCol = theme.tones[baseTone];
  const tailCol = pale(headCol, theme.dark, 0.42);
  const coreCol = pale(headCol, theme.dark, 0.8);
  const worldPt = (lx: number, ly: number, lz = 0): V3 => [
    mid[0] + x[0] * lx + y[0] * ly + z[0] * lz,
    mid[1] + x[1] * lx + y[1] * ly + z[1] * lz,
    mid[2] + x[2] * lx + y[2] * ly + z[2] * lz,
  ];
  const draw2d = (pts: P2[], w = 1.5, tone: Tone = baseTone, a = 1, lz = 0.04) =>
    drawn > 0.004 && kit.line(pts.flatMap(([px, py]) => worldPt(px, py, lz)), drawn * a, w, tone);

  const chList = (p.channels ?? []) as Props[];
  const chRaw = (raw.channels ?? []) as Props[];
  const pmList = (p.pumps ?? []) as Props[];
  const pmRaw = (raw.pumps ?? []) as Props[];
  const totalSlots = chList.length + pmList.length;

  // Compute centres and half-widths of all proteins along [-L/2, L/2]
  const gaps: { cx: number; hw: number }[] = [];
  const chPos = chList.map((ch, i) => {
    const f = ch.at !== undefined ? clamp(num(ch.at, 0.5), 0.08, 0.92) : (i + 1) / (totalSlots + 1);
    const cx = (f - 0.5) * L;
    const hw = thick * 0.55;
    gaps.push({ cx, hw: hw * 1.15 });
    return { cx, hw };
  });
  const pmPos = pmList.map((pm, i) => {
    const f = pm.at !== undefined ? clamp(num(pm.at, 0.5), 0.08, 0.92) : (chList.length + i + 1) / (totalSlots + 1);
    const cx = (f - 0.5) * L;
    const hw = thick * 0.65;
    gaps.push({ cx, hw: hw * 1.15 });
    return { cx, hw };
  });

  // Phospholipid bilayer segments (skip protein slots)
  const headR = thick * 0.145;
  const step = headR * 2.25;
  const nLip = Math.max(2, Math.floor((L - headR * 2) / step));
  const blocked = (lx: number) => gaps.some((g) => Math.abs(lx - g.cx) < g.hw);

  // Subtle hydrophobic core band in 3D and 2D
  const spans: [number, number][] = [];
  const sorted = [...gaps].sort((a, b) => a.cx - b.cx);
  let cur = -L / 2;
  for (const g of sorted) {
    if (g.cx - g.hw > cur + 0.04) spans.push([cur, g.cx - g.hw]);
    cur = Math.max(cur, g.cx + g.hw);
  }
  if (L / 2 > cur + 0.04) spans.push([cur, L / 2]);
  for (const [x0, x1] of spans) {
    const sw = x1 - x0;
    const sx = (x0 + x1) / 2;
    if (drawn > 0.004) kit.put(G.box(), mul(T, scaled(at([sx, 0, 0.006]), sw, thick * 0.78, 0.004)), drawn, 0, flatly(coreCol), coreCol);
    if (solid > 0.004) kit.put(G.box(), mul(T, scaled(at([sx, 0, 0]), sw, thick * 0.78, depth)), solid * 0.35, headR * 0.3, materials.glass, coreCol, true);
  }

  for (let k = 0; k <= nLip; k++) {
    const lx = -L / 2 + headR + ((L - 2 * headR) * k) / nLip;
    if (blocked(lx)) continue;
    for (const s of [-1, 1]) {
      const hy = s * (halfT - headR * 0.55);
      // Hydrophobic tails in 2D
      const tEnd = s * headR * 0.35;
      draw2d([[lx - headR * 0.35, hy - s * headR], [lx - headR * 0.2, tEnd]], 1.25, baseTone, 0.65, 0.02);
      draw2d([[lx + headR * 0.35, hy - s * headR], [lx + headR * 0.2, tEnd]], 1.25, baseTone, 0.65, 0.02);
      // Hydrophilic head in 2D
      if (drawn > 0.004) {
        kit.put(G.rod(sides(10, 16)), mul(T, along([lx, hy, 0.035], [0, 0, 1], 1, [2 * headR, 0.005, 2 * headR])), drawn, 0, flatly(headCol), headCol);
      }
      // 3D phospholipid heads across depth
      if (solid > 0.004) {
        const rows = 3;
        for (let r = 0; r < rows; r++) {
          const lz = ((r + 0.5) / rows - 0.5) * depth * 0.85;
          kit.put(G.ball(sides(8, 12)), mul(T, scaled(at([lx, hy, lz]), 2 * headR, 2 * headR, 2 * headR)), solid, 0, painted, headCol);
        }
        kit.put(G.box(), mul(T, scaled(at([lx, s * halfT * 0.42, 0]), headR * 0.5, halfT * 0.65, depth * 0.65)), solid * 0.65, 0, painted, tailCol);
      }
    }
  }

  const sideFrom = (s: number): string => (Math.abs(y[1]) >= Math.abs(y[0]) ? (y[1] * s >= 0 ? "top" : "bottom") : (y[0] * s >= 0 ? "right" : "left"));

  // Passive channels
  chList.forEach((ch, idx) => {
    const { cx, hw } = chPos[idx];
    const open = clamp(num(ch.open, 1), 0, 1);
    const flux = num(ch.flux, 0);
    const moved = ch.moved !== undefined ? num(ch.moved, 0) : flux * kit.t;
    const cTone = (chRaw[idx]?.tone as Tone | undefined) ?? "cold";
    const col = theme.tones[cTone];
    const bodyCol = pale(col, theme.dark, 0.28);
    const poreH = thick * 1.45;
    const gap = hw * (0.12 + 0.42 * open);
    const wallW = hw * 0.48;

    // Two transmembrane protein halves flanking the pore
    for (const s of [-1, 1]) {
      const px = cx + s * (gap + wallW / 2);
      if (drawn > 0.004) {
        kit.put(G.box(), mul(T, scaled(at([px, 0, 0.045]), wallW, poreH, 0.006)), drawn, 0, flatly(bodyCol), bodyCol);
        const outline: P2[] = [[px - wallW / 2, -poreH / 2], [px + wallW / 2, -poreH / 2], [px + wallW / 2, poreH / 2], [px - wallW / 2, poreH / 2], [px - wallW / 2, -poreH / 2]];
        draw2d(outline, 1.75, "ink", 0.9, 0.055);
      }
      if (solid > 0.004) {
        kit.put(G.box(), mul(T, scaled(at([px, 0, 0]), wallW, poreH, depth * 0.9)), solid, wallW * 0.25, painted, bodyCol);
      }
    }
    // Gate flap across the pore when closed
    if (open < 0.92) {
      const ang = open * 1.25;
      const gLen = gap * 1.95;
      const gx0 = cx - gap;
      const gx1 = gx0 + Math.cos(ang) * gLen;
      const gy1 = -halfT * 0.45 - Math.sin(ang) * gLen;
      draw2d([[gx0, -halfT * 0.45], [gx1, gy1]], 3.5, "ink", 1, 0.065);
      if (solid > 0.004) {
        const gMid: V3 = [(gx0 + gx1) / 2, (-halfT * 0.45 + gy1) / 2, 0];
        kit.put(G.box(), mul(T, along(gMid, [gx1 - gx0, gy1 + halfT * 0.45, 0], 0, [gLen, thick * 0.11, depth * 0.72])), solid, 0, materials.graphite, theme.tones.ink);
      }
    }
    // Particles crossing through open pore
    if (open > 0.05 && Math.abs(flux) > 1e-4) {
      const span = poreH * 1.85;
      const nPart = 4;
      const pr = Math.min(gap * 0.55, thick * 0.14);
      const dirS = Math.sign(flux);
      for (let k = 0; k < nPart; k++) {
        let s = (k / nPart + moved * 0.45) % 1;
        if (s < 0) s += 1;
        const py = (s - 0.5) * span;
        const edge = clamp(Math.min(s, 1 - s) * 6, 0, 1);
        if (edge < 0.18) continue;
        const dP = 2 * pr * edge;
        if (drawn > 0.004) kit.put(G.rod(sides(10, 16)), mul(T, along([cx, py, 0.07], [0, 0, 1], 1, [dP, 0.005, dP])), drawn, 0, flatly(col), col);
        if (solid > 0.004) kit.put(G.ball(sides(8, 14)), mul(T, scaled(at([cx, py, 0]), dP, dP, dP)), solid, 0, painted, col);
      }
      // Subtle directional tip showing net crossing direction
      const tipY = dirS * (poreH * 0.74);
      const ah = thick * 0.24;
      const aw = thick * 0.26;
      const base: M4 = Float64Array.of(1, 0, 0, 0, 0, dirS, 0, 0, 0, 0, 1, 0, cx, tipY, 0.06, 1);
      kit.put(headGeo(), mul(T, scaled(base, aw, ah, 0.005 + 0.04 * (1 - flat))), kit.alpha * 0.85, 0, flatly(col), col);
    }
    if (chRaw[idx]?.label) {
      const s = idx % 2 === 0 ? 1 : -1;
      kit.note(worldPt(cx, s * (poreH * 0.88 + u * 2.8), 0.08), sideFrom(s), String(chRaw[idx].label), cTone, `ch${idx}`);
    }
  });

  // Active pumps (alternating conformation + antiport/uniport particles)
  pmList.forEach((pm, idx) => {
    const { cx, hw } = pmPos[idx];
    const rate = num(pm.rate, 0);
    const moved = pm.moved !== undefined ? num(pm.moved, 0) : rate * kit.t;
    const pTone = (pmRaw[idx]?.tone as Tone | undefined) ?? "accent";
    const outTone = (pmRaw[idx]?.outTone as Tone | undefined) ?? "hot";
    const inTone = (pmRaw[idx]?.inTone as Tone | undefined);
    const pCol = theme.tones[pTone];
    const bodyCol = pale(pCol, theme.dark, 0.22);
    const poreH = thick * 1.55;
    // Alternating-access tilt: opens toward inside (-y) then outside (+y)
    const rock = Math.abs(rate) > 1e-4 ? 0.26 * Math.sin(moved * Math.PI * 2) : 0.14;
    const lobeW = hw * 0.42;

    for (const s of [-1, 1]) {
      const a = s * rock;
      const [ca, sa] = [Math.cos(a), Math.sin(a)];
      const lx = cx + s * (hw * 0.45);
      const rotM = Float64Array.of(ca, sa, 0, 0, -sa, ca, 0, 0, 0, 0, 1, 0, lx, 0, 0, 1);
      if (drawn > 0.004) {
        kit.put(G.box(), mul(T, scaled(rotM, lobeW, poreH, 0.006)), drawn, 0, flatly(bodyCol), bodyCol);
        const corners: P2[] = [[-lobeW / 2, -poreH / 2], [lobeW / 2, -poreH / 2], [lobeW / 2, poreH / 2], [-lobeW / 2, poreH / 2], [-lobeW / 2, -poreH / 2]]
          .map(([qx, qy]): P2 => [lx + qx * ca - qy * sa, qx * sa + qy * ca]);
        draw2d(corners, 2, "ink", 0.95, 0.055);
      }
      if (solid > 0.004) {
        kit.put(G.box(), mul(T, scaled(rotM, lobeW, poreH, depth * 0.95)), solid, lobeW * 0.25, painted, bodyCol);
      }
    }
    // Small central ATP / energy diamond badge
    const bd = thick * 0.16;
    const dia: P2[] = [[cx, bd], [cx + bd, 0], [cx, -bd], [cx - bd, 0]];
    if (drawn > 0.004) kit.put(G.extrude(dia, [], 0.006), mul(T, at([0, 0, 0.06])), drawn, 0, flatly(pCol), pCol);
    if (solid > 0.004) kit.put(G.ball(sides(10, 16)), mul(T, scaled(at([cx, 0, depth * 0.5]), bd * 1.4, bd * 1.4, bd * 1.4)), solid, 0, painted, pCol);

    // Pumped particles
    if (Math.abs(rate) > 1e-4) {
      const span = poreH * 1.95;
      const pr = thick * 0.125;
      const emit = (dirS: number, tone: Tone, xOff: number) => {
        const col = theme.tones[tone];
        for (let k = 0; k < 3; k++) {
          let s = (k / 3 + moved * 0.55 * dirS) % 1;
          if (s < 0) s += 1;
          const py = (s - 0.5) * span;
          const edge = clamp(Math.min(s, 1 - s) * 6, 0, 1);
          if (edge < 0.18) continue;
          const dP = 2 * pr * edge;
          if (drawn > 0.004) kit.put(G.rod(sides(10, 16)), mul(T, along([cx + xOff, py, 0.075], [0, 0, 1], 1, [dP, 0.005, dP])), drawn, 0, flatly(col), col);
          if (solid > 0.004) kit.put(G.ball(sides(8, 14)), mul(T, scaled(at([cx + xOff, py, 0]), dP, dP, dP)), solid, 0, painted, col);
        }
      };
      emit(Math.sign(rate), outTone, inTone ? -hw * 0.14 : 0);
      if (inTone) emit(-Math.sign(rate), inTone, hw * 0.14);
    }
    if (pmRaw[idx]?.label) {
      const s = (chList.length + idx) % 2 === 0 ? 1 : -1;
      kit.note(worldPt(cx, s * (poreH * 0.72 + u * 2.2), 0.08), sideFrom(s), String(pmRaw[idx].label), pTone, `pm${idx}`);
    }
  });

  // Overall membrane label sits at one end or side
  const side = (raw.side as string) ?? (Math.abs(x[0]) >= Math.abs(x[1]) ? "left" : "top");
  const lift = u * 2 + thick * 0.55;
  const endPos = side === "left" ? worldPt(-L / 2 - u * 1.5, 0, 0.08)
    : side === "right" ? worldPt(L / 2 + u * 1.5, 0, 0.08)
    : side === "top" ? worldPt(0, halfT + lift, 0.08)
    : worldPt(0, -halfT - lift, 0.08);
  kit.words(endPos, side);
}

// ------------------------------------------------------------------ vessel

function drawVessel(p: Props, raw: Props, kit: CompKit): void {
  const { e, theme, sides, flat, u } = kit;
  const num = (f: Fn | undefined, d: number) => (f ? f(e) : d);
  const way = kit.way;
  if (!way || way.length < 2 || !way.flat().every(Number.isFinite)) return;
  const baseR = num(p.r, 0.24);
  if (!(baseR > 0.005)) return;

  const pulse = clamp(num(p.pulse, 0), -0.6, 1.2);
  const phase = num(p.phase, kit.t);
  const moved = num(p.moved, kit.t);
  const wallK = clamp(num(p.wall, 0.18), 0.04, 0.6);
  const tone = (raw.tone as Tone | undefined) ?? "hot";
  const c = kit.shade ?? theme.tones[tone];
  const lumenCol = pale(c, theme.dark, 0.42);
  const wallCol = pale(c, theme.dark, 0.12);
  const [solid, drawn] = [kit.alpha * (1 - flat), kit.alpha * flat];

  const smooth = bent(way, baseR * 3.2, sides(4, 10));
  const S = lengthOf(smooth);
  if (!(S > 1e-4)) return;

  // Sample N uniform stations along the vessel
  const N = Math.max(16, Math.min(72, sides(24, 48)));
  const pts: V3[] = [];
  const dirs: V3[] = [];
  const scales: number[] = [];
  const spins: number[] = [];
  const pFrac = phase - Math.floor(phase);
  for (let k = 0; k <= N; k++) {
    const f = k / N;
    const { at: q, dir } = onWay(smooth, f * S);
    pts.push(q);
    dirs.push(dir);
    let dist = f - pFrac;
    if (dist > 0.5) dist -= 1;
    if (dist < -0.5) dist += 1;
    const bulge = pulse * Math.exp(-((dist / 0.16) ** 2));
    scales.push(Math.max(0.25, 1 + bulge));
    spins.push(0);
  }

  // 2D flat ribbon lumen + muscular walls
  if (drawn > 0.004) {
    const posIn = new Float32Array((N + 1) * 2 * 3);
    const posOut = new Float32Array((N + 1) * 2 * 3);
    const topWall: number[] = [];
    const botWall: number[] = [];
    const topOuter: number[] = [];
    const botOuter: number[] = [];
    for (let k = 0; k <= N; k++) {
      const q = pts[k];
      const d = dirs[k];
      const norm: V3 = unit(cross([0, 0, 1], d));
      const rIn = baseR * scales[k];
      const rOut = rIn * (1 + wallK);
      const bIn: V3 = [q[0] - norm[0] * rIn, q[1] - norm[1] * rIn, q[2] + 0.014];
      const tIn: V3 = [q[0] + norm[0] * rIn, q[1] + norm[1] * rIn, q[2] + 0.014];
      const bOut: V3 = [q[0] - norm[0] * rOut, q[1] - norm[1] * rOut, q[2] + 0.006];
      const tOut: V3 = [q[0] + norm[0] * rOut, q[1] + norm[1] * rOut, q[2] + 0.006];
      const i0 = k * 3;
      const i1 = (N + 1 + k) * 3;
      posIn[i0] = bIn[0]; posIn[i0 + 1] = bIn[1]; posIn[i0 + 2] = bIn[2];
      posIn[i1] = tIn[0]; posIn[i1 + 1] = tIn[1]; posIn[i1 + 2] = tIn[2];
      posOut[i0] = bOut[0]; posOut[i0 + 1] = bOut[1]; posOut[i0 + 2] = bOut[2];
      posOut[i1] = tOut[0]; posOut[i1 + 1] = tOut[1]; posOut[i1 + 2] = tOut[2];
      botWall.push(bIn[0], bIn[1], q[2] + 0.035);
      topWall.push(tIn[0], tIn[1], q[2] + 0.035);
      botOuter.push(bOut[0], bOut[1], q[2] + 0.045);
      topOuter.push(tOut[0], tOut[1], q[2] + 0.045);
    }
    const wallBandCol = pale(c, theme.dark, 0.72);
    const outerSheet = G.sheet(posOut, N, 1);
    const innerSheet = G.sheet(posIn, N, 1);
    innerSheet.home = kit.home();
    kit.put(outerSheet, kit.m, drawn, 0, flatly(wallBandCol), wallBandCol);
    kit.put(innerSheet, kit.m, drawn, 0, flatly(lumenCol), lumenCol);
    kit.line(topWall, drawn * 0.7, 1.5, tone);
    kit.line(botWall, drawn * 0.7, 1.5, tone);
    kit.line(topOuter, drawn, 2.25, "ink");
    kit.line(botOuter, drawn, 2.25, "ink");
  }

  // 3D swept pulsing tube (translucent wall so flowing cells read inside)
  if (solid > 0.004) {
    const seg = sides(10, 20);
    const outer = G.sweep(G.circle(0, 0, baseR * (1 + wallK), seg), pts, spins, scales);
    outer.home = kit.home();
    kit.put(outer, kit.m, solid * 0.28, 0, { ...materials.glass, glow: 0.1 }, wallCol, true);
  }

  // Flowing red-blood-cell / fluid markers inside the lumen
  const gap = Math.max(baseR * 3.4, 0.35);
  const count = Math.max(1, Math.min(80, Math.round(S / gap)));
  for (let k = 0; k < count; k++) {
    let s = (k / count) * S + moved;
    s -= Math.floor(s / S) * S;
    const edge = clamp(Math.min(s, S - s) / (baseR * 1.4), 0, 1);
    if (edge < 0.08) continue;
    const f = s / S;
    const idx = Math.min(N - 1, Math.floor(f * N));
    const localR = baseR * scales[idx];
    const { at: q, dir } = onWay(smooth, s);
    const rbcL = localR * 0.95 * edge;
    const rbcW = localR * 0.48 * edge;
    const cellPos: V3 = [q[0], q[1], q[2] + (flat > 0.5 ? 0.03 : 0)];
    if (drawn > 0.004) {
      const n = unit(cross(dir, [0, 0, 1]));
      const discM = Float64Array.of(dir[0] * rbcL, dir[1] * rbcL, dir[2] * rbcL, 0, 0, 0, 0.006, 0, n[0] * rbcW, n[1] * rbcW, n[2] * rbcW, 0, cellPos[0], cellPos[1], cellPos[2], 1);
      kit.put(G.rod(sides(10, 16)), mul(kit.m, discM), drawn, 0, flatly(c), c);
    }
    if (solid > 0.004) {
      // Uniform sphere or capsule rod (rod has explicit faces so CPU & GPU render identically)
      kit.put(G.rod(sides(10, 16)), mul(kit.m, along(q, dir, 1, [rbcW * 1.25, rbcL * 1.05, rbcW * 1.25])), solid, rbcW * 0.4, painted, c);
    }
  }

  // Words outside the middle of the longest straight piece
  let best = 1;
  way.forEach((q, i) => i && len(sub(q, way[i - 1])) > len(sub(way[best], way[best - 1])) + 1e-6 && (best = i));
  const mid = way[best].map((v, i) => (v + way[best - 1][i]) / 2) as V3;
  const lies = Math.abs(way[best][0] - way[best - 1][0]) > Math.abs(way[best][1] - way[best - 1][1]);
  const side = (raw.side as string) ?? (lies ? (mid[1] < 0 ? "bottom" : "top") : mid[0] < 0 ? "left" : "right");
  const lift = baseR * (1 + Math.max(0, pulse) + wallK) + u * 1.5;
  const o: Record<string, P2> = { left: [-1, 0], right: [1, 0], top: [0, 1], bottom: [0, -1] };
  const dirO = o[side] ?? [0, 1];
  kit.words([mid[0] + dirO[0] * lift, mid[1] + dirO[1] * lift, mid[2] + baseR * 0.5], side);
}

// ------------------------------------------------------------------ heart

function drawHeart(p: Props, raw: Props, kit: CompKit): void {
  const { e, theme, sides, flat } = kit;
  const num = (f: Fn | undefined, d: number) => (f ? f(e) : d);
  const S = num(p.size, 2.6);
  if (!(S > 0.1)) return;
  const [solid, drawn] = [kit.alpha * (1 - flat), kit.alpha * flat];

  const ra = clamp(num(p.ra, 0.65), 0, 1);
  const rv = clamp(num(p.rv, 0.65), 0, 1);
  const la = clamp(num(p.la, 0.65), 0, 1);
  const lv = clamp(num(p.lv, 0.65), 0, 1);
  const tri = clamp(num(p.tricuspid, 1), 0, 1);
  const pul = clamp(num(p.pulmonary, 0), 0, 1);
  const mit = clamp(num(p.mitral, 1), 0, 1);
  const aor = clamp(num(p.aortic, 0), 0, 1);

  const { ink, cold, hot, accent } = theme.tones;
  const wallBg = theme.dark ? pale(ink, true, 0.88) : [0.92, 0.91, 0.91] as RGB;
  const rightFill = pale(cold, theme.dark, 0.35);
  const leftFill = pale(hot, theme.dark, 0.32);
  const depth = S * 0.34;
  const line = (pts: P2[], w = 2.25, tone: Tone = "ink", a = 1, lz = 0.05) =>
    drawn > 0.004 && kit.line(pts.flatMap(([qx, qy]) => [qx * S, qy * S, lz * S]), drawn * a, w, tone);

  // Smooth schematic heart shell (patient's right on viewer's left, thicker LV wall on viewer's right)
  const shell: P2[] = Array.from({ length: 36 }, (_, k): P2 => {
    const a = (k / 36) * Math.PI * 2;
    const sx = Math.sin(a);
    const cy = Math.cos(a);
    // Smooth cardiac silhouette: rounded upper atria lobes tapering cleanly to the apex
    const x = 0.47 * sx * (0.92 + 0.14 * cy);
    const dip = cy > 0 ? 0.08 * (cy ** 4) : 0;
    const y = (cy > 0 ? 0.43 * cy : 0.47 * cy) - dip;
    return [x * S, y * S];
  });

  if (drawn > 0.004) {
    kit.put(G.extrude(shell, [], 0.004 * S), kit.m, drawn, 0, flatly(wallBg), wallBg);
  }
  if (solid > 0.004) {
    kit.put(G.extrude(shell, [], depth), kit.m, solid * 0.24, 0, materials.glass, wallBg, true);
  }

  // Inlet/outlet great vessel stubs matching the 4 ports: vc, pa, pv, ao
  const stubs: { a: P2; b: P2; r: number; col: RGB; tone: Tone }[] = [
    { a: [-0.48, 0.2], b: [-0.32, 0.2], r: 0.065, col: rightFill, tone: "cold" }, // vc
    { a: [-0.17, 0.56], b: [-0.17, 0.32], r: 0.068, col: rightFill, tone: "cold" }, // pa
    { a: [0.48, 0.2], b: [0.32, 0.2], r: 0.065, col: leftFill, tone: "hot" }, // pv
    { a: [0.17, 0.56], b: [0.17, 0.32], r: 0.068, col: leftFill, tone: "hot" }, // ao
  ];
  for (const st of stubs) {
    const p0: V3 = [st.a[0] * S, st.a[1] * S, 0];
    const p1: V3 = [st.b[0] * S, st.b[1] * S, 0];
    const dv = sub(p1, p0);
    const mid: V3 = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, 0];
    const r = st.r * S;
    if (drawn > 0.004) {
      kit.put(G.box(), mul(kit.m, along([mid[0], mid[1], 0.012 * S], dv, 1, [2 * r, len(dv), 0.004 * S])), drawn, 0, flatly(st.col), st.col);
      const n = unit(cross([0, 0, 1], dv));
      for (const s of [-1, 1]) {
        kit.line([p0[0] + n[0] * s * r, p0[1] + n[1] * s * r, 0.045 * S, p1[0] + n[0] * s * r, p1[1] + n[1] * s * r, 0.045 * S], drawn, 2, "ink");
      }
    }
    if (solid > 0.004) {
      kit.put(G.rod(sides(12, 24)), mul(kit.m, along(mid, dv, 1, [2 * r, len(dv), 2 * r])), solid * 0.72, 0, painted, st.col);
    }
  }

  // Four chambers: [cx, cy, maxW, maxH, fill, colour]
  // LV sits slightly narrower inside a thicker right-hand muscular wall
  const chambers: [number, number, number, number, number, RGB][] = [
    [-0.22, 0.19, 0.28, 0.22, ra, rightFill],
    [-0.19, -0.15, 0.28, 0.32, rv, cold],
    [0.22, 0.19, 0.28, 0.22, la, leftFill],
    [0.18, -0.15, 0.25, 0.32, lv, hot],
  ];
  for (const [cx, cy, mw, mh, f, col] of chambers) {
    const scale = 0.42 + 0.58 * Math.sqrt(f);
    const cw = mw * S * scale;
    const ch = mh * S * scale;
    const cPos: V3 = [cx * S, cy * S, 0];
    if (drawn > 0.004) {
      // Chamber cavity outline (max size) + live blood volume inside
      kit.put(G.rod(sides(18, 32)), mul(kit.m, along([cPos[0], cPos[1], 0.015 * S], [0, 0, 1], 1, [mw * S, 0.004 * S, mh * S])), drawn * 0.22, 0, flatly(col), col);
      kit.put(G.rod(sides(18, 32)), mul(kit.m, along([cPos[0], cPos[1], 0.025 * S], [0, 0, 1], 1, [cw, 0.005 * S, ch])), drawn * 0.92, 0, flatly(col), col);
    }
    if (solid > 0.004) {
      // Rod along z has explicit faces so CPU & WebGL both render the elliptical 3D blood chamber
      kit.put(G.rod(sides(16, 28)), mul(kit.m, along(cPos, [0, 0, 1], 1, [cw, depth * 0.62 * scale, ch])), solid * 0.88, Math.min(cw, ch) * 0.25, painted, col);
    }
  }

  // Septum and AV wall lines in 2D
  line([[0, -0.45], [0, 0.34]], 3.2, "ink", 1, 0.045);
  line([[-0.43, 0.03], [-0.31, 0.03]], 2.25, "ink", 1, 0.045);
  line([[-0.11, 0.03], [0.11, 0.03]], 2.25, "ink", 1, 0.045);
  line([[0.31, 0.03], [0.43, 0.03]], 2.25, "ink", 1, 0.045);
  // Outer heart border
  if (drawn > 0.004) kit.line([...shell, shell[0]].flatMap((q) => [q[0], q[1], 0.048 * S]), drawn, 2.5, "ink");

  // Four hinged two-leaflet valves
  const valve = (vx: number, vy: number, w: number, dirY: number, open: number, flowCol: RGB) => {
    const half = (w * S) / 2;
    const ang = open * 1.15;
    const vxS = vx * S;
    const vyS = vy * S;
    for (const s of [-1, 1]) {
      const hx = vxS + s * half;
      const tipX = hx - s * Math.cos(ang) * half;
      const tipY = vyS + dirY * Math.sin(ang) * half;
      if (drawn > 0.004) {
        kit.line([hx, vyS, 0.065 * S, tipX, tipY, 0.065 * S], drawn, 3, open > 0.5 ? "accent" : "ink");
      }
      if (solid > 0.004) {
        const dv: V3 = [tipX - hx, tipY - vyS, 0];
        kit.put(G.box(), mul(kit.m, along([(hx + tipX) / 2, (vyS + tipY) / 2, 0], dv, 0, [len(dv), S * 0.022, depth * 0.55])), solid, 0, painted, open > 0.5 ? accent : ink);
      }
    }
    // Small flow arrowhead inside the valve when open
    if (open > 0.25) {
      const aH = S * 0.075 * open;
      const aW = S * 0.07 * open;
      const base: M4 = Float64Array.of(1, 0, 0, 0, 0, dirY, 0, 0, 0, 0, 1, 0, vxS, vyS - dirY * aH * 0.2, 0.06 * S, 1);
      kit.put(headGeo(), mul(kit.m, scaled(base, aW, aH, 0.006 * S + 0.04 * S * (1 - flat))), kit.alpha * open, 0, flatly(flowCol), flowCol);
    }
  };
  valve(-0.21, 0.03, 0.18, -1, tri, cold); // tricuspid: RA -> RV (down)
  valve(-0.17, 0.34, 0.13, 1, pul, cold); // pulmonary: RV -> PA (up)
  valve(0.21, 0.03, 0.18, -1, mit, hot); // mitral: LA -> LV (down)
  valve(0.17, 0.34, 0.13, 1, aor, hot); // aortic: LV -> AO (up)

  const side = (raw.side as string) ?? "bottom";
  const off: Record<string, V3> = { bottom: [0, -0.54 * S, 0.06 * S], top: [0, 0.62 * S, 0.06 * S], left: [-0.54 * S, 0, 0.06 * S], right: [0.54 * S, 0, 0.06 * S] };
  kit.words(off[side] ?? off.bottom, side);
}

// ------------------------------------------------------------------ stirred reactor

function drawReactor(p: Props, raw: Props, kit: CompKit): void {
  const { e, theme, sides, flat } = kit;
  const num = (f: Fn | undefined, d: number) => (f ? f(e) : d);
  const S = num(p.size, 2);
  if (!(S > 0.1)) return;
  const [solid, drawn] = [kit.alpha * (1 - flat), kit.alpha * flat];

  const w = 0.52 * S;
  const h = 0.56 * S;
  const level = clamp(num(p.level, 0.72), 0, 1);
  const run = num(p.run, kit.t);
  const jacket = num(p.jacket, 0);
  const tone = (raw.tone as Tone | undefined) ?? "cold";
  const c = kit.shade ?? theme.tones[tone];
  const { ink, hot, cold } = theme.tones;
  const metal = theme.dark ? onDark(materials.steel.color) : materials.steel.color;
  const page: RGB = theme.dark ? pale(ink, true, 0.9) : [0.93, 0.94, 0.94];
  const glass = theme.dark ? 0.16 : 0.2;
  const inset = S * 0.03;

  const line = (pts: P2[], wd = 2.25, t: Tone = "ink", a = 1, z = 0.05) =>
    drawn > 0.004 && kit.line(pts.flatMap((q) => [q[0], q[1], z * S]), drawn * a, wd, t);

  // Thermal jacket around lower 70% of vessel
  if (Math.abs(jacket) > 0.02) {
    const jTone: Tone = jacket > 0 ? "hot" : "cold";
    const jCol = pale(jacket > 0 ? hot : cold, theme.dark, 0.45);
    const jA = clamp(Math.abs(jacket), 0.35, 1);
    const jw = w + S * 0.085;
    const jTop = -h + 2 * h * 0.68;
    const jPts: P2[] = [[-jw, jTop], [-jw, -h - S * 0.07], [jw, -h - S * 0.07], [jw, jTop]];
    if (drawn > 0.004) {
      kit.put(G.box(), mul(kit.m, scaled(at([0, (-h - S * 0.07 + jTop) / 2, -0.008 * S]), 2 * jw, jTop + h + S * 0.07, 0.004 * S)), drawn * jA, 0, flatly(jCol), jCol);
      line(jPts, 1.75, jTone, jA, 0.02);
    }
    if (solid > 0.004) {
      const jH = jTop + h + S * 0.05;
      kit.put(G.rod(sides(18, 36)), mul(kit.m, scaled(at([0, -h + jH / 2 - S * 0.04, 0]), 2 * jw, jH, 2 * jw)), solid * 0.26 * jA, S * 0.05, materials.glass, jCol, true);
    }
  }

  // Main upright vessel shell
  const shell = G.rect(2 * w, 2 * h, S * 0.16, sides(4, 8)) as P2[];
  if (drawn > 0.004) kit.put(G.extrude(shell, [], 0.004 * S), kit.m, drawn, 0, flatly(page), page);
  if (solid > 0.004) {
    const prof: P2[] = [[0, -h], [w * 0.72, -h], [w, -h * 0.74], [w, h * 0.74], [w * 0.72, h], [0, h]];
    kit.put(G.lathe(prof, 0, Math.PI * 2, sides(18, 40)), kit.m, solid * glass, 0, materials.glass, materials.glass.color, true);
  }

  // Liquid fill with a slight stirrer vortex dip in 2D
  const liqCol = pale(c, theme.dark, 0.42);
  const topY = -h + inset + (2 * h - 2 * inset) * level;
  if (level > 0.02) {
    const lh = Math.max(1e-4, topY + h - inset);
    const cy = -h + inset + lh / 2;
    if (drawn > 0.004) {
      kit.put(G.box(), mul(kit.m, scaled(at([0, cy, 0.01 * S]), 2 * (w - inset), lh, 0.004 * S)), drawn, 0, flatly(liqCol), liqCol);
      const dip = Math.min(S * 0.05, lh * 0.25);
      const surf = Array.from({ length: 17 }, (_, k): P2 => {
        const u_ = (k / 16) * 2 - 1;
        return [u_ * (w - inset), topY - dip * Math.exp(-u_ * u_ * 8)];
      });
      line(surf, 1.75, tone, 0.9, 0.03);
    }
    if (solid > 0.004) {
      kit.put(G.rod(sides(16, 36)), mul(kit.m, scaled(at([0, cy, 0]), 2 * (w - inset * 1.4), lh, 2 * (w - inset * 1.4))), solid * 0.5, S * 0.04, materials.water, liqCol, true);
    }
  }

  // Two inner baffles (classic CSTR detail)
  for (const s of [-1, 1]) {
    line([[s * (w - inset * 1.1), -h * 0.62], [s * (w - inset * 1.1), h * 0.45]], 1.75, "ink", 0.55, 0.035);
    line([[s * (w - inset * 1.1), -h * 0.62], [s * (w - S * 0.1), -h * 0.62]], 1.25, "ink", 0.4, 0.035);
  }

  // Overhead drive motor, shaft and spinning impeller
  const motorH = S * 0.16;
  const motorW = S * 0.24;
  const impY = -h * 0.32;
  const impR = w * 0.56;
  const ang = run * Math.PI * 2;
  if (drawn > 0.004) {
    // Motor box above lid
    kit.put(G.box(), mul(kit.m, scaled(at([0, h + motorH * 0.65, 0.03 * S]), motorW, motorH, 0.005 * S)), drawn, 0, flatly(pale(ink, theme.dark, 0.72)), pale(ink, theme.dark, 0.72));
    const mRect = G.rect(motorW, motorH, S * 0.02, 2).map(([qx, qy]): P2 => [qx, qy + h + motorH * 0.65]);
    line([...mRect, mRect[0]], 2, "ink", 1, 0.05);
    // Shaft
    line([[0, h + motorH * 0.15], [0, impY - S * 0.04]], 2.75, "ink", 1, 0.055);
    // Two pairs of blades foreshortening smoothly as cos(ang) and sin(ang)
    for (const q of [ang, ang + Math.PI / 2]) {
      const span = Math.abs(Math.cos(q)) * impR;
      if (span < S * 0.015) continue;
      const bh = S * 0.075;
      const shadeA = 0.45 + 0.55 * Math.abs(Math.cos(q));
      kit.put(G.box(), mul(kit.m, scaled(at([0, impY, 0.04 * S]), 2 * span, bh, 0.005 * S)), drawn * shadeA, 0, flatly(ink), ink);
    }
  }
  if (solid > 0.004) {
    kit.put(G.rod(sides(12, 24)), mul(kit.m, scaled(at([0, h + motorH * 0.65, 0]), motorW, motorH, motorW)), solid, S * 0.02, materials.graphite, theme.dark ? onDark(materials.graphite.color) : materials.graphite.color);
    kit.put(G.rod(sides(10, 18)), mul(kit.m, scaled(at([0, (h + impY) / 2, 0]), S * 0.045, h - impY + S * 0.08, S * 0.045)), solid, 0, materials.steel, metal);
    for (let b = 0; b < 4; b++) {
      const q = ang + (b * Math.PI) / 2;
      const f = mul(kit.m, Float64Array.of(Math.cos(q), 0, Math.sin(q), 0, 0, 1, 0, 0, -Math.sin(q), 0, Math.cos(q), 0, 0, impY, 0, 1));
      kit.put(G.box(), mul(f, scaled(at([impR / 2, 0, 0]), impR, S * 0.09, S * 0.022)), solid, 0, materials.steel, metal);
    }
  }

  // The share of each species, the same everywhere in the tank, or else a few dots that only show the swirl
  if (p.mix && level > 0.02) {
    const [low, high] = [-h + inset + S * 0.04, topY - S * 0.04];
    penOf(kit, S).dots(p.mix as Share[], clamp(Math.round(num(p.dots, 90)), 0, 400), S * 0.026, (u, v, q) => {
      const a = ang * 0.3 + u * Math.PI * 2;
      const far = (w - inset * 2) * Math.sqrt(q);
      return [Math.cos(a) * far, mix(low, Math.max(low, high), v), Math.sin(a) * far];
    }, e);
  } else if (level > 0.15) {
    const nDots = 8;
    for (let k = 0; k < nDots; k++) {
      const q = ang * 0.6 + (k / nDots) * Math.PI * 2;
      const radD = w * (0.28 + 0.45 * rand(k, 4));
      const x = Math.cos(q) * radD;
      const z = Math.sin(q) * radD * (1 - flat);
      const y = mix(-h + inset + S * 0.1, topY - S * 0.08, rand(k, 9));
      const d = S * 0.04;
      if (drawn > 0.004) kit.put(G.rod(sides(8, 12)), mul(kit.m, along([x, y, 0.042 * S], [0, 0, 1], 1, [d, 0.004 * S, d])), drawn * 0.8, 0, flatly(c), c);
      if (solid > 0.004) kit.put(G.ball(sides(8, 12)), mul(kit.m, scaled(at([x, y, z]), d, d, d)), solid, 0, painted, c);
    }
  }

  // Crisp vessel outline
  line([...shell, shell[0]], 2.25, "ink", 1, 0.05);

  // Label outside (avoiding the overhead motor on top)
  const turn = turnOf(raw);
  const inner = spun(turn, [0, -1]);
  const defSide = Math.abs(inner[0]) > 0.5 ? (inner[0] > 0 ? "right" : "left") : inner[1] > 0 ? "top" : "bottom";
  const side = (raw.side as string) ?? defSide;
  const lift = S * 0.1;
  const off: Record<string, V3> = {
    bottom: [0, -h - lift - (Math.abs(jacket) > 0.02 ? S * 0.07 : 0), 0.06 * S],
    top: [0, h + motorH + lift, 0.06 * S],
    left: [-w - lift - (Math.abs(jacket) > 0.02 ? S * 0.08 : 0), 0, 0.06 * S],
    right: [w + lift + (Math.abs(jacket) > 0.02 ? S * 0.08 : 0), 0, 0.06 * S],
  };
  kit.words(off[side] ?? off.bottom, side);
}

// ------------------------------------------------------------------ the vocabulary

export const compartments: Vocab = {
  name: "Compartments",
  turns: ["exchange"],
  types: {
    compartment: {
      doc: "A named pool or volume whose amount or concentration shows as liquid fill, countable particles, or both. Ports: left, right, top, bottom, in, out, side.",
      fields: { size: f("point", "Width and height, [2.2, 1.8] by default"), level: expr("Liquid fill height, 0 to 1"), count: expr("Number of countable particles inside, 0 to 200"), run: expr("Moves the particles gently. t by default"), dir: one(["right", "up", "left", "down"], "Flow direction in a loop. right by default"), tone: one(TONES, "cold by default"), ...SHADE, side: side("Where its label stands. top by default"), opacity: expr("0 to 1") },
      role: "machine", start: { size: [0.44, 0.36], level: 0.6, count: 12 },
    },
    exchange: {
      doc: "A transfer arrow between two compartments or places whose shaft width follows `rate`. Opposite arrows between the same pair shift apart automatically.",
      sign: "arrow", fields: { ...ENDS, rate: req(expr("Transfer rate. Sets the width of the arrow; a negative value reverses it")), max: expr("Rate at full arrow width. If left out, exchanges in the same group share the largest current rate"), width: expr("Full shaft width in scene units"), moved: expr("How far chevrons travel along the shaft. Leave out for a steady ribbon"), shift: expr("Sideways offset from the straight line. Set automatically for two opposite arrows"), tone: one(TONES, "cold by default"), ...SHADE, side: side("Where its label stands"), opacity: expr("0 to 1") },
      start: { rate: 1, max: 1, width: 0.08 },
    },
    membrane: {
      doc: "A phospholipid bilayer between `from` and `to` with passive channels and active pumps that particles cross. Ports: from, to, out, in.",
      fields: {
        ...ENDS, thickness: expr("Thickness of the bilayer, 0.42 by default"),
        channels: list(obj({ at: expr("Place along the membrane, 0 to 1"), open: expr("Gate opening, 0 closed to 1 open. 1 by default"), flux: expr("Crossing rate; positive moves to the upper/left side, negative the other way"), moved: expr("Cumulative travel of particles, flux * t by default"), tone: one(TONES, "cold by default"), label: f("string", "Short name of the channel") }), "Passive channels"),
        pumps: list(obj({ at: expr("Place along the membrane, 0 to 1"), rate: expr("Pumping rate; 0 stops the pump"), moved: expr("Cumulative pump cycles, rate * t by default"), tone: one(TONES, "accent by default"), outTone: one(TONES, "Colour of particles pumped to the upper/left side"), inTone: one(TONES, "Colour of particles pumped to the lower/right side"), label: f("string", "Short name of the pump") }), "Active pumps"),
        tone: one(TONES, "Colour of the lipid bilayer. muted by default"), side: side("Where its label stands"), opacity: expr("0 to 1"),
      },
      start: { thickness: 0.1, channels: [{ at: 0.35, open: 1, flux: 1 }], pumps: [{ at: 0.72, rate: 1 }] },
    },
    vessel: {
      doc: "A blood or fluid vessel between `from` and `to` whose radius follows a formula and pulses. Ports: from, to, mid.",
      fields: { ...ENDS, via: list(place(), "Points it curves through"), r: expr("Mean inner radius, 0.24 by default. May be a formula"), pulse: expr("Relative wall expansion of a travelling pulse wave, 0 by default"), phase: expr("Position of the pulse peak along the vessel, 0 to 1. t by default"), moved: expr("How far blood or fluid markers travel. t by default"), wall: expr("Relative wall thickness, 0.18 by default"), tone: one(TONES, "hot by default"), ...SHADE, side: side("Where its label stands"), opacity: expr("0 to 1") },
      role: "pipe", start: { r: 0.05, pulse: 0.25 },
    },
    heart: {
      doc: "A four-chambered heart with valves that open by formula. Ports: vc (vena cava), pa (pulmonary artery), pv (pulmonary vein), ao (aorta), in, out.",
      fields: { size: expr("Overall size, 2.6 by default"), ra: expr("Right atrium fill, 0 to 1"), rv: expr("Right ventricle fill, 0 to 1"), la: expr("Left atrium fill, 0 to 1"), lv: expr("Left ventricle fill, 0 to 1"), tricuspid: expr("Tricuspid valve (RA to RV): 0 closed, 1 open"), pulmonary: expr("Pulmonary valve (RV to PA): 0 closed, 1 open"), mitral: expr("Mitral valve (LA to LV): 0 closed, 1 open"), aortic: expr("Aortic valve (LV to aorta): 0 closed, 1 open"), side: side("Where its label stands. bottom by default"), opacity: expr("0 to 1") },
      role: "machine", start: { size: 0.55, ra: 0.6, rv: 0.6, la: 0.6, lv: 0.6, tricuspid: 1, mitral: 1, pulmonary: 0, aortic: 0 },
    },
    reactor: {
      doc: "A stirred tank reactor with an agitator, liquid level and optional thermal jacket. Works in plant loops. Ports: in, out, side, left, right, top, bottom.",
      fields: { size: expr("2 by default"), dir: one(["right", "up", "left", "down"], "Flow direction, right by default; a loop sets it"), level: expr("Liquid fill height, 0 to 1. 0.72 by default"), run: expr("Turns of the stirrer shaft. t by default"), jacket: expr("Thermal jacket: positive warms, negative cools, 0 hides it"), mix: mixField('Share of each species, 0 to 1: { "A": "CA/C0" }. Drawn as dots spread evenly, and 0.3 is 30 % of them. A sum below 1 leaves room for the solvent'), mixTones: MIX_TONES, dots: expr("How many dots a share of 1 has, 90 by default. Give vessels of the same volume the same number, and a reader can count"), tone: one(TONES, "cold by default"), ...SHADE, side: side("Where its label stands"), opacity: expr("0 to 1") },
      role: "machine", start: { size: 0.42, level: 0.7, jacket: 0.6 }, words: "cstr stirred tank mixed",
    },
  },
  // Particles, blood and stirrers move with the clock when nobody says how far they are
  plan: () => (_, raw) => ({
    ...raw,
    ...((raw.type === "reactor" || (raw.type === "compartment" && raw.count !== undefined)) && raw.run === undefined && { run: "t" }),
    ...(raw.type === "vessel" && raw.moved === undefined && { moved: "t" }),
    ...(raw.type === "vessel" && raw.pulse !== undefined && raw.phase === undefined && { phase: "t" }),
  }),
  compile: ({ type, raw, p }, c) => {
    if (type === "reactor" && raw.mix) p.mix = mixOf(raw.mix, c, "mix");
    if (type !== "membrane") return;
    const goes = (list: unknown, by: string) => ((list ?? []) as Props[]).some((q) => q.moved === undefined && q[by] !== undefined);
    if (goes(raw.channels, "flux") || goes(raw.pumps, "rate")) c.deps.add(c.program.t);
  },
  link: (nodes) => {
    // Exchanges of one group share a scale
    const all = nodes.filter((n) => n.type === "exchange" && n.p.max === undefined);
    const own = new Map(all.map((n) => [n, n.deps]));
    for (const n of all) n.deps = [...new Set(all.filter((q) => q.parent === n.parent).flatMap((q) => own.get(q)!))];
  },
  ports: (n) => portsOf(n.type),
  place: (n, port, e) => (port ? compPort(n.type, n.p, n.raw, e, port) : undefined),
  way: (n, e) => (n.type === "vessel" ? pipeOf(n, e) : null),
  draw: (n, kit) => {
    const { type, p, raw, all } = n;
    const { e } = kit;
    const own: CompKit = {
      ...kit, t: e[kit.sim.p.t], most: 0, autoShift: 0, way: type === "vessel" ? pipeOf(n, e) : undefined,
      note: (at, side, text, tone, key) => kit.say(at, side, text, { tone, key }),
    };
    if (type === "exchange") {
      const sibs = kit.scene.nodes.filter((q) => q.type === "exchange" && q.parent === n.parent);
      const head = (v: unknown) => (typeof v === "string" ? v.split(".")[0] : "");
      const trim = (v: unknown) => {
        const to = typeof v === "string" && !v.includes(".") ? all.get(v) : undefined;
        return to ? halfBoxOf(to.type, to.p, e) : null;
      };
      if (p.max === undefined) own.most = Math.max(...sibs.map((q) => Math.abs((q.p.rate as Fn)(e))).filter(Number.isFinite), 0);
      if (head(raw.from) && head(raw.to) && sibs.some((q) => q !== n && head(q.raw.from) === head(raw.to) && head(q.raw.to) === head(raw.from))) own.autoShift = 0.34;
      own.trim = [trim(raw.from), trim(raw.to)];
    }
    drawCompartment(type, p, raw, own);
  },
  legend: (n, name) => (n.type === "exchange" ? [{ src: [String(n.raw.rate)], label: name, or: "Rate", signed: true }] : []),
};
