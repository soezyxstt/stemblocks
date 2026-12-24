"use client";
import { fmt, infoOf, inLocale, math, parseCite, partText, withUnit, type Part, type Stem } from "@stemblocks/core";
import { Button } from "@ui-sdk/react/button";
import { Fragment, useMemo, useRef, type ComponentProps, type MouseEvent, type ReactNode } from "react";
import { askOf, said, useBlock, useLive, useMaybeSnap, useSnap, useStem } from "./root.tsx";
import { Icon } from "./icons.tsx";

/** Maths. The symbols in \sym{name} belong to the model. */
export function StemTex({ children, ...props }: { children: string } & Omit<ComponentProps<"span">, "children">) {
  const { stem, tex } = useBlock();
  const html = useMemo(() => (tex ? tex(children) : math(children, (n) => infoOf(stem.block.doc, n)?.tex ?? texName(n))), [children, tex, stem]);
  return <span data-slot="stem-tex" {...props} dangerouslySetInnerHTML={{ __html: html }} />;
}
/** x1 reads as x with a small 1. */
const texName = (n: string) => n.replace(/^([A-Za-z])(\w+)$/, "$1_{$2}");
/** The symbol of a name in the model, as maths. */
export const symbolOf = (stem: Stem, name: string, tex?: string): string => tex ?? infoOf(stem.block.doc, name)?.tex ?? texName(name);

/** A number from the model that stays right while the block runs. */
export function StemValue({ name, of, digits = 3, unit, ...props }: { /** A name in the model */ name: string; /** Id of the block, when this is not inside it */ of?: string; digits?: number; unit?: string } & ComponentProps<"span">) {
  const stem = useStem(of as string);
  const top = useRef(0);
  const text = (s: Stem) => withUnit(fmt(s.sim.get(name), digits, s.locale, (top.current = Math.max(top.current, Math.abs(s.sim.get(name)) || 0))), unit ?? infoOf(s.block.doc, name)?.unit);
  const ref = useLive<HTMLSpanElement>(stem, (el, s) => put(el, text(s)), 100);
  return <span data-slot="stem-value" ref={ref} suppressHydrationWarning {...props}>{stem ? text(stem) : "…"}</span>;
}
function put(el: Element, s: string) {
  if (el.textContent !== s) el.textContent = s;
}
function LivePart({ p }: { p: Part & { t: "value" } }) {
  const { stem } = useBlock();
  const ref = useLive<HTMLSpanElement>(stem, (el, s) => put(el, partText(p, s.env, s.locale)), 100);
  return <span data-slot="stem-value" ref={ref} suppressHydrationWarning>{partText(p, stem.env, stem.locale)}</span>;
}

/** Points at a part of the scene, or at a name in the model. The rest steps back while it is pointed at. */
export function StemRef({ to, of, children, ...props }: { to: string; of?: string } & ComponentProps<"button">) {
  const stem = useStem(of as string);
  const snap = useMaybeSnap(stem);
  const on = () => stem && light(stem, to);
  const off = () => stem && unlight(stem);
  return (
    <button type="button" data-slot="stem-ref" data-on={snap?.selected === to || undefined} onPointerEnter={(e) => e.pointerType === "mouse" && on()} onPointerLeave={off} onFocus={on} onBlur={off}
      onClick={() => stem?.select(snap?.selected === to || !stem.block.doc.nodes[to] ? null : to)} {...props}>
      {children}
    </button>
  );
}
const lit = new WeakMap<Stem, readonly string[]>();
/** Shows where something is, until unlight. */
export function light(stem: Stem, to: string): void {
  const { doc, program, scene } = stem.block;
  if (!lit.has(stem)) lit.set(stem, stem.snap.focus);
  if (doc.nodes[to]) return stem.focus([to]);
  // A quantity is wherever a formula of the scene uses it
  const slot = program.scope.find(to);
  if (slot === undefined) return;
  const ids = scene.nodes.filter((n) => n.type !== "group" && n.deps.includes(slot)).map((n) => n.id);
  if (ids.length && ids.length < scene.nodes.filter((n) => n.type !== "group").length) stem.focus(ids);
}
export function unlight(stem: Stem): void {
  const was = lit.get(stem);
  if (!was) return;
  lit.delete(stem);
  stem.focus(was);
}

