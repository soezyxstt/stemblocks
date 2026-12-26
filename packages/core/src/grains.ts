/**
 * Sand and soil as grains. The physics is in granular.ts. Here the fields of a node become a run, runs are
 * kept so that a reader can go to any moment, and the grains, the forces between them and the water are drawn.
 */
import { copyEnv, compile as compileExpr, ExprError, LIMIT, rand, Scope, type Compiled, type Env, type Fn } from "./expr.ts";
import { expr, f, list, obj, one, req, SHADE, TONES } from "./form.ts";
import * as G from "./geo.ts";
import { areaOf, Grains, MOST, pressure, scaleOf, sizeFor, SOLID, WORK, type Frame, type Setup, type Walls, type Water } from "./granular.ts";
import { colorAt, onDark, painted, rgb, type MapName, type RGB, type Tone } from "./look.ts";
import { clamp, type M4, type V3 } from "./math.ts";
import type { Program } from "./model.ts";
import type { StemDoc } from "./types.ts";
import type { CNode, Draw, Props, Vocab, Work } from "./vocab.ts";

const num = (g: Fn | undefined, e: Env, d: number) => {
  const v = g ? g(e) : d;
  return Number.isFinite(v) ? v : d;
};

// ------------------------------------------------------------------ what formulas can read

/** The moment that is kept last before t. */
const frameAt = (g: Grains, t: number): Frame | undefined => g.frames[clamp(Math.floor(t / g.every + 1e-6), 0, Math.max(0, g.frames.length - 1))];
type Read = { args: string[]; f: (g: Grains, q: Frame, a: number, b: number) => number };
const of = (k: "moved" | "kinetic" | "total" | "contacts" | "slip" | "broken" | "angle" | "live"): Read => ({ args: ["t"], f: (_, q) => q[k] });
const grain = (c: number): Read => ({ args: ["i", "t"], f: (_, q, i) => q.at[3 * Math.round(i) + c] ?? NaN });
const wall = (c: number): Read => ({ args: ["k", "t"], f: (_, q, k) => q.walls[2 * Math.round(k) + c] ?? NaN });
const mean = (q: Frame, value: (i: number) => number, on: (i: number) => boolean = () => true) => {
  let [n, s] = [0, 0];
  for (let i = 0; i < q.live; i++) {
    const v = on(i) ? value(i) : NaN;
    if (v !== v) continue;
    n++;
    s += v;
  }
  return n ? s / n : 0;
};
const shiftOf = (g: Grains, q: Frame, i: number) => (i < g.filled ? Math.hypot(q.at[3 * i] - g.frames[0].at[3 * i], q.at[3 * i + 1] - g.frames[0].at[3 * i + 1]) : 0);
/** After the name of the node. The last argument is always the time, except in `size` */
export const READS: Record<string, Read> = {
  count: of("live"), moved: of("moved"), contacts: of("contacts"), broken: of("broken"), slip: of("slip"), angle: of("angle"),
  energy: of("kinetic"), total: of("total"), force: { args: ["t"], f: (_, q) => q.mean },
  speed: { args: ["t"], f: (_, q) => mean(q, (i) => q.speed[i]) },
  shift: { args: ["t"], f: (g, q) => mean(q, (i) => shiftOf(g, q, i), (i) => shiftOf(g, q, i) > g.s.size) },
  weight: { args: ["t"], f: (g, q) => mean(q, (i) => (q.at[3 * i] === q.at[3 * i] ? g.s.density * Math.PI * g.r[i] ** 2 * g.s.gravity : 0)) * q.live },
  peak: { args: ["t"], f: (g, q) => { let y = -Infinity; for (let i = 0; i < q.live; i++) if (q.at[3 * i + 1] + g.r[i] > y) y = q.at[3 * i + 1] + g.r[i]; return y; } },
  size: { args: ["t"], f: (g) => g.s.size },
  x: grain(0), y: grain(1), wall_x: wall(0), wall_y: wall(1),
};

// ------------------------------------------------------------------ from a node to a run

export type Sand = Work & { deps: Set<number>; trace: (e: Env) => Grains; link: (p: Program) => string | undefined; slow: NonNullable<Work["slow"]> };
/** How finely a curve of the document is read */
const FINE = 400;
/** Bytes of frames that are kept for one node. The run of now always stays */
const ROOM = 24e6;

