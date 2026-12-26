/** Materials, the colours of meaning, and colour maps. Everything here is linear RGB. */
import type { FINISHES, MAPS, MATERIALS, TONES } from "./form.ts";

export type RGB = [number, number, number];
export type Tone = (typeof TONES)[number];
export type MaterialName = (typeof MATERIALS)[number];
export type MapName = (typeof MAPS)[number];
export type Surface = { rough: number; metal: number; /** Shows its colour in any light */ glow: number; /** Light around a lamp and not a thing: it fades to nothing at its edge */ halo?: boolean; /** How far it is on its way to a drawing, 0 to 1. At 1 nothing mirrors in it. The scene sets it */ paper?: number };
export type Theme = { id: string; dark: boolean; tones: Record<Tone, RGB> };

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const srgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
export const rgb = (hex: string): RGB => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255)) as RGB;
export const hex = (c: readonly number[]) => "#" + [0, 1, 2].map((i) => Math.round(Math.min(1, Math.max(0, srgb(c[i]))) * 255).toString(16).padStart(2, "0")).join("");

type Material = Surface & { color: RGB; alpha: number };
const made = (color: string, rough: number, metal: number, alpha = 1): Material => ({ color: rgb(color), rough, metal, alpha, glow: 0 });
export const materials: Record<MaterialName, Material> = {
  aluminium: made("#cdd1d0", 0.3, 0.86), steel: made("#e8ebea", 0.17, 0.94), iron: made("#53575a", 0.4, 0.72), graphite: made("#2b2d2d", 0.5, 0.25),
  copper: made("#cf5a2b", 0.27, 0.8), brass: made("#d0a748", 0.27, 0.84), white: made("#f1f1ed", 0.42, 0), glass: made("#ffffff", 0.05, 0, 0.13),
  water: made("#6cb2d8", 0.06, 0, 0.34), rubber: made("#1f2121", 0.85, 0), concrete: made("#bdbab2", 0.92, 0), wood: made("#ba8a58", 0.62, 0),
};
/** Black metal is lost on a dark page, so there it is a little lighter. */
export function onDark(c: RGB): RGB {
  const l = 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2];
  return l < 0.1 ? (c.map((v) => (v * (0.08 + 0.2 * l)) / l) as RGB) : c;
}
export const painted: Surface = { rough: 0.48, metal: 0, glow: 0.3 };

/** How a surface takes the light, whatever its colour */
export const finishes: Record<(typeof FINISHES)[number], Surface> = {
  matt: { rough: 0.95, metal: 0, glow: 0 }, satin: { rough: 0.48, metal: 0, glow: 0.12 }, polished: { rough: 0.12, metal: 0, glow: 0.12 },
  metal: { rough: 0.24, metal: 0.86, glow: 0 }, glow: { rough: 0.6, metal: 0, glow: 1 },
};
export function finishOf(x: unknown): Surface | undefined {
  if (typeof x === "string") return finishes[x as keyof typeof finishes];
  if (typeof x !== "object" || !x) return undefined;
  const q = x as Partial<Surface>;
  const part = (v: number | undefined, or: number) => Math.min(1, Math.max(0, v ?? or));
  return { rough: Math.max(0.03, part(q.rough, 0.48)), metal: part(q.metal, 0), glow: part(q.glow, 0) };
}

const tones = (t: Record<Tone, string>) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, rgb(v)])) as Record<Tone, RGB>;
export const light: Theme = {
  id: "light", dark: false,
  tones: tones({ ink: "#22282a", muted: "#8b9396", accent: "#c4491b", force: "#c8102e", reaction: "#0b7d6e", velocity: "#1f63c9", acceleration: "#b3246b", moment: "#8a6100", field: "#2a7fd0", current: "#c77700", hot: "#d05d00", cold: "#2b74c4", ok: "#2f8a4c", warn: "#b97700" }),
};
export const dark: Theme = {
  id: "dark", dark: true,
  tones: tones({ ink: "#e9edee", muted: "#8d9699", accent: "#ff8a5c", force: "#ff5f6b", reaction: "#3fcfb8", velocity: "#6aa8ff", acceleration: "#f57bb4", moment: "#e0b13c", field: "#63b3f5", current: "#f5b041", hot: "#ff983a", cold: "#66aef5", ok: "#62c983", warn: "#efb04a" }),
};

