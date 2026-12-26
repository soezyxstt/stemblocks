"use client";
import { fmt, infoOf, inLocale, math, mathSpans, parseCite, partText, plain, rawPick, texNow, told, replyOf, type Answer, type CAsk, toneCss, type Part, type Stem, type StemDoc, type Text } from "@stemblocks/core";
import { Button } from "@ui-sdk/react/button";
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { askOf, orWait, said, useBlock, useLive, useMaybeSnap, useSnap, useStem } from "./root.tsx";
import { Guessing } from "./guess.tsx";
import { Icon } from "./icons.tsx";
import { goalsOf, lowOf, roomOf, type Goal } from "./reach.ts";
import { tied } from "./tied.ts";
import { lacks, sentences } from "./waiting.ts";

/** Maths. The symbols in \sym{name} belong to the model. */
export function StemTex({ children, ...props }: { children: string } & Omit<ComponentProps<"span">, "children">) {
  const { stem, tex } = useBlock();
  const html = useMemo(() => drawTex(stem, tex, children), [children, tex, stem]);
  return <span data-slot="stem-tex" {...props} dangerouslySetInnerHTML={{ __html: html }} />;
}
const drawTex = (stem: Stem, tex: ((s: string) => string) | undefined, s: string) => (tex ? tex(s) : math(s, (n) => infoOf(stem.block.doc, n)?.tex ?? texName(n)));
/** Maths with values in it that move with the block. */
function LiveTex({ p }: { p: Part & { t: "tex" } }) {
  const { stem, tex } = useBlock();
  const was = useRef("");
  const ref = useLive<HTMLSpanElement>(stem, (el, s) => {
    const now = texNow(p, s.env, s.locale);
    if (now !== was.current) el.innerHTML = drawTex(s, tex, (was.current = now));
  }, 100);
  const html = useMemo(() => ({ __html: drawTex(stem, tex, texNow(p, stem.env, stem.locale)) }), [stem, tex, p]);
  return <span data-slot="stem-tex" ref={ref} suppressHydrationWarning dangerouslySetInnerHTML={html} />;
}
/** x1 reads as x with a small 1. */
const texName = (n: string) => n.replace(/^([A-Za-z])(\w+)$/, "$1_{$2}");
/** The symbol of a name in the model, as maths. */
export const symbolOf = (stem: Stem, name: string, tex?: string): string => tex ?? infoOf(stem.block.doc, name)?.tex ?? texName(name);

/** A number from the model that stays right while the block runs. */
export function StemValue({ name, of, digits, unit, ...props }: { /** A name in the model */ name: string; /** Id of the block, when this is not inside it */ of?: string; digits?: number; unit?: string } & ComponentProps<"span">) {
  const stem = useStem(of as string);
  const top = useRef(0);
  const text = (s: Stem) => told(s.sim.read(name), digits ?? infoOf(s.block.doc, name)?.digits ?? 3, { unit: unit ?? infoOf(s.block.doc, name)?.unit }, s.env, s.locale, (top.current = Math.max(top.current, Math.abs(s.sim.get(name)) || 0)));
  const ref = useLive<HTMLSpanElement>(stem, (el, s) => put(el, text(s)), 100);
  return <span data-slot="stem-value" ref={ref} suppressHydrationWarning {...props}>{stem ? text(stem) : "…"}</span>;
}
function put(el: Element, s: string) {
  if (el.textContent !== s) el.textContent = s;
}
function LivePart({ p }: { p: Part & { t: "value" } }) {
  const { stem, words } = useBlock();
  const text = (s: Stem) => orWait(s, words, p.f(s.env), partText(p, s.env, s.locale));
  const ref = useLive<HTMLSpanElement>(stem, (el, s) => put(el, text(s)), 100);
  return <span data-slot="stem-value" ref={ref} suppressHydrationWarning>{text(stem)}</span>;
}
/**
 * The words of a beat. While a slow run has not reached the moment that they tell about, the sentences with its
 * numbers wait, and one line says why.
 */