function sands(doc: StemDoc, scope: Scope, _: unknown, error: (path: string, message: string) => void): Map<string, Work> {
  const out = new Map<string, Work>();
  for (const [id, n] of Object.entries(doc.nodes)) {
    if (n.type !== "grains") continue;
    const path = `nodes.${id}`;
    if (out.size >= 3) {
      error(path, "At most 3 nodes of grains in one document, because each is solved for itself");
      break;
    }
    const raw = n as Props;
    const inner = new Scope(scope);
    const [sx, sy] = [inner.add("x"), inner.add("y")];
    const deps = new Set<number>();
    // The scene compiles the same fields and says what is wrong with them
    const read = (x: unknown): Fn | undefined => {
      if (x === undefined) return undefined;
      let c: Compiled;
      try {
        c = compileExpr(x as string, inner);
      } catch {
        return () => NaN;
      }
      c.deps.forEach((d) => d !== sx && d !== sy && deps.add(d));
      return c.f;
    };
    const pair = (x: unknown) => (Array.isArray(x) ? x.slice(0, 2).map(read) : undefined);
    const P = raw.pour as Props | undefined;
    const still = {
      count: read(raw.count), size: read(raw.size), spread: read(raw.spread), seed: read(raw.seed), density: read(raw.density), gravity: read(raw.gravity), friction: read(raw.friction),
      wallFriction: read(raw.wallFriction), roll: read(raw.roll), cohesion: read(raw.cohesion), bounce: read(raw.bounce), drag: read(raw.drag), stiff: read(raw.stiff), waterDensity: read(raw.waterDensity),
      until: read(raw.until ?? doc.time?.duration ?? 0.01), px: read(P?.at?.[0]), py: read(P?.at?.[1]), rate: read(P?.rate), pours: read(P?.count), speed: read(P?.speed), wide: read(P?.width),
      a: pair(raw.fill)?.[0], b: pair(raw.fill)?.[1], fa: pair(raw.floor)?.[0], fb: pair(raw.floor)?.[1],
    };
    const [top, ground, water, pore, shake] = [read(raw.top), read(raw.ground ?? 0)!, read(raw.water), read(raw.pressure), read(raw.shake)];
    const lines = (Array.isArray(raw.walls) ? raw.walls : []).map((w: unknown) => (Array.isArray(w) ? w.map((q) => pair(q) ?? []) : []));
    if (!doc.time && P) error(path, "Poured grains need time. Add `time` to the document");
    if ((raw.fill === undefined) !== (raw.top === undefined)) error(path, "`fill` and `top` go together: from which x to which x the grains lie at first, and how high");
    if (raw.fill === undefined && !P) error(path, 'Has no grains. Give `fill` and `top` for grains that lie there from the start, or `pour`, such as { "at": [0, 2], "rate": 40 }');
    if (P && raw.size === undefined && raw.fill === undefined) error(path, "Poured grains need a `size`, their mean diameter");
    if (water && pore) error(path, "`water` and `pressure` say the same thing. Give one of them");

    // Once the whole document is compiled: what the inputs rest on
    const inputs = [...deps];
    let settings = inputs;
    let follow: Program["vars"] = [];
    let clock = -1;
    const link = (p: Program): string | undefined => {
      clock = p.t;
      const bySlot = new Map(p.vars.map((v) => [v.slot, v]));
      const states = new Set(p.states.map((s) => s.slot));
      const [seen, moving, keys] = [new Set<number>(), new Set<number>(), new Set<number>()];
      let wrong: string | undefined;
      const slow = new Set([...p.runs.values()].flatMap((r) => (r.slow ? [r.slow.slot] : [])));
      const go = (s: number) => {
        if (seen.has(s) || s === p.t) return;
        seen.add(s);
        if (states.has(s)) wrong = "Grains cannot follow a state, because they are solved for themselves. Use t, parameters and formulas of them";
        if (slow.has(s)) wrong = "Grains cannot follow what grains do";
        const v = bySlot.get(s);
        if (v?.moves) {
          moving.add(s);
          v.deps.forEach(go);
        } else keys.add(s);
      };
      inputs.forEach(go);
      settings = [...keys];
      follow = p.vars.filter((v) => moving.has(v.slot));
      const own = slow.has(slot) && [...p.states.flatMap((s) => [...s.deps]), ...p.starts, ...[...p.rateVars, ...p.setVars].flatMap((v) => [...v.deps])].includes(slot);
      if (own) wrong ??= "A state cannot read the grains, because both are solved ahead of time";
      if (typeof doc.time?.duration === "string" && doc.time.duration.includes(`${name}_`)) wrong ??= "The length of the run cannot read the grains";
      return wrong;
    };

    const setup = (own: Env, trouble: (m: string) => void): Setup => {
      const v = (k: keyof typeof still, d: number) => num(still[k], own, d);
      const until = Math.max(1e-9, v("until", 1));
      const curve = (g: Fn | undefined, a: number, b: number) => {
        const ys = Float64Array.from({ length: FINE + 1 }, (_, i) => {
          own[sx] = a + ((b - a) * i) / FINE;
          return num(g, own, 0);
        });
        return (x: number) => {
          const q = clamp(((x - a) / (b - a)) * FINE, 0, FINE - 1e-9);
          const i = Math.floor(q);
          return ys[i] + (ys[i + 1] - ys[i]) * (q - i);
        };
      };
      const fill: [number, number] | null = still.a && still.b && top ? [v("a", 0), v("b", 1)] : null;
      const at: [number, number] = [v("px", 0), v("py", 1)];
      const flat = fill && fill[1] > fill[0] ? areaOf(fill, (x) => ((own[sx] = x), num(top, own, 0)), (x) => ((own[sx] = x), num(ground, own, 0))) : { area: 0, high: 0, low: 0 };
      const high = Math.max(flat.high - flat.low || 0, P ? at[1] : 0);
      // As far as a pile may reach
      const reach = 1.1 * high;
      const sides = String(raw.sides ?? "none");
      const [left, right] = [sides === "left" || sides === "both", sides === "right" || sides === "both"];
      const from = v("fa", fill ? fill[0] - (left ? 0 : reach) : at[0] - reach);
      const to = v("fb", fill ? fill[1] + (right ? 0 : reach) : at[0] + reach);
      const count = clamp(Math.round(v("count", still.size && fill ? (flat.area * SOLID) / (Math.PI * v("size", 1) ** 2 / 4) : 300)), 0, MOST);
      const size = Math.max(1e-9, v("size", fill ? sizeFor(flat.area, count) : at[1] / 15));
      const [groundAt, topAt] = [curve(ground, Math.min(from, fill?.[0] ?? from), Math.max(to, fill?.[1] ?? to)), curve(top, fill?.[0] ?? 0, fill?.[1] ?? 1)];
      const floor: number[] = [];
      if (to > from) {
        // Only corners are kept, so a flat floor is one piece
        const N = 96;
        for (let i = 0; i <= N; i++) {
          const x = from + ((to - from) * i) / N;
          const y = groundAt(x);
          const m = floor.length;
          if (m >= 4 && Math.abs((y - floor[m - 3]) * (floor[m - 2] - floor[m - 4]) - (floor[m - 1] - floor[m - 3]) * (x - floor[m - 4])) < 1e-9 * (to - from) * (1 + high)) floor.splice(m - 2, 2);
          floor.push(x, y);
        }
      }
      const lid = flat.high + Math.max(high * 0.25, 3 * size);
      const fixed: Walls = [Float64Array.from(floor)];
      if (fill && left) fixed.push(Float64Array.of(fill[0], groundAt(fill[0]), fill[0], lid));
      if (fill && right) fixed.push(Float64Array.of(fill[1], groundAt(fill[1]), fill[1], lid));
      const moment = <T>(t: number, work: () => T, last: T): T => {
        if (clock >= 0) own[clock] = t;
        try {
          for (const q of follow) own[q.slot] = q.f(own);
          return work();
        } catch (x) {
          if (!(x instanceof ExprError)) throw x;
          trouble(x.message);
          return last;
        }
      };
      let was: Walls = fixed;
      const walls = (t: number) => (was = lines.length ? moment(t, () => [...fixed, ...lines.map((w) => Float64Array.from(w.flatMap((q) => [num(q[0], own, 0), num(q[1], own, 0)])))], was) : fixed);
      const density = Math.max(1e-9, v("density", 2650));
      const [wx, wide] = [Math.min(from, fill?.[0] ?? from), Math.max(to, fill?.[1] ?? to)];
      const W = 97;
      const dx = (wide - wx) / (W - 1);
      const K = 25;
      const [y0, dy] = [flat.low, Math.max(high, size) / (K - 1)];
      let wet: Water = { x0: wx, dx, y0, dy, nx: W, level: new Float64Array(W).fill(-1e30) };
      const level = water && ((t: number): Water => (wet = moment<Water>(t, () => ({ x0: wx, dx, y0, dy, nx: W, level: Float64Array.from({ length: W }, (_, i) => ((own[sx] = wx + i * dx), clamp(num(water, own, -1e30), -1e30, 1e30))) }), wet)));
      const gx = (wide - wx) / (K - 1);
      const grid = pore && ((t: number): Water => (wet = moment<Water>(t, () => ({ x0: wx, dx: gx, y0, dy, nx: K, u: Float64Array.from({ length: K * K }, (_, i) => (([own[sx], own[sy]] = [wx + (i % K) * gx, y0 + Math.floor(i / K) * dy]), num(pore, own, 0))) }), wet)));
      const rate = Math.max(1e-9, v("rate", 30));
      const gravity = Math.max(1e-9, v("gravity", 9.80665));
      const s: Setup = {
        size, spread: clamp(v("spread", 0.2), 0, 0.6), count, seed: v("seed", 1), fill: flat.area > 0 ? fill : null, top: topAt, ground: groundAt,
        pour: P ? { at, rate, count: clamp(Math.round(v("pours", Math.min(MOST, rate * until))), 0, MOST), speed: Math.max(0, v("speed", Math.sqrt(gravity * size))), width: Math.max(0, v("wide", 4 * size)) } : null,
        density, gravity, friction: Math.max(0, v("friction", 0.5)), wallFriction: Math.max(0, v("wallFriction", v("friction", 0.5))), roll: Math.max(0, v("roll", 0.3)), cohesion: Math.max(0, v("cohesion", 0)),
        bounce: clamp(v("bounce", 0.3), 0, 1), drag: Math.max(0, v("drag", 0)), stiff: clamp(v("stiff", 300), 20, 1e5), waterDensity: v("waterDensity", density < 100 ? 1 : 1000),
        until, frames: clamp(Math.ceil((until / (doc.time?.rate ?? 1)) * 40), 24, 480), fine: 1, walls, water: level ?? grid ?? null,
        shake: shake ? (t) => moment(t, () => num(shake, own, 0), 0) : null,
      };
      return s;
    };

    /** Too many grains, in words */
    const size = (e: Env, s: Setup): string | undefined => {
      const d = num(still.size, e, 0);
      const fits = s.fill && d > 0 && !still.count ? (areaOf(s.fill, s.top, s.ground).area * SOLID * 4) / (Math.PI * d * d) : 0;
      const count = Math.max(fits, s.fill ? num(still.count, e, s.count) : 0) + (P ? num(still.pours, e, s.pour!.count) : 0);
      return count > MOST ? `Has about ${Math.round(count)} grains, and it takes ${MOST}. Use a larger \`size\` or a smaller \`count\`` : undefined;
    };
    const said = new WeakMap<Grains, string>();
    const worth = (s: Setup) => (s.count * +!!s.fill + (s.pour?.count ?? 0)) * scaleOf(s).steps;
    let runs: { key: number[]; bed: string; run: Grains }[] = [];
    let open = false;
    const trace = (e: Env): Grains => {
      const at = runs.findIndex((r) => r.key.every((x, i) => Object.is(x, e[settings[i]])));
      if (at > 0) runs.unshift(...runs.splice(at, 1));
      if (at < 0) {
        // What the inputs read may lead back to here
        if (open) throw new ExprError(`${id} cannot follow itself`, 0);
        open = true;
        try {
          const own = copyEnv(e);
          own.work = 12 * LIMIT;
          let say = "";
          const s = setup(own, (m) => (say ||= m));
          const steps = scaleOf(s).steps;
          const many = worth(s);
          // Too much for a page: next to nothing is solved, and `valid` says why
          const wrong = many > WORK || size(own, s) !== undefined;
          if (wrong) {
            s.until /= s.frames * Math.max(1, steps / s.frames / 50);
            s.frames = 1;
            s.count = Math.min(s.count, 60);
          }
          const bed = JSON.stringify([s.size, s.spread, s.count, s.seed, s.fill, s.density, s.gravity, s.bounce, s.stiff, s.waterDensity, s.until / s.frames, steps, !!s.pour && s.pour.count, Math.max(s.friction, 0.9), Math.max(s.wallFriction, 0.9), Math.max(s.roll, 0.3),
            [...s.walls(0)].map((w) => [...w]), s.water && [...(s.water(0).level ?? s.water(0).u!)], s.fill && Array.from({ length: 41 }, (_, i) => { const x = s.fill![0] + ((s.fill![1] - s.fill![0]) * i) / 40; return [s.top(x), s.ground(x)]; })]);
          const run = new Grains(s, (runs.find((r) => r.bed === bed && r.run.start) ?? runs.find((r) => r.bed === bed))?.run);
          Object.defineProperty(run, "trouble", { get: () => say });
          if (many > WORK) said.set(run, `Would take ${Math.round(many / 1e6)} million steps of a grain, and ${WORK / 1e6} million are allowed. Use fewer grains, larger ones or a shorter run`);
          runs.unshift({ key: settings.map((q) => e[q]), bed, run });
          // The checker comes back to each setting, and has more room than a page
          let room = ROOM * (e.soon ? 1 : 8);
          runs = runs.filter((r, i) => (room -= r.run.weight) > 0 || !i).slice(0, e.soon ? 8 : 48);
        } finally {
          open = false;
        }
      }
      return runs[0].run;
    };
    const known = (g: Grains) => (g.done ? Infinity : g.solved);
    const slot = scope.add(`${id} grains`);
    const valid = (e: Env): string | undefined => {
      for (const [k, g] of Object.entries(still)) if (g && !Number.isFinite(g(e))) return `Its \`${({ a: "fill", b: "fill", fa: "floor", fb: "floor", px: "pour.at", py: "pour.at", pours: "pour.count", wide: "pour.width", rate: "pour.rate", speed: "pour.speed" } as Record<string, string>)[k] ?? k}\` is not a number`;
      const g = trace(e);
      const { s } = g;
      if (still.a && still.b && !(still.a(e) < still.b(e))) return "`fill` goes from the smaller x to the larger one";
      if (raw.fill !== undefined && !s.fill) return "There is no room for grains: `top` is not above `ground` anywhere in `fill`";
      const crowd = size(e, s);
      if (crowd) return crowd;
      if (still.size && !(num(still.size, e, 0) > 0)) return "`size` must be above 0";
      if (P && !(num(still.rate, e, 30) > 0)) return "`pour.rate` must be above 0: how many grains come in one unit of time";
      return said.get(g) ?? ((g as unknown as { trouble: string }).trouble || undefined);
    };
    const name = id.replace(/\W/g, "_");
    out.set(id, {
      deps, trace, link, valid, at: "",
      slow: {
        slot, solved: (e) => (e.soon ? known(trace(e)) : Infinity),
        ahead: (e, ms) => {
          const g = trace(e);
          const end = performance.now() + ms;
          while (!g.done && performance.now() < end) g.advance(8);
          return !g.done;
        },
      },
    } as Sand);
    deps.add(slot);
    const own = (suffix: string, args: string[], body: (g: Grains, q: Frame, a: number[]) => number) => {
      const full = `${name}_${suffix}`;
      if (scope.fns.has(full) || scope.has(full)) return error(path, `Choose another name. ${full} is taken`);
      const at = new Scope(scope);
      const slots = args.map((a) => at.add(a));
      scope.fns.set(full, {
        args, slots, deps, native: true, ast: { k: "sym", name: "none", pos: 0 },
        body: (e) => {
          // Only the outline is measured, and that may not depend on what is solved by now
          if (e.soon === 2) return 0;
          const a = slots.map((s) => e[s]);
          const t = a[a.length - 1];
          const g = trace(e);
          if (!e.soon) g.finish(t);
          else if (!g.frames.length || t > known(g) + 1e-9) return NaN;
          return body(g, frameAt(g, t)!, a);
        },
      });
    };
    for (const [suffix, { args, f }] of Object.entries(READS)) own(suffix, args, (g, q, a) => f(g, q, a[0], a[1]));
    own("press", ["x", "y", "t"], (g, q, [x, y]) => pressure(q, x, y, 2.5 * g.s.size));
  }
  return out;
}

