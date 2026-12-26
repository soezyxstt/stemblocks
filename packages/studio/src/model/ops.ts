/** Edits of a document. Each one takes a document and gives a new one; nothing is changed in place. */
import { DOC, typeIn, type SceneNode, type StemDoc } from "./core.ts";
import { SHARED } from "./names.ts";
import { blank, starter } from "./parts.ts";
import { get, isObj, put, split, type Obj } from "./paths.ts";

type Nodes = Record<string, SceneNode>;
export type Made = { doc: StemDoc; at: string };

export function freeName(taken: (n: string) => boolean, base: string): string {
  const stem = base.replace(/\d+$/, "") || "x";
  if (!taken(base)) return base;
  for (let i = 2; ; i++) if (!taken(`${stem}${i}`)) return `${stem}${i}`;
}
const has = (o: unknown, k: string) => isObj(o) && Object.hasOwn(o, k);

// ------------------------------------------------------------------ the tree of parts

export type Branch = { id: string; type: string; kids: Branch[] };
/** Parts under the group they are in, in the order of the document. A part in a missing group stands at the top. */
export function treeOf(nodes: Nodes): Branch[] {
  const all = new Map(Object.entries(nodes).map(([id, n]) => [id, { id, type: isObj(n) ? String(n.type) : "?", kids: [] as Branch[] }]));
  const top: Branch[] = [];
  for (const [id, b] of all) {
    const up = parentOf(nodes, id);
    const loops = up !== undefined && [...chain(nodes, up)].includes(id);
    (up !== undefined && !loops ? all.get(up)!.kids : top).push(b);
  }
  return top;
}
export const parentOf = (nodes: Nodes, id: string): string | undefined => {
  const up = nodes[id]?.in;
  return typeof up === "string" && Object.hasOwn(nodes, up) ? up : undefined;
};
/** A part, its group, the group of that, and so on. */
export function chain(nodes: Nodes, id: string): Set<string> {
  const out = new Set<string>();
  for (let at: string | undefined = id; at !== undefined && !out.has(at); at = parentOf(nodes, at)) out.add(at);
  return out;
}
/** A part and all that is in it. */
export const family = (nodes: Nodes, id: string): string[] => Object.keys(nodes).filter((n) => chain(nodes, n).has(id));

const PASSIVE_TYPES = new Set(["label", "dimension", "line", "wire", "ground"]);
const PASSIVE_NAMES = /^(floor|wall|base|beam|frame|stand|support|post|table|ground|rail|track|deck|mount|casing|housing)\d*$/i;
const hasExpr = (v: unknown, names: Set<string>): boolean => {
  if (typeof v === "string") return [...v.matchAll(/[a-zA-Z_]\w*/g)].some((m) => names.has(m[0]));
  if (Array.isArray(v)) return v.some((x) => hasExpr(x, names));
  return isObj(v) && Object.entries(v).some(([k, x]) => k !== "about" && k !== "label" && k !== "type" && k !== "in" && k !== "material" && hasExpr(x, names));
};
/** A sensible first part to select when a document opens: never a group, near the centre of what the block explains. */
export function firstSelection(doc: StemDoc): string | null {
  const nodes = isObj(doc.nodes) ? doc.nodes : {};
  const ids = Object.keys(nodes).filter((id) => isObj(nodes[id]) && nodes[id].type !== "group");
  if (!ids.length) return null;
  const symbols = new Set([...Object.keys(doc.params ?? {}), ...Object.keys(doc.states ?? {}), ...Object.keys(doc.vars ?? {}), "t"]);
  const mentioned = new Set<string>();
  const scanLinks = (s: unknown) => {
    if (typeof s === "string") for (const m of s.matchAll(/\[[^\]]+\]\(([^)\s]+)\)/g)) mentioned.add(m[1]);
    else if (isObj(s)) Object.values(s).forEach(scanLinks);
  };
  scanLinks(doc.about);
  for (const b of doc.story ?? []) {
    scanLinks(b.say);
    b.focus?.forEach((f) => mentioned.add(f));
    if (b.view?.at) mentioned.add(b.view.at);
  }
  let best = ids[0];
  let bestScore = -Infinity;
  for (const id of ids) {
    const n = nodes[id];
    const ancestors = [...chain(nodes, id)];
    let score = 0;
    if (mentioned.has(id)) score += 6;
    else if (ancestors.some((a) => mentioned.has(a))) score += 2;
    if (hasExpr(n, symbols)) score += 5;
    else if (ancestors.slice(1).some((a) => hasExpr(nodes[a], symbols))) score += 4;
    if (n.material === "copper" || n.tone) score += 3;
    if (n.about) score += 1;
    if (PASSIVE_TYPES.has(String(n.type))) score -= 5;
    if (PASSIVE_NAMES.test(id)) score -= 4;
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return `nodes.${best}`;
}

