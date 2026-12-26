/**
 * Charts write their numbers in pixels, so they do not grow with the letters around them. Here each one is laid out
 * for a page and shown larger, and what a hand does on it is told in the pixels of the chart.
 */
const TYPES = ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const;
const ZONE = '[data-slot="stem-sketch-zone"]';
const scale = () => Math.max(1, parseFloat(getComputedStyle(document.documentElement).fontSize) / 16);

export function scalePlots(root: HTMLElement): () => void {
  const seen = new Map<HTMLElement, ResizeObserver>();
  const fit = (el: HTMLElement) => {
    const k = scale();
    el.style.width = `${100 / k}%`;
    el.style.transformOrigin = "0 0";
    el.style.transform = k > 1 ? `scale(${k})` : "";
    el.style.marginBottom = `${el.offsetHeight * (k - 1)}px`;
  };
  const look = () => {
    for (const [el, o] of seen) if (!el.isConnected) {
      o.disconnect();
      seen.delete(el);
    }
    for (const el of root.querySelectorAll<HTMLElement>('[data-slot="stem-plots"]')) {
      if (seen.has(el)) continue;
      const o = new ResizeObserver(() => fit(el));
      o.observe(el);
      seen.set(el, o);
      fit(el);
    }
  };
  const all = () => [...seen.keys()].forEach(fit);
  const added = new MutationObserver((list) => list.some((m) => [...m.addedNodes, ...m.removedNodes].some((n) => n instanceof HTMLElement)) && look());
  const told = (e: PointerEvent) => {
    const k = scale();
    const el = (e.target as Element).closest?.(`${ZONE}, [data-slot="stem-plots"] svg`);
    if (!e.isTrusted || k === 1 || !el) return;
    const r = el.getBoundingClientRect();
    const own = new PointerEvent(e.type, {
      bubbles: true, cancelable: true, composed: true, pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary, button: e.button, buttons: e.buttons, pressure: e.pressure, shiftKey: e.shiftKey,
      // The place to draw in takes a share of its width, and pixels only for the height
      clientX: el.matches(ZONE) ? e.clientX : r.left + (e.clientX - r.left) / k, clientY: r.top + (e.clientY - r.top) / k,
    });
    e.stopPropagation();
    if (!e.target!.dispatchEvent(own)) e.preventDefault();
  };
  look();
  added.observe(root, { childList: true, subtree: true });
  addEventListener("resize", all);
  for (const t of TYPES) root.addEventListener(t, told, true);
  return () => {
    added.disconnect();
    removeEventListener("resize", all);
    for (const o of seen.values()) o.disconnect();
    for (const t of TYPES) root.removeEventListener(t, told, true);
  };
}
