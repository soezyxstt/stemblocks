/**
 * What a reader would notice. The checker asks two things here: does play change the scene, and does
 * each control change anything? Both stop at the first difference, so a good block costs a few drawings.
 */
import { inLocale, type Block } from "./block.ts";
import { cameraOf, poseOf, project, type Camera } from "./camera.ts";
import { copyEnv, type Env } from "./expr.ts";
import { framesOf } from "./frame.ts";
import { aspectOf } from "./layout.ts";
import { light } from "./look.ts";
import { within } from "./loupe.ts";
import { Sim, snapped } from "./model.ts";
import { markerOf, samplePlot } from "./plot.ts";
import { SceneRunner, type Item } from "./scene.ts";
import type { Shown } from "./story.ts";
import { fmt, plain } from "./text.ts";
import type { Issue, Mode } from "./types.ts";

type Settings = Record<string, number>;
/** Numbers in steps that an eye can just tell apart, with the names of what they belong to. */
type Sight = { names: string[]; n: number[] };

/** Steps for one width of the picture: a step is about one and a half pixels */
const PLACE = 500;
/** Steps from black to white */
const COLOUR = 50;
/** Moments of a run. They keep no beat, or a wheel would be seen after whole turns only */
const MOMENTS = [0, 0.37, 0.071, 0.19, 0.533, 0.717, 0.893, 1];

export const same = (a: Sight, b: Sight): boolean =>
  a.n.length === b.n.length && a.names.length === b.names.length && a.names.every((s, i) => s === b.names[i]) && a.n.every((v, i) => v === b.n[i] || Math.abs(v - b.n[i]) < 1 || (v !== v && b.n[i] !== b.n[i]));

/** The scene as numbers. They are copied, because the next drawing may use the same buffers. */
export function sight(items: readonly Item[], cam: Camera, e: Env, words: boolean): Sight {
  const names: string[] = [];
  const n: number[] = [];
  const at = (x: number, y: number, z: number) => {
    const [u, v] = project(cam, x, y, z);
    n.push(u * PLACE, (v * PLACE) / cam.aspect);
  };
  const tint = (c: ArrayLike<number>, i: number, size: number) => {
    for (let k = 0; k < size; k++) n.push(c[i + k] * COLOUR);
  };
  for (const it of items) {
    if (it.t === "label") {
      if (!words || it.alpha < 0.02) continue;
      names.push(it.node, plain(it.text, it.values ?? e));
      at(...it.at);
      n.push(it.alpha * COLOUR);
    } else if (it.t === "loupe") {
      if (it.alpha < 0.02) continue;
      names.push(it.node);
      at(...it.on);
      at(...it.at);
      n.push(it.alpha * COLOUR);
      // The round picture is a part of the whole one, and its steps are smaller
      const own = sight(it.items, within(cam), e, false);
      names.push(...own.names);
      for (const v of own.n) n.push((v * it.size * 2) / cam.width);
    } else if (it.t === "line") {
      if (it.c[3] < 0.02) continue;
      names.push(it.node, String(it.dash));
      const all = it.p.length / 3;
      for (let k = 0, step = Math.max(1, all / 200); k < all; k += step) at(...triple(it.p, Math.floor(k)));
      if (all) at(...triple(it.p, all - 1));
      if (it.col) for (let k = 0, step = Math.max(1, it.col.length / 200); k < it.col.length; k += step) n.push(it.col[Math.floor(k)] * COLOUR);
      tint(it.c, 0, 4);
      n.push(it.width);
    } else {
      const { geo, m } = it;
      const corners = geo.c.length / 3;
      // A shape can change in itself, as a surface does. Of many copies the place and the size are enough
      const few = Math.max(8, Math.floor(160 / Math.max(1, it.n)));
      for (let k = 0; k < it.n; k++) {
        if (it.c[k * 4 + 3] < 0.02) continue;
        names.push(it.node);
        const o = k * 16;
        const put = (x: number, y: number, z: number) => at(m[o] * x + m[o + 4] * y + m[o + 8] * z + m[o + 12], m[o + 1] * x + m[o + 5] * y + m[o + 9] * z + m[o + 13], m[o + 2] * x + m[o + 6] * y + m[o + 10] * z + m[o + 14]);
        put(0, 0, 0);
        // Nobody sees a plain ball turn
        if (geo.round === "sphere") for (let r = 0; r < 3; r++) n.push(((Math.hypot(m[o], m[o + 1], m[o + 2]) * geo.r) / cam.width) * PLACE);
        else for (let j = 0, step = Math.max(1, corners / few); j < corners; j += step) put(...triple(geo.c, Math.floor(j)));
        tint(it.c, k * 4, 4);
      }
      if (geo.col) for (let j = 0, step = Math.max(1, geo.col.length / 300); j < geo.col.length; j += step) n.push(geo.col[Math.floor(j)] * COLOUR);
      if (it.cut) for (const plane of [it.cut.a, it.cut.b]) if (plane) n.push(...Array.from(plane as ArrayLike<number>, (v) => v * 100));
    }
  }
  return { names, n };
}
const triple = (p: ArrayLike<number>, i: number): [number, number, number] => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];