function Telling({ parts }: { parts: readonly Part[] }) {
  const { stem, words } = useBlock();
  const all = useMemo(() => sentences(parts), [parts]);
  const waits = (s: Stem) => (s.counting ? all.map((x) => lacks(x, s.env)) : all.map(() => false));
  const ref = useLive<HTMLParagraphElement>(stem, (el, s) => {
    const now = waits(s);
    now.forEach((on, i) => ((el.children[i] as HTMLElement).hidden = on));
    (el.lastElementChild as HTMLElement).hidden = !now.includes(true);
  }, 100);
  const now = waits(stem);
  return (
    <p ref={ref}>
      {all.map((x, i) => <span key={i} hidden={now[i]} suppressHydrationWarning><Rich parts={x} /></span>)}
      <small data-slot="stem-wait" hidden={!now.includes(true)} suppressHydrationWarning>{words.countingAll}</small>
    </p>
  );
}

/** An own colour of the document, where the page needs it. */
export function toned(doc: StemDoc, tone: string): CSSProperties | undefined {
  const own = toneCss(doc, tone);
  return own ? ({ "--tone": own } as CSSProperties) : undefined;
}

/** Points at a part of the scene, or at a name in the model. The rest steps back while it is pointed at. */
export function StemRef({ to, of, children, ...props }: { to: string; of?: string } & ComponentProps<"button">) {
  const stem = useStem(of as string);
  const marked = useMaybeSnap(stem, (s) => s.selected === to);
  const on = () => stem && light(stem, to);
  const off = () => stem && unlight(stem);
  return (
    <button type="button" data-slot="stem-ref" data-on={marked || undefined} onPointerEnter={(e) => e.pointerType === "mouse" && on()} onPointerLeave={off} onFocus={on} onBlur={off}
      onClick={() => stem?.select(marked || !stem.block.flat.nodes[to] ? null : to)} {...props}>
      {children}
    </button>
  );
}
const lit = new WeakMap<Stem, readonly string[]>();
/** Shows where something is, until unlight. */
export function light(stem: Stem, to: string): void {
  const { flat: doc, program, scene, links } = stem.block;
  const target = doc.nodes[to] ? ({ kind: "node", id: to } as const) : ({ kind: "sym", id: to } as const);
  if (links.resolve(target)) {
    stem.hover(target);
    return;
  }
  if (!lit.has(stem)) lit.set(stem, stem.snap.focus);
  if (doc.nodes[to]) return stem.focus([to]);
  // A quantity is wherever a formula of the scene uses it
  const slot = program.scope.find(to);
  if (slot === undefined) return;
  const ids = scene.nodes.filter((n) => n.type !== "group" && n.deps.includes(slot)).map((n) => n.id);
  if (ids.length && ids.length < scene.nodes.filter((n) => n.type !== "group").length) stem.focus(ids);
}
export function unlight(stem: Stem): void {
  stem.hover(null);
  const was = lit.get(stem);
  if (!was) return;
  lit.delete(stem);
  stem.focus(was);
}

/** Text with live values, maths and pointers, as `say` and `about` have it. In a button, `flat` leaves the pointers as words. */
export function Rich({ parts, flat = false }: { parts: readonly Part[]; flat?: boolean }): ReactNode {
  return tied(parts).map(({ part: p, before, after }, i) => {
    const it = p.t === "text" ? p.s : p.t === "tex" ? p.live ? <LiveTex p={p} /> : <StemTex>{p.s}</StemTex> : p.t === "ref" ? <StemRef to={p.to}>{p.s}</StemRef> : <LivePart p={p} />;
    if (flat && p.t === "ref") return before + p.s + after;
    return before || after ? <span key={i} data-slot="stem-tied">{before}{it}{after}</span> : <Fragment key={i}>{it}</Fragment>;
  });
}
/** Plain text that may hold `$...$` maths, rendered with StemTex. */
export function Maths({ text }: { text: string }): ReactNode {
  const spans = mathSpans(text);
  if (spans.length === 1 && spans[0].t === "text") return spans[0].s;
  return spans.map((p, i) => <Fragment key={i}>{p.t === "tex" ? <StemTex>{p.s}</StemTex> : p.s}</Fragment>);
}

