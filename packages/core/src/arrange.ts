/**
 * Works out the places of `layout.ts`. It draws the scene at several moments of the run, sees how large
 * each node is with its words, and writes the places into slots of the environment. The nodes read
 * these like any other value, so what hangs on them follows by itself. Nothing is done again until a
 * setting changes that a place depends on.
 */
import { each, MOMENTS, PAGE, PHONE } from "./frame.ts";
import type { Env, Fn } from "./expr.ts";
import { aspectOf, isBox, NONE, pack, stepBeside, type Box, type Plan, type Rack, type Size } from "./layout.ts";
import { light } from "./look.ts";
import { ident, invert, mul, type M4 } from "./math.ts";
import { Sim, type Program } from "./model.ts";
import { matrixOf, own, placeOf } from "./place.ts";
import { SceneRunner, type SceneProgram } from "./scene.ts";
import { flowPlaces } from "./signal.ts";
import { plain } from "./text.ts";
import type { CNode } from "./vocab.ts";

/** Words: where they are held, how wide and high they are as a share of the width of the picture, and on which side they stand. */
type Word = { x: number; y: number; w: number; h: number; side: string };
/** What one node draws at one moment, in the space that it stands in, with its own place taken off. */
type Leaf = { body: Box; words: Word[] };
/** `own` moves from the inside of a node to where it stands, without its place. `scale` is that of the group around it. */
type Shot = { leaf: Map<CNode, Leaf>; own: Map<CNode, M4>; scale: Map<CNode, number> };
type Values = Readonly<Record<string, number>>;

const grow = (b: Box, x: number, y: number) => {
  if (x < b[0]) b[0] = x;
  if (y < b[1]) b[1] = y;
  if (x > b[2]) b[2] = x;
  if (y > b[3]) b[3] = y;
};
const add = (b: Box, c: Readonly<Box>, x = 0, y = 0) => {
  if (!isBox(c)) return;
  grow(b, c[0] + x, c[1] + y);
  grow(b, c[2] + x, c[3] + y);
};
const nothing = (): Size => ({ all: [...NONE] as Box, body: [...NONE] as Box });
/** A few times are enough for the ends of the settings. */
const FEW = [0, 0.33, 0.71, 0.999];
const MANY = 8;

export class Arranger {
  /** Two slots for each node that gets a place here: x and y */
  readonly slots = new Map<string, number>();
  private readonly order = new Map<string, number>();
  private readonly s: SceneProgram;
  private readonly p: Program;
  private readonly plan: Plan;
  /** The settings that a place depends on */
  private keys: number[] | null = null;
  private readonly found = new Map<string, Float64Array>();
  /** What holds for all settings, on a page and on a phone */
  private readonly fixed: ({ at: Float64Array; width: number } | undefined)[] = [];
  private tools: { sim: Sim; run: SceneRunner } | null = null;
  constructor(s: SceneProgram, p: Program, plan: Plan, slots: ReadonlyMap<string, number>) {
    this.s = s;
    this.p = p;
    this.plan = plan;
    let i = 0;
    for (const [id, k] of slots) {
      this.slots.set(id, k);
      this.order.set(id, i);
      i += 2;
    }
  }

  /** Writes the places for the settings that are in `e`. `last` holds the settings of the last time. */
  fill(e: Env, small: boolean, last: { keys?: Float64Array }): void {
    const keys = (this.keys ??= this.matter());
    let same = last.keys?.[0] === +small;
    for (let i = 0; same && i < keys.length; i++) same = last.keys![i + 1] === e[keys[i]];
    if (same) return;
    last.keys = Float64Array.of(+small, ...keys.map((k) => e[k]));
    const key = last.keys.join();
    let at = this.found.get(key);
    if (!at) {
      if (this.found.size > 60) this.found.delete(this.found.keys().next().value!);
      this.found.set(key, (at = this.solve(e, small)));
    }
    this.write(e, at);
  }
  private write(e: Env, at: Float64Array): void {
    let i = 0;
    for (const k of this.slots.values()) {
      e[k] = at[i++];
      e[k + 1] = at[i++];
    }
  }

  // ---------------------------------------------------------------- what depends on what