/** One model with one scene, which can be put to any setting and moment. */
class Eye {
  readonly sim: Sim;
  private readonly run: SceneRunner;
  private readonly cams = new Map<Mode, { cam: Camera; width: number }>();
  private readonly b: Block;
  constructor(b: Block) {
    this.b = b;
    this.sim = new Sim(b.program);
    this.run = new SceneRunner(b.scene, this.sim);
  }
  *put(s: Settings): Generator<void, void> {
    for (const n in s) this.sim.set(n, s[n]);
    yield* this.sim.prepare();
  }
  scene(mode: Mode, words: boolean): Sight {
    let c = this.cams.get(mode);
    if (!c) {
      const frame = framesOf(this.b)[mode];
      this.cams.set(mode, (c = { cam: cameraOf(poseOf(this.b.doc.view, mode, frame), aspectOf(this.b.doc, false)), width: frame.width }));
    }
    return sight(this.run.items({ theme: light, coarse: true, width: c.width, flat: +(mode === "2d") }), c.cam, this.sim.e, words);
  }
  /** Everything that is written beside the scene, at this moment. */
  words(show: Shown, beat: number): string {
    const { b, sim: { e } } = this;
    const say = b.say[beat];
    return JSON.stringify([
      say ? plain(inLocale(say.words, "en"), e) : plain(inLocale(b.about, "en"), e),
      b.readouts.filter((r) => show.readouts.includes(r.id)).map((r) => fmt(r.f(e), r.digits)),
      b.legend.filter((r) => r.on(e, b.doc.view?.mode === "2d")).map((r) => fmt(r.f(e), r.digits)),
      b.equations.filter((q) => show.equations.includes(q.id)).map((q) => plain(inLocale(q.words, "en"), e)),
    ]);
  }
  /** The curves and the marker of each chart. */
  charts(show: Shown): { id: string; n: number[] }[] {
    const { b, sim } = this;
    return b.plots.filter((c) => show.plots.includes(c.id)).map((c) => {
      const q = samplePlot(c, sim, copyEnv(sim.e), 48);
      const now = markerOf(c, sim, copyEnv(sim.e));
      return { id: c.id, n: [...q.x, ...q.y, ...(q.y2 ?? []), ...q.xss.flatMap((v) => [...v]), ...q.ys.flatMap((v) => [...v]), ...(now ? [now.x, ...now.y] : []), ...q.points.flatMap((p) => [p.x, p.y])] };
    });
  }
}
const sameCharts = (a: ReturnType<Eye["charts"]>, b: ReturnType<Eye["charts"]>): boolean =>
  a.every((c, i) => {
    const d = b[i];
    const size = c.n.reduce((m, v) => (Number.isFinite(v) ? Math.max(m, Math.abs(v)) : m), 0);
    return c.n.length === d.n.length && c.n.every((v, k) => v === d.n[k] || Math.abs(v - d.n[k]) <= Math.min(size, Math.max(Math.abs(v), Math.abs(d.n[k]), size * 1e-3)) * 2e-3 || (v !== v && d.n[k] !== d.n[k]));
  });

