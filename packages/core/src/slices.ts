/**
 * The part of a slope above a slip surface, cut into upright slices. The slip surface is an arc of a circle
 * or any curve, and the body can turn along the arc. A `stratum` takes the body out of itself by `without`.
 */
import type { Kit } from "./circuit.ts";
import type { Env, Fn } from "./expr.ts";
import { expr, f, obj, one, req, SHADE, TONES } from "./form.ts";
import type * as G from "./geo.ts";
import { painted, rgb, type RGB, type Surface, type Tone } from "./look.ts";
import { clamp, mul, type M4, type V3 } from "./math.ts";
import { evalX, sampled, slabGeo, type Segment } from "./section.ts";
import type { CNode, End, Maker, NodeType } from "./vocab.ts";

export const SLICE_PORTS = ["mid", "base", "slip", "centre", "left", "right"] as const;
/** The most slices of one body */
const MOST = 60;
const EARTH = { light: rgb("#a8844f"), dark: rgb("#8f7148") };

export const slicesType: NodeType = {
  doc: "The part of a slope above a slip surface, cut into upright slices, for the method of slices. Slices count from 1 at the left. Its ports are mid and base of the chosen slice, slip (the middle of the slip surface), centre (of the circle), left and right.",
  fields: {
    top: req(expr("Elevation of the ground, a formula of x. Usually the same as `top` of the stratum")),
    circle: obj({ at: req(f("point", "Centre [x, y]")), r: req(expr("Radius")) }, "The slip surface is the lower arc of this circle. The body lies where the arc is below the ground"),
    bottom: expr("Another slip surface, a formula of x, in place of `circle`. Needs `from` and `to`"),
    from: expr("x of the left end. By default where the circle meets the ground"),
    to: expr("x of the right end. By default where the circle meets the ground"),
    count: expr("Number of slices of equal width, 10 by default, 60 at most"),
    wet: expr("Height of the water above the slip surface, as a share of the soil above it: 0 dry, 1 up to the ground. May be a formula of x"),
    turn: expr("Angle in radians by which the body has turned about the centre of the circle, positive clockwise. It then slides down to the left"),
    chosen: expr("Number of a slice with a strong outline, 0 for none. The ports mid and base belong to it"),
    cuts: expr("Strength of the lines between the slices, 0 to 1, 1 by default"),
    slip: expr("Strength of the line along the slip surface, 0 to 1, 1 by default"),
    gap: expr("Room between the slices, 0 by default"),
    depth: expr("Depth in z in 3d, 2.4 by default. Give it that of the stratum"),
    tone: one(TONES, "Colour of the soil, brown by default"),
    line: one(TONES, "Colour of the slip surface, accent by default"),
    side: one(["center", "left", "right", "top", "bottom"], "Where its label sits, center by default"),
    ...SHADE, opacity: expr("0 to 1"),
  },
  oneOf: [["circle", "bottom"]],
  locals: ["x"],
  words: "slope stability landslide slip surface factor of safety bishop fellenius",
  start: { top: "clamp(0.6*x, -0.15, 0.15)", circle: { at: [-0.12, 0.45], r: 0.62 }, count: 8, depth: 0.3 },
};

type Body = { from: number; to: number; n: number; topAt: (x: number) => number; botAt: (x: number) => number };
/** What its shape is worked out from, without the turn. Not kept when that changes while the run plays */
const shaped = new WeakMap<CNode, { slots: number[]; live: boolean }>();
const num = (g: Fn | undefined, e: Env, d: number) => (g ? g(e) : d);