  private room(u: Plan["units"][number]): "all" | "run" {
    return (u.rack ?? u.beside!).room;
  }
  /** Nodes that the places of the moment are measured from. */
  private watched(): Set<CNode> {
    const { nodes, byId } = this.s;
    const heads = new Set<CNode>();
    for (const u of this.plan.units) if (this.room(u) === "run") for (const id of u.rack?.ids ?? [u.beside!.id, ...u.beside!.sides.map((q) => q.to)]) heads.add(byId.get(id)!);
    return new Set(nodes.filter((n) => n.chain.some((c) => heads.has(c)) || [...heads].some((h) => h.chain.includes(n))));
  }
  private matter(): number[] {
    const { p } = this;
    const deps = new Set([...this.watched()].flatMap((n) => n.deps));
    return this.settings(deps, p);
  }
  /** The settings behind some values. A state may depend on all of them. */
  private settings(deps: Set<number>, p: Program): number[] {
    const todo = [...deps];
    const seen = new Set(todo);
    const made = new Map(p.vars.map((v) => [v.slot, v.deps]));
    const params = new Set(p.params.map((q) => q.slot));
    for (let k = 0; k < todo.length; k++) {
      const more = made.get(todo[k]);
      if (!more && !params.has(todo[k]) && todo[k] !== p.t && ![...this.slots.values()].includes(todo[k])) return [...params];
      for (const d of more ?? []) if (!seen.has(d)) (seen.add(d), todo.push(d));
    }
    return p.params.map((q) => q.slot).filter((s) => seen.has(s));
  }

  // ---------------------------------------------------------------- measuring

