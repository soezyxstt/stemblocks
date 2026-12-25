/**
 * Grains that touch: a discrete element model in a plane (Cundall and Strack, 1979). Every grain is a disc,
 * which stands for a rod one unit long towards the reader, so forces are forces for each unit of depth.
 * Nothing here knows how it is drawn.
 *
 * At a contact:
 * - along the line of centres a linear spring and a damper, whose size follows from the restitution
 * - across it a spring that remembers how far the two have been pushed past each other, and slips at
 *   friction times pressure (Coulomb)
 * - against rolling a spring that gives way at `roll` times the reduced radius times pressure (Ai et al.,
 *   Powder Technology 206, 2011, model C). It stands for corners that real grains have and discs do not
 * - with cohesion, contacts of the first moment are bonds. They hold a pull and some shear, and break for good
 *
 * Pore water is a pressure field u that is given and does not answer to the grains. A grain below the level
 * feels -grad u times the room that it stands for, and carries the weight of the water in its gaps. In still
 * water this is the lift of Archimedes, under a level that slants also a push down the slope (seepage). It takes
 * force from the contacts, which is what effective stress means. Left out: water that is squeezed or sucked by
 * fast shear, its drag on moving grains, and a level that follows the soil when this moves.
 *
 * The springs are softer than quartz, so that a step need not be too short: overlaps stay near one per cent.
 */
import { rand } from "./expr.ts";

/** Each wall is a line of points: x, y, x, y, ... */
export type Walls = Float64Array[];
export type Water = {
  /** Even steps along x, and the level there. Or a pressure on a grid */
  x0: number; dx: number; level?: Float64Array;
  y0: number; dy: number; nx: number; u?: Float64Array;
};
export type Setup = {
  /** Mean diameter, how far the sizes spread around it, and how many */
  size: number; spread: number; count: number; seed: number;
  /** Where they lie at first: from x to x, between two curves */
  fill: [number, number] | null; top: (x: number) => number; ground: (x: number) => number;
  /** Released one after the other at `at`, `rate` in a unit of time */
  pour: { at: [number, number]; rate: number; count: number; speed: number; width: number } | null;
  density: number; gravity: number; friction: number; wallFriction: number; roll: number; cohesion: number; bounce: number; drag: number;
  /** Stiffness as a multiple of density times gravity times the height of the pile */
  stiff: number; waterDensity: number;
  until: number; frames: number;
  /** Steps are this much shorter than usual. For tests */
  fine: number;
  /** Walls, water and shaking of the ground, at a moment. Walls keep their number of points */
  walls: (t: number) => Walls; water: ((t: number) => Water) | null; shake: ((t: number) => number) | null;
};

/** What is kept of one moment. Contacts are pairs: a second number of `n + k` is wall k. */
export type Frame = {
  live: number;
  /** x, y and turn of each grain */
  at: Float32Array; speed: Float32Array;
  pairs: Uint16Array; force: Float32Array; /** 1 slips, 2 is a bond */ kind: Uint8Array;
  kinetic: number; total: number; moved: number; mean: number; slip: number; contacts: number; broken: number; angle: number;
  /** Force of the grains on each wall, x and y, mean since the frame before */
  walls: Float64Array;
};

/** Share of the room that discs of mixed sizes fill, when they lie close */
export const SOLID = 0.82;
/** Steps in the time that a bounce takes */
const STEPS = 20;
export const MOST = 1200;
/** Grains times steps of one run. A phone does this in about ten seconds */
export const WORK = 2.4e7;

/** Mean diameter with which `count` discs fill an area. */
export const sizeFor = (area: number, count: number) => Math.sqrt((area * SOLID * 4) / (Math.PI * Math.max(1, count)));
export function areaOf(fill: [number, number], top: (x: number) => number, ground: (x: number) => number): { area: number; high: number; low: number } {
  const n = 200;
  const dx = (fill[1] - fill[0]) / n;
  let [area, high, low] = [0, -Infinity, Infinity];
  for (let i = 0; i < n; i++) {
    const x = fill[0] + (i + 0.5) * dx;
    const [a, b] = [ground(x), top(x)];
    if (!(b > a)) continue;
    area += (b - a) * dx;
    high = Math.max(high, b);
    low = Math.min(low, a);
  }
  return { area, high, low };
}
/** Spring, step and number of steps that a setup leads to, before anything is solved. */
export function scaleOf(s: Setup): { kn: number; dt: number; steps: number; high: number } {
  const a = s.fill ? areaOf(s.fill, s.top, s.ground) : { high: 0, low: 0 };
  const poured = s.pour ? Math.sqrt(s.pour.count) * s.size * 0.75 : 0;
  // A fall from the spout presses as much as a pile of some height
  const drop = s.pour ? Math.max(0, s.pour.at[1] - s.ground(s.pour.at[0])) * 0.5 : 0;
  const high = Math.max(a.high - a.low || 0, poured, drop, 4 * s.size);
  const kn = Math.max(1e-300, s.stiff * s.density * s.gravity * high);
  const least = (s.size / 2) * (1 - s.spread);
  const dt = (Math.PI * Math.sqrt((s.density * Math.PI * least * least) / 2 / kn)) / STEPS / s.fine;
  return { kn, dt, steps: Math.ceil(s.until / dt), high };
}

