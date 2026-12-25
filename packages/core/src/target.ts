/** The mark of a question that asks where something will be: a ring over the scene that follows a hand or the arrow keys. */
import { project, type Camera } from "./camera.ts";
import { carried, markAt } from "./guess.ts";
import type { V3 } from "./math.ts";
import type { StageOptions } from "./stage.ts";
import type { Stem } from "./stem.ts";

export function targetOn(stem: Stem, host: HTMLElement, label: NonNullable<StageOptions["markLabel"]> = () => ({ name: "Your mark", help: "Drag it, or move it with the arrow keys.", at: "{x}% from the left, {y}% from the top" })): { put: (cam: Camera, w: number, h: number) => void; remove: () => void } {
  let el: HTMLButtonElement | null = null;
  let cam: Camera | null = null;
  // How far from the middle of the mark the hand took hold
  let held: [number, number] | null = null;
  const to = (x: number, y: number) => {
    const mark = markAt(stem);
    const next = mark?.waits && cam && carried(cam, mark.at, mark.over, x, y);
    if (next) stem.draw({ place: next });
  };
  const where = (at: V3): [number, number] => {
    const p = project(cam!, ...at);
    return [p[0], p[1]];
  };
  const spot = (e: PointerEvent): [number, number] => {
    const r = host.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  const down = (e: PointerEvent) => {
    const mark = markAt(stem);
    if (e.button !== 0 || !mark?.waits || !cam) return;
    const [[x, y], [mx, my]] = [spot(e), where(mark.at)];
    held = [x - mx, y - my];
    el!.setPointerCapture(e.pointerId);
    e.stopPropagation();
  };
  const move = (e: PointerEvent) => {
    if (!held) return;
    const [x, y] = spot(e);
    to(x - held[0], y - held[1]);
    e.stopPropagation();
  };
  const up = () => void (held = null);
  const key = (e: KeyboardEvent) => {
    const go = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const mark = markAt(stem);
    if (!go || !mark?.waits || !cam || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    const [x, y] = where(mark.at);
    const step = e.shiftKey ? 0.005 : 0.02;
    to(x + go[0] * step, y + go[1] * step * cam.aspect);
  };
  const make = () => {
    el = document.createElement("button");
    el.type = "button";
    el.dataset.slot = "stem-target";
    // It moves in two directions. A reader hears where it stands after each step
    el.setAttribute("role", "slider");
    el.setAttribute("aria-valuemin", "0");
    el.setAttribute("aria-valuemax", "100");
    el.append(document.createElement("i"), document.createElement("span"));
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("keydown", key);
    host.append(el);
    return el;
  };
  let was = "";
  return {
    put(now, w, h) {
      const mark = markAt(stem);
      if (!mark) {
        el?.remove();
        el = null;
        held = null;
        return;
      }
      cam = now;
      const p = project(now, ...mark.at);
      const b = el ?? make();
      b.style.transform = `translate(${(p[0] * w).toFixed(1)}px, ${(p[1] * h).toFixed(1)}px) translate(-50%, -50%)`;
      const { name, help, at } = label();
      const said = at.replace("{x}", String(Math.round(p[0] * 100))).replace("{y}", String(Math.round(p[1] * 100)));
      // After the answer its name stands on the side where the thing does not end
      const above = !!mark.end && project(now, ...mark.end)[1] >= p[1];
      const all = [said, name, mark.waits, mark.moved, above].join("|");
      if (was === all && b.lastElementChild!.textContent) return;
      was = all;
      b.toggleAttribute("data-done", !mark.waits);
      b.toggleAttribute("data-moved", mark.moved);
      b.toggleAttribute("data-above", above);
      b.disabled = !mark.waits;
      b.lastElementChild!.textContent = name;
      b.setAttribute("aria-label", mark.waits ? `${name}. ${help}` : name);
      b.setAttribute("aria-valuenow", String(Math.round(p[0] * 100)));
      b.setAttribute("aria-valuetext", said);
    },
    remove: () => el?.remove(),
  };
}
