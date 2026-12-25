/** The tab on the rim of a cut: a pointer, a finger or the arrow keys pull the plane along its normal. `cuttab.ts` has the way back to the parameter. */
import { project, type Camera } from "./camera.ts";
import { openOf, rimOf, tabsOf, valueFor, type Rim, type Tab } from "./cuttab.ts";
import type { V3 } from "./math.ts";
import type { Item } from "./scene.ts";
import type { Stem } from "./stem.ts";
import { told } from "./shown.ts";
import { fmt, pick } from "./text.ts";
import { stepped } from "./tip.ts";

/** What the interface calls things. {x} is a number of percent. */
export type CutWords = { cut: string; open: string; limit: string };
export const CUT_WORDS: CutWords = { cut: "Cut", open: "{x}% open", limit: "limit" };

/** The least way of a plane in the picture, in pixels. Seen along its normal it has none, and no tab */
const WAY = 8;
/** A hand goes at least this far for the whole way, so that a short one can still be set finely */
const REACH = 90;
type Hand = { el: HTMLElement; tab: Tab; rim: Rim | null; /** One unit along the normal, in pixels */ axis: [number, number]; said: string };
type Held = { hand: Hand; id: number; x: number; y: number; open: number; axis: [number, number]; long: number; moved: boolean };

export function mountCuts(stem: Stem, host: HTMLElement, own?: Partial<CutWords>) {
  const words = { ...CUT_WORDS, ...own };
  const hands = new Map<string, Hand>();
  let held: Held | null = null;

  const now = (tab: Tab) => stem.snap.params[tab.grip.name];
  const give = (tab: Tab, v: number) => {
    if (v !== now(tab)) stem.set({ [tab.grip.name]: v });
  };
  const say = (hand: Hand, open: number) => {
    const { grip } = hand.tab;
    const v = now(hand.tab);
    const text = `${told(v, 3, grip.p, stem.env, stem.locale)}. ${words.open.replace("{x}", fmt(Math.round(open * 100), 3, stem.locale))}${v <= grip.lo || v >= grip.hi ? `, ${words.limit}` : ""}`;
    if (text === hand.said) return;
    hand.said = text;
    hand.el.setAttribute("aria-valuetext", text);
    hand.el.setAttribute("aria-valuenow", String(v));
  };
  const down = (hand: Hand) => (e: PointerEvent) => {
    // The scene must not turn, and a second finger must not take over
    e.stopPropagation();
    if (e.button !== 0 || held || !hand.rim) return;
    held = { hand, id: e.pointerId, x: e.clientX, y: e.clientY, open: openOf(hand.tab, stem.sim)(now(hand.tab)), axis: hand.axis, long: hand.rim.to - hand.rim.from, moved: false };
    hand.el.setPointerCapture(e.pointerId);
    hand.el.dataset.held = "";
    stem.grip(true);
  };
  const move = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id) return;
    e.stopPropagation();
    const [dx, dy] = [e.clientX - held.x, e.clientY - held.y];
    if (!held.moved && Math.hypot(dx, dy) < 4) return;
    held.moved = true;
    const { axis: [ax, ay], hand: { tab } } = held;
    const one = Math.hypot(ax, ay);
    const by = (dx * ax + dy * ay) / one;
    give(tab, valueFor(tab, openOf(tab, stem.sim), held.open + by / Math.max(REACH, one * held.long), now(tab)));
  };
  const up = (e: PointerEvent) => {
    if (!held || e.pointerId !== held.id) return;
    e.stopPropagation();
    delete held.hand.el.dataset.held;
    held = null;
    stem.grip(false);
  };
  const key = (tab: Tab) => (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const { lo, hi, p } = tab.grip;
    const by = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
    if (!by && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    e.stopPropagation();
    const step = Math.max(p.step ?? 0, (hi - lo) / 50) * (e.shiftKey ? 5 : 1);
    give(tab, e.key === "Home" ? lo : e.key === "End" ? hi : stepped(tab.grip, now(tab) + by * step));
  };
  const handOf = (tab: Tab): Hand => {
    const { id } = tab.node;
    const old = hands.get(id);
    if (old?.tab === tab) return old;
    old?.el.remove();
    const el = document.createElement("span");
    el.dataset.slot = "stem-cut";
    el.dataset.node = id;
    el.append(document.createElement("i"));
    const { grip } = tab;
    for (const [k, v] of Object.entries({ role: "slider", tabindex: "0", "aria-valuemin": grip.lo, "aria-valuemax": grip.hi, "aria-label": `${words.cut}: ${grip.p.label ? pick(grip.p.label, stem.locale).replace(/\$/g, "") : grip.name}` })) el.setAttribute(k, String(v));
    const hand: Hand = { el, tab, rim: null, axis: [0, 0], said: "" };
    el.addEventListener("pointerdown", down(hand));
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("keydown", key(tab));
    host.append(el);
    hands.set(id, hand);
    return hand;
  };

  return {
    /** Puts each tab on the rim of its cut, after the picture is drawn. */
    draw(items: readonly Item[], cam: Camera, w: number, h: number): void {
      const tabs = tabsOf(stem.block);
      if (!tabs.length && !hands.size) return;
      for (const [id, q] of hands) if (!tabs.includes(q.tab)) {
        q.el.remove();
        hands.delete(id);
        if (held?.hand === q) {
          held = null;
          stem.grip(false);
        }
      }
      for (const tab of tabs) {
        const hand = handOf(tab);
        const open = openOf(tab, stem.sim)(now(tab));
        const rim = stem.asking || stem.deep < 0.5 || stem.fade(tab.node.id) < 0.5 ? null : rimOf(tab, items, stem.sim, stem.apart, open, cam.right);
        hand.rim = rim;
        let on = !!rim;
        if (rim) {
          const p = project(cam, ...rim.at);
          const small = cam.width * 0.01;
          const q = project(cam, ...(rim.at.map((v, i) => v + rim.normal[i] * small) as V3));
          const [x, y] = [p[0] * w, p[1] * h];
          hand.axis = [(q[0] * w - x) / small, (q[1] * h - y) / small];
          on = p[2] > 0 && x > 0 && x < w && y > 0 && y < h && Math.hypot(...hand.axis) * (rim.to - rim.from) > WAY;
          if (on) {
            hand.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
            hand.el.style.setProperty("--way", `${Math.atan2(hand.axis[1], hand.axis[0]).toFixed(3)}rad`);
            say(hand, open);
          }
        }
        // A tab that is held stays, also past the edge of the picture
        hand.el.hidden = !on && held?.hand !== hand;
      }
    },
    off(): void {
      if (held) stem.grip(false);
      for (const q of hands.values()) q.el.remove();
    },
  };
}
