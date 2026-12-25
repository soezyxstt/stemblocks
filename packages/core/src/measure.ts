/**
 * Reader measuring tools (ruler and protractor) on true-to-scale scenes.
 * Honest by construction: offered only when `view.scale` declares a real length unit,
 * always measures in a known 3D plane (named in 3D), and allocates nothing while stowed.
 */
import { project, ray, type Camera } from "./camera.ts";
import type { Theme } from "./look.ts";
import { clamp, cross, dot, len, sub, unit, type V3 } from "./math.ts";
import type { Item, LineItem } from "./scene.ts";
import type { Face, Issue, MeasurePlane, MeasureTool, StemDoc } from "./types.ts";
import { parseUnit, sameDim } from "./units.ts";

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul3 = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];

const METRE = parseUnit("m")!;
const EMPTY: Item[] = [];
const NODE_ID = "__measure";

/** Validated scene calibration for measuring tools. */
export type SceneScale = {
  per: number;
  unit: string;
  plane: MeasurePlane;
  at: number;
};

/** Active measuring plane in world coordinates. */
export type ActivePlane = {
  plane: MeasurePlane;
  /** Origin point on the plane. */
  origin: V3;
  /** Unit normal to the plane. */
  normal: V3;
  /** First in-plane axis (e.g. +x). */
  u: V3;
  /** Second in-plane axis (e.g. +y or -z). */
  v: V3;
  /** Axis labels for Δ components (e.g. ["x", "y"] or ["x", "z"]). */
  axes: readonly [string, string];
};

/** A point in the scene that a measuring handle can softly snap to. */
export type SnapPoint = { at: V3; node: string };

/** Current geometry of the ruler or protractor in world coordinates. */
export type MeasurePoints = {
  /** First point of the ruler, or first ray end of the protractor. */
  a: V3;
  /** Second point of the ruler, or second ray end of the protractor. */
  b: V3;
  /** Vertex of the protractor (unused for ruler). */
  o: V3;
  /** Optional snapped node names for spoken feedback. */
  snapA: string | null;
  snapB: string | null;
  snapO: string | null;
};

/** Returns the validated scale of a document, or null when measuring tools must not be offered. */
export function scaleOf(doc: StemDoc): SceneScale | null {
  const s = doc.view?.scale;
  if (!s || typeof s.unit !== "string" || !s.unit.trim()) return null;
  const u = parseUnit(s.unit);
  if (!u || !sameDim(u.d, METRE.d)) return null;
  const per = s.per === undefined ? 1 : s.per;
  if (!Number.isFinite(per) || !(per > 0)) return null;
  const plane: MeasurePlane = s.plane ?? (Math.abs(doc.view?.flat?.pitch ?? 0) >= 45 ? "xz" : "xy");
  const at = s.at !== undefined && Number.isFinite(s.at) ? s.at : 0;
  return { per, unit: s.unit.trim(), plane, at };
}

/** Validates `view.scale` in `check.ts`. */
export function measureIssues(doc: StemDoc): Issue[] {
  const s = doc.view?.scale;
  if (!s) return [];
  const out: Issue[] = [];
  const u = typeof s.unit === "string" ? parseUnit(s.unit) : null;
  if (!u) {
    out.push({ level: "error", path: "view.scale.unit", message: `The unit "${s.unit}" is not known`, hint: 'Use a length unit such as "m", "cm" or "mm"' });
  } else if (!sameDim(u.d, METRE.d)) {
    out.push({ level: "error", path: "view.scale.unit", message: `"${s.unit}" is not a unit of length`, hint: 'Use a length unit such as "m", "cm" or "mm"' });
  }
  if (s.per !== undefined && (!Number.isFinite(s.per) || !(s.per > 0))) {
    out.push({ level: "error", path: "view.scale.per", message: "`per` must be a positive number", hint: "Give how many physical units equal one scene unit, such as 1 or 10" });
  }
  return out;
}

/** Builds an orthonormal basis for a coordinate plane at coordinate `at` along its normal. */
export function planeBasis(plane: MeasurePlane, at = 0): ActivePlane {
  if (plane === "xz") return { plane, origin: [0, at, 0], normal: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1], axes: ["x", "z"] };
  if (plane === "yz") return { plane, origin: [at, 0, 0], normal: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0], axes: ["z", "y"] };
  return { plane: "xy", origin: [0, 0, at], normal: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], axes: ["x", "y"] };
}

