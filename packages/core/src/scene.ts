/**
 * The scene: nodes with formulas in, things to draw out. A node is worked out again only when a
 * value it uses has changed, so a still machine around a moving flow costs nothing.
 */
import { compile, ExprError, LIMIT, spend, nearest, Scope, type Env, type Fn } from "./expr.ts";
import { GRAPH, graphLayout, drawGraph, cellAt, edgePath } from "./graph.ts";
import { drawPart, PARTS, route, type Kit } from "./circuit.ts";
import * as G from "./geo.ts";
import { prepareStructures, STRUCTURES, drawStructure, structurePlace, structurePorts } from "./structure.ts";
import { drawField, FIELDS, readsOf, type FieldNode } from "./fieldmap.ts";
import { hoist, Keep, moving, ROOM } from "./hoist.ts";
import { colorAt, materials, onDark, painted, type MapName, type MaterialName, type RGB, type Surface, type Theme, type Tone } from "./look.ts";
import { along, apply, clamp, compose, cross, det3, dot, ident, invert, len, mul, scaled, sub, turn, unit, type M4, type V3 } from "./math.ts";
import { tryCompile, type Program, type Sim } from "./model.ts";
import { project, ray, type Camera } from "./camera.ts";
import { drawPipe, drawPlant, lengthOf, loopPlaces, onWay, pipeWay, PLANT, portOf, PORTS, type End } from "./plant.ts";
import { COMPARTMENTS, compPort, drawCompartment, halfBoxOf, LOOP_EXTRA, portsOf } from "./compartment.ts";
import { chipHalf, chipPort, CHIPS, drawLink, drawSignal, flowPlaces, joined, LINKS, portsOf as chipPorts, routeAll, SIZE, throughPart, TWO, wordSpot, type Body, type Spot } from "./signal.ts";
import { drawGround, groundLocals, groundPort, groundPorts, groundRefs, isGround } from "./ground.ts";
import { drawMatter, knownMolecule, MATTER, matterPortOf, matterPorts, MOLECULES, type MatterEnd } from "./matter.ts";
import { COMMON, NODES, type Field, type Fields } from "./spec.ts";
import { richText, type Part } from "./text.ts";
import type { Issue, SceneNode, Text } from "./types.ts";

export type MeshItem = { t: "mesh"; node: string; geo: G.Geo; n: number; m: Float32Array; c: Float32Array; b: Float32Array; look: Surface; cut?: [number, number, number, number]; glass: boolean };
export type LineItem = { t: "line"; node: string; p: Float32Array; col?: Float32Array; c: [number, number, number, number]; width: number; dash: boolean; /** Not one line but many pieces: each two points belong together */ pieces?: boolean };
export type LabelItem = { t: "label"; size?: number; node: string; key: string; at: V3; text: Part[]; tone: Tone; side: string; alpha: number; values: Env | null };
export type Item = MeshItem | LineItem | LabelItem;

type Range = { slot: number; from: Fn; to: Fn; n?: Fn };
type Curve = { over: Range[]; at: Fn[] };
/** The fields of a node, with every formula compiled. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;
export type CNode = {
  id: string; type: string; raw: SceneNode; parent?: CNode; chain: CNode[]; scope: Scope;
  loops: { slot: number; count: Fn }[]; lets: { slot: number; f: Fn }[];
  p: Props; deps: number[]; keep: Keep; /** Local names whose value belongs to the copy or the point, whatever the time */ fixed: Set<number>; label?: Record<string, Part[]>; /** Words of the energy arrow */ tells?: Record<string, Part[]>; /** Words inside a block, or the bit of a wire */ inner?: Record<string, Part[]>; /** The wires of its group, for a wire that finds its own way */ net?: Net; /** The same, before the first value and from there on */ split?: { head?: Record<string, Part[]>; value?: Record<string, Part[]> }; moves: boolean;
  /** Looks different in the flat view: a circuit part, or something that only one view shows */
  twofold: boolean; only?: "2d" | "3d";
  /** For fields: slots that the region and the lines need, and whether the region stands still */
  shape?: number[]; uses?: number[]; rules?: number[]; firm?: boolean; /** Probes on a map */ guests?: CNode[];
};
/** All wires of a group that find their own way, and the parts they go round. Worked out again when one of these moves. */
type Net = { group?: CNode; parts: CNode[]; wires: CNode[]; slots: number[]; vals?: Float64Array; way: V3[][]; dots: { at: V3; job: number }[]; spots: (Spot | null)[]; head: number };
export type SceneProgram = { nodes: CNode[]; byId: Map<string, CNode>; issues: Issue[]; explodes: boolean; /** The flat view shows something else than the others */ twofold: boolean; /** Slots of the parameters */ settings: number[] };

const MAX_COPIES = 12000;