export function compileSlices(n: CNode, c: Maker): void {
  const { raw } = n;
  if (raw.circle === undefined && raw.bottom === undefined) c.err(c.path, "Slices need a slip surface", 'Give `circle`, such as { "at": [0, 8], "r": 10 }, or `bottom`, a formula of x with `from` and `to`');
  if (raw.circle === undefined && raw.bottom !== undefined) for (const k of ["from", "to"]) if (raw[k] === undefined) c.err(`${c.path}.${k}`, `A slip surface by formula needs \`${k}\``, "Only a circle finds its ends by itself");
  if (raw.turn !== undefined && raw.circle === undefined) c.err(`${c.path}.turn`, "Only a body on a circle can turn", "Give `circle` in place of `bottom`");
  const x = n.scope.slots.get("x");
  const slots = c.slots([raw.top, raw.circle, raw.bottom, raw.from, raw.to, raw.count, raw.wet, raw.gap, raw.depth].filter((v) => v !== undefined)).filter((s) => s !== x);
  shaped.set(n, { slots, live: slots.some(c.active) });
}

/** The ends of the body, its two surfaces and the number of slices. */
export function slicesOf(n: CNode, e: Env): Body {
  const { p } = n;
  const topAt = (x: number) => evalX(n, p.top, e, x);
  const circle = p.circle as { at: Fn[]; r: Fn } | undefined;
  const [cx, cy, r] = circle ? [circle.at[0](e), circle.at[1](e), Math.abs(circle.r(e))] : [0, 0, 0];
  const raw = circle ? (x: number) => cy - Math.sqrt(Math.max(0, r * r - (x - cx) ** 2)) : (x: number) => evalX(n, p.bottom, e, x);
  const count = clamp(Math.round(num(p.count, e, 10)), 1, MOST);
  let [from, to] = [num(p.from, e, NaN), num(p.to, e, NaN)];
  if (circle && !(p.from && p.to)) {
    const [a, b] = meets((x) => topAt(x) - raw(x), cx - r, cx + r);
    if (!p.from) from = a;
    if (!p.to) to = b;
  }
  if (!(to > from)) to = from;
  // Above the ground there is no soil
  return { from, to, n: count, topAt, botAt: (x) => Math.min(raw(x), topAt(x)) };
}

/** The ends of the largest part in which `thick` is above 0. */
function meets(thick: (x: number) => number, lo: number, hi: number): [number, number] {
  const n = 96;
  const at = (i: number) => lo + ((hi - lo) * i) / n;
  let best: [number, number] = [NaN, NaN];
  let most = 0;
  let sum = 0;
  let start = -1;
  const edge = (out: number, into: number) => {
    let [a, b] = [out, into];
    for (let k = 0; k < 40; k++) {
      const m = (a + b) / 2;
      if (thick(m) > 0) b = m;
      else a = m;
    }
    return b;
  };
  for (let i = 0; i <= n + 1; i++) {
    const h = i > n ? 0 : thick(at(i));
    if (h > 0) {
      if (start < 0) start = i;
      sum += h;
    } else if (start >= 0) {
      if (sum > most) {
        most = sum;
        best = [start ? edge(at(start - 1), at(start)) : lo, i > n ? hi : edge(at(i), at(i - 1))];
      }
      start = -1;
      sum = 0;
    }
  }
  return best;
}

const centreOf = (n: CNode, e: Env): [number, number] => {
  const c = n.p.circle as { at: Fn[] } | undefined;
  return c ? [c.at[0](e), c.at[1](e)] : [0, 0];
};
/** The number of the slice with the outline, counted from 0, or -1 */
const chosenOf = (n: CNode, e: Env, count: number): number => {
  const k = Math.round(num(n.p.chosen, e, 0));
  return k < 1 ? -1 : Math.min(k, count) - 1;
};

