/**
 * The scene: nodes with formulas in, things to draw out. A node is worked out again only when a
 * value it uses has changed, so a still machine around a moving flow costs nothing.
 */
import { infoOf } from "./block.ts";
import { compile, copyEnv, ExprError, LIMIT, spend, nearest, Scope, type Env, type Fn } from "./expr.ts";
import { route } from "./circuit.ts";
import { exit, faceOf, gone, lowest, wedge, type Cut } from "./cut.ts";
import type { Field, Fields } from "./form.ts";
import * as G from "./geo.ts";
import { hoist, Keep, moving, ROOM } from "./hoist.ts";
import { colorAt, finishOf, materials, onDark, painted, type MapName, type MaterialName, type RGB, type Surface, type Theme, type Tone } from "./look.ts";
import { along, apply, clamp, compose, cross, det3, dot, ident, invert, len, mix, mul, scaled, sub, turn, unit, type M4, type V3 } from "./math.ts";
import { tryCompile, type Program, type Sim } from "./model.ts";
import { project, ray, type Camera } from "./camera.ts";
import { Arranger } from "./arrange.ts";
import { besideOf, dashpot, edgeOf, EDGED, Edges, flatDir, LINES, paperOf, TILES, zigzag } from "./drawn.ts";
import { covers, goesBelow, placeAt, roundOf, within, type LoupeItem } from "./loupe.ts";
import { endsWrong, planLayout } from "./layout.ts";
import { innerOf } from "./parts.ts";
import { alongOf, matrixOf, own, placeOf, portsOf } from "./place.ts";
import { COMMON, isCommon, NODES } from "./spec.ts";
import { showLike } from "./shown.ts";
import { compileSide, compileTone } from "./side.ts";
import { themeOf } from "./style.ts";
import { richText, valuesOf, type Part } from "./text.ts";
import type { Issue, SceneNode, Text } from "./types.ts";
import type { CNode, Draw, End, Maker, Props, Vocab } from "./vocab.ts";
import { VOCABS, vocabOf } from "./vocabularies.ts";

export type { CNode } from "./vocab.ts";

/** Of a node whose solid look fades into its drawing: which of the two it belongs to, how flat the scene is, and by how much its opacity was multiplied for that */
export type Turn = { drawn: boolean; flat: number; by: number };
export type MeshItem = { t: "mesh"; node: string; geo: G.Geo; n: number; m: Float32Array; c: Float32Array; b: Float32Array; look: Surface; cut?: Cut; glass: boolean; turn?: Turn; /** Of a pinned setting: it is behind what is there now, and no hand takes it */ pale?: boolean };
export type LineItem = { t: "line"; node: string; p: Float32Array; col?: Float32Array; c: [number, number, number, number]; width: number; /** A number makes the dashes longer */ dash: boolean | number; /** Not one line but many pieces: each two points belong together */ pieces?: boolean; turn?: Turn; pale?: boolean; /** Drawn only where something is in front of it */ behind?: boolean; /** Drawn in front of solids (for reader measuring tools) */ over?: boolean };
export type LabelItem = { t: "label"; size?: number; node: string; key: string; at: V3; text: Part[]; tone: Tone; side: string; alpha: number; values: Env | null;
  /** It belongs to a zoom lens: its place in there, or none when it is the name of the lens. `wordAt` tells where that is in the scene */ inside?: { of: LoupeItem; at?: V3 };
  /** It may go to another side: the one it has by itself, and the arrow it belongs to */ free?: { side: string; from: V3; to: V3 };
  /** It stands in this line, which is broken there: the pieces before and after it, and where the marks at the ends reach to, on the side where there is room */ split?: { from: V3; to: V3; middle: V3; aside: V3; first: Float32Array[]; second: Float32Array[] } };
export type Item = MeshItem | LineItem | LabelItem | LoupeItem;

type Range = { slot: number; from: Fn; to: Fn; n?: Fn };
type Curve = { over: Range[]; at: Fn[] };
export type SceneProgram = { nodes: CNode[]; byId: Map<string, CNode>; issues: Issue[]; explodes: boolean; /** Groups that are zoom lenses, with what is in them */ loupes: Map<CNode, CNode[]>; /** The flat view shows something else than the others */ twofold: boolean; /** Slots of the parameters */ settings: number[]; /** Finds the places that nobody typed */ arranger?: Arranger };

const MAX_COPIES = 12000;