/**
 * Picks the active measuring plane for this camera. Uses `scale.plane` unless the view looks
 * nearly edge-on to it (for example Front on an xz table), in which case it switches honestly
 * to the plane facing the camera through `cam.center`.
 */
export function activePlaneOf(scale: SceneScale, cam: Camera, face: Face | null): ActivePlane {
  const base = planeBasis(scale.plane, scale.at);
  if (Math.abs(dot(cam.dir, base.normal)) >= 0.16) return base;
  if (face === "front") return planeBasis("xy", cam.center[2]);
  if (face === "top") return planeBasis("xz", cam.center[1]);
  if (face === "side") return planeBasis("yz", cam.center[0]);
  // Pick whichever coordinate plane faces the camera most squarely
  const [dx, dy, dz] = [Math.abs(cam.dir[0]), Math.abs(cam.dir[1]), Math.abs(cam.dir[2])];
  if (dy >= dx && dy >= dz) return planeBasis("xz", cam.center[1]);
  if (dx >= dy && dx >= dz) return planeBasis("yz", cam.center[0]);
  return planeBasis("xy", cam.center[2]);
}

/** Projects any 3D point orthogonally onto the active measuring plane. */
export function projectToPlane(p: V3, pl: ActivePlane): V3 {
  const d = dot(sub(p, pl.origin), pl.normal);
  return sub(p, mul3(pl.normal, d));
}

/** Intersects the camera ray through normalized screen `(nx, ny)` with the active measuring plane. */
export function hitPlane(cam: Camera, pl: ActivePlane, nx: number, ny: number): V3 | null {
  const { from, dir } = ray(cam, nx, ny);
  const denom = dot(dir, pl.normal);
  if (Math.abs(denom) < 1e-4) return null;
  const s = dot(sub(pl.origin, from), pl.normal) / denom;
  if (s <= 0) return null;
  return add(from, mul3(dir, s));
}

/** Initial ruler endpoints placed cleanly across the middle of the current view on `pl`. */
export function defaultPoints(cam: Camera, pl: ActivePlane): MeasurePoints {
  const mid = hitPlane(cam, pl, 0.5, 0.5) ?? projectToPlane(cam.center, pl);
  const half = cam.width * 0.18;
  const a = add(mid, mul3(pl.u, -half));
  const b = add(mid, mul3(pl.u, half));
  const o = add(mid, mul3(pl.v, -half * 0.45));
  return { a, b, o, snapA: null, snapB: null, snapO: null };
}

/** Initial protractor points (vertex + 60° opening) placed cleanly in the middle of the view. */
export function defaultProtractor(cam: Camera, pl: ActivePlane): MeasurePoints {
  const mid = hitPlane(cam, pl, 0.5, 0.52) ?? projectToPlane(cam.center, pl);
  const arm = cam.width * 0.22;
  const a = add(mid, mul3(pl.u, arm));
  const b = add(mid, add(mul3(pl.u, arm * 0.5), mul3(pl.v, arm * 0.8660254)));
  return { o: mid, a, b, snapA: null, snapB: null, snapO: null };
}

/** Collects snap candidate points from visible scene items, projected onto `pl`. */
export function snapPointsOf(items: readonly Item[], cam: Camera, pl: ActivePlane): SnapPoint[] {
  const out: SnapPoint[] = [];
  const maxR = cam.width * 0.35;
  for (const it of items) {
    if (it.node === NODE_ID) continue;
    if (it.t === "mesh") {
      if (it.pale) continue;
      for (let k = 0; k < it.n && out.length < 240; k++) {
        if (it.c[k * 4 + 3] < 0.08) continue;
        const o = k * 16;
        const sx = Math.hypot(it.m[o], it.m[o + 1], it.m[o + 2]);
        const sy = Math.hypot(it.m[o + 4], it.m[o + 5], it.m[o + 6]);
        const sz = Math.hypot(it.m[o + 8], it.m[o + 9], it.m[o + 10]);
        if (it.geo.r * Math.max(sx, sy, sz) > maxR) continue;
        out.push({ at: projectToPlane([it.m[o + 12], it.m[o + 13], it.m[o + 14]], pl), node: it.node });
      }
    } else if (it.t === "line" && !it.pale && it.c[3] >= 0.1 && it.p.length >= 6 && it.p.length <= 24) {
      out.push({ at: projectToPlane([it.p[0], it.p[1], it.p[2]], pl), node: it.node });
      const e = it.p.length - 3;
      out.push({ at: projectToPlane([it.p[e], it.p[e + 1], it.p[e + 2]], pl), node: it.node });
    }
  }
  return out;
}

