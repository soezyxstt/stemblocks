/**
 * Apparatus of a school laboratory. A vessel knows its shape, so a volume of liquid finds its own level:
 * 50 mL stand high in a measuring cylinder and low in a beaker. Drops, flames, plungers and ions follow
 * formulas. The outlines and their arithmetic are in apparatus.ts.
 */
import { rand, type Env, type Fn } from "./expr.ts";
import { bow, frac, heightOf, mixField, MIX_TONES, mixOf, move, nameAt, numOf, pale, penOf, radiusAt, tonesOf, volumeTo, type P2, type Pen } from "./apparatus.ts";
import { ENDS, expr, f, one, place, req, SHADE, side, text, TONES, type Fields } from "./form.ts";
import * as G from "./geo.ts";
import { materials, painted, rgb, type RGB, type Tone } from "./look.ts";
import { along, clamp, cross, len, mix as blend, mul, scaled, sub, unit, type V3 } from "./math.ts";
import { v3 } from "./place.ts";
import type { Text } from "./types.ts";
import type { CNode, Draw, End, Vocab, Words } from "./vocab.ts";

// ------------------------------------------------------------------ vessels

type Shape = { /** The inner outline, 1 high */ of: P2[]; /** The height of the highest mark */ full: number; /** Lowest and highest line of the scale */ marks: [number, number]; foot?: number; spout?: boolean };
const KINDS = ["beaker", "conical", "round", "volumetric", "cylinder", "tube", "dish"] as const;
type Kind = (typeof KINDS)[number];
const neck = (r: number, w: number, h: number): P2[] => [...bow(0, r, r, r, 0, Math.PI - Math.asin(w / r), 14), [w, h * 0.985], [w * 1.12, h]];
export const SHAPES: Record<Kind, Shape> = {
  beaker: { of: [[0, 0], [0.34, 0], [0.37, 0.03], [0.37, 0.97], [0.395, 1]], full: 0.8, marks: [0.16, 0.8], spout: true },
  conical: { of: [[0, 0], [0.38, 0], [0.4, 0.03], [0.125, 0.76], [0.125, 0.97], [0.145, 1]], full: 0.56, marks: [0.14, 0.56] },
  round: { of: neck(0.36, 0.1, 1), full: 0.52, marks: [0.52, 0.52] },
  volumetric: { of: [[0, 0], [0.14, 0], ...bow(0, 0.24, 0.24, 0.24, 0.65, Math.PI - 0.2, 12), [0.047, 0.55], [0.047, 0.985], [0.06, 1]], full: 0.74, marks: [0.74, 0.74] },
  cylinder: { of: [[0, 0], [0.105, 0], [0.11, 0.01], [0.11, 0.98], [0.125, 1]], full: 0.88, marks: [0.088, 0.88], foot: 0.2, spout: true },
  tube: { of: [...bow(0, 0.08, 0.08, 0.08, 0, Math.PI / 2, 7), [0.08, 0.98], [0.092, 1]], full: 0.8, marks: [0.8, 0.8] },
  dish: { of: [[0, 0], [0.3, 0], ...bow(0, 0.62, 0.95, 0.62, 0.42, 1.28, 8)], full: 0.36, marks: [0.36, 0.36] },
};
const HOLDS = Object.fromEntries(KINDS.map((k) => [k, volumeTo(SHAPES[k].of, SHAPES[k].full)])) as Record<Kind, number>;
/** How high the liquid stands, as a share of the height of the vessel. */
export const levelOf = (kind: Kind, share: number): number => heightOf(SHAPES[kind].of, share * HOLDS[kind]);
const kindOf = (n: CNode) => (n.raw.kind as Kind | undefined) ?? "beaker";
/** The height of a vessel. Without `size` all vessels of a document share one scale, so that equal volumes look equal. */
function heightNow(n: CNode, e: Env): number {
  const num = numOf(e);
  if (n.p.size) return num(n.p.size, 2);
  const tall = (q: CNode) => Math.cbrt(Math.max(1e-9, num(q.p.capacity, 100)) / HOLDS[kindOf(q)]);
  const most = Math.max(...((n.p.mates as CNode[] | undefined) ?? [n]).map(tall));
  return (2.4 * tall(n)) / most;
}
/** The outline in units of the scene, standing on y = -h/2. Kept until the height changes. */
function outline(n: CNode, H: number): P2[] {
  const old = n.p.shape as { H: number; of: P2[] } | undefined;
  if (old?.H === H) return old.of;
  const of = SHAPES[kindOf(n)].of.map(([r, y]): P2 => [r * H, (y - 0.5) * H]);
  n.p.shape = { H, of };
  return of;
}
const surfaceOf = (n: CNode, e: Env, H: number) => {
  const num = numOf(e);
  const full = Math.max(1e-9, num(n.p.capacity, 100));
  return (levelOf(kindOf(n), Math.max(0, num(n.p.volume, 0.6 * full)) / full) - 0.5) * H;
};

const GLASS: RGB = [0.8, 0.88, 0.9];
/** Glass: a clear wall with rims that catch the eye in the round, and an outline in the flat view. */
function glassy(pen: Pen, of: P2[], thick: number, x = 0, w = 2.25) {
  const { theme } = pen;
  const mouth = of.at(-1)!;
  const page: RGB = theme.dark ? [0.075, 0.08, 0.085] : [0.965, 0.975, 0.98];
  pen.body(of, { fill: page, thick, x, w, look: { material: "glass", color: theme.dark ? GLASS : [0.62, 0.72, 0.76], alpha: 0.2, see: true } });
  if (pen.solid > 0.004) for (const [r, y] of [mouth, of.find((q) => q[0] > mouth[0] * 0.5) ?? of[1]]) hoop(pen, x, y, r + thick / 2, thick * 0.8);
}
function hoop(pen: Pen, x: number, y: number, r: number, w: number) {
  const n = pen.sides(20, 48);
  const pts = Array.from({ length: n }, (_, k): V3 => [Math.sin((k / n) * Math.PI * 2) * r, 0, Math.cos((k / n) * Math.PI * 2) * r]);
  pen.put(G.shape(`hoop${n},${r.toFixed(4)},${w.toFixed(4)}`, () => G.wire(pts, pen.sides(4, 8), w / 2, true)), move(x, y), { material: "glass", color: pen.theme.dark ? GLASS : [0.45, 0.56, 0.6], alpha: 0.75, see: true });
}
/** A number that is easy to read on a scale: 1, 2 or 5 times a power of ten. */
export function roundStep(span: number, most: number): number {
  const p = 10 ** Math.floor(Math.log10(span / most));
  return ([1, 2, 5, 10].find((q) => span / (q * p) <= most + 1e-9) ?? 10) * p;
}
/** Only so many numbers that each has room: every one, or every second, fifth, tenth. */
const thinned = (kit: Draw, gap: number, lies = false): number => {
  const row = kit.width * (kit.small ? 17 / 360 : 20 / 720) * (lies ? 2.4 : 1.15);
  return [1, 2, 5, 10, 20].find((q) => q * gap >= row) ?? 1e9;
};
type Hand = { n: CNode; kit: Draw; pen: Pen; e: Env; num: ReturnType<typeof numOf>; run: number; liquid: RGB; tone: Tone; name: (box: [number, number, number, number], d: string) => void };

