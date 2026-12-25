/**
 * An arrow that a hand takes at its free end. The formulas of the document lead from parameters to the
 * arrow. Here they are worked backwards: which one or two parameters put the end where the hand is?
 * Nothing here knows the page. `tiphands.ts` has the hands.
 */
import type { Block } from "./block.ts";
import { project, type Camera } from "./camera.ts";
import { copyEnv, type Env, type Fn } from "./expr.ts";
import { sheet } from "./geo.ts";
import { painted, type Theme, type Tone } from "./look.ts";
import { apply, clamp, ident, len, sub, type V3 } from "./math.ts";
import { Sim, tryCompile, type Program } from "./model.ts";
import { matrixOf } from "./place.ts";
import type { Item } from "./scene.ts";
import type { Issue, Param } from "./types.ts";
import type { CNode } from "./vocab.ts";

export type Grip = { name: string; slot: number; p: Param; lo: number; hi: number };
export type Tip = {
  node: CNode;
  /** One or two parameters that move the end */
  grips: Grip[];
  /** It follows from the motion, so a hand sets how the run begins */
  start: boolean;
  /** It changes with time, so time waits for the hand */
  moves: boolean;
  /** What has to be worked out again, in order */
  vars: Program["vars"];
  states: { slot: number; init: Fn }[];
};
type Plan = { tips: Tip[]; issues: Issue[] };
type Ends = { tail: V3; tip: V3 };
/** From the values of the parameters to the arrow. */
export type Reach = (values: readonly number[]) => Ends;

const plans = new WeakMap<Block, Plan>();
/** The arrows of a block that a hand can take, and why others cannot. Worked out once. */
export function planOf(b: Block): Plan {
  let p = plans.get(b);
  if (!p) plans.set(b, (p = make(b)));
  return p;
}
export const tipsOf = (b: Block): readonly Tip[] => planOf(b).tips;

