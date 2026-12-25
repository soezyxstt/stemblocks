/**
 * Places that nobody typed. A group can put what is in it in a row, a column, a grid or a flow, a node
 * can stand beside another one, and parts that are joined by lines find a place by themselves.
 *
 * This file says who is placed by what, and has the arithmetic. `arrange.ts` measures what the nodes
 * draw and writes the places into the values that the scene reads.
 */
import { bandOf } from "./loupe.ts";
import { nearest } from "./expr.ts";
import { expr, f, node as named, obj, one, type Field } from "./form.ts";
import { circuitPlaces, PARTS } from "./circuit.ts";
import { CHIPS, flowOf, TWO } from "./signal.ts";
import { loopPlaces } from "./place.ts";
import type { SceneNode, StemDoc, View } from "./types.ts";
import type { NodeType } from "./vocab.ts";

/** Left, bottom, right and top, in the space of the group. */
export type Box = [x0: number, y0: number, x1: number, y1: number];
/** What a node draws, with its words and without them. */
export type Size = { all: Box; body: Box };

// ------------------------------------------------------------------ the format

const ALIGN = ["center", "top", "bottom", "left", "right"] as const;
const ROOMS = ["all", "run"] as const;
type Align = (typeof ALIGN)[number];
type Room = (typeof ROOMS)[number];

export const LAYOUT_DOCS: Record<string, string> = {
  row: "row, column, grid: everything in the group without an `at` stands side by side, below each other or in rows and columns, in the order of the document. The real sizes count, words included, so nothing overlaps.",
  column: "", grid: "",
  circuit: "circuit: resistors, sources and other parts with two ends stand around a loop, as the wires between them say. Leave out their `from` and `to`.",
};
export const LAYOUT_FIELDS: Record<string, Field> = {
  gap: expr("Between the things in a row, column, grid or flow, in units of the scene. 4 % of the width of the picture by default"),
  align: one(ALIGN, "How the things in a row (top, center, bottom) or a column (left, center, right) line up, by their shapes and not by their words. center by default"),
  columns: f("number", "Of a grid. By default as many as give the largest picture"),
  wrap: f("bool", "A row or a column goes on in a next line where that gives a larger picture, so a row on a wide page can be a column on a phone"),
  room: one(ROOMS, "How much room each thing gets. all: as much as it ever needs, over the whole run and all settings, so nothing moves. run: as much as it needs with the settings of now. all by default"),
};
const SIDES = ["right", "left", "above", "below"] as const;
type Side = (typeof SIDES)[number];
/** The other shape of `at`: beside another node. */
export const BESIDE: Field = obj({
  ...Object.fromEntries(SIDES.map((s) => [s, named([], `Stands ${s === "right" ? "to the right of" : s === "left" ? "to the left of" : s} this node`)])),
  gap: expr("Room between the two, in units of the scene. 4 % of the width of the picture by default, and less for a label"),
  align: one(ALIGN, "How it lines up with that node: top, center or bottom when it stands to the left or right, and left, center or right when it stands above or below. center by default"),
  shift: f("point", "Moves it by [x, y] after that"),
  room: one(ROOMS, "run by default: it follows when that node grows with a setting, and stands still while the block plays. all: it keeps clear of all settings and never moves"),
}, 'Beside another node: { "right": "pump" }. Two sides at once take x from one node and y from the other');

// ------------------------------------------------------------------ who is placed by what

type Raw = SceneNode & Record<string, unknown>;
/** Things that a group places. The group without a name is the scene itself. */
export type Rack = { group: string; kind: "row" | "column" | "grid" | "flow"; ids: string[]; links: { from: string; to: string }[]; align: Align; columns?: number; wrap: boolean; room: Room };
export type Beside = { id: string; sides: { side: Side; to: string }[]; align: Align; room: Room };
export type Unit = { rack: Rack; beside?: undefined } | { beside: Beside; rack?: undefined };
export type Plan = {
  /** Fields that follow from the document alone, such as both ends of a resistor */
  give: Record<string, Partial<SceneNode>>;
  /** Nodes that get their place when the scene is measured */
  laid: Set<string>;
  /** What to work out, each after what it needs */
  units: Unit[];
};
type Err = (path: string, message: string, hint?: string) => void;