/** Returns the closest snap point within `pxLimit` pixels of `(px, py)` on screen, or null. */
export function nearestSnap(pts: readonly SnapPoint[], cam: Camera, w: number, h: number, px: number, py: number, pxLimit: number): SnapPoint | null {
  let best: SnapPoint | null = null;
  let low = pxLimit;
  for (const pt of pts) {
    const p = project(cam, ...pt.at);
    if (p[2] <= 0) continue;
    const d = Math.hypot(p[0] * w - px, p[1] * h - py);
    if (d < low) {
      low = d;
      best = pt;
    }
  }
  return best;
}

/** True physical reading of the ruler in document units. */
export function rulerReading(a: V3, b: V3, scale: SceneScale, pl: ActivePlane) {
  const d = sub(b, a);
  const dist = len(d) * scale.per;
  const du = Math.abs(dot(d, pl.u)) * scale.per;
  const dv = Math.abs(dot(d, pl.v)) * scale.per;
  const diagonal = dist > 1e-9 && du > dist * 0.05 && dv > dist * 0.05;
  return { d, dist, du, dv, diagonal };
}

/** True interior angle of the protractor in degrees [0, 180]. */
export function protractorReading(o: V3, a: V3, b: V3, pl: ActivePlane) {
  const va = sub(a, o);
  const vb = sub(b, o);
  const la = len(va);
  const lb = len(vb);
  if (la < 1e-9 || lb < 1e-9) return { deg: 0, rad: 0, right: false, start: 0, sweep: 0, la, lb };
  const ua = mul3(va, 1 / la);
  const ub = mul3(vb, 1 / lb);
  const cos = clamp(dot(ua, ub), -1, 1);
  const rad = Math.acos(cos);
  const deg = (rad * 180) / Math.PI;
  const a0 = Math.atan2(dot(ua, pl.v), dot(ua, pl.u));
  const a1 = Math.atan2(dot(ub, pl.v), dot(ub, pl.u));
  let sweep = a1 - a0;
  while (sweep > Math.PI) sweep -= Math.PI * 2;
  while (sweep < -Math.PI) sweep += Math.PI * 2;
  return { deg, rad, right: Math.abs(deg - 90) <= 0.5, start: a0, sweep, la, lb };
}

/** Nice physical tick spacing (1, 2, 5 × 10^k) giving roughly 4 to 14 ticks along `span`. */
function niceStep(span: number): number {
  if (!(span > 0) || !Number.isFinite(span)) return 1;
  const raw = span / 8;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * pow;
}

/**
 * Builds cased 3D/2D `LineItem`s for the active measuring tool using the same visual language
 * as `dimension` and `angle` in `scene.ts`. Returns a shared empty array when stowed.
 */
