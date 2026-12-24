/**
 * A block that runs: time, settings, view, story and edits in one place. Interfaces, articles
 * and agents all use these same methods, so whatever a reader can do, an agent can do.
 */
import { compileBlock, compiled, inLocale, StemError, type Block } from "./block.ts";
import { cameraOf, lerpPose, orbit, poseOf, type Camera, type Pose } from "./camera.ts";
import type { Env, Fn } from "./expr.ts";
import { light, type Theme } from "./look.ts";
import { clamp, ease, mix, type V3 } from "./math.ts";
import { Sim, snapped } from "./model.ts";
import { blend, left } from "./morph.ts";
import { applyPatch, type Patch } from "./patch.ts";
import { framesOf, holds, type Frame } from "./frame.ts";
import { boundsOf, SceneRunner, type Item } from "./scene.ts";
import { plain } from "./text.ts";
import type { Beat, Issue, Mode, StemDoc, View } from "./types.ts";

/** What changes at a click, not at every frame. A new object each time. */
export type Snap = {
  doc: StemDoc;
  /** Goes up when the document changes */
  version: number;
  playing: boolean;
  speed: number;
  /** Where the parameters are, or are on their way to */
  params: Readonly<Record<string, number>>;
  mode: Mode;
  explode: number;
  beat: string | null;
  /** The story moves on by itself */
  touring: boolean;
  focus: readonly string[];
  selected: string | null;
  canUndo: boolean;
};
export type Cite = { id: string; t?: number; params: Record<string, number>; mode?: Mode; sel?: string; beat?: string };
export type Edit = { ok: boolean; issues: Issue[] };
type Tween = { key: string; from: number; ms: number; step: (s: number) => void; done?: () => void };

const now = () => (typeof performance === "undefined" ? 0 : performance.now());
/** How long a setting has to stand still, in milliseconds. */
const REST = 140;

// ------------------------------------------------------------------ one clock for the page

const awake = new Set<Stem>();
let timer = 0;
let before = 0;
function tick(t: number) {
  // A tab that was asleep does not leap ahead
  const dt = Math.min(0.1, (t - before) / 1000);
  before = t;
  for (const s of [...awake]) if (!s.step(dt)) awake.delete(s);
  timer = awake.size ? requestAnimationFrame(tick) : 0;
}
function wake(s: Stem) {
  if (typeof requestAnimationFrame === "undefined") return;
  awake.add(s);
  if (timer) return;
  before = now();
  timer = requestAnimationFrame(tick);
}

export class Stem {
  block!: Block;
  sim!: Sim;
  snap: Snap;
  t = 0;
  theme: Theme = light;
  locale: string;
  /** No motion that the reader did not ask for */
  calm = false;
  pose!: Pose;
  private runner!: SceneRunner;
  private view!: View;
  private goal!: Pose;
  private boom = 0;
  private readonly tweens = new Map<string, Tween>();
  private readonly fades = new Map<string, number>();
  private old: { items: Item[]; s: number } | null = null;
  private stop: number | null = null;
  private readonly history: StemDoc[] = [];
  private readonly changes = new Set<() => void>();
  private readonly frames = new Set<(t: number) => void>();
  private shown = 0;
  private spent = 0;
  private reach = 0;
  /** When a setting last moved, and whether the picture still has to be drawn in full after it */
  private moved = -1e9;
  private hasty = false;
  /** The settings the camera was set up for */
  private seat: Readonly<Record<string, number>> = {};

  constructor(doc: StemDoc, o: { locale?: string; calm?: boolean } = {}) {
    this.locale = o.locale ?? "en";
    this.calm = !!o.calm;
    const mode = doc.view?.mode ?? "3d";
    this.snap = { doc, version: 0, playing: false, speed: 1, params: {}, mode, explode: 0, beat: null, touring: false, focus: [], selected: null, canUndo: false };
    this.load(doc, {});
    this.pose = this.goal = poseOf(this.view, mode, this.frame(mode));
    this.sim.at(0);
  }
  get id(): string {
    return this.block.doc.id;
  }
  get env(): Env {
    return this.sim.e;
  }
  get duration(): number {
    return this.sim.duration;
  }

  // ---------------------------------------------------------------- listening

  subscribe = (f: () => void): (() => void) => {
    this.changes.add(f);
    return () => void this.changes.delete(f);
  };
  /** Calls f whenever something visible moved. */
  onFrame(f: (t: number) => void): () => void {
    this.frames.add(f);
    this.touch();
    return () => void this.frames.delete(f);
  }
  private emit(next: Partial<Snap>) {
    this.snap = { ...this.snap, ...next };
    this.changes.forEach((f) => f());
    this.touch();
  }
  private dirty = true;
  touch() {
    this.dirty = true;
    wake(this);
  }
  /** On screen or not. A block out of sight costs nothing. */
  get visible(): boolean {
    return this.shown > 0;
  }
  show(on: boolean) {
    this.shown += on ? 1 : -1;
    if (on) this.touch();
  }