function make(b: Block): Plan {
  const out: Plan = { tips: [], issues: [] };
  const p = b.program;
  const vars = new Map(p.vars.map((v) => [v.slot, v]));
  const states = new Map(p.states.map((s) => [s.slot, s]));
  const params = new Map(p.params.map((q) => [q.slot, q]));
  const inits = new Map<number, Set<number>>();
  const initOf = (slot: number): Set<number> => {
    let d = inits.get(slot);
    const s = states.get(slot)!;
    if (!d) inits.set(slot, (d = tryCompile(p.doc.states?.[s.of]?.init ?? 0, p.scope, "", [])?.deps ?? new Set()));
    return d;
  };
  /** All that a formula needs, down to the parameters. A state needs what it starts from */
  const needs = (seeds: Iterable<number>): Set<number> => {
    const all = new Set<number>();
    const go = (s: number) => {
      if (all.has(s)) return;
      all.add(s);
      (vars.get(s)?.deps ?? (states.has(s) ? initOf(s) : [])).forEach(go);
    };
    for (const s of seeds) go(s);
    return all;
  };
  const depsOf = (n: CNode, x: unknown): number[] => (Array.isArray(x) ? x : [x]).flatMap((v) => (v === undefined ? [] : [...(tryCompile(v, n.scope, "", [])?.deps ?? [])]));
  for (const n of b.scene.nodes) {
    const want = (n.raw.drag as { tip?: boolean | string[] } | undefined)?.tip;
    if (!want || n.type !== "arrow") continue;
    const path = `nodes.${n.id}.drag.tip`;
    const say = (message: string, hint: string) => out.issues.push({ level: "error", path, message: `This arrow cannot be dragged: ${message}`, hint });
    if (n.chain.some((c) => c.loops.length)) {
      say("it is repeated, so a hand would not know which copy it holds", "Draw the arrow to be dragged as a node of its own");
      continue;
    }
    const own = needs([...depsOf(n, n.raw.vec), ...depsOf(n, n.raw.len)]);
    const good = (q: Param) => !q.options && q.min !== undefined && q.max !== undefined;
    let slots: number[];
    if (Array.isArray(want)) {
      slots = want.flatMap((name) => p.params.find((q) => q.name === name)?.slot ?? []);
      const bad = want.find((name) => p.doc.params?.[name] && !good(p.doc.params[name]));
      if (bad) {
        say(`"${bad}" has no \`min\` and \`max\`${p.doc.params![bad].options ? ", it is a choice" : ""}`, `Give "${bad}" both, or name another parameter`);
        continue;
      }
      if (slots.length !== want.length || !slots.length || slots.length > 2 || new Set(slots).size !== slots.length) {
        if (slots.length === want.length) say(`it needs one or two different parameters, and has ${want.length}`, "Name the length and the angle, or two components");
        continue;
      }
      const idle = slots.find((s) => !own.has(s));
      if (idle !== undefined) {
        say(`"${params.get(idle)!.name}" is not in its \`vec\` or \`len\``, "Name parameters that the arrow follows from");
        continue;
      }
    } else {
      slots = [...own].filter((s) => {
        const q = params.get(s);
        const x = q && p.doc.params![q.name];
        return x && !x.hidden && good(x);
      });
      if (!slots.length) {
        say("no control with `min` and `max` is behind its `vec`", "Write `vec` with a parameter, such as [\"F*cos(a)\", \"F*sin(a)\"], or leave `drag` out");
        continue;
      }
      if (slots.length > 2) {
        const names = slots.map((s) => params.get(s)!.name);
        say(`${names.length} parameters are behind it (${names.join(", ")}), and a hand can set two`, `Name one or two of them: "tip": ["${names[0]}", "${names[1]}"]`);
        continue;
      }
    }
    // A place that is another node has no formulas here, so all that the node follows from counts
    const place = n.chain.flatMap((c) => [c.raw.at, c.raw.rot, c.raw.aim, c.raw.scale].flatMap((x) => (typeof x === "string" || (x && typeof x === "object" && !Array.isArray(x)) ? c.deps : depsOf(c, x))));
    const all = needs([...own, ...place]);
    const run = [...all].filter((s) => states.has(s) && !states.get(s)!.live);
    out.tips.push({
      node: n, start: run.length > 0, moves: all.has(p.t) || run.length > 0,
      grips: slots.map((slot) => {
        const { name } = params.get(slot)!;
        const q = p.doc.params![name];
        return { name, slot, p: q, lo: q.min!, hi: q.max! };
      }),
      vars: p.vars.filter((v) => all.has(v.slot)),
      states: run.map((s) => states.get(s)!),
    });
  }
  return out;
}

const vecOf = (n: CNode, e: Env): V3 => {
  const k = n.p.len ? (n.p.len as Fn)(e) : 1;
  return (n.p.vec as Fn[]).map((f) => f(e) * k) as V3;
};
/** Where the arrow is in these values. With `head` its point stands on `at`, and the hand has the other end. */
export function endsOf(n: CNode, e: Env): Ends {
  const m = matrixOf(n, e);
  const d = vecOf(n, e);
  return { tail: apply(m, 0, 0, 0), tip: n.raw.head ? apply(m, -d[0], -d[1], -d[2]) : apply(m, ...d) };
}
/** Whether it is in the picture: 0 for a flat drawing, 1 for a space. */
export function shows(n: CNode, e: Env, deep: number): boolean {
  if (n.only && (n.only === "2d" ? deep > 0.5 : deep < 0.5)) return false;
  matrixOf(n, e);
  return n.chain.every((c) => !(c.p.show && !((c.p.show as Fn)(e) > 0.05))) && !(n.p.opacity && !((n.p.opacity as Fn)(e) > 0.1));
}

/** The arrow for other values, without a run: at this time, or at the start when it follows from the motion. */
export function reachOf(tip: Tip, sim: Sim): Reach {
  const e = copyEnv(sim.e);
  e.lists = sim.e.lists;
  e.flat = sim.e.flat;
  e.work = 4e6;
  if (tip.start) e[sim.p.t] = 0;
  const work = () => {
    for (const v of tip.vars) e[v.slot] = v.f(e);
  };
  return (values) => {
    tip.grips.forEach((g, i) => (e[g.slot] = values[i]));
    work();
    if (tip.start) {
      // What a state starts from can be a formula, and formulas read states
      for (const s of tip.states) e[s.slot] = s.init(e);
      work();
    }
    return endsOf(tip.node, e);
  };
}

