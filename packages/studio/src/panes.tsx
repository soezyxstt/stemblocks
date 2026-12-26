/** The panels beside and below the scene: which are folded away, and how they come back. Their sizes are kept by the groups themselves. */
import { createResizableController, ResizableHandle } from "@ui-sdk/react/resizable";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./icons.tsx";

export type Side = "left" | "below" | "right";
export const SIDES: Record<Side, string> = { left: "lists", below: "panel below the scene", right: "side panel" };
export type Panes = ReturnType<typeof usePanes>;

/** `kind` names the layout that is on the screen, because each has its own panels */
export function usePanes(kind: string) {
  const [cols] = useState(createResizableController);
  const [rows] = useState(createResizableController);
  const [folded, setFolded] = useState<Record<Side, boolean>>({ left: false, below: false, right: false });
  const of = useCallback((side: Side) => (side === "below" ? rows : cols), [cols, rows]);
  const read = useCallback(() => setFolded((was) => {
    const now = { left: cols.isCollapsed("left"), below: rows.isCollapsed("below"), right: cols.isCollapsed("right") };
    return (Object.keys(now) as Side[]).every((k) => now[k] === was[k]) ? was : now;
  }), [cols, rows]);
  /** The sides that must be open in the layout that comes next */
  const wanted = useRef(new Set<Side>());
  const later = useCallback((side: Side) => void wanted.current.add(side), []);
  const open = useCallback((side: Side) => void (of(side).isCollapsed(side) && of(side).expand(side)), [of]);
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
  const toggle = useCallback((side: Side) => (of(side).isCollapsed(side) ? of(side).expand(side) : of(side).collapse(side)), [of]);
  return useMemo(() => ({ cols, rows, folded, read, open, later, toggle }), [cols, rows, folded, read, open, later, toggle]);
}
export const Grip = ({ label }: { label: string }) => <ResizableHandle className="st-handle" aria-label={label} title="Drag to resize. Double-click to hide or show" />;
export function PaneButtons({ panes, sides }: { panes: Panes; sides: readonly Side[] }) {
  return <>{sides.map((side) => {
    const say = `${panes.folded[side] ? "Show" : "Hide"} the ${SIDES[side]}`;
    return <button key={side} type="button" className="st-tool st-pane" aria-label={say} aria-expanded={!panes.folded[side]} title={side === "right" ? `${say} (Ctrl B)` : say} onClick={() => panes.toggle(side)}><Icon name={side} /></button>;
  })}</>;
}
