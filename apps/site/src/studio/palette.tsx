import { dark, light, Stem } from "@stemblocks/core";
import { toSvg } from "@stemblocks/core/svg";
import { Command, CommandEmpty, CommandGroup, CommandGroupLabel, CommandInput, CommandItem, CommandList } from "@ui-sdk/react/command";
import { Note } from "./fields.tsx";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { useEffect, useState } from "react";
import { useTheme } from "../ui/theme.tsx";
import { useDesk, useStudio } from "./context.tsx";
import { NODES } from "./model/core.ts";
import { addNode } from "./model/ops.ts";
import { PALETTE } from "./model/parts.ts";
import { EMPTY } from "./model/templates.ts";

/** Words that people look for, beside the ones in the format. */
const ALSO: Record<string, string> = { box: "cube block mass wall plate", sphere: "ball", cylinder: "rod shaft disc wheel", spring: "coil", damper: "dashpot shock", lathe: "pulley vase turned", extrude: "plate gear profile", sweep: "beam duct rail", tube: "pipe hose cable", arrow: "vector force velocity", trail: "path trace", stream: "field lines flow", flow: "charge particles water", source: "battery voltage", label: "text name", dimension: "length measure", line: "axis guide", surface: "membrane wave graph", evaporator: "refrigerator heat exchanger", boiler: "steam heat", valve: "throttle expansion", tracer: "drop particle follow", tank: "vessel reservoir", pipe: "tube duct", diode: "rectifier", led: "light", transistor: "bjt mosfet npn pnp nmos", opamp: "operational amplifier", gate: "logic and or not nand xor", transfer: "block diagram control", sum: "summing point", takeoff: "branch", terminal: "input output pin", signal: "block diagram arrow", fieldmap: "heatmap contour colour map temperature pressure potential", vectors: "quiver arrows velocity field", streamlines: "flow lines field lines", probe: "read value point sensor" };


const made = new Map<string, string>();
/** A picture of the part as it is added. An image, so nothing in it can run. */
function picture(type: string, theme: "light" | "dark"): string {
  const key = `${type} ${theme}`;
  let url = made.get(key);
  if (url === undefined) {
    try {
      const s = new Stem(addNode(EMPTY, type).doc, { calm: true });
      if (type === "trail") s.seek(2);
      s.sim.at(s.t);
      const svg = toSvg(s.items(true), s.camera(), { env: s.env, width: 160, theme: theme === "dark" ? dark : light });
      url = type === "group" ? "" : `data:image/svg+xml,${encodeURIComponent(svg)}`;
    } catch {
      url = "";
    }
    made.set(key, url);
  }
  return url;
}
function Thumb({ type }: { type: string }) {
  const theme = useTheme();
  const [src, set] = useState(() => made.get(`${type} ${theme}`) ?? "");
  // One after the other, so that the list opens at once
  useEffect(() => {
    const t = setTimeout(() => set(picture(type, theme)), 0);
    return () => clearTimeout(t);
  }, [type, theme]);
  return <span className="st-thumb" aria-hidden="true">{src ? <img src={src} alt="" /> : type === "group" ? <svg viewBox="0 0 32 20"><path d="M3 6V3h5M24 3h5v3M29 14v3h-5M8 17H3v-3" fill="none" stroke="currentColor" strokeWidth="1.25" /></svg> : null}</span>;
}

export function Palette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { desk, go } = useStudio();
  const selected = useDesk((v) => v.selected);
  const near = selected?.startsWith("nodes.") ? selected.slice(6) : undefined;
  const [q, setQ] = useState("");
  // Every word must be there. What has it in its name comes first
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = PALETTE.map((g) => ({ ...g, types: g.types.filter((t) => words.every((w) => `${t} ${ALSO[t] ?? ""} ${g.group} ${NODES[t].doc}`.toLowerCase().includes(w))) })).filter((g) => g.types.length);
  const named = (g: { types: string[] }) => g.types.some((t) => words.some((w) => `${t} ${ALSO[t] ?? ""}`.includes(w)));
  if (words.length) groups.sort((a, b) => +named(b) - +named(a));
  const add = (type: string) => {
    onOpenChange(false);
    setQ("");
    const r = addNode(desk.view.doc, type, near);
    desk.edit(r.doc, `Add a ${type}`);
    go(r.at);
  };
  return (
    <Dialog open={open} onOpenChange={(o) => (setQ(""), onOpenChange(o))}>
      <DialogBackdrop className="shade" />
      <DialogContent className="palette st-palette">
        <DialogTitle className="said">Add a part</DialogTitle>
        <Command filter={false} query={q} onQueryChange={(v) => setQ(v)} onAction={(v) => add(String(v))}>
          <div className="palette-in"><CommandInput placeholder="Find a part: spring, arrow, beam" aria-label="Find a part" /><kbd>Esc</kbd></div>
          <CommandList aria-label="Parts">
            <CommandEmpty>No part has this in its name. Try a simpler word, or build it from boxes, cylinders and tubes.</CommandEmpty>
            {groups.map((g) => (
              <CommandGroup key={g.group}>
                <CommandGroupLabel>{g.group}</CommandGroupLabel>
                {g.types.map((t) => <CommandItem key={t} value={t} label={t}><Thumb type={t} /><span><b>{t}</b><small><Note text={NODES[t].doc} /></small></span></CommandItem>)}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