const bareTex = (s: string) => s.replace(/[\s{}]|\\(?:mathrm|text)/g, "");
/** A name with its maths. The symbol that stands beside it is not said twice: "Centre of mass x_G" with x_G. */
export function Named({ text, tex }: { text: Text | undefined; tex?: string }): ReactNode {
  const { stem } = useBlock();
  const raw = rawPick(text, stem.locale);
  const spans = tex ? mathSpans(raw) : [];
  const last = spans.at(-1);
  if (!last || last.t !== "tex" || bareTex(last.s) !== bareTex(tex!)) return <Maths text={raw} />;
  return spans.slice(0, -1).map((p, i) => <Fragment key={i}>{p.t === "tex" ? <StemTex>{p.s}</StemTex> : i === spans.length - 2 ? p.s.trimEnd() : p.s}</Fragment>);
}

/**
 * A link to a moment: `stem:block-id?t=2.4&k=300`. Give it to your Markdown renderer as `a`, and
 * the links an assistant writes move the block instead of the page.
 */
export function StemLink({ href = "", children, onClick, ...props }: ComponentProps<"a">) {
  const cite = parseCite(href);
  const stem = useStem(cite?.id ?? "");
  if (!cite) return <a href={href} onClick={onClick} {...props}>{children}</a>;
  const go = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    e.preventDefault();
    if (!stem || !stem.go(cite)) return;
    // Beside a figure without its story the text itself says what to see
    if (!tellers.get(stem)) stem.answer("skipped");
    const el = document.querySelector(`[data-stem="${CSS.escape(cite.id)}"]`);
    if (el && !stem.visible) el.scrollIntoView({ block: "start", behavior: stem.calm ? "auto" : "smooth" });
  };
  return <a data-slot="stem-link" href={`#${cite.id}`} data-missing={!stem || undefined} onClick={go} {...props}>{children}</a>;
}

/** How many stories are on the page for a block. Without one nobody can answer its questions. */
const tellers = new WeakMap<Stem, number>();

/** The scene of a block, and whether it sticks above the words. Only then it takes room from them. */
function above(el: HTMLElement) {
  const fig = el.closest<HTMLElement>("[data-slot=stem]");
  const screen = fig?.querySelector<HTMLElement>("[data-slot=stem-screen]");
  if (!fig || !screen) return undefined;
  const look = getComputedStyle(screen);
  return { fig, screen, bar: parseFloat(look.top) || 0, sticks: (screen.dataset.free !== undefined || look.position === "sticky") && screen.offsetWidth > fig.offsetWidth * 0.8 };
}

/** From the top of a part to the lower end of another one. */
const spanOf = (el: HTMLElement, end: HTMLElement) => end.getBoundingClientRect().bottom - el.getBoundingClientRect().top;
/** Gives the scene its place and its height again. */
function restore(screen: HTMLElement): void {
  delete screen.dataset.free;
  delete screen.dataset.low;
  screen.style.removeProperty("--stem-low");
}

/**
 * Scrolls as little as needed to have `el` below the scene, or all of the story where it fits.
 * What does not fit is shown from its top. With `alone` the scene gives up its place where both do not fit.
 * `end` is a part further down that comes along where there is room for all from `el` to there. With `runs` the scene
 * has something to show meanwhile: before it gives up its place it gets lower, without the rows that are not needed.
 */