function drawGlass(h: Hand) {
  const { n, pen, num, e, kit, run } = h;
  const H = pen.S;
  const kind = kindOf(n);
  const shape = SHAPES[kind];
  const of = outline(n, H);
  const thick = H * 0.013;
  const full = Math.max(1e-9, num(n.p.capacity, 100));
  const volume = Math.max(0, num(n.p.volume, 0.6 * full));
  const y = surfaceOf(n, e, H);
  glassy(pen, of, thick);
  if (volume > full * 1e-4) pen.pool(of, y, h.liquid, kit.home(), { tone: h.tone, gap: H * 0.006, alpha: 0.6 });
  if (shape.foot) {
    const r = shape.foot * H;
    pen.line([[-r, -H / 2], [r, -H / 2]], 4);
    pen.rod([0, -H / 2 - H * 0.03, 0], [0, -H / 2 - H * 0.008, 0], r, { material: "glass", color: pen.theme.dark ? GLASS : [0.5, 0.6, 0.64], alpha: 0.6, see: true });
  }
  if (shape.spout) {
    const [r, t] = of.at(-1)!;
    pen.line([[-r, t], [-r - H * 0.025, t + H * 0.006]], 2.25);
  }
  // The scale: its lines are where these volumes really stand
  if (n.raw.marks !== false) {
    const step = num(n.p.step, roundStep(full, kind === "cylinder" ? 10 : 5));
    const [a, b] = shape.marks;
    const only = a === b;
    const count = only ? 1 : Math.min(60, Math.floor(full / step + 1e-6));
    const every = count <= 6 ? 1 : 5;
    const skip = n.raw.numbers && !only ? thinned(kit, ((levelOf(kind, 1) - levelOf(kind, 1 - Math.min(1, (every * step) / full))) * H)) : 1;
    for (let k = 1; k <= count; k++) {
      const v = only ? full : k * step;
      const share = levelOf(kind, v / full);
      const yy = (share - 0.5) * H;
      if (!only && share < a * 0.5) continue;
      const r = radiusAt(of, yy);
      const big = only || k % every === 0;
      const w = r * (only ? 2 : big ? 0.62 : 0.4);
      pen.line([[r - w, yy], [r, yy]], big ? 1.75 : 1.25, "ink", 0.75, 0.056);
      if (pen.solid > 0.004) {
        // On the glass, around the front
        const [from, to] = only ? [-1.4, 1.4] : [0.15, big ? 0.95 : 0.62];
        const pts = Array.from({ length: 9 }, (_, i): number[] => {
          const q = from + ((to - from) * i) / 8;
          return [Math.sin(q) * (r + thick * 1.8), yy, Math.cos(q) * (r + thick * 1.8)];
        });
        kit.line(pts.flat(), pen.solid * 0.7, big ? 1.75 : 1.25, "ink");
      }
      if (n.raw.numbers && big && !only && (k / every) % skip === 0) kit.say([r + H * 0.03, yy, thick], "right", String(+(v).toPrecision(6)), { tone: "muted", key: `m${k}` });
    }
  }
  const at = (u: number, v: number, w: number): V3 | null => {
    const yy = blend(-H / 2 + H * 0.03, y - H * 0.02, v);
    const r = radiusAt(of, yy) - H * 0.03;
    return r > 0 ? [(u * 2 - 1) * r, yy, (w - 0.3) * r] : null;
  };
  pen.dots(n.p.mix, 50, H * 0.014, (u, v, w, k) => at(frac(u + 0.01 * Math.sin(run + k)), frac(v + 0.01 * Math.cos(run * 0.8 + k * 2)), w), e);
  const gas = clamp(num(n.p.bubbles, 0), 0, 1);
  if (gas > 0) for (let k = 0; k < 40 * gas; k++) {
    const q = frac(run * (0.5 + 0.3 * rand(k, 3)) + rand(k, 1));
    const yy = blend(-H / 2 + H * 0.02, y, q);
    const r = Math.max(0, radiusAt(of, yy) - H * 0.03);
    pen.bead((rand(k, 2) * 2 - 1) * r, yy, r * (rand(k, 5) - 0.3), H * (0.008 + 0.01 * q) * clamp(Math.min(q, 1 - q) * 12, 0, 1), pen.theme.dark ? [0.7, 0.76, 0.8] : [1, 1, 1]);
  }
  const wide = Math.max(...of.map((q) => q[0]));
  h.name([-wide, -H / 2, wide, H / 2], "bottom");
}

// ------------------------------------------------------------------ things that let drops fall

