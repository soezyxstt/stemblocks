/** Kinds of valves and tanks, and the thin lines of a flow sheet. plant.ts draws its general forms, and asks here for the special ones. */
import { bent, type Kit } from "./circuit.ts";
import type { Fn } from "./expr.ts";
import * as G from "./geo.ts";
import { painted, type Surface, type Tone } from "./look.ts";
import { along, clamp, compose, len, mul, sub, type M4, type V3 } from "./math.ts";
import { lengthOf, onWay } from "./place.ts";
import { bow, frac, pale, penOf, type P2 } from "./apparatus.ts";

export const VALVES = ["gate", "globe", "ball", "check", "control", "relief"] as const;
export const TANKS = ["closed", "storage", "open", "sphere"] as const;

/** A valve in the frame of its flow, half as long as A and half as high as B. `open` is 0 to 1. */
export function drawValve(kind: string, A: number, B: number, open: number, S: number, kit: Kit, local: M4): void {
  const pen = penOf(kit, S, 1, local);
  const { line, area, spot, rod, box, body, theme, page, put } = pen;
  const { ink } = theme.tones;
  const o = clamp(open, 0, 1);
  // Flat: the two triangles, dark when the valve is shut, as on a flow sheet
  for (const s of [-1, 1]) {
    const tri: P2[] = [[0, 0], [s * A, B], [s * A, -B]];
    area(tri, page);
    if (o < 1) area(tri, ink, 1 - o, 0.01);
    line([[0, 0], ...tri.slice(1), [0, 0]]);
  }
  const top = B * 1.25;
  if (kind === "globe" || kind === "control") spot(0, 0, B * 0.3, ink);
  if (kind === "ball") {
    spot(0, 0, B * 0.42, ink, 1, 0.045);
    spot(0, 0, B * 0.32, page, 1, 0.052);
  }
  if (kind === "gate" || kind === "globe" || kind === "ball") {
    line([[0, 0], [0, top]]);
    line(kind === "ball" ? [[0, top], [A * 0.75, top]] : [[-A * 0.45, top], [A * 0.45, top]], 3);
  } else if (kind === "control") {
    line([[0, 0], [0, top]]);
    const dome = bow(0, top, A * 0.6, B * 0.75, Math.PI / 2, Math.PI, 8);
    const cap: P2[] = [...dome, ...[...dome].reverse().slice(1).map(([x, y]): P2 => [-x, y])];
    area(cap, page);
    line([...cap, cap[0]]);
  } else if (kind === "relief") {
    line([[0, 0], ...Array.from({ length: 9 }, (_, k): P2 => [(k % 2 ? 1 : -1) * A * 0.22 * (k && k < 8 ? 1 : 0), B * (0.3 + 0.14 * k)])]);
  } else line([[-A * 0.7, top * 0.95], [A * 0.7, top * 0.95], [A * 0.45, top * 1.12]], 2);
  if (!(pen.solid > 0.004)) return;
  // In the round: a body cut open along the flow, with the part that shuts it. The turned outlines stand up, so the bore is laid along x
  const R = B * 0.62;
  const steel = pen.metal;
  const shell = { material: "steel" as const, color: steel };
  const lying: M4 = Float64Array.of(0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  penOf(kit, S, 1, mul(local, lying)).body([[R, -A], [R, -A * 0.5], [B * 0.95, -A * 0.4], [B * 0.95, A * 0.4], [R, A * 0.5], [R, A]], { look: shell, thick: B * 0.16, fill: null, w: 0 });
  const brass = { material: "brass" as const };
  const flange = (x: number) => put(G.lathe([[R, -B * 0.09], [B * 1.05, -B * 0.09], [B * 1.05, B * 0.09], [R, B * 0.09], [R, -B * 0.09]], 0, Math.PI * 2, pen.sides(20, 44)), along([x, 0, 0], [1, 0, 0], 1, [1, 1, 1]), shell);
  flange(-A);
  flange(A);
  const stem = kind === "control" ? B * 1.9 : B * 1.7;
  if (kind === "gate") {
    const lift = o * B * 1.35;
    box([0, lift, 0], [A * 0.16, 1.85 * B, 1.5 * B], brass);
    rod([0, lift + B * 0.9, 0], [0, stem + lift * 0.4, 0], B * 0.09, shell);
    rod([0, stem + lift * 0.4 - B * 0.05, 0], [0, stem + lift * 0.4 + B * 0.05, 0], B * 0.6, { material: "iron" });
  } else if (kind === "ball") {
    const m = compose([0, 0, 0], [0, ((1 - o) * Math.PI) / 2, 0], [1, 1, 1]);
    const hole = B * 0.5;
    const ring = bow(0, 0, B * 0.86, B * 0.86, Math.asin(hole / (B * 0.86)), Math.PI - Math.asin(hole / (B * 0.86)), 12);
    put(G.lathe([...ring, [hole, ring[0][1]], ring[0]].map(([x, y]): P2 => [x, y]), 0, Math.PI * 2, pen.sides(20, 44)), mul(m, along([0, 0, 0], [1, 0, 0], 1, [1, 1, 1])), brass);
    rod([0, B * 0.8, 0], [0, stem, 0], B * 0.1, shell);
    box([A * 0.4 * o, stem, A * 0.4 * (1 - o)], [Math.max(B * 0.2, A * o), B * 0.12, Math.max(B * 0.2, A * (1 - o))], { material: "iron" });
  } else if (kind === "check") {
    const a = -o * 1.15;
    const hinge = compose([-A * 0.1, B * 0.75, 0], [0, 0, a + Math.PI], [1, 1, 1]);
    put(G.rod(pen.sides(16, 36)), mul(hinge, along([0, B * 0.75, 0], [1, 0, 0], 1, [B * 1.4, B * 0.14, B * 1.4])), brass);
  } else {
    // A plug that sits in a wall with a hole
    const lift = o * B * 0.55;
    for (const s of [-1, 1]) box([s * A * 0.27, -B * 0.05 + (s > 0 ? B * 0.5 : -B * 0.5), -B * 0.3], [B * 0.12, B * 0.95, B * 1.1], shell);
    box([0, -B * 0.08, -B * 0.55], [A * 0.55, B * 0.12, B * 0.6], shell);
    rod([0, lift, 0], [0, lift + B * 0.24, 0], B * 0.42, brass);
    rod([0, lift, 0], [0, stem, 0], B * 0.1, shell);
    if (kind === "control") {
      const cap = bow(0, stem, A * 0.75, B * 0.6, Math.PI / 2, Math.PI, 8);
      put(G.lathe([[0, stem], ...cap], 0, Math.PI * 2, pen.sides(20, 44)), move0, { material: "iron" });
    } else if (kind === "relief") put(G.coil(6, pen.sides(4, 8), pen.sides(10, 20)), along([0, B * 1.35, 0], [0, 1, 0], 1, [B * 0.7, B * 1.1, B * 0.7]), shell);
    else rod([0, stem - B * 0.05, 0], [0, stem + B * 0.05, 0], B * 0.6, { material: "iron" });
  }
}
const move0: M4 = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);

