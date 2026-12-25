/**
 * Process units of chemical engineering. Each is a sign of a flow sheet in the flat view, and the real
 * thing with its front off in the round. What is in it comes from formulas: levels, colours along the
 * way, and `mix`, whose dots show the share of each species. Pumps, valves, tanks and pipes are in
 * plant.ts, and the stirred tank is `reactor` in compartment.ts.
 */
import { rand, type Env, type Fn } from "./expr.ts";
import { bow, drum, frac, mixField, MIX_TONES, mixOf, nameAt, numOf, pale, penOf, radiusAt, shader, sharesOf, tonesOf, type P2, type Pen, type Share } from "./apparatus.ts";
import { expr, f, one, req, SHADE, side, TONES, type Fields } from "./form.ts";
import * as G from "./geo.ts";
import { materials, type RGB, type Tone } from "./look.ts";
import { along, clamp, mix as blend, type M4, type V3 } from "./math.ts";
import type { SceneNode } from "./types.ts";
import type { CNode, Draw, End, Vocab } from "./vocab.ts";

type Raw = SceneNode & Record<string, unknown>;
type Num = ReturnType<typeof numOf>;
type Box = [x0: number, y0: number, x1: number, y1: number];
/** Where pipes join, for a size of 1: the place and the way out */
type Ports = Record<string, [x: number, y: number, dx: number, dy: number]>;

