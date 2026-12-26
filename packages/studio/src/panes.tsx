/** The panels beside and below the scene: which are folded away, and how they come back. Their sizes are kept by the groups themselves. */
import { createResizableController, Resizable, ResizableHandle, ResizablePanel } from "@ui-sdk/react/resizable";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Icon } from "./icons.tsx";
import { prefs, watchPrefs, type Place } from "./model/prefs.ts";

export type Side = "projects" | "left" | "below" | "right";
const WHERE: Record<Place, string> = { below: "below", above: "above", left: "left of", right: "right of" };
const NAMES: Record<Side, (place: Place) => string> = { projects: () => "projects", left: () => "lists", below: (p) => `panel ${WHERE[p]} the scene`, right: () => "side panel" };
export const usePlaces = () => useSyncExternalStore(watchPrefs, prefs);
/** How large each panel was when it was last open */
const sizes = new Map<string, number>();
const GLIDE = 320;
/** Folds or opens a panel in one movement. What is in it keeps its size on the way, so no line of text breaks anew. */
function glide(id: string, act: () => void): void {
  const pane = document.querySelector<HTMLElement>(`[data-pane="${id}"]`);
  const group = pane?.parentElement;
  if (!pane || !group || matchMedia("(prefers-reduced-motion: reduce)").matches) return act();
  const tall = group.classList.contains("st-rows");
  const key = `${id} ${tall}`;
  const now = tall ? pane.offsetHeight : pane.offsetWidth;
  if (now > 1 && !group.dataset.glide) sizes.set(key, now);
  const size = sizes.get(key);
  if (size) {
    pane.style.setProperty("--kept", `${size}px`);
    pane.dataset.kept = group.firstElementChild === pane ? "end" : "start";
  }
  const run = String(+(group.dataset.glide ?? 0) + 1);
  group.dataset.glide = run;
  // The first frame has the old sizes, or there is nothing to move from
  void pane.offsetWidth;
  act();
  setTimeout(() => {
    if (group.dataset.glide !== run) return;
    delete group.dataset.glide;
    // Also of another panel that moved a moment before
    for (const p of group.querySelectorAll<HTMLElement>(":scope > [data-kept]")) {
      delete p.dataset.kept;
      p.style.removeProperty("--kept");
    }
  }, GLIDE);
}
export type Panes = ReturnType<typeof usePanes>;

/** `kind` names the layout that is on the screen, because each has its own panels */
export function usePanes(kind: string) {
  const [cols] = useState(createResizableController);
  const [rows] = useState(createResizableController);
  /** The column of the projects stands outside the others, so that they do not start again with it */
  const [outer] = useState(createResizableController);
  const [folded, setFolded] = useState<Record<Side, boolean>>({ projects: false, left: false, below: false, right: false });
  const of = useCallback((side: Side) => (side === "projects" ? outer : side === "below" ? rows : cols), [cols, rows, outer]);
  const read = useCallback(() => setFolded((was) => {
    const now = { projects: outer.isCollapsed("projects"), left: cols.isCollapsed("left"), below: rows.isCollapsed("below"), right: cols.isCollapsed("right") };
    return (Object.keys(now) as Side[]).every((k) => now[k] === was[k]) ? was : now;
  }), [cols, rows, outer]);
  /** The sides that must be open in the layout that comes next */
  const wanted = useRef(new Set<Side>());
  const later = useCallback((side: Side) => void wanted.current.add(side), []);
  const open = useCallback((side: Side) => void (of(side).isCollapsed(side) && glide(side, () => of(side).expand(side))), [of]);
  // A layout from the last visit comes back without an event
  useEffect(() => {
    read();
    const t = requestAnimationFrame(() => {
      wanted.current.forEach(open);
      wanted.current.clear();
      read();
    });
    return () => cancelAnimationFrame(t);
  }, [read, open, kind]);
  const toggle = useCallback((side: Side) => glide(side, () => void (of(side).isCollapsed(side) ? of(side).expand(side) : of(side).collapse(side))), [of]);
  return useMemo(() => ({ cols, rows, outer, folded, read, open, later, toggle }), [cols, rows, outer, folded, read, open, later, toggle]);
}
export const Grip = ({ label }: { label: string }) => <ResizableHandle className="st-handle" aria-label={label} title="Drag to resize. Double-click to hide or show" />;
/** One panel of a group. The scene has no `grip`: the panels beside it are pulled at their edge */
export type Pane = { id: string; size?: number; min?: number | `${number}rem`; max?: number; grip?: string; children: ReactNode };
/** Panels in a row or a column. Another order is another layout, with sizes of its own. */
export function Group({ name, by, panes, column = false, className = "", all }: { name: string; by: "cols" | "rows" | "outer"; panes: Panes; column?: boolean; className?: string; all: readonly Pane[] }) {
  const order = `${name}-${column ? "column" : "row"}:${all.map((p) => p.id).join("-")}`;
  return (
    <Resizable key={order} className={`${column ? "st-rows" : "st-cols"} ${className}`} orientation={column ? "vertical" : "horizontal"} autoSaveId={`stemblocks-studio:${order}`} controller={panes[by]} onLayoutChange={panes.read}>
      {all.map((p, i) => (
        <Fragment key={p.id}>
          {i > 0 && <Grip label={p.grip ?? all[i - 1].grip ?? "Size of the panel"} />}
          <ResizablePanel id={p.id} data-pane={p.id} defaultSize={p.size} minSize={p.min} maxSize={p.max} collapsible={!!p.grip}>{p.children}</ResizablePanel>
        </Fragment>
      ))}
    </Resizable>
  );
}
/** The scene, and what students get beside it, at the side that the person has chosen */
export function Scene({ panes, stage, size, grip, children }: { panes: Panes; stage: ReactNode; /** Of the panel, in percent */ size: number; grip: string; children: ReactNode }) {
  const { below } = usePlaces();
  const scene: Pane = { id: "scene", min: 25, children: stage };
  const more: Pane = { id: "below", size, min: 15, grip, children };
  return <Group name="scene" by="rows" panes={panes} column={below === "below" || below === "above"} all={below === "above" || below === "left" ? [more, scene] : [scene, more]} />;
}
export function PaneButtons({ panes, sides }: { panes: Panes; sides: readonly Side[] }) {
  const at = usePlaces();
  return <>{sides.map((side) => {
    const say = `${panes.folded[side] ? "Show" : "Hide"} the ${NAMES[side](at.below)}`;
    // The lists stand opposite the side panel
    const icon = side === "projects" ? "list" : side === "below" ? at.below : (side === "right") === (at.panel === "right") ? "right" : "left";
    const keys = { right: " (Ctrl B)", below: " (Ctrl J)", projects: "", left: "" }[side];
    return <button key={side} type="button" className="st-tool st-pane" aria-label={say} aria-expanded={!panes.folded[side]} title={say + keys} onClick={() => panes.toggle(side)}><Icon name={icon} /></button>;
  })}</>;
}