  // ---------------------------------------------------------------- loading

  private load(doc: StemDoc, values: Readonly<Record<string, number>>): Issue[] {
    const b = compileBlock(doc);
    if (!compiled(b)) throw new StemError(b.issues);
    this.block = b;
    this.sim = new Sim(b.program);
    this.runner = new SceneRunner(b.scene, this.sim);
    this.view = doc.view ?? {};
    this.reach = 0;
    const params: Record<string, number> = {};
    for (const [n, p] of Object.entries(doc.params ?? {})) {
      const v = values[n];
      const fits = v !== undefined && (p.options ? p.options.some((o) => o.value === v) : v >= (p.min ?? -Infinity) && v <= (p.max ?? Infinity));
      params[n] = fits ? v : p.value;
      this.sim.set(n, params[n]);
    }
    this.seat = params;
    this.snap = { ...this.snap, doc, params };
    return b.issues;
  }

  // ---------------------------------------------------------------- time

  /** Somebody has already picked a moment or played it, so it should not start by itself */
  begun = false;
  play(until?: number): void {
    this.begun = true;
    if (!this.duration) return;
    const end = this.duration * (1 - 1e-9);
    if (this.t >= end || (until !== undefined && this.t >= until)) this.seek(0);
    this.stop = until ?? null;
    this.emit({ playing: true });
  }
  pause(): void {
    this.begun = true;
    this.stop = null;
    this.emit({ playing: false, touring: false });
  }
  toggle(): void {
    if (this.snap.playing || this.snap.touring) this.pause();
    else this.play();
  }
  seek(t: number): void {
    this.begun = true;
    this.t = clamp(t, 0, this.duration);
    this.touch();
  }
  setSpeed(speed: number): void {
    this.emit({ speed });
  }

  // ---------------------------------------------------------------- settings

  /** Moves parameters. Unknown names are ignored, values are kept inside their limits. */
  set(values: Record<string, number>, ms = 0): void {
    const params = { ...this.snap.params };
    // Under a hand on a slider the camera waits until the hand rests
    let wait = this.shown > 0 && ms === 0;
    for (const [n, x] of Object.entries(values)) {
      const p = this.block.doc.params?.[n];
      if (!p || !Number.isFinite(x)) continue;
      const v = snapped(p, x);
      params[n] = v;
      const from = this.sim.get(n);
      if (p.options && from !== v) wait = false;
      if (p.options || from === v) {
        this.tweens.delete(`p:${n}`);
        this.sim.set(n, v);
      } else {
        this.tween(`p:${n}`, ms, (s) => {
          this.sim.set(n, s < 1 ? snapped(p, mix(from, v, s)) : v);
          this.moved = now();
          // Kept until the picture has been drawn in full, even if no frame came in between
          if (this.shown) this.hasty = true;
        });
      }
    }
    if (wait) this.emit({ params });
    else
      this.reframe(() => {
        this.seat = params;
        this.emit({ params });
      }, Math.max(ms, 700));
  }
  reset(): void {
    this.stop = null;
    this.set(Object.fromEntries(Object.entries(this.block.doc.params ?? {}).map(([n, p]) => [n, p.value])), 400);
    this.view = this.block.doc.view ?? {};
    this.seek(0);
    this.explode(0);
    this.look(this.view.mode ?? "3d");
    this.emit({ beat: null, touring: false, focus: [], selected: null, speed: 1 });
  }

  // ---------------------------------------------------------------- view