type Bed = { x: Float64Array; y: Float64Array; a: Float64Array; order: Int32Array; pairs: Map<number, number[]>; walls: Map<number, number[]> };
/** What is left of the speed after a bounce on a spring with this share of the critical damping. The contact ends when it no longer presses, so it never pulls. */
const left = (z: number) => {
  const w = Math.sqrt(1 - z * z);
  const at = (Math.PI - Math.atan2(2 * z * w, 1 - 2 * z * z)) / w;
  return -Math.exp(-z * at) * (Math.cos(w * at) - (z / w) * Math.sin(w * at));
};
function damping(bounce: number): number {
  const e = Math.min(1, Math.max(0.05, bounce));
  let [a, b] = [0, 0.999];
  for (let k = 0; k < 40; k++) {
    const m = (a + b) / 2;
    if (left(m) > e) a = m;
    else b = m;
  }
  return a;
}

export class Grains {
  readonly s: Setup;
  readonly n: number;
  /** How many of them lie there from the start */
  readonly filled: number;
  readonly r: Float64Array;
  readonly frames: Frame[] = [];
  /** Time from one frame to the next */
  readonly every: number;
  readonly dt: number;
  readonly kn: number;
  /** Where they were packed, before they settle */
  readonly packed: Float64Array;
  settled = false;
  live = 0;
  t = 0;
  x: Float64Array; y: Float64Array; a: Float64Array; vx: Float64Array; vy: Float64Array; w: Float64Array;
  private fx: Float64Array; private fy: Float64Array; private tq: Float64Array;
  private readonly m: Float64Array;
  private readonly from: Float64Array;
  private readonly out: Uint8Array;
  // Pairs that are near, with what their springs remember. The second one may be a piece of a wall
  private np = 0; private pi = new Int32Array(0); private pj = new Int32Array(0);
  private ts = new Float64Array(0); private rs = new Float64Array(0); private bond = new Uint8Array(0);
  private nf = new Float64Array(0); private slips = new Uint8Array(0);
  private nq = 0; private qi = new Int32Array(0); private qs = new Int32Array(0);
  private qts = new Float64Array(0); private qrs = new Float64Array(0); private qbond = new Uint8Array(0);
  private qnf = new Float64Array(0); private qslips = new Uint8Array(0);
  // Pieces of walls: ends, their speeds, the wall that each is of, and whether the line goes on at its ends
  private seg = new Float64Array(0); private segV = new Float64Array(0); private segOf = new Int32Array(0); private segAt = new Uint8Array(0);
  private wallF = new Float64Array(0);
  private span = 0;
  private walls: Walls; private next: Walls;
  private wet: Water | null = null;
  private pushX = 0;
  private spare = 0;
  private readonly skin: number;
  private readonly order: Int32Array;
  private readonly cn: number; private readonly kt: number;
  private stepIn = 0;
  private readonly per: number;
  private rest = 0;
  private tries = 0;
  private broken = 0;
  private low: number;

  /** With a bed, the same grains in the same room, it starts from there. */
  constructor(s: Setup, bed?: Grains) {
    this.s = s;
    const { kn, dt, high } = scaleOf(s);
    this.kn = kn;
    this.kt = kn * 0.5;
    this.cn = 2 * damping(s.bounce);
    this.every = s.until / Math.max(1, s.frames);
    this.per = Math.max(1, Math.ceil(this.every / dt));
    this.dt = this.every / this.per;
    this.filled = s.fill ? s.count : 0;
    const n = (this.n = Math.min(MOST, this.filled + (s.pour?.count ?? 0)));
    const f = () => new Float64Array(n);
    [this.x, this.y, this.a, this.vx, this.vy, this.w, this.fx, this.fy, this.tq] = [f(), f(), f(), f(), f(), f(), f(), f(), f()];
    this.out = new Uint8Array(n);
    this.r = Float64Array.from({ length: n }, (_, i) => (s.size / 2) * (1 + s.spread * (2 * rand(i, s.seed + 3) - 1)));
    // Packing makes them a little smaller
    if (bed) this.r.set(bed.r.subarray(0, this.filled));
    this.m = this.r.map((r) => s.density * Math.PI * r * r);
    this.order = Int32Array.from({ length: n }, (_, i) => i);
    this.skin = s.size * 0.25;
    this.walls = this.next = s.walls(0);
    this.lay();
    this.low = Math.min(...this.walls.map((q) => q.reduce((a, v, i) => (i % 2 ? Math.min(a, v) : a), Infinity)), s.pour?.at[1] ?? Infinity, s.ground(s.fill?.[0] ?? 0)) - 3 * high - 10 * s.size;
    if (s.fill && !bed) this.pack(s.fill);
    this.live = this.filled;
    this.packed = bed?.packed ?? Float64Array.from({ length: 3 * this.filled }, (_, k) => (k % 3 === 2 ? 0 : (k % 3 ? this.y : this.x)[(k / 3) | 0]));
    // The same room was packed before, and has perhaps not settled yet
    if (bed && !bed.start) for (let i = 0; i < this.filled; i++) [this.x[i], this.y[i]] = [bed.packed[3 * i], bed.packed[3 * i + 1]];
    this.from = new Float64Array(2 * n);
    if (bed?.start) this.resume(bed.start);
    else if (this.filled) this.near();
    else this.begin();
  }

  // ---------------------------------------------------------------- the start