function bring(el: HTMLElement, story: HTMLElement, calm: boolean, alone: boolean, close: boolean, end?: HTMLElement | null, runs = false): void {
  const on = above(el);
  if (!on) return;
  const { fig, screen, bar, sticks } = on;
  restore(screen);
  const room = (height: number, more: { alone: boolean; close: boolean }) => roomOf({
    height, window: innerHeight, bar, scene: sticks ? screen.offsetHeight : 0,
    pad: parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0, ...more,
  });
  const all = room(story.offsetHeight, { alone: false, close: false });
  const whole = sticks && all.block === "nearest";
  if (runs && sticks && !whole && !(end && room(spanOf(el, end), { alone: false, close: false }).block === "nearest")) {
    screen.dataset.low = "";
    const rest = screen.offsetHeight - screen.querySelector<HTMLElement>("[data-slot=stem-scene]")!.offsetHeight;
    const high = lowOf({ needs: end ? [spanOf(el, end), el.offsetHeight] : [el.offsetHeight], window: innerHeight, bar, rest });
    if (high) screen.style.setProperty("--stem-low", `${high}px`);
    else restore(screen);
  }
  const from = el.getBoundingClientRect().top;
  const both = end && !whole ? room(spanOf(el, end), { alone, close: false }) : undefined;
  const joint = both?.block === "nearest" ? both : undefined;
  const { margin, free, block } = whole ? all : joint ?? room(el.offsetHeight, { alone, close: close && sticks });
  if (free) screen.dataset.free = "";
  fig.style.setProperty("--stem-clear", `${margin}px`);
  // The two fit, so the page has to move for one of them only
  (whole ? story : joint && from >= joint.clear ? end! : el).scrollIntoView({ block, behavior: calm ? "auto" : "smooth" });
}

/**
 * After a choice: the option and its reply, together where they fit. If not, the reply comes, and says itself what was chosen.
 * Where the two fit, the page has to move for one of them only.
 */
function answered(reply: HTMLElement): HTMLElement {
  const ask = reply.closest<HTMLElement>("[data-slot=stem-ask]");
  const option = ask?.querySelector<HTMLElement>("[data-slot=stem-option][aria-pressed=true]");
  const on = above(reply);
  if (!ask || !option || !on) return reply;
  delete ask.dataset.apart;
  if (!on.sticks) return reply;
  const [from, to] = [option.getBoundingClientRect().top, reply.getBoundingClientRect().bottom];
  const { clear, block } = roomOf({ height: to - from, window: innerHeight, bar: on.bar, scene: on.screen.offsetHeight, pad: parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0, alone: false });
  if (block === "start") ask.dataset.apart = "";
  return block === "nearest" && from < clear ? option : reply;
}

/** Whether a story that plays by itself stands in the window, below a scene that sticks above it. */
function led(el: HTMLElement, touring: boolean): boolean {
  const on = touring ? above(el) : undefined;
  if (!on?.sticks) return false;
  const { top, bottom } = el.getBoundingClientRect();
  return top < innerHeight && bottom > on.screen.getBoundingClientRect().bottom;
}