// ------------------------------------------------------------------ drawing

/** Many copies of one shape, without anything made for each of them. */
class Many {
  n = 0;
  m = new Float32Array(16 * 256);
  c = new Float32Array(4 * 256);
  b = new Float32Array(256);
  /** At a place, turned by (cos, sin), with its size along each of its own directions */
  add(M: M4, x: number, y: number, z: number, cos: number, sin: number, sx: number, sy: number, sz: number, c: ArrayLike<number>, alpha: number) {
    if (this.n === this.b.length) {
      const more = (v: Float32Array) => {
        const o = new Float32Array(v.length * 2);
        o.set(v);
        return o;
      };
      [this.m, this.c, this.b] = [more(this.m), more(this.c), more(this.b)];
    }
    const { m } = this;
    const o = this.n * 16;
    for (let r = 0; r < 3; r++) {
      const [a, b, d] = [M[r], M[4 + r], M[8 + r]];
      m[o + r] = (a * cos + b * sin) * sx;
      m[o + 4 + r] = (b * cos - a * sin) * sy;
      m[o + 8 + r] = d * sz;
      m[o + 12 + r] = a * x + b * y + d * z + M[12 + r];
    }
    m[o + 3] = m[o + 7] = m[o + 11] = 0;
    m[o + 15] = 1;
    const k = this.n * 4;
    this.c[k] = c[0];
    this.c[k + 1] = c[1];
    this.c[k + 2] = c[2];
    this.c[k + 3] = alpha;
    this.b[this.n++] = 0;
  }
}