  /** Fills the room under `top` with discs that hardly overlap, by geometry alone. */
  private pack(fill: [number, number]): void {
    const { s, x, y, r, filled: n } = this;
    const { area } = areaOf(fill, s.top, s.ground);
    // Rows of a honeycomb, cut by the outline. The pitch is changed until the number fits
    let pitch = Math.sqrt((area / n) * (2 / Math.sqrt(3)));
    const lay = (p: number, keep: boolean) => {
      let k = 0;
      const h = (p * Math.sqrt(3)) / 2;
      const cols = Math.floor((fill[1] - fill[0]) / p);
      const { low, high } = areaOf(fill, s.top, s.ground);
      for (let row = 0; low + (row + 0.5) * h < high; row++) for (let c = 0; c <= cols; c++) {
        const [u, v] = [fill[0] + (c + (row % 2 ? 0.75 : 0.25)) * p, low + (row + 0.5) * h];
        if (u >= fill[1] || v <= s.ground(u) || v >= s.top(u)) continue;
        if (keep && k < n) [x[k], y[k]] = [u + (rand(k, s.seed + 5) - 0.5) * p * 0.5, v + (rand(k, s.seed + 6) - 0.5) * p * 0.5];
        k++;
      }
      return k;
    };
    for (let q = 0; q < 24; q++) {
      const k = lay(pitch, false);
      if (k === n) break;
      pitch *= Math.min(1.1, Math.max(0.9, Math.sqrt(Math.max(1, k) / n)));
    }
    // Rather a few too many places than a grain without one
    while (lay(pitch, false) < n) pitch *= 0.995;
    lay(pitch, true);
    const e = s.size * 0.05;
    const inside = (i: number) => {
      const q = r[i];
      x[i] = Math.min(fill[1] - q, Math.max(fill[0] + q, x[i]));
      const [g, t] = [s.ground(x[i]), s.top(x[i])];
      const up = (f: (x: number) => number) => Math.hypot(1, (f(x[i] + e) - f(x[i] - e)) / (2 * e));
      // The floor is hard. The surface gives way in the end, so that nobody stays squeezed
      const [lo, hi] = [g + q * up(s.ground), t - q * up(s.top) + lift];
      y[i] = Math.max(lo, Math.min(hi, y[i]));
    };
    this.live = n;
    let lift = 0;
    let worst = 0;
    for (let round = 0; round < 260; round++) {
      lift = s.size * 0.015 * Math.max(0, round - 60);
      if (round % 8 === 0) this.sort();
      worst = 0;
      const { order } = this;
      for (let p = 0; p < n; p++) {
        const i = order[p];
        for (let q = p + 1; q < n; q++) {
          const j = order[q];
          const dx = x[j] - x[i];
          if (dx > s.size * 1.6 * (1 + s.spread)) break;
          const dy = y[j] - y[i];
          const sum = r[i] + r[j];
          const d2 = dx * dx + dy * dy;
          if (d2 >= sum * sum) continue;
          const d = Math.sqrt(d2) || 1e-9;
          const k = (0.5 * (sum - d)) / d;
          worst = Math.max(worst, (sum - d) / sum);
          x[i] -= dx * k;
          y[i] -= dy * k;
          x[j] += dx * k;
          y[j] += dy * k;
        }
      }
      for (let i = 0; i < n; i++) inside(i);
      if (worst < 0.02) break;
    }
    // A little smaller, so that no force is left between them that no weight has made
    for (let i = 0; i < n; i++) {
      r[i] *= 1 - worst;
      this.m[i] = s.density * Math.PI * r[i] * r[i];
    }
  }
  /** The state from which the run starts: bonds are made, and nothing has moved. */
  private begin(): void {
    const { n, s } = this;
    this.settled = true;
    this.stepIn = 0;
    this.t = 0;
    for (let i = 0; i < n; i++) {
      this.from[2 * i] = this.x[i];
      this.from[2 * i + 1] = this.y[i];
      this.a[i] = this.vx[i] = this.vy[i] = this.w[i] = 0;
    }
    if (s.cohesion > 0) {
      for (let k = 0; k < this.np; k++) this.bond[k] = +(this.nf[k] > 0);
      for (let k = 0; k < this.nq; k++) this.qbond[k] = +(this.qnf[k] > 0);
    }
    this.wallF.fill(0);
    this.span = 0;
    this.aim();
    this.forces(0, false);
    this.keep();
  }
  /** Starts from a settled bed. The springs keep what they carried, as far as the friction of the run allows. */
  private resume(b: Bed): void {
    this.start = b;
    for (const k of ["x", "y", "a"] as const) this[k].set(b[k]);
    for (const v of [this.vx, this.vy, this.w]) v.fill(0);
    this.order.set(b.order);
    this.near();
    this.recall(b.pairs, b.walls);
    this.forces(0, true);
    this.begin();
  }
  /** Where the grains lay once they had settled. Runs that differ only in what comes after can start from it */
  start?: Bed;

  // ---------------------------------------------------------------- who is near