/** A storage tank with a roof, an open tank or a sphere on legs, w and h from the middle. */
export function drawTank(kind: string, w: number, h: number, level: number, S: number, kit: Kit, home: object, tone: Tone): void {
  const pen = penOf(kit, S, 1);
  const { line, rod, body, pool, theme, metal } = pen;
  const water = pale(kit.shade ?? theme.tones[tone], theme.dark, 0.45);
  const look = { color: metal };
  let inner: P2[];
  let top = h;
  if (kind === "sphere") {
    const r = Math.min(w, h) * 0.98;
    inner = bow(0, 0, r, r, 0, Math.PI, 20);
    top = r;
    for (const s of [-1, 1]) {
      line([[s * r * 0.72, -r * 0.7], [s * r * 0.8, -h * 1.12]], 2.25);
      for (const q of [-1, 1]) rod([s * r * 0.7, -r * 0.3, q * r * 0.7], [s * r * 0.74, -h * 1.12, q * r * 0.74], S * 0.02, look);
    }
    line([[-w, -h * 1.12], [w, -h * 1.12]], 2.25);
  } else {
    const wall = kind === "open" ? h : h * 0.72;
    inner = [[0, -h], [w * 0.97, -h], [w * 0.97, wall]];
    top = wall;
    if (kind === "storage") inner.push([0, h]);
  }
  const floor = inner[0][1];
  body(inner, { look });
  if (level > 0.004) pool(inner, floor + (top - floor) * clamp(level, 0, 1), water, home, { tone });
}

/** A thin line of a flow sheet: it ends in an arrow head, and marks go along it. */
export function drawFlowline(way: V3[], num: (f: Fn | undefined, d: number) => number, p: Record<string, Fn | undefined>, tone: Tone, size: number, kit: Kit): void {
  const { theme, sides, flat } = kit;
  const r = num(p.r, size * 0.02);
  if (!(r > 0) || way.length < 2 || !way.flat().every(Number.isFinite)) return;
  const c = kit.shade ?? (tone === "ink" && !theme.dark ? theme.tones.ink : theme.tones[tone]);
  const whole = lengthOf(way);
  const head = Math.min(r * 8, whole * 0.5);
  const end = way.at(-1)!;
  const { at: neck } = onWay(way, whole - head);
  // The line stops in the head, or it would stick out of the tip
  const cut: V3[] = [];
  let run = 0;
  for (let k = 0; k < way.length; k++) {
    if (k) run += len(sub(way[k], way[k - 1]));
    if (run < whole - head * 0.9) cut.push(way[k]);
  }
  cut.push(onWay(way, whole - head * 0.8).at);
  const look: Surface = { ...painted, glow: 0.3 + 0.7 * flat };
  const path = bent(cut, r * 4, sides(2, 5));
  const key = `flowline${sides(6, 12)},${r.toFixed(4)}|${path.map((q) => q.map((x) => x.toFixed(3)).join()).join(";")}`;
  kit.put(G.shape(key, () => G.wire(path, sides(6, 12), r, false)), kit.m, kit.alpha, 0, look, c);
  kit.put(G.cone(sides(12, 24)), mul(kit.m, along(neck, sub(end, neck), 1, [r * 5.5, head, r * 5.5])), kit.alpha, 0, look, c);
  const gap = r * 26;
  const n = Math.max(1, Math.min(80, Math.round((whole - head) / gap)));
  const moved = num(p.moved, 0);
  for (let k = 0; k < n; k++) {
    const s = frac(k / n + moved / (whole - head || 1)) * (whole - head);
    const big = r * 2 * clamp(Math.min(s, whole - head - s) / (r * 3), 0, 1);
    if (big < r * 1.02) continue;
    const q = onWay(way, s).at;
    kit.put(G.ball(sides(8, 16)), mul(kit.m, compose([q[0], q[1], q[2] + r * 0.3], [0, 0, 0], [2 * big, 2 * big, 2 * big])), kit.alpha, 0, look, c);
  }
}
