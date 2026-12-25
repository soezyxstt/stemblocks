/**
 * Interactive hands for the ruler and protractor: reuses the same 44 px ring handles,
 * pointer capture, keyboard stepping, readout pill, and spoken directions (`tiphands.ts`).
 * Allocates nothing and runs zero work while stowed.
 */
import { project, type Camera } from "./camera.ts";
import type { Theme } from "./look.ts";
import { clamp, sub, type V3 } from "./math.ts";
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul3 = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
import {
  activePlaneOf,
  defaultPoints,
  defaultProtractor,
  hitPlane,
  measureItems,
  nearestSnap,
  projectToPlane,
  protractorReading,
  rulerReading,
  scaleOf,
  snapPointsOf,
  type ActivePlane,
  type MeasurePoints,
  type SnapPoint,
} from "./measure.ts";
import type { Item } from "./scene.ts";
import type { Stem } from "./stem.ts";
import { fmt, pick, withUnit } from "./text.ts";
import { TIP_WORDS, wayOf, type TipWords } from "./tiphands.ts";
import type { MeasurePlane, MeasureTool } from "./types.ts";

export type MeasureWords = TipWords & {
  ruler: string;
  protractor: string;
  rulerStart: string;
  rulerEnd: string;
  protractorVertex: string;
  protractorArmA: string;
  protractorArmB: string;
  planeXY: string;
  planeXZ: string;
  planeYZ: string;
  snappedTo: string;
};

export const MEASURE_WORDS: MeasureWords = {
  ...TIP_WORDS,
  ruler: "Ruler",
  protractor: "Protractor",
  rulerStart: "Ruler start",
  rulerEnd: "Ruler end",
  protractorVertex: "Protractor vertex",
  protractorArmA: "First arm",
  protractorArmB: "Second arm",
  planeXY: "xy plane",
  planeXZ: "xz plane",
  planeYZ: "yz plane",
  snappedTo: "snapped to {part}",
};

type Role = "a" | "b" | "o";
type Hand = { el: HTMLElement; role: Role; said: string };
type Held = { hand: Hand; id: number; x: number; y: number; dx: number; dy: number; moved: boolean; start: MeasurePoints; touch: boolean };

const planeWord = (p: MeasurePlane, w: MeasureWords): string =>
  p === "xz" ? w.planeXZ : p === "yz" ? w.planeYZ : w.planeXY;

const EMPTY_ITEMS: Item[] = [];