  look(mode: Mode, ms = 900): void {
    // A setting that made no difference from the front may well do so from the side
    this.seat = this.snap.params;
    this.fly(poseOf(this.view, mode, this.frame(mode)), ms);
    this.emit({ mode });
  }
  private frame(mode: Mode = this.snap.mode): Frame {
    return framesOf(this.block, this.snap.explode > 0.5, this.seat)[mode];
  }
  /** Turns the camera by hand, in radians. */
  orbit(dx: number, dy: number): void {
    if (this.snap.mode === "2d") return;
    this.tweens.delete("pose");
    this.pose = this.goal = orbit(this.pose, dx, dy);
    this.touch();
  }
  zoom(k: number): void {
    const full = this.frame().width;
    const w = clamp(this.goal.width * k, full * 0.2, full * 2);
    this.fly({ ...this.goal, width: w }, 160);
  }
  private fly(to: Pose, ms: number): void {
    const from = this.pose;
    // The short way round
    const yaw = to.yaw + Math.round((from.yaw - to.yaw) / (Math.PI * 2)) * Math.PI * 2;
    this.goal = { ...to, yaw };
    this.tween("pose", ms, (s) => (this.pose = lerpPose(from, this.goal, s)));
  }
  explode(k: number, ms = 900): void {
    const from = this.boom;
    const to = clamp(k, 0, 1);
    this.tween("explode", ms, (s) => (this.boom = mix(from, to, s)));
    this.reframe(() => this.emit({ explode: to }), ms);
  }
  /** Steps back or closer when a change needs another picture, but keeps the direction the reader chose. */
  private reframe(change: () => void, ms: number): void {
    const was = this.frame();
    const { seat } = this;
    change();
    const now = this.frame();
    if (now === was) return;
    if (holds(was, now)) return void (this.seat = seat);
    const { center, width, span } = poseOf(this.view, this.snap.mode, now);
    this.fly({ ...this.goal, center, span, width: (width * this.goal.width) / was.width }, ms);
  }
  focus(ids: readonly string[]): void {
    this.emit({ focus: ids.filter((i) => this.block.doc.nodes[i]) });
  }
  select(id: string | null): void {
    if (id !== null && !this.block.doc.nodes[id]) return;
    if (id !== this.snap.selected) this.emit({ selected: id });
  }

  // ---------------------------------------------------------------- story

  get beats(): readonly Beat[] {
    return this.block.doc.story ?? [];
  }
  /** Goes to a beat. What it shows does not depend on how the reader got there. */
  goto(id: string | null, tour = false): void {
    const at = this.beats.findIndex((b) => b.id === id);
    if (at < 0) return this.emit({ beat: null, touring: false, focus: [] });
    const { doc } = this.block;
    const beat = this.beats[at];
    let view: View & Beat["view"] = { ...doc.view };
    const values = Object.fromEntries(Object.entries(doc.params ?? {}).map(([n, p]) => [n, p.value]));
    for (const b of this.beats.slice(0, at + 1)) {
      Object.assign(values, b.set);
      // A closer look belongs to its own beat; a direction or a mode stays
      const { at: _, zoom: __, center: ___, width: ____, ...rest } = view;
      view = { ...rest, center: doc.view?.center, width: doc.view?.width, ...b.view };
    }
    this.view = view;
    const ms = this.snap.beat === null && at === 0 ? 500 : 800;
    this.set(values, ms);
    this.seat = this.snap.params;
    if (beat.at !== undefined) this.seek(beat.at);
    this.explode(beat.explode ?? 0, ms + 200);
    const mode = view.mode ?? "3d";
    const pose = poseOf(view, mode, this.frame(mode));
    if (view.zoom) pose.width = this.frame(mode).width / view.zoom;
    pose.center = (view.at && this.placeOf(view.at)) || pose.center;
    this.fly(pose, ms + 200);
    this.stop = beat.until ?? null;
    this.spent = 0;
    const moves = !!this.duration && (beat.play ?? (beat.until !== undefined || this.snap.playing || tour));
    this.emit({ beat: beat.id, touring: tour, mode, focus: beat.focus ?? [], selected: null, playing: moves && !(this.calm && !tour) });
  }
  /** Plays the whole story, from this beat or from the start. */
  tour(): void {
    const b = this.beats;
    if (!b.length) return this.play();
    const at = b.findIndex((x) => x.id === this.snap.beat);
    this.goto(b[at < 0 || at === b.length - 1 ? 0 : at].id, true);
  }
  next(by = 1): void {
    const at = this.beats.findIndex((x) => x.id === this.snap.beat);
    const to = this.beats[at < 0 ? (by > 0 ? 0 : this.beats.length - 1) : at + by];
    if (to) this.goto(to.id);
  }
  /** How long a beat needs to be read, in seconds. */
  private reading(b: Beat): number {
    const w = this.block.say.find((s) => s.beat === b)?.words ?? {};
    return Math.max(b.hold ?? 0, 1.2 + plain(inLocale(w, this.locale), this.env, this.locale).split(/\s+/).length / 3.1);
  }

  // ---------------------------------------------------------------- edits

