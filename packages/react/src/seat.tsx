"use client";
/**
 * Where the picture sits: in the page, over the whole window, or in a small box in a corner of it. The
 * element of the scene never leaves its place in the document. Only its box changes, so there is one
 * canvas, one block and one camera all the time. The browser's top layer keeps it clear of what is around.
 */
import { Button } from "@ui-sdk/react/button";
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { Icon } from "./icons.tsx";
import { useBlock } from "./root.tsx";

const CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"] as const;
type Corner = (typeof CORNERS)[number];
/** Below this, names in a scene are hard to read. Above it, the box is a page of its own */
const [LEAST, MOST] = [260, 540];
/** Room at both sides of the box */
const EDGE = 24;
const widest = () => Math.max(LEAST, Math.min(MOST, innerWidth - EDGE));
const fits = (w: number) => Math.round(Math.min(Math.max(w, LEAST), widest()));

/** Sends the block that floats now back to its place. There is only one */
let floating: (() => void) | undefined;
/** The next block opens where the reader has put the last one */
const last: { corner?: Corner; width?: number } = {};

export type Seat = {
  at: "page" | "full" | "float";
  screen: RefObject<HTMLDivElement | null>;
  /** For the figure around the block */
  figure: { "data-seat"?: string; popover?: "manual" };
  /** For the element that holds the scene and its player */
  box: { "data-float"?: string; "data-corner"?: Corner; popover?: "manual"; style?: CSSProperties; onKeyDown?: (e: KeyboardEvent) => void };
  /** The two buttons beside the views. Null when the block has neither */
  buttons: ReactNode;
  /** What stands in the page while the picture is away */
  place: ReactNode;
  /** The grip of the small box, its size and the way back */
  bar: ReactNode;
};
const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function useSeat({ full, float }: { full: boolean; float: boolean }): Seat {
  const { stem, words } = useBlock();
  const screen = useRef<HTMLDivElement>(null);
  const buttons = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<Seat["at"]>("page");
  /** Fills the window by itself, where the browser gives a full screen to videos only */
  const [own, setOwn] = useState(false);
  const [corner, setCorner] = useState<Corner>("bottom-right");
  const [width, setWidth] = useState(320);
  /** Width over height of the place that the picture has left */
  const [room, setRoom] = useState(1.5);
  const scroll = useRef<number | null>(null);
  const from = useRef<DOMRect | null>(null);
  const figureOf = () => screen.current!.closest<HTMLElement>("[data-slot=stem]")!;
  const focus = (of: "full" | "float") => buttons.current?.querySelector<HTMLElement>(`[data-of=${of}]`)?.focus({ preventScroll: true });

  const fill = () => {
    const el = figureOf();
    scroll.current = scrollY;
    let went = false;
    const go = (alone: boolean) => {
      // It came after all, but the block fills the window by itself by now
      if (went) return void (!alone && document.exitFullscreen());
      went = true;
      setOwn(alone);
      setAt("full");
    };
    if (!document.fullscreenEnabled || !el.requestFullscreen) return go(true);
    el.requestFullscreen().then(() => go(false), () => go(true));
    // Firefox never answers where no window manager does
    setTimeout(() => go(true), 1500);
  };
  const leave = () => {
    if (!own && document.fullscreenElement === figureOf()) void document.exitFullscreen();
    else setAt("page");
  };
  const home = useRef(() => setAt("page")).current;
  const send = () => {
    const r = screen.current!.getBoundingClientRect();
    floating?.();
    floating = home;
    setRoom(r.width / r.height);
    setWidth(fits(last.width ?? innerWidth * 0.27));
    // In a story the words and the answers stand beside the picture. The box then opens over the place it has left
    const f = figureOf().getBoundingClientRect();
    const told = stem.snap.beat !== null && r.width < f.width * 0.8 && r.left - f.left < f.right - r.right;
    setCorner(last.corner ?? (innerWidth < 560 ? "top-right" : told ? "bottom-left" : "bottom-right"));
    setAt("float");
  };
  const back = () => {
    if (screen.current!.contains(document.activeElement)) focus("float");
    setAt("page");
  };
  // A document that changes can take a seat away
  if ((at === "full" && !full) || (at === "float" && !float)) setAt("page");

  useIso(() => {
    if (at !== "float") return undefined;
    screen.current!.showPopover?.();
    return () => {
      if (floating === home) floating = undefined;
    };
  }, [at, home]);

  useIso(() => {
    if (at === "page" && scroll.current !== null) {
      scrollTo({ top: scroll.current, behavior: "instant" });
      scroll.current = null;
      focus("full");
    }
    if (at !== "full") return undefined;
    const el = figureOf();
    if (own) el.showPopover?.();
    el.scrollTop = 0;
    focus("full");
    // Nothing behind it can be reached, by a finger or by Tab
    const hidden: Element[] = [];
    for (let e: Element = el; e.parentElement && e !== document.body; e = e.parentElement) {
      for (const s of e.parentElement.children) if (s !== e && !s.hasAttribute("inert")) hidden.push(s);
    }
    hidden.forEach((s) => s.setAttribute("inert", ""));
    const root = document.documentElement;
    const was = root.style.overflow;
    if (own) root.style.overflow = "hidden";
    // The scene stands below the line with the buttons, however many lines that takes
    const head = el.querySelector<HTMLElement>(":scope > [data-slot=stem-top]");
    const sized = new ResizeObserver(() => el.style.setProperty("--stem-head", `${head?.offsetHeight ?? 0}px`));
    if (head) sized.observe(head);
    const change = () => !own && document.fullscreenElement !== el && setAt("page");
    const key = (e: globalThis.KeyboardEvent) => own && e.key === "Escape" && setAt("page");
    // The assistant of a page stands outside the block, where nobody would see it
    const ask = (e: MouseEvent) => (e.target as Element).closest?.("[data-of=ask]") && (own ? setAt("page") : void document.exitFullscreen());
    document.addEventListener("fullscreenchange", change);
    document.addEventListener("keydown", key, true);
    el.addEventListener("click", ask);
    return () => {
      document.removeEventListener("fullscreenchange", change);
      document.removeEventListener("keydown", key, true);
      el.removeEventListener("click", ask);
      sized.disconnect();
      el.style.removeProperty("--stem-head");
      hidden.forEach((s) => s.removeAttribute("inert"));
      if (own) root.style.overflow = was;
      if (document.fullscreenElement === el) void document.exitFullscreen();
    };
  }, [at, own]);

  // From where the hand let go to the corner
  useIso(() => {
    const el = screen.current;
    const old = from.current;
    from.current = null;
    if (!el || !old || stem.calm || at !== "float") return;
    const now = el.getBoundingClientRect();
    el.animate([{ translate: `${old.x - now.x}px ${old.y - now.y}px` }, { translate: "0 0" }], { duration: 260, easing: "cubic-bezier(0.6, 0, 0.25, 1)" });
  });

  const put = (c: Corner) => {
    const el = screen.current!;
    from.current = el.getBoundingClientRect();
    el.style.translate = "";
    last.corner = c;
    setCorner(c);
  };
  const size = (w: number) => {
    last.width = fits(w);
    setWidth(last.width);
  };
  const place = words[({ "top-left": "topLeft", "top-right": "topRight", "bottom-right": "bottomRight", "bottom-left": "bottomLeft" } as const)[corner]];
  return {
    at, screen,
    figure: at === "full" ? { "data-seat": "full", popover: own ? "manual" : undefined } : {},
    box: at === "float" ? { "data-float": "", "data-corner": corner, popover: "manual", style: { "--stem-float": `${width}px` } as CSSProperties, onKeyDown: (e) => e.key === "Escape" && !e.defaultPrevented && back() } : {},
    buttons: !full && !float ? null : (
      <div data-slot="stem-seats" ref={buttons}>
        {float && at !== "full" && <Button data-kind="round" data-of="float" aria-label={at === "float" ? words.floatBack : words.float} title={at === "float" ? words.floatBack : words.float} onClick={at === "float" ? back : send}><Icon name={at === "float" ? "land" : "float"} /></Button>}
        {full && <Button data-kind="round" data-of="full" aria-label={at === "full" ? words.unfull : words.full} title={at === "full" ? words.unfull : words.full} onClick={at === "full" ? leave : fill}><Icon name={at === "full" ? "unfull" : "full"} /></Button>}
        <span data-slot="stem-said" role="status">{at === "float" && words.floatAt.replace("{corner}", place)}</span>
      </div>
    ),
    place: at !== "float" ? null : (
      <div data-slot="stem-place" style={{ "--stem-room": room } as CSSProperties}>
        <p>{words.floatAway}</p>
        <Button data-kind="back" onClick={() => { focus("float"); setAt("page"); }}><Icon name="land" />{words.floatBack}</Button>
      </div>
    ),
    bar: at !== "float" ? null : <Bar box={screen} corner={corner} width={width} put={put} size={size} back={back} />,
  };
}

