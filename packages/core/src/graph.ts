import type { Kit } from "./circuit.ts";
import type { Env, Fn } from "./expr.ts";
import * as G from "./geo.ts";
import { rgb, painted, type Tone } from "./look.ts";
import { along, clamp, compose, len, mul, sub, unit, type V3 } from "./math.ts";
import type { SceneNode } from "./types.ts";

const mix = (a: V3, b: V3, t: number): V3 => [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
const paper = [rgb("#eeeeec"), rgb("#323437")];
export const GRAPH = new Set(["vertex", "edge", "array", "token"]);

/** Rank a DAG by longest path. A cycle starts a fresh traversal in document order. */
export function graphLayout(nodes: Record<string, SceneNode>) {
  const positions = new Map<string, V3>();
  const bends = new Map<string, number>();
  const entries = Object.entries(nodes);
  for (const [id, group] of entries) {
    if (!["tree", "layered", "circle"].includes(String(group.layout))) continue;
    const names = entries.filter(([, n]) => n.in === id && n.type === "vertex").map(([k]) => k);
    const children = new Map(names.map(k => [k, [] as string[]]));
    const count = new Map(names.map(k => [k, 0]));
    for (const [, n] of entries) {
      const a = String(n.from), b = String(n.to);
      if (n.type !== "edge" || !children.has(a) || !children.has(b) || a === b) continue;
      children.get(a)!.push(b);
      count.set(b, count.get(b)! + 1);
    }
    const queue = names.filter(k => !count.get(k));
    const rank = new Map<string, number>();
    const rows: string[][] = [];
    const done = new Set<string>();
    for (const root of names) {
      if (!queue.length && !done.has(root)) queue.push(root);
      for (let i = 0; i < queue.length; i++) {
        const k = queue[i];
        if (done.has(k)) continue;
        done.add(k);
        const level = rank.get(k) ?? 0;
        (rows[level] ??= []).push(k);
        for (const child of children.get(k)!) {
          if (done.has(child)) continue;
          rank.set(child, Math.max(level + 1, rank.get(child) ?? 0));
          count.set(child, count.get(child)! - 1);
          if (!count.get(child)) queue.push(child);
        }
      }
      queue.length = 0;
    }
    const r = Math.max(1.6, names.length * 0.43);
    if (group.layout === "circle") names.forEach((k, i) => {
      const a = 2 * Math.PI * i / names.length;
      positions.set(k, names.length === 1 ? [0, 0, 0] : [r * Math.sin(a), r * Math.cos(a), 0]);
    });
    else rows.forEach((row, i) => row.forEach((k, j) => {
      const x = (i - (rows.length - 1) / 2) * 2.6, y = ((row.length - 1) / 2 - j) * 2.6;
      positions.set(k, group.layout === "tree" ? [-y, -x, 0] : [x, y, 0]);
    }));
  }
  for (const [id, n] of entries) {
    if (n.type !== "edge") continue;
    const a = positions.get(String(n.from)), b = positions.get(String(n.to));
    if (entries.some(([, q]) => q.type === "edge" && q.to === n.from && q.from === n.to)) bends.set(id, 0.7);
    if (!a || !b || a === b) continue;
    const d = sub(b, a);
    for (const [k, point] of positions) {
      if (nodes[k].in !== nodes[String(n.from)].in || point === a || point === b) continue;
      if (len(sub(point, mix(a, b, clamp(len(sub(point, a)) / len(d), 0, 1)))) < 0.85)
        bends.set(id, 1.65);
    }
  }
  return { positions, bends };
}

type Link = { from: Fn[]; to: Fn[]; bend?: Fn };
export function edgePath(p: Link, e: Env): V3[] {
  const read = (v: Fn[]): V3 => [v[0](e), v[1](e), v[2](e)];
  const a = read(p.from), b = read(p.to);
  const d = sub(b, a), l = len(d);
  if (l < 1e-6) {
    const [x,y,z] = a;
    return [[x-.4,y+.3,z],[x-.85,y+1,z],[x,y+1.45,z],[x+.85,y+1,z],[x+.4,y+.3,z]];
  }
  const h = p.bend?.(e) ?? 0;
  const mid = mix(a,b,.5);
  mid[0] -= d[1]*h/l;
  mid[1] += d[0]*h/l;
  const trim = (q: V3) => mix(q,mid,Math.min(.85,.5/len(sub(mid,q))));
  return [trim(a),mid,trim(b)];
}

export function cellAt(i: number, n: number, swap?: number[]): V3 {
  let x = i, y = 0;
  if (swap) {
    const [a,b,s] = swap, t = clamp(s,0,1);
    if (a !== b && (i === a || i === b) && Math.min(a,b) >= 0 && Math.max(a,b) < n) {
      x += ((i === a ? b : a) - i)*t*t*(3 - 2*t);
      y = (i === a ? -1 : 1)*1.3*Math.sin(Math.PI*t);
    }
  }
  return [(x-(n-1)/2)*1.25,y,0];
}

type Props = Partial<Link> & { current?: Fn; visited?: Fn; directed?: boolean; route?: Link; s?: Fn; values?: Fn[]; swap?: Fn[]; head?: Fn; tail?: Fn; tone?: Tone };
export function drawGraph(type: string, p: Props, kit: Kit, value: (i: number, at: V3) => void) {
  const { e, m, theme, flat, alpha, put, words, sides } = kit;
  const tone = p.current?.(e) ? "accent" : p.visited?.(e) ? "reaction" : p.tone ?? (type === "token" ? "accent" : "ink");
  const skin = { ...painted, glow: flat };
  const depth = .24 - flat*.21;
  const round = G.rod(sides(32,64));
  const body = (at: V3, box: boolean) => {
    const shape = box ? G.box() : round;
    const face = (w: number, z: number, colour?: Tone) => {
      const q: V3 = [at[0],at[1],z];
      put(shape,mul(m,box ? compose(q,[0,0,0],[w,w,depth]) : along(q,[0,0,1],1,[w,depth,w])),alpha,box ? .035 : 0,skin,colour ? theme.tones[colour] : paper[Number(theme.dark)]);
    };
    face(1,0,tone);
    face(.9,.012);
  };
  const stroke = (a: V3,b: V3, colour: Tone, arrow = false) => {
    const d = sub(b,a), l = len(d);
    if (l < 1e-6) return;
    const w = arrow ? .23 : .046;
    put(arrow ? G.cone(16) : G.rod(10),mul(m,along(arrow ? a : mix(a,b,.5),unit(d),1,[w,l,w])),alpha,0,skin,theme.tones[colour]);
  };
  if (type === "vertex") {
    body([0,0,0],false);
    return words([0,0,.16],"center");
  }
  if (type === "array") {
    const swap = p.swap?.map(f => f(e));
    const n = p.values!.length;
    // Keep the address visible while its contents travel.
    if (swap) for (let k = 0; k < 2; k++) {
      const index = swap[k];
      if (!Number.isInteger(index) || index < 0 || index >= n) continue;
      const x = cellAt(index, n)[0];
      const z = -depth * .6;
      kit.line([x-.5,-.5,z, x+.5,-.5,z, x+.5,.5,z, x-.5,.5,z, x-.5,-.5,z], alpha*.65, 1.5, "muted");
    }
    p.values!.forEach((_,i) => {
      const q = cellAt(i,n,swap);
      body(q,true);
      if (Number.isFinite(p.values![i](e))) value(i,[q[0],q[1],.16]);
    });
    for (const sign of [1,-1]) {
      const index = (sign === 1 ? p.head : p.tail)?.(e);
      if (index === undefined || !(index >= 0 && index <= n-1)) continue;
      const x = cellAt(index,n)[0];
      const y = sign*.6;
      const c = sign === 1 ? "accent" : "velocity";
      stroke([x,y+.6*sign,-.16],[x,y+.25*sign,-.16],c);
      stroke([x,y+.28*sign,-.16],[x,y,-.16],c,true);
    }
    return words([0,swap ? 1.95 : 1.34,0],"top");
  }
  if (type === "token" && !p.route) return;
  const path = edgePath(p.route ?? p as Link,e);
  const mid = path[path.length >> 1];
  if (type === "token") {
    const t = clamp(p.s!(e),0,1)*(path.length-1);
    if (!Number.isFinite(t)) return;
    const i = Math.min(Math.floor(t),path.length-2);
    const at = mix(path[i],path[i+1],t-i);
    at[2] += .15;
    put(G.ball(sides(16,32)),mul(m,compose(at,[0,0,0],[.32,.32,.32])),alpha,0,skin,theme.tones[tone]);
    return words(at,"bottom");
  }
  for (let i=1;i<path.length;i++) {
    const a = path[i-1], b = path[i];
    if (p.directed && i === path.length-1) {
      const base = mix(b,a,Math.min(.9,.29/len(sub(b,a))));
      stroke(a,base,tone);
      stroke(base,b,tone,true);
    } else stroke(a,b,tone);
  }
  const d = sub(path.at(-1)!,path[0]);
  const above = Math.abs(d[0]) >= Math.abs(d[1]);
  words([mid[0] + (above ? 0 : .18), mid[1] + (above ? .18 : 0), mid[2]], above ? "top" : "right");
}