const base = (s: unknown) => String(s).split(".")[0];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const PAIRS = new Set([...PARTS, ...TWO].filter((t) => t !== "wire"));
/** A part with two ends that does not say where they are. */
const isOpen = (n: SceneNode): boolean => PAIRS.has(n.type) && n.from === undefined && n.to === undefined;
/** What is wrong with the ends of a part, once the layout has given all it can. */
export function endsWrong(n: SceneNode): [message: string, hint: string] | undefined {
  if (!PAIRS.has(n.type) || (n.from !== undefined && n.to !== undefined)) return undefined;
  const lost = n.from === undefined ? "from" : "to";
  return [`Missing "${lost}"`, isOpen(n) ? "Give it `from` and `to`. Or leave out both, join the parts with wires, and take them out of this layout: they are then placed by themselves" : `Give it \`${lost}\` too, or leave out both and join the parts with wires`];
}

export function planLayout(doc: StemDoc, typeOf: (n: SceneNode) => NodeType | undefined, err: Err): Plan {
  const nodes = doc.nodes as Record<string, Raw>;
  const plan: Plan = { give: {}, laid: new Set(), units: [] };
  const has = (id: unknown): id is string => typeof id === "string" && Object.hasOwn(nodes, id);
  const kids = new Map<string, string[]>();
  for (const [id, n] of Object.entries(nodes)) {
    const up = has(n.in) ? n.in : "";
    kids.set(up, [...(kids.get(up) ?? []), id]);
  }
  const up = (id: string): string[] => {
    const out: string[] = [];
    for (let at: unknown = nodes[id]?.in; has(at) && !out.includes(at); at = nodes[at].in) out.push(at);
    return out;
  };
  /** It takes its place from other nodes, such as a pipe between two machines */
  const hangs = (n: Raw): boolean => {
    const names = (v: unknown): boolean => (typeof v === "string" ? has(base(v)) : Array.isArray(v) && v.some(names));
    if (n.from !== undefined && n.to !== undefined && (names(n.from) || names(n.to))) return true;
    if (Array.isArray(n.points) && n.points.some((q) => typeof q === "string" && names(q))) return true;
    if (n.along !== undefined) return true;
    return Object.entries(typeOf(n)?.fields ?? {}).some(([k, x]) => !!x.node && x.t === "string" && has(n[k]));
  };
  const racks: Rack[] = [];
  const beside: Beside[] = [];
  for (const [group, all] of kids) {
    const g: Partial<Raw> = nodes[group] ?? {};
    const path = `nodes.${group}`;
    const own = all.map((id) => [id, nodes[id]] as const);
    const links = own.filter(([, n]) => typeof n.from === "string" && typeof n.to === "string").map(([, n]) => ({ from: String(n.from), to: String(n.to) }));
    const layout = g.layout as string | undefined;
    const free = own.filter(([, n]) => n.at === undefined && !hangs(n)).map(([id]) => id);
    const open = own.filter(([, n]) => isOpen(n)).map(([id]) => id);
    const rack = (kind: Rack["kind"], ids: string[]) => {
      const align = (g.align as Align | undefined) ?? "center";
      if (kind !== "grid" && align !== "center" && /top|bottom/.test(align) !== (kind !== "column")) err(`${path}.align`, `"${align}" does not fit a ${kind}`, kind === "column" ? "Use left, center or right" : "Use top, center or bottom");
      racks.push({ group, kind, ids, links, align, columns: g.columns as number | undefined, wrap: !!g.wrap || kind === "grid", room: (g.room as Room | undefined) ?? "all" });
      ids.forEach((id) => plan.laid.add(id));
    };
    if (layout === "row" || layout === "column" || layout === "grid") {
      rack(layout, free);
      for (const id of open) plan.give[id] = { from: [-0.5, 0, 0], to: [0.5, 0, 0] };
    }
    else if (layout === "circuit" || (!layout && open.length)) {
      const parts = Object.fromEntries(open.map((id) => [id, nodes[id]]));
      const { spots, loose } = circuitPlaces(parts, links, Array.isArray(g.size) ? g.size.map(Number) : undefined);
      Object.assign(plan.give, spots);
      for (const id of loose) err(`nodes.${id}`, `The ${nodes[id].type} "${id}" is joined to nothing, so it has no place`, `Join both ends with wires, such as { "type": "wire", "from": "${id}.to", "to": "other.from" }. Or give it \`from\` and \`to\``);
    } else if (layout === "flow" || !layout) {
      // Without a layout only parts that are joined, and that would all stand at the same place, are arranged
      const ends = new Set(links.flatMap((l) => [base(l.from), base(l.to)]));
      const joined = free.filter((id) => ends.has(id) && ["repeat", "from", "to", "points"].every((k) => nodes[id][k] === undefined));
      const chips = joined.filter((id) => CHIPS.has(nodes[id].type));
      if (joined.length < 2 || (layout && chips.length === joined.length)) continue;
      const round = layout ? undefined : ringOf(joined, links);
      if (round && joined.every((id) => typeOf(nodes[id])?.role === "machine")) {
        const spots = loopPlaces(round.length, 9, 6);
        round.forEach((id, k) => (plan.give[id] = spots[k]));
      } else if (chips.length === joined.length) Object.assign(plan.give, flowOf(doc, group || undefined));
      else rack("flow", joined);
    }
  }
  for (const [id, n] of Object.entries(nodes)) {
    if (!isObj(n.at)) continue;
    const at = n.at as Record<string, unknown>;
    const path = `nodes.${id}.at`;
    const sides = SIDES.filter((s) => at[s] !== undefined).map((side) => ({ side, to: String(at[side]) }));
    plan.laid.add(id);
    if (!sides.length) err(path, "Say what it stands beside", '{ "right": "pump" }, or left, above, below');
    if (sides.filter((s) => s.side === "left" || s.side === "right").length > 1 || sides.filter((s) => s.side === "above" || s.side === "below").length > 1) err(path, "It cannot stand on two opposite sides", "Keep one of left and right, and one of above and below");
    const align = (at.align as Align | undefined) ?? "center";
    const flat = sides.length === 1 && (sides[0].side === "left" || sides[0].side === "right");
    if (align !== "center" && (sides.length > 1 || /top|bottom/.test(align) !== flat)) err(`${path}.align`, sides.length > 1 ? "With two sides nothing is left to align" : `"${align}" does not fit ${sides[0]?.side}`, sides.length > 1 ? undefined : flat ? "Use top, center or bottom" : "Use left, center or right");
    let good = true;
    for (const { side, to } of sides) {
      good = false;
      if (!has(to)) {
        const near = nearest(to, Object.keys(nodes));
        err(`${path}.${side}`, `There is no node "${to}"`, (to as string).includes(".") && has(base(to)) ? `Name the node alone: "${base(to)}"` : near && `Did you mean "${near}"?`);
      } else if (to === id || up(id).includes(to) || up(to).includes(id)) err(`${path}.${side}`, to === id ? "It cannot stand beside itself" : `"${id}" and "${to}" are inside each other`, "Name a node that is beside it");
      else if (n.repeat || [to, ...up(to), ...up(id)].some((q) => nodes[q].repeat)) err(`${path}.${side}`, "A node that is repeated has no single place", "Put the copies in a group, and place that group");
      else good = true;
    }
    if (good) beside.push({ id, sides, align, room: (at.room as Room | undefined) ?? "run" });
  }
  // Each after what it needs: the things inside, and the places that lead to a neighbour
  const units: Unit[] = [...racks.map((rack) => ({ rack })), ...beside.map((b) => ({ beside: b }))];
  const placer = new Map<string, Unit>();
  for (const u of units) for (const id of u.rack?.ids ?? [u.beside!.id]) placer.set(id, u);
  const inside = (id: string): string[] => (kids.get(id) ?? []).flatMap((k) => [k, ...inside(k)]);
  const needs = (u: Unit): string[] => {
    if (u.rack) return u.rack.ids.flatMap(inside);
    const { id, sides } = u.beside!;
    const mine = [id, ...up(id)];
    return [...inside(id), ...sides.flatMap(({ to }) => {
      const theirs = [to, ...up(to)];
      return [...theirs.filter((q) => !mine.includes(q)), ...mine.filter((q) => q !== id && !theirs.includes(q)), ...inside(to)];
    })];
  };
  const state = new Map<Unit, 1 | 2>();
  const visit = (u: Unit): boolean => {
    if (state.get(u) === 2) return true;
    if (state.get(u) === 1) return false;
    state.set(u, 1);
    for (const id of needs(u)) {
      const v = placer.get(id);
      if (v && !visit(v) && u.beside) {
        err(`nodes.${u.beside.id}.at`, `"${u.beside.id}" and "${u.beside.sides[0].to}" take their place from each other`, "Give one of them an `at` of its own");
        break;
      }
    }
    state.set(u, 2);
    plan.units.push(u);
    return true;
  };
  units.forEach(visit);
  return plan;
}
/** Width over height of the picture on a phone. What may go on in a next line gets a square, so that a row can become a column. */
export function phoneAspect(doc: StemDoc): number | undefined {
  const band = bandOf(doc);
  const own = phoneScene(doc);
  return band ? 1 / (1 / (own ?? Math.min(doc.view?.aspect ?? 1.6, 1.5)) + band) : own;
}
/** The same without the band for zoom lenses below the scene. */
function phoneScene(doc: StemDoc): number | undefined {
  const view = (doc.view ?? {}) as View;
  if (view.phone !== undefined) return view.phone;
  const bends = Object.values(doc.nodes).some((n) => n.type === "group" && (n.wrap === true || (n.layout === "grid" && n.columns === undefined)));
  return bends ? Math.min(view.aspect ?? 1.6, 1) : undefined;
}
/** The shape that the scene is framed in. */
export const aspectOf = (doc: StemDoc, small: boolean): number => (small ? phoneScene(doc) : undefined) ?? doc.view?.aspect ?? 1.6;
/** The shape of the whole picture, with the lenses that stand below the scene on a phone. */
export const pageAspect = (doc: StemDoc, small: boolean): number => (small ? phoneAspect(doc) : undefined) ?? doc.view?.aspect ?? 1.6;