  /** Applies a merge patch. If anything is wrong with the result, nothing changes. */
  patch(p: Patch): Edit {
    return this.replace(applyPatch(this.block.doc, p));
  }
  replace(doc: StemDoc): Edit {
    const was = this.block.doc;
    const b = compileBlock(doc);
    if (!compiled(b)) return { ok: false, issues: b.issues };
    this.history.push(was);
    if (this.history.length > 50) this.history.shift();
    this.swap(doc, was);
    return { ok: true, issues: b.issues };
  }
  undo(): boolean {
    const doc = this.history.pop();
    if (!doc) return false;
    this.swap(doc, this.block.doc);
    return true;
  }
  private swap(doc: StemDoc, was: StemDoc) {
    // The model it belongs to is not touched again, so its values can be read as they are
    const items = left(this.items(), this.sim.e);
    const full = this.frame().width;
    // A setting the reader chose stays, unless the edit gives it a new default
    const keep = Object.fromEntries(Object.entries(this.snap.params).filter(([n]) => was.params?.[n]?.value === doc.params?.[n]?.value));
    const live = this.sim.live && new Map(this.block.program.states.map((s, i) => [s.name, this.sim.live![i]]));
    // The camera and the parts that are on their way still have to arrive
    for (const k of this.tweens.keys()) if (k !== "pose" && k !== "explode") this.tweens.delete(k);
    this.load(doc, keep);
    this.t = Math.min(this.t, this.duration);
    this.sim.at(this.t);
    if (live) {
      this.sim.advance(0);
      this.block.program.states.forEach((s, i) => {
        if (s.live && live.has(s.name)) this.sim.live![i] = live.get(s.name)!;
      });
    }
    this.old = { items, s: 0 };
    // Another block altogether has nothing to carry over, so it does not take as long
    const other = doc.id !== was.id;
    this.tween("morph", other ? 380 : 650, (s) => (this.old = s < 1 ? { items, s } : null));
    const has = (id: string | null) => (id !== null && doc.nodes[id] ? id : null);
    const beat = this.beats.some((b) => b.id === this.snap.beat) ? this.snap.beat : null;
    const moved = Math.abs(this.frame().width / full - 1) > 0.06;
    if (moved || JSON.stringify(was.view) !== JSON.stringify(doc.view)) this.look(was.view?.mode === doc.view?.mode ? this.snap.mode : (doc.view?.mode ?? this.snap.mode), other ? 500 : 900);
    this.emit({ version: this.snap.version + 1, canUndo: this.history.length > 0, selected: has(this.snap.selected), beat, focus: this.snap.focus.filter((f) => doc.nodes[f]), playing: this.snap.playing && this.duration > 0 });
  }

  // ---------------------------------------------------------------- moments

  /** This moment, as a link an answer or an article can point at. */
  cite(): string {
    const { params, mode, selected, beat } = this.snap;
    const q = new URLSearchParams();
    if (this.duration) q.set("t", String(+this.t.toFixed(3)));
    for (const [n, p] of Object.entries(this.block.doc.params ?? {})) if (params[n] !== p.value) q.set(n, String(+params[n].toPrecision(6)));
    if (mode !== (this.block.doc.view?.mode ?? "3d")) q.set("view", mode);
    if (selected) q.set("sel", selected);
    if (beat) q.set("beat", beat);
    const s = q.toString();
    return `stem:${this.id}${s ? `?${s}` : ""}`;
  }
  /** Goes to a cited moment. */
  go(cite: string | Cite): boolean {
    const c = typeof cite === "string" ? parseCite(cite) : cite;
    if (!c || c.id !== this.id) return false;
    if (c.beat) this.goto(c.beat);
    if (Object.keys(c.params).length) this.set({ ...(c.beat ? {} : Object.fromEntries(Object.entries(this.block.doc.params ?? {}).map(([n, p]) => [n, p.value]))), ...c.params }, 500);
    if (c.mode) this.look(c.mode);
    if (c.t !== undefined) {
      this.pause();
      this.seek(c.t);
    }
    if (c.sel !== undefined) this.select(c.sel);
    return true;
  }

  // ---------------------------------------------------------------- frames