  private sort(): void {
    const { order, x, live } = this;
    for (let i = 1; i < live; i++) {
      const v = order[i];
      let j = i - 1;
      while (j >= 0 && x[order[j]] > x[v]) order[j + 1] = order[j--];
      order[j + 1] = v;
    }
  }
  private memory(): [Map<number, number[]>, Map<number, number[]>] {
    const [a, b] = [new Map<number, number[]>(), new Map<number, number[]>()];
    for (let k = 0; k < this.np; k++) if (this.nf[k] !== 0 || this.bond[k]) a.set(this.pi[k] * 65536 + this.pj[k], [this.ts[k], this.rs[k], this.bond[k]]);
    for (let k = 0; k < this.nq; k++) if (this.qnf[k] !== 0 || this.qbond[k]) b.set(this.qi[k] * 65536 + this.qs[k], [this.qts[k], this.qrs[k], this.qbond[k]]);
    return [a, b];
  }
  private recall(a: Map<number, number[]>, b: Map<number, number[]>): void {
    if (a.size) for (let k = 0; k < this.np; k++) {
      const q = a.get(this.pi[k] * 65536 + this.pj[k]);
      if (q) [this.ts[k], this.rs[k], this.bond[k]] = q;
    }
    if (b.size) for (let k = 0; k < this.nq; k++) {
      const q = b.get(this.qi[k] * 65536 + this.qs[k]);
      if (q) [this.qts[k], this.qrs[k], this.qbond[k]] = q;
    }
  }
  /** Finds the pairs that may touch before this is called again. */
  private near(): void {
    const { x, y, r, order, live, skin, out, seg } = this;
    const [a, b] = this.memory();
    this.sort();
    const wide = this.s.size * (1 + this.s.spread) + skin;
    let np = 0;
    for (let p = 0; p < live; p++) {
      const i = order[p];
      if (out[i]) continue;
      for (let q = p + 1; q < live; q++) {
        const j = order[q];
        const dx = x[j] - x[i];
        if (dx > wide) break;
        const dy = y[j] - y[i];
        const reach = r[i] + r[j] + skin;
        if (dx * dx + dy * dy >= reach * reach || out[j]) continue;
        if (np >= this.pi.length) this.grow();
        this.pi[np] = i < j ? i : j;
        this.pj[np++] = i < j ? j : i;
      }
    }
    this.np = np;
    this.ts.fill(0, 0, np);
    this.rs.fill(0, 0, np);
    this.bond.fill(0, 0, np);
    this.nf.fill(0, 0, np);
    let nq = 0;
    for (let k = 0; k < this.segOf.length; k++) {
      const [ax, ay, bx, by] = [seg[4 * k], seg[4 * k + 1], seg[4 * k + 2], seg[4 * k + 3]];
      const [ux, uy] = [bx - ax, by - ay];
      const L2 = ux * ux + uy * uy || 1e-300;
      for (let i = 0; i < live; i++) {
        if (out[i]) continue;
        const reach = r[i] + skin;
        if (x[i] < Math.min(ax, bx) - reach || x[i] > Math.max(ax, bx) + reach) continue;
        const s = Math.min(1, Math.max(0, ((x[i] - ax) * ux + (y[i] - ay) * uy) / L2));
        const [dx, dy] = [ax + s * ux - x[i], ay + s * uy - y[i]];
        if (dx * dx + dy * dy >= reach * reach) continue;
        if (nq >= this.qi.length) this.growWalls();
        this.qi[nq] = i;
        this.qs[nq++] = k;
      }
    }
    this.nq = nq;
    this.qts.fill(0, 0, nq);
    this.qrs.fill(0, 0, nq);
    this.qbond.fill(0, 0, nq);
    this.qnf.fill(0, 0, nq);
    this.recall(a, b);
    this.spare = skin / 2;
  }
  private grow(): void {
    const n = Math.max(256, this.pi.length * 2);
    const big = <T extends Int32Array | Float64Array | Uint8Array>(o: T, q: T): T => (q.set(o as never), q);
    [this.pi, this.pj, this.ts, this.rs, this.nf] = [big(this.pi, new Int32Array(n)), big(this.pj, new Int32Array(n)), big(this.ts, new Float64Array(n)), big(this.rs, new Float64Array(n)), big(this.nf, new Float64Array(n))];
    [this.bond, this.slips] = [big(this.bond, new Uint8Array(n)), big(this.slips, new Uint8Array(n))];
  }
  private growWalls(): void {
    const n = Math.max(128, this.qi.length * 2);
    const big = <T extends Int32Array | Float64Array | Uint8Array>(o: T, q: T): T => (q.set(o as never), q);
    [this.qi, this.qs, this.qts, this.qrs, this.qnf] = [big(this.qi, new Int32Array(n)), big(this.qs, new Int32Array(n)), big(this.qts, new Float64Array(n)), big(this.qrs, new Float64Array(n)), big(this.qnf, new Float64Array(n))];
    [this.qbond, this.qslips] = [big(this.qbond, new Uint8Array(n)), big(this.qslips, new Uint8Array(n))];
  }

  // ---------------------------------------------------------------- walls and water