/** All parts in the order of the lines between them, when these lead round and back to the first. */
function ringOf(ids: readonly string[], links: readonly { from: string; to: string }[]): string[] | undefined {
  const out = [ids[0]];
  for (let k = 0; k < ids.length; k++) {
    const next = links.filter((l) => base(l.from) === out[k] && ids.includes(base(l.to))).map((l) => base(l.to));
    const to = next.find((id) => !out.includes(id));
    if (to === undefined) return out.length === ids.length && next.includes(out[0]) ? out : undefined;
    out.push(to);
  }
  return undefined;
}

// ------------------------------------------------------------------ arithmetic

export const NONE: Readonly<Box> = [Infinity, Infinity, -Infinity, -Infinity];
export const isBox = (b: Readonly<Box>) => b[2] >= b[0] && b[3] >= b[1];

type Spread = { at: [number, number][]; w: number; h: number };
/** Things in lines. `n` is how many go in one line. */
function lines(sizes: readonly Size[], n: number, gap: number, column: boolean, align: Align, grid: boolean): Spread {
  // Along the line and across it, both growing away from the start
  const turned = ([x0, y0, x1, y1]: Box): Box => (column ? [-y1, x0, -y0, x1] : [x0, -y1, x1, -y0]);
  const items = sizes.map((s) => ({ all: turned(s.all), body: turned(s.body) }));
  const hold = (b: Box, k: 0 | 1, want: Align): number => {
    const [lo, hi] = (k === 0) === column ? ["top", "bottom"] : ["left", "right"];
    return want === lo ? b[k] : want === hi ? b[k + 2] : (b[k] + b[k + 2]) / 2;
  };
  const rows: number[][] = [];
  items.forEach((_, i) => (rows[Math.floor(i / n)] ??= []).push(i));
  const at = items.map((): [number, number] => [0, 0]);
  /** Along the line: columns of a grid line up, a row takes what each thing needs */
  if (grid) {
    let edge = 0;
    for (let c = 0; c < Math.min(n, items.length); c++) {
      const col = rows.flatMap((r) => (r[c] === undefined ? [] : [r[c]]));
      const left = Math.max(...col.map((i) => hold(items[i].body, 0, align) - items[i].all[0]));
      const right = Math.max(...col.map((i) => items[i].all[2] - hold(items[i].body, 0, align)));
      for (const i of col) at[i][0] = edge + left - hold(items[i].body, 0, align);
      edge += left + right + gap;
    }
  } else for (const r of rows) {
    let edge = 0;
    for (const i of r) {
      at[i][0] = edge - items[i].all[0];
      edge += items[i].all[2] - items[i].all[0] + gap;
    }
    // Lines stand in the middle, one above the other
    for (const i of r) at[i][0] -= (edge - gap) / 2;
  }
  let edge = 0;
  for (const r of rows) {
    const top = Math.max(...r.map((i) => hold(items[i].body, 1, align) - items[i].all[1]));
    const low = Math.max(...r.map((i) => items[i].all[3] - hold(items[i].body, 1, align)));
    for (const i of r) at[i][1] = edge + top - hold(items[i].body, 1, align);
    // One line stands on the place of its group, so that a rod or a floor can be typed next to it
    edge += rows.length > 1 ? top + low + gap : 0;
    if (rows.length === 1) for (const i of r) at[i][1] -= top;
  }
  const span = (k: 0 | 1) => [Math.min(...items.map((q, i) => q.all[k] + at[i][k])), Math.max(...items.map((q, i) => q.all[k + 2] + at[i][k]))];
  const [a, b] = [span(0), span(1)];
  const mid = [(a[0] + a[1]) / 2, rows.length > 1 ? (b[0] + b[1]) / 2 : 0];
  const [w, h] = [a[1] - a[0], b[1] - b[0]];
  return { at: at.map(([m, c]) => (column ? [c - mid[1], -(m - mid[0])] : [m - mid[0], -(c - mid[1])])), w: column ? h : w, h: column ? w : h };
}
/** Where the things of a row, a column or a grid go. `count` keeps an earlier choice of how many stand in a line. */
export function pack(sizes: readonly Size[], o: { kind: "row" | "column" | "grid"; gap: number; align: Align; columns?: number; wrap: boolean; aspect: number }, count?: number): { at: [number, number][]; count: number } {
  const n = sizes.length;
  const [column, grid] = [o.kind === "column", o.kind === "grid"];
  // One thing in each line is a column, and then the shapes line up
  const go = (k: number) => lines(sizes, k, o.gap, column, k === 1 && !grid ? "center" : o.align, grid || k === 1);
  const fixed = grid && o.columns ? Math.max(1, Math.round(o.columns)) : o.wrap ? count : n;
  if (fixed) return { at: go(fixed).at, count: fixed };
  const tries = Array.from({ length: n }, (_, i) => {
    const s = go(i + 1);
    return { at: s.at, count: i + 1, need: Math.max(s.w, s.h * o.aspect) };
  });
  const best = Math.min(...tries.map((t) => t.need));
  // A line breaks only when that is clearly better. A grid with a hole in its last row has to be worth it
  return grid
    ? tries.reduce((a, b) => (b.need * (n % b.count ? 1.12 : 1) < a.need * (n % a.count ? 1.12 : 1) - 1e-9 ? b : a))
    : tries.reverse().find((t) => t.need <= best * 1.15)!;
}
/** How far to move `me` so that it stands beside `to`. */
export function stepBeside(me: Size, to: Size, side: Side, gap: number, align: Align, both: boolean): [number | undefined, number | undefined] {
  const line = (b: Box, k: 0 | 1): number => (align === (k ? "bottom" : "left") ? b[k] : align === (k ? "top" : "right") ? b[k + 2] : (b[k] + b[k + 2]) / 2);
  const cross = (k: 0 | 1) => (both ? undefined : line(to.body, k) - line(me.body, k));
  switch (side) {
    case "right": return [to.all[2] + gap - me.all[0], cross(1)];
    case "left": return [to.all[0] - gap - me.all[2], cross(1)];
    case "above": return [cross(0), to.all[3] + gap - me.all[1]];
    case "below": return [cross(0), to.all[1] - gap - me.all[3]];
  }
}