  private solve(e: Env, small: boolean): Float64Array {
    const { p, plan } = this;
    const all = (this.fixed[+small] ??= this.whole(small));
    if (!plan.units.some((u) => this.room(u) === "run")) return all.at;
    const values = Object.fromEntries(p.params.map((q) => [q.name, e[q.slot]]));
    const only = this.watched();
    let at: Float64Array = all.at.slice();
    for (let k = 0; k < 3; k++) {
      const shots = this.shoot(values, MOMENTS, all.width, at, small, only);
      const next = this.places(shots, all.width, small, at, true);
      const step = far(at, next);
      at = next;
      if (step < all.width * 1e-4) break;
    }
    return at;
  }
  /** 0 while the shapes are measured without their names. */
  private words = 1;
  /** Places that hold for all settings, and how wide the picture gets. */
  private whole(small: boolean): { at: Float64Array; width: number } {
    const { p, plan } = this;
    const doc = p.doc;
    const start: Values = Object.fromEntries(p.params.map((q) => [q.name, doc.params![q.name].value]));
    const tries: Values[] = [start];
    if (plan.units.some((u) => this.room(u) === "all")) {
      const deps = this.settings(new Set(this.s.nodes.flatMap((n) => n.deps)), p);
      const ends = p.params.filter((q) => deps.includes(q.slot)).flatMap(({ name }) => {
        const q = doc.params![name];
        const vs = q.options ? q.options.map((o) => o.value) : q.min !== undefined && q.max !== undefined ? [q.min, q.max] : [];
        return vs.length ? [{ name, vs }] : [];
      });
      // One at a time, and all together. With very many settings the last ones go only together
      for (const { name, vs } of ends.slice(0, MANY)) for (const v of vs) if (v !== start[name]) tries.push({ ...start, [name]: v });
      if (ends.length > 1) for (const k of [0, 1]) tries.push({ ...start, ...Object.fromEntries(ends.map(({ name, vs }) => [name, k ? Math.max(...vs) : Math.min(...vs)])) });
    }
    let at: Float64Array = new Float64Array(this.slots.size * 2);
    let width = doc.view?.width ?? 6;
    let most = Infinity;
    for (let k = 0; k < 4; k++) {
      // The first round only finds about how wide the picture is, so the settings of the start will do
      const shots = (k ? tries : [start]).flatMap((v) => this.shoot(v, v !== start ? FEW : MOMENTS, width, at, small, undefined, v !== start));
      const lines = new Map<Rack, number>();
      let next = at;
      if (!k) {
        this.words = 0;
        let bare = width;
        for (let i = 0; i < 6; i++) bare = this.width(shots, bare, (next = this.places(shots, bare, small, next, false)), small);
        this.words = 1;
        if (shots.some((q) => [...q.leaf.values()].some((l) => isBox(l.body)))) most = bare * WORDY;
        width = Math.min(width, most);
      }
      let wide = width;
      for (let i = 0; i < 8; i++) {
        // After a while the number of lines stays, so that it cannot go to and fro
        next = this.places(shots, wide, small, next, false, lines, i > 3);
        const now = Math.min(most, this.width(shots, wide, next, small));
        const still = Math.abs(now / wide - 1) < 0.005;
        wide = now;
        if (still) break;
      }
      const step = Math.abs(wide / width - 1);
      [at, width] = [next, wide];
      // What is drawn depends on the width only a little
      if (step < 0.15 && (k || tries.length === 1)) break;
    }
    return { at, width };
  }
  /** Draws the scene at some moments, and keeps how far each node reaches. */
  private shoot(values: Values, moments: readonly number[], width: number, at: Float64Array, small: boolean, only?: ReadonlySet<CNode>, quick = false): Shot[] {
    const { s, p } = this;
    const { sim, run } = (this.tools ??= (() => {
      const sim = new Sim(p, 2);
      return { sim, run: new SceneRunner(s, sim, true) };
    })());
    run.only = only;
    for (const n in values) sim.set(n, values[n]);
    const { view = {}, story = [] } = p.doc;
    const modes = new Set([...(view.modes ?? []), view.mode ?? "3d", ...story.flatMap((b) => b.view?.mode ?? [])]);
    const both = !s.twofold ? [0] : [...(modes.has("2d") ? [1] : []), ...(modes.has("3d") || modes.has("iso") ? [0] : [])];
    // Flat and solid parts are about as large, so the ends of the settings are measured in one look
    const looks = quick ? both.slice(0, 1) : both;
    const [page, letter, row] = small ? PHONE : PAGE;
    const shots = (sim.duration ? moments : [0]).map((): Shot => ({ leaf: new Map(), own: new Map(), scale: new Map() }));
    // One look after the other, because parts that stand still are kept only while the look is the same
    for (const flat of looks) shots.forEach((shot, i) => {
      const e = sim.at(sim.duration * (sim.duration ? moments[i] : 0));
      this.write(e, at);
      const back = new Map<CNode | undefined, M4>();
      const full = new Map<CNode | undefined, M4>([[undefined, ident()]]);
      const matrix = (n: CNode | undefined): M4 => {
        let q = full.get(n);
        if (!q) full.set(n, (q = matrixOf(n!, e)));
        return q;
      };
      const into = (n: CNode | undefined): M4 => {
        let q = back.get(n);
        if (!q) back.set(n, (q = n ? invert(matrix(n)) : ident()));
        return q;
      };
      for (const it of run.items({ theme: light, coarse: true, width, small, flat })) {
        const n = headOf(s.byId.get(it.node)!);
        let leaf = shot.leaf.get(n);
        if (!leaf) shot.leaf.set(n, (leaf = { body: [...NONE] as Box, words: [] }));
        const q = into(n.parent);
        const [dx, dy] = this.offset(n, at);
        const { body, words } = leaf;
        if (it.t === "label") {
          if (!(it.alpha > 0.3)) continue;
          const [x, y, z] = it.at;
          const size = it.size ?? 1;
          words.push({
            x: q[0] * x + q[4] * y + q[8] * z + q[12] - dx, y: q[1] * x + q[5] * y + q[9] * z + q[13] - dy,
            w: (plain(it.text, it.values ?? e).length * letter * size + 8) / page, h: (row * size) / page, side: it.side,
          });
        } else each(it, (x, y, z) => grow(body, q[0] * x + q[4] * y + q[8] * z + q[12] - dx, q[1] * x + q[5] * y + q[9] * z + q[13] - dy));
      }
      for (const n of s.nodes) {
        if (headOf(n) !== n) continue;
        const [dx, dy] = this.offset(n, at);
        const m = (own(n.p, e) ?? ident()).slice() as M4;
        m[12] -= dx;
        m[13] -= dy;
        shot.own.set(n, m);
        shot.scale.set(n, Math.hypot(...matrix(n.parent).subarray(0, 3)) || 1);
      }
    });
    return shots;
  }
  private offset(n: CNode, at: Float64Array): readonly [number, number] {
    const i = this.order.get(n.id);
    return i === undefined ? NOWHERE : [at[i], at[i + 1]];
  }