export function slicePort(n: CNode, port: string, e: Env): End | null {
  const B = slicesOf(n, e);
  const [cx, cy] = centreOf(n, e);
  // In front of the cut face, so that an arrow there can be seen in 3d as well
  const z = num(n.p.depth, e, 2.4) / 2 + 0.05;
  const turn = num(n.p.turn, e, 0);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const moved = (x: number, y: number): V3 => [cx + (x - cx) * c + (y - cy) * s, cy - (x - cx) * s + (y - cy) * c, z];
  const down = (x: number): V3 => {
    const d = Math.max(1e-6, (B.to - B.from) * 1e-4);
    const k = (B.botAt(x + d) - B.botAt(x - d)) / (2 * d);
    const l = Math.hypot(k, 1);
    return [k / l, -1 / l, 0];
  };
  const wide = (B.to - B.from) / B.n;
  const i = chosenOf(n, e, B.n);
  const x = B.from + ((i < 0 ? (B.n - 1) >> 1 : i) + 0.5) * wide;
  const half = (B.from + B.to) / 2;
  switch (port) {
    case "mid": return { at: moved(x, (B.topAt(x) + B.botAt(x)) / 2) };
    case "base": {
      const [a, b] = down(x);
      return { at: moved(x, B.botAt(x)), out: [a * c + b * s, b * c - a * s, 0] };
    }
    case "slip": return { at: [half, B.botAt(half), z], out: down(half) };
    case "centre": return { at: [cx, cy, z] };
    case "left": return { at: [B.from, B.topAt(B.from), z], out: [-1, 0, 0] };
    case "right": return { at: [B.to, B.topAt(B.to), z], out: [1, 0, 0] };
  }
  return null;
}

type Made = { vals: number[]; body: Body; segs: Segment[]; wet: Segment[]; solid?: G.Geo[]; soaked?: G.Geo[]; flat?: G.Geo[]; damp?: G.Geo[] };
type Paper = Kit & { stroke: (pts: number[], alpha: number, w: number, tone: Tone, dash?: boolean, color?: RGB) => void; wordsAt: (at: V3, side: string) => void; stay: (key: string) => object; copy: number };

function shapeOf(n: CNode, e: Env, kit: Paper): Made {
  const held = kit.stay(`${n.id}#${kit.copy}|slices`) as { made?: Made };
  const of = shaped.get(n)!;
  const old = held.made;
  if (old && !of.live && of.slots.every((s, i) => old.vals[i] === e[s])) return old;
  const body = slicesOf(n, e);
  const gap = Math.max(0, num(n.p.gap, e, 0));
  const wide = (body.to - body.from) / body.n;
  const made: Made = { vals: of.slots.map((s) => e[s]), body, segs: [], wet: [] };
  if (wide > 1e-6) for (let i = 0; i < body.n; i++) {
    const x0 = body.from + i * wide;
    const seg = sampled(x0, x0 + wide, 6, (x, out) => {
      out[0] = body.topAt(x);
      out[1] = body.botAt(x);
    });
    const aside = (i - (body.n - 1) / 2) * gap;
    const share = n.p.wet ? seg.xs.map((x) => clamp(evalX(n, n.p.wet, e, x), 0, 1)) : [];
    if (aside) seg.xs = seg.xs.map((x) => x + aside);
    made.segs.push(seg);
    if (share.some((v) => v > 0)) made.wet.push({ xs: seg.xs, bot: seg.bot, top: seg.top.map((t, k) => seg.bot[k] + (t - seg.bot[k]) * share[k]) });
  }
  return (held.made = made);
}

const joined = (segs: Segment[]): Segment[] => {
  const out: Segment = { xs: [], top: [], bot: [] };
  segs.forEach((s, i) => {
    for (const k of ["xs", "top", "bot"] as const) out[k].push(...s[k].slice(i ? 1 : 0));
  });
  return [out];
};

