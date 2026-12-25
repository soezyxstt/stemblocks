/** The hands for arrows: a place to take the free end, with a pointer, a finger or the arrow keys. `tip.ts` has the way back from the arrow to the parameters. */
import type { Camera } from "./camera.ts";
import type { Theme } from "./look.ts";
import { len, sub, type V3 } from "./math.ts";
import type { Item } from "./scene.ts";
import type { Stem } from "./stem.ts";
import { changeOf, told } from "./shown.ts";
import { fmt, pick, withUnit } from "./text.ts";
import type { Param } from "./types.ts";
import { atLimit, endsOf, guides, nudge, pull, reachOf, shows, tipsOf, valuesOf, type Tip } from "./tip.ts";

/** What the interface calls things. English unless the page says otherwise. */
export type TipWords = { arrow: string; limit: string; right: string; left: string; up: string; down: string; near: string; away: string; and: string; above: string; below: string; long: string };
export const TIP_WORDS: TipWords = { arrow: "Arrow", limit: "limit", right: "right", left: "left", up: "up", down: "down", near: "towards you", away: "away from you", and: "and", above: "above level", below: "below level", long: "length" };

type Hand = { el: HTMLElement; tip: Tip; said: string; /** The setting that was said */ v?: number[] };
type Held = { tip: Tip; el: HTMLElement; id: number; /** Where the pointer came down, and how far from the end */ x: number; y: number; dx: number; dy: number; moved: boolean; was: boolean };