const FLIP: M4 = Float64Array.of(-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
/** Seen from the front, the flow goes to the left */
const flipped = (raw: { dir?: unknown }) => raw.dir === "left" || raw.dir === "down";

const COLUMN = { r: 0.2, h: 1.05, top: 1.2, cool: 0.62, drum: 0.76, boil: -0.92 };
const DISTIL_BARE: Ports = { top: [0, COLUMN.h, 0, 1], bottom: [0, -COLUMN.h, 0, -1], reflux: [COLUMN.r, 0.8, 1, 0], boilup: [COLUMN.r, -0.78, 1, 0] };
const DISTIL: Ports = { top: [0.86, COLUMN.drum, 1, 0], bottom: [0.86, COLUMN.boil, 1, 0] };
const PORTS: Record<string, Ports> = {
  absorber: { gasIn: [-0.24, -0.66, -1, 0], gasOut: [0, 0.85, 0, 1], liquidIn: [0.24, 0.66, 1, 0], liquidOut: [0, -0.85, 0, -1] },
  flash: { feed: [-0.27, 0.06, -1, 0], vapour: [0, 0.55, 0, 1], liquid: [0, -0.55, 0, -1] },
  mixer: { a: [-0.24, 0.17, -1, 0], b: [-0.24, -0.17, -1, 0], out: [0.24, 0, 1, 0] },
  divider: { in: [-0.24, 0, -1, 0], a: [0.24, 0.17, 1, 0], b: [0.24, -0.17, 1, 0] },
  membraneUnit: { feed: [-0.7, 0.09, -1, 0], retentate: [0.7, 0.09, 1, 0], permeate: [0, -0.24, 0, -1] },
  crystalliser: { feed: [-0.36, 0.12, -1, 0], vapour: [0, 0.6, 0, 1], liquid: [0.36, 0.12, 1, 0], crystals: [0, -0.68, 0, -1] },
  filter: { feed: [0, 0.44, 0, 1], filtrate: [0, -0.44, 0, -1], cake: [0.34, 0.02, 1, 0] },
};
/** The names that every machine has, for loops and for authors who know only these */
const ALIAS: Record<string, Record<string, string>> = {
  distillation: { in: "feed", out: "top" }, absorber: { in: "gasIn", out: "gasOut" }, flash: { in: "feed", out: "vapour" }, mixer: { in: "a" }, divider: { out: "a" },
  membraneUnit: { in: "feed", out: "retentate" }, crystalliser: { in: "feed", out: "crystals" }, filter: { in: "feed", out: "filtrate" },
};
const TYPES = new Set(["tubeReactor", "distillation", ...Object.keys(PORTS)]);

export function processPorts(type: string, raw: Record<string, unknown>): readonly string[] | undefined {
  if (type === "shares") return ["left", "right", "top", "bottom"];
  if (type === "tubeReactor") return ["in", "out", "side", "start", "end"];
  if (!TYPES.has(type)) return undefined;
  const own = type === "distillation" ? ["feed", "top", "bottom", ...(raw.bare ? ["reflux", "boilup"] : [])] : Object.keys(PORTS[type]);
  return [...own, ...Object.keys(ALIAS[type]).filter((k) => !own.includes(k))];
}
const traysOf = (n: CNode, num: Num) => clamp(Math.round(num(n.p.trays, 8)), 1, 40);
const trayY = (k: number, count: number) => blend(-0.62, 0.72, count > 1 ? (k - 1) / (count - 1) : 0.5);
const tube = (n: CNode, num: Num, S: number) => ({ L: num(n.p.length, 1.6 * S), r: num(n.p.r, 0.17 * S) });

function placed(n: CNode, port: string | undefined, e: Env): End | null | undefined {
  if (!port) return undefined;
  const { type, raw } = n;
  const num = numOf(e);
  const S = num(n.p.size, 2);
  const s = flipped(raw) ? -1 : 1;
  let q: [number, number, number, number] | undefined;
  if (type === "shares") {
    const [w, h] = barOf(n, e);
    q = { left: [-w / 2, 0, -1, 0], right: [w / 2, 0, 1, 0], top: [0, h / 2, 0, 1], bottom: [0, -h / 2, 0, -1] }[port] as typeof q;
    return q && { at: [q[0], q[1], 0], out: [q[2], q[3], 0] };
  }
  if (type === "tubeReactor") {
    const { L, r } = tube(n, num, S);
    q = { in: [-L / 2, 0, -1, 0], out: [L / 2, 0, 1, 0], side: [0, r * 1.2, 0, 1], start: [-L / 2, 0, -1, 0], end: [L / 2, 0, 1, 0] }[port] as typeof q;
    return q && { at: [q[0] * s, q[1], 0], out: [q[2] * s, q[3], 0] };
  }
  const name = ALIAS[type]?.[port] ?? port;
  if (type === "distillation") {
    if (name === "feed") {
      const count = traysOf(n, num);
      const k = clamp(num(n.p.feed, Math.ceil(count / 2)), 1, count);
      q = [-COLUMN.r, trayY(k, count) + 0.05, -1, 0];
    } else q = (raw.bare ? DISTIL_BARE : DISTIL)[name];
  } else q = PORTS[type]?.[name];
  return q ? { at: [q[0] * S * s, q[1] * S, 0], out: [q[2] * s, q[3], 0] } : null;
}

// ------------------------------------------------------------------ drawing

type Hand = { n: CNode; kit: Draw; pen: Pen; num: Num; e: Env; S: number; run: number; /** The colour of what is inside, at a place from 0 to 1 */ tint: (px: number) => RGB; slot?: number; say: (box: Box, d: string) => void };

/** A pipe that belongs to a unit, with marks that move along it. */
function duct(h: Hand, pts: P2[], r: number, tone: Tone, run?: number) {
  const { pen, S } = h;
  pen.line(pts, 2.25, tone, 1, 0.02);
  const c = pen.theme.tones[tone];
  for (let k = 1; k < pts.length; k++) {
    pen.rod([...pts[k - 1], 0], [...pts[k], 0], r, { color: pen.metal });
    if (k > 1) pen.ball([...pts[k - 1], 0], r, pen.metal);
  }
  if (run === undefined) return;
  const far = [0];
  for (let k = 1; k < pts.length; k++) far.push(far[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  const L = far.at(-1)!;
  const n = Math.max(1, Math.round(L / (0.2 * S)));
  for (let k = 0; k < n; k++) {
    const s = frac(k / n + (run * 0.25 * S) / L) * L;
    let i = 1;
    while (i < far.length - 1 && far[i] < s) i++;
    const w = (s - far[i - 1]) / (far[i] - far[i - 1] || 1);
    pen.spot(blend(pts[i - 1][0], pts[i][0], w), blend(pts[i - 1][1], pts[i][1], w), S * 0.022 * clamp(Math.min(s, L - s) / (S * 0.03), 0, 1), c, 1, 0.03);
  }
}
/** A short pipe end with its flange, where something is joined in the round. */
function nozzle(pen: Pen, x: number, y: number, dx: number, dy: number, r: number) {
  const { S } = pen;
  pen.rod([x - dx * S * 0.06, y - dy * S * 0.06, 0], [x + dx * S * 0.01, y + dy * S * 0.01, 0], r, { color: pen.metal });
  pen.rod([x - dx * S * 0.012, y - dy * S * 0.012, 0], [x + dx * S * 0.012, y + dy * S * 0.012, 0], r * 1.7, { color: pen.metal });
}
/** A paddle that turns about an upright shaft, with its drive on top. */
export function stirrer(pen: Pen, top: number, y: number, r: number, run: number, motor = true) {
  const { S, theme, line, slab, rod, box } = pen;
  const { ink } = theme.tones;
  const a = run * Math.PI * 2;
  if (motor) {
    const m = pale(ink, theme.dark, 0.72);
    slab(0, top + S * 0.1, S * 0.2, S * 0.13, m, 1, 0.03);
    line([[-S * 0.1, top + S * 0.035], [S * 0.1, top + S * 0.035], [S * 0.1, top + S * 0.165], [-S * 0.1, top + S * 0.165], [-S * 0.1, top + S * 0.035]], 2);
    rod([0, top + S * 0.03, 0], [0, top + S * 0.19, 0], S * 0.09, { material: "graphite" });
  }
  line([[0, top + S * 0.035], [0, y]], 2.75, "ink", 1, 0.047);
  rod([0, top + S * 0.05, 0], [0, y - S * 0.03, 0], S * 0.018, { color: pen.metal });
  for (const q of [a, a + Math.PI / 2]) {
    slab(0, y, 2 * r * Math.abs(Math.cos(q)), S * 0.06, ink, 0.45 + 0.55 * Math.abs(Math.cos(q)), 0.048);
    box([0, y, 0], [2 * r, S * 0.07, S * 0.018], { color: pen.metal }, Float64Array.of(Math.cos(q), 0, Math.sin(q), 0, 0, 1, 0, 0, -Math.sin(q), 0, Math.cos(q), 0, 0, 0, 0, 1));
  }
}

function drawTube(h: Hand) {
  const { n, pen, num, S, run, e, kit } = h;
  const { L, r } = tube(n, num, S);
  if (!(L > 0) || !(r > 0)) return;
  const { theme, flat, slab, line, rod, bead, put } = pen;
  const packed = !!n.raw.packed;
  const parts = n.p.color ? 48 : 1;
  const step = L / parts;
  const inner = r * 0.94;
  for (let k = 0; k < parts; k++) {
    const c = h.tint((k + 0.5) / parts);
    const x = -L / 2 + step * (k + 0.5);
    slab(x, 0, step * (parts > 1 ? 1.02 : 1), 2 * r, c, 1, 0.004);
    rod([x - step / 2, 0, 0], [x + step / 2, 0, 0], inner, { material: "white", color: c, alpha: packed ? 0.72 : 1, see: packed });
  }
  if (packed) {
    // Grains of the bed, as seen from the front
    const d = clamp(num(n.p.grain, r * 0.3), r * 0.14, r * 0.7);
    const rows = Math.max(1, Math.floor((2 * r * 0.98) / (d * 0.88)));
    const cols = Math.min(90, Math.floor(L / d));
    const stone = theme.dark ? [0.32, 0.33, 0.33] as RGB : pale(materials.concrete.color, false, 0.25);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const x = -L / 2 + ((i + (j % 2 ? 0.95 : 0.45)) * L) / cols;
      if (x > L / 2 - d * 0.4) continue;
      const y = (j - (rows - 1) / 2) * d * 0.88;
      const z = Math.sqrt(Math.max(0, r * r * 0.8 - y * y));
      pen.spot(x, y, d * 0.4, stone, 1, 0.02);
      pen.ball([x, y, z * 0.92], d * 0.47, stone);
    }
  }
  // Thin slices that keep their distance: nothing overtakes and nothing mixes along the way
  const plugs = Math.max(1, Math.round(num(n.p.plugs, packed ? 0 : 6)));
  if (!packed || n.p.plugs) for (let k = 0; k < Math.min(plugs, 60); k++) {
    const x = (frac((k + 0.5) / plugs + run / L) - 0.5) * L;
    line([[x, -r], [x, r]], 1.25, "ink", 0.3, 0.03);
    rod([x - S * 0.002, 0, 0], [x + S * 0.002, 0, 0], inner * 1.012, { material: "white", color: pale(h.tint(x / L + 0.5), !theme.dark, 0.25), alpha: 0.9 });
  }
  // In the round they all stay in the window of the wall, so that a reader can count them there too
  const window = Math.sin(clamp(pen.open / 2, 0.3, Math.PI / 2)) * 0.9;
  const spread = r * (window + (0.82 - window) * flat);
  pen.dots(n.p.mix, clamp(Math.round(num(n.p.dots, (L / r) * 6)), 0, 400), Math.min(r * 0.11, S * 0.03), (u, v, w) => {
    const x = frac(u + run / L);
    const a = (w - 0.5) * 2.2;
    return [(x - 0.5) * L, (v * 2 - 1) * spread, (flat > 0.5 ? Math.cos(a) : 1) * Math.sqrt(Math.max(0, r * r * 0.98 - ((v * 2 - 1) * spread) ** 2))];
  }, e, (u) => {
    if (h.slot !== undefined) e[h.slot] = frac(u + run / L);
  });
  // The wall: two lines, and in the round the half behind and flanges at both ends
  const jacket = num(n.p.jacket, 0);
  if (Math.abs(jacket) > 0.02) {
    const c = pale(theme.tones[jacket > 0 ? "hot" : "cold"], theme.dark, 0.45);
    const a = clamp(Math.abs(jacket), 0.35, 1);
    for (const s of [-1, 1]) slab(0, s * r * 1.22, L * 0.84, r * 0.4, c, a, 0.002);
    line([[-L * 0.42, r], [-L * 0.42, r * 1.42], [L * 0.42, r * 1.42], [L * 0.42, r]], 1.75);
    line([[-L * 0.42, -r], [-L * 0.42, -r * 1.42], [L * 0.42, -r * 1.42], [L * 0.42, -r]], 1.75);
    pen.put(G.lathe([[r * 1.12, -L * 0.42], [r * 1.42, -L * 0.42], [r * 1.42, L * 0.42], [r * 1.12, L * 0.42], [r * 1.12, -L * 0.42]], pen.open / 2, Math.PI * 2 - pen.open, pen.sides(18, 40)), along([0, 0, 0], [1, 0, 0], 1, [1, 1, 1]), { color: c });
  }
  line([[-L / 2, r], [L / 2, r]]);
  line([[-L / 2, -r], [L / 2, -r]]);
  for (const s of [-1, 1]) line([[(s * L) / 2, -r * 1.35], [(s * L) / 2, r * 1.35]], 3);
  const T = along([0, 0, 0], [1, 0, 0], 1, [1, 1, 1]);
  const t = r * 0.12;
  if (pen.solid > 0.004) {
    // The turned outline has its front at z. Lying along x this opens towards the reader and up
    put(G.lathe([[r, -L / 2], [r + t, -L / 2], [r + t, L / 2], [r, L / 2], [r, -L / 2]], pen.open / 2, Math.PI * 2 - pen.open, pen.sides(20, 48)), T);
    for (const s of [-1, 1]) put(G.lathe([[r, -t], [r * 1.42, -t], [r * 1.42, t], [r, t], [r, -t]], 0, Math.PI * 2, pen.sides(20, 48)), along([(s * L) / 2, 0, 0], [1, 0, 0], 1, [1, 1, 1]));
    for (const s of [-1, 1]) {
      const a = (s * pen.open) / 2;
      // Not in the accent colour of other cuts: here it would look like the species inside
      if (pen.open > 0.05) pen.box([0, Math.sin(a) * (r + t / 2), Math.cos(a) * (r + t / 2)], [L, t * 1.02, S * 0.012], { color: pen.metal }, Float64Array.of(1, 0, 0, 0, 0, Math.sin(a), Math.cos(a), 0, 0, -Math.cos(a), Math.sin(a), 0, 0, 0, 0, 1));
    }
  }
  const R = Math.abs(jacket) > 0.02 ? r * 1.5 : r * 1.42;
  h.say([-L / 2, -R, L / 2, R], "bottom");
}

function drawColumn(h: Hand) {
  const { n, pen, num, S, run, e } = h;
  const { theme, line, slab, spot, bead, body, pool, rod, put, area, page } = pen;
  const { cold, hot } = theme.tones;
  const r = COLUMN.r * S;
  const H = COLUMN.h * S;
  const inner = drum(r, H, r * 0.5, r * 0.5);
  const count = traysOf(n, num);
  const full = !n.raw.bare;
  const liquid = (px: number) => (n.p.color ? h.tint(px) : pale(h.tint(px), theme.dark, 0.42));
  const gap = count > 1 ? (trayY(2, count) - trayY(1, count)) * S : 0.5 * S;
  if (full) {
    const [cx, cy] = [COLUMN.cool * S, COLUMN.top * S];
    duct(h, [[0, H], [0, cy], [cx, cy], [cx, COLUMN.drum * S]], S * 0.025, "hot", run);
    duct(h, [[cx, COLUMN.drum * S], [r, COLUMN.drum * S]], S * 0.02, "cold", run);
    duct(h, [[cx, COLUMN.drum * S], [0.86 * S, COLUMN.drum * S]], S * 0.02, "cold", run);
    const by = COLUMN.boil * S;
    duct(h, [[r * 0.8, by], [0.86 * S, by]], S * 0.02, "ink", run);
    duct(h, [[cx * 0.92, by], [cx * 0.92, -0.72 * S], [r, -0.72 * S]], S * 0.025, "hot", run);
  }
  body(inner);
  // Liquid that has gathered at the foot
  const foot = -H + clamp(num(n.p.level, 0.6), 0, 1) * (trayY(1, count) * S + H - gap * 0.3) * 0.8;
  pool(inner, foot, liquid(0), h.kit.home(), { tone: "ink" });
  const deep = Math.min(gap * 0.3, S * 0.05);
  for (let k = 1; k <= count; k++) {
    const y = trayY(k, count) * S;
    const c = liquid(count > 1 ? (k - 1) / (count - 1) : 0.5);
    const s = k % 2 ? 1 : -1;
    // The gap for the liquid is on the left of one tray and on the right of the next
    slab(s * r * 0.11, y + deep / 2, r * 1.72, deep, c, 1, 0.014);
    line([[s * r * 0.97, y], [-s * r * 0.75, y], [-s * r * 0.75, y + deep * 1.25]], 2);
    line([[-s * r * 0.75, y], [-s * r * 0.75, Math.max(y - gap * 0.62, -H)]], 1.5);
    if (pen.solid > 0.004) {
      rod([0, y - S * 0.004, 0], [0, y + S * 0.004, 0], r * 0.97, { color: pen.metal });
      rod([0, y + S * 0.005, 0], [0, y + S * 0.005 + deep, 0], r * 0.9, { material: "water", color: c, alpha: 0.85, see: true });
    }
    // Vapour goes up through the tray above, liquid falls through the gap beside it
    const bubbles = Math.max(2, Math.min(5, Math.round(40 / count)));
    for (let i = 0; i < bubbles; i++) {
      const q = frac(run * 0.8 + rand(k * 7 + i, 1));
      const d = S * 0.016 * clamp(Math.min(q, 1 - q) * 8, 0, 1);
      bead((frac(rand(k * 7 + i, 2) + i / bubbles) - 0.5) * 1.3 * r, y + deep * 0.6 + q * gap * 0.62, r * 0.55 * (rand(i, 5) - 0.1) * (1 - pen.flat), d, theme.dark ? [0.75, 0.8, 0.82] : [1, 1, 1], 1, 0.03);
    }
    const q = frac(run + k * 0.37);
    bead(-s * r * 0.87, y + deep - q * gap * 0.8, r * 0.3, S * 0.014 * clamp(Math.min(q, 1 - q) * 8, 0, 1), c);
  }
  if (n.p.mix) {
    const mix = n.p.mix as Share[];
    const each = Math.max(5, Math.min(12, Math.round(80 / count)));
    pen.dots(mix, count * each, Math.min(S * 0.015, deep * 0.45), (u, v, w, k) => {
      const t = (k % count) + 1;
      return [(t % 2 ? 1 : -1) * r * 0.11 + (u - 0.5) * r * 1.6, trayY(t, count) * S + deep * (0.3 + 0.4 * v), r * 0.8 * (0.4 + 0.5 * w)];
    }, e, (_u, _v, k) => {
      if (h.slot !== undefined) e[h.slot] = count > 1 ? (k % count) / (count - 1) : 0.5;
    });
  }
  const out: Box = [-r, -H, r, H];
  if (full) {
    const cx = COLUMN.cool * S;
    // Condenser: a cooled coil over a small drum. Reboiler: a heated one at the foot
    for (const [x, y, c, tone] of [[cx, 0.99 * S, cold, "cold"], [cx * 0.92, COLUMN.boil * S, hot, "hot"]] as const) {
      const R = S * 0.12;
      area(G.circle(x, y, R, pen.sides(24, 40)) as P2[], pale(c, theme.dark, 0.78), 1, 0.03);
      line([...(G.circle(x, y, R, 40) as P2[]), [x + R, y]], 2.25, "ink", 1, 0.06);
      line([[x - R * 1.35, y - R * 0.55], [x - R * 0.35, y - R * 0.55], [x - R * 0.1, y + R * 0.5], [x + R * 0.2, y - R * 0.5], [x + R * 0.45, y + R * 0.55], [x + R * 1.35, y + R * 0.55]], 3, tone, 1, 0.065);
      if (pen.solid > 0.004) {
        put(G.rod(pen.sides(20, 40)), along([x, y, 0], [0, 0, 1], 1, [2 * R, S * 0.36, 2 * R]), { color: pen.metal }, S * 0.02);
        for (const q of [-1, 1]) rod([x + q * R * 0.45, y, S * 0.16], [x + q * R * 0.45, y, S * 0.24], S * 0.03, { material: "copper", color: c });
      }
    }
    const [dw, dh] = [S * 0.15, S * 0.065];
    slab(cx, COLUMN.drum * S, 2 * dw, 2 * dh, page, 1, 0.03);
    slab(cx, COLUMN.drum * S - dh * 0.4, 2 * dw * 0.97, dh * 1.15, liquid(1), 1, 0.035);
    line([[cx - dw, COLUMN.drum * S - dh], [cx + dw, COLUMN.drum * S - dh], [cx + dw, COLUMN.drum * S + dh], [cx - dw, COLUMN.drum * S + dh], [cx - dw, COLUMN.drum * S - dh]], 2.25, "ink", 1, 0.06);
    rod([cx - dw, COLUMN.drum * S, 0], [cx + dw, COLUMN.drum * S, 0], dh * 1.3, { color: pen.metal });
    out[2] = 0.86 * S;
    out[3] = (COLUMN.top + 0.03) * S;
  }
  const [fx, fy] = placed(n, "feed", e)!.at;
  nozzle(pen, -Math.abs(fx), fy, -1, 0, S * 0.03);
  h.say(out, "bottom");
}

function drawAbsorber(h: Hand) {
  const { n, pen, num, S, run, e } = h;
  const { theme, line, slab, body, pool, rod, bead } = pen;
  const [r, H] = [0.24 * S, 0.85 * S];
  const inner = drum(r, H, r * 0.5, r * 0.5);
  body(inner);
  const wet = pale(theme.tones.cold, theme.dark, 0.45);
  pool(inner, -H + clamp(num(n.p.level, 0.4), 0, 1) * 0.3 * S, wet, h.kit.home());
  const [lo, hi] = [-0.5 * S, 0.5 * S];
  const parts = n.p.color ? 40 : 1;
  const step = (hi - lo) / parts;
  for (let k = 0; k < parts; k++) {
    const y = lo + step * (k + 0.5);
    const c = n.p.color ? h.tint((k + 0.5) / parts) : pale(theme.tones.ink, theme.dark, 0.82);
    slab(0, y, 2 * r * 0.985, step * 1.02, c, 1, 0.006);
    rod([0, y - step * 0.505, 0], [0, y + step * 0.505, 0], r * 0.93, { material: "white", color: c, alpha: 0.55, see: true });
  }
  // Rings that make a large wet surface
  const ring = theme.dark ? [0.4, 0.41, 0.41] as RGB : [0.72, 0.72, 0.7] as RGB;
  const [cols, rows] = [5, Math.round((hi - lo) / (r * 0.4))];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const k = j * cols + i;
    const x = ((i + 0.5 + (j % 2 ? 0.22 : -0.22)) / cols - 0.5) * 2 * r;
    const y = lo + ((j + 0.5) * (hi - lo)) / rows;
    const a = rand(k, 3) * Math.PI;
    const [dx, dy] = [Math.cos(a) * r * 0.12, Math.sin(a) * r * 0.12];
    line([[x - dx, y - dy], [x + dx, y + dy]], 3, "muted", 0.75, 0.016);
    const z = Math.sqrt(Math.max(0, r * r * 0.72 - x * x)) * (1 - 1.3 * rand(k, 6));
    rod([x - dx, y - dy, z], [x + dx, y + dy, z], r * 0.085, { material: "white", color: ring });
  }
  line([[-r, lo], [r, lo]], 2);
  line([[-r, hi], [r, hi]], 2);
  rod([0, lo - S * 0.008, 0], [0, lo, 0], r * 0.97, { color: pen.metal });
  // Liquid trickles down
  line([[r, 0.66 * S], [0, 0.66 * S], [0, 0.62 * S]], 2, "cold");
  rod([r, 0.66 * S, 0], [0, 0.66 * S, 0], S * 0.018, { color: pen.metal });
  rod([0, 0.6 * S, 0], [0, 0.66 * S, 0], S * 0.05, { color: pen.metal });
  for (let k = 0; k < 26; k++) {
    const q = frac(run * 0.35 + rand(k, 1));
    const x = (rand(k, 2) - 0.5) * 1.8 * r * Math.min(1, 0.3 + q * 6);
    bead(x, blend(0.6 * S, -0.6 * S, q), Math.sqrt(Math.max(0, r * r * 0.95 - x * x)) * (1 - 1.4 * rand(k, 8)), S * 0.016 * clamp(Math.min(q, 1 - q) * 14, 0, 1), theme.tones.cold);
  }
  // Gas rises: each species as dots, and fewer of the one that the liquid takes
  const gas = n.p.mix as Share[] | undefined;
  const at = (v: number) => frac(v + run * 0.3);
  if (gas) pen.dots(gas, 80, S * 0.021, (u, v, w) => {
    const q = at(v);
    const x = (u - 0.5) * 1.75 * r;
    return [x, blend(-0.64 * S, 0.7 * S, q), Math.sqrt(Math.max(0, r * r * 0.9 - x * x)) * (1.5 * w - 0.5)];
  }, e, (_u, v) => {
    if (h.slot !== undefined) e[h.slot] = clamp(at(v) * 1.34 - 0.14, 0, 1);
  });
  else for (let k = 0; k < 24; k++) {
    const q = frac(run * 0.3 + rand(k, 4));
    const x = (rand(k, 5) - 0.5) * 1.7 * r;
    bead(x, blend(-0.64 * S, 0.7 * S, q), Math.sqrt(Math.max(0, r * r * 0.9 - x * x)), S * 0.015 * clamp(Math.min(q, 1 - q) * 14, 0, 1), theme.tones.accent);
  }
  nozzle(pen, -r, -0.66 * S, -1, 0, S * 0.035);
  nozzle(pen, r, 0.66 * S, 1, 0, S * 0.025);
  h.say([-r, -H, r, H], "bottom");
}

function drawFlash(h: Hand) {
  const { n, pen, num, S, run, e } = h;
  const { theme, line, body, pool, bead, rod } = pen;
  const [r, H] = [0.27 * S, 0.55 * S];
  const inner = drum(r, H, r * 0.55, r * 0.55);
  body(inner);
  const y = -H + clamp(num(n.p.level, 0.4), 0, 1) * 1.7 * H * 0.6;
  pool(inner, y, n.p.color ? h.tint(0) : pale(h.tint(0), theme.dark, 0.42), h.kit.home());
  // The feed enters, and part of it leaves at once as vapour
  line([[-r, 0.06 * S], [-r * 0.35, 0.06 * S], [-r * 0.2, 0]], 2.5);
  rod([-r, 0.06 * S, 0], [-r * 0.35, 0.06 * S, 0], S * 0.03, { color: pen.metal });
  const low = Math.max(y, -H + S * 0.05);
  if (n.p.mix) pen.dots(n.p.mix, 40, S * 0.02, (u, v, w) => {
    const yy = blend(-H + S * 0.05, Math.max(-H + S * 0.06, y - S * 0.03), v);
    const x = (u * 2 - 1) * (radiusAt(inner, yy) - S * 0.03) + Math.sin(run + u * 40) * S * 0.006;
    return [x, yy, (w - 0.2) * r * 0.8];
  }, e);
    if (n.p.vapour) pen.dots(n.p.vapour, 26, S * 0.02, (u, v, w) => {
    const q = frac(v + run * 0.4);
    const yy = blend(low + S * 0.03, H * 0.93, q);
    return [(u * 2 - 1) * (radiusAt(inner, yy) - S * 0.03) * (q > 0.8 ? 1 - (q - 0.8) * 3 : 1), yy, (w - 0.2) * r * 0.7];
  }, e);
  else for (let k = 0; k < 14; k++) {
    const q = frac(run * 0.4 + rand(k, 1));
    bead((rand(k, 2) - 0.5) * 1.5 * r * (1 - q * 0.5), blend(low, H * 0.93, q), 0, S * 0.022 * clamp(Math.min(q, 1 - q) * 9, 0, 1), theme.dark ? [0.75, 0.8, 0.82] : [1, 1, 1]);
  }
  for (let k = 0; k < 5; k++) {
    const q = frac(run * 0.9 + k / 5);
    bead(-r * 0.2 + (rand(k, 6) - 0.4) * r * 0.5 * q, blend(0, low, q * q), 0, S * 0.016 * clamp(Math.min(q, 1 - q) * 9, 0, 1), theme.tones.cold);
  }
  nozzle(pen, -r, 0.06 * S, -1, 0, S * 0.035);
  h.say([-r, -H, r, H], "right");
}

function drawTee(h: Hand, split: boolean) {
  const { n, pen, num, S, e } = h;
  const { theme, line, area, rod, ball } = pen;
  const s = split ? -1 : 1;
  const [A, B] = [0.24 * S, 0.27 * S];
  const tones = (n.raw.tones as Tone[] | undefined) ?? ["cold", "hot"];
  const [a, b] = [theme.tones[tones[0]], theme.tones[tones[1] ?? "hot"]];
  const part = clamp(num(n.p.share, 0.5), 0, 1);
  const y = 0.17 * S;
  const ports: P2[] = [[-s * A, B], [-s * A, -B], [s * A, S * 0.05], [s * A, -S * 0.05]];
  const mixed = a.map((v, i) => v * part + b[i] * (1 - part)) as RGB;
  area([ports[0], ports[1], ports[3], ports[2]], split ? pale(a, theme.dark, 0.6) : pale(mixed, theme.dark, 0.6));
  if (!split && n.p.share) {
    // As wide as the share of each stream, until they are one
    const x0 = -A;
    pen.slab(x0 + S * 0.05, B - B * part, S * 0.1, 2 * B * part * 0.98, a, 1, 0.012);
    pen.slab(x0 + S * 0.05, -B + B * (1 - part), S * 0.1, 2 * B * (1 - part) * 0.98, b, 1, 0.012);
  }
  line([ports[0], ports[1], ports[3], ports[2], ports[0]]);
  const R = S * 0.045;
  const c0 = split ? pen.metal : a;
  const c1 = split ? pen.metal : b;
  const knee: V3 = [0, 0, 0];
  for (const [q, c, w] of [[1, c0, part], [-1, c1, 1 - part]] as const) {
    const x = -s * A;
    const k = n.p.share ? R * (0.6 + 0.8 * Math.sqrt(w)) : R;
    rod([x, q * y, 0], [x * 0.55, q * y, 0], k, { material: "white", color: split ? pen.metal : c });
    ball([x * 0.55, q * y, 0], k, split ? pen.metal : c);
    rod([x * 0.55, q * y, 0], knee, k, { material: "white", color: split ? pen.metal : c });
  }
  ball(knee, R * 1.5, pen.metal);
  rod(knee, [s * A, 0, 0], R * 1.15, { color: pen.metal });
  h.say([-A, -B, A, B], "bottom");
}

function drawMembraneUnit(h: Hand) {
  const { n, pen, num, S, run, e } = h;
  const { theme, line, slab, box, area, rod, page } = pen;
  const [A, B, D] = [0.7 * S, 0.24 * S, 0.22 * S];
  const my = -0.04 * S;
  const wet = n.p.color ? h.tint(0) : pale(h.tint(0), theme.dark, 0.6);
  area(G.rect(2 * A, 2 * B, S * 0.03, pen.sides(3, 6)) as P2[], page);
  slab(0, (B + my) / 2, 2 * A * 0.985, B - my - S * 0.02, wet, 1, 0.006);
  if (pen.solid > 0.004) {
    const wall = { color: pen.metal };
    box([0, 0, -D], [2 * A, 2 * B, S * 0.02], wall);
    for (const s of [-1, 1]) {
      box([0, s * B, 0], [2 * A, S * 0.02, 2 * D], wall);
      box([s * A, 0, 0], [S * 0.02, 2 * B, 2 * D], wall);
      box([0, s * B, D], [2 * A, S * 0.022, S * 0.012], { material: "copper", color: theme.tones.accent });
    }
    box([0, (B + my) / 2, 0], [2 * A * 0.98, B - my - S * 0.02, 2 * D * 0.96], { material: "water", color: wet, alpha: 0.45, see: true });
    box([0, my, 0], [2 * A * 0.98, S * 0.016, 2 * D * 0.98], { material: "white", color: pale(theme.tones.accent, theme.dark, 0.35), alpha: 0.9 });
  }
  const holes = 16;
  for (let k = 0; k < holes; k++) line([[blend(-A, A, (k + 0.26) / holes), my], [blend(-A, A, (k + 0.74) / holes), my]], 4, "accent", 1, 0.03);
  const feed = n.p.mix as Share[] | undefined;
  pen.dots(feed, 60, S * 0.02, (u, v, w) => {
    const x = frac(u + (run * 0.25 * S) / A);
    return [(x * 2 - 1) * A * 0.96, blend(my + S * 0.04, B - S * 0.03, v), (w - 0.3) * D * 1.2];
  }, e, (u) => {
    if (h.slot !== undefined) e[h.slot] = frac(u + (run * 0.25 * S) / A);
  });
  const through = (n.p.permeate as Share[] | undefined) ?? (feed ? undefined : null);
  if (through) pen.dots(through, 26, S * 0.02, (u, v, w) => {
    const q = frac(v + run * 0.4);
    return [blend((u * 2 - 1) * A * 0.92, 0, q ** 3), blend(my + S * 0.02, -B + S * 0.02, q), (w - 0.3) * D];
  }, e);
  line([...(G.rect(2 * A, 2 * B, S * 0.03, 4) as P2[]), [A, B - S * 0.03]]);
  h.say([-A, -B, A, B], "top");
}

function drawCrystalliser(h: Hand) {
  const { n, pen, num, S, run, e, kit } = h;
  const { theme, body, pool, box, slab } = pen;
  const [r, H] = [0.36 * S, 0.6 * S];
  const inner: P2[] = [[0, -0.68 * S], [0.045 * S, -0.68 * S], [r, -0.3 * S], [r, 0.42 * S], ...bow(0, 0.42 * S, r, 0.18 * S, Math.PI / 2, Math.PI, 6).slice(1)];
  body(inner);
  const top = blend(-0.5 * S, 0.4 * S, clamp(num(n.p.level, 0.75), 0, 1));
  pool(inner, top, n.p.color ? h.tint(0) : pale(h.tint(0), theme.dark, 0.5), kit.home(), { dip: S * 0.03 });
  const count = clamp(Math.round(num(n.p.crystals, 40)), 0, 200);
  const d = clamp(num(n.p.grain, 0.05 * S), 0, 0.3 * S);
  const c: RGB = theme.dark ? [0.82, 0.86, 0.88] : [1, 1, 1];
  const edge = theme.dark ? 0.0 : 0.45;
  for (let k = 0; k < count; k++) {
    // Crystals swirl, and sink towards the outlet
    const q = frac(run * (0.08 + 0.06 * rand(k, 3)) + rand(k, 1));
    const y = blend(top - d, -0.62 * S, q * (0.6 + 0.4 * rand(k, 8)));
    const R = Math.max(0, radiusAt(inner, y) - d * 0.75);
    const a = rand(k, 2) * 7 + run * 1.6 * (1 - q);
    const w = R * Math.sqrt(rand(k, 4));
    const s = d * (0.65 + 0.6 * rand(k, 6)) * clamp(Math.min(q, 1 - q) * 12, 0, 1);
    if (s < S * 0.004) continue;
    const [x, z] = [Math.cos(a) * w, Math.sin(a) * w];
    const t = a + rand(k, 5) * 3;
    if (pen.drawn > 0.004) {
      const m = Float64Array.of(Math.cos(t), Math.sin(t), 0, 0, -Math.sin(t), Math.cos(t), 0, 0, 0, 0, 1, 0, x, y, 0.03 * S, 1);
      const dark = theme.tones.cold;
      for (const [f_, col, up] of [[1, edge ? dark : c, 0], [0.74, c, 0.004 * S]] as const) kit.put(G.box(), pen.on(m, s * f_, s * f_, 0.004 * S, up), pen.drawn, 0, { rough: 0.5, metal: 0, glow: 1 }, col);
    }
    box([x, y, z], [s, s, s], { material: "white", color: c }, Float64Array.of(Math.cos(t), Math.sin(t), 0, 0, -Math.sin(t) * 0.7, Math.cos(t) * 0.7, 0.714, 0, Math.sin(t) * 0.714, -Math.cos(t) * 0.714, 0.7, 0, 0, 0, 0, 1));
  }
  pen.dots(n.p.mix, 44, S * 0.016, (u, v, w) => {
    const y = blend(-0.4 * S, top - S * 0.03, v);
    return [(u * 2 - 1) * (radiusAt(inner, y) - S * 0.04), y, (w - 0.2) * r * 0.8];
  }, e);
  stirrer(pen, H, -0.12 * S, r * 0.55, run);
  nozzle(pen, -r, 0.12 * S, -1, 0, S * 0.03);
  nozzle(pen, r, 0.12 * S, 1, 0, S * 0.03);
  h.say([-r, -0.68 * S, r, H], "right");
}

function drawFilter(h: Hand) {
  const { n, pen, num, S, run, e } = h;
  const { theme, line, slab, body, pool, bead, rod } = pen;
  const [r, H] = [0.34 * S, 0.44 * S];
  const inner = drum(r, H, r * 0.35, r * 0.35);
  body(inner);
  const cloth = -0.08 * S;
  const cake = clamp(num(n.p.cake, 0.3), 0, 1) * 0.26 * S;
  const wet = pale(theme.tones.cold, theme.dark, 0.45);
  const under = -H + clamp(num(n.p.level, 0.4), 0, 1) * (cloth + H - S * 0.05);
  pool(inner, under, wet, h.kit.home());
  // Cloudy above the cloth, clear below
  const slurry = Math.max(0.01 * S, 0.26 * S - cake) + 0.06 * S;
  const cloudy = n.p.color ? h.tint(1) : pale(theme.tones.moment, theme.dark, 0.55);
  slab(0, cloth + cake + slurry / 2, 2 * r * 0.97, slurry, cloudy, 1, 0.01);
  rod([0, cloth + cake, 0], [0, cloth + cake + slurry, 0], r * 0.95, { material: "water", color: cloudy, alpha: 0.5, see: true });
  const solid = pale(theme.tones.moment, theme.dark, 0.05);
  if (cake > S * 0.002) {
    slab(0, cloth + cake / 2, 2 * r * 0.98, cake, solid, 1, 0.016);
    rod([0, cloth, 0], [0, cloth + cake, 0], r * 0.96, { material: "concrete", color: solid });
  }
  line([[-r, cloth], [r, cloth]], 1.5);
  for (let k = 0; k < 10; k++) line([[blend(-r, r, (k + 0.28) / 10), cloth - S * 0.012], [blend(-r, r, (k + 0.72) / 10), cloth - S * 0.012]], 3.5, "accent");
  rod([0, cloth - S * 0.012, 0], [0, cloth, 0], r * 0.98, { material: "white", color: theme.tones.accent });
  for (let k = 0; k < 24; k++) {
    const q = frac(run * 0.25 + rand(k, 1));
    const x = (rand(k, 2) * 2 - 1) * r * 0.88;
    bead(x, blend(cloth + cake + slurry * 0.95, cloth + cake + S * 0.008, q), Math.sqrt(Math.max(0, r * r * 0.8 - x * x)) * (rand(k, 3) - 0.1), S * 0.014, solid);
  }
  for (let k = 0; k < 12; k++) {
    const q = frac(run * 0.7 + rand(k, 5));
    bead((rand(k, 6) * 2 - 1) * r * 0.8, blend(cloth - S * 0.02, Math.min(cloth - S * 0.02, under), q * q), 0, S * 0.013 * clamp(Math.min(q, 1 - q) * 9, 0, 1), theme.tones.cold);
  }
  pen.dots(n.p.mix, 30, S * 0.016, (u, v, w) => [(u * 2 - 1) * r * 0.9, blend(cloth + cake + S * 0.02, cloth + cake + slurry, v), w * r * 0.7], e);
  h.say([-r, -H, r, H], "right");
}

const barOf = (n: CNode, e: Env): [number, number] => (n.p.size ? [(n.p.size as Fn[])[0](e), (n.p.size as Fn[])[1](e)] : [1.4, 0.2]);
/** A bar cut into the shares of a mixture, each with its name. */
function drawShares(n: CNode, kit: Draw) {
  const { e, theme } = kit;
  const [W, H] = barOf(n, e);
  if (!(W > 0) || !(H > 0)) return;
  const pen = penOf(kit, H * 3);
  const mix = n.p.mix as Share[];
  const v = sharesOf(mix, e);
  const back = theme.dark ? [0.1, 0.105, 0.11] as RGB : [0.86, 0.87, 0.87] as RGB;
  const depth = H * (0.02 + 0.5 * (1 - kit.flat));
  const bar = (x: number, w: number, c: RGB, z = 0) => w > 1e-5 && kit.put(G.box(), pen.on(Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x + w / 2, 0, z, 1), w, H * (z ? 0.9 : 1), depth, 0), kit.alpha, 0, { rough: 0.48, metal: 0, glow: 0.3 + 0.7 * kit.flat }, c);
  bar(-W / 2, W, back);
  let x = -W / 2;
  // A name goes a line lower when the one before it leaves no room
  const row = kit.width * (kit.small ? 17 / 360 : 20 / 720);
  const ends = [-Infinity, -Infinity, -Infinity];
  mix.forEach((s, k) => {
    const w = v[k] * W;
    bar(x, w, theme.tones[s.tone], H * 0.06);
    const at = x + w / 2;
    const half = (s.name.length + (n.raw.values ? 5 : 0)) * row * 0.3;
    if (n.raw.names !== false && w > 0.004 * W) {
      const line = Math.max(0, ends.findIndex((q) => at - half > q));
      ends[line] = at + half;
      kit.say([at, -H * 0.75 - line * row * 1.15, 0], "bottom", n.p.words[k], { tone: s.tone, key: s.name });
    }
    x += w;
  });
  kit.words([0, H * 0.8, 0], (n.raw.side as string | undefined) ?? "top");
}