/** Warns about a run in which nothing moves, and about controls that do nothing. `others` are more settings to try a control with. */
export function* unseen(b: Block, others: readonly Settings[], out: Issue[]): Generator<void, void> {
  const { doc } = b;
  if (!b.scene.nodes.length) return;
  const modes = [...new Set([doc.view?.mode ?? "3d", ...(doc.view?.modes ?? [])])] as Mode[];
  const base: Settings = Object.fromEntries(Object.entries(doc.params ?? {}).map(([n, p]) => [n, p.value]));
  const eye = new Eye(b);

  if (doc.time) {
    yield* eye.put(base);
    const T = eye.sim.duration;
    let moves = !(T > 0);
    for (const mode of modes) {
      let first: Sight | undefined;
      for (const q of MOMENTS) {
        if (moves) break;
        yield;
        eye.sim.at(q * T);
        const now = eye.scene(mode, false);
        moves = !!first && !same(first, now);
        first ??= now;
      }
    }
    if (!moves) out.push({ level: "warning", path: "time", message: "Play changes nothing you can see: the scene looks the same at every moment that was tried", hint: "Let a part of the scene follow `t` or a state, so that it moves by itself. If nothing happens in time, leave `time` out" });
  }

  // Where a control stands: beside the opening scene, and in the beats that show it
  const free = Object.entries(doc.params ?? {}).flatMap(([n, p]) => (p.hidden ? [] : [n]));
  const all: Shown = { params: free, plots: b.plots.map((c) => c.id), equations: b.equations.map((q) => q.id), readouts: b.readouts.map((r) => r.id) };
  const told = { ...base };
  const places: { s: Settings; show: Shown; beat: number; times: number[] }[] = [{ s: base, show: all, beat: -1, times: [] }];
  b.say.forEach(({ beat, show }, i) => places.push({ s: { ...Object.assign(told, beat.set) }, show, beat: i, times: [beat.until, beat.at].filter((t) => t !== undefined) }));
  const twin = new Eye(b);
  for (const [name, p] of Object.entries(doc.params ?? {})) {
    if (!p.options && (p.min === undefined || p.max === undefined)) continue;
    const at = places.filter((c) => c.show.params.includes(name));
    if (!at.length) continue;
    const values = p.options ? p.options.map((o) => o.value) : [p.max!, p.min!, snapped(p, (p.min! + p.max!) / 2)];
    // Some controls matter only next to another setting. They are tried last, and only while nothing was seen
    const more = others.map((s) => ({ s, show: all, beat: -1, times: [] }));
    let seen = false;
    for (const c of [...at, ...more]) {
      const from = c.s[name];
      for (const v of new Set(values)) {
        if (seen || v === from) continue;
        yield* eye.put(c.s);
        yield* twin.put({ ...c.s, [name]: v });
        const [T, U] = [eye.sim.duration, twin.sim.duration];
        const times = T > 0 && U > 0 ? [...c.times.map((t) => [Math.min(t, T), Math.min(t, U)]), ...MOMENTS.map((q) => [q * T, q * U])] : [[0, 0]];
        for (const [t, u] of times) {
          if (seen) break;
          yield;
          eye.sim.at(t);
          twin.sim.at(u);
          seen = modes.some((m) => !same(eye.scene(m, true), twin.scene(m, true))) || eye.words(c.show, c.beat) !== twin.words(c.show, c.beat);
        }
        // Charts show the whole run at once, so a few moments are enough
        for (const [t, u] of times.slice(0, 3)) {
          if (seen || !c.show.plots.length) break;
          yield;
          eye.sim.at(t);
          twin.sim.at(u);
          seen = !sameCharts(eye.charts(c.show), twin.charts(c.show));
        }
      }
      if (seen) break;
    }
    if (!seen) out.push({ level: "warning", path: `params.${name}`, message: "This control changes nothing you can see: the scene, the charts and the texts stay the same over its whole range", hint: "Use it in a formula of something that is drawn, or give it `hidden: true`, or take it out" });
  }
}