  /** How far a node reaches in the space that it stands in, before it gets its place. */
  private size(n: CNode, shot: Shot, width: number, at: Float64Array, memo: Map<CNode, Size>): Size {
    const had = memo.get(n);
    if (had) return had;
    const out = nothing();
    const leaf = shot.leaf.get(n);
    if (leaf) {
      add(out.body, leaf.body);
      add(out.all, leaf.body);
      const k = (this.words * width) / (shot.scale.get(n) ?? 1);
      for (const q of leaf.words) {
        const [w, h] = [q.w * k, q.h * k];
        const x = q.side === "left" ? q.x - w : q.side === "right" ? q.x : q.x - w / 2;
        const y = q.side === "top" ? q.y + h * 0.3 : q.side === "bottom" ? q.y - h * 1.3 : q.y - h / 2;
        add(out.all, [x, y, x + w, y + h]);
      }
    }
    const kids = this.kids.get(n);
    if (kids) {
      const inner = nothing();
      for (const c of kids) {
        const s = this.size(c, shot, width, at, memo);
        const [dx, dy] = this.offset(c, at);
        add(inner.all, s.all, dx, dy);
        add(inner.body, s.body, dx, dy);
      }
      const m = shot.own.get(n)!;
      add(out.all, through(m, inner.all));
      add(out.body, through(m, inner.body));
    }
    // Something that is only words is as large as its words
    if (!isBox(out.body)) out.body = [...out.all] as Box;
    memo.set(n, out);
    return out;
  }
  private get kids(): Map<CNode, CNode[]> {
    if (!this.under) {
      this.under = new Map();
      for (const n of this.s.nodes) if (n.parent && headOf(n) === n) this.under.set(n.parent, [...(this.under.get(n.parent) ?? []), n]);
    }
    return this.under;
  }
  private under: Map<CNode, CNode[]> | null = null;
  /** The same, seen from the inside of another group, with the place of the node. */
  private seen(n: CNode, from: CNode | undefined, shot: Shot, width: number, at: Float64Array, memo: Map<CNode, Size>): Size {
    const s = this.size(n, shot, width, at, memo);
    const [dx, dy] = this.offset(n, at);
    let all = moved(s.all, dx, dy);
    let body = moved(s.body, dx, dy);
    if (n.parent === from) return { all, body };
    const world = (g: CNode | undefined): M4 => {
      let m = ident();
      for (let q = g; q; q = q.parent) {
        const [x, y] = this.offset(q, at);
        const o = shot.own.get(q)!.slice() as M4;
        o[12] += x;
        o[13] += y;
        m = mul(o, m);
      }
      return m;
    };
    const m = from ? mul(invert(world(from)), world(n.parent)) : world(n.parent);
    all = through(m, all);
    body = through(m, body);
    return { all, body };
  }
  private width(shots: readonly Shot[], width: number, at: Float64Array, small: boolean): number {
    const { doc } = this.p;
    if (doc.view?.width) return doc.view.width;
    const box = [...NONE] as Box;
    for (const shot of shots) {
      const memo = new Map<CNode, Size>();
      for (const n of this.s.nodes) if (!n.parent) {
        const [dx, dy] = this.offset(n, at);
        add(box, this.size(n, shot, width, at, memo).all, dx, dy);
      }
    }
    if (!isBox(box)) return width;
    return Math.max(box[2] - box[0], (box[3] - box[1]) * aspectOf(doc, small)) / 0.95 || width;
  }

  // ---------------------------------------------------------------- placing