const KINDS = 5;
/** A pebble: a ball with dents. Paper gets its outline. The physics knows only the disc around it. */
const pebble = (kind: number, seg: number) => G.shape(`pebble${kind},${seg}`, () => {
  const b = new G.Builder();
  const wave = (k: number) => 2 * Math.PI * rand(k, 71 + kind);
  const far = (x: number, y: number, z: number) => 0.5 * (1.02 + 0.055 * Math.sin(2 * Math.atan2(y, x) + wave(1)) + 0.05 * Math.sin(3 * Math.atan2(y, x) + wave(2)) * (1 - z * z) + 0.05 * Math.sin(4 * z + 3 * x + wave(3)) + 0.03 * Math.sin(5 * y - 4 * x + wave(4)));
  const at = (u: number, v: number): V3 => {
    const [x, y, z] = [Math.cos(u) * Math.sin(v), Math.sin(u) * Math.sin(v), Math.cos(v)];
    const q = far(x, y, z);
    return [x * q, y * q, z * q];
  };
  const half = Math.max(4, seg >> 1);
  const rows = Array.from({ length: half + 1 }, (_, r) => Array.from({ length: seg + 1 }, (_, k) => {
    const [u, v] = [(k / seg) * 2 * Math.PI, (1 - r / half) * Math.PI];
    const h = 1e-3;
    const w = clamp(v, 2 * h, Math.PI - 2 * h);
    const [p, q, s, t] = [at(u + h, w), at(u - h, w), at(u, w + h), at(u, w - h)];
    const [d, g] = [p.map((x, i) => x - q[i]), s.map((x, i) => x - t[i])];
    const c = [g[1] * d[2] - g[2] * d[1], g[2] * d[0] - g[0] * d[2], g[0] * d[1] - g[1] * d[0]];
    const l = Math.hypot(...c) || 1;
    return b.add(at(u, v), c.map((x) => x / l));
  }));
  b.skin(rows);
  const rim = Array.from({ length: 11 }, (_, k) => b.add(at((k / 11) * 2 * Math.PI, Math.PI / 2), [0, 0, 1]));
  b.faces.push([rim], [[...rim].reverse()]);
  return b.done();
});