export function measureItems(
  tool: MeasureTool | null,
  pts: MeasurePoints | null,
  scale: SceneScale | null,
  pl: ActivePlane,
  cam: Camera,
  theme: Theme,
): Item[] {
  if (!tool || !pts || !scale) return EMPTY;
  const out: Item[] = [];
  const u = cam.width / 100;
  const ink = theme.tones.ink;
  const muted = theme.tones.muted;
  const line = (coords: readonly number[], width: number, rgb = ink, alpha = 1, dash: boolean | number = false, casing = true) => {
    const p = Float32Array.from(coords);
    // Same cased measuring-line look as `dimension` and `angle` in scene.ts
    if (casing) {
      out.push({
        t: "line",
        node: NODE_ID,
        p,
        col: Float32Array.from(coords, () => (theme.dark ? 0.01 : 0.9)),
        c: [rgb[0], rgb[1], rgb[2], alpha * 0.9],
        width: width + 3,
        dash: false,
        over: true,
      });
    }
    const item: LineItem = {
      t: "line",
      node: NODE_ID,
      p,
      c: [rgb[0], rgb[1], rgb[2], alpha],
      width,
      dash,
      over: true,
    };
    out.push(item);
  };

  if (tool === "ruler") {
    const { a, b } = pts;
    const d = sub(b, a);
    const L = len(d);
    if (L < 1e-6) return out;
    const dir = mul3(d, 1 / L);
    const perp = unit(cross(pl.normal, dir));
    const endTick = mul3(perp, u * 1.9);

    // Subtle orthogonal Δ guides when measuring diagonally
    const duScene = dot(d, pl.u);
    const dvScene = dot(d, pl.v);
    if (Math.abs(duScene) > L * 0.05 && Math.abs(dvScene) > L * 0.05) {
      const corner = add(a, mul3(pl.u, duScene));
      line([...a, ...corner, ...b], 1.1, muted, 0.5, true, false);
    }

    // Main cased line and end ticks (matching `dimension` in scene.ts)
    line([...a, ...b], 1.75, ink, 0.95);
    line([...sub(a, endTick), ...add(a, endTick)], 1.5, ink, 0.95);
    line([...sub(b, endTick), ...add(b, endTick)], 1.5, ink, 0.95);

    // Graduation ticks at round physical intervals
    const physLen = L * scale.per;
    const stepPhys = niceStep(physLen);
    const stepScene = stepPhys / scale.per;
    const count = Math.floor(L / stepScene - 1e-6);
    if (count >= 1 && count <= 24) {
      for (let i = 1; i <= count; i++) {
        const at = add(a, mul3(dir, i * stepScene));
        const tall = i % 5 === 0 ? u * 1.25 : u * 0.75;
        line([...at, ...add(at, mul3(perp, tall))], 1.1, ink, 0.65);
      }
    }
    return out;
  }

  // Protractor: two rays, circular arc (matching `angle` in scene.ts), degree ticks, and 90° square
  const { o, a, b } = pts;
  const r = protractorReading(o, a, b, pl);
  if (r.la > 1e-6) line([...o, ...a], 1.6, ink, 0.95);
  if (r.lb > 1e-6) line([...o, ...b], 1.6, ink, 0.95);
  if (r.la < 1e-6 || r.lb < 1e-6 || Math.abs(r.sweep) < 1e-4) return out;

  const arcR = clamp(Math.min(r.la, r.lb) * 0.45, u * 4.5, u * 15);
  const ptAt = (ang: number, rad = arcR): V3 =>
    add(o, add(mul3(pl.u, Math.cos(ang) * rad), mul3(pl.v, Math.sin(ang) * rad)));

  if (r.right) {
    // Classic right-angle square corner
    const sq = arcR * 0.48;
    const p1 = ptAt(r.start, sq);
    const p2 = ptAt(r.start + r.sweep, sq);
    const pMid = add(o, add(sub(p1, o), sub(p2, o)));
    line([...p1, ...pMid, ...p2], 1.5, ink, 0.9);
  }

  const segs = Math.max(8, Math.ceil(Math.abs(r.sweep) / 0.08));
  const arcCoords: number[] = [];
  for (let k = 0; k <= segs; k++) {
    const p = ptAt(r.start + (r.sweep * k) / segs);
    arcCoords.push(p[0], p[1], p[2]);
  }
  line(arcCoords, 1.75, ink, 0.95);

  // Subtle 15° tick marks along the swept arc
  const dir = Math.sign(r.sweep) || 1;
  const totalDeg = Math.abs(r.deg);
  for (let d = 15; d < totalDeg - 2; d += 15) {
    const ang = r.start + dir * ((d * Math.PI) / 180);
    const tickIn = d % 45 === 0 ? arcR * 0.84 : arcR * 0.9;
    line([...ptAt(ang, tickIn), ...ptAt(ang, arcR)], 1.1, ink, 0.55);
  }
  return out;
}
