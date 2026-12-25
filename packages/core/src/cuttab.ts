/**
 * A cut that a hand pulls. The plane goes along its normal from the outer edge of what it cuts to its
 * end, and here that way is worked backwards: which value of the parameter puts the plane where the
 * hand is? Nothing here knows the page. `cuthands.ts` has the tab.
 */
import type { Block } from "./block.ts";
import { basis, lowest } from "./cut.ts";
import { copyEnv, type Fn } from "./expr.ts";
import { clamp, dot, type V3 } from "./math.ts";
import { tryCompile, type Program, type Sim } from "./model.ts";
import { cutAt, keepsOf, type CutProps, type Item } from "./scene.ts";
import { stepped, type Grip } from "./tip.ts";
import type { Issue } from "./types.ts";
import type { CNode } from "./vocab.ts";

export type Tab = { node: CNode; cut: CutProps; grip: Grip; /** What has to be worked out again, in order */ vars: Program["vars"]; /** The nodes that this cut goes through */ of: ReadonlySet<string> };
type Plan = { tabs: Tab[]; issues: Issue[] };
/** Where the plane stands: along its normal from the edge to its end, and a place on its rim. */
export type Rim = { normal: V3; from: number; to: number; at: V3 };

const plans = new WeakMap<Block, Plan>();
/** The cuts of a block that a hand can pull, and why others cannot. Worked out once. */
export function planOf(b: Block): Plan {
  let p = plans.get(b);
  if (!p) plans.set(b, (p = make(b)));
  return p;
}
export const tabsOf = (b: Block): readonly Tab[] => planOf(b).tabs;
export const cutIssues = (b: Block): Issue[] => planOf(b).issues;

function make(b: Block): Plan {
  const out: Plan = { tabs: [], issues: [] };
  const p = b.program;
  const vars = new Map(p.vars.map((v) => [v.slot, v]));
  for (const n of b.scene.nodes) {
    const raw = n.raw.cut as { drag?: boolean; wedge?: unknown; amount?: unknown } | undefined;
    if (!raw || typeof raw !== "object" || !raw.drag) continue;
    const say = (message: string, hint: string) => void out.issues.push({ level: "error", path: `nodes.${n.id}.cut.drag`, message: `This cut cannot be pulled: ${message}`, hint });
    if (raw.wedge !== undefined) {
      say("a wedge opens by an angle, and a tab goes along the normal of a plane", "Leave `wedge` or `drag` out");
      continue;
    }
    if (raw.amount === undefined) {
      say("it has no `amount`, so nothing can change", 'Add a parameter from 0 to 1 and give the cut "amount": "open"');
      continue;
    }
    const all = new Set<number>();
    const go = (s: number) => {
      if (all.has(s)) return;
      all.add(s);
      vars.get(s)?.deps.forEach(go);
    };
    tryCompile(raw.amount as string, n.scope, "", [])?.deps.forEach(go);
    if (all.has(p.t) || p.states.some((s) => all.has(s.slot))) {
      say("its `amount` follows from the motion", "Let `amount` follow from a parameter alone");
      continue;
    }
    const grips = p.params.filter((q) => all.has(q.slot) && !p.doc.params![q.name].hidden && !p.doc.params![q.name].options);
    const good = grips.filter((q) => p.doc.params![q.name].min !== undefined && p.doc.params![q.name].max !== undefined);
    if (grips.length !== 1 || !good.length) {
      say(grips.length > 1 ? `${grips.length} parameters are behind its \`amount\` (${grips.map((q) => q.name).join(", ")})` : "no control with `min` and `max` is behind its `amount`", 'Let `amount` follow from one parameter with both, such as "amount": "open"');
      continue;
    }
    const [{ name, slot }] = good;
    const q = p.doc.params![name];
    out.tabs.push({
      node: n, cut: n.p.cut as CutProps, grip: { name, slot, p: q, lo: q.min!, hi: q.max! }, vars: p.vars.filter((v) => all.has(v.slot)),
      of: new Set(b.scene.nodes.filter((x) => x.chain.findLast((c) => c.p.cut) === n).map((x) => x.id)),
    });
  }
  return out;
}

/** How far a value of the parameter opens the cut, 0 to 1. */
export function openOf(tab: Tab, sim: Sim): (v: number) => number {
  const e = copyEnv(sim.e);
  e.lists = sim.e.lists;
  e.work = 4e6;
  return (v) => {
    e[tab.grip.slot] = v;
    for (const x of tab.vars) e[x.slot] = x.f(e);
    return clamp((tab.cut.amount as Fn)(e), 0, 1);
  };
}
/** The value that opens the cut this far. Where several do, the one closest to the value of now. */
export function valueFor(tab: Tab, open: (v: number) => number, want: number, now: number): number {
  const { lo, hi } = tab.grip;
  const goal = clamp(want, 0, 1);
  const N = 40;
  let [best, miss, far] = [now, Infinity, Infinity];
  const take = (v: number, off: number) => {
    const d = Math.abs(v - now);
    if (off < miss - 1e-6 || (off < miss + 1e-6 && d < far)) [best, miss, far] = [v, off, d];
  };
  take(now, Math.abs(open(now) - goal));
  let [v0, a0] = [lo, open(lo)];
  take(v0, Math.abs(a0 - goal));
  for (let k = 1; k <= N; k++) {
    const v = lo + ((hi - lo) * k) / N;
    const a = open(v);
    take(v, Math.abs(a - goal));
    if ((a0 - goal) * (a - goal) < 0) take(v0 + ((v - v0) * (goal - a0)) / (a - a0), 0);
    [v0, a0] = [v, a];
  }
  return stepped(tab.grip, best);
}

const minus = (v: V3): V3 => [-v[0], -v[1], -v[2]];
/** The plane of now and the middle of one side of its rim: the upper one, or the right one of a plane that lies. Null while nothing of it is drawn. */
export function rimOf(tab: Tab, items: readonly Item[], sim: Sim, explode: number, open: number, right: V3): Rim | null {
  const e = sim.e;
  const { at, turned } = cutAt(tab.node, tab.cut, e, explode);
  const normal = turned(keepsOf(tab.cut, e));
  const [t, q] = basis([normal[0], normal[1], normal[2], 0]);
  const dirs = [normal, t, minus(t), q, minus(q)];
  const low = dirs.map(() => Infinity);
  for (const it of items) {
    if (it.t !== "mesh" || !tab.of.has(it.node)) continue;
    for (let k = 0; k < it.n; k++) {
      if (it.c[k * 4 + 3] < 0.1) continue;
      for (let i = 0; i < 5; i++) low[i] = Math.min(low[i], lowest(it.geo, it.m, k * 16, dirs[i]));
    }
  }
  if (!Number.isFinite(low[0])) return null;
  const to = dot(normal, at);
  const from = Math.min(low[0], to);
  const s = from + (to - from) * open;
  const mid: [number, number] = [(low[1] - low[2]) / 2, (low[3] - low[4]) / 2];
  const half: [number, number] = [(-low[2] - low[1]) / 2, (-low[4] - low[3]) / 2];
  // The four middles of the sides
  let best: V3 = [0, 0, 0];
  let high = -Infinity;
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const [u, v] = [mid[0] + a * half[0], mid[1] + b * half[1]];
    const out = t.map((x, i) => a * x + b * q[i]) as V3;
    const score = Math.abs(normal[1]) > 0.8 ? dot(out, right) : out[1];
    if (score > high) [high, best] = [score, normal.map((x, i) => x * s + t[i] * u + q[i] * v) as V3];
  }
  return { normal, from, to, at: best };
}