export const valuesOf = (tip: Tip, params: Readonly<Record<string, number>>): number[] => tip.grips.map((g) => params[g.name]);
/** The nearest step of a parameter, inside its limits. */
export function stepped(g: Grip, v: number): number {
  const { step } = g.p;
  const x = clamp(v, g.lo, g.hi);
  if (!step) return x;
  return +Math.min(g.hi, g.lo + Math.round((x - g.lo) / step) * step).toPrecision(12);
}
/** Parameters that can go no further. */
export const atLimit = (tip: Tip, values: readonly number[]): boolean[] => tip.grips.map((g, i) => values[i] <= g.lo + 1e-9 * (g.hi - g.lo) || values[i] >= g.hi - 1e-9 * (g.hi - g.lo));

/** The values that bring the end closest to a point of the picture, given as shares of its width and height. It is the distance that the reader sees. */
export function pull(tip: Tip, reach: Reach, cam: Camera, x: number, y: number, now: readonly number[]): number[] {
  const k = tip.grips.length;
  const real = (u: readonly number[]) => u.map((x, i) => tip.grips[i].lo + x * (tip.grips[i].hi - tip.grips[i].lo));
  const seen = (p: V3): V3 => {
    const q = project(cam, ...p);
    return [q[0], q[1] / cam.aspect, 0];
  };
  const off = (u: readonly number[]): V3 => {
    const q = seen(reach(real(u)).tip);
    return [q[0] - x, q[1] - y / cam.aspect, 0];
  };
  const size = (r: V3) => (Number.isFinite(r[0] + r[1]) ? r[0] * r[0] + r[1] * r[1] : Infinity);
  const solve = (start: number[]): { u: number[]; miss: number } => {
    let u = start;
    let r = off(u);
    let miss = size(r);
    let damp = 1e-3;
    for (let round = 0; round < 24 && miss > 1e-14; round++) {
      const J = u.map((x, i) => {
        const h = x > 0.5 ? -1e-5 : 1e-5;
        const q = off(u.map((v, j) => (i === j ? v + h : v)));
        return q.map((v, j) => (v - r[j]) / h) as V3;
      });
      const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const g = J.map((c) => dot(c, r));
      // A parameter at its limit that would go beyond leaves the work to the other one
      const free = u.map((x, i) => !((x <= 0 && g[i] > 0) || (x >= 1 && g[i] < 0)));
      const a = J.map((c, i) => (free[i] ? dot(c, c) * (1 + damp) + 1e-14 : 1));
      const b = k > 1 && free[0] && free[1] ? dot(J[0], J[1]) : 0;
      const [g0, g1] = [free[0] ? g[0] : 0, k > 1 && free[1] ? g[1] : 0];
      const det = k > 1 ? a[0] * a[1] - b * b : a[0];
      const by = k > 1 ? [(g0 * a[1] - g1 * b) / det, (g1 * a[0] - g0 * b) / det] : [g0 / det];
      const next = u.map((x, i) => clamp(x - by[i], 0, 1));
      const q = off(next);
      const m = size(q);
      if (m < miss) {
        const small = miss - m < 1e-10 * miss;
        [u, r, miss] = [next, q, m];
        damp = Math.max(1e-7, damp * 0.2);
        if (small) break;
      } else if ((damp *= 8) > 1e8) break;
    }
    return { u, miss };
  };
  const first = tip.grips.map((g, i) => clamp((now[i] - g.lo) / (g.hi - g.lo || 1), 0, 1));
  let best = solve(first);
  // Far from the hand: it is out of reach, or the way there leads over a limit, as from 359 to 1 degrees
  if (best.miss > 0.004 ** 2) {
    const n = k > 1 ? 7 : 15;
    let near: { u: number[]; m: number } | null = null;
    for (let i = 0; i < n ** k; i++) {
      const u = k > 1 ? [(i % n) / (n - 1), Math.floor(i / n) / (n - 1)] : [i / (n - 1)];
      const m = size(off(u));
      if (!near || m < near.m) near = { u, m };
    }
    const other = solve(near!.u);
    // Only for a clear gain, so that it does not jump between two places that are as good
    if (other.miss < best.miss * 0.6) best = other;
  }
  return real(best.u).map((v, i) => stepped(tip.grips[i], v));
}