/** The words of the block: what it shows, the beat of the story, or the part that was picked. */
export function StemStory(props: ComponentProps<"div">) {
  const { stem, words, onAsk } = useBlock();
  useSnap(stem, (s) => s.version);
  const picked = useSnap(stem, (s) => s.selected);
  const beat = useSnap(stem, (s) => s.beat);
  const waits = useSnap(stem, () => !!stem.asking);
  const chosen = useSnap(stem, (s) => (beat === null ? undefined : s.answers[beat]));
  const { block, beats } = stem;
  const at = beats.findIndex((b) => b.id === beat);
  const now = at < 0 ? undefined : block.say[at];
  const part = picked ? block.doc.nodes[picked] : undefined;
  const about = part && partAbout(stem, picked!);
  const text = (w: Parameters<typeof inLocale>[0]) => {
    const all = sentences(inLocale(w, stem.locale));
    const there = stem.counting ? all.filter((x) => !lacks(x, stem.env)) : all;
    return there.map((x) => plain(x, stem.env, stem.locale)).join("") + (there.length < all.length ? ` ${words.countingAll}` : "");
  };
  const reply = now?.ask && replyOf(stem);

  useEffect(() => {
    tellers.set(stem, (tellers.get(stem) ?? 0) + 1);
    return () => void tellers.set(stem, tellers.get(stem)! - 1);
  }, [stem]);
  // A button that goes away hands the focus to the one that takes its place
  const box = useRef<HTMLDivElement>(null);
  // Keep the controls outside the clipping area. The inner panel stays at
  // its natural height, even when a new answer interrupts the transition.
  const stage = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const frame = stage.current!;
    const panel = frame.firstElementChild!;
    const measure = () => {
      frame.style.height = panel.getBoundingClientRect().height + "px";
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [beat, picked, chosen]);
  const held = useRef(false);
  const steps = part ? "part" : at < 0 ? "start" : "story";
  useEffect(() => {
    if (held.current && !box.current!.contains(document.activeElement)) box.current!.querySelector<HTMLElement>("[data-first]")?.focus({ preventScroll: true });
    held.current = false;
  }, [steps, waits]);
  const keep = () => {
    held.current = true;
  };
  // On a small screen what a click brings can lie below the edge, or under the scene that stays in sight
  const asked = useRef(-Infinity);
  useEffect(() => {
    // A story that plays on by itself takes the reader along, as long as they still look at its words
    // The answer and the end of the wait can come in two steps, so one click counts for a while
    if (performance.now() - asked.current > 3000 && !led(box.current!, stem.snap.touring)) return undefined;
    const sketch = now?.ask?.guess?.kind === "sketch";
    const goals = goalsOf({ asks: !!now?.ask, waits, sketch });
    const find = (x: Goal) => (x === "story" ? box.current : box.current?.querySelector<HTMLElement>(`[data-slot="stem-${x}"]`));
    const show = () => {
      const found = goals.map(find).find((x) => x);
      const el = found?.dataset.slot === "stem-reply" ? answered(found) : found;
      if (el) bring(el, box.current!, stem.calm, waits ? now?.ask?.guess?.kind !== "place" : sketch, waits, sketch && !waits ? find("reply") : null, sketch && !waits);
    };
    show();
    // Panels that open or shut move everything once more, and so does a scene that grows by the names of
    // its events. The page follows until the reader takes over
    let late = setTimeout(show, 450);
    const sizes = new ResizeObserver(() => {
      clearTimeout(late);
      late = setTimeout(show, 150);
    });
    const on = above(box.current!);
    if (on?.sticks) for (const e of [on.screen, box.current!]) sizes.observe(e);
    const stop = () => {
      clearTimeout(late);
      sizes.disconnect();
    };
    const own = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
    const taken = () => {
      asked.current = -Infinity;
      stop();
    };
    for (const e of own) addEventListener(e, taken, { passive: true, once: true });
    return () => {
      stop();
      for (const e of own) removeEventListener(e, taken);
    };
  }, [stem, beat, chosen, waits, now]);

  // In another step the scene has its own height again, however the reader came there
  useEffect(() => () => {
    const screen = box.current && above(box.current)?.screen;
    if (screen) restore(screen);
  }, [stem, beat]);

  const bar = (
    <div data-slot="stem-steps">
      {part ? <Button data-first="" onClick={() => { keep(); stem.select(null); }}>{words.close}</Button>
        : now ? (
          <>
            <Button disabled={at === 0} focusableWhenDisabled onClick={() => stem.next(-1)}>{words.back}</Button>
            <Button data-first="" data-kind={waits ? undefined : "main"} disabled={at === beats.length - 1} focusableWhenDisabled onClick={() => stem.next()}>{words.next}</Button>
            <span data-slot="stem-count">{at + 1} {words.of} {beats.length}</span>
            <Button onClick={() => { keep(); stem.goto(null); }}>{words.close}</Button>
          </>
        ) : beats.length > 0 && <Button data-first="" data-kind="main" onClick={() => { keep(); stem.tour(); }}><Icon name="play" />{words.walk}</Button>}
      {onAsk && <Button data-of="ask" onClick={() => onAsk(askOf(stem))}><Icon name="ask" />{part ? words.askPart : words.ask}</Button>}
    </div>
  );
  return (
    <div data-slot="stem-story" ref={box} onClickCapture={() => void (asked.current = performance.now())} {...props}>
      {/* In the story the steps stand above the words, so that they stay in place whatever the length of a text */}
      {(part || now) && bar}
      <div data-slot="stem-story-stage" ref={stage}>
      <div key={part ? "part" : (beat ?? "")} data-slot="stem-panel" data-path={part ? `nodes.${picked}` : now ? `story.${at}` : undefined}>
        {part ? <><p data-slot="stem-panel-title">{partName(stem, picked!)}</p><p>{about}</p></>
          : !now ? <p><Rich parts={inLocale(block.about, stem.locale)} /></p>
          : (
            <>
              {now.ask?.guess ? <Guessing ask={now.ask} guess={now.ask.guess} keep={keep} /> : now.ask && <Question ask={now.ask} chosen={chosen} skip={() => { keep(); stem.answer("skipped"); }} />}
              {/* The title says what the reader will understand, so it comes after the choice */}
              {!waits && <div data-slot="stem-say"><p data-slot="stem-panel-title"><Named text={now.beat.title} /></p><Telling parts={inLocale(now.words, stem.locale)} /></div>}
              {/* On a phone the question and the reply have pushed the steps out of sight */}
              {!waits && now.ask && at < beats.length - 1 && <Button data-kind="main" data-of="on" onClick={() => stem.next()}>{words.next}</Button>}
            </>
          )}
      </div>
      </div>
      {!part && !now && bar}
      <Heard text={part ? about ?? "" : !now ? "" : waits ? `${words.predict} ${text(now.ask!.question)}` : `${reply ? `${reply.right ? `${words.right} ` : now.ask!.guess ? "" : `${words.wrong} `}${text(reply.words)} ` : ""}${said(stem, now.beat.title)}. ${text(now.words)}`} on={`${part ? picked : beat}|${waits}|${String(chosen)}`} />
    </div>
  );
}
/**
 * What a screen reader is told when a step changes: once, with the numbers of that moment. A reader who goes through
 * the page line by line finds the same words in the panel, so they do not stay here.
 */