const SAND: { light: RGB; dark: RGB }[] = ["#c9a26a", "#b98d55", "#d6b480", "#a97f4c", "#c49a68"].map((c) => ({ light: rgb(c), dark: onDark(rgb(c)) }));
const NAMES = ["speed", "force", "shift", "turn", "x", "y", "i"] as const;

function drawGrains(n: CNode, kit: Draw): void {
  const { p, raw } = n;
  const { e, m, theme, alpha, flat, sides, out, u } = kit;
  const run = p.run as Sand | undefined;
  if (!run) return;
  const g = run.trace(e);
  const { s } = g;
  const t = clamp(num(p.clock as Fn, e, e[kit.sim.p.t]), 0, s.until);
  if (!e.soon) g.finish(t);
  const now = e.soon === 2 ? 0 : Math.min(t, Math.max(0, g.frames.length - 1) * g.every);
  const deep = clamp(Math.round(num(p.layers as Fn | undefined, e, 1)), 1, 6);
  const back = -(deep - 1) * s.size * 0.86;

  // Ground and walls
  const frame = clamp(num(p.lines as Fn | undefined, e, 1), 0, 1) * alpha;
  const walls = s.walls(now);
  if (frame > 0) for (const w of walls) {
    const pts: number[] = [];
    for (let i = 0; i + 1 < w.length; i += 2) pts.push(w[i], w[i + 1], 0);
    kit.stroke(pts, frame, 3, "ink");
  }
  // The water between the grains, behind them
  const wetness = clamp(num(p.wet as Fn | undefined, e, 1), 0, 1) * alpha;
  if (raw.water !== undefined && wetness > 0) {
    const { x0, dx, nx, level } = s.water!(now);
    const [a, b] = s.fill && raw.floor === undefined ? s.fill : [x0, x0 + dx * (nx - 1)];
    const xs: number[] = [];
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * dx;
      if (x > a && x < b) xs.push(x);
    }
    xs.unshift(a);
    xs.push(b);
    const at = (x: number) => {
      const q = clamp((x - x0) / dx, 0, nx - 1.000001);
      return level![Math.floor(q)] + (level![Math.floor(q) + 1] - level![Math.floor(q)]) * (q - Math.floor(q));
    };
    const pos = new Float32Array(xs.length * 6);
    let any = false;
    xs.forEach((x, i) => {
      const low = s.ground(x);
      const high = Math.max(low, at(x));
      any ||= high > low + 1e-6;
      pos.set([x, low, back - s.size * 0.6], 3 * i);
      pos.set([x, high, back - s.size * 0.6], 3 * (i + xs.length));
    });
    if (any) {
      const geo = G.sheet(pos, xs.length - 1, 1);
      geo.home = kit.stay(`${n.id}#water`);
      kit.put(geo, m, wetness * 0.45, 0, { ...painted, glow: 1 }, theme.tones.cold, true);
      kit.stroke(xs.flatMap((x) => [x, Math.max(s.ground(x), at(x)), s.size * 0.7]), wetness, 2, "cold");
    }
  }

  // Two moments that are kept, and the way between them
  const early = !g.frames.length || e.soon === 2;
  const k = clamp(Math.floor(now / g.every + 1e-6), 0, Math.max(0, g.frames.length - 1));
  const [A, B] = [g.frames[k], g.frames[Math.min(k + 1, g.frames.length - 1)]];
  const mix = early ? 0 : clamp(now / g.every - k, 0, 1);
  const live = early ? g.filled : A.live;
  const place = (i: number, c: number) => (e.soon === 2 ? g.packed[3 * i + c] : early ? (c === 0 ? g.x[i] : c === 1 ? g.y[i] : g.a[i]) : A.at[3 * i + c] + (B.at[3 * i + c] - A.at[3 * i + c]) * mix);
  const home = kit.home() as { kinds?: Many[]; bars?: Many; force?: Float32Array; of?: Frame };
  const kinds = (home.kinds ??= Array.from({ length: KINDS }, () => new Many()));
  kinds.forEach((q) => (q.n = 0));

  const balls = raw.look === "balls";
  const seg = sides(8, live > 500 ? 10 : 14);
  // In the flat view some light stays on them, or a heap would be one patch
  const look = { ...painted, glow: 0.45 * flat };
  const paint = p.color as Fn | undefined;
  const tone = raw.tone ? theme.tones[raw.tone as Tone] : undefined;
  const mark = p.mark ? Math.round((p.mark as Fn)(e)) : -1;
  const own = clamp(num(p.opacity as Fn | undefined, e, 1), 0, 1) * kit.fade;
  if (home.of !== A || !home.force) {
    home.force = new Float32Array(g.n);
    home.of = A;
    if (A) for (let q = 0; q < A.force.length; q++) for (const i of [A.pairs[2 * q], A.pairs[2 * q + 1]]) if (i < g.n) home.force[i] = Math.max(home.force[i], A.force[q]);
  }
  /** Force under a pile as high as this one, on one grain */
  const high = scaleOf(s).high;
  const load = s.density * s.gravity * high * s.size;
  const word = String(raw.color ?? "").trim();
  const [lo, hi] = p.range ? [(p.range as Fn[])[0](e), (p.range as Fn[])[1](e)] : word === "speed" ? [0, 0.6 * Math.sqrt(2 * s.gravity * high)] : word === "force" ? [0, 1.6 * load] : word === "shift" ? [0, 4 * s.size] : [0, 1];
  const map = (raw.map as MapName | undefined) ?? "thermal";
  const slots = p.names as number[];
  const color: number[] = [0, 0, 0];
  if (own > 0.004) for (let i = 0; i < live; i++) {
    const [x, y, a] = [place(i, 0), place(i, 1), place(i, 2)];
    if (x !== x || y !== y) continue;
    let c: ArrayLike<number> = tone ?? SAND[Math.floor(rand(i, 41) * SAND.length)][theme.dark ? "dark" : "light"];
    if (i === mark) c = theme.tones.accent;
    else if (paint) {
      const f0 = g.frames[0]?.at;
      [e[slots[0]], e[slots[1]], e[slots[2]], e[slots[3]], e[slots[4]], e[slots[5]], e[slots[6]]] = [A?.speed[i] ?? 0, home.force[i], f0 && i < g.filled ? Math.hypot(x - f0[3 * i], y - f0[3 * i + 1]) : 0, a, x, y, i];
      const v = paint(e);
      // `none` leaves the grain as it is
      if (v === v) c = colorAt(map, (v - lo) / (hi - lo || 1), color);
    }
    const d = 2 * g.r[i];
    for (let q = 0; q < deep; q++) kinds[balls ? 0 : (i + q) % KINDS].add(m, x, y, -q * s.size * 0.86, Math.cos(a + q), Math.sin(a + q), d, d, d, c, own);
  }
  // The picture has room for the place they come from
  if (e.soon === 2 && s.pour) for (const w of [-0.5, 0.5]) kinds[0].add(m, s.pour.at[0] + w * s.pour.width, s.pour.at[1] + s.size, 0, 1, 0, s.size, s.size, s.size, color, 1);
  kinds.forEach((q, i) => {
    if (q.n) out.push({ t: "mesh", node: n.id, geo: balls ? G.ball(seg) : pebble(i, seg), n: q.n, m: q.m, c: q.c, b: q.b, look, glass: false });
  });

  // Forces between them: a bar from centre to centre, as wide as the force is large
  const chains = clamp(num(p.chains as Fn | undefined, e, 0), 0, 1) * kit.fade;
  if (chains > 0.004 && A && e.soon !== 2) {
    const bars = (home.bars ??= new Many());
    bars.n = 0;
    const wide = (num(p.chainSize as Fn | undefined, e, 1) * s.size * 0.3) / load;
    const c = theme.tones[(raw.chainTone as Tone | undefined) ?? "force"];
    const least = Math.max(0.03 * s.size, u * 0.05);
    for (let q = 0; q < A.force.length; q++) {
      const [i, j] = [A.pairs[2 * q], A.pairs[2 * q + 1]];
      const w = Math.min(0.75 * s.size, A.force[q] * wide);
      if (j >= g.n || w < least) continue;
      const [x, y] = [place(i, 0), place(i, 1)];
      const [dx, dy] = [place(j, 0) - x, place(j, 1) - y];
      const l = Math.hypot(dx, dy);
      if (!(l > 0)) continue;
      bars.add(m, x + dx / 2, y + dy / 2, s.size * 0.75, dx / l, dy / l, l, w, 0.04 * s.size, c, chains);
    }
    if (bars.n) out.push({ t: "mesh", node: n.id, geo: G.box(), n: bars.n, m: bars.m, c: bars.c, b: bars.b, look: { ...painted, glow: 1 }, glass: false });
  }
  const peak = spot(g, "peak", now, e);
  if (peak) kit.words([peak[0], peak[1] + u, s.size / 2], "top");
}