export function compileScene(p: Program): SceneProgram {
  const { doc, scope } = p;
  const issues: Issue[] = [];
  const err = (path: string, message: string, hint?: string) => issues.push({ level: "error", path, message, hint });
  const unitOf = (name: string) => {
    const v = doc.vars?.[name];
    return name === "t" ? (doc.time?.unit ?? "s") : (doc.params?.[name]?.unit ?? doc.states?.[name]?.unit ?? (typeof v === "object" ? v.unit : undefined));
  };
  const byId = new Map<string, CNode>();
  const room = { left: ROOM };
  const active = new Set([p.t, ...p.states.map((s) => s.slot), ...p.vars.filter((v) => v.moves).map((v) => v.slot)]);
  const known = new Set([...active, ...p.params.map((q) => q.slot), ...p.vars.map((v) => v.slot)]);
  const graph = graphLayout(doc.nodes);
  const busy = new Set<string>();
  /** The nodes that a node takes its place or its way from */
  const uses = new Map<string, Set<string>>();

  /** The machines of a loop, in order */
  const inLoop = (id: string) => Object.keys(doc.nodes).filter((k) => doc.nodes[k].in === id && (Object.hasOwn(PLANT, doc.nodes[k].type) || LOOP_EXTRA.has(doc.nodes[k].type)) && doc.nodes[k].at === undefined);
  const flows = new Map<string, ReturnType<typeof flowPlaces>>();
  const inFlow = (id: string) => {
    let all = flows.get(id);
    if (!all) {
      const own = Object.entries(doc.nodes).filter(([, n]) => n.in === id);
      flows.set(id, (all = flowPlaces(
        Object.fromEntries(own.filter(([, n]) => CHIPS.has(n.type) && n.at === undefined)),
        own.filter(([, n]) => LINKS.has(n.type) && typeof n.from === "string" && typeof n.to === "string").map(([, n]) => ({ from: String(n.from), to: String(n.to) })),
        Array.isArray(doc.nodes[id].size) ? (doc.nodes[id].size as unknown[]).map(Number) : undefined,
      )));
    }
    return all;
  };
  const make = (id: string): CNode | undefined => {
    const old = byId.get(id);
    if (old) return old;
    let raw = doc.nodes[id];
    if (!raw || !Object.hasOwn(NODES, raw.type)) return undefined;
    const path = `nodes.${id}`;
    if (busy.has(id)) return void err(`${path}.in`, "A group cannot be inside itself");
    busy.add(id);
    let parent: CNode | undefined;
    if (raw.in !== undefined) {
      if (doc.nodes[raw.in] && doc.nodes[raw.in].type !== "group") err(`${path}.in`, `"${raw.in}" is not a group`);
      else if (!doc.nodes[raw.in]) {
        const near = nearest(raw.in, Object.keys(doc.nodes));
        err(`${path}.in`, `There is no node "${raw.in}"`, near && `Did you mean "${near}"?`);
      } else parent = make(raw.in);
    }
    if (raw.on !== undefined && FIELDS.has(raw.type)) {
      // What lies on a map moves, turns and shows with it
      const to = String(raw.on);
      if (doc.nodes[to]?.type === "fieldmap") parent = make(to);
      else err(`${path}.on`, doc.nodes[to] ? `"${to}" is not a fieldmap` : `There is no node "${to}"`, `Maps here: ${Object.keys(doc.nodes).filter((k) => doc.nodes[k].type === "fieldmap").join(", ") || "none yet"}`);
    }
    if (raw.type === "vertex" && raw.at === undefined && graph.positions.has(id)) raw = { ...raw, at: graph.positions.get(id) };
    if (raw.type === "edge" && raw.bend === undefined) raw = { ...raw, bend: graph.bends.get(id) ?? 0 };
    const machine = Object.hasOwn(PLANT, raw.type) || LOOP_EXTRA.has(raw.type);
    if (parent?.raw.layout === "flow" && CHIPS.has(raw.type) && raw.at === undefined) raw = { ...inFlow(parent.id)[id], ...raw } as SceneNode;
    if (parent?.raw.layout === "loop" && machine && raw.at === undefined) {
      const all = inLoop(parent.id);
      const [w, h] = Array.isArray(parent.raw.size) ? parent.raw.size.map(Number) : [9, 6];
      raw = { ...raw, ...loopPlaces(all.length, w, h)[all.indexOf(id)] } as SceneNode;
    }
    // Only the inputs that are connected get a sign
    if (raw.type === "sum") {
      const ends = Object.values(doc.nodes).flatMap((n) => (LINKS.has(n.type) ? [String(n.to)] : []));
      const own = Object.entries({ in: "+", top: "+", bottom: "-" }).filter(([k]) => ends.includes(`${id}.${k}`));
      if (own.length) raw = { ...raw, signs: { ...Object.fromEntries(own), ...(raw.signs as object) } };
    }
    if ((Object.hasOwn(PLANT, raw.type) || raw.type === "reactor" || (raw.type === "compartment" && raw.count !== undefined)) && raw.run === undefined) raw = { ...raw, run: "t" };
    if ((raw.type === "pipe" || raw.type === "vessel") && raw.moved === undefined) raw = { ...raw, moved: "t" };
    if (raw.type === "vessel" && raw.pulse !== undefined && raw.phase === undefined) raw = { ...raw, phase: "t" };
    if (raw.type === "seepage" && raw.moved === undefined) raw = { ...raw, moved: "t" };
    const own = new Scope(parent?.scope ?? scope);
    const deps = new Set<number>();
    const local = new Set<number>();
    const bind = (name: string, at: string): number => {
      if (own.has(name) || name in { t: 1, pi: 1, tau: 1, none: 1, px: 1, py: 1, pz: 1 }) err(at, `"${name}" already means something else here`, "Pick another name for the running variable");
      const s = own.add(name);
      local.add(s);
      return s;
    };
    const keep = new Keep(room);
    const fixed = new Set(parent?.fixed);
    const moves = (s: number) => active.has(s) || (!known.has(s) && !fixed.has(s));
    const c = (src: unknown, at: string, s: Scope = own): Fn => {
      const x = tryCompile(src, s, at, issues);
      if (!x) return () => NaN;
      x.deps.forEach((d) => deps.add(d));
      return x.constant ? x.f : compile(hoist(x.ast, s, moves, keep), s).f;
    };
    /** True if a running variable takes the same values at any time */
    const still = (xs: unknown[]) => xs.every((x) => {
      const q = tryCompile(x, own, "", []);
      return !!q && !moving(q.ast, own, moves);
    });
    /** The place of another node or of its port, seen from the group that this node is in. */
    const ref = (v: string, at: string): Fn[] => {
      const [name, port] = v.split(".");
      const none = () => NaN;
      if (!doc.nodes[name]) {
        const near = nearest(name, Object.keys(doc.nodes));
        err(at, `There is no node "${name}"`, near ? `Did you mean "${near}"?` : 'Write a place as [x, y, z], or name a node: "pump.out"');
        return [none, none, none];
      }
      uses.set(id, (uses.get(id) ?? new Set()).add(name));
      if (busy.has(name)) return err(at, `"${id}" and "${name}" take their place from each other`), [none, none, none];
      const to = make(name);
      if (!to) return [none, none, none];
      const ports = structurePorts(to.type) ?? (to.type === "array" ? (to.p.values as Fn[]).map((_, i) => "cell" + i) : PLANT[to.type] ? [...PORTS] : CHIPS.has(to.type) ? Object.keys(chipPorts(to.type, to.raw)) : isGround(to.type) ? [...groundPorts(to.type)] : MATTER.has(to.type) ? matterPorts(to.type, to.raw) : COMPARTMENTS.has(to.type) ? [...portsOf(to.type)] : to.p.from && to.p.to ? ["from", "to", ...(to.type === "pipe" || to.type === "edge" || LINKS.has(to.type) ? ["mid"] : [])] : []);
      if (port && !ports.includes(port as never)) return err(at, `"${name}" has no port "${port}"`, ports.length ? `It has ${ports.join(", ")}` : `Use "${name}" alone: its own position`), [none, none, none];
      if ([...to.chain, ...(parent?.chain ?? [])].some((c) => c.loops.length)) return err(at, "A node that is repeated has no single place", "Write the place as [x, y, z]"), [none, none, none];
      to.deps.forEach((d) => deps.add(d));
      let q: End & MatterEnd = { at: [NaN, NaN, NaN] };
      const work = (e: Env) => (q = placeOf(to, port, e, parent, byId));
      return Object.assign([(e: Env) => work(e).at[0], () => q.at[1], () => q.at[2]], { out: () => q.out, loose: () => q.loose, r: () => q.r, node: to });
    };
    const field = (x: Field, v: unknown, at: string): unknown => {
      if (x.or) {
        const main = x.t === "expr" ? !Array.isArray(v) && typeof v !== "object" : x.t === "list" ? Array.isArray(v) : typeof v === "object";
        return field(main ? { ...x, or: undefined } : x.or, v, at);
      }
      const list = v as unknown[];
      switch (x.t) {
        case "expr": return c(v, at);
        case "vec":
          if (typeof v === "string") return ref(v, at);
          return [0, 1, 2].map((i) => (i < list.length ? c(list[i], `${at}.${i}`) : () => 0));
        case "point": case "span": return list.map((e, i) => c(e, `${at}.${i}`));
        case "list": return list.map((e, i) => field(x.of!, e, `${at}.${i}`));
        case "object": return fields(x.fields!, v as Record<string, unknown>, at);
        default: return v;
      }
    };
    const fields = (xs: Fields, v: Record<string, unknown>, at: string): Props => {
      const out: Props = {};
      for (const k in v) {
        if (!Object.hasOwn(xs, k)) continue;
        if (k === "over") {
          out.over = Object.entries(v.over as Record<string, unknown[]>).map(([name, r]): Range => ({
            slot: own.slots.get(name)!, from: c(r[0], `${at}.over.${name}.0`), to: c(r[1], `${at}.over.${name}.1`), n: r[2] === undefined ? undefined : c(r[2], `${at}.over.${name}.2`),
          }));
        } else out[k] = field(xs[k], v[k], `${at}.${k}`);
      }
      return out;
    };
    const loops = Object.entries((raw.repeat ?? {}) as Record<string, unknown>).map(([name, n]) => {
      const one = { count: c(n, `${path}.repeat.${name}`), slot: bind(name, `${path}.repeat.${name}`) };
      if (still([n])) fixed.add(one.slot);
      return one;
    });
    // One count that changes moves all the numbers after it
    if (!loops.every((l) => fixed.has(l.slot))) fixed.clear();
    const lets = Object.entries((raw.let ?? {}) as Record<string, unknown>).map(([name, x]) => {
      const f = c(x, `${path}.let.${name}`);
      const one = { f, slot: bind(name, `${path}.let.${name}`) };
      if (still([x])) fixed.add(one.slot);
      return one;
    });
    // The running variable of a curve is also known to the colour of the node
    for (const [k, v] of Object.entries({ "": raw, ".curve": raw.curve, ".profile": raw.profile, ".path": raw.path })) {
      const o = (v as { over?: Record<string, unknown> } | undefined)?.over;
      if (o && typeof o === "object") for (const name in o) {
        const slot = bind(name, `${path}${k}.over.${name}`);
        if (Array.isArray(o[name]) && still(o[name] as unknown[])) fixed.add(slot);
      }
    }
    if (raw.type === "member" || raw.type === "load" || raw.type === "diagram") local.add(own.add("px"));
    const indices = raw.type === "grid" ? ["i","j"].map(k => bind(k,path)) : undefined;
    if (raw.type === "sweep") for (const n of ["px", "py"]) local.add(own.add(n));
    if (raw.type === "stream" || raw.type === "flow") for (const n of ["px", "py", "pz"]) local.add(own.add(n));
    for (const n of groundLocals(raw.type)) local.add(own.add(n));
    const region = FIELDS.has(raw.type);
    const firm = region && still([raw.x, raw.y, raw.where].flat().filter((x) => x !== undefined && typeof x !== "object"));
    if (region) for (const n of ["px", "py"]) {
      const s = own.add(n);
      local.add(s);
      // The points of a map stay where they are, so what only depends on them is kept
      if (firm) fixed.add(s);
    }
    const { type, in: _in, about: _about, repeat: _r, let: _l, label, text, energyLabel, legend: _legend, ...rest } = raw;
    const props = fields({ ...COMMON, ...NODES[type].fields }, rest, path);
    if (type === "diagram") {
      const beam = String(raw.member);
      if (doc.nodes[beam]?.type !== "member") err(path + ".member", "Name a member to draw the diagram along");
      else {
        props.from = ref(beam + ".from", path + ".member");
        props.to = ref(beam + ".to", path + ".member");
        props.row ??= 1 + [...byId.values()].filter(n => n.type === "diagram" && n.raw.member === beam).length;
      }
    }
    if (type === "cable") for (const end of ["from", "to"]) {
      const [wheel, side] = String(raw[end]).split(".");
      if (doc.nodes[wheel]?.type === "pulley" && (side === "left" || side === "right")) {
        props[end + "Wheel"] = ref(wheel, path + "." + end);
        props[end + "Side"] = side === "left" ? -1 : 1;
      }
    }
    const words = (type === "label" ? text : label) as Text | undefined;
    const say = (words: Text | undefined, key: string) => words === undefined ? undefined : Object.fromEntries(Object.entries(typeof words === "string" ? { "": words } : words).map(([l, s]) => {
      const ps = richText(s, own, unitOf, `${path}.${key}`, issues);
      for (const q of ps) if (q.t === "value") q.deps.forEach((d) => deps.add(d));
      return [l, ps];
    }));
    if (type === "token") {
      const link = doc.nodes[String(raw.edge)];
      if (link?.type !== "edge" || link.in !== parent?.id) err(path, "Name an edge in the same group");
      else {
        const edge = make(String(raw.edge));
        props.route = edge?.p;
        edge?.deps.forEach(d => deps.add(d));
      }
    }
    if (indices) props.indices = indices;
    const run = p.runs.get(id);
    if (run && type !== "group") {
      props.algorithm = run;
      props.progress = c(run.step, path + ".step");
      run.deps.forEach(d => deps.add(d));
    }
    if (GRAPH.has(type)) {
      props.radius = graph.radii.get(id);
      props.named = label !== undefined;
    }
    const auto = type === "vertex" ? id : undefined;
    const parts = say(words ?? auto, type === "label" ? "text" : "label");
    const kind = PLANT[type];
    const tells = raw.energy === undefined || !kind?.energy ? undefined
      : say((energyLabel as Text | undefined) ?? `${kind.energy === "work" ? "Work" : "Heat"} ${kind.into ? "in" : "out"} {${raw.energy}:3}`, "energyLabel");
    const inner = type === "transfer" ? say(text as Text, "text") : type === "wire" && raw.bit !== undefined ? say(`{(${raw.bit}) > 0.5 ? 1 : 0:1}`, "bit") : undefined;
    if (type === "tracer") {
      const loop = String(raw.loop);
      if (doc.nodes[loop]?.layout !== "loop") err(`${path}.loop`, `"${loop}" is not a group with a layout`, 'Give a group "layout": "loop" and put the machines in it');
      else for (const k of [loop, ...Object.keys(doc.nodes).filter((k) => doc.nodes[k].in === loop && (PLANT[doc.nodes[k].type] || LOOP_EXTRA.has(doc.nodes[k].type) || doc.nodes[k].type === "pipe" || doc.nodes[k].type === "vessel"))]) make(k)?.deps.forEach((d) => deps.add(d));
    }
    if (type === "membrane") {
      const ch = (raw.channels ?? []) as Record<string, unknown>[];
      const pm = (raw.pumps ?? []) as Record<string, unknown>[];
      if (ch.some((q) => q.moved === undefined && q.flux !== undefined) || pm.some((q) => q.moved === undefined && q.rate !== undefined)) deps.add(p.t);
    }
    for (const r of groundRefs(type, raw)) {
      if (!doc.nodes[r.id]) {
        const near = nearest(r.id, Object.keys(doc.nodes));
        err(`${path}.${r.field}`, `There is no node "${r.id}"`, near && `Did you mean "${near}"?`);
      } else if (!r.kinds.includes(doc.nodes[r.id].type)) {
        err(`${path}.${r.field}`, `"${r.id}" is a ${doc.nodes[r.id].type}, not ${r.kinds.join(" or ")}`);
      } else if (busy.has(r.id)) {
        err(`${path}.${r.field}`, `"${id}" and "${r.id}" depend on each other`);
      } else make(r.id)?.deps.forEach((d) => deps.add(d));
    }
    if (raw.drag) {
      const d = raw.drag as { param: string };
      if (!doc.params?.[d.param]) {
        const near = nearest(String(d.param), Object.keys(doc.params ?? {}));
        err(`${path}.drag.param`, `"${d.param}" is not a parameter`, near && `Did you mean "${near}"?`);
      }
    }
    if ((type === "vectors" || type === "streamlines") && parent?.type !== "fieldmap" && raw.on === undefined && !(raw.x && raw.y)) err(path, `${type === "vectors" ? "Vectors need" : "Streamlines need"} a region`, 'Put them on a map: "on": "map", or give x and y');
    if (type === "extrude" && !["points", "curve", "link", "rect", "disc"].some((k) => k in raw)) err(path, "An extrude needs an outline", "Give it points, curve, link, rect or disc");
    if (type === "sweep" && !["points", "curve", "rect", "disc"].some((k) => k in raw)) err(path, "A sweep needs an outline", "Give it points, curve, rect or disc");
    if (type === "surface" && Object.keys((raw.over ?? {}) as object).length !== 2) err(`${path}.over`, "A surface runs over two variables");
    if (type === "cylinder" && !(raw.from && raw.to) && raw.h === undefined) err(path, "A cylinder needs from and to, or h");
    if (type === "flow" && !raw.points && !raw.curve && !raw.along) err(path, "A flow needs a way", "Give it along, points or a curve");
    if (type === "wire" && !raw.points && !(raw.from && raw.to)) err(path, "A wire needs two ends", 'Give it from and to, such as "from": "battery.to", "to": "lamp.from", or points');
    if ((type === "tube" || type === "line") && !raw.points && !raw.curve) err(path, `A ${type} needs points or a curve`);
    if (type === "molecule" && !raw.formula && !raw.atoms) err(path, "A molecule needs formula or atoms", 'Give a formula such as "H2O", or a list of atoms');
    if (type === "molecule" && typeof raw.formula === "string" && !knownMolecule(raw.formula)) {
      const near = nearest(raw.formula, MOLECULES);
      err(`${path}.formula`, `Unknown molecule "${raw.formula}"`, near ? `Did you mean "${near}"?` : `Known: ${MOLECULES.join(", ")}`);
    }
    local.forEach((s) => deps.delete(s));
    parent?.deps.forEach((d) => deps.add(d));
    const node: CNode = { id, type, raw, parent, chain: [], scope: own, loops, lets, p: props, deps: [...deps], keep, fixed, label: parts, tells, inner, split: tells && halves(tells), moves: false, only: (raw.only as "2d" | "3d" | undefined) ?? parent?.only, twofold: false };
    if (region) {
      const slots = (xs: unknown): number[] => (Array.isArray(xs) ? xs : xs && typeof xs === "object" ? Object.values(xs) : [xs]).flatMap((x) => (x && typeof x === "object" ? slots(x) : x === undefined ? [] : [...(tryCompile(x, own, "", [])?.deps ?? [])]));
      const free = (xs: unknown[]) => [...new Set(slots(xs))].filter((s) => s !== own.slots.get("px") && s !== own.slots.get("py"));
      Object.assign(node, { firm, shape: free([raw.x, raw.y, raw.where]) });
      // What a value over the whole run depends on. A quantity with a course of its own may depend on every setting
      const all = free([raw.x, raw.y, raw.where, raw.value, raw.field, ...(parent?.type === "fieldmap" ? [parent.raw.x, parent.raw.y, parent.raw.where] : [])]).filter((s) => s !== p.t);
      node.rules = all.every((s) => known.has(s) && !active.has(s)) ? all : undefined;
      node.uses = [...new Set([...(parent?.shape ?? node.shape!), ...free([raw.field, typeof raw.from === "string" ? undefined : raw.from])])];
      if (type === "probe" && parent?.type === "fieldmap") {
        props.reads = readsOf(parent as FieldNode, own);
        // The hand takes hold of it where it stands on the map
        if (Array.isArray(raw.at) && raw.at.some((v) => typeof v === "string" && doc.params?.[v.trim()]) && !props.drag) props.drag = { param: String(raw.at.find((v) => typeof v === "string" && doc.params?.[v.trim()])).trim() };
      }
    }
    node.twofold = STRUCTURES.has(type) || GRAPH.has(type) || COMPARTMENTS.has(type) || isGround(type) || MATTER.has(type) || PARTS.has(type) || type === "pipe" || !!kind || !!node.only || TWO.has(type) || CHIPS.has(type) || LINKS.has(type) || !!raw.along || region || raw.layout === "table" || !!parent?.twofold;
    node.chain = [...(parent?.chain ?? []), node];
    byId.set(id, node);
    busy.delete(id);
    return node;
  };
  Object.keys(doc.nodes).forEach(make);
  weave([...byId.values()], uses);
  // Slots that belong to a parent's own loops are not inputs either
  const inputs = new Set([p.t, ...p.params, ...p.vars, ...p.states].map((s) => (typeof s === "number" ? s : s.slot)));
  const nodes = [...byId.values()];
  prepareStructures(nodes, p, unitOf);
  // The numbers on a map make room for its probes
  for (const n of nodes) if (n.type === "probe" && n.parent?.type === "fieldmap") {
    (n.parent.guests ??= []).push(n);
    n.parent.deps = [...new Set([...n.parent.deps, ...n.deps])];
  }
  // One scale for all energies of a plant, so each arrow depends on all of them
  const powered = nodes.filter((n) => n.tells);
  const energy = new Map(powered.map((n) => [n, n.deps]));
  for (const n of powered) n.deps = [...new Set(powered.filter((q) => q.parent === n.parent).flatMap((q) => energy.get(q)!))];
  const exchanges = nodes.filter((n) => n.type === "exchange" && n.p.max === undefined);
  const exDeps = new Map(exchanges.map((n) => [n, n.deps]));
  for (const n of exchanges) n.deps = [...new Set(exchanges.filter((q) => q.parent === n.parent).flatMap((q) => exDeps.get(q)!))];
  for (const n of nodes) {
    n.deps = n.deps.filter((d) => inputs.has(d));
    n.moves = n.deps.some((d) => active.has(d));
    n.keep.watch(n.deps.filter((d) => !active.has(d)));
  }
  return { nodes, byId, issues, explodes: nodes.some((n) => n.p.explode), twofold: nodes.some((n) => n.twofold && n.type !== "group"), settings: p.params.map((q) => q.slot) };
}