/** Text with live values, maths and pointers, as `say` and `about` have it. */
export function Rich({ parts, still = false }: { parts: readonly Part[]; still?: boolean }): ReactNode {
  const { stem } = useBlock();
  return parts.map((p, i) => (
    <Fragment key={i}>
      {p.t === "text" ? p.s : p.t === "tex" ? <StemTex>{p.s}</StemTex> : p.t === "ref" ? still ? p.s : <StemRef to={p.to}>{p.s}</StemRef> : still ? partText(p, stem.env, stem.locale) : <LivePart p={p} />}
    </Fragment>
  ));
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
    const el = document.querySelector(`[data-stem="${CSS.escape(cite.id)}"]`);
    if (el && !stem.visible) el.scrollIntoView({ block: "start", behavior: stem.calm ? "auto" : "smooth" });
  };
  return <a data-slot="stem-link" href={`#${cite.id}`} data-missing={!stem || undefined} onClick={go} {...props}>{children}</a>;
}

/** The words of the block: what it shows, the beat of the story, or the part that was picked. */
export function StemStory(props: ComponentProps<"div">) {
  const { stem, words, onAsk } = useBlock();
  const snap = useSnap(stem);
  const { block, beats } = stem;
  const at = beats.findIndex((b) => b.id === snap.beat);
  const part = snap.selected ? block.doc.nodes[snap.selected] : undefined;
  const about = part && partAbout(stem, snap.selected!);
  const now = part ? "part" : at >= 0 ? beats[at].id : "";
  const panel = (key: string, body: ReactNode) => (
    <div key={key} data-slot="stem-panel" data-now={now === key || undefined} aria-hidden={now !== key || undefined} inert={now !== key}>{body}</div>
  );
  return (
    <div data-slot="stem-story" {...props}>
      <div data-slot="stem-panels">
        {panel("", <p><Rich parts={inLocale(block.about, stem.locale)} still={now !== ""} /></p>)}
        {block.say.map(({ beat, words: w }) => panel(beat.id, <><p data-slot="stem-panel-title">{said(stem, beat.title)}</p><p><Rich parts={inLocale(w, stem.locale)} still={now !== beat.id} /></p></>))}
        {part && panel("part", <><p data-slot="stem-panel-title">{partName(stem, snap.selected!)}</p><p>{about}</p></>)}
      </div>
      <div data-slot="stem-steps">
        {part ? <Button onClick={() => stem.select(null)}>{words.close}</Button>
          : at >= 0 ? (
            <>
              <Button disabled={at === 0} onClick={() => stem.next(-1)}>{words.back}</Button>
              <Button data-kind="main" disabled={at === beats.length - 1} onClick={() => stem.next()}>{words.next}</Button>
              <span data-slot="stem-count">{at + 1} {words.of} {beats.length}</span>
              <Button onClick={() => stem.goto(null)}>{words.close}</Button>
            </>
          ) : beats.length > 0 && <Button data-kind="main" onClick={() => stem.tour()}><Icon name="play" />{words.walk}</Button>}
        {onAsk && <Button onClick={() => onAsk(askOf(stem))}><Icon name="ask" />{part ? words.askPart : words.ask}</Button>}
      </div>
      <span data-slot="stem-said" aria-live="polite">{part ? about : at >= 0 ? `${said(stem, beats[at].title)}. ${inLocale(block.say[at].words, stem.locale).map((p) => partText(p, stem.env, stem.locale)).join("")}` : ""}</span>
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
  for (let n: string | undefined = id; n; n = stem.block.doc.nodes[n]?.in) {
    const t = said(stem, stem.block.doc.nodes[n]?.about);
    if (t) return t;
  }
  return "";
}