export function compileScene(p: Program): SceneProgram {
  const { doc, scope } = p;
  const issues: Issue[] = [];
  const err = (path: string, message: string, hint?: string) => issues.push({ level: "error", path, message, hint });
  const unitOf = (name: string) => {
    const v = doc.vars?.[name];
    return name === "t" ? (doc.time?.unit ?? "s") : (doc.params?.[name]?.unit ?? doc.states?.[name]?.unit ?? doc.lists?.[name]?.unit ?? (typeof v === "object" ? v.unit : undefined));
  };
  const aboutOf = (name: string) => ({ unit: unitOf(name), digits: infoOf(doc, name)?.digits });
  const inner = innerOf(doc);
  const byId = new Map<string, CNode>();
  const room = { left: ROOM };
  const active = new Set([p.t, ...p.states.map((s) => s.slot), ...p.vars.filter((v) => v.moves).map((v) => v.slot)]);
  const known = new Set([...active, ...p.params.map((q) => q.slot), ...p.vars.map((v) => v.slot)]);
  const busy = new Set<string>();
  /** The nodes that a node takes its place or its way from */
  const uses = new Map<string, Set<string>>();

  const typeOf = (n: SceneNode) => (Object.hasOwn(NODES, n.type) ? NODES[n.type] : undefined);
  /** What a vocabulary adds to its nodes, and what a layout adds to the nodes in a group. Each worked out once */
  const plans = new Map<Vocab, ReturnType<NonNullable<Vocab["plan"]>>>();
  const spots = new Map<string, Record<string, Partial<SceneNode>>>();
  const placed = (group: CNode, id: string) => {
    let all = spots.get(group.id);
    if (!all) spots.set(group.id, (all = VOCABS.find((v) => v.layouts?.[String(group.raw.layout)]?.place)?.layouts![String(group.raw.layout)].place!(doc, group.id, typeOf) ?? {}));
    return all[id];
  };
  const plan = planLayout(doc, typeOf, err);
  const laid = new Map<string, number>();
  const make = (id: string): CNode | undefined => {
    const old = byId.get(id);
    if (old) return old;
    let raw = doc.nodes[id];
    if (!raw || !Object.hasOwn(NODES, raw.type)) return undefined;
    const path = `nodes.${id}`;
    const vocab = vocabOf(raw.type);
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
    parent = vocab?.carrier?.(raw, { doc, path, err, make }) ?? parent;
    if (vocab?.plan) {
      let plan = plans.get(vocab);
      if (!plan) plans.set(vocab, (plan = vocab.plan(doc)));
      raw = plan(id, raw);
    }
    if (parent?.raw.layout && raw.at === undefined) raw = { ...raw, ...placed(parent, id) };
    if (plan.give[id]) raw = { ...plan.give[id], ...raw };
    const lost = endsWrong(raw);
    if (lost) err(path, ...lost);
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
    /** Names that the drawing of this type sets by itself, without counting points */
    const runs = new Set<string>();
    const c = (src: unknown, at: string, s: Scope = own): Fn => {
      const x = tryCompile(src, s, at, issues);
      if (!x) return () => NaN;
      x.deps.forEach((d) => deps.add(d));
      return x.constant ? x.f : compile(hoist(x.ast, s, moves, keep, runs), s).f;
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
      const ports = portsOf(to);
      if (port && !ports.includes(port)) return err(at, `"${name}" has no port "${port}"`, ports.length ? `It has ${ports.join(", ")}` : `Use "${name}" alone: its own position`), [none, none, none];
      if ([...to.chain, ...(parent?.chain ?? [])].some((c) => c.loops.length)) return err(at, "A node that is repeated has no single place", "Write the place as [x, y, z]"), [none, none, none];
      to.deps.forEach((d) => deps.add(d));
      let q: End = { at: [NaN, NaN, NaN] };
      const work = (e: Env) => (q = placeOf(to, port, e, parent));
      return Object.assign([(e: Env) => work(e).at[0], () => q.at[1], () => q.at[2]], { out: () => q.out, loose: () => q.loose, r: () => q.r, node: to });
    };
    const field = (x: Field, v: unknown, at: string): unknown => {
      if (x.or) {
        const main = x.t === "vec" ? typeof v === "string" || Array.isArray(v) : x.t === "expr" ? typeof v === "number" || typeof v === "string" : x.t === "enum" || x.t === "string" ? typeof v === "string" : x.t === "list" ? Array.isArray(v) : typeof v === "object";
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
        // A side or tone may be a word or a formula, and has a reader of its own
        if (!Object.hasOwn(xs, k) || ((k === "side" || k === "tone") && xs[k].or)) continue;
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
    const lets = Object.entries((raw.let ?? {}) as Record<string, unknown>).flatMap(([name, x]) => {
      // A name of an own part that the group around has worked out already
      if (inner?.has(name) && own.has(name)) return [];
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
    const kind = NODES[raw.type];
    for (const n of kind.counts ?? []) bind(n, path);
    if (raw.type === "sweep") for (const n of ["px", "py"]) local.add(own.add(n));
    if (raw.type === "stream" || raw.type === "flow") for (const n of ["px", "py", "pz"]) local.add(own.add(n));
    const firm = !!vocab?.frozen && still(vocab.frozen(raw));
    for (const n of kind.locals ?? []) {
      const s = own.add(n);
      local.add(s);
      if (firm) fixed.add(s);
      else runs.add(n);
    }
    const { type, in: _in, about: _about, repeat: _r, let: _l, label, text, legend: _legend, ...rest } = raw;
    const props = fields({ ...COMMON, ...kind.fields }, rest, path);
    // What the type means by a common name is its own to read from `raw`. Here it would pass for a size or a handle
    for (const k in props) if (Object.hasOwn(COMMON, k) && !isCommon(raw.type, k)) delete props[k];
    if (plan.laid.has(id)) {
      const s = scope.size.n;
      scope.size.n += 2;
      laid.set(id, s);
      for (const k of [s, s + 1]) deps.add(k);
      props.beside = props.at;
      props.at = [(e: Env) => e[s], (e: Env) => e[s + 1], () => 0];
    }
    const words = (type === "label" ? text : label) as Text | undefined;
    /** The number of a copy only comes whole */
    const copyOf = (name: string) => {
      for (let n: CNode | undefined | { raw: SceneNode; parent?: CNode } = { raw, parent }; n; n = n.parent) if (Object.hasOwn((n.raw.repeat ?? {}) as object, name)) return true;
      return false;
    };
    const say = (words: Text | undefined, key: string) => words === undefined ? undefined : Object.fromEntries(Object.entries(typeof words === "string" ? { "": words } : words).map(([l, s]) => {
      const ps = richText(s, own, (n) => (copyOf(n) ? { digits: 1 } : aboutOf(n)), `${path}.${key}`, issues);
      for (const q of valuesOf(ps)) q.deps.forEach((d) => deps.add(d));
      return [l, ps];
    }));
    const lens = type === "group" ? (raw.magnify as { label?: Text } | undefined) : undefined;
    const parts = lens ? say(lens.label, "magnify.label") : say(words, type === "label" ? "text" : "label");
    /** What the vocabulary of the node can use */
    const maker = (): Maker => {
      const follow = (id: string) => {
        const to = make(id);
        to?.deps.forEach((d) => deps.add(d));
        return to;
      };
      const slots = (xs: unknown): number[] => (Array.isArray(xs) ? xs : xs && typeof xs === "object" ? Object.values(xs) : [xs]).flatMap((x) => (x && typeof x === "object" ? slots(x) : x === undefined ? [] : [...(tryCompile(x, own, "", [])?.deps ?? [])]));
      return {
        doc, program: p, path, deps, err, formula: c, place: ref, say, typeOf, follow, slots, known: (s) => known.has(s), active: (s) => active.has(s),
        followAll: () => {
          for (const [k, x] of Object.entries(kind.fields)) {
            const to = raw[k];
            if (!x.node || x.t !== "string" || !to || typeof to !== "string") continue;
            if (!doc.nodes[to]) {
              const near = nearest(to, Object.keys(doc.nodes));
              err(`${path}.${k}`, `There is no node "${to}"`, near && `Did you mean "${near}"?`);
            } else if (x.node.length && !x.node.includes(doc.nodes[to].type)) err(`${path}.${k}`, `"${to}" is a ${doc.nodes[to].type}, not ${x.node.join(" or ")}`, `Such parts here: ${Object.keys(doc.nodes).filter((n) => x.node!.includes(doc.nodes[n].type)).join(", ") || "none yet"}`);
            else if (busy.has(to)) err(`${path}.${k}`, `"${id}" and "${to}" depend on each other`);
            else follow(to);
          }
        },
      };
    };
    if (type === "group" && props.magnify) {
      const q = raw.magnify as { label?: Text; drag?: string };
      if (raw.in !== undefined) err(`${path}.in`, "A zoom lens cannot be in a group", "Take `in` out. Its `on` can be a place that follows from the same formulas");
      if (loops.length) err(`${path}.repeat`, "A zoom lens cannot be repeated", "Write a group for each lens");
      if (q.drag !== undefined && !doc.params?.[q.drag]) {
        const near = nearest(q.drag, Object.keys(doc.params ?? {}));
        err(`${path}.magnify.drag`, `"${q.drag}" is not a parameter`, near && `Did you mean "${near}"?`);
      }
    }
    if (props.drag) {
      const d = raw.drag as { param?: string; tip?: boolean | string[] };
      const named = (name: string, at: string) => {
        if (doc.params?.[name]) return;
        const near = nearest(name, Object.keys(doc.params ?? {}));
        err(`${path}.drag.${at}`, `"${name}" is not a parameter`, near && `Did you mean "${near}"?`);
      };
      if (d.param !== undefined) named(d.param, "param");
      if (Array.isArray(d.tip)) d.tip.forEach((name, i) => named(name, `tip.${i}`));
      if (d.param === undefined && !d.tip) err(`${path}.drag`, "A drag needs the parameter it changes", type === "arrow" ? "Give it `param`, or `tip` to take the arrow by its end" : "Give it `param`");
      if (d.tip && type !== "arrow") err(`${path}.drag.tip`, "Only an arrow has a tip to take", "Use `param` and `along`");
      if (d.tip && d.param !== undefined) err(`${path}.drag`, "`param` and `tip` are two ways to drag, and a hand has one", "Keep one of them");
    }
    if (isCommon(type, "cut") && raw.cut && typeof raw.cut === "object") {
      const q = raw.cut as { at?: unknown; local?: boolean; axis?: string; wedge?: unknown };
      if ((q.local || !q.at) && (loops.length || parent?.chain.some((n) => n.loops.length))) err(`${path}.cut`, "A node that is repeated has no single place to cut", q.local ? "Leave out local, and give `at` in the scene" : "Give the cut `at`, a place in the scene");
      if (q.axis && q.wedge === undefined) err(`${path}.cut.axis`, "`axis` is the edge of a wedge", 'Give the cut `wedge`, such as "pi/2", or use `normal` for a plane');
    }
    if (type === "extrude" && !["points", "curve", "link", "rect", "disc"].some((k) => k in raw)) err(path, "An extrude needs an outline", "Give it points, curve, link, rect or disc");
    if (type === "sweep" && !["points", "curve", "rect", "disc"].some((k) => k in raw)) err(path, "A sweep needs an outline", "Give it points, curve, rect or disc");
    if (type === "surface" && Object.keys((raw.over ?? {}) as object).length !== 2) err(`${path}.over`, "A surface runs over two variables");
    if (type === "cylinder" && !(raw.from && raw.to) && raw.h === undefined) err(path, "A cylinder needs from and to, or h");
    if (type === "flow" && !raw.points && !raw.curve && !raw.along) err(path, "A flow needs a way", "Give it along, points or a curve");
    if ((type === "tube" || type === "line") && !raw.points && !raw.curve) err(path, `A ${type} needs points or a curve`);
    const node: CNode = { id, type, raw, vocab, parent, chain: [], all: byId, scope: own, loops, lets, p: props, deps: [], keep, fixed, firm, label: parts, moves: false, only: (raw.only as "2d" | "3d" | undefined) ?? parent?.only, twofold: false };
    if (kind.fields.side?.or) node.side = compileSide(raw.side as string | undefined, own, `${path}.side`, issues, deps);
    if (kind.fields.tone?.or) node.tone = compileTone(raw.tone as string | undefined, Object.keys(doc.tones ?? {}), own, `${path}.tone`, issues, deps);
    vocab?.compile?.(node, maker());
    local.forEach((s) => deps.delete(s));
    parent?.deps.forEach((d) => deps.add(d));
    node.deps = [...deps];
    node.twofold = !!vocab || !LINES.has(type) || !!node.only || !!raw.along || raw.layout === "table" || !!parent?.twofold;
    node.chain = [...(parent?.chain ?? []), node];
    byId.set(id, node);
    busy.delete(id);
    return node;
  };
  Object.keys(doc.nodes).forEach(make);
  // Slots that belong to a parent's own loops are not inputs either
  const inputs = new Set([p.t, ...p.params, ...p.vars, ...p.states].map((s) => (typeof s === "number" ? s : s.slot)));
  for (const s of laid.values()) inputs.add(s).add(s + 1);
  const nodes = [...byId.values()];
  for (const v of new Set(nodes.map((n) => n.vocab))) v?.link?.(nodes, { program: p, unitOf, uses });
  for (const n of nodes) {
    // A path shows other moments too. A setting can change those and leave this one as it is
    if (n.type === "trail" || n.type === "ghosts") n.deps = [...new Set([...n.deps, ...p.params.map((q) => q.slot)])];
    n.deps = n.deps.filter((d) => inputs.has(d));
    n.moves = n.deps.some((d) => active.has(d));
    n.keep.watch(n.deps.filter((d) => !active.has(d)));
  }
  const scene: SceneProgram = { nodes, byId, issues, explodes: nodes.some((n) => n.p.explode), loupes: new Map(nodes.filter((n) => n.type === "group" && n.p.magnify && !n.parent).map((n) => [n, nodes.filter((x) => x !== n && x.type !== "group" && x.chain[0] === n)])), twofold: nodes.some((n) => n.twofold && n.type !== "group"), settings: p.params.map((q) => q.slot) };
  if (laid.size) scene.arranger = new Arranger(scene, p, plan, laid);
  return scene;
}

// ------------------------------------------------------------------ batches

class Batch {
  n = 0;
  m: Float32Array<ArrayBuffer>;
  c: Float32Array<ArrayBuffer>;
  b: Float32Array<ArrayBuffer>;
  readonly geo: G.Geo;
  /** `room` is how many copies there will be, as far as one knows */
  constructor(geo: G.Geo, room = 4) {
    this.geo = geo;
    this.m = new Float32Array(16 * room);
    this.c = new Float32Array(4 * room);
    this.b = new Float32Array(room);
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

type Drawn = Batch & { look: Surface; glass: boolean };
/** A batch copies what it gets, so the matrix of every box and ball can be the same one. */
const SIZED = ident();
/** The width of a scene on a page, in pixels, as far as small things ask for it */
const PAGE = 700;
/** How wide a box, a rod or a ball of one unit is in the picture, where it is narrowest. */
const seen = (m: M4, dir: V3): number => {
  const w = [0, 4, 8].map((i) => {
    const l = Math.hypot(m[i], m[i + 1], m[i + 2]) || 1e-9;
    return [l, Math.abs(m[i] * dir[0] + m[i + 1] * dir[1] + m[i + 2] * dir[2]) / l];
  });
  // The side that points at the eye does not count
  const deep = w.reduce((a, b) => (b[1] > a[1] ? b : a));
  return Math.min(...w.filter((q) => q !== deep).map((q) => q[0]));
};

export type SceneOptions = {
  theme: Theme;
  /** 0 assembled, 1 apart */
  explode?: number;
  /** 1 shows a drawing with symbols, as the flat view does. Between 0 and 1 on the way there */
  flat?: number;
  /** Fewer sides, for the vector painter */
  coarse?: boolean;
  /** Sheets get fewer cells, because a setting is being changed and everything is worked out again */
  draft?: boolean;
  locale?: string;
  /** On a phone, where words take more of the picture */
  small?: boolean;
  /** A question waits, so what would answer it stays hidden */
  asking?: boolean;
  /** Scene units across the picture; sets sizes that are not given */
  width: number;
  /** Share of the pixels along each side that this picture gets, 1 by default. Round things need no more sides than it can show */
  sharp?: number;
};

/** One of the two looks of a node, on the way from the solid one to the drawing. What is not glass is full from half way on, so that the page does not shine through two that change places. */
function faded(items: Item[], flat: number, drawn: boolean): Item[] {
  const k = drawn ? flat : 1 - flat;
  const [thin, thick]: Turn[] = [k, Math.min(1, 2 * k)].map((by) => ({ drawn, flat, by }));
  return items.flatMap((i): Item[] => {
    if (i.t === "label") return [];
    if (i.t === "line") return [{ ...i, c: [i.c[0], i.c[1], i.c[2], i.c[3] * k], turn: thin }];
    if (i.t !== "mesh") return [i];
    const turn = i.glass ? thin : thick;
    const c = i.c.slice(0, i.n * 4);
    for (let q = 3; q < c.length; q += 4) c[q] *= turn.by;
    return [{ ...i, c, turn }];
  });
}

/** Solid shapes, wherever they come from, lose what mirrors in them as they become a drawing. */
function onPaper(items: Item[], flat: number): Item[] {
  if (flat) for (const i of items) if (i.t === "mesh" && !i.look.halo) i.look = { ...i.look, paper: flat };
  return items;
}
/** The words of both looks, at a part `f` of the way to the drawing. One that is in both goes from the one place to the other. */
function namesOf(solid: Item[], drawn: Item[], f: number): Item[] {
  const words = (items: Item[]) => items.filter((i): i is LabelItem => i.t === "label");
  const left = words(drawn);
  const between = (a: V3, b: V3) => a.map((v, i) => mix(v, b[i], f)) as V3;
  const out = words(solid).map((a): Item => {
    const k = left.findIndex((b) => b.key === a.key);
    if (k < 0) return { ...a, alpha: a.alpha * (1 - f) };
    const [b] = left.splice(k, 1);
    const most = f > 0.5 ? b : a;
    return { ...most, at: between(a.at, b.at), alpha: mix(a.alpha, b.alpha, f), free: a.free && b.free ? { side: most.free!.side, from: between(a.free.from, b.free.from), to: between(a.free.to, b.free.to) } : most.free };
  });
  return [...out, ...left.map((b) => ({ ...b, alpha: b.alpha * f }))];
}

export class SceneRunner {
  readonly s: SceneProgram;
  readonly sim: Sim;
  private readonly memo = new Map<string, { sig: string; vals: Float64Array; items: Item[] }>();
  private readonly postVocabs: Vocab[];
  private probe: Env | null = null;
  private snapEnv: Env | null = null;
  private sampling = false;
  /** Only these nodes are drawn, while they are measured */
  only?: ReadonlySet<CNode>;
  private readonly bare: boolean;
  private readonly placed = {};
  /** What is in a zoom lens, and so not in the scene */
  private readonly inside: ReadonlySet<CNode>;
  /** `bare` leaves the places of the layout to the one who asks. */
  constructor(s: SceneProgram, sim: Sim, bare = false) {
    this.s = s;
    this.sim = sim;
    this.bare = bare;
    this.inside = new Set([...s.loupes.values()].flat());
    this.postVocabs = [...new Set(s.nodes.map((n) => n.vocab).filter((v): v is Vocab => !!v?.post))];
  }
  /** Everything to draw, at the values that are in the environment now. */
  items(o: SceneOptions): Item[] {
    const e = this.sim.e;
    const theme = themeOf(this.sim.p.doc, o.theme);
    if (theme !== o.theme) o = { ...o, theme };
    e.work = 4 * LIMIT;
    e.flat = o.flat ?? 0;
    if (!this.bare) this.s.arranger?.fill(e, !!o.small, this.placed);
    const out: Item[] = [];
    const sig = `${o.theme.id}|${o.explode ?? 0}|${o.coarse ? 1 : 0}|${o.locale ?? ""}|${o.small ? 1 : 0}|${o.asking ? 1 : 0}|${o.width}`;
    const one = (node: CNode, o: SceneOptions, out: Item[]) => {
      if (node.type === "group" || (this.only && !this.only.has(node)) || (node.only && !(node.only === "2d" ? o.flat : 1 - (o.flat ?? 0)))) return;
      let m = this.memo.get(node.id);
      const own = o.draft && node.type === "surface" ? `${sig}|draft|${o.flat ?? 0}` : node.twofold ? `${sig}|${o.flat ?? 0}` : sig;
      if (!m || m.sig !== own || !node.deps.every((d, i) => m!.vals[i] === e[d])) {
        m = { sig: own, vals: Float64Array.from(node.deps, (d) => e[d]), items: this.turned(node, e, o) };
        this.memo.set(node.id, m);
      }
      for (const it of m.items) out.push(it);
    };
    for (const node of this.s.nodes) if (!this.inside.has(node)) one(node, o, out);
    slide(out);
    if (this.s.loupes.size && !this.only) this.lenses(e, o, one, out);
    if (!this.postVocabs.length) return out;
    let cur: Item[] = out;
    for (const v of this.postVocabs) cur = v.post!(this.s.nodes, cur, e, { width: o.width, flat: o.flat ?? 0 });
    return cur;
  }

  /** A node on its way from the solid thing to the drawing. Unless it can do that by itself, the one fades into the other. */
  private turned(node: CNode, e: Env, o: SceneOptions): Item[] {
    const f = o.flat ?? 0;
    const turns = node.vocab ? node.vocab.turns : true;
    if (!(f > 0 && f < 1) || turns === true || turns?.includes(node.type)) return onPaper(this.draw(node, e, o), f);
    const solid = this.draw(node, e, { ...o, flat: 0 });
    // The buffers that a node keeps hold only one of the two
    const { homes } = this;
    this.homes = this.others;
    try {
      const drawn = onPaper(this.draw(node, e, { ...o, flat: 1 }), 1);
      // The drawing comes first in the list, so that it is painted behind the solid thing that goes away
      return [...faded(drawn, f, true), ...faded(solid, f, false), ...namesOf(solid, drawn, f)];
    } finally {
      this.homes = homes;
    }
  }

  /** The zoom lenses, each with its small world. Their words go to the others, which one layer shows. */
  private lenses(e: Env, o: SceneOptions, one: (node: CNode, o: SceneOptions, out: Item[]) => void, out: Item[]): void {
    const near = { ...o, width: 2 };
    let k = 0;
    const under = o.small ? [...this.s.loupes.keys()].filter((n) => goesBelow(n.raw)).length : 0;
    for (const [n, parts] of this.s.loupes) {
      const low = o.small && goesBelow(n.raw);
      const nth = low ? k++ : 0;
      const q = n.p.magnify as { on: Fn[]; at: Fn[]; r?: Fn; size: Fn };
      const v3 = (f: Fn[]): V3 => [f[0](e), f[1](e), f[2](e)];
      const alpha = n.p.show ? clamp((n.p.show as Fn)(e), 0, 1) : 1;
      const [on, at, size] = [v3(q.on), v3(q.at), q.size(e)];
      if (!(alpha > 0.003) || !(size > 0) || ![...on, ...at].every(Number.isFinite)) continue;
      const items: Item[] = [];
      for (const x of parts) one(x, near, items);
      slide(items);
      const lens: LoupeItem = { t: "loupe", node: n.id, alpha, on, r: q.r ? q.r(e) : size * 0.1, at, size, below: low ? [nth, under] : undefined, items: items.filter((i) => i.t !== "label") };
      out.push(lens);
      for (const i of items) if (i.t === "label") out.push({ ...i, free: undefined, split: undefined, inside: { of: lens, at: i.at } });
      const text = n.label && (n.label[""] ?? n.label[o.locale ?? "en"] ?? n.label.en ?? Object.values(n.label)[0]);
      if (text) out.push({ t: "label", node: n.id, key: `${n.id}#lens`, at, text, tone: "ink", side: !low && on[1] < at[1] ? "top" : "bottom", alpha, values: null, inside: { of: lens } });
    }
  }

  private draw(node: CNode, e: Env, o: SceneOptions): Item[] {
    const out: Item[] = [];
    const { p, type, raw, keep } = node;
    const { theme, coarse } = o;
    keep.begin(e, coarse ? 1 : o.draft ? 2 : 0);
    const u = o.width / 100;
    const batches = new Map<string, Drawn>();
    const before = this.memo.get(node.id)?.items;
    // Copies of one thing come one after the other
    let last: { geo: G.Geo; s: Surface; see: boolean; b: Drawn } | undefined;
    const matName = raw.material as MaterialName | undefined;
    const staticTone = node.tone ? undefined : (raw.tone as Tone | undefined);
    const toneNow = (): Tone | undefined => (node.tone ? node.tone(e) : staticTone);
    const map = (raw.map as MapName | undefined) ?? "thermal";
    const vector = type === "arrow" || type === "angle";
    const own = !matName && (staticTone || node.tone || p.color || vector);
    const mat = materials[matName ?? (type === "spring" ? "steel" : "aluminium")];
    const finish = raw.finish === undefined ? undefined : finishOf(raw.finish);
    /** How far it has become a drawing */
    const flat = o.flat ?? 0;
    const plain: Surface = finish ?? (own ? painted : mat);
    const look: Surface = paperOf(plain, flat);
    const papers = new Map<Surface, Surface>();
    const paper = (s: Surface): Surface => {
      let q = papers.get(s);
      // One that glows as far as this has a flat look of its own
      if (!q) papers.set(s, (q = s.glow >= 0.9 ? { ...s, glow: mix(s.glow, 1, flat) } : paperOf(s, flat)));
      return q;
    };
    const dir = flat ? flatDir(this.sim.p.doc.view) : undefined;
    // What glows has no edge, and a cut shows its own
    const edges = dir && (EDGED.has(type) || node.vocab) && !(finish && finish.glow >= 1) && !node.chain.some((c) => c.raw.cut || c.raw.outline === false) ? new Edges(dir, o.width / PAGE, theme) : undefined;
    const plainTone = staticTone ?? (vector ? "force" : "ink");
    const base: RGB = own && !node.tone ? theme.tones[plainTone] : theme.dark ? onDark(mat.color) : mat.color;
    const baseAlpha = own ? 1 : mat.alpha;
    let [lo, hi] = [0, 1];
    const shade = (v: number, c: Float32Array | number[], at = 0) => colorAt(map, (v - lo) / (hi - lo || 1), c, at);
    const sides = (few: number, many: number) => (coarse ? few : many);
    const page = PAGE * (o.sharp ?? 1);
    /** Sides of something round: a screw head needs fewer than a tank. */
    const round = (few: number, many: number, r: number) => {
      if (coarse) return few;
      const want = many * Math.sqrt((Math.abs(r) / (o.width * 0.05)) * (o.sharp ?? 1));
      return Math.min(many, [8, 12, 16, 24, 32, 40, 56].find((q) => q >= want) ?? many);
    };
    /**
     * Sides of a ball. A repeated one may come in hundreds: while it is small, its outline is at most 0.15 pixels away
     * from round on a page. One alone is twice as exact, since it may be a joint that hides the end of a rod
     */
    const beads = (r: number) => {
      if (coarse) return 12;
      const px = (Math.abs(r) / o.width) * page;
      const want = (raw.repeat && px < 15 ? 5.6 : 8.1) * Math.sqrt(px);
      return [8, 12, 16, 20, 24, 32, 40].find((q) => q >= want) ?? 48;
    };
    let copies = 0;
    /** Opacity of this copy as a whole. A part that fades has lost its edge half way */
    let whole = 1;
    const big = raw.labelSize as number | undefined;
    const dash = (raw.dash as boolean | number | undefined) ?? false;
    const v3 = (f: Fn[]): V3 => [f[0](e), f[1](e), f[2](e)];

    const put = (geo: G.Geo, m: M4, alpha: number, edge = 0, s: Surface = look, color?: RGB, see = false) => {
      if (alpha < 0.004) return;
      /** How much of an edge it gets. A flat look of its own is a surface that glows as the drawing comes. Any other part becomes a drawing here */
      const drawn = !edges || s.halo ? 0 : node.vocab ? flat * clamp((0.9 * flat - (s === look ? plain : s).glow) * 10, 0, 1) * Math.max(clamp((2 * alpha) / whole - 1, 0, 1), clamp(2 * flat - 1, 0, 1)) : flat;
      if (finish) s = look;
      else if (flat && s !== look) s = paper(s);
      if (geo.soft) {
        const px = (edge / o.width) * page;
        geo = geo.soft(px);
        if (px < G.FINE) edge = 0;
      }
      if (det3(m) < 0) {
        geo = G.mirrored(geo);
        m = m.slice() as M4;
        for (let i = 8; i < 11; i++) m[i] = -m[i];
      }
      let b = last && last.geo === geo && last.s === s && last.see === see ? last.b : undefined;
      if (!b) {
        const key = `${s === look ? "" : [s.rough, s.metal, s.glow, see, s.halo]}|${geoId(geo)}`;
        b = batches.get(key);
        if (!b) {
          const was = before?.find((i) => i.t === "mesh" && i.geo === geo) as MeshItem | undefined;
          b = Object.assign(new Batch(geo, was?.b.length || 4), { look: s, glass: see || (s === look && baseAlpha < 0.5) });
          batches.set(key, b);
        }
        last = { geo, s, see, b };
      }
      let c: RGB = color ?? (own && node.tone ? theme.tones[toneNow() ?? (vector ? "force" : "ink")] : base);
      if (!color && p.color && !geo.col) c = shade((p.color as Fn)(e), [0, 0, 0]);
      b.add(m, c[0], c[1], c[2], alpha, edge);
      if (!edges || !drawn || see) return;
      const [sx, sy, sz] = [0, 4, 8].map((i) => Math.hypot(m[i], m[i + 1], m[i + 2]));
      const upright = type === "cylinder" || type === "lathe" ? Math.abs((m[4] * dir![0] + m[5] * dir![1] + m[6] * dir![2]) / sy) < 0.9 : false;
      const unitary = type === "box" || type === "sphere" || (type === "cylinder" && !p.inner && !p.arc);
      if (node.vocab) {
        const ball = geo.round === "sphere";
        if (ball && sx * PAGE < 10 * o.width) return;
        edges.add(geo, m, edge, geo.col && !color ? base : c, alpha * drawn, ball ? sx : geo.r * Math.min(sx, sy, sz), ball ? sx / 2 : 0);
        return;
      }
      // Small grains in a crowd would be more edge than grain
      if (type === "sphere" && copies > TILES && sx * PAGE < 10 * o.width) return;
      const thick = unitary ? seen(m, dir!) : type === "tube" ? 2 * (p.r as Fn)(e) : geo.r * Math.min(sx, sy, sz);
      edges.add(geo, m, edge, geo.col && !color ? base : c, (alpha / Math.max(baseAlpha, 0.5)) * flat, thick, type === "sphere" ? sx / 2 : type === "tube" ? (p.r as Fn)(e) : upright ? (unitary ? sx / 2 : geo.r) : 0);
    };
    const line = (pts: number[], alpha: number, w: number, dash: boolean | number, tone: Tone, col?: Float32Array, rgbCol?: RGB) => {
      if (pts.length < 6 || alpha < 0.004) return;
      const c = rgbCol ?? theme.tones[tone];
      if (pts.every(Number.isFinite)) {
        out.push({ t: "line", node: node.id, p: Float32Array.from(pts), col, c: [c[0], c[1], c[2], alpha], width: w, dash });
        return;
      }
      let start = -1;
      const emit = (end: number) => {
        if (start >= 0 && end - start >= 6) {
          out.push({ t: "line", node: node.id, p: Float32Array.from(pts.slice(start, end)), col: col?.subarray(start, end), c: [c[0], c[1], c[2], alpha], width: w, dash });
        }
        start = -1;
      };
      for (let i = 0; i + 2 < pts.length; i += 3) {
        if (Number.isFinite(pts[i]) && Number.isFinite(pts[i + 1]) && Number.isFinite(pts[i + 2])) {
          if (start < 0) start = i;
        } else emit(i);
      }
      emit(pts.length);
    };
    /** Lines that measure something run across parts of any colour, so they are cased like the words. */
    const measure = (pts: number[], alpha: number, w: number, tone: Tone) => {
      line(pts, alpha * 0.9, w + 3, false, tone, Float32Array.from(pts, () => (theme.dark ? 0.01 : 0.9)));
      line(pts, alpha, w, false, tone);
    };
    const words = (m: M4, at: V3, alpha: number, side = "right", own = node.label, tone?: Tone, name = "", size?: number, shaft?: { from: V3; to: V3 }) => {
      if (!own || alpha < 0.02) return;
      const parts = own[""] ?? own[o.locale ?? "en"] ?? own.en ?? Object.values(own)[0];
      // Copies keep the values of their own loop
      const own_ = (node.scope.slots.size || node.parent) && valuesOf(parts).length ? showLike(copyEnv(e), e) : null;
      const said = name ? undefined : node.side ? node.side(e) : (raw.side as string | undefined);
      out.push({ t: "label", size: big ? (size ?? 1) * big : size, node: node.id, key: `${node.id}#${copies}${name}`, at: apply(m, ...at), text: parts, tone: tone ?? toneNow() ?? (vector ? "force" : "ink"), side: said ?? side, free: shaft && !said ? { side, from: apply(m, ...shaft.from), to: apply(m, ...shaft.to) } : undefined, alpha: Math.min(1, alpha), values: own_ });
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

    /** Which way the symbol of a part between two ends is wide, in the space of the node. None when it is seen from its end. */
    const symbol = (m: M4, d: V3): V3 | null => {
      if (!dir) return null;
      const back = invert(m);
      return besideOf(d, unit([0, 1, 2].map((r) => back[r] * dir[0] + back[4 + r] * dir[1] + back[8 + r] * dir[2]) as V3));
    };
    const stroke = (m: M4, way: V3[], alpha: number, w: number) => {
      const c = toneNow() || p.color ? (p.color ? ([...shade((p.color as Fn)(e), [0, 0, 0])] as RGB) : theme.tones[toneNow()!]) : edgeOf(base, theme);
      line(way.flatMap((q) => apply(m, ...q)), alpha, w, false, "ink", undefined, c);
    };
    const one = (m: M4, alpha: number) => {
      whole = alpha || 1;
      if (p.range) [lo, hi] = span(p.range as Fn[], [0, 1]);
      const a = alpha * (p.opacity ? clamp((p.opacity as Fn)(e), 0, 1) : 1) * baseAlpha;
      switch (type) {
        case "box": {
          const s = v3(p.size).map(Math.abs) as V3;
          if (Math.min(...s) < 1e-7) return;
          const edge = Math.min(p.round ? (p.round as Fn)(e) : Math.min(...s) * 0.08, Math.min(...s) * 0.499);
          put(edge > 0 ? G.box() : G.cube(), scaled(m, s[0], s[1], s[2], SIZED), a, edge);
          return words(m, [s[0] / 2, 0, 0], a);
        }
        case "sphere": {
          const r = (p.r as Fn)(e);
          if (!(r > 1e-7)) return;
          put(G.ball(beads(r)), scaled(m, 2 * r, 2 * r, 2 * r, SIZED), a);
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
          const tip = (raw.tip as string | undefined) ?? "cone";
          const large = (raw.tipSize as number | undefined) ?? 1;
          const h = tip === "none" ? 0 : tip === "bar" ? r * 1.4 * large : tip === "dot" ? Math.min(r * 5 * large, L * 0.6) : Math.min(r * 6.5 * large, L * (tip === "both" ? 0.4 : 0.6));
          const w = tip === "bar" ? r * 6 * large : tip === "dot" ? h : Math.min(r * 2.5 * large, h * 0.42) * 2;
          const tail: V3 = raw.head ? (d.map((x) => -x) as V3) : [0, 0, 0];
          const dir = unit(d);
          const neck = tail.map((x, i) => x + dir[i] * (L - h)) as V3;
          const start = tip === "both" ? h : 0;
          const mid = tail.map((x, i) => (x + dir[i] * start + neck[i]) / 2) as V3;
          if (L - h - start > 1e-6) put(G.rod(sides(8, 20)), mul(m, along(mid, d, 1, [2 * r, L - h - start, 2 * r])), a);
          if (tip === "cone" || tip === "both") put(G.cone(sides(10, 28)), mul(m, along(neck, d, 1, [w, h, w])), a);
          if (tip === "both") put(G.cone(sides(10, 28)), mul(m, along(tail.map((x, i) => x + dir[i] * h) as V3, d.map((x) => -x) as V3, 1, [w, h, w])), a);
          if (tip === "bar") put(G.rod(sides(10, 28)), mul(m, along(tail.map((x, i) => x + dir[i] * (L - h / 2)) as V3, d, 1, [w, h, w])), a);
          if (tip === "dot") put(G.ball(sides(10, 28)), mul(m, compose(tail.map((x, i) => x + dir[i] * (L - h / 2)) as V3, [0, 0, 0], [h, h, h])), a);
          const past = raw.labelAt === "middle" ? 0.5 : raw.labelAt === "tail" ? 0 : 1;
          // Beside the middle, or past one of the ends
          const [side, back] = past === 0.5 ? [Math.abs(d[1]) > 0.7 * L ? "right" : "top", 0]
            : [((q) => (q[0] < -0.4 * L ? "left" : Math.abs(q[1]) > 0.9 * L ? (q[1] > 0 ? "top" : "bottom") : "right"))(past ? d : d.map((x) => -x)), past ? 1.2 : -1.2];
          return words(m, tail.map((x, i) => x + d[i] * past + dir[i] * u * back) as V3, a, side, undefined, undefined, "", undefined, { from: tail, to: tail.map((x, i) => x + d[i]) as V3 });
        }
        case "spring": {
          const [from, to] = [v3(p.from), v3(p.to)];
          const d = sub(to, from);
          const L = len(d);
          const r = p.r ? (p.r as Fn)(e) : u * 2.6;
          if (!(L > 1e-6)) return;
          const mid = from.map((x, i) => (x + to[i]) / 2) as V3;
          const wire = p.wire ? (p.wire as Fn)(e) : r * 0.17;
          const side = symbol(m, d);
          put(G.coil((raw.turns as number) ?? 8, sides(4, 9), sides(10, 26)), mul(m, along(mid, d, 1, [2 * r, L, 2 * r])), side ? a * (1 - flat) : a, wire);
          if (side) stroke(m, zigzag(from, d, side, r, (raw.turns as number) ?? 8), a * flat, clamp((wire / o.width) * PAGE * 1.4, 1.4, 4));
          return words(m, [mid[0], mid[1] + (Math.abs(d[1]) > L * 0.7 ? 0 : r * 1.5), mid[2]], a, Math.abs(d[1]) > L * 0.7 ? "right" : "top");
        }
        case "damper": {
          const [from, to] = [v3(p.from), v3(p.to)];
          const d = sub(to, from);
          const L = len(d);
          const r = p.r ? (p.r as Fn)(e) : u * 2.2;
          if (!(L > r)) return;
          const at = (s: number) => from.map((x, i) => x + (d[i] / L) * s) as V3;
          const side = symbol(m, d);
          const piece = (s0: number, s1: number, w: number, name: MaterialName) => {
            const q = materials[name];
            if (s1 - s0 > 1e-6) put(G.rod(sides(14, 40)), mul(m, along(at((s0 + s1) / 2), d, 1, [2 * w, s1 - s0, 2 * w])), alpha * q.alpha * (side ? 1 - flat : 1), Math.min(w, s1 - s0) * 0.12, q, q.color, q.alpha < 0.5);
          };
          const body = Math.min(4.5 * r, L * 0.8);
          const head = clamp(L - 4.2 * r, r * 0.35, body - r * 0.3);
          piece(0, r * 0.3, r, "iron");
          piece(r * 0.3, body, r, "glass");
          piece(body, body + r * 0.14, r, "aluminium");
          piece(head - r * 0.16, head + r * 0.16, r * 0.9, "graphite");
          piece(head, L, r * 0.24, "steel");
          if (side) for (const way of dashpot(from, d, side, r, body, head)) stroke(m, way, a * flat, 2);
          return words(m, [at(L / 2)[0], at(L / 2)[1] + (Math.abs(d[1]) > L * 0.7 ? 0 : r * 1.5), at(L / 2)[2]], a, Math.abs(d[1]) > L * 0.7 ? "right" : "top");
        }
        case "line": {
          const c = p.curve as Curve | undefined;
          const pts = path3();
          const closed = !!raw.closed && pts.length >= 2;
          let col: Float32Array | undefined;
          if (p.color) {
            col = new Float32Array((pts.length + (closed ? 1 : 0)) * 3);
            const r = c?.over[0];
            const copy = keep.at;
            pts.forEach((_, k) => {
              keep.at = copy * pts.length + k;
              if (r) e[r.slot] = r.from(e) + ((r.to(e) - r.from(e)) * k) / (pts.length - 1);
              shade((p.color as Fn)(e), col!, k * 3);
            });
            keep.at = copy;
            if (closed) col.set(col.subarray(0, 3), pts.length * 3);
          }
          if (closed) pts.push(pts[0]);
          line(pts.flatMap((q) => apply(m, ...q)), a, (raw.width as number) ?? 1.5, dash, toneNow() ?? "ink", col);
          const mid = finiteMid(pts);
          return mid ? words(m, mid, a) : undefined;
        }
        case "angle": {
          const [s, f, r] = [(p.from as Fn)(e), (p.to as Fn)(e), (p.r as Fn)(e)];
          const n = Math.max(2, Math.ceil(Math.abs(f - s) / 0.08));
          if (!Number.isFinite(n) || Math.abs(f - s) < 1e-4) return;
          spend(e, n * 32);
          const at = (t: number): V3 => [Math.cos(t) * r, Math.sin(t) * r, 0];
          const back = raw.arrow ? Math.sign(f - s) * Math.min(Math.abs(f - s) * 0.5, (u * 3) / r) : 0;
          const arcTone = toneNow() ?? "ink";
          measure(Array.from({ length: n + 1 }, (_, k) => apply(m, ...at(s + ((f - back - s) * k) / n))).flat(), a, (raw.width as number) ?? 2.5, arcTone);
          if (raw.arrow) {
            const [q, tip] = [at(f - back), at(f)];
            put(G.cone(sides(10, 24)), mul(m, along(q, sub(tip, q), 1, [u * 2.2, len(sub(tip, q)), u * 2.2])), a, 0, painted, theme.tones[arcTone]);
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
          const tone = toneNow() ?? "muted";
          for (const q of [x, y]) measure([...apply(m, q[0] - tick[0], q[1] - tick[1], q[2] - tick[2]), ...apply(m, q[0] + tick[0], q[1] + tick[1], q[2] + tick[2])], a, 1.25, tone);
          const mid = x.map((v, i) => (v + y[i]) / 2) as V3;
          const [from, to, half] = [x, y, mid].map((q) => apply(m, ...q));
          const said = !!node.label && a >= 0.02;
          const before = out.length;
          measure([...from, ...(said ? half : to)], a, 1.25, tone);
          const between = out.length;
          if (said) measure([...half, ...to], a, 1.25, tone);
          const ps = out.slice(before).map((i) => (i as LineItem).p);
          if (len(off) > 1e-6) for (const [q, w] of [[f, x], [g, y]]) line([...apply(m, ...q), ...apply(m, ...w)], a * 0.45, 1, true, tone);
          // The words stand in the line, or beside it when they would cover it. The camera decides: see dodge.ts
          words(m, mid, a, "center");
          const word = out.at(-1);
          if (said && word?.t === "label") word.split = { from, to, middle: half, aside: apply(m, ...(mid.map((v, i) => v + aside[i] * u * (len(off) > 1e-6 ? 1.3 : -1.3)) as V3)), first: ps.slice(0, between - before), second: ps.slice(between - before) };
          return;
        }
        case "label":
          return words(m, [0, 0, 0], alpha, "center");
        case "stream":
          return stream(m, a, alpha);
        case "flow":
          return flow(m, a);
        default: {
          const kit: Draw = {
            e, m, theme, u, sides, beads, scene: this.s, sim: this.sim, out, fade: alpha, alpha: alpha * (p.opacity ? clamp((p.opacity as Fn)(e), 0, 1) : 1), flat: o.flat ?? 0,
            width: o.width, small: !!o.small, asking: !!o.asking, coarse: !!coarse, locale: o.locale ?? "en", copy: copies, tone: toneNow(), shade: p.color && !node.vocab!.frozen ? ([...shade((p.color as Fn)(e), [0, 0, 0])] as RGB) : undefined,
            put: (geo, w, alpha_, edge, s, color, see) => put(geo, w, alpha_, edge, s, color, see),
            stroke: (pts, alpha_, w, tone, dash = false, color) => {
              const q: number[] = [];
              for (let k = 0; k < pts.length; k += 3) q.push(...apply(m, pts[k], pts[k + 1], pts[k + 2]));
              line(q, alpha_, w, dash, tone, undefined, color);
            },
            line: (pts, alpha_, w, tone) => kit.stroke(pts, alpha_, w, tone),
            words: (at, side) => words(m, at, a, side),
            say: (at, side, own, more) => words(m, at, more?.alpha ?? a, side, typeof own === "string" ? { "": [{ t: "text", s: own }] } : own, more?.tone, more?.key, more?.size),
            home,
            stay: (key) => {
              let h = this.homes.get(key);
              if (!h) this.homes.set(key, (h = {}));
              return h;
            },
            snapshot: (ids, t) => {
              if (this.sampling) return [];
              const env: Env = (this.snapEnv ??= new Float64Array(e.length));
              env.set(e);
              env.flat = e.flat;
              if (t !== undefined && t !== e[this.sim.p.t]) this.sim.fill(env, t);
              this.sampling = true;
              try {
                const res: Item[] = [];
                for (const id of ids) {
                  const sub = this.s.byId.get(id);
                  if (!sub || sub.type === "group" || (sub.only && !(sub.only === "2d" ? o.flat : 1 - (o.flat ?? 0)))) continue;
                  for (const it of this.draw(sub, env, o)) if (it.t !== "label") res.push(it);
                }
                slide(res);
                return res;
              } finally {
                this.sampling = false;
              }
            },
            where: (id, t) => {
              const sub = this.s.byId.get(id);
              if (!sub) return null;
              let env = e;
              if (t !== undefined && t !== e[this.sim.p.t]) {
                env = (this.snapEnv ??= new Float64Array(e.length));
                env.set(e);
                env.flat = e.flat;
                this.sim.fill(env, t);
              }
              const held = sub.vocab?.hold?.(sub, (key) => this.homes.get(key));
              const pEnd = sub.vocab?.place?.(sub, undefined, env);
              let pt: V3 | null = null;
              eachCopy(sub, env, o.explode ?? 0, (m) => {
                const { from, to } = sub.p as { from?: Fn[]; to?: Fn[] };
                const local: V3 = pEnd ? pEnd.at : from?.length === 3 && to?.length === 3 ? from.map((f, i) => (f(env) + to[i](env)) / 2) as V3 : (held ?? [0, 0, 0]);
                pt = apply(m, ...local);
                return false;
              });
              return pt;
            },
          };
          return node.vocab!.draw(node, kit);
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
        if (size > r * 0.05) put(G.ball(sides(10, 18)), mul(m, compose(q, [0, 0, 0], [size, size, size])), a, 0, painted, theme.tones[toneNow() ?? "current"]);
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
      const stTone = toneNow() ?? "field";
      line(pts.flat(), a * (raw.beads ? 0.45 : 1), (raw.width as number) ?? 1.5, false, stTone, col);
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
        put(G.ball(sides(10, 14)), compose(q, [0, 0, 0], [size, size, size]), alpha, 0, painted, p.color ? ([...tint(q, [0, 0, 0])] as RGB) : theme.tones[stTone]);
      }
    };

    if (type === "trail") this.trail(node, e, o, line, (at, alpha_) => words(ident(), at, alpha_, (raw.side as string) ?? "top"), p.color ? (v, c, at_) => shade(v, c, at_) : undefined, p.range ? span(p.range as Fn[], [0, 1]) : undefined);
    else {
      const k = o.explode ?? 0;
      eachCopy(node, e, k, (m, alpha) => {
        if (++copies > MAX_COPIES) throw new ExprError("Node repeats exceed the work limit of 12000 copies", 0);
        one(m, node.only ? alpha * (node.only === "2d" ? (o.flat ?? 0) : 1 - (o.flat ?? 0)) : alpha);
      });
    }
    const cut = batches.size ? cutOf(node, e, o) : undefined;
    for (const b of batches.values()) out.push({ t: "mesh", node: node.id, geo: b.geo, n: b.n, m: b.m, c: b.c, b: b.b, look: b.look, cut: cut?.(b.c), glass: b.glass });
    // Shapes that a vocabulary puts out without the kit become a drawing too
    if (flat && node.vocab) for (const i of out) if (i.t === "mesh" && i.look.glow < 1) i.look = paper(i.look);
    if (edges && !((type === "box" || type === "extrude") && copies > TILES)) out.push(...edges.items(node.id));
    return out;
  }

  /** Where a point of a node is, for its first copy. What lies between two ends is in their middle. */
  placeOf(id: string, local?: readonly Fn[]): V3 | null {
    const node = this.s.byId.get(id);
    const held = node?.vocab?.hold?.(node, (key) => this.homes.get(key)) ?? [0, 0, 0];
    let out: V3 | null = null;
    if (node) eachCopy(node, this.sim.e, 0, (m) => {
      const { from, to } = node.p as { from?: Fn[]; to?: Fn[] };
      const { e } = this.sim;
      out = apply(m, ...((local ? local.map((f) => f(e)) : from?.length === 3 && to?.length === 3 ? from.map((f, i) => (f(e) + to[i](e)) / 2) : held) as V3));
      return false;
    });
    return out;
  }

  /** What the parameters of a node become when a hand holds it on a line of sight. */
  reach(id: string, from: V3, dir: V3): Record<string, number> | null {
    const node = this.s.byId.get(id);
    if (!node?.vocab?.reach) return null;
    const { e, p } = this.sim;
    const back = invert(matrixOf(node, e));
    return node.vocab.reach(p.doc, node, apply(back, ...from), turn(back, ...dir), e, (env) => void this.sim.fill(env, env[p.t]));
  }

  /** Follows a point through the past (and optionally future) of the run. */
  private trail(
    node: CNode, e: Env, o: SceneOptions,
    line: (p: number[], a: number, w: number, d: boolean | number, t: Tone, col?: Float32Array) => void,
    label?: (at: V3, alpha: number) => void,
    shade?: (v: number, c: Float32Array | number[], at: number) => void,
    range?: [number, number],
  ) {
    const { sim } = this;
    const { p, raw } = node;
    const dash = (raw.dash as boolean | number | undefined) ?? false;
    const now = e[sim.p.t];
    const last = p.last ? (p.last as Fn)(e) : Infinity;
    const from = Math.max(0, now - last);
    const futureVal = raw.future === true ? Infinity : raw.future === false || p.future === undefined ? 0 : Math.max(0, (p.future as Fn)(e));
    const to = futureVal > 0 ? Math.min(sim.duration, now + futureVal) : now;
    const fadeAmt = raw.fade === true ? 1 : raw.fade === false || p.fade === undefined ? 0 : clamp((p.fade as Fn)(e), 0, 1);
    const tone = (node.tone ? node.tone(e) : (raw.tone as Tone | undefined)) ?? "velocity";
    const width = (raw.width as number) ?? 2;
    const show = p.show ? clamp((p.show as Fn)(e), 0, 1) : 1;
    const alpha = (p.opacity ? clamp((p.opacity as Fn)(e), 0, 1) : 1) * show;
    if (alpha < 0.004) return;
    const hasCol = !!(p.color && shade);
    const colorFn = p.color as Fn | undefined;
    const at = (t: number, out: number[] | Float32Array, k: number, colOut?: Float32Array | number[], ck = 0) => {
      const probe: Env = (this.probe ??= new Float64Array(e.length));
      probe.set(e);
      probe.flat = e.flat;
      sim.fill(probe, t);
      eachCopy(node, probe, o.explode ?? 0, (m) => {
        for (let i = 0; i < 3; i++) out[k + i] = m[12 + i];
        return false;
      });
      if (colOut && colorFn && shade) shade(colorFn(probe), colOut, ck);
    };
    // The way of the whole run is known; only the settings and the places of the layout change it. Measured once, then cut to length
    const sig = `${o.explode ?? 0}|${range ? range.join() : ""}|${this.s.settings.map((q) => e[q]).join()}|${this.spots.map((q) => e[q]).join()}`;
    const n = 480;
    const gap = sim.duration / n || 1;
    let way = this.ways.get(node.id);
    if (way?.sig !== sig) {
      way = { sig, p: new Float32Array((n + 1) * 3).fill(NaN), c: hasCol ? new Float32Array((n + 1) * 3) : undefined };
      this.ways.set(node.id, way);
    }
    const ensure = (k: number) => {
      if (Number.isNaN(way!.p[k * 3])) at(k * gap, way!.p, k * 3, way!.c, k * 3);
    };
    // Past path: [from, now]
    const pts: number[] = [];
    const cols: number[] | undefined = hasCol ? [] : undefined;
    const ts: number[] | undefined = fadeAmt > 0 ? [] : undefined;
    const pushPt = (x: number, y: number, z: number, t: number, r?: number, g?: number, b?: number) => {
      pts.push(x, y, z);
      if (ts) ts.push(t);
      if (cols && r !== undefined) cols.push(r, g!, b!);
    };
    const tmpP = [NaN, NaN, NaN];
    const tmpC = hasCol ? [0, 0, 0] : undefined;
    at(from, tmpP, 0, tmpC, 0);
    if (Number.isFinite(tmpP[0])) pushPt(tmpP[0], tmpP[1], tmpP[2], from, tmpC?.[0], tmpC?.[1], tmpC?.[2]);
    for (let k = Math.floor(from / gap) + 1; k * gap < now && k <= n; k++) {
      ensure(k);
      if (Number.isFinite(way.p[k * 3])) pushPt(way.p[k * 3], way.p[k * 3 + 1], way.p[k * 3 + 2], k * gap, way.c?.[k * 3], way.c?.[k * 3 + 1], way.c?.[k * 3 + 2]);
    }
    if (now > from) {
      tmpP[0] = NaN;
      at(now, tmpP, 0, tmpC, 0);
      if (Number.isFinite(tmpP[0])) pushPt(tmpP[0], tmpP[1], tmpP[2], now, tmpC?.[0], tmpC?.[1], tmpC?.[2]);
    }
    if (pts.length >= 6) {
      if (!(fadeAmt > 0)) {
        line(pts, alpha, width, dash, tone, cols ? Float32Array.from(cols) : undefined);
      } else {
        // Split into smooth opacity bands along age so WebGL, SVG and PNG all render the fade alike
        const count = pts.length / 3;
        const bands = Math.min(12, count - 1);
        const spanT = Number.isFinite(last) ? Math.max(last, 1e-6) : Math.max(now - from, 1e-6);
        for (let b = 0; b < bands; b++) {
          const i0 = Math.floor((b * (count - 1)) / bands);
          const i1 = Math.floor(((b + 1) * (count - 1)) / bands);
          if (i1 <= i0) continue;
          const midT = (ts![i0] + ts![i1]) * 0.5;
          const age = clamp((now - midT) / spanT, 0, 1);
          const a = alpha * (1 - fadeAmt * 0.9 * age * (0.4 + 0.6 * age));
          const seg = pts.slice(i0 * 3, (i1 + 1) * 3);
          const segC = cols ? Float32Array.from(cols.slice(i0 * 3, (i1 + 1) * 3)) : undefined;
          line(seg, a, width, dash, tone, segC);
        }
      }
    }
    // Future path: [now, to], dashed
    let labelAt: V3 | null = pts.length >= 3 ? [pts[pts.length - 3], pts[pts.length - 2], pts[pts.length - 1]] : null;
    if (to > now + 1e-6 && sim.duration > 0) {
      const fpts: number[] = [];
      const fcols: number[] | undefined = hasCol ? [] : undefined;
      const addF = (x: number, y: number, z: number, r?: number, g?: number, b?: number) => {
        if (!Number.isFinite(x + y + z)) return;
        const m = fpts.length;
        if (m >= 3) {
          const [dx, dy, dz] = [x - fpts[m - 3], y - fpts[m - 2], z - fpts[m - 1]];
          if (dx * dx + dy * dy + dz * dz < 1e-12) return;
        }
        fpts.push(x, y, z);
        if (fcols && r !== undefined) fcols.push(r, g!, b!);
      };
      tmpP[0] = NaN;
      at(now, tmpP, 0, tmpC, 0);
      addF(tmpP[0], tmpP[1], tmpP[2], tmpC?.[0], tmpC?.[1], tmpC?.[2]);
      for (let k = Math.floor(now / gap) + 1; k * gap < to && k <= n; k++) {
        ensure(k);
        addF(way.p[k * 3], way.p[k * 3 + 1], way.p[k * 3 + 2], way.c?.[k * 3], way.c?.[k * 3 + 1], way.c?.[k * 3 + 2]);
      }
      tmpP[0] = NaN;
      at(to, tmpP, 0, tmpC, 0);
      addF(tmpP[0], tmpP[1], tmpP[2], tmpC?.[0], tmpC?.[1], tmpC?.[2]);
      if (fpts.length >= 6) {
        line(fpts, alpha * 0.55, Math.max(1.2, width * 0.85), typeof dash === "number" ? dash : true, tone, fcols ? Float32Array.from(fcols) : undefined);
        if (!labelAt || pts.length < 6) {
          const mid = Math.floor(fpts.length / 6) * 3;
          labelAt = [fpts[mid], fpts[mid + 1], fpts[mid + 2]];
        }
      }
    }
    if (node.label && label && labelAt && Number.isFinite(labelAt[0])) label(labelAt, alpha);
  }
  private homes = new Map<string, object>();
  /** The same for the second picture of a node that turns into a drawing */
  private readonly others = new Map<string, object>();
  /** Slots of the places that the layout found, x and y */
  private get spots(): number[] {
    return (this.spotted ??= [...(this.s.arranger?.slots.values() ?? [])].flatMap((k) => [k, k + 1]));
  }
  private spotted?: number[];
  private readonly ways = new Map<string, { sig: string; p: Float32Array; c?: Float32Array }>();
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
/** The finite point closest to the middle of a path, for placing its label when a curve has `none` gaps. */
function finiteMid(pts: readonly V3[]): V3 | null {
  const n = pts.length;
  const h = n >> 1;
  const ok = (q: V3) => Number.isFinite(q[0]) && Number.isFinite(q[1]) && Number.isFinite(q[2]);
  for (let d = 0; d < n; d++) {
    if (h + d < n && ok(pts[h + d])) return pts[h + d];
    if (d > 0 && h - d >= 0 && ok(pts[h - d])) return pts[h - d];
  }
  return null;
}
const dropLast = (p: number[][]) => (Math.hypot(p[0][0] - p.at(-1)![0], p[0][1] - p.at(-1)![1]) < 1e-6 ? p.slice(0, -1) : p);
const ids = new WeakMap<G.Geo, number>();
let nextId = 1;
export const geoId = (g: G.Geo) => {
  let i = ids.get(g);
  if (!i) ids.set(g, (i = nextId++));
  return i;
};

export type CutProps = { at?: Fn[]; normal?: Fn[]; wedge?: Fn; axis?: string; amount?: Fn; local?: boolean; face?: string; tone?: Tone; gap?: Fn; angle?: Fn };
/** Which way a wedge opens when nothing is said: towards the reader */
const OPENS: Record<string, V3> = { x: [0, 1, 1], y: [-1, 0, 1], z: [-1, 1, 0] };
/** Where a cut stands when it is open all the way, in the scene. `turned` brings a direction of its node there. */
export function cutAt(owner: CNode, p: CutProps, e: Env, explode: number): { at: V3; turned: (v: V3) => V3 } {
  let m = ident();
  if (p.local || !p.at) for (const n of owner.chain) {
    const w = own(n.p, e, explode);
    if (w) m = mul(m, w);
  }
  return { at: !p.at ? [m[12], m[13], m[14]] : p.local ? apply(m, ...v3Of(p.at, e)) : v3Of(p.at, e), turned: (v) => unit(p.local ? turn(m, ...v) : v) };
}
export const keepsOf = (p: CutProps, e: Env): V3 => (p.normal ? v3Of(p.normal, e) : [0, 0, -1]);
/** The cut through a node, from the nearest group that has one. Gives it for a part of some colour. */
function cutOf(node: CNode, e: Env, o: SceneOptions): ((own: ArrayLike<number>) => Cut) | undefined {
  const owner = node.chain.findLast((n) => n.p.cut);
  const p = owner?.p.cut as CutProps | "none" | undefined;
  if (!owner || !p || typeof p === "string") return undefined;
  const amount = p.amount ? clamp(p.amount(e), 0, 1) : 1;
  const angle = p.wedge ? p.wedge(e) * amount : 0;
  if (!(amount > 0) || (p.wedge && !(angle > 1e-6))) return undefined;
  const { at, turned } = cutAt(owner, p, e, o.explode ?? 0);
  let planes: Pick<Cut, "a" | "b" | "either" | "way">;
  if (p.wedge) {
    const axis = turned(AXES[p.axis ?? "y"]);
    const out = p.normal ? (v3Of(p.normal, e).map((v) => -v) as V3) : OPENS[p.axis ?? "y"];
    const d = turned(out);
    const k = dot(d, axis);
    planes = wedge(at, axis, unit(d.map((v, i) => v - axis[i] * k) as V3), angle);
  } else {
    const n = turned(keepsOf(p, e));
    const w = -dot(n, at);
    planes = { a: [...n, w], way: amount < 1 ? { owner: owner.id, amount, w } : undefined };
  }
  const look = { face: p.face, tone: p.tone, gap: p.gap?.(e), angle: p.angle?.(e) };
  const nth = node.all.size ? [...node.all.keys()].indexOf(node.id) : 0;
  return (c) => ({ ...planes, a: [...planes.a], ...faceOf(look, o.theme, [c[0], c[1], c[2]], nth) });
}
const v3Of = (f: Fn[], e: Env): V3 => [f[0](e), f[1](e), f[2](e)];
/** A plane that is on its way starts at the outer edge of everything that it cuts. */
function slide(items: readonly Item[]): void {
  let edge: Map<string, number> | undefined;
  for (const it of items) if (it.t === "mesh" && it.cut?.way) {
    const { way, a } = it.cut;
    let low = (edge ??= new Map()).get(way.owner) ?? Infinity;
    for (let k = 0; k < it.n; k++) low = Math.min(low, lowest(it.geo, it.m, k * 16, a) - it.b[k] * (it.geo.inset ? 0 : 1));
    edge.set(way.owner, low);
  }
  if (edge) for (const it of items) if (it.t === "mesh" && it.cut?.way) {
    const { way, a } = it.cut;
    const from = -edge.get(way.owner)!;
    a[3] = from + (way.w - from) * way.amount;
  }
}

/** Runs through every copy of a node, with the loops and places of its groups. */
function eachCopy(node: CNode, e: Env, explode: number, f: (m: M4, alpha: number) => void | false): void {
  const { chain } = node;
  let going = true;
  // Many copies of a box or a ball need no matrix each: nobody keeps it
  const lent = node.type === "box" || node.type === "sphere" ? chain.map(() => [ident(), new Float64Array(16)]) : undefined;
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
      const here = own(p, e, explode, lent?.[d][0]);
      if (here && !Number.isFinite(here[0] + here[5] + here[10] + here[12] + here[13] + here[14])) return;
      walk(d + 1, here ? (d ? mul(m, here, lent?.[d][1]) : here) : m, alpha * show, own_);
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
    const { m } = it;
    const reach = it.geo.r * (it.geo.inset ? 0.58 : 1);
    for (let o = 0; o < it.n * 16; o += 16) {
      const x = m[o] * m[o] + m[o + 1] * m[o + 1] + m[o + 2] * m[o + 2];
      const y = m[o + 4] * m[o + 4] + m[o + 5] * m[o + 5] + m[o + 6] * m[o + 6];
      const z = m[o + 8] * m[o + 8] + m[o + 9] * m[o + 9] + m[o + 10] * m[o + 10];
      const s = reach * Math.sqrt(Math.max(x, y, z));
      for (let i = 0; i < 3; i++) {
        const at = m[o + 12 + i];
        if (at - s < lo[i]) lo[i] = at - s;
        if (at + s > hi[i]) hi[i] = at + s;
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
  for (const it of items) if (it.t === "loupe" && it.alpha > 0.2) {
    const q = roundOf(it, cam);
    if (!covers(q, x, y / cam.aspect)) continue;
    const side = q.r * 2 * w;
    return { node: pick(it.items, within(cam), (x - q.x) / q.r / 2 + 0.5, (y / cam.aspect - q.y) / q.r / 2 + 0.5, side, side)?.node ?? it.node, at: placeAt(cam, x, y / cam.aspect) };
  }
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
        const { cut } = it;
        const [o, d] = [apply(inv, ...from), turn(inv, ...dir)];
        const on = (t: number): V3 => [from[0] + dir[0] * t, from[1] + dir[1] * t, from[2] + dir[2] * t];
        const t = cut ? opened(it.geo, o, d, cut, from, on) : hit(it.geo, o, d);
        if (t === null || t >= low) continue;
        const p = on(t);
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
  const best = corners(g, o, d, () => true).t;
  return best < Infinity ? best : null;
}
/** The same for a shape that is cut: a face that is left, or the face of the cut. */
function opened(g: G.Geo, o: V3, d: V3, cut: Cut, from: V3, on: (t: number) => V3): number | null {
  const { t, back } = corners(g, o, d, (t) => !gone(cut, on(t)));
  if (t === Infinity) return null;
  // Seen from inside: the line of sight met the face of the cut first
  return back && g.solid ? t * (exit(cut, from, on(t)) ?? 1) : t;
}
function corners(g: G.Geo, o: V3, d: V3, ok: (t: number) => boolean): { t: number; back: boolean } {
  let best = Infinity;
  let back = false;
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
    if (t > 0 && t < best && ok(t)) [best, back] = [t, det < 0];
  }
  return { t: best, back };
}