export function addNode(doc: StemDoc, type: string, near?: string): Made {
  const nodes = doc.nodes ?? {};
  const id = freeName((n) => has(nodes, n), type);
  // Into the selected group, or beside the selected part
  const up = near === undefined || !has(nodes, near) ? undefined : nodes[near].type === "group" ? near : parentOf(nodes, near);
  const { type: t, ...rest } = starter(type, doc);
  const node: Obj = { type: t, ...(up !== undefined && { in: up }), ...rest };
  const extra: Record<string, SceneNode> = {};
  complete(type, node, near, up);
  // What moves needs a clock
  const time = !doc.time && (usesT(rest) || usesT(extra)) ? { time: { duration: 6 } } : {};
  return { doc: { ...doc, ...time, nodes: { ...nodes, ...extra, [id]: node as unknown as SceneNode } }, at: `nodes.${id}` };

  /** Gives every field that must name another part one that is there, or one that comes along. */
  function complete(type: string, node: Obj, near?: string, up?: string) {
    const { fields, with: more = {} } = typeIn(doc, type)!;
    const used = new Set<string>();
    for (const [k, f] of Object.entries(fields)) {
      if (!f.node || !f.req) continue;
      const want = String(node[k]);
      const all = { ...nodes, ...extra };
      const fits = (n: string) => (!f.node!.length || f.node!.includes(all[n]?.type)) && !used.has(n) && (!f.here || all[n].in === up) && (more[want]?.layout === undefined || all[n].layout === more[want].layout);
      const found = near !== undefined && fits(near) ? near : Object.keys(all).find(fits);
      const name = found ?? (more[want] ? bring(want, more, up) : want);
      used.add(name);
      node[k] = name;
    }
    // What lies on a map has its place from the map
    if (node.on !== undefined) delete node.in;
  }
  function bring(want: string, more: Record<string, SceneNode>, up?: string): string {
    const free = (n: string) => freeName((x) => has(nodes, x) || has(extra, x), n);
    const name = free(want);
    const { at, ...rest } = structuredClone(more[want]) as Obj;
    // A layout gives its parts their places
    const made: Obj = { ...rest, ...(at !== undefined && !(up !== undefined && nodes[up].layout) && { at }), ...(up !== undefined && more[want].type !== "group" && { in: up }) };
    extra[name] = made as SceneNode;
    complete(String(made.type), made, undefined, up);
    for (const [k, n] of Object.entries(more)) if (n.in === want) extra[free(k)] = { ...structuredClone(n), in: name };
    return name;
  }
}
const usesT = (v: unknown): boolean => (typeof v === "string" ? /\bt\b/.test(v) : !!v && typeof v === "object" && Object.values(v).some(usesT));
export function duplicateNode(doc: StemDoc, id: string): Made {
  const { nodes } = doc;
  const names = new Map<string, string>();
  for (const n of family(nodes, id)) names.set(n, freeName((x) => has(nodes, x) || [...names.values()].includes(x), n));
  const copies = [...names].map(([was, now]) => {
    const n = structuredClone(nodes[was]);
    for (const [k, f] of Object.entries(typeIn(doc, n.type)?.fields ?? {})) if (f.t === "string" && f.node && names.has(String(n[k]))) n[k] = names.get(String(n[k]));
    return [now, was !== id && n.in !== undefined ? { ...n, in: names.get(n.in) ?? n.in } : n] as const;
  });
  const last = [...names.keys()].at(-1);
  // Right after the original and what is in it
  const rows = Object.entries(nodes).flatMap((e) => (e[0] === last ? [e, ...copies] : [e]));
  return { doc: { ...doc, nodes: Object.fromEntries(rows) }, at: `nodes.${names.get(id)}` };
}
/** Takes a part away with all that is in it, and what the texts and the story say about it. */
export function removeNode(doc: StemDoc, id: string): StemDoc {
  const gone = new Set(family(doc.nodes, id));
  // What lies on a map goes with it
  for (const [n, x] of Object.entries(doc.nodes)) if (typeof x.on === "string" && gone.has(x.on)) gone.add(n);
  const unlink = (s: unknown): unknown => {
    if (typeof s === "string") return s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, words, to) => (gone.has(to) ? words : m));
    if (Array.isArray(s)) return s.map(unlink);
    return isObj(s) ? Object.fromEntries(Object.entries(s).map(([k, v]) => [k, unlink(v)])) : s;
  };
  const story = doc.story?.map((b) => {
    const { focus, view, ...rest } = b;
    const left = focus?.filter((f) => !gone.has(f));
    const { at, zoom, ...look } = view ?? {};
    const lost = at !== undefined && gone.has(at);
    return { ...rest, ...(left?.length && { focus: left }), ...(view && { view: lost ? look : view }) };
  });
  const out = { ...doc, nodes: Object.fromEntries(Object.entries(doc.nodes).filter(([n]) => !gone.has(n))), ...(story && { story: story as StemDoc["story"] }) };
  return { ...out, about: unlink(out.about) as StemDoc["about"], ...(out.story && { story: unlink(out.story) as StemDoc["story"] }) };
}
export type Spot = { in?: string; /** Stands before this one, or last */ before?: string };
/** Moves a part to another place among the parts, or into and out of a group. */
export function moveNode(doc: StemDoc, id: string, to: Spot): StemDoc {
  const { nodes } = doc;
  if (to.before === id) return doc;
  if (to.in !== undefined && (nodes[to.in]?.type !== "group" || chain(nodes, to.in).has(id))) return doc;
  const { type, in: _, ...rest } = nodes[id];
  const node = { type, ...(to.in !== undefined && { in: to.in }), ...rest } as SceneNode;
  const others = Object.entries(nodes).filter(([n]) => n !== id);
  const at = to.before === undefined ? -1 : others.findIndex(([n]) => n === to.before);
  if (at < 0) {
    // Last in its group: after the last one that is in there
    const kin = to.in === undefined ? others.length - 1 : others.findLastIndex(([n]) => chain(nodes, n).has(to.in!));
    others.splice(kin + 1, 0, [id, node]);
  } else others.splice(at, 0, [id, node]);
  return { ...doc, nodes: Object.fromEntries(others) };
}
/** One step up or down among its neighbours. */
export function stepNode(doc: StemDoc, id: string, by: 1 | -1): StemDoc {
  const up = parentOf(doc.nodes, id);
  const kin = Object.keys(doc.nodes).filter((n) => parentOf(doc.nodes, n) === up);
  const at = kin.indexOf(id);
  const next = kin[at + by];
  if (next === undefined) return doc;
  return moveNode(doc, id, { in: up, before: by < 0 ? next : kin[at + 2] });
}