/** Finds the wires that go round the parts of their group, and lets them follow these parts. */
function weave(nodes: CNode[], uses: Map<string, Set<string>>): void {
  const free = (n: CNode) => !n.loops.length;
  const nets = new Map<CNode | undefined, Net>();
  for (const n of nodes) if (LINKS.has(n.type) && n.p.from && n.p.to && free(n)) {
    let net = nets.get(n.parent);
    if (!net) {
      const parts = nodes.filter((q) => q.parent === n.parent && free(q) && (CHIPS.has(q.type) || TWO.has(q.type) || (PARTS.has(q.type) && q.type !== "wire")));
      nets.set(n.parent, (net = { group: n.parent, parts, wires: [], slots: [], way: [], dots: [], spots: [], head: 0 }));
      net.slots = [...new Set(parts.flatMap((q) => q.deps))];
    }
    net.wires.push(n);
    n.net = net;
  }
  for (const net of nets.values()) {
    net.slots = [...new Set([...net.slots, ...net.wires.flatMap((w) => w.deps)])];
    for (const w of net.wires) w.deps = net.slots;
  }
  // What follows a wire has to know all of this too
  for (let grew = nets.size > 0; grew; ) {
    grew = false;
    for (const n of nodes) for (const id of uses.get(n.id) ?? []) {
      const to = nodes.find((q) => q.id === id);
      const more = to && (to.net || uses.has(id)) ? to.deps.filter((d) => !n.deps.includes(d)) : [];
      if (more.length) [n.deps, grew] = [[...n.deps, ...more], true];
    }
  }
}

// ------------------------------------------------------------------ batches

class Batch {
  n = 0;
  m = new Float32Array(16 * 4);
  c = new Float32Array(4 * 4);
  b = new Float32Array(4);
  readonly geo: G.Geo;
  constructor(geo: G.Geo) {
    this.geo = geo;
  }
  add(m: M4, r: number, g: number, b: number, a: number, edge: number) {
    if (this.n === this.b.length) {
      const grow = (x: Float32Array) => {
        const o = new Float32Array(x.length * 2);
        o.set(x);
        return o;
      };
      this.m = grow(this.m) as Float32Array<ArrayBuffer>;
      this.c = grow(this.c) as Float32Array<ArrayBuffer>;
      this.b = grow(this.b) as Float32Array<ArrayBuffer>;
    }
    this.m.set(m, this.n * 16);
    const k = this.n * 4;
    this.c[k] = r;
    this.c[k + 1] = g;
    this.c[k + 2] = b;
    this.c[k + 3] = a;
    this.b[this.n++] = edge;
  }
}

export type SceneOptions = {
  theme: Theme;
  /** 0 assembled, 1 apart */
  explode?: number;
  /** 1 shows circuits as symbols, as the flat view does. Between 0 and 1 on the way there */
  flat?: number;
  /** Fewer sides, for the vector painter */
  coarse?: boolean;
  /** Sheets get fewer cells, because a setting is being changed and everything is worked out again */
  draft?: boolean;
  locale?: string;
  /** On a phone, where words take more of the picture */
  small?: boolean;
  /** Scene units across the picture; sets sizes that are not given */
  width: number;
};

export class SceneRunner {
  readonly s: SceneProgram;
  readonly sim: Sim;
  private readonly memo = new Map<string, { sig: string; vals: Float64Array; items: Item[] }>();
  private probe: Env | null = null;
  constructor(s: SceneProgram, sim: Sim) {
    this.s = s;
    this.sim = sim;
  }
  /** Everything to draw, at the values that are in the environment now. */
  items(o: SceneOptions): Item[] {
    const e = this.sim.e;
    e.work = 4 * LIMIT;
    e.flat = o.flat ?? 0;
    const out: Item[] = [];
    const sig = `${o.theme.id}|${o.explode ?? 0}|${o.coarse ? 1 : 0}|${o.locale ?? ""}|${o.small ? 1 : 0}|${o.width}`;
    for (const node of this.s.nodes) {
      if (node.type === "group" || (node.only && !(node.only === "2d" ? o.flat : 1 - (o.flat ?? 0)))) continue;
      let m = this.memo.get(node.id);
      const own = o.draft && node.type === "surface" ? `${sig}|draft` : node.twofold ? `${sig}|${o.flat ?? 0}` : sig;
      if (!m || m.sig !== own || !node.deps.every((d, i) => m!.vals[i] === e[d])) {
        m = { sig: own, vals: Float64Array.from(node.deps, (d) => e[d]), items: this.draw(node, e, o) };
        this.memo.set(node.id, m);
      }
      for (const it of m.items) out.push(it);
    }
    return out;
  }