  private lay(): void {
    const { walls } = this;
    const count = walls.reduce((n, w) => n + Math.max(0, w.length / 2 - 1), 0);
    if (this.segOf.length !== count) {
      [this.seg, this.segV, this.segOf, this.segAt] = [new Float64Array(4 * count), new Float64Array(4 * count), new Int32Array(count), new Uint8Array(count)];
      this.wallF = new Float64Array(2 * walls.length);
    }
    let k = 0;
    walls.forEach((w, q) => {
      const last = w.length / 2 - 2;
      for (let i = 0; i <= last; i++, k++) {
        this.seg.set(w.subarray(2 * i, 2 * i + 4), 4 * k);
        this.segOf[k] = q;
        this.segAt[k] = +(i > 0) + 2 * +(i < last);
      }
    });
  }
  /** Walls, water and shaking for the time up to the next frame. */
  private aim(): void {
    const { s } = this;
    const t1 = this.t + this.every;
    this.walls = this.next;
    this.lay();
    this.next = s.walls(t1);
    let k = 0;
    let fast = 0;
    this.walls.forEach((w, q) => {
      for (let i = 0; i + 3 < w.length; i += 2, k++) for (let c = 0; c < 4; c++) {
        const v = ((this.next[q]?.[i + c] ?? w[i + c]) - w[i + c]) / this.every;
        this.segV[4 * k + c] = v;
        fast = Math.max(fast, Math.abs(v));
      }
    });
    this.wallFast = fast * 1.5;
    if (s.water) this.wet = s.water(t1);
    this.pushX = s.shake ? -s.shake(this.t + this.every / 2) : 0;
  }
  private wallFast = 0;
  /** Weight, the lift and the push of the water, and shaking. */
  private body(): void {
    const { s, x, y, r, m, fx, fy, tq, live, wet } = this;
    const g = s.gravity;
    for (let i = 0; i < live; i++) {
      fx[i] = m[i] * this.pushX;
      fy[i] = -m[i] * g;
      tq[i] = 0;
    }
    if (!wet) return;
    const rho = s.waterDensity * g;
    const { level, u, nx } = wet;
    for (let i = 0; i < live; i++) {
      const own = Math.PI * r[i] * r[i];
      const at = Math.min(nx - 1.000001, Math.max(0, (x[i] - wet.x0) / wet.dx));
      const k = Math.floor(at);
      if (level) {
        const L = level[k] + (level[k + 1] - level[k]) * (at - k);
        const share = Math.min(1, Math.max(0, (L - y[i]) / (2 * r[i]) + 0.5));
        if (!(share > 0)) continue;
        fy[i] += share * rho * own;
        fx[i] -= (share * rho * ((level[k + 1] - level[k]) / wet.dx) * own) / SOLID;
      } else if (u) {
        const ny = u.length / nx;
        const up = Math.min(ny - 1.000001, Math.max(0, (y[i] - wet.y0) / wet.dy));
        const j = Math.floor(up);
        const [p, q, a, b] = [at - k, up - j, u[j * nx + k], u[j * nx + k + 1]];
        const [c, d] = [u[(j + 1) * nx + k], u[(j + 1) * nx + k + 1]];
        if (!(a * (1 - p) * (1 - q) + b * p * (1 - q) + c * (1 - p) * q + d * p * q > 0)) continue;
        fx[i] -= (((b - a) * (1 - q) + (d - c) * q) / wet.dx) * (own / SOLID);
        fy[i] -= (((c - a) * (1 - p) + (d - b) * p) / wet.dy) * (own / SOLID) + rho * own * (1 / SOLID - 1);
      }
    }
  }

  // ---------------------------------------------------------------- contacts