// ------------------------------------------------------------------ entries of every section

const FIRST: Record<string, string> = { params: "a", states: "x", lists: "draw", vars: "y", fns: "f", fields: "T", plots: "plot", equations: "equation", nodes: "part", parts: "piece", styles: "quiet", tones: "mine", maps: "scale" };
/** Adds an entry to a section, as small as the format allows. */
export function addEntry(doc: StemDoc, section: string): Made {
  const f = DOC[section];
  const all = doc as unknown as Obj;
  if (f.t === "list") {
    const list = Array.isArray(all[section]) ? (all[section] as unknown[]) : [];
    const id = freeName((n) => list.some((x) => isObj(x) && x.id === n), "step");
    const states = Object.keys(doc.states ?? {});
    const any = states[0] ?? Object.keys(doc.params ?? {})[0] ?? Object.keys(doc.vars ?? {})[0] ?? "t";
    const made: Record<string, unknown> = {
      story: { id, title: "What to look at", say: "Say what happens here, and why." },
      checks: { about: "A law that must hold", expr: `${any} == ${any}` },
      events: { when: states[0] ?? "t - 1", dir: "down", set: states[0] ? { [states[0]]: 0 } : {} },
      readouts: any,
      log: any,
    };
    const next = { ...doc, [section]: [...list, made[section] ?? blank(f.of!)] };
    return { doc: Object.hasOwn(doc, section) ? next : ordered(next), at: `${section}.${list.length}` };
  }
  const own = isObj(all[section]) ? (all[section] as Obj) : {};
  const taken = (n: string) => ((SHARED as readonly string[]).includes(section) ? [...SHARED, "plots"].some((s) => has(all[s], n)) : has(own, n));
  const name = freeName(taken, FIRST[section] ?? "item");
  const y = Object.keys(doc.states ?? {})[0] ?? "t";
  const along = freeName((n) => SHARED.some((s) => has(all[s], n)), "x");
  const made: Record<string, unknown> = {
    params: { value: 1, min: 0.1, max: 2, step: 0.1, label: "New setting" },
    states: { init: 0, rate: 0, label: "New quantity" },
    lists: { count: 100, expr: "rand(i)" },
    vars: { expr: 0 },
    fns: { args: ["s"], expr: "s" },
    fields: { kind: "heat", over: { [along]: [0, 1] }, c: 0.01, start: `sin(pi*${along})` },
    plots: { title: "New plot", y: [y] },
    equations: { tex: "y = 0" },
    parts: { inputs: { r: { value: 0.1, unit: "m" } }, nodes: { body: { type: "sphere", r: "r", material: "steel" } } },
    styles: { opacity: 0.4 },
    tones: { light: "#7a2fd0", dark: "#c79bff" },
    maps: ["#1b2a6b", "#3f8fc4", "#f2d06b"],
  };
  // A quantity that changes needs a clock
  const time = (section === "states" || section === "fields" || section === "plots") && !doc.time ? { time: { duration: 6 } } : {};
  const next = { ...doc, ...time, [section]: { ...own, [name]: made[section] ?? blank(f.of!) } };
  return { doc: Object.keys(next).length === Object.keys(doc).length ? next : ordered(next), at: `${section}.${name}` };
}
export function duplicateEntry(doc: StemDoc, at: string): Made {
  const [section, key] = split(at);
  if (section === "nodes") return duplicateNode(doc, key);
  const all = (doc as unknown as Obj)[section];
  const copy = structuredClone(get(doc, at));
  if (Array.isArray(all)) {
    const next = isObj(copy) && typeof copy.id === "string" ? { ...copy, id: freeName((n) => all.some((x) => x?.id === n), copy.id) } : copy;
    return { doc: { ...doc, [section]: all.toSpliced(+key + 1, 0, next) }, at: `${section}.${+key + 1}` };
  }
  const name = freeName((n) => [section, ...((SHARED as readonly string[]).includes(section) ? SHARED : [])].some((s) => has((doc as unknown as Obj)[s], n)), key);
  return { doc: { ...doc, [section]: Object.fromEntries(Object.entries(all as Obj).flatMap((e) => (e[0] === key ? [e, [name, copy]] : [e]))) }, at: `${section}.${name}` };
}
export function removeEntry(doc: StemDoc, at: string): StemDoc {
  const [section, key] = split(at);
  if (section === "nodes") return removeNode(doc, key);
  const out = put(doc, at, undefined) as unknown as Obj;
  // A chart that stood below this one stands by itself now
  if (section === "plots" && isObj(out.plots)) out.plots = Object.fromEntries(Object.entries(out.plots).map(([id, p]) => [id, isObj(p) && p.under === key ? put(p, "under", undefined) : p]));
  const left = out[section];
  // An empty section says nothing
  if (left && typeof left === "object" && !Object.keys(left).length) delete out[section];
  return out as unknown as StemDoc;
}
export function stepEntry(doc: StemDoc, at: string, by: 1 | -1): Made {
  const [section, key] = split(at);
  if (section === "nodes") return { doc: stepNode(doc, key, by), at };
  const all = (doc as unknown as Obj)[section];
  const rows: [string, unknown][] = Object.entries(all as Obj);
  const i = rows.findIndex(([k]) => k === key);
  const j = i + by;
  if (i < 0 || !rows[j]) return { doc, at };
  [rows[i], rows[j]] = [rows[j], rows[i]];
  return Array.isArray(all) ? { doc: { ...doc, [section]: rows.map(([, v]) => v) }, at: `${section}.${j}` } : { doc: { ...doc, [section]: Object.fromEntries(rows) }, at };
}
/** Another kind of part under the same name. What both kinds understand stays. */
export function retype(doc: StemDoc, id: string, type: string): StemDoc {
  return put(doc, `nodes.${id}`, turned(doc, doc.nodes[id], type));
}
export function turned(doc: StemDoc, old: SceneNode, type: string): SceneNode {
  const next = starter(type, doc);
  const { fields } = typeIn(doc, type)!;
  const was = typeIn(doc, old.type)?.fields ?? {};
  const kept = Object.fromEntries(Object.entries(old).filter(([k]) => k !== "type" && (!Object.hasOwn(was, k) || (Object.hasOwn(fields, k) && fields[k].t === was[k].t && ["material", "tone", "color", "map", "range", "key", "opacity", "from", "to", "label"].includes(k)))));
  const { at, ...rest } = next;
  return { ...rest, ...(at !== undefined && !("at" in kept) && { at }), ...kept } as SceneNode;
}
/** Sections in the order of the format, so that a new one stands where a reader of the JSON looks for it. */
export function ordered(doc: StemDoc): StemDoc {
  const all = Object.keys(DOC);
  const rank = (k: string) => (all.indexOf(k) + 1 || 99);
  return Object.fromEntries(Object.entries(doc).sort(([a], [b]) => rank(a) - rank(b))) as unknown as StemDoc;
}