/** One press of an arrow key. `turn` 1 goes against the clock as the reader sees it, `stretch` 1 makes it longer. */
export function nudge(tip: Tip, reach: Reach, cam: Camera, now: readonly number[], turn: number, stretch: number, steps = 1): number[] {
  const on = (p: V3): V3 => {
    const q = project(cam, ...p);
    return [q[0], -q[1] / cam.aspect, 0];
  };
  const was = reach(now);
  const [a, L] = [sub(on(was.tip), on(was.tail)), len(sub(was.tip, was.tail))];
  const flat = len(a) || 1e-9;
  const tries: { v: number[]; dx: number; dy: number; turned: number; grown: number }[] = [];
  const size = tip.grips.map((g) => (g.p.step ?? (g.hi - g.lo) / 100) * steps);
  for (let i = 0; i < 3 ** tip.grips.length; i++) {
    const v = tip.grips.map((g, k) => stepped(g, now[k] + (((Math.floor(i / 3 ** k) + 1) % 3) - 1) * size[k]));
    if (v.every((x, k) => x === now[k])) continue;
    const next = reach(v);
    const b = sub(on(next.tip), on(next.tail));
    const spin = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);
    const more = len(sub(next.tip, next.tail)) - L;
    tries.push({ v, dx: b[0] - a[0], dy: b[1] - a[1], turned: L > 1e-9 ? spin * flat : 0, grown: (more / (L || 1)) * flat || (L ? 0 : len(b)) });
  }
  const best = (score: (q: (typeof tries)[number]) => number) => {
    let top: number[] | null = null;
    let most = 1e-9;
    for (const q of tries) {
      const s = score(q);
      if (s > most) [top, most] = [q.v, s];
    }
    return top;
  };
  const still = (of: "turned" | "grown") => tries.every((q) => Math.abs(q[of]) < 1e-6 * flat);
  const good = (a: number, b: number) => (a > 0 ? a - 0.35 * Math.abs(b) : -1);
  let go: number[] | null;
  if (tip.grips.length < 2) go = best((q) => (still("turned") ? (stretch || -turn) * q.grown : (turn || stretch) * q.turned));
  else if (still("grown")) {
    // Two angles: one key pair for each. Up and down go to the one that lifts the end more
    const lift = tip.grips.map((g, k) => {
      const [a, b] = [g.lo, g.hi].map((x) => reach(now.map((v, i) => (i === k ? x : v))).tip[1]);
      return Math.abs(b - a);
    });
    const k = lift[1] > lift[0] === !!stretch ? 1 : 0;
    const one = tries.filter((q) => q.v[1 - k] === now[1 - k]);
    const score = (q: (typeof tries)[number]) => (stretch ? stretch * (reach(q.v).tip[1] - was.tip[1]) : -turn * q.dx);
    go = one.reduce<number[] | null>((top, q) => (score(q) > 1e-9 ? q.v : top), null);
  } else go = best((q) => (turn ? good(turn * q.turned, q.grown) : good(stretch * q.grown, q.turned)));
  return go ?? [...now];
}

const WAY = 32;
const NET = 12;
/** Where the end can go: a dashed way for each parameter, from limit to limit, and the sheet that two of them span. */
export function guides(tip: Tip, reach: Reach, now: readonly number[], theme: Theme): Item[] {
  const out: Item[] = [];
  const { grips, node } = tip;
  const at = (i: number, s: number) => grips[i].lo + s * (grips[i].hi - grips[i].lo);
  const color = theme.tones[(node.raw.tone as Tone | undefined) ?? "force"] ?? theme.tones.force;
  if (grips.length > 1) {
    const p = new Float32Array((NET + 1) ** 2 * 3);
    for (let j = 0, k = 0; j <= NET; j++) for (let i = 0; i <= NET; i++, k += 3) p.set(reach([at(0, i / NET), at(1, j / NET)]).tip, k);
    if (p.every(Number.isFinite)) out.push({ t: "mesh", node: node.id, geo: sheet(p, NET, NET), n: 1, m: Float32Array.from(ident()), c: Float32Array.of(color[0], color[1], color[2], theme.dark ? 0.2 : 0.13), b: new Float32Array(1), look: painted, glass: false });
  }
  const ink = theme.tones.ink;
  grips.forEach((_, i) => {
    const p = new Float32Array((WAY + 1) * 3);
    for (let k = 0; k <= WAY; k++) p.set(reach(now.map((v, j) => (i === j ? at(i, k / WAY) : v))).tip, k * 3);
    if (p.every(Number.isFinite)) out.push({ t: "line", node: node.id, p, c: [ink[0], ink[1], ink[2], 0.7], width: 1.5, dash: true });
  });
  return out;
}