  /** All forces at the places of now. `soft` while the bed settles: more friction, no bonds. */
  private forces(dt: number, soft: boolean): void {
    const { x, y, vx, vy, w, r, m, fx, fy, tq, pi, pj, ts, rs, bond, nf, slips, kn, kt, s } = this;
    this.body();
    const mu = soft ? Math.max(s.friction, 0.9) : s.friction;
    const muW = soft ? Math.max(s.wallFriction, 0.9) : s.wallFriction;
    const roll = soft ? Math.max(s.roll, 0.3) : s.roll;
    const spin = 2.25 * kn * roll * roll;
    for (let k = 0; k < this.np; k++) {
      const i = pi[k];
      const j = pj[k];
      const dx = x[j] - x[i];
      const dy = y[j] - y[i];
      const sum = r[i] + r[j];
      const d2 = dx * dx + dy * dy;
      if (d2 >= sum * sum && !bond[k]) {
        if (nf[k] !== 0) nf[k] = ts[k] = rs[k] = 0;
        continue;
      }
      const d = Math.sqrt(d2) || 1e-12;
      const nx = dx / d;
      const ny = dy / d;
      const mass = (m[i] * m[j]) / (m[i] + m[j]);
      const c = this.cn * Math.sqrt(kn * mass);
      const ux = vx[j] - vx[i];
      const uy = vy[j] - vy[i];
      const ut = uy * nx - ux * ny - w[i] * r[i] - w[j] * r[j];
      let N = kn * (sum - d) - c * (ux * nx + uy * ny);
      const hold = bond[k] ? s.cohesion * 2 * Math.min(r[i], r[j]) : 0;
      if (hold ? N < -hold : N < 0) {
        if (hold) {
          bond[k] = 0;
          this.broken++;
        }
        ts[k] = rs[k] = 0;
        nf[k] = 1e-300;
        slips[k] = 0;
        continue;
      }
      ts[k] += ut * dt;
      let T = -kt * ts[k] - c * 0.7 * ut;
      let most = mu * Math.max(0, N) + hold;
      slips[k] = 0;
      if (Math.abs(T) > most) {
        if (hold) {
          bond[k] = 0;
          this.broken++;
          most = mu * Math.max(0, N);
          N = Math.max(0, N);
        }
        T = T > 0 ? Math.min(T, most) : Math.max(T, -most);
        ts[k] = -T / kt;
        slips[k] = 1;
      }
      nf[k] = N || 1e-300;
      fx[i] -= N * nx - T * ny;
      fy[i] -= N * ny + T * nx;
      fx[j] += N * nx - T * ny;
      fy[j] += N * ny + T * nx;
      tq[i] -= r[i] * T;
      tq[j] -= r[j] * T;
      if (roll > 0) {
        const R = (r[i] * r[j]) / sum;
        const kr = spin * R * R;
        const turn = w[j] - w[i];
        rs[k] += turn * dt;
        let M = -kr * rs[k];
        const cap = roll * R * (Math.max(0, N) + hold);
        if (Math.abs(M) > cap) {
          M = M > 0 ? cap : -cap;
          rs[k] = -M / kr;
        } else {
          // Damped only while it holds, as a joint that does not creak
          M -= 0.6 * Math.sqrt(kr * mass * R * R) * turn;
          M = Math.min(cap, Math.max(-cap, M));
        }
        tq[j] += M;
        tq[i] -= M;
      }
    }
    const { qi, qs, qts, qrs, qbond, qnf, qslips, seg, segV, segOf, segAt, wallF } = this;
    const past = this.stepIn * this.dt;
    for (let q = 0; q < this.nq; q++) {
      const i = qi[q];
      const k = qs[q];
      const o = 4 * k;
      const ax = seg[o] + segV[o] * past;
      const ay = seg[o + 1] + segV[o + 1] * past;
      const ex = seg[o + 2] + segV[o + 2] * past - ax;
      const ey = seg[o + 3] + segV[o + 3] * past - ay;
      const f = ((x[i] - ax) * ex + (y[i] - ay) * ey) / (ex * ex + ey * ey || 1e-300);
      const p = f < 0 ? 0 : f > 1 ? 1 : f;
      const dx = ax + p * ex - x[i];
      const dy = ay + p * ey - y[i];
      const d2 = dx * dx + dy * dy;
      // At a joint of a line only one of the two pieces counts
      if ((d2 >= r[i] * r[i] && !qbond[q]) || (f <= 0 && segAt[k] & 1 && this.held(k - 1, i, past, true)) || (f >= 1 && segAt[k] & 2 && this.held(k + 1, i, past, false))) {
        qnf[q] = qts[q] = qrs[q] = 0;
        continue;
      }
      const d = Math.sqrt(d2) || 1e-12;
      const nx = dx / d;
      const ny = dy / d;
      const c = this.cn * Math.sqrt(kn * m[i]);
      const ux = segV[o] + (segV[o + 2] - segV[o]) * p - vx[i];
      const uy = segV[o + 1] + (segV[o + 3] - segV[o + 1]) * p - vy[i];
      const ut = uy * nx - ux * ny - w[i] * r[i];
      let N = kn * (r[i] - d) - c * (ux * nx + uy * ny);
      const hold = qbond[q] ? s.cohesion * 2 * r[i] : 0;
      if (hold ? N < -hold : N < 0) {
        if (hold) {
          qbond[q] = 0;
          this.broken++;
        }
        qts[q] = qrs[q] = 0;
        qnf[q] = 1e-300;
        qslips[q] = 0;
        continue;
      }
      qts[q] += ut * dt;
      let T = -kt * qts[q] - c * 0.7 * ut;
      let most = muW * Math.max(0, N) + hold;
      qslips[q] = 0;
      if (Math.abs(T) > most) {
        if (hold) {
          qbond[q] = 0;
          this.broken++;
          most = muW * Math.max(0, N);
          N = Math.max(0, N);
        }
        T = T > 0 ? Math.min(T, most) : Math.max(T, -most);
        qts[q] = -T / kt;
        qslips[q] = 1;
      }
      qnf[q] = N || 1e-300;
      const gx = N * nx - T * ny;
      const gy = N * ny + T * nx;
      fx[i] -= gx;
      fy[i] -= gy;
      tq[i] -= r[i] * T;
      wallF[2 * segOf[k]] += gx;
      wallF[2 * segOf[k] + 1] += gy;
      if (roll > 0) {
        const R = r[i];
        const kr = spin * R * R;
        qrs[q] += w[i] * dt;
        let M = -kr * qrs[q];
        const cap = roll * R * (Math.max(0, N) + hold);
        if (Math.abs(M) > cap) {
          M = M > 0 ? cap : -cap;
          qrs[q] = -M / kr;
        } else {
          M -= 0.6 * Math.sqrt(kr * m[i] * R * R) * w[i];
          M = Math.min(cap, Math.max(-cap, M));
        }
        tq[i] += M;
      }
    }
    this.span++;
  }
  /** Whether the neighbour of a piece takes a contact at their common end. The first of the two has it, unless the other one is met along its length. */
  private held(k: number, i: number, past: number, before: boolean): boolean {
    const { seg, segV } = this;
    const o = 4 * k;
    const ax = seg[o] + segV[o] * past;
    const ay = seg[o + 1] + segV[o + 1] * past;
    const ex = seg[o + 2] + segV[o + 2] * past - ax;
    const ey = seg[o + 3] + segV[o + 3] * past - ay;
    const f = ((this.x[i] - ax) * ex + (this.y[i] - ay) * ey) / (ex * ex + ey * ey || 1e-300);
    return before ? f > 0 : f > 0 && f < 1;
  }

  // ---------------------------------------------------------------- time