  private draw(node: CNode, e: Env, o: SceneOptions): Item[] {
    const out: Item[] = [];
    const { p, type, raw, keep } = node;
    const { theme, coarse } = o;
    keep.begin(e, coarse ? 1 : o.draft ? 2 : 0);
    const u = o.width / 100;
    const batches = new Map<string, Batch & { look: Surface; glass: boolean }>();
    const matName = raw.material as MaterialName | undefined;
    const toneName = raw.tone as Tone | undefined;
    const map = (raw.map as MapName | undefined) ?? "thermal";
    const vector = type === "arrow" || type === "angle";
    const own = !matName && (toneName || p.color || vector);
    const mat = materials[matName ?? (type === "spring" ? "steel" : "aluminium")];
    const look: Surface = own ? painted : mat;
    const plainTone = toneName ?? (vector ? "force" : "ink");
    const base: RGB = own ? theme.tones[plainTone] : theme.dark ? onDark(mat.color) : mat.color;
    const baseAlpha = own ? 1 : mat.alpha;
    let [lo, hi] = [0, 1];
    const shade = (v: number, c: Float32Array | number[], at = 0) => colorAt(map, (v - lo) / (hi - lo || 1), c, at);
    const sides = (few: number, many: number) => (coarse ? few : many);
    /** Sides of something round: a screw head needs fewer than a tank. */
    const round = (few: number, many: number, r: number) => {
      if (coarse) return few;
      const want = many * Math.sqrt(Math.abs(r) / (o.width * 0.05));
      return Math.min(many, [8, 12, 16, 24, 32, 40, 56].find((q) => q >= want) ?? many);
    };
    let copies = 0;
    const v3 = (f: Fn[]): V3 => [f[0](e), f[1](e), f[2](e)];

    const put = (geo: G.Geo, m: M4, alpha: number, edge = 0, s: Surface = look, color?: RGB, see = false) => {
      if (alpha < 0.004) return;
      if (det3(m) < 0) {
        geo = G.mirrored(geo);
        m = m.slice() as M4;
        for (let i = 8; i < 11; i++) m[i] = -m[i];
      }
      const key = `${s === look ? "" : [s.rough, s.metal, s.glow, see]}|`;
      let b = batches.get(key + geoId(geo));
      if (!b) {
        b = Object.assign(new Batch(geo), { look: s, glass: see || (s === look && baseAlpha < 0.5) });
        batches.set(key + geoId(geo), b);
      }
      let c: RGB = color ?? base;
      if (!color && p.color && !geo.col) c = shade((p.color as Fn)(e), [0, 0, 0]);
      b.add(m, c[0], c[1], c[2], alpha, edge);
    };
    const line = (pts: number[], alpha: number, w: number, dash: boolean, tone: Tone, col?: Float32Array, rgbCol?: RGB) => {
      if (pts.length < 6 || alpha < 0.004 || !pts.every(Number.isFinite)) return;
      const c = rgbCol ?? theme.tones[tone];
      out.push({ t: "line", node: node.id, p: Float32Array.from(pts), col, c: [c[0], c[1], c[2], alpha], width: w, dash });
    };
    /** Lines that measure something run across parts of any colour, so they are cased like the words. */
    const measure = (pts: number[], alpha: number, w: number, tone: Tone) => {
      line(pts, alpha * 0.9, w + 3, false, tone, Float32Array.from(pts, () => (theme.dark ? 0.01 : 0.9)));
      line(pts, alpha, w, false, tone);
    };
    const words = (m: M4, at: V3, alpha: number, side = "right", own = node.label, tone?: Tone, name = "") => {
      if (!own || alpha < 0.02) return;
      const parts = own[""] ?? own[o.locale ?? "en"] ?? own.en ?? Object.values(own)[0];
      // Copies keep the values of their own loop
      const own_ = (node.scope.slots.size || node.parent) && parts.some(q => q.t === "value") ? e.slice() : null;
      const size = !o.small && type === "vertex" ? clamp((p.radius ?? .35) / (u * 2.4), 1, 1.65) : undefined;
      out.push({ t: "label", size, node: node.id, key: `${node.id}#${copies}${name}`, at: apply(m, ...at), text: parts, tone: tone ?? (type === "pipe" ? "ink" : (toneName ?? (vector ? "force" : "ink"))), side: name ? side : ((raw.side as string) ?? side), alpha: Math.min(1, alpha), values: own_ });
    };
    const curve = (c: Curve, dim: number, few = 24, many = 72): number[][] => {
      const r = c.over[0];
      const n = Math.max(1, Math.min(800, Math.round(r.n ? r.n(e) : sides(few, many))));
      const [a, b] = [r.from(e), r.to(e)];
      const copy = keep.at;
      const out = Array.from({ length: n + 1 }, (_, k) => {
        keep.at = copy * (n + 1) + k;
        e[r.slot] = a + ((b - a) * k) / n;
        const q = [c.at[0](e), c.at[1](e)];
        if (dim === 3) q.push(c.at[2] ? c.at[2](e) : 0);
        return q;
      });
      keep.at = copy;
      return out;
    };
    const home = () => {
      const key = `${node.id}#${copies}${coarse ? "c" : ""}`;
      let h = this.homes.get(key);
      if (!h) this.homes.set(key, (h = {}));
      return h;
    };
    const flat2 = (seg: number, most: number) => (p.points ? (p.points as Fn[][]).map((q) => [q[0](e), q[1](e)])
      : p.curve ? dropLast(curve(p.curve as Curve, 2, 48, 160))
      : p.link ? G.link(p.link.length(e), p.link.r0(e), p.link.r1(e), seg)
      : p.rect ? G.rect(p.rect.w(e), p.rect.h(e), p.rect.round ? p.rect.round(e) : 0, seg / 4)
      : G.circle(0, 0, (p.disc as Fn)(e), round(28, most, (p.disc as Fn)(e)))) as [number, number][];
    const path3 = (): V3[] => (p.points ? (p.points as Fn[][]).map(v3) : (curve(p.curve as Curve, 3) as V3[]));
    const span = (f: Fn[] | undefined, d: [number, number]): [number, number] => (f ? [f[0](e), f[1](e)] : d);

    const one = (m: M4, alpha: number) => {
      if (p.range) [lo, hi] = span(p.range as Fn[], [0, 1]);
      const a = alpha * (p.opacity ? clamp((p.opacity as Fn)(e), 0, 1) : 1) * baseAlpha;
      switch (type) {
        case "box": {
          const s = v3(p.size).map(Math.abs) as V3;
          if (Math.min(...s) < 1e-7) return;
          const edge = Math.min(p.round ? (p.round as Fn)(e) : Math.min(...s) * 0.08, Math.min(...s) * 0.499);
          put(G.box(), scaled(m, s[0], s[1], s[2]), a, edge);
          return words(m, [s[0] / 2, 0, 0], a);
        }
        case "sphere": {
          const r = (p.r as Fn)(e);
          if (!(r > 1e-7)) return;
          put(G.ball(round(12, 48, r)), scaled(m, 2 * r, 2 * r, 2 * r), a);
          return words(m, [r, 0, 0], a);
        }
        case "cylinder": {
          const r = (p.r as Fn)(e);
          const h0 = p.h ? (p.h as Fn)(e) : 0;
          const ax = AXES[(raw.axis as string) ?? "y"];
          const [from, to]: [V3, V3] = p.from ? [v3(p.from), v3(p.to)] : [ax.map((x) => (-x * h0) / 2) as V3, ax.map((x) => (x * h0) / 2) as V3];
          const d = sub(to, from);
          const h = len(d);
          if (!(r > 1e-7) || !(h > 1e-7)) return;
          const mid = from.map((x, i) => (x + to[i]) / 2) as V3;
          const seg = round(20, 56, r);
          if (p.inner || p.arc) {
            const q = p.inner ? (p.inner as Fn)(e) : 0;
            const [s, w] = arcOf(span(p.arc, [0, Math.PI * 2]), d);
            const k = coarse ? 0 : Math.min((r - q) * 0.2, h * 0.1, u * 0.25);
            const prof: [number, number][] = q > 0
              ? [[q, -h / 2], [r - k, -h / 2], [r, -h / 2 + k], [r, h / 2 - k], [r - k, h / 2], [q, h / 2], [q, -h / 2]]
              : [[0, -h / 2], [r - k, -h / 2], [r, -h / 2 + k], [r, h / 2 - k], [r - k, h / 2], [0, h / 2]];
            put(G.lathe(k ? prof : prof.filter((v, i) => !i || v[0] !== prof[i - 1][0] || v[1] !== prof[i - 1][1]), s, w, seg), mul(m, along(mid, d, 1, [1, 1, 1])), a);
          } else put(G.rod(seg), mul(m, along(mid, d, 1, [2 * r, h, 2 * r])), a, Math.min(r, h) * 0.08);
          return words(m, [mid[0] + r, mid[1], mid[2]], a);
        }
        case "lathe": {
          const prof = (Array.isArray(p.profile) ? (p.profile as Fn[][]).map((q) => [q[0](e), q[1](e)]) : curve(p.profile as Curve, 2)) as [number, number][];
          if (!prof.flat().every(Number.isFinite)) return;
          const d = AXES[(raw.axis as string) ?? "y"];
          const [s, w] = arcOf(span(p.arc, [0, Math.PI * 2]), d);
          put(G.lathe(prof, s, w, round(20, 72, Math.max(...prof.map((q) => q[0])))), mul(m, along([0, 0, 0], d, 1, [1, 1, 1])), a);
          return words(m, [0, 0, 0], a);
        }
        case "extrude": {
          const seg = sides(8, 24);
          const outline = flat2(seg, 96);
          const holes = ((p.holes ?? []) as Props[]).flatMap((h) => {
            const r = h.r(e);
            const [x, y] = h.at ? [h.at[0](e), h.at[1](e)] : [0, 0];
            const n = h.count ? Math.round(h.count(e)) : 1;
            spend(e, Math.max(0, n) * 4096);
            const R = h.ring ? h.ring(e) : 0;
            return Array.from({ length: n }, (_, k) => G.circle(x + Math.cos((k / n) * Math.PI * 2) * R, y + Math.sin((k / n) * Math.PI * 2) * R, r, round(12, 40, r)));
          });
          const depth = (p.depth as Fn)(e);
          if (!(depth > 0) || !outline.flat().every(Number.isFinite)) return;
          put(G.extrude(outline, holes, depth), m, a);
          return words(m, [0, 0, depth / 2], a);
        }
        case "sweep": {
          const way = p.path as Curve;
          const plain = flat2(sides(8, 16), 40);
          // Colours are mixed between corners, so a long side that changes colour needs more of them
          const outline = p.color ? G.refine(plain, coarse ? 5 : 12) : plain;
          const pts: V3[] = [];
          const [spin, size]: number[][] = [[], []];
          const at: number[] = [];
          const r = way.over[0];
          const n = Math.max(1, Math.min(coarse ? 24 : 300, Math.round(r.n ? r.n(e) : 60)));
          const [a0, a1] = [r.from(e), r.to(e)];
          const copy = keep.at;
          for (let k = 0; k <= n; k++) {
            keep.at = copy * (n + 1) + k;
            at.push((e[r.slot] = a0 + ((a1 - a0) * k) / n));
            pts.push([way.at[0](e), way.at[1](e), way.at[2] ? way.at[2](e) : 0]);
            spin.push(p.twist ? (p.twist as Fn)(e) : 0);
            size.push(p.size ? (p.size as Fn)(e) : 1);
          }
          keep.at = copy;
          if (pts.length < 2 || !pts.flat().every(Number.isFinite) || !outline.flat().every(Number.isFinite)) return;
          const [sx, sy] = ["px", "py"].map((q) => node.scope.slots.get(q)!);
          const paint = p.color && ((k: number, x: number, y: number, c: Float32Array, i: number) => {
            keep.at = copy * (n + 1) + k;
            e[r.slot] = at[k];
            [e[sx], e[sy]] = [x, y];
            shade((p.color as Fn)(e), c, i);
          });
          const geo = G.sweep(outline, pts, spin, size, paint as undefined);
          keep.at = copy;
          geo.home = home();
          put(geo, m, a, 0, look, paint ? [1, 1, 1] : undefined);
          return words(m, pts[pts.length >> 1], a);
        }
        case "tube": {
          const pts = path3();
          const r = (p.r as Fn)(e);
          if (!pts.flat().every(Number.isFinite) || !(r > 0)) return;
          const key = `tube${coarse ? 0 : 1},${r.toFixed(4)},${raw.closed ? 1 : 0}|${pts.map((q) => q.map((x) => x.toFixed(4)).join()).join(";")}`;
          put(G.shape(key, () => G.wire(raw.closed ? pts.slice(0, near(pts[0], pts.at(-1)!) ? -1 : undefined) : pts, sides(6, 14), r, !!raw.closed)), m, a);
          return words(m, pts[pts.length >> 1], a);
        }
        case "surface": {
          const [A, B] = p.over as Range[];
          let [nu, nv] = [A, B].map((r) => Math.max(1, Math.min(600, Math.round(r.n ? r.n(e) : 32))));
          // A strip may be long, a wide sheet is kept within what a phone can turn in a frame
          const most = coarse ? 400 : o.draft ? 2800 : 24000;
          if (nu * nv > most) {
            const k = Math.sqrt(most / (nu * nv));
            const few = Math.max(1, Math.round(Math.min(nu, nv) * k));
            const many = Math.floor(most / few);
            [nu, nv] = nu < nv ? [few, Math.min(nv, many)] : [Math.min(nu, many), few];
          }
          spend(e, (nu + 1) * (nv + 1) * 8);
          const pos = new Float32Array((nu + 1) * (nv + 1) * 3);
          const col = p.color ? new Float32Array(pos.length) : undefined;
          const [a0, a1, b0, b1] = [A.from(e), A.to(e), B.from(e), B.to(e)];
          const copy = keep.at;
          for (let j = 0, k = 0; j <= nv; j++) {
            for (let i = 0; i <= nu; i++, k += 3) {
              keep.at = (copy * pos.length + k) / 3;
              e[A.slot] = a0 + ((a1 - a0) * i) / nu;
              e[B.slot] = b0 + ((b1 - b0) * j) / nv;
              for (let q = 0; q < 3; q++) pos[k + q] = (p.point as Fn[])[q](e);
              if (col) shade((p.color as Fn)(e), col, k);
            }
          }
          keep.at = copy;
          if (!pos.every(Number.isFinite)) return;
          const geo = G.sheet(pos, nu, nv, col);
          geo.home = home();
          put(geo, m, a, 0, look, col ? [1, 1, 1] : undefined);
          if (raw.grid) {
            const at = (i: number, j: number) => apply(m, pos[(j * (nu + 1) + i) * 3], pos[(j * (nu + 1) + i) * 3 + 1], pos[(j * (nu + 1) + i) * 3 + 2]);
            for (let i = 0; i <= nu; i += Math.max(1, Math.round(nu / 12))) line(Array.from({ length: nv + 1 }, (_, j) => at(i, j)).flat(), a * 0.35, 1, false, "ink");
            for (let j = 0; j <= nv; j += Math.max(1, Math.round(nv / 12))) line(Array.from({ length: nu + 1 }, (_, i) => at(i, j)).flat(), a * 0.35, 1, false, "ink");
          }
          return words(m, [pos[0], pos[1], pos[2]], a);
        }
        case "arrow": {
          const d = v3(p.vec).map((x) => x * (p.len ? (p.len as Fn)(e) : 1)) as V3;
          const L = len(d);
          const r = p.r ? (p.r as Fn)(e) : u * 0.55;
          if (!(L > r * 0.6) || !Number.isFinite(L)) return;
          const h = Math.min(r * 6.5, L * 0.6);
          const w = Math.min(r * 2.5, h * 0.42) * 2;
          const tail: V3 = raw.head ? (d.map((x) => -x) as V3) : [0, 0, 0];
          const dir = unit(d);
          const neck = tail.map((x, i) => x + dir[i] * (L - h)) as V3;
          const mid = tail.map((x, i) => (x + neck[i]) / 2) as V3;
          if (L - h > 1e-6) put(G.rod(sides(8, 20)), mul(m, along(mid, d, 1, [2 * r, L - h, 2 * r])), a);
          put(G.cone(sides(10, 28)), mul(m, along(neck, d, 1, [w, h, w])), a);
          return words(m, tail.map((x, i) => x + d[i] + dir[i] * u * 1.2) as V3, a, d[0] < -0.4 * L ? "left" : Math.abs(d[1]) > 0.9 * L ? (d[1] > 0 ? "top" : "bottom") : "right");
        }
        case "spring": {
          const [from, to] = [v3(p.from), v3(p.to)];
          const d = sub(to, from);
          const L = len(d);
          const r = p.r ? (p.r as Fn)(e) : u * 2.6;
          if (!(L > 1e-6)) return;
          const mid = from.map((x, i) => (x + to[i]) / 2) as V3;
          put(G.coil((raw.turns as number) ?? 8, sides(4, 9), sides(10, 26)), mul(m, along(mid, d, 1, [2 * r, L, 2 * r])), a, p.wire ? (p.wire as Fn)(e) : r * 0.17);
          return words(m, [mid[0], mid[1] + (Math.abs(d[1]) > L * 0.7 ? 0 : r * 1.5), mid[2]], a, Math.abs(d[1]) > L * 0.7 ? "right" : "top");
        }
        case "damper": {
          const [from, to] = [v3(p.from), v3(p.to)];
          const d = sub(to, from);
          const L = len(d);
          const r = p.r ? (p.r as Fn)(e) : u * 2.2;
          if (!(L > r)) return;
          const at = (s: number) => from.map((x, i) => x + (d[i] / L) * s) as V3;
          const piece = (s0: number, s1: number, w: number, name: MaterialName) => {
            const q = materials[name];
            if (s1 - s0 > 1e-6) put(G.rod(sides(14, 40)), mul(m, along(at((s0 + s1) / 2), d, 1, [2 * w, s1 - s0, 2 * w])), alpha * q.alpha, Math.min(w, s1 - s0) * 0.12, q, q.color, q.alpha < 0.5);
          };
          const body = Math.min(4.5 * r, L * 0.8);
          const head = clamp(L - 4.2 * r, r * 0.35, body - r * 0.3);
          piece(0, r * 0.3, r, "iron");
          piece(r * 0.3, body, r, "glass");
          piece(body, body + r * 0.14, r, "aluminium");
          piece(head - r * 0.16, head + r * 0.16, r * 0.9, "graphite");
          piece(head, L, r * 0.24, "steel");
          return words(m, [at(L / 2)[0], at(L / 2)[1] + (Math.abs(d[1]) > L * 0.7 ? 0 : r * 1.5), at(L / 2)[2]], a, Math.abs(d[1]) > L * 0.7 ? "right" : "top");
        }
        case "line": {
          const c = p.curve as Curve | undefined;
          const pts = path3();
          let col: Float32Array | undefined;
          if (p.color) {
            col = new Float32Array(pts.length * 3);
            const r = c?.over[0];
            const copy = keep.at;
            pts.forEach((_, k) => {
              keep.at = copy * pts.length + k;
              if (r) e[r.slot] = r.from(e) + ((r.to(e) - r.from(e)) * k) / (pts.length - 1);
              shade((p.color as Fn)(e), col!, k * 3);
            });
            keep.at = copy;
          }
          if (raw.closed) pts.push(pts[0]);
          line(pts.flatMap((q) => apply(m, ...q)), a, (raw.width as number) ?? 1.5, !!raw.dash, toneName ?? "ink", col);
          return words(m, pts[pts.length >> 1], a);
        }
        case "angle": {
          const [s, f, r] = [(p.from as Fn)(e), (p.to as Fn)(e), (p.r as Fn)(e)];
          const n = Math.max(2, Math.ceil(Math.abs(f - s) / 0.08));
          if (!Number.isFinite(n) || Math.abs(f - s) < 1e-4) return;
          spend(e, n * 32);
          const at = (t: number): V3 => [Math.cos(t) * r, Math.sin(t) * r, 0];
          const back = raw.arrow ? Math.sign(f - s) * Math.min(Math.abs(f - s) * 0.5, (u * 3) / r) : 0;
          measure(Array.from({ length: n + 1 }, (_, k) => apply(m, ...at(s + ((f - back - s) * k) / n))).flat(), a, (raw.width as number) ?? 2.5, toneName ?? "ink");
          if (raw.arrow) {
            const [q, tip] = [at(f - back), at(f)];
            put(G.cone(sides(10, 24)), mul(m, along(q, sub(tip, q), 1, [u * 2.2, len(sub(tip, q)), u * 2.2])), a, 0, painted, theme.tones[toneName ?? "ink"]);
          }
          const mid = (s + f) / 2;
          return words(m, [Math.cos(mid) * r * 1.12, Math.sin(mid) * r * 1.12, 0], a, Math.cos(mid) < -0.3 ? "left" : "right");
        }
        case "dimension": {
          const off = p.offset ? v3(p.offset) : ([0, 0, 0] as V3);
          const [f, g] = [v3(p.from), v3(p.to)];
          const [x, y] = [f, g].map((q) => q.map((v, i) => v + off[i]) as V3);
          const d = unit(sub(y, x));
          const aside = unit(len(off) > 1e-6 ? off : cross(Math.abs(d[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1], d));
          const tick = aside.map((v) => v * u * 1.3) as V3;
          const tone = toneName ?? "muted";
          for (const q of [x, y]) measure([...apply(m, q[0] - tick[0], q[1] - tick[1], q[2] - tick[2]), ...apply(m, q[0] + tick[0], q[1] + tick[1], q[2] + tick[2])], a, 1.25, tone);
          measure([...apply(m, ...x), ...apply(m, ...y)], a, 1.25, tone);
          if (len(off) > 1e-6) for (const [q, w] of [[f, x], [g, y]]) line([...apply(m, ...q), ...apply(m, ...w)], a * 0.45, 1, true, tone);
          // The words stand in the line, or beside it when they would cover it
          const by = len(sub(y, x)) < u * 16 ? u * (len(off) > 1e-6 ? 5 : -5) : 0;
          return words(m, x.map((v, i) => (v + y[i]) / 2 + aside[i] * by) as V3, a, "center");
        }
        case "label":
          return words(m, [0, 0, 0], alpha, "center");
        case "stream":
          return stream(m, a, alpha);
        case "flow":
          return flow(m, a);
        case "tracer": {
          const q = this.onLoop(String(raw.loop), (p.s as Fn)(e), e);
          if (!q) return;
          const r = p.r ? (p.r as Fn)(e) : u * 1.5;
          const w = apply(m, q[0], q[1], q[2] + r + 0.12);
          for (const [k, c] of [[1.35, theme.dark ? [0.02, 0.02, 0.02] : [1, 1, 1]], [1, theme.tones[toneName ?? "accent"]]] as [number, RGB][]) put(k > 1 ? G.rod(sides(20, 40)) : G.ball(sides(16, 32)), k > 1 ? along(w, [0, 0, 1], 1, [2 * r * k, r * 0.02, 2 * r * k]) : compose(w, [0, 0, 0], [2 * r, 2 * r, 2 * r]), a, 0, { ...painted, glow: k > 1 ? 1 : 0.5 }, c);
          return words(m, [q[0] + r * 1.4, q[1], q[2] + r], a);
        }
        case "fieldmap": case "vectors": case "streamlines": case "probe":
          return drawField(node as FieldNode, {
            e, m, theme, sim: this.sim, out, settings: this.s.settings, alpha, flat: o.flat ?? 0, u, width: o.width, coarse: !!coarse, small: !!o.small, locale: o.locale ?? "en", copy: copies,
            stay: (id) => {
              let h = this.homes.get(id);
              if (!h) this.homes.set(id, (h = {}));
              return h;
            },
            words: (at, side, own, opacity = 1) => words(m, at, alpha * opacity, side, own),
          });
        default: {
          const kit: Kit = {
            e, m, theme, u, sides, alpha: alpha * (p.opacity ? clamp((p.opacity as Fn)(e), 0, 1) : 1), flat: o.flat ?? 0, shade: p.color ? ([...shade((p.color as Fn)(e), [0, 0, 0])] as RGB) : undefined,
            put: (geo, w, alpha_, edge, s, color, see) => put(geo, w, alpha_, edge, s, color, see),
            line: (pts, alpha_, w, tone) => {
              const q: number[] = [];
              for (let k = 0; k < pts.length; k += 3) q.push(...apply(m, pts[k], pts[k + 1], pts[k + 2]));
              line(q, alpha_, w, false, tone);
            },
            words: (at, side) => words(m, at, a, side),
          };
          if (STRUCTURES.has(type)) return drawStructure(type, p, kit, node.scope.slots.get("px"), (key, at, side, tone, name, value, unit) => {
            const title = p[key + "Label"] ?? name;
            const parts: Part[] = title ? [{ t: "text", s: title + " " }] : [];
            parts.push({ t: "value", f: () => value, src: key, unit, digits: 3, deps: new Set() });
            words(m, at, a, side, { "": parts }, tone, key);
          });
          if (GRAPH.has(type)) return drawGraph(type, p, kit, (key, at, content, colour) => {
            const cache: Map<string, Record<string, Part[]>> = p.wordCache ??= new Map();
            let parts = cache.get(content);
            if (!parts) {
              if (cache.size >= 512) cache.clear();
              cache.set(content, parts = { "": [{ t: "text", s: content }] });
            }
            words(m, at, a, "center", parts, colour ?? "ink", key);
          });
          if (type === "pipe") return drawPipe(pipeOf(node, e), p, raw, kit, 2);
          if (COMPARTMENTS.has(type)) {
            const sibs = type === "exchange" ? this.s.nodes.filter((n) => n.type === "exchange" && n.parent === node.parent) : [];
            const most = type === "exchange" && p.max === undefined ? Math.max(...sibs.map((n) => Math.abs((n.p.rate as Fn)(e))).filter(Number.isFinite), 0) : 0;
            const head = (v: unknown) => (typeof v === "string" ? v.split(".")[0] : "");
            const autoShift = type === "exchange" && head(raw.from) && head(raw.to) && sibs.some((n) => n !== node && head(n.raw.from) === head(raw.to) && head(n.raw.to) === head(raw.from)) ? 0.34 : 0;
            const trimEnd = (v: unknown): [number, number] | null => {
              if (typeof v !== "string" || v.includes(".")) return null;
              const target = this.s.byId.get(v);
              return target ? halfBoxOf(target.type, target.p, e) : null;
            };
            return drawCompartment(type, p, raw, {
              ...kit, t: e[this.sim.p.t], most, autoShift,
              trim: type === "exchange" ? [trimEnd(raw.from), trimEnd(raw.to)] : undefined,
              way: type === "vessel" ? pipeOf(node, e) : undefined,
              note: (at_, side_, text_, tone_, key_) => words(m, at_, a, side_, { "": [{ t: "text", s: text_ }] }, tone_, key_),
              home,
            });
          }
          if (CHIPS.has(type) || TWO.has(type)) return drawSignal(type, p, raw, { ...kit, inner: (at) => words(m, at, a, "center", node.inner, "ink", "in") });
          if (LINKS.has(type) && !p.points) {
            const k = node.net?.wires.indexOf(node) ?? -1;
            const way = wayOf(node, e)!;
            const dots = node.net ? node.net.dots.filter((d) => d.job === k).map((d) => d.at) : [];
            if (raw.dots === "start" || raw.dots === "both") dots.push(way[0]);
            if (raw.dots === "end" || raw.dots === "both") dots.push(way.at(-1)!);
            const head = type === "signal" && this.sim.p.doc.nodes[String(raw.to).split(".")[0]]?.type !== "takeoff" ? (node.net?.head ?? 0.17 * SIZE) : 0;
            return drawLink(type, way, dots, node.net ? node.net.spots[k] : wordSpot(way, raw.side as string | undefined, [], [], 0.16 * SIZE), p, raw, node.inner ? { ...kit, words: (at, side) => words(m, at, a, side, node.label ? { "": [...(node.label[""] ?? node.label[o.locale ?? "en"] ?? Object.values(node.label)[0]), { t: "text", s: " = " }, ...node.inner![""]] } : node.inner, +((p.bit as Fn)(e) > 0.5) ? "current" : "muted") } : kit, head);
          }
          if (isGround(type)) {
            return drawGround(node, e, {
              ...kit, small: !!o.small, home, nodeOf: (id) => this.s.byId.get(id),
              stroke: (pts, alpha_, w, tone, dash = false, color) => {
                const q: number[] = [];
                for (let k = 0; k < pts.length; k += 3) q.push(...apply(m, pts[k], pts[k + 1], pts[k + 2]));
                line(q, alpha_, w, dash, tone, undefined, color);
              },
              tag: (at, side, text, tone, key) => words(m, at, a, side, { "": [{ t: "text", s: text }] }, tone, key),
              wordsAt: (at, side) => words(m, at, a, side, node.label, undefined, "in"),
            });
          }
          if (MATTER.has(type)) return drawMatter(type, p, raw, {
            ...kit, small: !!o.small,
            dash: (pts, alpha_, w, tone) => {
              const q: number[] = [];
              for (let k = 0; k < pts.length; k += 3) q.push(...apply(m, pts[k], pts[k + 1], pts[k + 2]));
              line(q, alpha_, w, true, tone);
            },
            say: (at, text, side, tone, name, alpha_) => words(m, at, alpha_ ?? a, side, { "": [{ t: "text", s: text }] }, tone, name),
          });
          if (!PLANT[type]) return drawPart(type, p, raw, kit);
          const all = node.tells ? this.s.nodes.filter((n) => n.tells && n.parent === node.parent) : [];
          drawPlant(type, p, raw, {
            ...kit, small: !!o.small, row: o.width * (o.small ? 17 / 360 : 20 / 720), most: Math.max(...all.map((n) => Math.abs((n.p.energy as Fn)(e))).filter(Number.isFinite), 0),
            tell: (at, side, tone, part) => {
              const own = part ? node.split![part] : node.tells;
              if (own) words(m, at, a, side, own, tone, part ?? "e");
            },
          });
        }
      }
    };
    /** Beads along a path, as far on as `moved` says. They go back when it falls. */
    const flow = (m: M4, a: number) => {
      const way = p.along ? alongOf(node, e, o.flat ?? 0) : p.points ? route((p.points as Fn[][]).map(v3)) : (curve(p.curve as Curve, 3) as V3[]);
      if (raw.closed && !near(way[0], way.at(-1)!)) way.push(way[0]);
      const [sx, sy, sz] = ["px", "py", "pz"].map((n) => node.scope.slots.get(n)!);
      const run = (p.moved as Fn)(e);
      const far = [0];
      for (let k = 1; k < way.length; k++) far.push(far[k - 1] + len(sub(way[k], way[k - 1])));
      const S = far.at(-1)!;
      const r = p.r ? (p.r as Fn)(e) : u * 0.95;
      const gap = p.gap ? (p.gap as Fn)(e) : r * 6;
      if (!(S > 0) || !(r > 0) || !(gap > 0) || !Number.isFinite(S + run)) return;
      const n = Math.max(1, Math.min(600, Math.round(S / gap)));
      spend(e, n * 64);
      for (let k = 0, i = 0; k < n; k++) {
        let s = (k / n) * S + run;
        s -= Math.floor(s / S) * S;
        // On an open path they come out of one end and go into the other
        let size = 2 * r * (raw.closed ? 1 : clamp(Math.min(s, S - s) / (r * 1.5), 0, 1));
        if (s < far[i]) i = 0;
        while (i + 2 < far.length && far[i + 1] < s) i++;
        const w = (s - far[i]) / (far[i + 1] - far[i] || 1);
        const q = way[i].map((v, c) => v + (way[i + 1][c] - v) * w) as V3;
        if (p.size) {
          [e[sx], e[sy], e[sz]] = q;
          size *= clamp((p.size as Fn)(e), 0, 10);
        }
        if (size > r * 0.05) put(G.ball(sides(10, 18)), mul(m, compose(q, [0, 0, 0], [size, size, size])), a, 0, painted, theme.tones[toneName ?? "current"]);
      }
      words(m, way[way.length >> 1], a);
    };
    const stream = (m: M4, a: number, alpha: number) => {
      const [sx, sy, sz] = ["px", "py", "pz"].map((n) => node.scope.slots.get(n)!);
      const f = p.field as Fn[];
      const n = Math.max(8, Math.min(600, (raw.steps as number) ?? (coarse ? 40 : 80)));
      const L = (p.length as Fn)(e);
      const h = L / n;
      const start: V3 = [m[12], m[13], m[14]];
      const dir = (q: V3): V3 | null => {
        [e[sx], e[sy], e[sz]] = q;
        const d = v3(f);
        const l = len(d);
        return l > 1e-12 && Number.isFinite(l) ? [d[0] / l, d[1] / l, d[2] / l] : null;
      };
      const pts: V3[] = [start];
      for (let k = 0; k < n; k++) {
        const q = pts[k];
        const d = dir(q);
        const g = d && dir([q[0] + (d[0] * h) / 2, q[1] + (d[1] * h) / 2, q[2] + (d[2] * h) / 2]);
        if (!g) break;
        const w: V3 = [q[0] + g[0] * h, q[1] + g[1] * h, q[2] + g[2] * h];
        [e[sx], e[sy], e[sz]] = w;
        if (p.stop && (p.stop as Fn)(e)) break;
        pts.push(w);
      }
      const tint = (q: V3, c: Float32Array | number[], at = 0) => {
        [e[sx], e[sy], e[sz]] = q;
        return shade((p.color as Fn)(e), c, at);
      };
      const col = p.color ? new Float32Array(pts.length * 3) : undefined;
      if (col) pts.forEach((q, k) => tint(q, col, k * 3));
      line(pts.flat(), a * (raw.beads ? 0.45 : 1), (raw.width as number) ?? 1.5, false, toneName ?? "field", col);
      const beads = (raw.beads as number) ?? 0;
      if (!beads || pts.length < 3) return;
      spend(e, Math.max(0, beads) * 64);
      const whole = (pts.length - 1) * h;
      const r = p.r ? (p.r as Fn)(e) : u * 0.7;
      const run = (p.speed ? (p.speed as Fn)(e) : 1) * e[this.sim.p.t];
      for (let k = 0; k < beads; k++) {
        let s = (k / beads) * L + run + (copies * 0.618 * L) / beads;
        s -= Math.floor(s / L) * L;
        if (s >= whole) continue;
        const i = Math.floor(s / h);
        const w = s / h - i;
        const q = pts[i].map((v, c) => v + (pts[i + 1][c] - v) * w) as V3;
        const size = 2 * r * Math.min(1, (s / L) * 14, ((whole - s) / L) * 14);
        put(G.ball(sides(10, 14)), compose(q, [0, 0, 0], [size, size, size]), alpha, 0, painted, p.color ? ([...tint(q, [0, 0, 0])] as RGB) : theme.tones[toneName ?? "field"]);
      }
    };

    if (type === "trail") this.trail(node, e, o, line);
    else {
      const k = o.explode ?? 0;
      eachCopy(node, e, k, (m, alpha) => {
        if (++copies > MAX_COPIES) throw new ExprError("Node repeats exceed the work limit of 12000 copies", 0);
        one(m, node.only ? alpha * (node.only === "2d" ? (o.flat ?? 0) : 1 - (o.flat ?? 0)) : alpha);
      });
    }
    const cut = [...node.chain].reverse().find((n) => n.p.cut)?.p.cut as { at: Fn[]; normal: Fn[] } | undefined;
    let plane: MeshItem["cut"];
    if (cut) {
      const n = unit(v3(cut.normal));
      plane = [n[0], n[1], n[2], -dot(n, v3(cut.at))];
    }
    for (const b of batches.values()) out.push({ t: "mesh", node: node.id, geo: b.geo, n: b.n, m: b.m, c: b.c, b: b.b, look: b.look, cut: plane, glass: b.glass });
    return out;
  }

  /** Where a point of a node is, for its first copy. What lies between two ends is in their middle. */
  placeOf(id: string, local?: readonly Fn[]): V3 | null {
    const node = this.s.byId.get(id);
    // A probe rises with its map
    const z = node?.type === "probe" ? ((this.homes.get(`${id}#1`) as { z?: number } | undefined)?.z ?? 0) : 0;
    let out: V3 | null = null;
    if (node) eachCopy(node, this.sim.e, 0, (m) => {
      const { from, to } = node.p as { from?: Fn[]; to?: Fn[] };
      const { e } = this.sim;
      out = apply(m, ...((local ? local.map((f) => f(e)) : from?.length === 3 && to?.length === 3 ? from.map((f, i) => (f(e) + to[i](e)) / 2) : [0, 0, z]) as V3));
      return false;
    });
    return out;
  }

  /** Where a tracer is: half of a pipe, then a machine, then half of the next pipe. */
  private onLoop(id: string, s: number, e: Env): V3 | null {
    const { nodes, byId } = this.s;
    const loop = byId.get(id);
    const all = nodes.filter((n) => n.parent === loop && (PLANT[n.type] || LOOP_EXTRA.has(n.type)));
    if (!loop || !all.length || !Number.isFinite(s)) return null;
    // In the order of the document, whatever order they were compiled in
    const order = Object.keys(this.sim.p.doc.nodes);
    all.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    const n = all.length;
    const k = ((Math.floor(s) % n) + n) % n;
    const f = s - Math.floor(s);
    const between = (a: CNode, b: CNode, w: number): V3 => {
      const pipe = nodes.find((q) => (q.type === "pipe" || q.type === "vessel") && q.parent === loop && q.raw.from === `${a.id}.out` && q.raw.to === `${b.id}.in`);
      const way = pipe ? pipeOf(pipe, e) : pipeWay(placeOf(a, "out", e, loop), placeOf(b, "in", e, loop), [], 0.4);
      return onWay(way, lengthOf(way) * w).at;
    };
    const m = matrixOf(loop, e);
    let q: V3;
    if (f < 0.2) q = between(all[(k - 1 + n) % n], all[k], 0.5 + f * 2.5);
    else if (f > 0.8) q = between(all[k], all[(k + 1) % n], (f - 0.8) * 2.5);
    else {
      const [a, b] = [placeOf(all[k], "in", e, loop).at, placeOf(all[k], "out", e, loop).at];
      q = a.map((v, i) => v + ((b[i] - v) * (f - 0.2)) / 0.6) as V3;
    }
    return apply(m, ...q);
  }

  /** Follows a point through the past of the run. */
  private trail(node: CNode, e: Env, o: SceneOptions, line: (p: number[], a: number, w: number, d: boolean, t: Tone) => void) {
    const { sim } = this;
    const now = e[sim.p.t];
    const last = node.p.last ? (node.p.last as Fn)(e) : Infinity;
    const from = Math.max(0, now - last);
    const at = (t: number, out: number[] | Float32Array, k: number) => {
      const probe: Env = (this.probe ??= new Float64Array(e.length));
      probe.set(e);
      probe.flat = e.flat;
      sim.fill(probe, t);
      eachCopy(node, probe, o.explode ?? 0, (m) => {
        for (let i = 0; i < 3; i++) out[k + i] = m[12 + i];
        return false;
      });
    };
    // The way of the whole run is known; only the settings change it. Measured once, then cut to length
    const sig = `${o.explode ?? 0}|${this.s.settings.map((q) => e[q]).join()}`;
    const n = 480;
    const gap = sim.duration / n || 1;
    let way = this.ways.get(node.id);
    if (way?.sig !== sig) {
      way = { sig, p: new Float32Array((n + 1) * 3).fill(NaN) };
      this.ways.set(node.id, way);
    }
    const pts: number[] = [];
    at(from, pts, 0);
    for (let k = Math.floor(from / gap) + 1; k * gap < now && k <= n; k++) {
      if (Number.isNaN(way.p[k * 3])) at(k * gap, way.p, k * 3);
      pts.push(way.p[k * 3], way.p[k * 3 + 1], way.p[k * 3 + 2]);
    }
    if (now > from) at(now, pts, pts.length);
    const alpha = node.p.opacity ? clamp((node.p.opacity as Fn)(e), 0, 1) : 1;
    line(pts, alpha * (node.p.show ? clamp((node.p.show as Fn)(e), 0, 1) : 1), (node.raw.width as number) ?? 2, !!node.raw.dash, (node.raw.tone as Tone) ?? "velocity");
  }
  private readonly homes = new Map<string, object>();
  private readonly ways = new Map<string, { sig: string; p: Float32Array }>();
}

const AXES: Record<string, V3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
/**
 * An opening is given as seen by the author: from the reader's side (z) for axes x and y, going
 * up or right, and from x towards y for axis z.
 */
function arcOf([from, sweep]: [number, number], d: V3): [number, number] {
  if (Math.abs(d[0]) >= Math.abs(d[1]) && Math.abs(d[0]) >= Math.abs(d[2])) return [-(from + sweep), sweep];
  if (Math.abs(d[2]) > Math.abs(d[1])) return [from - Math.PI / 2, sweep];
  return [from, sweep];
}
const near = (a: V3, b: V3) => len(sub(a, b)) < 1e-6;
const dropLast = (p: number[][]) => (Math.hypot(p[0][0] - p.at(-1)![0], p[0][1] - p.at(-1)![1]) < 1e-6 ? p.slice(0, -1) : p);
const ids = new WeakMap<G.Geo, number>();
let nextId = 1;
export const geoId = (g: G.Geo) => {
  let i = ids.get(g);
  if (!i) ids.set(g, (i = nextId++));
  return i;
};

/** The place and turn of a node inside its group, or null when it has none. */
function own(p: Props, e: Env, explode = 0): M4 | null {
  const m = stand(p, e, explode);
  if (p.layout !== "table") return m;
  // Lies down on the way from the flat view to the others
  const a = (1 - (e.flat ?? 0)) * -Math.PI / 2;
  const w = compose([0, 0, 0], [a, 0, 0], [1, 1, 1]);
  return m ? mul(m, w) : w;
}
function stand(p: Props, e: Env, explode: number): M4 | null {
  const at: V3 = p.at ? [p.at[0](e), p.at[1](e), p.at[2](e)] : [0, 0, 0];
  if (explode && p.explode) for (let i = 0; i < 3; i++) at[i] += (p.explode as Fn[])[i](e) * explode;
  if (p.aim || p.rot || p.scale) {
    const s: V3 = !p.scale ? [1, 1, 1] : Array.isArray(p.scale) ? [p.scale[0](e), p.scale[1](e), p.scale[2](e)] : [p.scale(e), p.scale(e), p.scale(e)];
    const r: V3 = p.rot ? [p.rot[0](e), p.rot[1](e), p.rot[2](e)] : [0, 0, 0];
    return p.aim ? mul(along(at, [p.aim[0](e), p.aim[1](e), p.aim[2](e)], 0, [1, 1, 1]), compose([0, 0, 0], r, s)) : compose(at, r, s);
  }
  if (!(at[0] || at[1] || at[2])) return null;
  const m = ident();
  m[12] = at[0];
  m[13] = at[1];
  m[14] = at[2];
  return m;
}
/** The place of a node in the scene. Only for nodes that are not repeated. */
function matrixOf(node: CNode, e: Env): M4 {
  let m = ident();
  for (const c of node.chain) {
    for (const l of c.lets) e[l.slot] = l.f(e);
    const w = own(c.p, e);
    if (w) m = mul(m, w);
  }
  return m;
}
/** Words before the first value, and from there on. */
function halves(all: Record<string, Part[]>) {
  const cut = (from: boolean) => {
    const rows = Object.entries(all).flatMap(([l, ps]) => {
      const k = ps.findIndex((q) => q.t === "value");
      const own = k < 0 ? (from ? [] : ps) : from ? ps.slice(k) : ps.slice(0, k);
      return own.length ? [[l, own] as const] : [];
    });
    return rows.length ? Object.fromEntries(rows) : undefined;
  };
  return { head: cut(false), value: cut(true) };
}
/** A node or one of its ports, seen from the group `from`. */
function placeOf(node: CNode, port: string | undefined, e: Env, from?: CNode, byId?: Map<string, CNode>): End & MatterEnd {
  const { p, type, raw } = node;
  const v3 = (f: Fn[]): V3 => [f[0](e), f[1](e), f[2](e)];
  let here: End & MatterEnd = { at: [0, 0, 0] };
  if (structurePorts(type)) here.at = structurePlace(type, p, port, e, node.scope.slots.get("px"));
  else if (port && type === "array") {
    const n = p.count ? clamp(Math.floor(p.count(e)),1,p.values.length) : p.values.length;
    here = { at: cellAt(Number(port.slice(4)), n) };
  }
  else if (port && CHIPS.has(type)) here = chipPort(type, raw, p.size ? (p.size as Fn)(e) : SIZE, port)!;
  else if (isGround(type) && byId) {
    const def = type === "well" ? "top" : type === "hull" ? "waterline" : "mid";
    here = groundPort(node, port ?? def, e, (id) => byId.get(id)) ?? here;
  } else if (port && PLANT[type]) here = portOf(type, raw as { dir?: unknown }, p.size ? (p.size as Fn)(e) : 2, port)!;
  else if (MATTER.has(type) && type !== "bond") here = matterPortOf(type, p, raw, e, port) ?? here;
  else if (port && COMPARTMENTS.has(type) && compPort(type, p, raw, e, port)) here = compPort(type, p, raw, e, port)!;
  else if (p.from && p.to) {
    if (port === "from" || port === "to") here = { at: v3(p[port]), out: PARTS.has(type) || TWO.has(type) ? unit(sub(v3(p[port]), v3(p[port === "from" ? "to" : "from"]))) : undefined, loose: true };
    else if (type === "edge") {
      const path = edgePath({ from: p.from, to: p.to, bend: p.bend, radius: p.radius }, e);
      here = { at: path[path.length >> 1] };
    } else if (LINKS.has(type)) {
      const way = wayOf(node, e)!;
      here = { at: onWay(way, lengthOf(way) / 2).at };
    } else if (type === "pipe" || type === "vessel") {
      const way = pipeOf(node, e);
      here = { at: onWay(way, lengthOf(way) / 2).at };
    } else {
      const [a, b] = [v3(p.from), v3(p.to)];
      here = { at: a.map((v, i) => (v + b[i]) / 2) as V3 };
    }
  }
  // Inside the same group only the node itself counts
  let m = node.parent === from ? (own(p, e) ?? ident()) : matrixOf(node, e);
  if (node.parent === from) for (const l of node.lets) e[l.slot] = l.f(e);
  if (node.parent !== from && from) m = mul(invert(matrixOf(from, e)), m);
  return { at: apply(m, ...here.at), out: here.out && unit(turn(m, ...here.out)), loose: here.loose, r: here.r !== undefined ? here.r * len(turn(m, 1, 0, 0)) : undefined };
}
/** The way of a pipe, in its own group. */
function pipeOf(node: CNode, e: Env): V3[] {
  const { p } = node;
  const end = (f: Fn[] & { out?: () => V3 | undefined }): End => ({ at: [f[0](e), f[1](e), f[2](e)], out: f.out?.() });
  return pipeWay(end(p.from), end(p.to), ((p.via ?? []) as Fn[][]).map((f) => [f[0](e), f[1](e), f[2](e)] as V3), 0.4);
}

const endOf = (f: Fn[] & { out?: () => V3 | undefined; loose?: () => boolean | undefined }, e: Env): End => ({ at: [f[0](e), f[1](e), f[2](e)], out: f.out?.(), loose: f.loose?.() });
/** The size that the lanes and the arrowheads of a group go by. */
function unitOf(net: Net, e: Env): number {
  const all = net.parts.filter((q) => CHIPS.has(q.type)).map((q) => (q.p.size ? (q.p.size as Fn)(e) : SIZE));
  const ends = net.parts.filter((q) => !CHIPS.has(q.type)).map((q) => len(sub(endOf(q.p.to, e).at, endOf(q.p.from, e).at))).filter((l) => l > 0);
  return Math.min(...all, ends.length ? ends.reduce((a, b) => a + b, 0) / ends.length : all.length ? Infinity : SIZE);
}
/** The way of a wire, pipe or part between two ends, in its own group. Null for anything else. */
function wayOf(node: CNode, e: Env): V3[] | null {
  const { p, net } = node;
  if (node.type === "pipe") return pipeOf(node, e);
  if (node.type === "wire" && p.points) return route((p.points as Fn[][]).map((f) => [f[0](e), f[1](e), f[2](e)] as V3));
  if (!p.from || !p.to) return null;
  if (!LINKS.has(node.type)) return [endOf(p.from, e).at, endOf(p.to, e).at];
  if (!net) return route([endOf(p.from, e).at, endOf(p.to, e).at]);
  if (!net.vals || !net.slots.every((s, i) => net.vals![i] === e[s])) {
    const size = unitOf(net, e);
    const m = size * 0.16;
    const bodies = net.parts.map((q): Body => {
      if (CHIPS.has(q.type)) {
        const [a, b] = chipHalf(q.type, q.raw, q.p.size ? (q.p.size as Fn)(e) : SIZE);
        const [x, y] = placeOf(q, undefined, e, net.group).at;
        return [x - a, y - b, x + a, y + b];
      }
      // Its ends stick out of the body, and its thickness is not known before it is drawn
      const [a, b] = [placeOf(q, "from", e, net.group).at, placeOf(q, "to", e, net.group).at];
      const l = len(sub(b, a));
      const thick = Math.min(q.p.size ? (q.p.size as Fn)(e) / 2 : Infinity, l * 0.3);
      const [ex, ey] = [0, 1].map((i) => Math.abs(b[i] - a[i]) * 0.4 + thick * Math.abs(b[1 - i] - a[1 - i]) / (l || 1));
      return [(a[0] + b[0]) / 2 - ex, (a[1] + b[1]) / 2 - ey, (a[0] + b[0]) / 2 + ex, (a[1] + b[1]) / 2 + ey, Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? 0 : 1, Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? 1 : 0];
    }).filter((b) => b.every(Number.isFinite) && b[2] > b[0]);
    const r = routeAll(bodies, net.wires.map((w) => ({ a: endOf(w.p.from, e), b: endOf(w.p.to, e), straight: w.type === "signal" })), m);
    net.way = r.ways;
    net.dots = r.dots;
    net.head = size * 0.17;
    // One bit is enough for all wires that hang together
    const first = r.nets.map((n, k) => !net.wires[k].inner || net.wires.findIndex((w, i) => r.nets[i] === n && w.inner) === k);
    net.spots = net.wires.map((w, k) => (first[k] ? wordSpot(r.ways[k], w.raw.side as string | undefined, bodies, r.ways.filter((_, i) => i !== k), m) : null));
    net.vals = Float64Array.from(net.slots, (s) => e[s]);
  }
  return net.way[net.wires.indexOf(node)];
}
/** The way through several parts and wires, in the group of the flow. */
function alongOf(node: CNode, e: Env, flat: number): V3[] {
  const names = node.raw.along as unknown[];
  return joined((node.p.along as (Fn[] & { node?: CNode })[]).map((f, i): V3[] => {
    const to = typeof names[i] === "string" && !(names[i] as string).includes(".") ? f.node : undefined;
    const way = to && wayOf(to, e);
    if (!way) {
      const [q, port, after] = [String(names[i]).split(".")[0], String(names[i]).split(".")[1], String(names[i + 1]).split(".")];
      const inner = f.node && port && after[0] === q && after[1] ? throughPart(f.node.type, f.node.raw, f.node.p.size ? (f.node.p.size as Fn)(e) : SIZE, port, after[1], flat) : [];
      const m = f.node && inner.length ? mul(node.parent ? invert(matrixOf(node.parent, e)) : ident(), matrixOf(f.node, e)) : undefined;
      return [[f[0](e), f[1](e), f[2](e)], ...inner.map((v) => apply(m!, ...v))];
    }
    if (to.parent === node.parent) return way;
    const m = mul(node.parent ? invert(matrixOf(node.parent, e)) : ident(), to.parent ? matrixOf(to.parent, e) : ident());
    return way.map((q) => apply(m, ...q));
  }));
}

/** Runs through every copy of a node, with the loops and places of its groups. */
function eachCopy(node: CNode, e: Env, explode: number, f: (m: M4, alpha: number) => void | false): void {
  const { chain } = node;
  let going = true;
  for (const c of chain) c.keep.begin(e);
  const walk = (d: number, m: M4, alpha: number, copy: number) => {
    if (d === chain.length) {
      if (f(m, alpha) === false) going = false;
      return;
    }
    const c = chain[d];
    const { p } = c;
    const loop = (k: number, own_: number) => {
      if (k < c.loops.length) {
        const n = Math.round(c.loops[k].count(e));
        if (!Number.isSafeInteger(n) || n > MAX_COPIES) throw new ExprError("Node repeats exceed the work limit of 12000 copies", 0);
        spend(e, Math.max(0, n) * 32);
        for (let i = 0; i < n && going; i++) {
          e[c.loops[k].slot] = i;
          loop(k + 1, own_ * n + i);
        }
        return;
      }
      c.keep.at = own_;
      for (const l of c.lets) e[l.slot] = l.f(e);
      const show = p.show ? clamp((p.show as Fn)(e), 0, 1) : 1;
      if (!(show > 0.003)) return;
      const here = own(p, e, explode);
      if (here && !Number.isFinite(here[0] + here[5] + here[10] + here[12] + here[13] + here[14])) return;
      walk(d + 1, here ? (d ? mul(m, here) : here) : m, alpha * show, own_);
    };
    loop(0, copy);
  };
  walk(0, ident(), 1, 0);
  for (const c of chain) c.keep.at = -1;
}

// ------------------------------------------------------------------ measuring and picking

/** The sphere around everything that is drawn. */
export function boundsOf(items: readonly Item[]): { c: V3; r: number } {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const it of items) {
    if (it.t !== "mesh") continue;
    for (let k = 0; k < it.n; k++) {
      const m = it.m.subarray(k * 16, k * 16 + 16);
      const s = it.geo.r * Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10]));
      const tight = it.geo.inset ? 0.58 : 1;
      for (let i = 0; i < 3; i++) {
        lo[i] = Math.min(lo[i], m[12 + i] - s * tight);
        hi[i] = Math.max(hi[i], m[12 + i] + s * tight);
      }
    }
  }
  if (!Number.isFinite(lo[0])) return { c: [0, 0, 0], r: 1 };
  return { c: lo.map((v, i) => (v + hi[i]) / 2) as V3, r: Math.hypot(...lo.map((v, i) => hi[i] - v)) / 2 };
}