  private tween(key: string, ms: number, step: (s: number) => void) {
    // Nothing on screen, or no motion wanted: arrive at once
    if (ms <= 0 || this.calm || !this.shown) {
      this.tweens.delete(key);
      step(1);
    } else this.tweens.set(key, { key, from: 0, ms, step });
    this.touch();
  }
  /** Moves on by dt seconds. Returns false when there is nothing left to move. */
  step(dt: number): boolean {
    if (!this.shown && !this.frames.size) return false;
    let busy = false;
    const seen = this.shown > 0;
    for (const w of [...this.tweens.values()]) {
      w.from = Math.min(1, w.from + (dt * 1000) / w.ms);
      w.step(ease(w.from));
      if (w.from >= 1) this.tweens.delete(w.key);
      busy = true;
    }
    const { playing, touring, speed } = this.snap;
    const { time } = this.block.doc;
    if (playing && time && seen) {
      const d = dt * (time.rate ?? 1) * speed;
      this.sim.at(this.t);
      this.sim.advance(d);
      this.t += d;
      const end = this.stop ?? this.duration;
      if (this.t >= end) {
        if (this.stop === null && time.loop !== false && !touring) this.t %= this.duration;
        else {
          this.t = end;
          this.stop = null;
          this.emit({ playing: false });
        }
      }
      busy = true;
    }
    if (touring && seen) {
      this.spent += dt;
      const at = this.beats.findIndex((b) => b.id === this.snap.beat);
      const b = this.beats[at];
      if (b && this.spent > this.reading(b) && (!this.snap.playing || this.stop === null)) {
        if (at + 1 < this.beats.length) this.goto(this.beats[at + 1].id, true);
        else this.emit({ touring: false });
      }
      busy = true;
    }
    if (this.settle(dt)) busy = true;
    // While a setting moves the picture is a little rougher. It is drawn in full once it rests
    if (this.hasty && now() - this.moved < REST) busy = true;
    else if (this.hasty) {
      this.hasty = false;
      busy = true;
      this.reframe(() => (this.seat = this.snap.params), 700);
    }
    if (busy || this.dirty) {
      this.dirty = false;
      this.sim.at(this.t);
      this.frames.forEach((f) => f(this.t));
    }
    return busy;
  }
  private settle(dt: number): boolean {
    const { focus } = this.snap;
    const on = new Set(focus);
    let busy = false;
    for (const n of this.block.scene.nodes) {
      const to = !on.size || n.chain.some((c) => on.has(c.id)) ? 1 : 0.13;
      const v = this.fades.get(n.id) ?? 1;
      if (v === to) continue;
      const k = this.calm ? 1 : 1 - Math.exp(-dt * 9);
      const w = Math.abs(to - v) < 0.01 ? to : v + (to - v) * k;
      this.fades.set(n.id, w);
      busy = true;
    }
    return busy;
  }
  fade = (node: string): number => this.fades.get(node) ?? 1;
  mark = (node: string): boolean => node === this.snap.selected;

  /** What to draw now. */
  items(coarse = false): Item[] {
    const items = this.runner.items({ theme: this.theme, explode: this.boom, coarse, draft: this.hasty, locale: this.locale, width: this.frame().width });
    return this.old ? blend(this.old.items, items, this.old.s) : items;
  }
  /** The shape of the picture the author had in mind. */
  get aspect(): number {
    return this.block.doc.view?.aspect ?? 1.6;
  }
  /** Shows all that the author framed, whatever the shape of the picture. In a tall one the empty sides go. */
  camera(aspect = this.aspect): Camera {
    if (!this.reach) this.reach = Math.max(boundsOf(this.items()).r * 3, this.frame().width * 1.5);
    const fit = Math.max(aspect / this.aspect, Math.min(1, (this.pose.span ?? 1) + 0.06));
    return cameraOf({ ...this.pose, width: this.pose.width * fit }, aspect, this.reach * (1 + this.boom));
  }
  /** Nodes a reader can move by hand, and where to take hold of them. */
  handles(): { node: string; param: string; at: V3 }[] {
    return this.block.scene.nodes.flatMap((n) => {
      const d = n.p.drag as { param: string; handle?: Fn[] } | undefined;
      const at = d && this.runner.placeOf(n.id, d.handle);
      return d && at ? [{ node: n.id, param: d.param, at }] : [];
    });
  }
  placeOf(node: string): V3 | null {
    return this.runner.placeOf(node);
  }
  /** A parameter that sets how a run begins. */
  shapesStart(param: string): boolean {
    const s = this.block.program.params.find((q) => q.name === param);
    return !!s && this.block.program.starts.has(s.slot);
  }
}

const VIEWS = new Set(["2d", "iso", "3d"]);
export function parseCite(s: string): Cite | null {
  const m = /^stem:([A-Za-z0-9_-]+)(?:\?(.*))?$/.exec(s.trim());
  if (!m) return null;
  const out: Cite = { id: m[1], params: {} };
  for (const [k, v] of new URLSearchParams(m[2] ?? "")) {
    if (k === "sel") out.sel = v;
    else if (k === "beat") out.beat = v;
    else if (k === "view") {
      if (VIEWS.has(v)) out.mode = v as Mode;
    } else if (v !== "" && Number.isFinite(+v)) {
      if (k === "t") out.t = +v;
      else out.params[k] = +v;
    }
  }
  return out;
}