  private step(soft: boolean): void {
    const { x, y, a, vx, vy, w, r, m, fx, fy, tq, live, dt, out, s } = this;
    this.forces(dt, soft);
    // In the bed a strong drag takes the energy out, about as fast as a grain falls through its own size
    const keep = Math.max(0, 1 - dt * (soft ? 1.2 * Math.sqrt(s.gravity / s.size) : s.drag));
    let fast = 0;
    for (let i = 0; i < live; i++) {
      if (out[i]) continue;
      const q = dt / m[i];
      vx[i] = vx[i] * keep + fx[i] * q;
      vy[i] = vy[i] * keep + fy[i] * q;
      w[i] = w[i] * keep + (tq[i] * q * 2) / (r[i] * r[i]);
      x[i] += vx[i] * dt;
      y[i] += vy[i] * dt;
      a[i] += w[i] * dt;
      const v = vx[i] * vx[i] + vy[i] * vy[i];
      if (v > fast) fast = v;
      if (y[i] < this.low || v !== v) {
        out[i] = 1;
        vx[i] = vy[i] = w[i] = 0;
      }
    }
    this.spare -= (Math.sqrt(fast) + this.wallFast) * dt;
    this.stepIn++;
    if (this.spare <= 0) {
      this.near();
    }
  }
  private release(): void {
    const { pour } = this.s;
    if (!pour) return;
    const { x, y, r } = this;
    while (this.live < this.n && (this.live - this.filled + 0.5) / pour.rate <= this.t + this.stepIn * this.dt) {
      const i = this.live;
      const px = pour.at[0] + (rand(this.tries++, this.s.seed + 9) - 0.5) * pour.width;
      // Nobody comes out while another one is in the way
      for (let j = 0; j < i; j++) if (!this.out[j] && (x[j] - px) ** 2 + (y[j] - pour.at[1]) ** 2 < (r[i] + r[j]) ** 2) return;
      [x[i], y[i], this.vy[i], this.a[i]] = [px, pour.at[1], -pour.speed, 6 * rand(i, this.s.seed + 10)];
      [this.from[2 * i], this.from[2 * i + 1]] = [px, pour.at[1]];
      this.order[i] = i;
      this.live++;
      this.near();
    }
  }
  get done(): boolean {
    return this.frames.length > this.s.frames;
  }
  /** Up to which moment it is solved, and below 0 while the bed settles */
  get solved(): number {
    return this.done ? Infinity : this.frames.length ? (this.frames.length - 1) * this.every : -1;
  }
  /** Some steps ahead. Whoever calls decides how often, and the run is the same however it is cut up. */
  advance(steps = 16): void {
    for (let k = 0; k < steps && !this.done; k++) {
      if (!this.settled) {
        if (!this.rest) {
          if (this.s.water) this.wet = this.s.water(0);
          this.wallFast = 0;
        }
        this.step(true);
        this.stepIn = 0;
        if (++this.rest % 32 === 0 && (this.rest > 5000 || (this.rest > 500 && this.quiet()))) {
          const [pairs, walls] = this.memory();
          this.resume({ x: this.x.slice(), y: this.y.slice(), a: this.a.slice(), order: this.order.slice(), pairs, walls });
        }
        continue;
      }
      if (this.s.pour) this.release();
      this.step(false);
      if (this.stepIn < this.per) continue;
      this.stepIn = 0;
      this.t = this.frames.length * this.every;
      this.keep();
      if (!this.done) this.aim();
    }
  }
  finish(until = Infinity): void {
    while (!this.done && !(this.solved >= until)) this.advance(64);
  }
  /** Nothing in the bed falls any more: its energy is small beside a fall through a thousandth of a grain. */
  private quiet(): boolean {
    let e = 0;
    for (let i = 0; i < this.live; i++) e += this.m[i] * (this.vx[i] ** 2 + this.vy[i] ** 2);
    let all = 0;
    for (let i = 0; i < this.live; i++) all += this.m[i];
    return e < all * this.s.gravity * this.s.size * 2e-5;
  }

  // ---------------------------------------------------------------- what is kept