  private places(shots: readonly Shot[], width: number, small: boolean, before: Float64Array, run: boolean, lines?: Map<Rack, number>, keep = false): Float64Array {
    const { s, plan } = this;
    const at = before.slice();
    const put = (id: string, x: number, y: number) => {
      const i = this.order.get(id)!;
      if (Number.isFinite(x)) at[i] = x;
      if (Number.isFinite(y)) at[i + 1] = y;
    };
    const e = this.tools!.sim.e;
    const number = (f: unknown, or: number) => {
      const v = f ? (f as Fn)(e) : or;
      return Number.isFinite(v) ? v : or;
    };
    for (const u of plan.units) {
      if (run && this.room(u) !== "run") continue;
      // Places change from unit to unit, so what was measured before does not hold any more
      const memos = shots.map(() => new Map<CNode, Size>());
      const reach = (f: (shot: Shot, memo: Map<CNode, Size>) => Size): Size => {
        const out = nothing();
        shots.forEach((shot, i) => {
          const q = f(shot, memos[i]);
          add(out.all, q.all);
          add(out.body, q.body);
        });
        return out;
      };
      if (u.beside) {
        const { id, sides, align } = u.beside;
        const n = s.byId.get(id)!;
        const { gap, shift } = (n.p.beside ?? {}) as { gap?: Fn; shift?: Fn[] };
        const me = reach((shot, memo) => this.size(n, shot, width, at, memo));
        if (!isBox(me.all)) continue;
        let [x, y] = [0, 0];
        for (const { side, to } of sides) {
          const other = s.byId.get(to)!;
          const it = reach((shot, memo) => this.seen(other, n.parent, shot, width, at, memo));
          if (!isBox(it.all)) continue;
          const [a, b] = stepBeside(me, it, side, number(gap, width * (n.type === "label" ? 0.012 : 0.04)), align, sides.length > 1);
          x = a ?? x;
          y = b ?? y;
        }
        put(id, x + number(shift?.[0], 0), y + number(shift?.[1], 0));
        continue;
      }
      const { rack } = u;
      const group = s.byId.get(rack.group);
      const kids = rack.ids.map((id) => s.byId.get(id)!);
      const sizes = kids.map((n) => reach((shot, memo) => this.size(n, shot, width, at, memo)));
      const there = kids.map((_, i) => i).filter((i) => isBox(sizes[i].all));
      if (!there.length) continue;
      if (rack.kind === "flow") {
        const gap = number(group?.p.gap, width * 0.08);
        const mid = (id: string) => {
          const { all } = sizes[rack.ids.indexOf(id)];
          return isBox(all) ? [(all[0] + all[2]) / 2, (all[1] + all[3]) / 2] : [0, 0];
        };
        const spots = flowPlaces(Object.fromEntries(there.map((i) => [rack.ids[i], kids[i].raw])), rack.links, undefined, {
          unit: gap / 0.8,
          half: (id) => {
            const { all } = sizes[rack.ids.indexOf(id)];
            return [(all[2] - all[0]) / 2, (all[3] - all[1]) / 2];
          },
          port: (id, name) => {
            const n = s.byId.get(id)!;
            const { body } = sizes[rack.ids.indexOf(id)];
            // Lines from one part to the next run straight when their ends are at the same height
            const y = name ? placeOf(n, name, e, n.parent).at[1] - e[this.slots.get(id)! + 1] : (body[1] + body[3]) / 2;
            return y - mid(id)[1];
          },
        });
        for (const [id, q] of Object.entries(spots)) put(id, q.at[0] - mid(id)[0], q.at[1] - mid(id)[1]);
        continue;
      }
      const { at: spots, count } = pack(there.map((i) => sizes[i]), { kind: rack.kind, gap: number(group?.p.gap, width * 0.04), align: rack.align, columns: rack.columns, wrap: rack.wrap, aspect: aspectOf(this.p.doc, small) }, keep ? lines?.get(rack) : undefined);
      lines?.set(rack, count);
      there.forEach((i, k) => put(rack.ids[i], ...spots[k]));
    }
    return at;
  }
}
const NOWHERE = [0, 0] as const;
/**
 * Words keep their size on the page, so room for them makes a picture wider, and in a wider picture they
 * take more room. On a phone that could leave the shapes tiny. So with words a picture is at most this
 * many times as wide as without them, and after that words may touch.
 */
const WORDY = 3;
/** Copies count as one thing: the group that is repeated, or the node itself. */
const headOf = (n: CNode): CNode => n.chain.find((c) => c.loops.length) ?? n;
const moved = (b: Box, x: number, y: number): Box => [b[0] + x, b[1] + y, b[2] + x, b[3] + y];
function through(m: M4, b: Box): Box {
  const out = [...NONE] as Box;
  if (isBox(b)) for (const x of [b[0], b[2]]) for (const y of [b[1], b[3]]) grow(out, m[0] * x + m[4] * y + m[12], m[1] * x + m[5] * y + m[13]);
  return out;
}
const far = (a: Float64Array, b: Float64Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