function Heard({ text, on }: { text: string; on: string }) {
  const [now, setNow] = useState("");
  const latest = useRef(text);
  latest.current = text;
  const first = useRef(on);
  useEffect(() => {
    // Nobody has to hear what stood there when the page came
    if (first.current === on) return undefined;
    first.current = "";
    // An answer and the end of the wait can come in two renders. Only the last one is said
    const soon = setTimeout(() => setNow(latest.current), 80);
    const late = setTimeout(() => setNow(""), 5000);
    return () => {
      clearTimeout(soon);
      clearTimeout(late);
    };
  }, [on]);
  return <span data-slot="stem-said" aria-live="polite">{now}</span>;
}
/** The question before a beat. After the choice it stays, with the reply, and another option can be tried. */
function Question({ ask, chosen, skip }: { ask: CAsk; chosen: Answer | undefined; skip: () => void }) {
  const { stem, words } = useBlock();
  const id = useId();
  const reply = typeof chosen === "number" ? ask.options[chosen] : undefined;
  return (
    <div data-slot="stem-ask" role="group" aria-labelledby={id}>
      <p id={id} data-slot="stem-question"><small>{words.predict}</small> <Rich parts={inLocale(ask.question, stem.locale)} /></p>
      <div data-slot="stem-options">
        {ask.options.map((o, i) => (
          <button key={i} type="button" data-slot="stem-option" aria-pressed={chosen === i} onClick={() => stem.answer(i)}>
            <span><Rich parts={inLocale(o.text, stem.locale)} flat /></span>
            {chosen === i && <small aria-hidden="true">{words.chosen}</small>}
          </button>
        ))}
      </div>
      {chosen === undefined && <Button data-kind="skip" onClick={skip}>{words.skip}</Button>}
      {reply && <p key={String(chosen)} data-slot="stem-reply"><small data-slot="stem-chosen" aria-hidden="true">{words.chosen}: <Rich parts={inLocale(reply.text, stem.locale)} flat /></small><b>{reply.right ? words.right : words.wrong}</b> <Rich parts={inLocale(reply.reply, stem.locale)} /></p>}
    </div>
  );
}
/** leftCart reads as Left cart. */
function partName(stem: Stem, id: string): string {
  const n = stem.block.doc.nodes[id];
  const own = said(stem, (n.label ?? undefined) as string | undefined);
  if (own && !/[${[]/.test(own)) return own;
  const s = id.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").toLowerCase();
  return s[0].toUpperCase() + s.slice(1);
}
function partAbout(stem: Stem, id: string): string {
  for (let n: string | undefined = id; n; n = stem.block.flat.nodes[n]?.in) {
    const t = said(stem, stem.block.flat.nodes[n]?.about);
    if (t) return t;
  }
  return "";
}