const DRAW: Record<string, (h: Hand) => void> = {
  tubeReactor: drawTube, distillation: drawColumn, absorber: drawAbsorber, flash: drawFlash, mixer: (h) => drawTee(h, false), divider: (h) => drawTee(h, true),
  membraneUnit: drawMembraneUnit, crystalliser: drawCrystalliser, filter: drawFilter,
};

// ------------------------------------------------------------------ the vocabulary

const UNIT: Fields = {
  size: expr("Scales the whole unit. 2 by default, as for pumps and reactors"),
  dir: one(["right", "left"], "Which way the flow goes. left mirrors the unit. right by default"),
  run: expr("How far it has run: moves what flows, falls and turns. t by default. A constant makes it stand still"),
  open: expr("In 3D: 1 has the front cut off so that the inside shows, 0 is closed. 1 by default"),
  side: side("Where its name stands"),
  opacity: expr("0 to 1"),
};
const MIX = mixField('Share of each species, 0 to 1: { "A": "CA/C0", "B": "1 - CA/C0" }. Drawn as dots, and 0.3 is 30 % of them. A sum below 1 leaves room for the solvent');
const ALONG = mixField('Share of each species at px, which runs from 0 at the inlet to 1 at the outlet: { "A": "exp(-k*tau*px)" }. Drawn as dots that travel along');
const PAINTED: Fields = { tone: one(TONES, "Of the liquid. cold by default"), ...SHADE };