const BURETTE = { r: 0.032, tip: 0.012, top: 0.5, zero: 0.44, last: -0.3, tap: -0.36, end: -0.5 };
const PIPETTE: P2[] = [[0.004, -0.5], [0.007, -0.45], [0.018, -0.4], [0.018, -0.13], ...bow(0, 0, 0.062, 0.125, 0.35, Math.PI - 0.35, 10), [0.018, 0.13], [0.018, 0.5]];
const PIPETTE_FULL = 0.32;
const pipetteHolds = volumeTo(PIPETTE, PIPETTE_FULL);
/** Where the drops land, seen from this node. */
const reachOf = (h: Hand, y0: number) => (h.n.p.to ? Math.max(0, y0 - (h.n.p.to as Fn[])[1](h.e)) : h.pen.S * 0.22);
function drops(h: Hand, y0: number, rate: number) {
  if (!(rate > 0)) return;
  const { pen, run } = h;
  const far = reachOf(h, y0);
  const r = pen.S * 0.009;
  if (rate >= 0.999) {
    // Fully open: a thread and no drops
    pen.line([[0, y0], [0, y0 - far]], 3, h.tone, 0.9, 0.05);
    pen.rod([0, y0, 0], [0, y0 - far, 0], r * 0.5, { material: "water", color: pale(pen.theme.tones[h.tone], pen.theme.dark, 0.2), alpha: 0.8 });
    return;
  }
  const c = pale(pen.theme.tones[h.tone], pen.theme.dark, 0.12);
  const s = frac(run);
  // One hangs and grows while the one before it falls, faster and faster
  pen.bead(0, y0 - r * Math.min(1, s * 1.4), 0, r * Math.cbrt(Math.min(1, s * 1.4)), c);
  const fall = s * 1.6;
  if (fall < 1) pen.bead(0, y0 - r - (far - r) * fall * fall, 0, r, c);
}
function drawBurette(h: Hand) {
  const { n, pen, num, kit } = h;
  const H = pen.S;
  const q = (x: number) => x * H;
  const r = q(BURETTE.r);
  const tube: P2[] = [[r * 0.35, q(-0.335)], [r, q(-0.31)], [r, q(BURETTE.top)]];
  const full = Math.max(1e-9, num(n.p.capacity, 50));
  const used = clamp(num(n.p.used, 0), 0, full);
  const y = q(blend(BURETTE.zero, BURETTE.last, used / full));
  if (n.raw.stand) {
    const x = q(0.2);
    const iron = { material: "iron" as const };
    pen.line([[x, q(-0.86)], [x, q(0.52)]], 4, "muted", 1, 0.004);
    pen.line([[q(-0.14), q(-0.86)], [x + q(0.06), q(-0.86)]], 6, "muted", 1, 0.004);
    pen.rod([x, q(-0.85), 0], [x, q(0.52), 0], q(0.011), { color: pen.metal });
    pen.box([q(0.05), q(-0.865), 0], [q(0.42), q(0.022), q(0.26)], iron);
    for (const c of [0.24, -0.16]) {
      pen.line([[0, q(c)], [x, q(c)]], 3, "muted", 1, 0.004);
      pen.rod([r * 1.1, q(c), 0], [x, q(c), 0], q(0.009), iron);
      pen.rod([0, q(c - 0.012), 0], [0, q(c + 0.012), 0], r * 1.7, iron);
    }
  }
  glassy(pen, tube, q(0.005));
  pen.pool(tube, y, h.liquid, kit.home(), { tone: h.tone, gap: q(0.002), alpha: 0.75 });
  // The tip under the tap is always full
  const c = h.liquid;
  pen.line([[-q(0.008), q(-0.39)], [-q(0.004), q(BURETTE.end)], [q(0.004), q(BURETTE.end)], [q(0.008), q(-0.39)]], 1.75);
  pen.slab(0, q(-0.36), r * 0.5, q(0.05), c);
  pen.put(G.cone(pen.sides(8, 16)), along([0, q(-0.36), 0], [0, -1, 0], 1, [r * 1.1, q(0.17), r * 1.1]), { material: "glass", color: GLASS, alpha: 0.5, see: true });
  const open = clamp(num(n.p.open, 0), 0, 1);
  const a = (1 - open) * (Math.PI / 2);
  const lever = q(0.05);
  pen.spot(0, q(BURETTE.tap), r * 0.95, pen.theme.tones.ink, 1, 0.052);
  pen.line([[-Math.sin(a) * lever, q(BURETTE.tap) - Math.cos(a) * lever], [Math.sin(a) * lever, q(BURETTE.tap) + Math.cos(a) * lever]], 4.5, "ink", 1, 0.055);
  pen.rod([0, q(BURETTE.tap), -r * 1.5], [0, q(BURETTE.tap), r * 1.9], r * 0.75, { material: "white" });
  pen.box([0, q(BURETTE.tap), r * 2], [q(0.02), lever * 2, q(0.012)], { material: "rubber", color: pen.theme.tones.velocity }, Float64Array.of(Math.cos(a), -Math.sin(a), 0, 0, Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
  const step = num(n.p.step, roundStep(full, 50));
  const count = Math.min(120, Math.round(full / step));
  const every = count >= 25 ? 10 : 5;
  const skip = thinned(kit, (q(BURETTE.zero - BURETTE.last) * every * step) / full);
  if (n.raw.marks !== false) for (let k = 0; k <= count; k++) {
    const yy = q(blend(BURETTE.zero, BURETTE.last, (k * step) / full));
    const big = k % every === 0;
    const w = big ? 1.5 : k % 5 === 0 ? 1.1 : 0.7;
    pen.line([[r * (1 - w), yy], [r, yy]], big ? 1.5 : 1, "ink", big ? 0.9 : 0.55, 0.056);
    if (pen.solid > 0.004) kit.line([r * 0.2, yy, r * 1.15, r * (0.2 + 0.6 * Math.min(1, w)), yy, r * 0.95], pen.solid * 0.7, 1, "ink");
    if (big && n.raw.numbers !== false && (k / every) % skip === 0) kit.say([-r * 1.8, yy, 0], "left", String(+(k * step).toPrecision(6)), { tone: "muted", key: `m${k}` });
  }
  drops(h, q(BURETTE.end), open);
  h.name([-r * 2.5, q(-0.5), r * 2.5, q(0.5)], "right");
}
function drawPipette(h: Hand) {
  const { n, pen, num, kit } = h;
  const H = pen.S;
  const of = keep(kit.stay(`${n.id}|p`), H, () => PIPETTE.map(([r, y]): P2 => [r * H, y * H]));
  const full = Math.max(1e-9, num(n.p.capacity, 25));
  const share = clamp(num(n.p.volume, full) / full, 0, 1.1);
  glassy(pen, of, H * 0.004, 0, 1.75);
  if (share > 1e-4) pen.pool(of, heightOf(PIPETTE, share * pipetteHolds) * H, h.liquid, kit.home(), { tone: h.tone, gap: H * 0.0012, alpha: 0.75 });
  if (n.raw.marks !== false) {
    pen.line([[-0.025 * H, PIPETTE_FULL * H], [0.025 * H, PIPETTE_FULL * H]], 2.25, "accent", 1, 0.056);
    hoop(pen, 0, PIPETTE_FULL * H, 0.024 * H, 0.005 * H);
  }
  if (n.raw.bulb !== false) {
    pen.spot(0, 0.56 * H, 0.05 * H, pen.theme.tones.accent, 1, 0.03);
    pen.slab(0, 0.505 * H, 0.032 * H, 0.05 * H, pen.theme.tones.accent, 1, 0.03);
    if (pen.solid > 0.004) {
      kit.put(G.ball(pen.sides(14, 28)), mul(kit.m, scaled(move(0, 0.56 * H), 0.1 * H, 0.12 * H, 0.1 * H)), pen.solid, 0, materials.rubber, pen.theme.tones.accent);
      pen.rod([0, 0.48 * H, 0], [0, 0.53 * H, 0], 0.017 * H, { material: "rubber", color: pen.theme.tones.accent });
    }
  }
  drops(h, -0.5 * H, clamp(num(n.p.open, 0), 0, 1));
  h.name([-0.05 * H, -0.5 * H, 0.05 * H, 0.6 * H], "right");
}
function keep(home: object, H: number, make: () => P2[]): P2[] {
  const all = home as { H?: number; of?: P2[] };
  if (all.H !== H || !all.of) [all.H, all.of] = [H, make()];
  return all.of;
}

// ------------------------------------------------------------------ heat, weight, gas

const YELLOW = rgb("#ffb52b");
const BLUE = rgb("#3f8cff");
function drawBurner(h: Hand) {
  const { n, pen, num, kit, run } = h;
  const S = pen.S;
  const { theme } = pen;
  const top = 0.12 * S;
  const steel = { color: pen.metal };
  pen.slab(0, -0.46 * S, 0.44 * S, 0.07 * S, pale(theme.tones.ink, theme.dark, 0.45));
  pen.line([[-0.22 * S, -0.5 * S], [0.22 * S, -0.5 * S], [0.22 * S, -0.43 * S], [0.06 * S, -0.41 * S], [0.06 * S, top], [-0.06 * S, top], [-0.06 * S, -0.41 * S], [-0.22 * S, -0.43 * S], [-0.22 * S, -0.5 * S]]);
  pen.line([[-0.06 * S, -0.34 * S], [-0.36 * S, -0.34 * S]], 5, "accent", 1, 0.01);
  pen.rod([0, -0.5 * S, 0], [0, -0.43 * S, 0], 0.22 * S, { material: "iron" });
  pen.rod([0, -0.43 * S, 0], [0, top, 0], 0.055 * S, steel);
  pen.rod([-0.36 * S, -0.34 * S, 0], [0, -0.34 * S, 0], 0.026 * S, { material: "copper", color: theme.tones.accent });
  pen.rod([0, -0.26 * S, 0], [0, -0.14 * S, 0], 0.075 * S, { material: "brass" });
  const air = clamp(num(n.p.air, 1), 0, 1);
  // The hole for the air: a ring opens and shuts it
  pen.slab(0, -0.2 * S, 0.06 * S, 0.07 * S, theme.tones.ink, air, 0.02);
  if (pen.solid > 0.004) pen.rod([0, -0.2 * S, 0.07 * S], [0, -0.2 * S, 0.08 * S], 0.03 * S * air, { material: "graphite" });
  const flame = clamp(num(n.p.flame, 1), 0, 1.5);
  if (flame > 0.01) {
    // With air the flame is blue and has a pale cone in it. Without air it is yellow, soft and taller
    const L = (0.55 + 0.25 * (1 - air)) * S * flame;
    const w = (0.085 + 0.04 * (1 - air)) * S * Math.min(1, 0.4 + flame);
    const wave = (1 - air * 0.75) * 0.05 * S;
    const outer = YELLOW.map((v, i) => blend(v, BLUE[i], air)) as RGB;
    const one = (k: number, c: RGB, a: number, z: number) => {
      const m = 12;
      const pts = (kit.stay(`${n.id}#${kit.copy}flame${k}`) as { p?: Float32Array });
      const seg = pen.solid > 0.004 && pen.drawn <= 0.004 ? 14 : 1;
      if (pts.p?.length !== (m + 1) * (seg + 1) * 3) pts.p = new Float32Array((m + 1) * (seg + 1) * 3);
      for (let j = 0, q = 0; j <= m; j++) {
        const s = j / m;
        const r = w * k * Math.sin(Math.PI * Math.min(1, 0.22 + 0.78 * s)) * (1 - 0.2 * s) * 1.2;
        const x = wave * s * s * Math.sin(run * 9 - s * 4) * k;
        for (let i = 0; i <= seg; i++) {
          const b = (i / seg) * Math.PI * 2;
          pts.p[q++] = seg === 1 ? x + (i ? r : -r) : x + Math.sin(b) * r;
          pts.p[q++] = top + s * L * k;
          pts.p[q++] = seg === 1 ? 0 : Math.cos(b) * r;
        }
      }
      const g = G.sheet(pts.p, seg, m);
      if (seg === 1) for (let i = 0; i < g.n.length; i++) g.n[i] = i % 3 === 2 ? 1 : 0;
      g.home = pts;
      kit.put(g, mul(kit.m, move(0, 0, z * S)), kit.alpha * a, 0, { ...painted, glow: 1 }, c, true);
    };
    one(1, outer, blend(0.55, 0.85, pen.flat), 0.01);
    one(0.5, pale(outer, false, 0.55), 0.9, 0.02);
  }
  h.name([-0.22 * S, -0.5 * S, 0.22 * S, top], "right");
}
function drawBalance(h: Hand) {
  const { n, pen, num, kit } = h;
  const S = pen.S;
  const { theme } = pen;
  const { ink } = theme.tones;
  if (n.raw.kind === "beam") {
    const a = clamp(num(n.p.tilt, 0), -0.35, 0.35);
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const top = 0.42 * S;
    const brass = { material: "brass" as const };
    pen.line([[0, -0.5 * S], [0, top]], 4);
    pen.line([[-0.24 * S, -0.5 * S], [0.24 * S, -0.5 * S]], 6);
    pen.rod([0, -0.5 * S, 0], [0, top, 0], 0.022 * S, brass);
    pen.rod([0, -0.52 * S, 0], [0, -0.47 * S, 0], 0.22 * S, { material: "wood" });
    const arm = 0.5 * S;
    pen.line([[-arm * c, top + arm * s], [arm * c, top - arm * s]], 4.5, "ink", 1, 0.052);
    pen.rod([-arm * c, top + arm * s, 0], [arm * c, top - arm * s, 0], 0.018 * S, brass);
    pen.line([[0, top], [-s * 0.3 * S, top - c * 0.3 * S]], 2.25, "accent", 1, 0.054);
    pen.rod([0, top, 0.03 * S], [-s * 0.3 * S, top - c * 0.3 * S, 0.03 * S], 0.007 * S, { material: "copper", color: theme.tones.accent });
    pen.spot(0, top, 0.03 * S, ink, 1, 0.056);
    for (const q of [-1, 1]) {
      const [x, y] = [q * arm * c, top - q * arm * s];
      const low = y - 0.42 * S;
      for (const w of [-1, 1]) {
        pen.line([[x, y], [x + w * 0.17 * S, low]], 1.5);
        pen.rod([x, y, 0], [x + w * 0.17 * S, low, 0], 0.005 * S, brass);
      }
      pen.line([[x - 0.2 * S, low], [x + 0.2 * S, low]], 4);
      pen.rod([x, low - 0.01 * S, 0], [x, low + 0.006 * S, 0], 0.19 * S, brass);
    }
    return h.name([-0.6 * S, -0.5 * S, 0.6 * S, top], "bottom");
  }
  const [w, b] = [0.5 * S, -0.3 * S];
  const front: P2[] = [[-w, b], [w, b], [w * 0.92, b + 0.24 * S], [-w * 0.92, b + 0.24 * S]];
  pen.area(front, pale(ink, theme.dark, 0.78));
  pen.line([...front, front[0]]);
  pen.slab(0, b + 0.11 * S, 0.62 * S, 0.15 * S, theme.dark ? [0.02, 0.03, 0.03] : [0.78, 0.86, 0.8], 1, 0.02);
  pen.line([[0, b + 0.24 * S], [0, b + 0.3 * S]], 6);
  pen.line([[-0.36 * S, b + 0.31 * S], [0.36 * S, b + 0.31 * S]], 5);
  pen.box([0, b + 0.12 * S, 0], [2 * w, 0.24 * S, 0.8 * S], { material: "white" });
  pen.box([0, b + 0.11 * S, 0.4 * S], [0.62 * S, 0.15 * S, 0.012 * S], { material: "white", color: [0.62, 0.74, 0.66] });
  pen.rod([0, b + 0.24 * S, 0], [0, b + 0.3 * S, 0], 0.06 * S, { color: pen.metal });
  pen.rod([0, b + 0.3 * S, 0], [0, b + 0.32 * S, 0], 0.34 * S, { color: pen.metal });
  if (n.p.reading) kit.say([0, b + 0.11 * S, 0.42 * S], "center", n.p.reading as Words, { tone: "ink", key: "r" });
  h.name([-w, b, w, b + 0.32 * S], "bottom");
}
function drawLiebig(h: Hand) {
  const { n, pen, num, e, kit, run } = h;
  const [a, b] = [v3(n.p.from as Fn[], e), v3(n.p.to as Fn[], e)];
  const d = sub(b, a);
  const L = len(d);
  if (!(L > 1e-6)) return;
  const r = num(n.p.r, L * 0.022);
  const x = unit(d);
  // y is the upper side, whatever way it slopes
  let y = unit(cross([0, 0, 1], x));
  if (y[1] < 0) y = [-y[0], -y[1], -y[2]];
  const at = (s: number, up: number): V3 => a.map((v, i) => v + x[i] * s * L + y[i] * up) as V3;
  const to2 = (s: number, up: number): P2 => at(s, up).slice(0, 2) as P2;
  const { theme } = pen;
  const water = pale(theme.tones.cold, theme.dark, 0.5);
  const [s0, s1, R] = [0.18, 0.82, r * 3];
  const quad = (p: number, q: number, w: number) => [to2(p, -w), to2(q, -w), to2(q, w), to2(p, w)];
  pen.area(quad(s0, s1, R), water, 1, 0.004);
  pen.area(quad(0, 1, r), theme.dark ? [0.075, 0.08, 0.085] : [0.965, 0.975, 0.98], 1, 0.012);
  const j = quad(s0, s1, R);
  pen.line([...j, j[0]]);
  for (const w of [-1, 1]) pen.line([to2(0, w * r), to2(1, w * r)], 2);
  const glass = { material: "glass" as const, color: theme.dark ? GLASS : [0.5, 0.62, 0.66] as RGB, see: true };
  pen.rod(at(0, 0), at(1, 0), r * 1.05, { ...glass, alpha: 0.4 });
  pen.rod(at(s0, 0), at(s1, 0), R * 0.96, { material: "water", color: water, alpha: 0.4, see: true });
  pen.rod(at(s0, 0), at(s1, 0), R * 1.04, { ...glass, alpha: 0.16 });
  for (const s of [s0, s1]) pen.put(G.rod(pen.sides(18, 36)), along(at(s, 0), x, 1, [R * 2.15, r * 0.7, R * 2.15]), { ...glass, alpha: 0.7 });
  for (const [s, w, tone] of [[s1 - 0.07, -1, "cold"], [s0 + 0.07, 1, "cold"]] as const) {
    pen.line([to2(s, w * R), to2(s, w * R * 1.8)], 5, tone, 1, 0.01);
    pen.rod(at(s, w * R), at(s, w * R * 1.8), r * 0.7, { ...glass, alpha: 0.6 });
  }
  // Cooling water runs against the vapour, so the last bit of vapour meets the coldest water
  const cold = theme.tones.cold;
  for (let k = 0; k < 10; k++) for (const w of [-1, 1]) {
    const q = frac(k / 10 + run * 0.12);
    const p = at(blend(s1 - 0.03, s0 + 0.03, q), w * R * 0.68);
    pen.bead(p[0], p[1], p[2] + R * 0.2, r * 0.26 * clamp(Math.min(q, 1 - q) * 12, 0, 1), cold);
  }
  const gas = clamp(num(n.p.vapour, 1), 0, 1);
  const hot = theme.tones.hot;
  for (let k = 0; k < 26; k++) {
    const q = frac(k / 26 + run * 0.18);
    // Dots of vapour turn into drops on the lower wall
    const wet = q > 0.25 + 0.5 * rand(k, 2);
    const p = at(q, wet ? -r * 0.72 : (rand(k, 3) - 0.5) * 1.3 * r);
    const edge = clamp(Math.min(q, 1 - q) * 14, 0, 1);
    if (rand(k, 4) < gas) pen.bead(p[0], p[1], p[2], r * (wet ? 0.34 : 0.2) * edge, wet ? h.liquid : hot);
  }
  const m = at(0.5, -R * 1.5);
  const said = n.raw.side as string | undefined;
  kit.words(said === "top" ? at(0.5, R * 1.6) : m, said ?? "bottom");
}
const SYRINGE = { from: -0.42, to: 0.38, r: 0.12 };
function drawSyringe(h: Hand) {
  const { n, pen, num, e, kit, run } = h;
  const S = pen.S;
  const r = SYRINGE.r * S;
  const [x0, x1] = [SYRINGE.from * S, SYRINGE.to * S];
  const full = Math.max(1e-9, num(n.p.capacity, 100));
  const share = clamp(num(n.p.volume, full * 0.5) / full, 0, 1);
  const x = blend(x0, x1 - 0.06 * S, share);
  const { theme } = pen;
  const page: RGB = theme.dark ? [0.075, 0.08, 0.085] : [0.965, 0.975, 0.98];
  const gas = kit.shade ?? pale(theme.tones[h.tone], theme.dark, 0.72);
  pen.slab((x0 + x1) / 2, 0, x1 - x0, 2 * r, page, 1, 0.002);
  if (x - x0 > 1e-4) {
    pen.slab((x0 + x) / 2, 0, x - x0, 2 * r * 0.97, gas, 1, 0.006);
    pen.rod([x0, 0, 0], [x, 0, 0], r * 0.96, { material: "water", color: gas, alpha: 0.35, see: true });
  }
  pen.line([[x1, r], [x0, r], [x0, 0.02 * S], [x0 - 0.1 * S, 0.02 * S]]);
  pen.line([[x1, -r], [x0, -r], [x0, -0.02 * S], [x0 - 0.1 * S, -0.02 * S]]);
  const glass = { material: "glass" as const, color: theme.dark ? GLASS : [0.5, 0.62, 0.66] as RGB, see: true };
  pen.rod([x0, 0, 0], [x1, 0, 0], r * 1.05, { ...glass, alpha: 0.22 });
  pen.rod([x0 - 0.1 * S, 0, 0], [x0, 0, 0], 0.022 * S, { ...glass, alpha: 0.6 });
  // The plunger, its rod and the plate for the thumb
  const end = x + (x1 - x0) * 1.02;
  const plate = pale(theme.tones.ink, theme.dark, 0.5);
  pen.slab(x + 0.03 * S, 0, 0.06 * S, 2 * r * 0.97, plate, 1, 0.02);
  pen.line([[x, -r], [x, r]], 3, "ink", 1, 0.054);
  pen.slab((x + end) / 2 + 0.03 * S, 0, end - x - 0.06 * S, r * 0.5, pale(theme.tones.ink, theme.dark, 0.75), 1, 0.018);
  for (const w of [-1, 1]) pen.line([[x + 0.06 * S, w * r * 0.25], [end, w * r * 0.25]], 1.5);
  pen.line([[end, -r * 0.9], [end, r * 0.9]], 5);
  pen.rod([x, 0, 0], [x + 0.06 * S, 0, 0], r * 0.97, { material: "graphite" });
  pen.rod([x + 0.06 * S, 0, 0], [end, 0, 0], r * 0.3, { material: "white" });
  pen.rod([end, 0, 0], [end + 0.02 * S, 0, 0], r * 0.9, { material: "white" });
  if (n.raw.marks !== false) {
    const step = num(n.p.step, roundStep(full, 10));
    const count = Math.min(50, Math.round(full / step));
    const skip = thinned(kit, ((x1 - 0.06 * S - x0) * 5 * step) / full, true);
    for (let k = 0; k <= count; k++) {
      const xx = blend(x0, x1 - 0.06 * S, (k * step) / full);
      const big = k % 5 === 0;
      pen.line([[xx, r], [xx, r * (big ? 0.35 : 0.65)]], big ? 1.75 : 1.25, "ink", 0.8, 0.056);
      if (pen.solid > 0.004) kit.line([xx, r * 0.95, r * 0.5, xx, r * (big ? 0.2 : 0.55), r * 1.03], pen.solid * 0.8, 1.25, "ink");
      if (n.raw.numbers !== false && big && (k / 5) % skip === 0) kit.say([xx, r * 1.25, 0], "top", String(+(k * step).toPrecision(6)), { tone: "muted", key: `m${k}` });
    }
  }
  // The number of molecules stays while the volume changes, so they crowd or thin out
  const swarm = (u: number, v: number, w: number, k: number): V3 | null => {
    const wide = x - x0 - 0.03 * S;
    if (!(wide > 0)) return null;
    // They fly to and fro between the walls
    const go = (q: number, s: number) => Math.abs(((q + run * s) % 2) - 1);
    return [x0 + 0.015 * S + wide * go(u * 2, 0.35 + 0.4 * rand(k, 21)), (go(v * 2, 0.5 + 0.5 * rand(k, 22)) * 2 - 1) * r * 0.85, (w * 2 - 1) * r * 0.45];
  };
  if (n.p.mix) pen.dots(n.p.mix, 40, 0.013 * S, swarm, e);
  else {
    const count = clamp(Math.round(num(n.p.count, 0)), 0, 200);
    for (let k = 0; k < count; k++) {
      const q = swarm(frac(k * 0.618 + 0.17), rand(k, 7), rand(k, 13), k);
      if (q) pen.bead(q[0], q[1], q[2], 0.013 * S, theme.tones[h.tone]);
    }
  }
  h.name([x0 - 0.1 * S, -r, x1, r], "bottom");
}

// ------------------------------------------------------------------ the cell

/** Colours of the metals, of their dissolved ions, and the charge of the ion */
const METALS: Record<string, { color: RGB; ion?: string; charge: number }> = {
  Zn: { color: rgb("#9aa7ad"), charge: 2 }, Cu: { color: rgb("#c8662f"), ion: "#3f9fe0", charge: 2 }, Ag: { color: rgb("#d5d9da"), charge: 1 }, Fe: { color: rgb("#6d7275"), ion: "#9fc48a", charge: 2 },
  Mg: { color: rgb("#c4c8c8"), charge: 2 }, Ni: { color: rgb("#a9aa98"), ion: "#58b56b", charge: 2 }, Pb: { color: rgb("#6a6f78"), charge: 2 }, Al: { color: rgb("#c2c9cc"), charge: 3 }, Sn: { color: rgb("#b4b8b8"), charge: 2 },
  C: { color: rgb("#3a3d3e"), charge: 0 }, Pt: { color: rgb("#c9ccce"), charge: 0 }, Au: { color: rgb("#d9ae3e"), charge: 3 },
};
const symbolOf = (v: unknown, d: string) => (typeof v === "string" && v ? v : d);
export const ionCharge = (metal: string): number => METALS[metal]?.charge ?? 2;
const CELL = { x: 0.62, w: 0.36, h: 0.34, y: -0.22, plate: 0.3, wire: 0.62 };
/** The way of the electrons: from the left plate up, over, and down to the right one. */
const wireWay = (S: number, one: boolean): P2[] => {
  const x = one ? CELL.plate : CELL.x + 0.08;
  return [[-x * S, 0.3 * S], [-x * S, CELL.wire * S], [x * S, CELL.wire * S], [x * S, 0.3 * S]];
};
const bridgeWay = (S: number): P2[] => {
  const [x, top, low, r] = [0.36 * S, 0.25 * S, -0.26 * S, 0.1 * S];
  return [[-x, low], [-x, top - r], ...[1, 2, 3, 4, 5].map((k): P2 => [-x + r - Math.cos((k * Math.PI) / 12) * r, top - r + Math.sin((k * Math.PI) / 12) * r]), [-x + r, top], [x - r, top], ...[1, 2, 3, 4, 5].map((k): P2 => [x - r + Math.sin((k * Math.PI) / 12) * r, top - r + Math.cos((k * Math.PI) / 12) * r]), [x, top - r], [x, low]];
};
function alongWay(p: readonly P2[], s: number): P2 {
  for (let k = 1; k < p.length; k++) {
    const l = Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]);
    if (s <= l || k === p.length - 1) return [blend(p[k - 1][0], p[k][0], Math.min(1, s / (l || 1))), blend(p[k - 1][1], p[k][1], Math.min(1, s / (l || 1)))];
    s -= l;
  }
  return p[0];
}
const lengthOf2 = (p: readonly P2[]) => p.reduce((s, q, k) => (k ? s + Math.hypot(q[0] - p[k - 1][0], q[1] - p[k - 1][1]) : 0), 0);

