/** The ring of a zoom lens in a hand: a pointer, a finger or the arrow keys move it along the object, and the parameter behind `on` follows. */
import type { Block } from "./block.ts";
import { project, type Camera } from "./camera.ts";
import { copyEnv, type Fn } from "./expr.ts";
import { roundOf } from "./loupe.ts";
import type { V3 } from "./math.ts";
import { snapped, type Program, type Sim } from "./model.ts";
import type { Item } from "./scene.ts";
import type { Stem } from "./stem.ts";
import { told } from "./shown.ts";
import { fmt, pick, plain } from "./text.ts";
import { stepped, type Grip } from "./tip.ts";
import type { CNode } from "./vocab.ts";

export type LoupeWords = { lens: string; limit: string };
export const LOUPE_WORDS: LoupeWords = { lens: "Zoom lens", limit: "limit" };
export type Ring = { node: CNode; on: Fn[]; grip: Grip; /** What has to be worked out again, in order */ vars: Program["vars"] };

const plans = new WeakMap<Block, Ring[]>();
/** The lenses of a block that a hand can move. Worked out once. */
export function ringsOf(b: Block): readonly Ring[] {
  let out = plans.get(b);
  if (out) return out;
  plans.set(b, (out = []));
  for (const node of b.scene.loupes.keys()) {
    const { drag } = node.raw.magnify as { drag?: string };
    const [q, p] = [b.program.params.find((x) => x.name === drag), b.doc.params?.[drag ?? ""]];
    const few = p?.options?.map((o) => o.value);
    const [lo, hi] = few ? [Math.min(...few), Math.max(...few)] : [p?.min, p?.max];
    if (!q || !p || lo === undefined || hi === undefined) continue;
    const hot = new Set([q.slot]);
    for (const v of b.program.vars) if ([...v.deps].some((d) => hot.has(d))) hot.add(v.slot);
    out.push({ node, on: (node.p.magnify as { on: Fn[] }).on, grip: { name: q.name, slot: q.slot, p, lo, hi }, vars: b.program.vars.filter((v) => hot.has(v.slot)) });
  }
  return out;
}
/** From the parameter to the spot, at this moment. */
export function spotOf(ring: Ring, sim: Sim): (v: number) => V3 {
  const e = copyEnv(sim.e);
  e.lists = sim.e.lists;
  e.work = 4e6;
  return (v) => {
    e[ring.grip.slot] = v;
    for (const x of ring.vars) e[x.slot] = x.f(e);
    return [ring.on[0](e), ring.on[1](e), ring.on[2](e)];
  };
}
/** The value that brings the ring closest to a point of the picture, 0 to 1. */
export function nearestTo(ring: Ring, spot: (v: number) => V3, cam: Camera, x: number, y: number): number {
  const { lo, hi } = ring.grip;
  const N = 48;
  let [best, low] = [lo, Infinity];
  let a = project(cam, ...spot(lo));
  for (let k = 1; k <= N; k++) {
    const b = project(cam, ...spot(lo + ((hi - lo) * k) / N));
    const [dx, dy] = [b[0] - a[0], (b[1] - a[1]) / cam.aspect];
    const s = Math.min(1, Math.max(0, ((x - a[0]) * dx + ((y - a[1]) / cam.aspect) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(x - a[0] - dx * s, (y - a[1]) / cam.aspect - dy * s);
    if (d < low - 1e-9) [low, best] = [d, lo + ((hi - lo) * (k - 1 + s)) / N];
    a = b;
  }
  return rested(ring.grip, best);
}

/** A value that the parameter can take: a step of its slider, or the closest of its options. */
const rested = (g: Grip, v: number): number => (g.p.options ? snapped(g.p, v) : stepped(g, v));
/** What the arrow keys make of a value: some steps on, or the next option. */
export function onward(g: Grip, v: number, by: number, far: boolean): number {
  if (!g.p.options) return stepped(g, v + by * Math.max(g.p.step ?? 0, (g.hi - g.lo) / 50) * (far ? 5 : 1));
  const all = g.p.options.map((o) => o.value).sort((a, b) => a - b);
  return all[Math.min(all.length - 1, Math.max(0, all.indexOf(v) + by))];
}

type Hand = { el: HTMLElement; ring: Ring; at: [number, number]; said: string; /** The value that was said */ v?: number };
export function mountLoupes(stem: Stem, host: HTMLElement, own?: Partial<LoupeWords>) {
  const words = { ...LOUPE_WORDS, ...own };
  const hands = new Map<string, Hand>();
  let held: { hand: Hand; id: number; x: number; y: number; dx: number; dy: number; moved: boolean } | null = null;
  let cam: Camera | null = null;

  const now = ({ grip }: Ring) => stem.snap.params[grip.name];
  const give = (ring: Ring, v: number) => {
    if (v !== now(ring)) stem.set({ [ring.grip.name]: v });
  };
  const spot = (e: PointerEvent): [number, number] => {
    const r = host.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  const say = (hand: Hand) => {
    const { grip, node } = hand.ring;
    const v = (hand.v = now(hand.ring));
    const name = node.label && (node.label[""] ?? node.label[stem.locale] ?? node.label.en);
    const choice = grip.p.options?.find((o) => o.value === v);
    const text = [choice ? pick(choice.label, stem.locale) : `${told(v, 3, grip.p, stem.env, stem.locale)}${v <= grip.lo || v >= grip.hi ? `, ${words.limit}` : ""}`, name && plain(name, stem.env, stem.locale)].filter(Boolean).join(". ");
    if (text === hand.said) return;
    hand.said = text;
    hand.el.setAttribute("aria-valuetext", text);
    hand.el.setAttribute("aria-valuenow", String(v));
  };
  const down = (hand: Hand) => (e: PointerEvent) => {
    e.stopPropagation();
    if (e.button !== 0 || held) return;
    const [x, y] = spot(e);
    held = { hand, id: e.pointerId, x: e.clientX, y: e.clientY, dx: x - hand.at[0], dy: y - hand.at[1], moved: false };
    hand.el.setPointerCapture(e.pointerId);
    hand.el.dataset.held = "";
    stem.grip(true);
  };
  const move = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id || !cam) return;
    e.stopPropagation();
    if (!held.moved && Math.hypot(e.clientX - held.x, e.clientY - held.y) < 4) return;
    held.moved = true;
    const [x, y] = spot(e);
    const { ring } = held.hand;
    give(ring, nearestTo(ring, spotOf(ring, stem.sim), cam, x - held.dx, y - held.dy));
  };
  const up = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id) return;
    e.stopPropagation();
    delete held.hand.el.dataset.held;
    held = null;
    stem.grip(false);
  };
  const key = (ring: Ring) => (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const { lo, hi } = ring.grip;
    const by = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
    if (!by && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    e.stopPropagation();
    give(ring, e.key === "Home" ? lo : e.key === "End" ? hi : onward(ring.grip, now(ring), by, e.shiftKey));
  };
  const handOf = (ring: Ring): Hand => {
    const { id } = ring.node;
    const old = hands.get(id);
    if (old?.ring === ring) return old;
    old?.el.remove();
    const el = document.createElement("span");
    el.dataset.slot = "stem-loupe";
    el.dataset.node = id;
    el.append(document.createElement("i"));
    const { grip } = ring;
    for (const [k, v] of Object.entries({ role: "slider", tabindex: "0", "aria-valuemin": grip.lo, "aria-valuemax": grip.hi, "aria-label": `${words.lens}: ${grip.p.label ? pick(grip.p.label, stem.locale).replace(/\$/g, "") : grip.name}` })) el.setAttribute(k, String(v));
    const hand: Hand = { el, ring, at: [0, 0], said: "" };
    el.addEventListener("pointerdown", down(hand));
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("keydown", key(ring));
    host.append(el);
    hands.set(id, hand);
    return hand;
  };

  return {
    /** Puts each hold on its ring, after the picture is drawn. */
    draw(items: readonly Item[], at: Camera, w: number, h: number): void {
      const rings = ringsOf(stem.block);
      if (!rings.length && !hands.size) return;
      cam = at;
      for (const [id, q] of hands) if (!rings.includes(q.ring)) {
        q.el.remove();
        hands.delete(id);
        if (held?.hand === q) {
          held = null;
          stem.grip(false);
        }
      }
      for (const ring of rings) {
        const hand = handOf(ring);
        const it = items.find((i) => i.t === "loupe" && i.node === ring.node.id);
        const q = it?.t === "loupe" && it.alpha > 0.5 && !stem.asking && stem.fade(it.node) > 0.5 ? roundOf(it, at) : null;
        const on = !!q && q.ahead && q.on.x > 0 && q.on.x < 1 && q.on.y > 0 && q.on.y * w < h;
        if (on) {
          hand.at = [q.on.x, (q.on.y * w) / h];
          hand.el.style.transform = `translate(${(q.on.x * w).toFixed(1)}px, ${(q.on.y * w).toFixed(1)}px) translate(-50%, -50%)`;
          hand.el.style.setProperty("--wide", `${(q.on.r * w * 2).toFixed(1)}px`);
          // While time runs the words of the label may change all the time. Only a move of the ring is worth saying then
          if (!stem.snap.playing || now(ring) !== hand.v) say(hand);
        }
        hand.el.hidden = !on && held?.hand !== hand;
      }
    },
    off(): void {
      if (held) stem.grip(false);
      for (const q of hands.values()) q.el.remove();
    },
  };
}