  private places(): Float32Array {
    const q = new Float32Array(3 * this.live);
    for (let i = 0; i < this.live; i++) {
      q[3 * i] = this.out[i] ? NaN : this.x[i];
      q[3 * i + 1] = this.y[i];
      q[3 * i + 2] = this.a[i];
    }
    return q;
  }
  private keep(): void {
    const { s, live, x, y, vx, vy, w, m, r, nf, qnf, from, out } = this;
    let count = 0;
    for (let k = 0; k < this.np; k++) if (Math.abs(nf[k]) > 1e-200) count++;
    const own = count;
    for (let k = 0; k < this.nq; k++) if (Math.abs(qnf[k]) > 1e-200) count++;
    const f: Frame = {
      live, at: this.places(), speed: new Float32Array(live), pairs: new Uint16Array(2 * count), force: new Float32Array(count), kind: new Uint8Array(count),
      kinetic: 0, total: 0, moved: 0, mean: 0, slip: 0, contacts: own, broken: this.broken, angle: 0, walls: this.wallF.map((v) => v / Math.max(1, this.span)),
    };
    this.wallF.fill(0);
    this.span = 0;
    let c = 0;
    let spring = 0;
    const spin = 2.25 * this.kn * s.roll * s.roll;
    for (let k = 0; k < this.np; k++) {
      if (!(Math.abs(nf[k]) > 1e-200)) continue;
      const [i, j] = [this.pi[k], this.pj[k]];
      f.pairs[2 * c] = i;
      f.pairs[2 * c + 1] = j;
      f.force[c] = nf[k];
      f.kind[c++] = this.slips[k] + 2 * this.bond[k];
      f.mean += nf[k];
      f.slip += this.slips[k];
      const gap = r[i] + r[j] - Math.hypot(x[j] - x[i], y[j] - y[i]);
      const R = (r[i] * r[j]) / (r[i] + r[j]);
      spring += (this.kn * gap * gap + this.kt * this.ts[k] ** 2 + spin * R * R * this.rs[k] ** 2) / 2;
    }
    for (let k = 0; k < this.nq; k++) {
      if (!(Math.abs(qnf[k]) > 1e-200)) continue;
      const i = this.qi[k];
      f.pairs[2 * c] = i;
      f.pairs[2 * c + 1] = this.n + this.segOf[this.qs[k]];
      f.force[c] = qnf[k];
      f.kind[c++] = this.qslips[k] + 2 * this.qbond[k];
      spring += ((qnf[k] * qnf[k]) / this.kn + this.kt * this.qts[k] ** 2 + spin * r[i] * r[i] * this.qrs[k] ** 2) / 2;
    }
    f.mean /= own || 1;
    f.slip /= own || 1;
    f.total = spring;
    for (let i = 0; i < live; i++) {
      if (out[i]) {
        f.moved += +(i < this.filled);
        continue;
      }
      const v2 = vx[i] * vx[i] + vy[i] * vy[i];
      f.speed[i] = Math.sqrt(v2);
      const k = (m[i] * (v2 + (w[i] * w[i] * r[i] * r[i]) / 2)) / 2;
      f.kinetic += k;
      f.total += k + m[i] * s.gravity * y[i];
      if (i < this.filled && Math.hypot(x[i] - from[2 * i], y[i] - from[2 * i + 1]) > s.size) f.moved++;
    }
    f.angle = slant(f, r, s.size);
    this.frames.push(f);
  }
  /** Bytes that the frames of a whole run take */
  get weight(): number {
    return (this.s.frames + 1) * this.n * 40;
  }
}

/** Mean pressure that the grains pass on to each other within `R` of a place, from the forces at their contacts. This is the effective stress of soil mechanics. */
export function pressure(f: Frame, x: number, y: number, R: number): number {
  let sum = 0;
  for (let k = 0; k < f.force.length; k++) {
    const [i, j] = [3 * f.pairs[2 * k], 3 * f.pairs[2 * k + 1]];
    if (j >= 3 * f.live) continue;
    const [dx, dy] = [f.at[j] - f.at[i], f.at[j + 1] - f.at[i + 1]];
    if (Math.hypot(f.at[i] + dx / 2 - x, f.at[i + 1] + dy / 2 - y) < R) sum += f.force[k] * Math.hypot(dx, dy);
  }
  return sum / (2 * Math.PI * R * R);
}

/** Heights of the surface over even steps of x: the highest grain in each that lies on others. */
export function surface(f: Frame, r: Float64Array, size: number): { x0: number; dx: number; y: Float64Array } {
  let [lo, hi] = [Infinity, -Infinity];
  const touch = new Uint8Array(f.live);
  for (let k = 0; k < f.force.length; k++) {
    const [i, j] = [f.pairs[2 * k], f.pairs[2 * k + 1]];
    if (touch[i] < 9) touch[i]++;
    // A floor carries as well as two grains
    if (j < f.live) touch[j] += +(touch[j] < 9);
    else touch[i]++;
  }
  for (let i = 0; i < f.live; i++) if (touch[i] > 1 && f.at[3 * i] === f.at[3 * i]) {
    lo = Math.min(lo, f.at[3 * i] - r[i]);
    hi = Math.max(hi, f.at[3 * i] + r[i]);
  }
  const dx = size;
  const n = hi > lo ? Math.min(2000, Math.ceil((hi - lo) / dx)) : 0;
  const y = new Float64Array(n).fill(NaN);
  for (let i = 0; i < f.live; i++) {
    if (touch[i] < 2 || f.at[3 * i] !== f.at[3 * i]) continue;
    const k = Math.min(n - 1, Math.floor((f.at[3 * i] - lo) / dx));
    const top = f.at[3 * i + 1] + r[i];
    if (!(y[k] >= top)) y[k] = top;
  }
  return { x0: lo, dx, y };
}
/**
 * Slant of the surface, in radians: a straight line through the part of each side of the pile between 15 and 80
 * per cent of its height, and the mean of both. A pile against a wall has only one side.
 */
export function slant(f: Frame, r: Float64Array, size: number): number {
  const { y, dx } = surface(f, r, size);
  const n = y.length;
  if (n < 4) return 0;
  let [top, low] = [0, Infinity];
  for (let k = 0; k < n; k++) {
    if (y[k] > (y[top] === y[top] ? y[top] : -Infinity)) top = k;
    if (y[k] < low) low = y[k];
  }
  const [a, b] = [low + 0.15 * (y[top] - low), low + 0.8 * (y[top] - low)];
  let [sum, sides] = [0, 0];
  for (const way of [-1, 1]) {
    let [m, sx, sy, xx, xy] = [0, 0, 0, 0, 0];
    for (let k = top; k >= 0 && k < n; k += way) {
      if (!(y[k] >= a && y[k] <= b)) continue;
      m++;
      sx += k;
      sy += y[k];
      xx += k * k;
      xy += k * y[k];
    }
    const d = m * xx - sx * sx;
    if (m < 3 || !(d > 0)) continue;
    sum += Math.atan(Math.abs((m * xy - sx * sy) / d) / dx);
    sides++;
  }
  return sides ? sum / sides : 0;
}