function drawCell(h: Hand) {
  const { n, pen, num, kit } = h;
  const { raw, p } = n;
  const S = pen.S;
  const { theme } = pen;
  const driven = raw.kind === "electrolytic";
  const names = [symbolOf(raw.anode, driven ? "C" : "Zn"), symbolOf(raw.cathode, driven ? "C" : "Cu")];
  const metals = names.map((q) => METALS[q] ?? { color: materials.steel.color, charge: 2 });
  const moved = num(p.moved, 0);
  const bridge = driven ? 0 : clamp(num(p.bridge, 1), 0, 1);
  const wear = clamp(num(p.wear, 0), 0, 1);
  const r = S * 0.028;
  const electrons = theme.tones.accent;
  const [plus, minus] = [theme.tones.hot, theme.tones.reaction];
  // ---- beakers
  const cups: { x: number; w: number }[] = driven ? [{ x: 0, w: 0.52 * S }] : [{ x: -CELL.x * S, w: CELL.w * S }, { x: CELL.x * S, w: CELL.w * S }];
  const [low, rim] = [(CELL.y - CELL.h) * S, (CELL.y + CELL.h) * S];
  const top = low + (rim - low) * clamp(num(p.level, 0.76), 0.05, 1);
  const cup = (w: number): P2[] => [[0, low], [w - 0.03 * S, low], [w, low + 0.03 * S], [w, rim]];
  cups.forEach(({ x, w }, k) => {
    const of = keep(kit.stay(`${n.id}|cup${k}`), S, () => cup(w));
    glassy(pen, of, S * 0.012, x);
    const metal = metals[k];
    const strength = clamp(num(k ? p.right : p.left, 1), 0, 1.4);
    const plain = pale(theme.tones.cold, theme.dark, 0.82);
    const tinted = metal.ion && !driven ? rgb(metal.ion) : undefined;
    const c = driven ? (kit.shade ?? pale(theme.tones[h.tone], theme.dark, 0.62)) : tinted ? (plain.map((v, i) => blend(v, tinted[i], Math.min(1, strength * 0.62))) as RGB) : plain;
    pen.pool(of, top, c, kit.stay(`${n.id}#${kit.copy}pool${k}`), { x, tone: "cold", alpha: 0.3, gap: S * 0.012 });
  });
  // ---- wire, plates and what stands in the wire
  const way = keep(kit.stay(`${n.id}|wire`), S, () => wireWay(S, driven));
  pen.line(way, 3, "ink", 1, 0.03);
  for (let k = 1; k < way.length; k++) {
    pen.rod([...way[k - 1], 0], [...way[k], 0], 0.011 * S, { material: "copper" });
    if (k < way.length - 1) pen.ball([...way[k], 0], 0.0112 * S, materials.copper.color);
  }
  [way[0][0], way[3][0]].forEach((x, k) => {
    // The one that dissolves gets thinner, the one that is plated grows
    const wide = 0.09 * S * (k ? 1 + 0.75 * wear : 1 - 0.62 * wear);
    const [bottom, head] = [low + 0.12 * S, 0.3 * S];
    const c = theme.dark ? (metals[k].color.map((v) => Math.max(v, 0.06)) as RGB) : metals[k].color;
    // Only what is in the liquid changes
    pen.slab(x, (bottom + top) / 2, wide, top - bottom, c, 1, 0.032);
    pen.slab(x, (top + head) / 2, 0.09 * S, head - top, c, 1, 0.032);
    const w2 = wide / 2;
    const w1 = 0.045 * S;
    pen.line([[x - w1, head], [x + w1, head], [x + w1, top], [x + w2, top], [x + w2, bottom], [x - w2, bottom], [x - w2, top], [x - w1, top], [x - w1, head]], 1.75, "ink", 1, 0.036);
    const deep = 0.2 * S;
    pen.box([x, (bottom + top) / 2, 0], [wide, top - bottom, deep], { color: c });
    pen.box([x, (top + head) / 2, 0], [0.09 * S, head - top, deep], { color: c });
    const label = k ? p.cathodeWords : p.anodeWords;
    if (label !== null) kit.say([x + (k ? 1 : -1) * 0.075 * S, 0.24 * S, 0.1 * S], k ? "right" : "left", label as Words, { tone: "ink", key: k ? "cathode" : "anode" });
  });
  const meter = (raw.meter as string | undefined) ?? (driven ? "source" : "voltmeter");
  const y = CELL.wire * S;
  if (meter !== "none") {
    const R = 0.115 * S;
    const face: RGB = theme.dark ? [0.09, 0.095, 0.1] : [1, 1, 1];
    if (meter === "source") {
      pen.slab(0, y, 0.05 * S, 0.06 * S, face, 1, 0.04);
      pen.line([[-0.025 * S, y - 0.07 * S], [-0.025 * S, y + 0.07 * S]], 5, "ink", 1, 0.055);
      pen.line([[0.025 * S, y - 0.13 * S], [0.025 * S, y + 0.13 * S]], 2.5, "ink", 1, 0.055);
      pen.rod([-0.14 * S, y, 0], [0.1 * S, y, 0], 0.07 * S, { material: "graphite" });
      pen.rod([0.1 * S, y, 0], [0.14 * S, y, 0], 0.07 * S, { material: "copper" });
    } else {
      const glow = clamp(num(p.glow, 0), 0, 1);
      const warm = rgb("#ffc21a");
      const c = meter === "lamp" ? (face.map((v, i) => blend(v, warm[i], glow)) as RGB) : face;
      pen.spot(0, y, R, c, 1, 0.04);
      pen.line([...(G.circle(0, y, R, 40) as P2[]), [R, y]], 2.25, "ink", 1, 0.055);
      if (meter === "lamp") {
        const q = R * 0.7;
        pen.line([[-q, y - q], [q, y + q]], 2, "ink", 1, 0.056);
        pen.line([[-q, y + q], [q, y - q]], 2, "ink", 1, 0.056);
        if (pen.solid > 0.004) kit.put(G.ball(pen.sides(14, 32)), mul(kit.m, scaled(move(0, y + R * 0.4), 1.7 * R, 1.7 * R, 1.7 * R)), pen.solid * (0.35 + 0.5 * glow), 0, { ...painted, glow }, blendRgb([0.9, 0.92, 0.92], warm, glow), true);
        pen.rod([0, y - R * 0.8, 0], [0, y - R * 0.3, 0], R * 0.5, { material: "brass" });
      } else {
        const a = 0.9 - 1.8 * clamp(num(p.needle, 0.6), 0, 1);
        pen.line([[0, y - R * 0.45], [Math.sin(-a) * R * 1.15, y - R * 0.45 + Math.cos(a) * R * 1.15]], 2.5, "accent", 1, 0.057);
        pen.put(G.rod(pen.sides(20, 40)), along([0, y, 0], [0, 0, 1], 1, [2.1 * R, 0.1 * S, 2.1 * R]), { material: "graphite" }, 0.01 * S);
        pen.put(G.rod(pen.sides(20, 40)), along([0, y, 0.045 * S], [0, 0, 1], 1, [1.85 * R, 0.02 * S, 1.85 * R]), { material: "white" });
        pen.rod([0, y - R * 0.45, 0.06 * S], [Math.sin(-a) * R * 1.15, y - R * 0.45 + Math.cos(a) * R * 1.15, 0.06 * S], 0.006 * S, { material: "copper", color: theme.tones.accent });
      }
    }
    if (p.meterWords) kit.say([0, y + R * 1.35, 0], "top", p.meterWords as Words, { tone: "ink", key: "meter" });
  }
  // ---- electrons in the wire. They go from the anode to the cathode
  const L = lengthOf2(way);
  const gap = 0.17 * S;
  const count = Math.max(1, Math.round(L / gap));
  const step = L / count;
  if (raw.electrons !== false) for (let k = 0; k < count; k++) {
    const s = frac((k + moved) / count) * L;
    const [x, yy] = alongWay(way, s);
    // Nothing is drawn on the meter, where the wire goes behind its face
    if (meter !== "none" && Math.abs(yy - y) < 1e-6 && Math.abs(x) < 0.14 * S) continue;
    const big = r * 0.92 * clamp(Math.min(s, L - s) / (step * 0.3), 0, 1);
    pen.bead(x, yy, 0.012 * S, big, electrons, 1, 0.058);
    if (big > r * 0.6) pen.sign(x, yy, 0.012 * S, big, false);
  }
  // ---- metal ions leave the anode and reach the cathode
  const each = ionCharge(names[0]) || 1;
  const eachC = ionCharge(names[1]) || 1;
  const show = raw.ions !== false;
  if (show && !driven && metals[0].charge) for (let k = 0; k < 4; k++) {
    // One ion leaves for each `charge` electrons
    const q = (moved / each + k) / 4;
    const s = frac(q);
    const id = Math.floor(q) * 4 + k;
    const x = way[0][0] - (0.05 + 0.2 * s) * S * (id % 2 ? 1 : -1);
    const yy = blend(low + 0.15 * S, top - 0.08 * S, rand(id, 1)) + 0.03 * S * Math.sin(s * 5);
    const big = r * clamp(Math.min(s * 8, (1 - s) * 5), 0, 1) * (moved === 0 ? 0 : 1);
    pen.bead(x, yy, 0.13 * S, big, plus, 1, 0.046);
    if (big > r * 0.6) pen.sign(x, yy, 0.13 * S, big, true);
  }
  if (show && !driven && metals[1].charge) for (let k = 0; k < 4; k++) {
    const q = (moved / eachC + k) / 4;
    const s = frac(q);
    const id = Math.floor(q) * 4 + k;
    const x = way[3][0] + (0.25 - 0.2 * s) * S * (id % 2 ? 1 : -1);
    const yy = blend(low + 0.15 * S, top - 0.08 * S, rand(id, 2));
    const big = r * clamp(Math.min(s * 5, (1 - s) * 8), 0, 1);
    pen.bead(x, yy, 0.13 * S, big, plus, 1, 0.046);
    if (big > r * 0.6) pen.sign(x, yy, 0.13 * S, big, true);
  }
  if (show && driven) for (let k = 0; k < 12; k++) {
    // In one beaker: positive ions go to the cathode, negative ones to the anode
    const pos = k % 2 === 0;
    const s = frac(moved / 12 + rand(k, 3));
    const x = blend(way[0][0] + 0.09 * S, way[3][0] - 0.09 * S, pos ? s : 1 - s);
    const yy = blend(low + 0.08 * S, top - 0.07 * S, (k + 0.5) / 12);
    const big = r * clamp(Math.min(s, 1 - s) * 10, 0, 1);
    pen.bead(x, yy, 0.05 * S, big, pos ? plus : minus, 1, 0.046);
    if (big > r * 0.6) pen.sign(x, yy, 0.05 * S, big, pos);
  }
  // ---- the salt bridge: negative ions go to the anode side, positive ones to the cathode side
  if (bridge > 0.004) {
    const b = keep(kit.stay(`${n.id}|bridge`), S, () => bridgeWay(S));
    const lift = (1 - bridge) * 0.35 * S;
    const w = 0.05 * S;
    const key = `bridge${pen.sides(8, 18)},${S}`;
    const wire = (rr: number) => G.shape(`${key},${rr.toFixed(4)}`, () => G.wire(b.map(([x, yy]): V3 => [x, yy, 0]), pen.sides(8, 18), rr, false));
    const c = pale(theme.dark ? theme.tones.muted : theme.tones.moment, theme.dark, 0.72);
    const a = bridge;
    // In the flat view a wide wire in ink with a narrower pale one on it
    if (pen.drawn > 0.004) {
      const put = (rr: number, col: RGB, z: number) => kit.put(wire(rr), mul(kit.m, scaled(move(0, lift, z * S), 1, 1, 0.02)), pen.drawn * a, 0, { ...painted, glow: 1 }, col);
      put(w + 0.009 * S, theme.tones.ink, 0.037);
      put(w, c, 0.0405);
    }
    if (pen.solid > 0.004) kit.put(wire(w), mul(kit.m, move(0, lift)), pen.solid * a * 0.5, 0, materials.water, c, true);
    const B = lengthOf2(b);
    const m = 9;
    if (show && raw.salt !== false) for (let k = 0; k < 2 * m; k++) {
      const pos = k % 2 === 1;
      const s = frac((Math.floor(k / 2) + (pos ? 0.5 : 0)) / m + moved / m / 2) * B;
      const [x, yy] = alongWay(b, pos ? s : B - s);
      // Two lanes, so that nothing runs into each other
      const q = alongWay(b, Math.min(B, (pos ? s : B - s) + 0.01 * S));
      const o = alongWay(b, Math.max(0, (pos ? s : B - s) - 0.01 * S));
      const [dx, dy] = [q[0] - o[0], q[1] - o[1]];
      const l = Math.hypot(dx, dy) || 1;
      const off = (pos ? 1 : -1) * w * 0.46;
      const big = w * 0.4 * clamp(Math.min(s, B - s) / (0.03 * S), 0, 1);
      const [bx, by] = [x - (dy / l) * off, yy + (dx / l) * off + lift];
      pen.bead(bx, by, 0, big, pos ? plus : minus, a, 0.047);
      if (big > w * 0.3) pen.sign(bx, by, 0, big, pos, a);
    }
  }
  // ---- charge that has piled up, because nothing carries it away
  const pile = clamp(num(p.pile, 0), 0, 12);
  if (!driven && pile > 0.02) for (const s of [0, 1]) for (let k = 0; k < Math.ceil(pile); k++) {
    const { x } = cups[s];
    // Beside the plate, on both sides of it, and clear of the bridge
    const u = frac(k * 0.61803 + 0.3);
    const xx = x + (s ? 1 : -1) * (k % 2 ? blend(-0.16, -0.05, u) : blend(0.17, 0.31, u)) * S;
    const yy = blend(low + 0.07 * S, top - 0.06 * S, frac(k * 0.38 + 0.2));
    const big = r * 1.15 * clamp(pile - k, 0, 1);
    pen.bead(xx, yy, 0.2 * S, big, s ? minus : plus, 1, 0.049);
    if (big > r * 0.6) pen.sign(xx, yy, 0.2 * S, big, !s);
  }
  h.name(driven ? [-0.52 * S, low, 0.52 * S, y] : [-(CELL.x + CELL.w) * S, low, (CELL.x + CELL.w) * S, y], "bottom");
}
const blendRgb = (a: RGB, b: RGB, k: number) => a.map((v, i) => blend(v, b[i], k)) as RGB;