/** What is wrong with the arrows that ask for a hand. For the checker. */
export function tipIssues(b: Block): Issue[] {
  const { tips, issues } = planOf(b);
  const out = [...issues];
  for (const tip of tips) {
    const { node, grips } = tip;
    const path = `nodes.${node.id}.drag.tip`;
    const names = grips.map((g) => `"${g.name}"`).join(" and ");
    const say = (level: Issue["level"], message: string, hint: string) => out.push({ level, path, message, hint });
    const sim = new Sim(b.program);
    sim.at(0);
    const reach = reachOf(tip, sim);
    // Somewhere in its range each parameter has to move the end, and two of them in two directions
    const moved = grips.map(() => 0);
    let across = 0;
    let far = 0;
    for (let k = 0; k < (grips.length > 1 ? 25 : 5); k++) {
      const v = grips.map((g, i) => g.lo + (0.1 + 0.2 * (i ? Math.floor(k / 5) : k % 5)) * (g.hi - g.lo));
      const here = reach(v).tip;
      far = Math.max(far, len(sub(here, reach(v).tail)));
      const d = grips.map((g, i) => sub(reach(v.map((x, j) => (i === j ? x + 0.02 * (g.hi - g.lo) : x))).tip, here));
      d.forEach((q, i) => (moved[i] = Math.max(moved[i], len(q))));
      if (d.length > 1) across = Math.max(across, len([d[0][1] * d[1][2] - d[0][2] * d[1][1], d[0][2] * d[1][0] - d[0][0] * d[1][2], d[0][0] * d[1][1] - d[0][1] * d[1][0]]) / (len(d[0]) * len(d[1]) || 1));
    }
    const idle = moved.findIndex((m) => !(m > far * 1e-6));
    if (idle >= 0) {
      say("error", `This arrow cannot be dragged: "${grips[idle].name}" does not move its end`, "Name the parameter that sets its length or its direction");
      continue;
    }
    if (grips.length > 1 && across < 0.02) {
      say("error", `This arrow cannot be dragged with two parameters: ${names} both move its end along the same line`, `Name one of them: "tip": ["${grips[0].name}"]`);
      continue;
    }
    // Backwards and forwards again, and against the model itself
    let off = 0;
    for (const s of [0.3, 0.7]) {
      const v = grips.map((g) => stepped(g, g.lo + s * (g.hi - g.lo)));
      grips.forEach((g, i) => sim.set(g.name, v[i]));
      sim.at(0);
      off = Math.max(off, len(sub(endsOf(node, sim.e).tip, reach(v).tip)));
    }
    if (off > far * 1e-3) {
      say("error", "This arrow cannot be dragged: its end follows from a list, a field or a run, which is not worked out again under a hand", "Let `vec` follow from parameters through `vars`, or use `drag` with `param` and `along`");
      continue;
    }
    // In some setting of the story, or as the block opens
    const told: Record<string, number> = Object.fromEntries(Object.entries(b.doc.params ?? {}).map(([n, p]) => [n, p.value]));
    const seen = [{ ...told }, ...(b.doc.story ?? []).map((q) => ({ ...Object.assign(told, q.set) }))].some((set) => {
      for (const n in set) sim.set(n, set[n]);
      sim.at(0);
      return shows(node, sim.e, node.only === "2d" ? 0 : 1) && len(sub(endsOf(node, sim.e).tip, endsOf(node, sim.e).tail)) > far * 0.01;
    });
    if (!seen) say("warning", "This arrow can be dragged, but it is not in the picture at the start of the run", "Let `show` be true at t = 0, or drag another arrow");
  }
  return out;
}
