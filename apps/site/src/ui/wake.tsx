import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type FocusEvent, type PointerEvent, type ReactNode } from "react";
import { Link, useViewTransitionState, type To } from "react-router";
import { docOf } from "../blocks.ts";
import { keep } from "./keep.ts";
import { Still } from "./still.tsx";

let got: Promise<typeof import("./live.tsx")> | undefined;
/** The part of the site that runs models. One promise for all, so what is loaded is there at once. */
export const live = () => (got ??= keep(import("./live.tsx")));
const LiveScene = lazy(() => live().then((m) => ({ default: m.LiveScene })));
const LiveElement = lazy(() => import("./live-element.tsx").then((m) => ({ default: m.LiveElement })));
/** Loads what a page with a live block needs, so that it is there when the page opens. */
export const ready = (id?: string) => void Promise.all([live(), import("./try.tsx"), id && docOf(id)]).catch(() => {});

// One scene runs at a time on a page of pictures: the one that is pointed at
let awake: string | null = null;
let timer = 0;
const all = new Set<() => void>();
const wake = (id: string | null, wait: number) => {
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    awake = id;
    all.forEach((f) => f());
  }, wait);
};
/** On a slow network, or where the reader saves data, a picture stays a picture until it is opened. */
const slow = () => {
  const net = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !!net?.saveData || /[23]g/.test(net?.effectiveType ?? "");
};
const useAwake = (id: string) => useSyncExternalStore((f) => (all.add(f), () => all.delete(f)), () => awake === id, () => false);

/** A link with a picture that starts to move when it is pointed at. Without a mouse it is the one in the middle of the screen. */
export function Wake({ to, name, block, element, aspect, className, head, children, now }: { to: To; /** Of the picture */ name: string; block?: string; element?: string; aspect: number; className?: string; head?: ReactNode; children?: ReactNode; now?: boolean }) {
  const on = useAwake(name);
  const going = useViewTransitionState(to);
  const [calm, setCalm] = useState(true);
  const box = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setCalm(false);
    if (matchMedia("(hover: hover)").matches) return () => wake(null, 0);
    if (slow()) return;
    const sight = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) wake(name, 350);
    }, { rootMargin: "-45% 0px -45% 0px" });
    sight.observe(box.current!);
    return () => sight.disconnect();
  }, [name]);
  const mouse = (e: PointerEvent) => e.pointerType === "mouse";
  return (
    <Link ref={box} to={to} viewTransition prefetch="intent" className={`wake ${className ?? ""}`} data-awake={on || undefined}
      onPointerEnter={(e) => { if (mouse(e)) wake(name, 110); ready(block); }} onPointerLeave={(e) => mouse(e) && wake(null, 80)}
      onFocus={(e: FocusEvent) => { if (e.currentTarget.matches(":focus-visible")) wake(name, 110); ready(block); }} onBlur={() => wake(null, 80)}>
      {head}
      <span className="wake-show" style={going ? { viewTransitionName: "scene" } : undefined}>
        <Still name={name} aspect={aspect} now={now} />
        {on && !calm && <Suspense>{block ? <LiveScene id={block} /> : element ? <LiveElement type={element} /> : null}</Suspense>}
      </span>
      {children}
    </Link>
  );
}