const DRAW: Record<string, (h: Hand) => void> = { glassware: drawGlass, burette: drawBurette, pipette: drawPipette, burner: drawBurner, balance: drawBalance, liebig: drawLiebig, gasSyringe: drawSyringe, electrocell: drawCell };
const SIZE: Record<string, number> = { burette: 3, pipette: 2.4, burner: 1.4, balance: 1.8, gasSyringe: 3, electrocell: 4 };

// ------------------------------------------------------------------ ports

function portsOf(n: CNode): readonly string[] | undefined {
  switch (n.type) {
    case "glassware": return ["top", "surface", "bottom", "left", "right", "in", "out"];
    case "burette": case "pipette": return ["tip", "top", "surface", "in", "out"];
    case "burner": return ["flame", "gas"];
    case "balance": return n.raw.kind === "beam" ? ["left", "right"] : ["pan"];
    case "liebig": return ["from", "to", "mid", "waterIn", "waterOut"];
    case "gasSyringe": return ["tip", "plunger", "in"];
    case "electrocell": return ["anode", "cathode", "left", "right", "bridge", "meter"];
  }
  return undefined;
}
function placed(n: CNode, port: string | undefined, e: Env): End | null | undefined {
  if (!port) return undefined;
  const num = numOf(e);
  const { type, p } = n;
  const at = (x: number, y: number, dx: number, dy: number): End => ({ at: [x, y, 0], out: [dx, dy, 0] });
  if (type === "glassware") {
    const H = heightNow(n, e);
    const wide = Math.max(...SHAPES[kindOf(n)].of.map((q) => q[0])) * H;
    switch (port) {
      case "top": case "in": case "out": return at(0, H / 2, 0, 1);
      case "surface": return at(0, surfaceOf(n, e, H), 0, 1);
      case "bottom": return at(0, -H / 2, 0, -1);
      default: return at(port === "left" ? -wide : wide, -H * 0.2, port === "left" ? -1 : 1, 0);
    }
  }
  const S = num(p.size, SIZE[type]);
  if (type === "burette") {
    const y = blend(BURETTE.zero, BURETTE.last, clamp(num(p.used, 0) / Math.max(1e-9, num(p.capacity, 50)), 0, 1));
    return port === "tip" || port === "out" ? at(0, BURETTE.end * S, 0, -1) : at(0, (port === "surface" ? y : BURETTE.top) * S, 0, 1);
  }
  if (type === "pipette") {
    const y = heightOf(PIPETTE, clamp(num(p.volume, 25) / Math.max(1e-9, num(p.capacity, 25)), 0, 1.1) * pipetteHolds);
    return port === "tip" || port === "out" ? at(0, -0.5 * S, 0, -1) : at(0, (port === "surface" ? y : 0.5) * S, 0, 1);
  }
  if (type === "burner") return port === "flame" ? at(0, (0.12 + 0.55 * clamp(num(p.flame, 1), 0, 1.5)) * S, 0, 1) : at(-0.36 * S, -0.34 * S, -1, 0);
  if (type === "balance") {
    if (n.raw.kind !== "beam") return at(0, 0.02 * S, 0, 1);
    const a = clamp(num(p.tilt, 0), -0.35, 0.35);
    const q = port === "left" ? -1 : 1;
    return at(q * 0.5 * S * Math.cos(a), 0.006 * S - q * 0.5 * S * Math.sin(a), 0, 1);
  }
  if (type === "gasSyringe") {
    const s = clamp(num(p.volume, 50) / Math.max(1e-9, num(p.capacity, 100)), 0, 1);
    return port === "plunger" ? at(blend(SYRINGE.from, SYRINGE.to - 0.06, s) * S + (SYRINGE.to - SYRINGE.from) * 1.02 * S, 0, 1, 0) : at((SYRINGE.from - 0.1) * S, 0, -1, 0);
  }
  if (type === "electrocell") {
    const one = n.raw.kind === "electrolytic";
    const x = (one ? CELL.plate : CELL.x + 0.08) * S;
    const c = (one ? 0.3 : CELL.x) * S;
    const ports: Record<string, End> = { anode: at(-x, 0.3 * S, 0, 1), cathode: at(x, 0.3 * S, 0, 1), left: at(-c, CELL.y * S, 0, 1), right: at(c, CELL.y * S, 0, 1), bridge: at(0, 0.25 * S, 0, 1), meter: at(0, CELL.wire * S, 0, 1) };
    return ports[port];
  }
  if (type === "liebig" && port.startsWith("water")) {
    const [a, b] = [v3(p.from as Fn[], e), v3(p.to as Fn[], e)];
    const x = unit(sub(b, a));
    let y = unit(cross([0, 0, 1], x));
    if (y[1] < 0) y = [-y[0], -y[1], -y[2]];
    const L = len(sub(b, a));
    const w = port === "waterIn" ? -1 : 1;
    const s = (w < 0 ? 0.75 : 0.25) * L;
    const r = num(p.r, L * 0.022) * 3 * 1.8;
    return { at: a.map((v, i) => v + x[i] * s + y[i] * w * r) as V3, out: y.map((v) => v * w) as V3 };
  }
  return undefined;
}

