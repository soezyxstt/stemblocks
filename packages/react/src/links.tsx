"use client";
import { fmt, infoOf, math, sameTarget, seriesKey, termReadings, withUnit, type CEquation, type CTerm, type LinkSet, type LinkTarget, type Stem } from "@stemblocks/core";
import { Toggle } from "@ui-sdk/react/toggle";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { inLocale, near, said, useBlock, useSnap } from "./root.tsx";
import { Rich, symbolOf } from "./words.tsx";

/** Keeps one document-level tap-elsewhere listener per Stem while a link is pinned. */
const dismissers = new WeakMap<Stem, { count: number; stop: () => void }>();
const KEEP_PIN = '[data-stem-term], [data-stem-ref], [data-slot="stem-plot-key"], [data-slot="stem-scene"], [data-slot="stem-legend"] > div, [data-slot="stem-player"], [data-slot="stem-controls"], [data-kind="numbers"], [data-kind="pin"]';

function usePinDismiss(stem: Stem): void {
  useEffect(() => {
    const entry = dismissers.get(stem);
    if (entry) {
      entry.count++;
      return () => {
        if (--entry.count === 0) {
          entry.stop();
          dismissers.delete(stem);
        }
      };
    }
    let listening = false;
    const onDown = (e: globalThis.PointerEvent) => {
      if (!stem.heldLink) return;
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest(KEEP_PIN)) return;
      stem.clearLink();
      if (stem.snap.selected !== null) stem.select(null);
    };
    const sync = () => {
      const want = stem.heldLink !== null;
      if (want === listening) return;
      listening = want;
      if (want) document.addEventListener("pointerdown", onDown);
      else document.removeEventListener("pointerdown", onDown);
    };
    const off = stem.onLink(sync);
    sync();
    const rec = {
      count: 1,
      stop: () => {
        off();
        if (listening) document.removeEventListener("pointerdown", onDown);
      },
    };
    dismissers.set(stem, rec);
    return () => {
      if (--rec.count === 0) {
        rec.stop();
        dismissers.delete(stem);
      }
    };
  }, [stem]);
}

function targetFromEl(el: Element | null): LinkTarget | null {
  const termEl = el?.closest<HTMLElement>("[data-stem-term]");
  if (termEl) {
    const eq = termEl.closest<HTMLElement>("[data-eq-id]")?.dataset.eqId;
    const tid = termEl.getAttribute("data-stem-term");
    return eq && tid ? { kind: "term", id: `${eq}.${tid}` } : null;
  }
  const refEl = el?.closest<HTMLElement>("[data-stem-ref]");
  if (refEl) {
    const name = refEl.getAttribute("data-stem-ref");
    return name ? { kind: "sym", id: name } : null;
  }
  return null;
}

function formatTermValue(stem: Stem, term: CTerm, tops: Map<string, number>): string {
  if (!term.f || stem.asking) return "";
  const raw = term.f(stem.env);
  const v = raw === 0 ? 0 : raw;
  const abs = Number.isFinite(v) ? Math.abs(v) : 0;
  const top = Math.max(abs, tops.get(term.key) ?? 0);
  tops.set(term.key, top);
  return withUnit(fmt(v, top || !Number.isFinite(v) ? term.digits : 1, stem.locale, top), term.unit);
}

function formatSymValue(stem: Stem, name: string, tops: Map<string, number>): string {
  if (stem.asking) return "";
  const info = infoOf(stem.block.doc, name);
  if (!info) return "";
  const raw = stem.sim.get(name);
  const v = raw === 0 ? 0 : raw;
  const abs = Number.isFinite(v) ? Math.abs(v) : 0;
  const key = `sym:${name}`;
  const top = Math.max(abs, tops.get(key) ?? 0);
  tops.set(key, top);
  return withUnit(fmt(v, top || !Number.isFinite(v) ? (info.digits ?? 3) : 1, stem.locale, top), info.unit);
}

/**
 * The equations. Point, focus or tap a symbol or term to highlight it across the equation,
 * scene and plots. "Show numbers" writes each term's live value and direction bar underneath.
 */