const stops: Record<MapName, RGB[]> = Object.fromEntries(Object.entries({
  thermal: ["#1f5fae", "#4f9bd6", "#a9cfe3", "#f0e2cf", "#f0a978", "#dd6233", "#a92e10"],
  signed: ["#1d5fb4", "#6ba3dc", "#c4d5e0", "#e6e6e2", "#efc6ac", "#df7f4d", "#b83a12"],
  depth: ["#16324f", "#1b5e7e", "#2a8c8c", "#69b578", "#c6d267", "#f4e48b"],
  phase: ["#c4491b", "#c9a227", "#3f9b57", "#2b74c4", "#8d4fa8", "#c4491b"],
}).map(([k, v]) => [k, v.map(rgb)])) as Record<MapName, RGB[]>;
stops.incandescent = Array.from({ length: 23 }, (_, i) => glowing(800 + 100 * i));

/**
 * The colour of a hot black body in K, as bright as a screen allows. Up to about 1900 K it also gets
 * brighter, from the first dark red, because a colour alone would not show which body is hotter.
 */
function glowing(T: number): RGB {
  let [X, Y, Z] = [0, 0, 0];
  const lobe = (l: number, m: number, a: number, b: number) => Math.exp(-0.5 * ((l - m) * (l < m ? a : b)) ** 2);
  // The eye by Wyman, Sloan and Shirley (2013), the light by Planck
  for (let l = 380; l <= 780; l += 5) {
    const power = l ** -5 / (Math.exp(1.4388e7 / (l * T)) - 1);
    X += power * (1.056 * lobe(l, 599.8, 0.0264, 0.0323) + 0.362 * lobe(l, 442, 0.0624, 0.0374) - 0.065 * lobe(l, 501.1, 0.049, 0.0382));
    Y += power * (0.821 * lobe(l, 568.8, 0.0213, 0.0247) + 0.286 * lobe(l, 530.9, 0.0613, 0.0322));
    Z += power * (1.217 * lobe(l, 437, 0.0845, 0.0278) + 0.681 * lobe(l, 459, 0.0385, 0.0725));
  }
  const c = [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z].map((v) => Math.max(0, v));
  const bright = Math.min(1, 0.12 + 0.88 * Math.max(0, (T - 800) / 1100) ** 1.4);
  const top = Math.max(...c);
  return c.map((v) => (v / top) * bright) as RGB;
}

/** An own map as one word: "@0 #ffffff,0.2 #7fb4d8,1 #123a63". */
export const mapText = (m: readonly (string | readonly [number, string])[]): string => `@${m.map((x, i) => (typeof x === "string" ? `${i / (m.length - 1)} ${x}` : `${x[0]} ${x[1]}`)).join()}`;
/** How many steps an own map is cut into, when its colours do not stand at equal distances */
const STEPS = 256;
const own = new Map<string, RGB[]>();
function stopsOf(map: string): RGB[] {
  const had = Object.hasOwn(stops, map) ? stops[map as MapName] : own.get(map);
  if (had) return had;
  const at = map.startsWith("@") ? map.slice(1).split(",").map((q) => q.split(" ")).map(([s, c]) => ({ s: +s, c: rgb(c) })) : [];
  if (at.length < 2) return stops.thermal;
  const even = at.every((q, i) => Math.abs(q.s - i / (at.length - 1)) < 1e-9);
  const out = even ? at.map((q) => q.c) : Array.from({ length: STEPS + 1 }, (_, i) => {
    const s = i / STEPS;
    const k = Math.max(1, at.findIndex((q) => q.s >= s));
    const [a, b] = [at[k - 1], at[k]];
    const f = (s - a.s) / (b.s - a.s);
    return a.c.map((v, j) => v + (b.c[j] - v) * f) as RGB;
  });
  if (own.size > 200) own.clear();
  own.set(map, out);
  return out;
}

/** The colour of s, from 0 to 1. */
export function colorAt(map: MapName, s: number, out: Float32Array | number[] = [0, 0, 0], at = 0): RGB {
  const c = stops[map] ?? stopsOf(map);
  const x = Number.isFinite(s) ? (map === "phase" ? s - Math.floor(s) : Math.min(1, Math.max(0, s))) * (c.length - 1) : 0;
  const i = Math.min(c.length - 2, Math.floor(x));
  const f = x - i;
  for (let k = 0; k < 3; k++) out[at + k] = c[i][k] + (c[i + 1][k] - c[i][k]) * f;
  return out as unknown as RGB;
}
/** The map as a CSS gradient, for keys. */
export const gradientOf = (map: MapName): string => {
  // An own map has its colours at places of its own
  const at = map.startsWith("@") ? map.slice(1).split(",").map((q) => q.split(" ")).map(([s, c]) => `${c} ${+(+s * 100).toFixed(2)}%`) : stopsOf(map).map(hex);
  return `linear-gradient(90deg, ${at.join(", ")})`;
};