// ------------------------------------------------------------------ the vocabulary

const LIQUID: Fields = { tone: one(TONES, "Of the liquid. cold by default"), ...SHADE };
const ENDING: Fields = { side: side("Where its name stands"), opacity: expr("0 to 1") };
const RUN = expr("Moves drops, bubbles and dots. t by default");
const VOLUME = "The unit does not matter, as long as it is the one of `capacity`";
const FALLS: Fields = { open: expr("How far it is open: 0 shut, between 0 and 1 it drips, 1 a steady stream"), to: place("Where the drops land, such as \"flask.surface\". Only the height counts"), run: expr("How many drops have fallen. t by default") };
const quantity = (n: CNode, key: string, or: string, name?: Text) => (n.raw[key] === undefined ? [] : [{ src: [String(n.raw[key])], label: name, or }]);

export const labware: Vocab = {
  name: "Laboratory",
  types: {
    glassware: {
      doc: "A glass vessel: beaker, conical (Erlenmeyer) flask, round flask, volumetric flask, measuring cylinder, test tube or dish. Give `volume` and `capacity`, and the level follows from the shape. Without `size` all vessels share one scale, so equal volumes look equal. Ports: top, surface, bottom, left, right.",
      fields: {
        kind: one(KINDS, "beaker by default. cylinder is a measuring cylinder, tube a test tube"), volume: expr(`How much liquid is in it. 60 % of the capacity by default. ${VOLUME}`), capacity: expr("The volume at its highest mark. 100 by default"),
        size: expr("Its height. Leave it out, and the capacities set the sizes"), marks: f("bool", "false leaves out the scale"), numbers: f("bool", "true writes numbers beside the scale"), step: expr("Volume between two lines of the scale"),
        bubbles: expr("Gas that rises in it, 0 to 1"), mix: mixField('Share of each species, 0 to 1: { "Acid": 0.3 }. Drawn as dots'), mixTones: MIX_TONES, run: RUN, ...LIQUID, ...ENDING,
      },
      sign: "area", tone: "cold", start: { kind: "beaker", size: 0.8 }, words: "beaker flask erlenmeyer test tube measuring graduated cylinder petri dish",
    },
    burette: {
      doc: "A burette with a tap. The scale starts at 0 at the top, and `used` is what has run out. Ports: tip, top, surface.",
      fields: { used: expr(`How much has run out. ${VOLUME}`), capacity: expr("50 by default"), ...FALLS, size: expr("Its height, 3 by default"), stand: f("bool", "Draws a stand with clamps, with its foot 0.36 of the size below the tip"), marks: f("bool", "false leaves out the scale"), numbers: f("bool", "false leaves out the numbers"), step: expr("Volume between two lines of the scale"), ...LIQUID, ...ENDING },
      sign: "area", tone: "cold", start: { size: 1.1, used: 12, open: 0.4 }, words: "titration buret drops tap",
    },
    pipette: {
      doc: "A bulb pipette with its mark. Ports: tip, top, surface.",
      fields: { volume: expr(`How much is in it. Full by default. ${VOLUME}`), capacity: expr("25 by default"), ...FALLS, size: expr("Its height, 2.4 by default"), bulb: f("bool", "false leaves out the rubber bulb"), marks: f("bool", "false leaves out the mark"), ...LIQUID, ...ENDING },
      sign: "area", tone: "cold", start: { size: 0.9 }, words: "pipet dropper transfer",
    },
    burner: {
      doc: "A Bunsen burner. With air the flame is blue, without it yellow. Ports: flame, gas.",
      fields: { flame: expr("Size of the flame: 0 off, 1 normal"), air: expr("How far the hole for the air is open, 0 to 1. 1 by default"), size: expr("1.4 by default"), run: RUN, ...ENDING },
      sign: "area", tone: "hot", start: { size: 0.8 }, words: "bunsen flame heat fire",
    },
    balance: {
      doc: "A balance. digital has a display and the port pan. beam has two pans, and the ports left and right on them.",
      fields: { kind: one(["digital", "beam"], "digital by default"), value: expr("What the display shows, with the unit of the formula"), tilt: expr("Angle of the beam in radians. Above 0 the right side is down"), size: expr("1.8 by default"), ...ENDING },
      sign: "area", tone: "ink", start: { size: 0.8 }, words: "scale weigh mass",
    },
    liebig: {
      doc: "A glass condenser from `from` (vapour goes in) to `to` (liquid comes out), with cooling water around it. The `condenser` of a power plant is another part. Ports: from, to, waterIn, waterOut.",
      fields: { ...ENDS, r: expr("Radius of the inner tube"), vapour: expr("How much vapour comes, 0 to 1"), run: RUN, ...LIQUID, ...ENDING },
      sign: "area", tone: "cold", start: { r: 0.018 }, words: "condenser distil distillation cooling",
    },
    gasSyringe: {
      doc: "A gas syringe: the plunger stands where the volume says. Ports: tip, plunger.",
      fields: { volume: expr(`Of the gas. ${VOLUME}`), capacity: expr("100 by default"), count: expr("Number of molecules to draw, 0 to 200. They stay the same while the volume changes"), mix: mixField('Share of each gas: { "O2": 0.2, "N2": 0.8 }. Drawn as dots'), mixTones: MIX_TONES, size: expr("Its length, 3 by default"), marks: f("bool", "false leaves out the scale"), numbers: f("bool", "false leaves out the numbers"), step: expr("Volume between two lines of the scale"), run: RUN, tone: one(TONES, "Of the gas. cold by default"), ...SHADE, ...ENDING },
      sign: "area", tone: "cold", start: { size: 0.8, count: 14 }, words: "plunger piston gas volume boyle",
    },
    electrocell: {
      doc: "An electrochemical cell. galvanic: two beakers with a plate each, a salt bridge, a wire and a meter. electrolytic: one beaker with two plates and a battery. Electrons run from the anode (left) to the cathode (right) through the wire, and ions through the liquid, all by `moved`. Ports: anode, cathode, left, right, bridge, meter.",
      fields: {
        kind: one(["galvanic", "electrolytic"], "galvanic by default"), anode: f("string", 'Metal of the left plate, "Zn" by default. Known colours: Zn, Cu, Ag, Fe, Mg, Ni, Pb, Al, Sn, C, Pt, Au'), cathode: f("string", 'Metal of the right plate, "Cu" by default'),
        moved: expr("How many electrons have passed: each electron moves on by one place for 1. t by default. Give it the integral of the current, and everything stops with the current"),
        bridge: expr("The salt bridge: 1 in place, 0 taken out"), pile: expr("Charge that has piled up in the two beakers, 0 to 12: that many + on the left and - on the right"),
        wear: expr("0 at the start, 1 when the left plate is almost gone and the right one is thick"), left: expr("Strength of the colour of the left liquid, 1 by default"), right: expr("The same on the right. The blue of copper fades when this falls"), level: expr("How full the beakers are, 0 to 1"),
        meter: one(["voltmeter", "lamp", "source", "none"], "What stands in the wire. voltmeter by default, and source for an electrolytic cell"), value: expr("What the meter reads, written above it"), needle: expr("Where the needle stands, 0 to 1"), glow: expr("How bright the lamp is, 0 to 1"),
        electrons: f("bool", "false leaves out the electrons"), ions: f("bool", "false leaves out all ions"), salt: f("bool", "false leaves out the ions in the bridge"),
        anodeLabel: text(`Words at the left plate, instead of its metal. "" for none`), cathodeLabel: text("The same for the right plate"),
        size: expr("4 by default: about half of its width"), ...LIQUID, ...ENDING,
      },
      sign: "line", tone: "accent", start: { size: 0.65 }, words: "galvanic voltaic daniell battery electrolysis salt bridge electrode anode cathode",
    },
  },
  plan: () => (_, raw) => {
    if (raw.type === "electrocell") return raw.moved === undefined ? { ...raw, moved: "t" } : raw;
    return Object.hasOwn(DRAW, raw.type) && raw.type !== "balance" && raw.run === undefined ? { ...raw, run: "t" } : raw;
  },
  compile: (n, c) => {
    const { raw, p, type } = n;
    tonesOf(c.doc);
    if (raw.mix) p.mix = mixOf(raw.mix, c, "mix");
    if (type === "balance" && raw.value !== undefined) p.reading = c.say(`{${raw.value}}`, "value");
    if (type === "electrocell") {
      if (raw.value !== undefined) p.meterWords = c.say(`{${raw.value}:3}`, "value");
      const words = (k: "anode" | "cathode", d: string) => (raw[`${k}Label`] === "" ? null : c.say((raw[`${k}Label`] as Text | undefined) ?? symbolOf(raw[k], d), `${k}Label`));
      p.anodeWords = words("anode", raw.kind === "electrolytic" ? "C" : "Zn");
      p.cathodeWords = words("cathode", raw.kind === "electrolytic" ? "C" : "Cu");
      for (const k of ["anode", "cathode"]) if (raw[k] !== undefined && !METALS[raw[k] as string]) c.err(`${c.path}.${k}`, `"${String(raw[k])}" is not a known metal`, `Known: ${Object.keys(METALS).join(", ")}. Use one of them, and write another name in \`${k}Label\``);
    }
  },
  link: (nodes) => {
    // Vessels without a size share a scale, so each depends on the capacities of the others
    const all = nodes.filter((n) => n.type === "glassware" && !n.p.size);
    const own = all.flatMap((n) => n.deps);
    for (const n of all) {
      n.p.mates = all;
      if (all.length > 1) n.deps = [...new Set([...n.deps, ...own])];
    }
  },
  ports: portsOf,
  place: placed,
  draw: (n, kit) => {
    const { type, raw, p } = n;
    const { e, theme } = kit;
    const num = numOf(e);
    const S = type === "glassware" ? heightNow(n, e) : type === "liebig" ? 1 : num(p.size, SIZE[type]);
    if (!(S > 0)) return;
    const pen = penOf(kit, S);
    const tone = (raw.tone as Tone | undefined) ?? "cold";
    DRAW[type]({
      n, kit, pen, e, num, tone, run: num(p.run, 0), liquid: kit.shade ?? pale(theme.tones[tone], theme.dark, 0.42),
      name: (box, d) => {
        const [at, s] = nameAt(raw, box, S * 0.05, d);
        kit.words(at, s);
      },
    });
  },
  legend: (n, name) => (n.type === "glassware" ? quantity(n, "volume", "Volume", name) : n.type === "burette" ? quantity(n, "used", "Used", name) : n.type === "gasSyringe" ? quantity(n, "volume", "Gas", name) : n.type === "balance" ? quantity(n, "value", "Mass", name) : n.type === "electrocell" ? quantity(n, "value", "Reading", name) : []),
  reads: (n) => (n.type === "balance" && n.raw.value !== undefined ? [{ src: String(n.raw.value) }] : []),
};