export function mountMeasure(stem: Stem, host: HTMLElement, own?: Partial<MeasureWords>) {
  const words: MeasureWords = { ...MEASURE_WORDS, ...own };
  let layer: HTMLDivElement | null = null;
  let tag: HTMLSpanElement | null = null;
  const hands = new Map<Role, Hand>();
  let held: Held | null = null;
  let lastTool: MeasureTool | null = null;
  let lastVersion = -1;
  let pts: MeasurePoints | null = null;
  let cam: Camera = stem.camera();
  let activePlane: ActivePlane | null = null;
  let snaps: SnapPoint[] = [];
  let [w, h] = [1, 1];

  const ensureLayer = () => {
    if (layer && layer.isConnected) return;
    layer = document.createElement("div");
    layer.dataset.slot = "stem-measure-layer";
    tag = document.createElement("span");
    tag.dataset.slot = "stem-tip-value";
    tag.dataset.measureRead = "";
    tag.setAttribute("aria-hidden", "true");
    tag.hidden = true;
    layer.append(tag);
    host.append(layer);
  };

  const clearDOM = () => {
    if (held) {
      held = null;
      stem.grip(false);
    }
    for (const q of hands.values()) q.el.remove();
    hands.clear();
    layer?.remove();
    layer = null;
    tag = null;
  };

  const pointOf = (role: Role): V3 => (role === "a" ? pts!.a : role === "b" ? pts!.b : pts!.o);
  const snapNameOf = (role: Role): string | null => (role === "a" ? pts!.snapA : role === "b" ? pts!.snapB : pts!.snapO);

  const nodeLabel = (id: string | null): string => {
    if (!id) return "";
    const raw = stem.block.flat.nodes[id];
    const about = raw && ((raw as { label?: unknown }).label ?? raw.about);
    if (typeof about === "string" || (about && typeof about === "object")) {
      const s = pick(about as Parameters<typeof pick>[0], stem.locale).replace(/\$/g, "").split(/[.:](?:\s|$)/)[0].trim();
      if (s) return s;
    }
    return id;
  };

  const spot = (e: PointerEvent): [number, number] => {
    const r = host.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const screenOf = (p: V3): [number, number] | null => {
    const q = project(cam, ...p);
    return q[2] > 0 ? [q[0] * w, q[1] * h] : null;
  };

  const setPoint = (role: Role, next: V3, snapNode: string | null) => {
    if (!pts) return;
    if (role === "o") {
      const delta = sub(next, pts.o);
      pts = {
        o: next,
        a: add(pts.a, delta),
        b: add(pts.b, delta),
        snapO: snapNode,
        snapA: null,
        snapB: null,
      };
    } else if (role === "a") {
      pts = { ...pts, a: next, snapA: snapNode };
    } else {
      pts = { ...pts, b: next, snapB: snapNode };
    }
    stem.touch();
  };

  const down = (hand: Hand) => (e: PointerEvent) => {
    e.stopPropagation();
    if (e.button !== 0 || held || !pts) return;
    const [x, y] = spot(e);
    const p = screenOf(pointOf(hand.role));
    held = {
      hand,
      id: e.pointerId,
      x,
      y,
      dx: p ? x - p[0] : 0,
      dy: p ? y - p[1] : 0,
      moved: false,
      start: { ...pts },
      touch: e.pointerType === "touch",
    };
    hand.el.setPointerCapture(e.pointerId);
    hand.el.dataset.held = "";
    stem.grip(true);
  };

  const move = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id || !activePlane || !pts) return;
    e.stopPropagation();
    const [x, y] = spot(e);
    if (!held.moved) {
      if (Math.hypot(x - held.x, y - held.y) < 4) return;
      held.moved = true;
    }
    const tx = clamp(x - held.dx, 4, w - 4);
    const ty = clamp(y - held.dy, 4, h - 4);
    const snapHit = !e.shiftKey ? nearestSnap(snaps, cam, w, h, tx, ty, held.touch ? 18 : 14) : null;
    if (snapHit) {
      setPoint(held.hand.role, snapHit.at, snapHit.node);
      return;
    }
    const hit = hitPlane(cam, activePlane, tx / w, ty / h);
    if (hit) setPoint(held.hand.role, hit, null);
  };

  const up = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id) return;
    e.stopPropagation();
    delete held.hand.el.dataset.held;
    held = null;
    stem.grip(false);
    stem.touch();
  };

  const key = (role: Role) => (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      host.closest<HTMLElement>('[data-slot="stem-scene"]')?.focus();
      stem.setMeasure(null);
      return;
    }
    if (!pts || !activePlane) return;
    const sx = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const sy = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
    if (!sx && !sy) return;
    e.preventDefault();
    e.stopPropagation();
    const step = cam.width * (e.shiftKey ? 0.05 : 0.01);
    // Align arrow keys with the screen directions projected onto the active plane
    const cur = pointOf(role);
    const p0 = screenOf(cur);
    if (p0) {
      const px = clamp(p0[0] + sx * (step / cam.width) * w, 4, w - 4);
      const py = clamp(p0[1] - sy * (step / cam.width) * w, 4, h - 4);
      const hit = hitPlane(cam, activePlane, px / w, py / h);
      if (hit) {
        setPoint(role, hit, null);
        return;
      }
    }
    const delta = add(mul3(activePlane.u, sx * step), mul3(activePlane.v, sy * step));
    setPoint(role, add(cur, delta), null);
  };

  const labelFor = (tool: MeasureTool, role: Role): string => {
    if (tool === "ruler") return role === "a" ? words.rulerStart : words.rulerEnd;
    return role === "o" ? words.protractorVertex : role === "a" ? words.protractorArmA : words.protractorArmB;
  };

  const handOf = (tool: MeasureTool, role: Role): Hand => {
    const old = hands.get(role);
    if (old) {
      old.el.setAttribute("aria-label", labelFor(tool, role));
      return old;
    }
    ensureLayer();
    const el = document.createElement("span");
    el.dataset.slot = "stem-measure-hand";
    el.dataset.role = role === "o" ? "vertex" : role;
    for (const [k, v] of Object.entries({ role: "slider", tabindex: "0", "aria-valuemin": "0", "aria-valuemax": "100", "aria-label": labelFor(tool, role) })) {
      el.setAttribute(k, v);
    }
    const hand: Hand = { el, role, said: "" };
    el.addEventListener("pointerdown", down(hand));
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("keydown", key(role));
    layer!.append(el);
    hands.set(role, hand);
    return hand;
  };

  const syncState = (at: Camera) => {
    const tool = stem.asking ? null : stem.snap.measure;
    const scale = scaleOf(stem.block.doc);
    if (!tool || !scale) {
      if (lastTool !== null || hands.size || layer) clearDOM();
      lastTool = null;
      pts = null;
      activePlane = null;
      return null;
    }
    const nextPlane = activePlaneOf(scale, at, stem.snap.face);
    const reset = tool !== lastTool || stem.snap.version !== lastVersion || !pts;
    if (reset) {
      lastTool = tool;
      lastVersion = stem.snap.version;
      pts = tool === "ruler" ? defaultPoints(at, nextPlane) : defaultProtractor(at, nextPlane);
      // Clear stale role handles when switching between ruler (a,b) and protractor (o,a,b)
      for (const [r, q] of hands) {
        if (tool === "ruler" && r === "o") {
          q.el.remove();
          hands.delete(r);
        }
      }
    } else if (activePlane && (activePlane.plane !== nextPlane.plane || activePlane.origin[0] !== nextPlane.origin[0] || activePlane.origin[1] !== nextPlane.origin[1] || activePlane.origin[2] !== nextPlane.origin[2])) {
      // Plane switched (e.g. reader clicked Front/Top/Side): re-project points cleanly onto the new plane
      pts = {
        a: projectToPlane(pts!.a, nextPlane),
        b: projectToPlane(pts!.b, nextPlane),
        o: projectToPlane(pts!.o, nextPlane),
        snapA: null,
        snapB: null,
        snapO: null,
      };
    }
    activePlane = nextPlane;
    return { tool, scale, plane: nextPlane, pts: pts! };
  };

  return {
    /** 3D/2D cased lines for the active tool. Zero allocation when stowed. */
    items(theme: Theme, at: Camera): Item[] {
      const s = syncState(at);
      if (!s) return EMPTY_ITEMS;
      return measureItems(s.tool, s.pts, s.scale, s.plane, at, theme);
    },

    /** Positions the 44 px handles and readout pill after painting. Zero work when stowed. */
    draw(sceneItems: readonly Item[], at: Camera, size: [number, number]): void {
      cam = at;
      [w, h] = size;
      const s = syncState(at);
      if (!s) return;
      ensureLayer();
      snaps = snapPointsOf(sceneItems, at, s.plane);
      const { tool, scale, plane } = s;
      const roles: Role[] = tool === "ruler" ? ["a", "b"] : ["o", "a", "b"];
      const in3D = stem.deep >= 0.5;
      const planeTag = in3D ? planeWord(plane.plane, words) : "";

      let pillText = "";
      let spokenBase = "";
      let anchor: V3;
      let valNow = 0;

      if (tool === "ruler") {
        const r = rulerReading(s.pts.a, s.pts.b, scale, plane);
        valNow = +r.dist.toPrecision(3);
        const main = withUnit(fmt(r.dist, 3, stem.locale), scale.unit);
        const comps = r.diagonal
          ? `Δ${plane.axes[0]} ${withUnit(fmt(r.du, 3, stem.locale), scale.unit)}  Δ${plane.axes[1]} ${withUnit(fmt(r.dv, 3, stem.locale), scale.unit)}`
          : "";
        pillText = [main, comps, planeTag].filter(Boolean).join("\n");
        const dirWords = wayOf(r.d, words, stem.locale);
        spokenBase = [main, dirWords, comps, planeTag].filter(Boolean).join(". ");
        anchor = mul3(add(s.pts.a, s.pts.b), 0.5);
      } else {
        const r = protractorReading(s.pts.o, s.pts.a, s.pts.b, plane);
        valNow = Math.round(r.deg * 10) / 10;
        const main = `${fmt(r.deg, r.deg < 10 ? 2 : 3, stem.locale)}°`;
        pillText = [main, planeTag].filter(Boolean).join("\n");
        spokenBase = [main, planeTag].filter(Boolean).join(". ");
        // Place pill just outside the midpoint of the protractor arc
        const midAng = r.start + r.sweep / 2;
        const offset = Math.max(at.width * 0.09, Math.min(r.la, r.lb) * 0.52);
        anchor = add(s.pts.o, add(mul3(plane.u, Math.cos(midAng) * offset), mul3(plane.v, Math.sin(midAng) * offset)));
      }

      for (const role of roles) {
        const hand = handOf(tool, role);
        const p = screenOf(pointOf(role));
        hand.el.hidden = !p && held?.hand !== hand;
        if (!p) continue;
        hand.el.style.transform = `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px) translate(-50%, -50%)`;
        const sn = snapNameOf(role);
        hand.el.toggleAttribute("data-snap", !!sn);
        const snapNote = sn ? words.snappedTo.replace("{part}", nodeLabel(sn)) : "";
        const said = [spokenBase, snapNote].filter(Boolean).join(". ");
        if (said !== hand.said) {
          hand.said = said;
          hand.el.setAttribute("aria-valuetext", said);
          hand.el.setAttribute("aria-valuenow", String(valNow));
        }
      }

      // Position readout pill cleanly inside the scene, avoiding every handle ring
      const ap = screenOf(anchor);
      if (!ap || !tag) {
        if (tag) tag.hidden = true;
        return;
      }
      if (tag.textContent !== pillText) tag.textContent = pillText;
      tag.hidden = false;
      const [tw, th] = [tag.offsetWidth, tag.offsetHeight];
      const handlePts = roles.map((r) => screenOf(pointOf(r))).filter((q): q is [number, number] => !!q);
      const candidates: [number, number][] = [
        [ap[0] - tw / 2, ap[1] - th - 16],
        [ap[0] - tw / 2, ap[1] + 20],
        [ap[0] + 24, ap[1] - th / 2],
        [ap[0] - tw - 24, ap[1] - th / 2],
        [ap[0] - tw / 2, ap[1] - th - 36],
        [ap[0] - tw / 2, ap[1] + 36],
      ];
      const pad = 22;
      const score = (x: number, y: number): number => {
        let hit = 0;
        for (const hp of handlePts) {
          const ox = Math.max(0, Math.min(x + tw, hp[0] + pad) - Math.max(x, hp[0] - pad));
          const oy = Math.max(0, Math.min(y + th, hp[1] + pad) - Math.max(y, hp[1] - pad));
          hit += ox * oy;
        }
        return hit;
      };
      let bestX = clamp(candidates[0][0], 4, Math.max(4, w - tw - 4));
      let bestY = clamp(candidates[0][1], 4, Math.max(4, h - th - 4));
      let bestHit = score(bestX, bestY);
      for (let i = 1; i < candidates.length && bestHit > 0; i++) {
        const cx = clamp(candidates[i][0], 4, Math.max(4, w - tw - 4));
        const cy = clamp(candidates[i][1], 4, Math.max(4, h - th - 4));
        const hVal = score(cx, cy);
        if (hVal < bestHit) {
          bestHit = hVal;
          bestX = cx;
          bestY = cy;
        }
      }
      tag.style.transform = `translate(${bestX.toFixed(1)}px, ${bestY.toFixed(1)}px)`;
    },

    off(): void {
      clearDOM();
    },
  };
}