/** The upper edge of the small box. The scene below it keeps its own hands: a drag there turns the camera. */
function Bar({ box, corner, width, put, size, back }: { box: RefObject<HTMLDivElement | null>; corner: Corner; width: number; put: (c: Corner) => void; size: (w: number) => void; back: () => void }) {
  const { words } = useBlock();
  const [upper, left] = [corner.startsWith("top"), corner.endsWith("left")];
  const hold = useRef<{ x: number; y: number; r: DOMRect; moved: boolean } | null>(null);
  const moved = useRef(false);
  const take = (e: PointerEvent<HTMLElement>) => {
    if (e.button) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    hold.current = { x: e.clientX, y: e.clientY, r: box.current!.getBoundingClientRect(), moved: false };
    moved.current = false;
  };
  const carry = (e: PointerEvent) => {
    const h = hold.current;
    if (!h) return;
    const [dx, dy] = [e.clientX - h.x, e.clientY - h.y];
    if (!h.moved && Math.hypot(dx, dy) < 5) return;
    h.moved = moved.current = true;
    const keep = (d: number, low: number, high: number) => Math.min(Math.max(d, low), Math.max(low, high));
    box.current!.style.translate = `${keep(dx, -h.r.left, innerWidth - h.r.right)}px ${keep(dy, -h.r.top, innerHeight - h.r.bottom)}px`;
  };
  const drop = () => {
    const was = hold.current;
    hold.current = null;
    if (!was?.moved) return;
    const r = box.current!.getBoundingClientRect();
    put(`${r.top + r.height / 2 < innerHeight / 2 ? "top" : "bottom"}-${r.left + r.width / 2 < innerWidth / 2 ? "left" : "right"}`);
  };
  const wide = (e: PointerEvent) => hold.current && fits(hold.current.r.width + (e.clientX - hold.current.x) * (left ? 1 : -1));
  const pull = (e: PointerEvent) => {
    const w = wide(e);
    if (w) box.current!.style.setProperty("--stem-float", `${w}px`);
  };
  const let_ = (e: PointerEvent) => {
    const w = wide(e);
    hold.current = null;
    if (w) size(w);
  };
  const quit = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    back();
  };
  const go = (e: KeyboardEvent) => {
    const [v, h] = corner.split("-");
    const to = { ArrowUp: `top-${h}`, ArrowDown: `bottom-${h}`, ArrowLeft: `${v}-left`, ArrowRight: `${v}-right` }[e.key] as Corner | undefined;
    if (!to) return;
    e.preventDefault();
    if (to !== corner) put(to);
  };
  const grow = (e: KeyboardEvent) => {
    const to = ({ ArrowUp: width + 20, ArrowRight: width + 20, ArrowDown: width - 20, ArrowLeft: width - 20, PageUp: width + 80, PageDown: width - 80, Home: LEAST, End: MOST } as Record<string, number>)[e.key];
    if (to === undefined) return;
    e.preventDefault();
    size(to);
  };
  const hands = { onPointerDown: take, onPointerMove: pull, onPointerUp: let_, onPointerCancel: let_ };
  return (
    <>
      <div data-slot="stem-bar" data-left={left || undefined} onKeyDown={quit}>
        <div data-slot="stem-size" role="slider" tabIndex={0} aria-label={words.floatSize} title={words.floatSize} aria-valuemin={LEAST} aria-valuemax={typeof window === "undefined" ? MOST : widest()} aria-valuenow={width} aria-valuetext={words.floatWide.replace("{w}", String(width))} onKeyDown={grow} {...hands}><Icon name="size" /></div>
        <Button data-kind="carry" aria-label={words.floatMove} title={words.floatMove} onPointerDown={take} onPointerMove={carry} onPointerUp={drop} onPointerCancel={drop} onKeyDown={go} onClick={() => { if (!moved.current) put(CORNERS[(CORNERS.indexOf(corner) + 1) % 4]); moved.current = false; }}><i aria-hidden="true" /></Button>
        <Button data-kind="round" aria-label={words.floatBack} title={words.floatBack} onClick={back}><Icon name="land" /></Button>
      </div>
      <div data-slot="stem-edge" data-left={left || undefined} data-upper={upper || undefined} aria-hidden="true" {...hands} />
    </>
  );
}
/** Keeps the views and the two buttons together at the end of a line. */
export const Tools = (props: ComponentProps<"div">) => <div data-slot="stem-tools" {...props} />;