export const processes: Vocab = {
  name: "Process units",
  types: {
    tubeReactor: {
      doc: "A tubular (plug flow) reactor, or with `packed` a bed of catalyst. `color` and `mix` may use px, the place from 0 at the inlet to 1 at the outlet. For a stirred tank take `reactor`. Ports: in, out, side.",
      fields: { ...UNIT, length: expr("1.6 times the size by default"), r: expr("Inner radius. 0.17 times the size by default"), packed: f("bool", "Filled with grains of catalyst"), grain: expr("Size of a grain"), plugs: expr("How many slices are marked and travel along, 6 by default"), jacket: expr("Heating (above 0) or cooling (below 0) around it. 0 hides it"), mix: ALONG, mixTones: MIX_TONES, dots: expr("How many dots a share of 1 has. Give vessels of the same volume the same number, and a reader can count"), ...PAINTED },
      locals: ["px"], role: "machine", tone: "cold", start: { size: 0.5 }, words: "pfr plug flow packed bed catalyst pipe",
    },
    distillation: {
      doc: "A distillation column with trays, a condenser with reflux at the top and a reboiler at the foot. `color` and `mix` may use px, the height from 0 at the lowest tray to 1 at the highest. Ports: feed, top (distillate), bottom; with `bare` also reflux and boilup.",
      fields: { ...UNIT, trays: expr("How many trays, 1 to 40. 8 by default"), feed: expr("The tray where the feed enters, counted from the foot. The middle one by default"), level: expr("How full the foot is, 0 to 1"), bare: f("bool", "Only the column, without condenser and reboiler"), mix: mixField('Share of each species in the liquid on the tray at height px: { "Light": "x(px)", "Heavy": "1 - x(px)" }'), mixTones: MIX_TONES, ...PAINTED },
      locals: ["px"], role: "machine", tone: "cold", start: { size: 0.32 }, words: "column tower rectification reflux reboiler",
    },
    absorber: {
      doc: "A packed column: gas rises, liquid trickles down and takes one species out. `mix` is the gas, and may use px, the height from 0 to 1. Ports: gasIn, gasOut, liquidIn, liquidOut.",
      fields: { ...UNIT, level: expr("How full the foot is, 0 to 1"), mix: mixField('Share of each species in the gas at height px: { "SO2": "y0*exp(-3*px)" }. Drawn as rising dots'), mixTones: MIX_TONES, ...PAINTED },
      locals: ["px"], role: "machine", tone: "cold", start: { size: 0.4 }, words: "scrubber packed tower stripper gas",
    },
    flash: {
      doc: "A flash drum: a hot feed parts into vapour above and liquid below. Ports: feed, vapour, liquid.",
      fields: { ...UNIT, level: expr("How full of liquid, 0 to 1"), mix: mixField('Share of each species in the liquid: { "A": "x", "B": "1 - x" }'), vapour: mixField('Share of each species in the vapour: { "A": "y", "B": "1 - y" }'), mixTones: MIX_TONES, ...PAINTED },
      role: "machine", tone: "cold", start: { size: 0.5 }, words: "separator drum vapour liquid equilibrium",
    },
    mixer: {
      doc: "Two streams become one. Ports: a (upper), b (lower), out.",
      fields: { ...UNIT, share: expr("Part of the flow that comes in at a, 0 to 1. Sets the widths"), tones: f("list", 'Tones of a and b, ["cold", "hot"] by default', { of: one(TONES), min: 2, max: 2 }) },
      role: "machine", tone: "cold", start: { size: 0.6 }, words: "tee junction blend",
    },
    divider: {
      doc: "One stream becomes two with the same composition. Ports: in, a (upper), b (lower).",
      fields: { ...UNIT, share: expr("Part of the flow that leaves at a, 0 to 1"), tones: f("list", "The first is the tone of the stream", { of: one(TONES), min: 1, max: 2 }) },
      role: "machine", tone: "cold", start: { size: 0.6 }, words: "splitter split tee recycle purge",
    },
    membraneUnit: {
      doc: "A membrane module: some species pass, the rest stays. `mix` may use px, from 0 at the feed to 1 at the end. Ports: feed, retentate, permeate. For the membrane of a cell take `membrane`.",
      fields: { ...UNIT, mix: mixField('Share of each species on the feed side at px: { "Salt": 0.2 }'), permeate: mixField('Share of each species that has passed: { "Salt": 0.01 }'), mixTones: MIX_TONES, ...PAINTED },
      locals: ["px"], role: "machine", tone: "cold", start: { size: 0.5 }, words: "reverse osmosis desalination ultrafiltration",
    },
    crystalliser: {
      doc: "A stirred vessel with a cone where crystals grow and sink. Ports: feed, liquid, vapour, crystals.",
      fields: { ...UNIT, level: expr("How full, 0 to 1"), crystals: expr("How many crystals, 0 to 200. 40 by default"), grain: expr("Their mean size, in units of the scene. 0.05 times the size by default"), mix: MIX, mixTones: MIX_TONES, ...PAINTED },
      role: "machine", tone: "cold", start: { size: 0.45 }, words: "crystallizer salt sugar solubility",
    },
    filter: {
      doc: "A filter: cloudy liquid above the cloth, a cake that grows on it, and clear liquid below. Ports: feed, filtrate, cake.",
      fields: { ...UNIT, cake: expr("Thickness of the cake, 0 to 1"), level: expr("How full the lower part is, 0 to 1"), mix: MIX, mixTones: MIX_TONES, ...PAINTED },
      role: "machine", tone: "cold", start: { size: 0.55 }, words: "cake filtrate slurry",
    },
    shares: {
      doc: "A bar cut into the shares of a mixture, with the names in their colours: the key to the dots of `mix`. Put it on a stream: \"at\": { \"above\": \"feed\" }, or type a place. Ports: left, right, top, bottom.",
      fields: { mix: req(mixField('Share of each species: { "A": "xA", "B": "1 - xA" }')), mixTones: MIX_TONES, size: f("point", "Width and height, [1.4, 0.2] by default"), names: f("bool", "false leaves out the names"), values: f("bool", "Adds the share in percent to each name"), side: side("Where its label stands. top by default"), opacity: expr("0 to 1") },
      start: { size: [0.6, 0.08], mix: { A: 0.6, B: 0.4 } }, words: "composition fraction stream bar",
    },
  },
  plan: () => (_, raw) => (TYPES.has(raw.type) && raw.type !== "mixer" && raw.type !== "divider" && (raw as Raw).run === undefined ? { ...raw, run: "t" } : raw),
  compile: (n, c) => {
    const { raw, type } = n;
    tonesOf(c.doc);
    for (const key of ["mix", "vapour", "permeate"]) if (raw[key]) n.p[key] = mixOf(raw[key], c, key);
    if (type === "shares") n.p.words = Object.entries((raw.mix ?? {}) as object).map(([k, x]) => c.say(raw.values ? `${k} {100*(${x}):2|%}` : k, "mix"));
  },
  ports: (n) => processPorts(n.type, n.raw),
  place: placed,
  draw: (n, kit) => {
    const { type, raw, p } = n;
    const { e } = kit;
    if (type === "shares") return drawShares(n, kit);
    const num = numOf(e);
    const S = num(p.size, 2);
    if (!(S > 0)) return;
    const flip = flipped(raw);
    const pen = penOf(kit, S, num(p.open, 1), flip ? FLIP : undefined);
    const slot = n.scope.slots.get("px");
    const tone = kit.theme.tones[(raw.tone as Tone | undefined) ?? "cold"];
    const plain = type === "tubeReactor" ? pale(tone, kit.theme.dark, 0.42) : tone;
    DRAW[type]({
      n, kit, pen, num, e, S, slot, run: num(p.run, 0), tint: shader(n, e, slot, plain),
      say: (b, d) => {
        const [at, s] = nameAt(raw, flip ? [-b[2], b[1], -b[0], b[3]] : b, S * 0.07, d);
        kit.words(at, s);
      },
    });
  },
};