/** A place that follows the grains. */
function spot(g: Grains, port: string, t: number, e: Env, mark = -1): [number, number] | null {
  const early = e.soon === 2 || !g.frames.length;
  const at = early ? g.packed : frameAt(g, t)!.at;
  const live = at.length / 3;
  if (port === "mark") return mark >= 0 && mark < live ? [at[3 * mark], at[3 * mark + 1]] : null;
  let [x, y, sum, top] = [0, 0, 0, -1];
  for (let i = 0; i < live; i++) {
    if (at[3 * i] !== at[3 * i]) continue;
    const w = g.r[i] ** 2;
    x += at[3 * i] * w;
    y += at[3 * i + 1] * w;
    sum += w;
    if (top < 0 || at[3 * i + 1] > at[3 * top + 1]) top = i;
  }
  if (!sum) return null;
  return port === "peak" ? [at[3 * top], at[3 * top + 1] + g.r[top]] : [x / sum, y / sum];
}

const PORTS = ["centre", "peak", "mark"];
export const soils: Vocab = {
  name: "Sand and soil as grains",
  turns: true,
  types: {
    grains: {
      doc: "Sand or soil as single grains, with calculated physics: they press, slip, roll, slide down and come to rest. Every grain is a disc, one unit deep, so forces are per unit of depth. `fill` and `top` say where they lie at first, settled before t = 0; `pour` lets them fall one by one. For a node named soil use soil_moved(t), how many have moved by more than their size, soil_shift(t), how far those went on average, soil_count(t), soil_speed(t) (mean), soil_energy(t) (kinetic) and soil_total(t) (with height and springs), soil_contacts(t), soil_force(t) (mean between two grains), soil_slip(t) (share of contacts that slip), soil_angle(t) (slant of the surface in radians), soil_peak(t), soil_broken(t) (bonds), soil_weight(t), soil_size(t), soil_press(x, y, t) (pressure from grain to grain at a place, the effective stress), soil_x(i, t) and soil_y(i, t) of one grain, and soil_wall_x(k, t) and soil_wall_y(k, t), the force on a wall: 0 is the ground, then come `sides` and `walls`. Ports: centre, peak, mark.",
      fields: {
        fill: f("span", "From which x to which x grains lie at the start"),
        top: expr("Their surface at the start, a formula of x"),
        ground: expr("Firm ground below them, a formula of x, 0 by default"),
        floor: f("span", "From which x to which x there is ground. By default some way past the grains"),
        sides: one(["none", "left", "right", "both"], "Upright walls at the ends of `fill`. none by default"),
        walls: list(list(f("point"), undefined, { min: 2, max: 40 }), "More walls, each a line of points: [[[1, 0], [1, 2]]]. With t in it a wall moves, such as a gate that opens: [[[1, \"2*t\"], [1, \"2 + 2*t\"]]]", { max: 12 }),
        pour: obj({ at: req(f("point", "Where they come out")), rate: req(expr("Grains in one unit of time")), count: expr("How many in all"), speed: expr("Speed downwards at the start"), width: expr("Width of the opening, 4 grains by default") }, "Lets grains fall from a place, one after the other"),
        count: expr("How many fill the room, 300 by default, 1200 at most. Their size follows from it. 200 to 400 run well on a phone"),
        size: expr("Mean diameter, in place of `count`"),
        spread: expr("How much the sizes differ: 0.2, the default, is up to 20 % more or less. 0 packs like a crystal"),
        density: expr("Of the solid grains, 2650 (quartz, in kg/m^3) by default. With 2.65 (t/m^3) forces come in kN"),
        friction: expr("Coefficient of friction where two grains touch, 0.5 by default. The friction angle of the soil is something else, and larger"),
        roll: expr("How hard they are to roll, which stands for their corners: 0 for smooth balls, 0.3, the default, for sand"),
        cohesion: expr("Strength of the glue between grains that touch at the start, as a stress. 0 by default. A broken bond does not come back"),
        bounce: expr("Speed after a bounce as a share of the speed before, 0.3 by default"),
        water: expr("Level of the water in the gaps, a formula of x and t. It lifts the grains, so they press less on each other. A slanting level also pushes them down the slope"),
        pressure: expr("Pressure of the water in the gaps, a formula of x, y and t, in place of `water`"),
        waterDensity: expr("1000 by default, and 1 where `density` is given in t/m^3"),
        gravity: expr("9.80665 by default"), shake: expr("Acceleration of the ground to the right, a formula of t, for an earthquake"),
        wallFriction: expr("At walls and the ground. The same as `friction` by default"), drag: expr("Share of its speed that a grain loses to air or water in one unit of time, 0 by default"),
        stiff: expr("Stiffness of the contacts, as a multiple of the pressure under the pile, 300 by default. Harder grains take shorter steps"),
        seed: expr("Another number gives another packing, 1 by default"),
        until: expr("The run ends here, at `time.duration` by default. A document without time shows them at rest"), clock: expr("The moment that is shown, t by default"),
        look: one(["grains", "balls"], "grains, the default, are drawn as pebbles. balls are what the physics sees"),
        layers: expr("The same grains again behind each other in 3d, 1 by default, 6 at most"),
        chains: expr("Strength of the lines that show the force from grain to grain, 0 to 1, 0 by default. The wider, the larger the force"),
        chainSize: expr("Width of these lines, 1 by default"), chainTone: one(TONES, "Their colour, force by default"),
        lines: expr("Strength of the lines of ground and walls, 0 to 1, 1 by default"), wet: expr("Strength of the drawn water, 0 to 1, 1 by default"),
        mark: expr("Number of one grain to follow, from 0. It has the accent colour, and the port mark"),
        tone: one(TONES, "One colour for all. Sand by default"),
        ...SHADE, color: expr("Colours each grain by its own speed, force (the largest on it), shift (how far it has come), turn, x, y or i: \"color\": \"speed\". For the first three a `range` is found when none is given"),
        opacity: expr("Of the grains alone, 0 to 1. The force lines stay"),
      },
      locals: [...NAMES], whole: true, sign: "dot",
      start: { fill: [-0.4, 0.4], top: "0.35 - 0.6*abs(x)", count: 90 }, words: "sand soil granular particles discrete element dem friction landslide heap pile silo avalanche liquefaction force chain",
    },
  },
  model: sands,
  gives: [...Object.keys(READS), "press"],
  // Colours are worked out for each grain, not once for the node
  frozen: () => [],
  compile: (n, c) => {
    const run = c.program.runs.get(n.id) as Sand | undefined;
    n.p.names = NAMES.map((k) => n.scope.slots.get(k)!);
    if (!run) return;
    const wrong = run.link(c.program);
    if (wrong) c.err(c.path, wrong);
    n.p.run = run;
    run.deps.forEach((d) => c.deps.add(d));
    c.deps.add(c.program.t);
  },
  ports: () => PORTS,
  place: (n, port, e) => {
    const run = n.p.run as Sand | undefined;
    if (!run || !port) return undefined;
    const g = run.trace(e);
    const now = num(n.p.clock as Fn, e, 0);
    if (!e.soon) g.finish(now);
    const q = spot(g, port, now, e, Math.round(num(n.p.mark as Fn | undefined, e, 0)));
    return q ? { at: [...q, g.s.size / 2], out: port === "peak" ? [0, 1, 0] : undefined } : null;
  },
  plan: () => (_, raw) => (raw.clock === undefined ? { ...raw, clock: "t" } : raw),
  draw: drawGrains,
};