export function StemEquations({ only, ...props }: { only?: readonly string[] } & ComponentProps<"div">) {
  const { stem, tex, words } = useBlock();
  const version = useSnap(stem, (s) => s.version);
  const equations = useMemo(
    () => stem.block.equations.filter((q) => !only || only.includes(q.id)),
    [stem, version, only],
  );
  const hasNumbers = useMemo(() => equations.some((q) => q.terms.some((t) => !!t.f)), [equations]);
  const [showNumbers, setShowNumbers] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const tops = useRef(new Map<string, number>());

  usePinDismiss(stem);

  // Reset peak tracking when document changes
  useEffect(() => {
    tops.current.clear();
  }, [version]);

  // Pre-render each equation's interactive HTML once per doc/locale/version (never on hover or frame)
  const rendered = useMemo(() => {
    const symTex = (n: string) => infoOf(stem.block.doc, n)?.tex ?? n.replace(/^([A-Za-z])(\w+)$/, "$1_{$2}");
    return equations.map((q) => {
      if (tex) return { q, html: tex(q.raw.tex) };
      const nums = new Map<string, { ch: number }>();
      for (const t of q.terms) if (t.f) nums.set(t.id, { ch: t.ch });
      const html = math(q.raw.tex, symTex, {
        interactive: true,
        numbers: nums.size ? nums : undefined,
        labelOf: (kind, id) => {
          if (kind === "term") {
            const t = q.terms.find((x) => x.id === id);
            return (t?.label && said(stem, t.label)) || id;
          }
          const info = infoOf(stem.block.doc, id);
          return (info?.label && said(stem, info.label)) || id;
        },
      });
      return { q, html };
    });
  }, [equations, stem, tex]);

  // Helper to update the bottom live status readout and focused aria-label without React re-renders
  const writeStatus = useCallback((active: LinkSet | null) => {
    const el = statusRef.current;
    if (!el) return;
    if (!active || (!active.term && !active.sym)) {
      if (!el.hasAttribute("data-empty")) {
        el.textContent = "";
        delete el.dataset.key;
        el.setAttribute("data-empty", "");
      }
      return;
    }
    el.removeAttribute("data-empty");
    if (active.term) {
      delete el.dataset.key;
      const label = (active.term.label && said(stem, active.term.label)) || active.term.id;
      const val = formatTermValue(stem, active.term, tops.current);
      const next = val ? `${label}: ${val}` : label;
      if (el.textContent !== next) el.textContent = next;
      return;
    }
    if (active.sym) {
      const info = infoOf(stem.block.doc, active.sym);
      const val = formatSymValue(stem, active.sym, tops.current);
      const label = info?.label ? said(stem, info.label) : "";
      const symHtml = math(symbolOf(stem, active.sym));
      const key = `${active.sym}|${val}|${label}`;
      if (el.dataset.key !== key) {
        el.dataset.key = key;
        el.innerHTML = val
          ? `${symHtml} = <span data-slot="stem-value">${val}</span>${label ? ` ${label}` : ""}`
          : `${symHtml}${label ? ` ${label}` : ""}`;
      }
    }
  }, [stem]);

  // Helper to write live "Show numbers" values & bars directly to DOM (throttled, zero React renders)
  const writeNumbers = useCallback((eqs: readonly CEquation[]) => {
    const root = box.current;
    if (!root) return;
    stem.sim.at(stem.t);
    const hidden = !!stem.asking;
    for (const q of eqs) {
      if (!q.terms.some((t) => t.f)) continue;
      const eqEl = root.querySelector<HTMLElement>(`[data-eq-id="${CSS.escape(q.id)}"]`);
      if (!eqEl) continue;
      const readings = termReadings(q, stem.env, tops.current);
      for (const r of readings) {
        const termEl = eqEl.querySelector<HTMLElement>(`[data-stem-term="${CSS.escape(r.term.id)}"]`);
        if (!termEl) continue;
        const valEl = termEl.querySelector<HTMLElement>('[data-slot="stem-term-val"]');
        const barEl = termEl.querySelector<HTMLElement>('[data-slot="stem-term-bar"]');
        const fillEl = termEl.querySelector<HTMLElement>('[data-slot="stem-term-fill"]');
        const s = hidden ? "–" : withUnit(fmt(r.value, r.top || !Number.isFinite(r.value) ? r.term.digits : 1, stem.locale, r.top), r.term.unit);
        if (valEl && valEl.textContent !== s) valEl.textContent = s;
        if (barEl) barEl.dataset.sign = hidden ? "zero" : r.ratio > 1e-4 ? "pos" : r.ratio < -1e-4 ? "neg" : "zero";
        if (fillEl) {
          const t = `scaleX(${hidden ? 0 : r.ratio.toFixed(3)})`;
          if (fillEl.style.transform !== t) fillEl.style.transform = t;
          fillEl.toggleAttribute("data-lead", !hidden && r.lead);
        }
        const baseName = (r.term.label && said(stem, r.term.label)) || r.term.id;
        const aria = hidden ? baseName : `${baseName}: ${s}`;
        if (termEl.getAttribute("aria-label") !== aria) termEl.setAttribute("aria-label", aria);
      }
    }
  }, [stem]);

  // Sync link highlight classes directly on DOM when link state changes (zero React re-renders)
  const syncLinks = useCallback(() => {
    const root = box.current;
    if (!root) return;
    const active = stem.linked;
    const pinned = stem.heldLink;
    root.querySelectorAll<HTMLElement>("[data-eq-id]").forEach((eqEl) => {
      const eqId = eqEl.dataset.eqId!;
      const terms = eqEl.querySelectorAll<HTMLElement>("[data-stem-term]");
      const refs = eqEl.querySelectorAll<HTMLElement>("[data-stem-ref]");
      let eqHasHit = false;
      terms.forEach((el) => {
        const key = `${eqId}.${el.getAttribute("data-stem-term")}`;
        if (active?.terms.has(key)) eqHasHit = true;
      });
      refs.forEach((el) => {
        if (active?.syms.has(el.getAttribute("data-stem-ref")!)) eqHasHit = true;
      });
      terms.forEach((el) => {
        const key = `${eqId}.${el.getAttribute("data-stem-term")}`;
        const on = !!active?.terms.has(key);
        if (on) el.setAttribute("data-linked", "on");
        else if (eqHasHit) el.setAttribute("data-linked", "dim");
        else el.removeAttribute("data-linked");
        el.setAttribute("aria-pressed", pinned?.kind === "term" && pinned.id === key ? "true" : "false");
      });
      refs.forEach((el) => {
        const name = el.getAttribute("data-stem-ref")!;
        const on = !!active?.syms.has(name);
        if (on) el.setAttribute("data-linked", "on");
        else if (eqHasHit) el.setAttribute("data-linked", "dim");
        else el.removeAttribute("data-linked");
        el.setAttribute("aria-pressed", pinned?.kind === "sym" && pinned.id === name ? "true" : "false");
      });
    });
    if (active) stem.sim.at(stem.t);
    writeStatus(active);
  }, [stem, writeStatus]);

  // Subscribe to link changes + run per-frame updater ONLY while inView AND (showNumbers || active link)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let inView = false;
    let offFrame: (() => void) | undefined;
    let last = -Infinity;
    let late: ReturnType<typeof setTimeout> | undefined;

    const tick = () => {
      last = performance.now();
      late = undefined;
      if (showNumbers) writeNumbers(equations);
      const active = stem.linked;
      if (active) writeStatus(active);
    };
    const manageFrame = () => {
      const need = inView && (showNumbers || stem.linked !== null);
      if (need === !!offFrame) return;
      if (need) {
        offFrame = stem.onFrame(() => {
          const wait = last + 100 - performance.now();
          if (wait <= 0) tick();
          else late ??= setTimeout(tick, wait);
        });
        tick();
      } else {
        offFrame?.();
        offFrame = undefined;
        clearTimeout(late);
        late = undefined;
      }
    };
    const onLink = () => {
      syncLinks();
      manageFrame();
    };
    const offLink = stem.onLink(onLink);
    const offNear = near(el, (on) => {
      inView = on;
      if (on) syncLinks();
      manageFrame();
    });
    if (stem.started) {
      inView = true;
      syncLinks();
      manageFrame();
    }
    return () => {
      offLink();
      offNear();
      offFrame?.();
      clearTimeout(late);
    };
  }, [stem, equations, showNumbers, syncLinks, writeNumbers, writeStatus]);

  const onOver = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || e.buttons) return;
    const t = targetFromEl(e.target as Element);
    stem.hover(t);
  };
  const onLeave = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    stem.hover(null);
  };
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest('[data-kind="numbers"]')) return;
    const t = targetFromEl(e.target as Element);
    if (!t) {
      stem.clearLink();
      return;
    }
    if (sameTarget(stem.heldLink, t)) stem.clearLink();
    else stem.holdLink(t);
  };
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    const el = e.target as HTMLElement;
    const t = targetFromEl(el);
    if (!t) return;
    stem.sim.at(stem.t);
    if (t.kind === "term") {
      const term = stem.block.links.termByKey.get(t.id);
      if (term) {
        const name = (term.label && said(stem, term.label)) || term.id;
        const val = formatTermValue(stem, term, tops.current);
        el.setAttribute("aria-label", val ? `${name}: ${val}` : name);
      }
    } else if (t.kind === "sym") {
      const info = infoOf(stem.block.doc, t.id);
      const name = (info?.label && said(stem, info.label)) || t.id;
      const val = formatSymValue(stem, t.id, tops.current);
      el.setAttribute("aria-label", val ? `${name}: ${val}` : name);
    }
    // Only keyboard focus hovers; pointer/touch taps use onClick so a second tap clears cleanly
    if (el.matches(":focus-visible")) stem.hover(t);
  };
  const onBlur = (e: FocusEvent<HTMLDivElement>) => {
    if (targetFromEl(e.target as Element)) stem.hover(null);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      stem.clearLink();
      return;
    }
    if (e.key !== "Enter" && e.key !== " ") return;
    const t = targetFromEl(e.target as Element);
    if (!t) return;
    e.preventDefault();
    stem.holdLink(sameTarget(stem.heldLink, t) ? null : t);
  };

  if (!equations.length) return null;
  return (
    <div
      data-slot="stem-equations"
      data-numbers={showNumbers || undefined}
      ref={box}
      onPointerOver={onOver}
      onPointerLeave={onLeave}
      onClick={onClick}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      {...props}
    >
      {hasNumbers && (
        <div data-slot="stem-equations-head">
          <Toggle data-kind="numbers" pressed={showNumbers} onPressedChange={setShowNumbers}>
            {words.showNumbers}
          </Toggle>
        </div>
      )}
      {rendered.map(({ q, html }) => (
        <div key={q.id} data-slot="stem-equation" data-eq-id={q.id} data-path={`equations.${q.id}`}>
          <span data-slot="stem-tex" dangerouslySetInnerHTML={{ __html: html }} />
          {q.raw.about && <p><Rich parts={inLocale(q.words, stem.locale)} /></p>}
        </div>
      ))}
      <p ref={statusRef} data-slot="stem-symbol" data-empty="" role="status" aria-live="polite" />
    </div>
  );
}