/** What is under a point of the picture (0 to 1), and where. */
export function pick(items: readonly Item[], cam: Camera, x: number, y: number, w: number, h: number): { node: string; at: V3 } | null {
  let best: { node: string; at: V3 } | null = null;
  let low = Infinity;
  const { from, dir } = ray(cam, x, y);
  for (const it of items) {
    if (it.t === "mesh") {
      if (it.glass) continue;
      for (let k = 0; k < it.n; k++) {
        if (it.c[k * 4 + 3] < 0.2) continue;
        const m = Float64Array.from(it.m.subarray(k * 16, k * 16 + 16));
        const at: V3 = [m[12], m[13], m[14]];
        const R = it.geo.r * Math.max(Math.hypot(m[0], m[1], m[2]), Math.hypot(m[4], m[5], m[6]), Math.hypot(m[8], m[9], m[10])) + it.b[k];
        const oc = sub(from, at);
        const b = dot(oc, dir);
        if (b * b - dot(oc, oc) + R * R < 0) continue;
        const inv = invert(m);
        const t = hit(it.geo, apply(inv, ...from), turn(inv, ...dir));
        if (t === null || t >= low) continue;
        const p: V3 = [from[0] + dir[0] * t, from[1] + dir[1] * t, from[2] + dir[2] * t];
        if (it.cut && it.cut[0] * p[0] + it.cut[1] * p[1] + it.cut[2] * p[2] + it.cut[3] < 0) continue;
        low = t;
        best = { node: it.node, at: p };
      }
    } else if (it.t === "line") {
      for (let k = 0; k + 5 < it.p.length; k += it.pieces ? 6 : 3) {
        const [a, b] = [project(cam, it.p[k], it.p[k + 1], it.p[k + 2]), project(cam, it.p[k + 3], it.p[k + 4], it.p[k + 5])];
        const [ax, ay, bx, by] = [a[0] * w, a[1] * h, b[0] * w, b[1] * h];
        const [dx, dy] = [bx - ax, by - ay];
        const s = clamp(((x * w - ax) * dx + (y * h - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        if (Math.hypot(x * w - ax - dx * s, y * h - ay - dy * s) > 7) continue;
        const t = a[2] + (b[2] - a[2]) * s;
        if (t < low) [low, best] = [t, { node: it.node, at: [0, 1, 2].map((i) => it.p[k + i] + (it.p[k + 3 + i] - it.p[k + i]) * s) as V3 }];
      }
    }
  }
  return best;
}
/** Distance along a ray to a shape, in the space of the shape. */
function hit(g: G.Geo, o: V3, d: V3): number | null {
  if (g.round === "sphere") {
    const [a, b, c] = [dot(d, d), dot(o, d), dot(o, o) - 0.25];
    const q = b * b - a * c;
    return q < 0 ? null : (-b - Math.sqrt(q)) / a;
  }
  if (g.inset || g.hull) {
    let [lo, hi] = [-Infinity, Infinity];
    for (let i = 0; i < 3; i++) {
      const [s, e] = [(-0.5 - o[i]) / d[i], (0.5 - o[i]) / d[i]];
      lo = Math.max(lo, Math.min(s, e));
      hi = Math.min(hi, Math.max(s, e));
    }
    return lo <= hi ? lo : null;
  }
  let best = Infinity;
  for (let k = 0; k < g.i.length; k += 3) {
    const [a, b, c] = [g.i[k] * 3, g.i[k + 1] * 3, g.i[k + 2] * 3];
    const [ux, uy, uz] = [g.c[b] - g.c[a], g.c[b + 1] - g.c[a + 1], g.c[b + 2] - g.c[a + 2]];
    const [vx, vy, vz] = [g.c[c] - g.c[a], g.c[c + 1] - g.c[a + 1], g.c[c + 2] - g.c[a + 2]];
    const [px, py, pz] = [d[1] * vz - d[2] * vy, d[2] * vx - d[0] * vz, d[0] * vy - d[1] * vx];
    const det = ux * px + uy * py + uz * pz;
    if (Math.abs(det) < 1e-14) continue;
    const [tx, ty, tz] = [o[0] - g.c[a], o[1] - g.c[a + 1], o[2] - g.c[a + 2]];
    const s = (tx * px + ty * py + tz * pz) / det;
    if (s < 0 || s > 1) continue;
    const [qx, qy, qz] = [ty * uz - tz * uy, tz * ux - tx * uz, tx * uy - ty * ux];
    const w = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
    if (w < 0 || s + w > 1) continue;
    const t = (vx * qx + vy * qy + vz * qz) / det;
    if (t > 0 && t < best) best = t;
  }
  return best < Infinity ? best : null;
}
