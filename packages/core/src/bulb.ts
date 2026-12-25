/** A lamp that stands alone. Its light can be read three ways: the glass, the halo, and rays that get longer. */
import { axisBase, BASE, disc, metal, num, piece, trace } from "./brush.ts";
import type { Env } from "./expr.ts";
import { expr, freeTone, one, side } from "./form.ts";
import * as G from "./geo.ts";
import { materials, painted, type RGB, type Surface, type Tone } from "./look.ts";
import { clamp } from "./math.ts";
import type { CNode, Draw, End, NodeType } from "./vocab.ts";

const OFF_LIGHT: RGB = [0.5, 0.54, 0.57], OFF_DARK: RGB = [0.16, 0.18, 0.2];
const WARM: RGB = [1, 0.6, 0.06], PALE: RGB = [1, 0.86, 0.5];
const RAY_LIGHT: RGB = [0.62, 0.3, 0.0];
const NOW: RGB = [0, 0, 0];
const GLOW: Surface = { rough: 0.6, metal: 0, glow: 1 };
const HALO: Surface = { ...GLOW, halo: true };
const RAYS = 12;
/** The wire in the glass, for a radius of 1 */
const WIRE = [-0.3, -1, -0.34, -0.1, -0.2, 0.22, -0.07, -0.08, 0.07, 0.22, 0.2, -0.08, 0.34, 0.2, 0.3, -1];

export const BULB_PORTS = ["center", "base", "top", "bottom", "left", "right"] as const;
const foot = (n: CNode): number => (n.raw.socket === "none" ? 0 : n.raw.socket === "up" ? 1 : -1);
const radius = (n: CNode, e: Env) => Math.max(0.01, num(n.p.r, e, 0.35));
/** Where the socket ends, in radii from the middle of the glass */
const END = 1.72;

export function bulbPlace(n: CNode, port: string | undefined, e: Env): End | null {
  const r = radius(n, e), s = foot(n);
  switch (port) {
    case undefined: case "center": return { at: [0, 0, 0], r };
    case "base": return { at: [0, (s || -1) * r * (s ? END : 1), 0], out: [0, s || -1, 0] };
    case "top": return { at: [0, r * (s > 0 ? END : 1), 0], out: [0, 1, 0] };
    case "bottom": return { at: [0, -r * (s < 0 ? END : 1), 0], out: [0, -1, 0] };
    case "left": return { at: [-r, 0, 0], out: [-1, 0, 0] };
    case "right": return { at: [r, 0, 0], out: [1, 0, 0] };
  }
  return null;
}