/** Which way an arrow points, in words: "right and up, 45° above level". */
export function wayOf(d: V3, w: TipWords, locale = "en"): string {
  const L = len(d);
  if (!(L > 1e-9)) return "";
  const [x, y, z] = d.map((v) => v / L);
  const parts = [x > 0.17 ? w.right : x < -0.17 ? w.left : "", y > 0.17 ? w.up : y < -0.17 ? w.down : "", z > 0.17 ? w.near : z < -0.17 ? w.away : ""].filter(Boolean);
  const tilt = Math.round((Math.asin(Math.max(-1, Math.min(1, y))) * 180) / Math.PI);
  const one = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} ${w.and} ${parts.at(-1)}` : (parts[0] ?? "");
  return tilt && Math.abs(tilt) < 90 ? `${one}, ${fmt(Math.abs(tilt), 2, locale)}° ${tilt > 0 ? w.above : w.below}` : one;
}

/** A setting without zeros that say nothing: 45, 2.5, 0.125. */
/** The setting behind an arrow, in the unit that the reader chose */
const valueOf = (v: number, p: Param, stem: Stem): string => (changeOf(p, stem.env) ? told(v, 3, p, stem.env, stem.locale) : withUnit(short(v, stem.locale), p.unit));
const short = (v: number, locale: string): string => fmt(v, [1, 2, 3].find((d) => +v.toPrecision(d) === +v.toPrecision(4)) ?? 4, locale);
/** A name for the ear: the first words of what the author wrote. */
const brief = (s: string): string => s.replace(/\$/g, "").split(/[.:](?:\s|$)/)[0];

export function mountTips(stem: Stem, host: HTMLElement, own?: Partial<TipWords>) {
  const words = { ...TIP_WORDS, ...own };
  const layer = document.createElement("div");
  layer.dataset.slot = "stem-tips";
  const tag = document.createElement("span");
  tag.dataset.slot = "stem-tip-value";
  tag.setAttribute("aria-hidden", "true");
  tag.hidden = true;
  const hands = new Map<string, Hand>();
  let held: Held | null = null;
  /** The arrow whose ways are shown: under a hand, or while its keys are used */
  let active: Tip | null = null;
  let cam: Camera = stem.camera();
  let [w, h] = [1, 1];

  const now = (tip: Tip) => valuesOf(tip, stem.snap.params);
  const line = (tip: Tip): string[] => {
    const v = now(tip);
    const end = atLimit(tip, v);
    return tip.grips.map((g, i) => `${g.p.label ? pick(g.p.label, stem.locale).replace(/\$/g, "") : g.name} ${valueOf(v[i], g.p, stem)}${end[i] ? `, ${words.limit}` : ""}`);
  };
  const say = (hand: Hand) => {
    const { tip, el } = hand;
    const { tail, tip: end } = endsOf(tip.node, stem.env);
    const row = stem.block.legend.find((r) => r.node === tip.node.id && !r.most);
    const size = row ? told(row.f(stem.env), row.digits, row, stem.env, stem.locale) : `${words.long} ${fmt(len(sub(end, tail)), 3, stem.locale)}`;
    const d = tip.node.raw.head ? sub(tail, end) : sub(end, tail);
    hand.v = now(tip);
    const text = [size, wayOf(d, words, stem.locale), ...line(tip)].filter(Boolean).join(". ");
    if (text === hand.said) return;
    hand.said = text;
    el.setAttribute("aria-valuetext", text);
    el.setAttribute("aria-valuenow", String(now(tip)[0]));
  };

  /** Time waits. An arrow that follows from the motion is set where the run begins. */
  const take = (tip: Tip) => {
    active = tip;
    if (tip.moves) stem.pause();
    if (tip.start && stem.t) stem.seek(0);
  };
  const give = (tip: Tip, v: readonly number[]) => {
    const before = now(tip);
    if (v.some((x, i) => x !== before[i])) stem.set(Object.fromEntries(tip.grips.map((g, i) => [g.name, v[i]])));
    if (tip.start) stem.seek(0);
    stem.touch();
  };
  const spot = (e: PointerEvent): [number, number] => {
    const r = host.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const down = (tip: Tip, el: HTMLElement) => (e: PointerEvent) => {
    // The scene must not turn, and a second finger must not take over
    e.stopPropagation();
    if (e.button !== 0 || held) return;
    const [x, y] = spot(e);
    const p = endAt(tip);
    held = { tip, el, id: e.pointerId, x, y, dx: p ? x - p[0] : 0, dy: p ? y - p[1] : 0, moved: false, was: stem.snap.playing };
    el.setPointerCapture(e.pointerId);
    stem.grip(true);
    el.dataset.held = "";
  };
  let put: (at: V3) => [number, number] | null = () => null;
  const endAt = (tip: Tip) => put(endsOf(tip.node, stem.env).tip);
  const move = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id) return;
    e.stopPropagation();
    const [x, y] = spot(e);
    if (!held.moved) {
      if (Math.hypot(x - held.x, y - held.y) < 4) return;
      held.moved = true;
      take(held.tip);
    }
    const reach = reachOf(held.tip, stem.sim);
    give(held.tip, pull(held.tip, reach, cam, (x - held.dx) / w, (y - held.dy) / h, now(held.tip)));
  };
  const up = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id) return;
    e.stopPropagation();
    const { tip, el, moved, was } = held;
    held = null;
    active = null;
    stem.grip(false);
    delete el.dataset.held;
    if (!moved && e.type === "pointerup") stem.select(tip.node.id === stem.snap.selected ? null : tip.node.id);
    else if (moved && !stem.calm && tip.moves && (was || (tip.start && e.type === "pointerup"))) stem.play();
    stem.touch();
  };
  const key = (tip: Tip) => (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const turn = e.key === "ArrowLeft" ? 1 : e.key === "ArrowRight" ? -1 : 0;
    const stretch = e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0;
    if (!turn && !stretch) return;
    e.preventDefault();
    e.stopPropagation();
    take(tip);
    give(tip, nudge(tip, reachOf(tip, stem.sim), cam, now(tip), turn, stretch, e.shiftKey ? 5 : 1));
  };
  const handOf = (tip: Tip): Hand => {
    const { id } = tip.node;
    const old = hands.get(id);
    if (old?.tip === tip) return old;
    old?.el.remove();
    const el = document.createElement("span");
    el.dataset.slot = "stem-tip";
    el.dataset.node = id;
    const g = tip.grips[0];
    for (const [k, v] of Object.entries({ role: "slider", tabindex: "0", "aria-valuemin": g.lo, "aria-valuemax": g.hi, "aria-orientation": "horizontal" })) el.setAttribute(k, String(v));
    const node = tip.node.raw;
    const row = stem.block.legend.find((r) => r.node === id);
    const about = (row?.label ?? node.about) as Parameters<typeof pick>[0];
    el.setAttribute("aria-label", `${words.arrow}: ${about ? brief(pick(about, stem.locale)) : id}`);
    el.addEventListener("pointerdown", down(tip, el));
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("keydown", key(tip));
    el.addEventListener("blur", () => {
      if (held || active !== tip) return;
      active = null;
      stem.touch();
    });
    layer.append(el);
    const hand = { el, tip, said: "" };
    hands.set(id, hand);
    return hand;
  };

  return {
    /** The ways of the arrow under a hand, behind the scene. Nothing at rest. */
    items(theme: Theme): Item[] {
      return active && !stem.asking ? guides(active, reachOf(active, stem.sim), now(active), theme) : [];
    },
    /** Puts each hold on the end of its arrow, after the picture is drawn. */
    draw(at: Camera, size: [number, number], where: typeof put): void {
      const tips = tipsOf(stem.block);
      if (!tips.length && !hands.size) return;
      if (!layer.isConnected) {
        host.append(layer);
        layer.append(tag);
      }
      cam = at;
      [w, h] = size;
      put = where;
      for (const [id, q] of hands) if (!tips.includes(q.tip)) {
        q.el.remove();
        hands.delete(id);
        if (held?.tip === q.tip) {
          held = null;
          stem.grip(false);
        }
        if (active === q.tip) active = null;
      }
      for (const tip of tips) {
        const hand = handOf(tip);
        const p = endAt(tip);
        const { tail, tip: end } = endsOf(tip.node, stem.env);
        const on = !!p && !stem.asking && stem.fade(tip.node.id) > 0.5 && (active === tip || (shows(tip.node, stem.env, stem.deep) && len(sub(end, tail)) > cam.width * 0.01));
        // Past the edge of the picture the hand still holds it
        hand.el.hidden = !on && held?.tip !== tip;
        if (!on) continue;
        hand.el.style.transform = `translate(${p[0].toFixed(1)}px, ${p[1].toFixed(1)}px) translate(-50%, -50%)`;
        // While time runs, only a new setting is said. The motion alone would talk without end
        if (!stem.snap.playing || tip.grips.some((g, i) => stem.snap.params[g.name] !== hand.v?.[i])) say(hand);
        const stop = active === tip && atLimit(tip, now(tip)).some(Boolean);
        hand.el.toggleAttribute("data-limit", stop);
        if (active !== tip) continue;
        const text = line(tip).join("\n");
        if (tag.textContent !== text) tag.textContent = text;
        tag.hidden = false;
        tag.toggleAttribute("data-limit", stop);
        // Above the hand, so that a finger does not cover it, and inside the picture. Without room there, beside it, away from the arrow
        const [tw, th] = [tag.offsetWidth, tag.offsetHeight];
        const y = p[1] - th - 30;
        const from = where(tail);
        const right = p[0] + 32 + tw < w - 4 && ((from?.[0] ?? 0) <= p[0] || p[0] - 32 - tw < 4);
        const beside = right || p[0] - 32 - tw >= 4;
        tag.style.transform = y < 4 && beside
          ? `translate(${(right ? p[0] + 32 : p[0] - 32 - tw).toFixed(1)}px, ${Math.max(4, Math.min(h - th - 4, p[1] - th / 2)).toFixed(1)}px)`
          : `translate(${Math.max(4, Math.min(w - tw - 4, p[0] - tw / 2)).toFixed(1)}px, ${(y < 4 ? Math.min(h - th - 4, p[1] + 30) : y).toFixed(1)}px)`;
      }
      if (!active) tag.hidden = true;
    },
    off(): void {
      if (held) stem.grip(false);
      layer.remove();
    },
  };
}
