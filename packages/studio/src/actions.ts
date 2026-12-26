/** What the tree, the menus and the keys do to an entry. */
import type { StemDoc } from "./model/core.ts";
import type { Desk } from "./model/desk.ts";
import { duplicateEntry, family, moveNode, removeEntry, stepEntry, type Spot } from "./model/ops.ts";
import { rename } from "./model/names.ts";
import { get, isObj, split } from "./model/paths.ts";

/** One of these, in a sentence. */
export const ONE: Record<string, string> = {
  nodes: "part", params: "parameter", states: "state", lists: "list", vars: "formula", fns: "function", fields: "field", events: "event", plots: "plot", readouts: "readout", equations: "equation", story: "story step", checks: "check", parts: "kind of part", styles: "style", tones: "colour", maps: "colour map",
};
export const SECTION: Record<string, string> = {
  params: "Parameters", states: "States", lists: "Lists", vars: "Formulas", fns: "Functions", fields: "Fields", events: "Events", plots: "Plots", readouts: "Readouts", equations: "Equations", story: "Story", checks: "Checks", parts: "Own parts", styles: "Styles", tones: "Own colours", maps: "Own colour maps",
};
const text = (v: unknown): string => (typeof v === "string" ? v : isObj(v) ? String(v.en ?? Object.values(v)[0] ?? "") : "");
/** The name of an entry on the screen. */
export function nameOf(doc: StemDoc, at: string): string {
  const [section, key] = split(at);
  if (at === "block") return "About the block";
  if (!/^\d+$/.test(key)) return key;
  const v = get(doc, at);
  const name = isObj(v) ? text(v.title) || text(v.about) || text(v.label) || String(v.when ?? v.expr ?? "") : String(v ?? "");
  return name || `${ONE[section] ?? "entry"} ${+key + 1}`;
}
const short = (s: string) => (s.length > 32 ? `${s.slice(0, 30).trimEnd()}…` : s);

export function duplicate(desk: Desk, at: string): void {
  if (at === "block" || desk.view.slip) return;
  const r = duplicateEntry(desk.view.doc, at);
  desk.edit(r.doc, `Duplicate ${short(nameOf(desk.view.doc, at))}`, { select: r.at });
}
export function remove(desk: Desk, at: string): string | null {
  if (at === "block" || desk.view.slip) return null;
  const { doc } = desk.view;
  const [section, key] = split(at);
  const n = section === "nodes" ? family(doc.nodes, key).length - 1 : 0;
  const what = `${short(nameOf(doc, at))}${n ? ` and ${n} ${n === 1 ? "part" : "parts"} in it` : ""}`;
  // The neighbour is next, so that several can be taken away with the keyboard
  const all = Object.keys((doc as unknown as Record<string, object>)[section]);
  const next = removeEntry(doc, at);
  const left = Object.keys((next as unknown as Record<string, object>)[section] ?? {});
  const i = all.indexOf(key);
  const to = section === "nodes" || !/^\d+$/.test(key) ? [...all.slice(i + 1), ...all.slice(0, i).reverse()].find((k) => left.includes(k)) : left[Math.min(i, left.length - 1)];
  desk.edit(next, `Delete ${what}`, { select: to === undefined ? null : `${section}.${to}` });
  return `Deleted ${what}`;
}
export function step(desk: Desk, at: string, by: 1 | -1): void {
  if (at === "block" || desk.view.slip) return;
  const r = stepEntry(desk.view.doc, at, by);
  desk.edit(r.doc, `Move ${short(nameOf(desk.view.doc, at))} ${by < 0 ? "up" : "down"}`, { select: r.at });
}
export function move(desk: Desk, id: string, to: Spot): void {
  desk.edit(moveNode(desk.view.doc, id, to), to.in === undefined ? `Move ${id}` : `Move ${id} into ${to.in}`, { select: `nodes.${id}` });
}
/** Gives an entry a name. Throws with the reason when it cannot. */
export function name(desk: Desk, at: string, to: string): void {
  const [section, key] = split(at);
  desk.edit(rename(desk.view.doc, section, key, to), `Rename ${key} to ${to}`, { select: `${section}.${to}` });
}