export function drawBulb(n: CNode, kit: Draw): void {
  const { e, theme, alpha, flat } = kit;
  if (alpha < 0.004) return;
  const r = radius(n, e), s = foot(n);
  const p = clamp(num(n.p.power, e, 1), 0, 2);
  // The glass follows the root of the power, because the eye sees weak light well. Halo and rays tell more of the difference
  const lit = Math.sqrt(p), reach = p ** 0.75, full = Math.min(1, lit);
  const tone = kit.tone ?? (n.raw.tone as Tone | undefined);
  const off = theme.dark ? OFF_DARK : OFF_LIGHT;
  const white = clamp((p - 0.6) / 1.4, 0, 1);
  for (let k = 0; k < 3; k++) {
    const hot = tone ? theme.tones[tone][k] : WARM[k] + (PALE[k] - WARM[k]) * white;
    NOW[k] = off[k] + (hot - off[k]) * Math.min(1, p * 1.4);
  }
  const light = tone ? theme.tones[tone] : WARM;
  const ball = G.ball(kit.sides(24, 40));
  const drawn = flat > 0.5;

  // The halo is behind the glass in the drawing and around it in the round
  if (p > 0.004) for (let k = 0; k < 2; k++) {
    const w = 2 * r * (1.12 + (k ? 0.95 : 0.5) * reach);
    piece(kit, ball, kit.m, 0, 0, drawn ? -r * 1.2 - 0.01 * k : 0, w, w, drawn ? 0.02 : w, drawn ? GLOW : HALO, light, alpha * (k ? 0.16 : 0.24) * full, 0, 0, true);
  }
  piece(kit, ball, kit.m, 0, 0, 0, 2 * r, 2 * r, 2 * r, { ...painted, glow: 0.25 + 0.75 * Math.min(1, p) }, NOW, alpha * (drawn ? 1 : 0.55 + 0.4 * full));

  if (s) {
    const base = axisBase(kit.m, "y", BASE);
    const steel = metal(kit, "steel");
    piece(kit, disc(24), base, 0, 0, s * r * 1.08, r * 0.5, r * 0.5, r * 0.34, painted, theme.tones.muted);
    // Three turns of its thread
    for (let k = 0; k < 3; k++) piece(kit, disc(24), base, 0, 0, s * r * (1.31 + 0.13 * k), r * 0.42, r * 0.42, r * 0.09, materials.steel, steel);
    piece(kit, disc(20), base, 0, 0, s * r * 1.5, r * 0.36, r * 0.36, r * 0.44, materials.steel, steel);
  }
  // A lamp that is off shows its wire, and one that is on hides it in its light
  const wire = home(kit), flip = s > 0 ? -1 : 1, z = drawn ? r * 1.05 : 0;
  for (let k = 0; k < WIRE.length; k += 2) {
    wire.pts[k] = WIRE[k] * r * 0.9;
    wire.pts[k + 1] = Math.max(-0.92, WIRE[k + 1]) * r * flip;
  }
  if (r > 0.12) trace(kit, wire.pts, z, alpha * (drawn ? 1 - 0.55 * full : 1), 1.6, "ink", false, p > 0.3 && !tone ? RAY_LIGHT : undefined);

  // Rays: longer for more power, and none for a lamp that is off
  if (lit < 0.12) return void words(n, kit, r, s);
  const [a, b] = [r * 1.2, r * (1.24 + 0.85 * reach)];
  for (let k = 0; k < RAYS; k++) {
    const u = (k / RAYS) * Math.PI * 2;
    const [x, y] = [Math.sin(u), Math.cos(u)];
    // The socket is in the way of one
    if (s && y * s > 0.8) continue;
    wire.ray[0] = a * x; wire.ray[1] = a * y; wire.ray[2] = b * x; wire.ray[3] = b * y;
    trace(kit, wire.ray, z, alpha * Math.min(1, 0.3 + lit * 0.7), 2, "ink", false, tone ? theme.tones[tone] : theme.dark ? PALE : RAY_LIGHT);
  }
  words(n, kit, r, s);
}
const home = (kit: Draw): { pts: number[]; ray: number[] } => {
  const h = kit.home() as { pts?: number[]; ray?: number[] };
  h.pts ??= WIRE.map(() => 0);
  h.ray ??= [0, 0, 0, 0];
  return h as { pts: number[]; ray: number[] };
};
function words(n: CNode, kit: Draw, r: number, s: number) {
  if (!n.label) return;
  const at = (n.raw.side as string | undefined) ?? "bottom";
  // Outside the longest rays, so that the words do not move with the light
  const far = r * 2.25;
  kit.words([at === "right" ? far : at === "left" ? -far : 0, at === "top" ? (s > 0 ? r * END : far) + 0.05 : at === "bottom" ? -(s < 0 ? r * END : far) - 0.05 : 0, 0], at);
}

export const bulb: NodeType = {
  doc: "A lamp that stands alone, with a glow, a halo and rays that follow its power. For two ends and a symbol in a circuit use `lamp`. Its place is the middle of the glass. Ports: center, base, top, bottom, left, right.",
  start: { r: 0.35, power: 1 },
  words: "lamp light glow shine lantern brightness",
  fields: {
    power: expr("Its power as a share of the full one: \"P/P0\". 1 by default, 0 is off, and up to 2 it gets whiter"),
    r: expr("Radius of the glass, 0.35 by default"),
    socket: one(["down", "up", "none"], "Which way its socket points. down by default, up for a lamp that hangs"),
    tone: freeTone("Colour of its light. Warm white by default"),
    side: side("Where the label stands, below by default"),
    opacity: expr("0 to 1"),
    label: { t: "text", doc: "Words next to it" },
    labelSize: { t: "number", doc: "Size of its words, 1 by default" },
  },
};