/**
 * Wires bidirectional highlight sync and hover/tap/focus events on a single PlotView,
 * updating DOM attributes directly without re-rendering React or re-sampling curves.
 */
export function usePlotLinks(stem: Stem, plotId: string, seriesCount: number, hasPale = false) {
  const root = useRef<HTMLDivElement>(null);
  usePinDismiss(stem);

  const sync = useCallback(() => {
    const el = root.current;
    if (!el) return;
    const active = stem.linked;
    const pinned = stem.heldLink;
    let hasHit = false;
    for (let i = 0; i < seriesCount; i++) {
      if (active?.series.has(seriesKey(plotId, i))) {
        hasHit = true;
        break;
      }
    }
    el.toggleAttribute("data-has-link", hasHit);
    el.querySelectorAll<Element>("[data-series]").forEach((node) => {
      const idx = +(node.getAttribute("data-series") ?? -1);
      const key = seriesKey(plotId, idx);
      const on = !!active?.series.has(key);
      if (hasHit) node.setAttribute("data-linked", on ? "on" : "dim");
      else node.removeAttribute("data-linked");
      if (node.getAttribute("data-slot") === "stem-plot-key") {
        node.setAttribute("aria-pressed", pinned?.kind === "series" && pinned.id === key ? "true" : "false");
      }
    });
  }, [stem, plotId, seriesCount]);

  useEffect(() => {
    const off = stem.onLink(sync);
    sync();
    return off;
  }, [stem, sync, hasPale]);

  const keyProps = (i: number) => {
    const id = seriesKey(plotId, i);
    const active = seriesCount > 1 || stem.block.links.hasSeries(id);
    if (!active) return { "data-series": i };
    const target: LinkTarget = { kind: "series", id };
    return {
      "data-series": i,
      "data-interactive": "",
      role: "button" as const,
      tabIndex: 0,
      onPointerEnter: (e: PointerEvent) => { if (e.pointerType === "mouse" && !e.buttons) stem.hover(target); },
      onPointerLeave: (e: PointerEvent) => { if (e.pointerType === "mouse") stem.hover(null); },
      onFocus: (e: FocusEvent<HTMLElement>) => { if (e.currentTarget.matches(":focus-visible")) stem.hover(target); },
      onBlur: () => stem.hover(null),
      onClick: (e: MouseEvent) => {
        e.stopPropagation();
        if (sameTarget(stem.heldLink, target)) stem.clearLink();
        else stem.holdLink(target);
      },
      onKeyDown: (e: KeyboardEvent) => {
        if (e.key === "Escape") stem.clearLink();
        else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          stem.holdLink(sameTarget(stem.heldLink, target) ? null : target);
        }
      },
    };
  };

  const svgOver = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType !== "mouse" || e.buttons) return;
    const hit = (e.target as Element).closest?.("[data-series]");
    if (!hit) {
      stem.hover(null);
      return;
    }
    const idx = +(hit.getAttribute("data-series") ?? -1);
    if (idx >= 0) stem.hover({ kind: "series", id: seriesKey(plotId, idx) });
  };
  const svgLeave = (e: PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === "mouse") stem.hover(null);
  };

  return { root, keyProps, svgOver, svgLeave };
}

/** Syncs link highlight on a single StemLegend row without React re-renders. */
export function useLegendLink(stem: Stem, node: string | undefined, ref: { current: HTMLDivElement | null }): void {
  useEffect(() => {
    if (!node) return;
    const sync = () => {
      const el = ref.current;
      if (!el) return;
      const active = stem.linked;
      if (!active || !active.nodes.size) {
        el.removeAttribute("data-linked");
        return;
      }
      el.setAttribute("data-linked", active.nodes.has(node) ? "on" : "dim");
    };
    const off = stem.onLink(sync);
    sync();
    return off;
  }, [stem, node, ref]);
}
