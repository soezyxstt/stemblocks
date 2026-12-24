/** Materials, the colours of meaning, and colour maps. Everything here is linear RGB. */
import type { MAPS, MATERIALS, TONES } from "./spec.ts";

export type RGB = [number, number, number];
export type Tone = (typeof TONES)[number];
export type MaterialName = (typeof MATERIALS)[number];
export type MapName = (typeof MAPS)[number];
export type Surface = { rough: number; metal: number; /** Shows its colour in any light */ glow: number };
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
  return l < 0.1 ? (c.map((v) => (v * (0.045 + 0.55 * l)) / l) as RGB) : c;
}
export const painted: Surface = { rough: 0.48, metal: 0, glow: 0.3 };

const tones = (t: Record<Tone, string>) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, rgb(v)])) as Record<Tone, RGB>;
export const light: Theme = {
  id: "light", dark: false,
  tones: tones({ ink: "#22282a", muted: "#8b9396", accent: "#c4491b", force: "#d1401a", reaction: "#0b7d6e", velocity: "#1f63c9", acceleration: "#b3246b", moment: "#8a6100", field: "#2a7fd0", current: "#c77700", hot: "#d2481c", cold: "#2b74c4", ok: "#2f8a4c", warn: "#b97700" }),
};
export const dark: Theme = {
  id: "dark", dark: true,
  tones: tones({ ink: "#e9edee", muted: "#8d9699", accent: "#ff8a5c", force: "#ff7a52", reaction: "#3fcfb8", velocity: "#6aa8ff", acceleration: "#f57bb4", moment: "#e0b13c", field: "#63b3f5", current: "#f5b041", hot: "#ff7f50", cold: "#66aef5", ok: "#62c983", warn: "#efb04a" }),
};

const stops: Record<MapName, RGB[]> = Object.fromEntries(Object.entries({
  thermal: ["#1f5fae", "#4f9bd6", "#a9cfe3", "#f0e2cf", "#f0a978", "#dd6233", "#a92e10"],
  signed: ["#1d5fb4", "#6ba3dc", "#c4d5e0", "#e6e6e2", "#efc6ac", "#df7f4d", "#b83a12"],
  depth: ["#16324f", "#1b5e7e", "#2a8c8c", "#69b578", "#c6d267", "#f4e48b"],
  phase: ["#c4491b", "#c9a227", "#3f9b57", "#2b74c4", "#8d4fa8", "#c4491b"],
}).map(([k, v]) => [k, v.map(rgb)])) as Record<MapName, RGB[]>;

/** The colour of s, from 0 to 1. */
export function colorAt(map: MapName, s: number, out: Float32Array | number[] = [0, 0, 0], at = 0): RGB {
  const c = stops[map];
  const x = Number.isFinite(s) ? (map === "phase" ? s - Math.floor(s) : Math.min(1, Math.max(0, s))) * (c.length - 1) : 0;
  const i = Math.min(c.length - 2, Math.floor(x));
  const f = x - i;
  for (let k = 0; k < 3; k++) out[at + k] = c[i][k] + (c[i + 1][k] - c[i][k]) * f;
  return out as unknown as RGB;
}
/** The map as a CSS gradient, for keys. */
export const gradientOf = (map: MapName): string => `linear-gradient(90deg, ${stops[map].map(hex).join(", ")})`;