export function drawSlices(n: CNode, e: Env, kit: Paper): void {
  const { p, raw } = n;
  const { theme, flat, alpha } = kit;
  const made = shapeOf(n, e, kit);
  const { body, segs, wet } = made;
  if (!segs.length) return;
  const depth = Math.max(0.02, num(p.depth, e, 2.4));
  const apart = num(p.gap, e, 0) > 0;
  const fill = kit.shade ?? (raw.tone ? theme.tones[raw.tone as Tone] : theme.dark ? EARTH.dark : EARTH.light);
  const blue = theme.tones.cold;
  const [cx, cy] = centreOf(n, e);
  const turn = num(p.turn, e, 0);
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  /** The body, turned clockwise about the centre of the circle */
  const at = (z: number): M4 => mul(kit.m, Float64Array.of(c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, cx - cx * c - cy * s, cy + cx * s - cy * c, z, 1));
  const z = flat > 0.5 ? 0.014 : depth / 2 + 0.014;
  const out = (pts: number[], x: number, y: number) => pts.push(cx + (x - cx) * c + (y - cy) * s, cy - (x - cx) * s + (y - cy) * c, z);
  // One mesh for a body in one piece
  const parts = (all: Segment[], d: number) => (apart || all.length !== segs.length ? all : joined(all)).map((g) => slabGeo(g, d));
  const [solid, drawn] = [alpha * (1 - flat), alpha * flat];
  const paper = (color: RGB): Surface => ({ ...painted, glow: 1, color }) as Surface;
  if (solid > 0) {
    const m = at(0);
    for (const g of (made.solid ??= parts(segs, depth))) kit.put(g, m, solid, 0, { rough: 0.9, metal: 0, glow: 0 }, fill);
    const front = at(depth / 2);
    if (wet.length) for (const g of (made.soaked ??= parts(wet, 0.02))) kit.put(g, front, solid * 0.75, 0, { rough: 0.5, metal: 0, glow: 0 }, blue);
  }
  if (drawn > 0) {
    for (const g of (made.flat ??= parts(segs, 0.004))) kit.put(g, at(0.006), drawn, 0, paper(fill), fill);
    if (wet.length) for (const g of (made.damp ??= parts(wet, 0.004))) kit.put(g, at(0.01), drawn * 0.75, 0, paper(blue), blue);
  }

  const edge = alpha * (flat > 0.5 ? 0.85 : 0.45);
  const cuts = clamp(num(p.cuts, e, 1), 0, 1);
  const slip = clamp(num(p.slip, e, 1), 0, 1);
  const upright = (g: Segment, k: number) => {
    const pts: number[] = [];
    out(pts, g.xs[k], g.bot[k]);
    out(pts, g.xs[k], g.top[k]);
    kit.stroke(pts, alpha * cuts, 1.1, "ink");
  };
  let ground: number[] = [];
  segs.forEach((g, i) => {
    g.xs.forEach((x, k) => out(ground, x, g.top[k]));
    if (apart) {
      kit.stroke(ground, edge, 1.5, "ink");
      ground = [];
      if (cuts > 0.01) upright(g, 0);
    }
    if (cuts > 0.01 && (apart || i < segs.length - 1)) upright(g, g.xs.length - 1);
  });
  if (!apart) kit.stroke(ground, edge, 1.5, "ink");
  // The surface stays where it is when the body moves along it
  if (slip > 0.01) {
    const pts: number[] = [];
    const steps = 60;
    for (let i = 0; i <= steps; i++) {
      const x = body.from + ((body.to - body.from) * i) / steps;
      pts.push(x, body.botAt(x), z + 0.004);
    }
    kit.stroke(pts, alpha * slip, 3, (raw.line as Tone | undefined) ?? "accent");
  }
  const one = segs[chosenOf(n, e, body.n)];
  if (one) {
    const ring: number[] = [];
    one.xs.forEach((x, k) => out(ring, x, one.bot[k]));
    for (let k = one.xs.length - 1; k >= 0; k--) out(ring, one.xs[k], one.top[k]);
    out(ring, one.xs[0], one.bot[0]);
    for (let k = 2; k < ring.length; k += 3) ring[k] += 0.008;
    kit.stroke(ring, alpha, 3.5, "ink");
  }

  const side = (raw.side as string | undefined) ?? "center";
  const x = side === "left" ? body.from : side === "right" ? body.to : (body.from + body.to) / 2;
  const [hi, lo] = [body.topAt(x), body.botAt(x)];
  const words: number[] = [];
  out(words, x, side === "top" ? hi + 0.1 : side === "bottom" ? lo - 0.1 : (hi + lo) / 2);
  kit.wordsAt([words[0], words[1], z + 0.04], side);
}
