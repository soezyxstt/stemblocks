import { algorithms, frameAt, type Run } from "./algorithms.ts";
import type { Kit } from "./circuit.ts";
import type { Env, Fn } from "./expr.ts";
import * as G from "./geo.ts";
import { colorAt, rgb, painted, type MapName, type Tone } from "./look.ts";
import { along, clamp, compose, len, mul, sub, unit, type V3 } from "./math.ts";
import { expr, f, list, MAPS, node, one, place, req, TONES } from "./form.ts";
import type { Part } from "./text.ts";
import type { SceneNode } from "./types.ts";
import type { Vocab, Words } from "./vocab.ts";

const mix = (a: V3, b: V3, t: number): V3 => [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
const paper = [rgb("#eeeeec"), rgb("#323437")];
export const GRAPH = new Set(["vertex", "edge", "array", "token", "grid"]);

/** Rank a DAG by longest path. A cycle starts a fresh traversal in document order. */
export function graphLayout(nodes: Record<string, SceneNode>) {
  const radii = new Map<string, number>();
  const positions = new Map<string, V3>();
  const bends = new Map<string, number>();
  const entries = Object.entries(nodes);
  for (const [id, group] of entries) {
    if (group.type !== "group" || (!group.run && !["tree", "layered", "circle"].includes(String(group.layout)))) continue;
    const names = entries.filter(([, n]) => n.in === id && n.type === "vertex").map(([k]) => k);
    for (const k of names) radii.set(k, Math.min(.67, (group.run ? .38 : .23) + names.length * .027));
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
    if (group.layout === "tree") {
      for (let i = rows.length - 2; i >= 0; i--) for (const k of rows[i]) {
        const kids = children.get(k)!;
        if (kids.length) positions.get(k)![0] = (positions.get(kids[0])![0] + positions.get(kids.at(-1)!)![0]) / 2;
      }
    }
  }
  for (const [id, n] of entries) {
    if (n.type !== "edge") continue;
    radii.set(id, radii.get(String(n.from)) ?? .35);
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
  return { positions, bends, radii };
}

type Link = { from: Fn[]; to: Fn[]; bend?: Fn; weight?: Fn; radius?: number };
export function edgePath(p: Link, e: Env): V3[] {
  const read = (v: Fn[]): V3 => [v[0](e), v[1](e), v[2](e)];
  const a = read(p.from), b = read(p.to);
  const d = sub(b, a), l = len(d);
  if (l < 1e-6) {
    const [x,y,z] = a, radius = p.radius ?? .35;
    return [[x-.8*radius,y+.6*radius,z],[x-.85,y+1,z],[x,y+1.45,z],[x+.85,y+1,z],[x+.8*radius,y+.6*radius,z]];
  }
  const h = p.bend?.(e) ?? 0;
  const mid = mix(a,b,.5);
  mid[0] -= d[1]*h/l;
  mid[1] += d[0]*h/l;
  const trim = (q: V3) => mix(q,mid,Math.min(.85,(p.radius ?? .35)/len(sub(mid,q))));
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

type Props = Partial<Link> & {
  algorithm?: Run; progress?: Fn; named?: boolean; distance?: Fn; weight?: Fn; count?: Fn;
  rows?: string[]; columns?: string[]; indices?: number[]; value?: Fn; numbers?: boolean;
  range?: Fn[]; map?: MapName; depends?: Fn[][]; current?: Fn | Fn[]; visited?: Fn; directed?: boolean; route?: Link; s?: Fn; values?: Fn[]; swap?: Fn[]; head?: Fn; tail?: Fn; tone?: Tone };
const number = (v: number) => v === Infinity ? "∞" : Number.isInteger(v) ? String(v) : Number.isFinite(v) ? String(+v.toPrecision(4)) : "";
export function drawGraph(type: string, p: Props, kit: Kit, value: (key: string, at: V3, text: string, tone?: Tone) => void) {
  const { e, m, theme, flat, alpha, put, words, sides } = kit;
  const run = p.algorithm, step = Math.max(0, p.progress?.(e) || 0);
  const frame = run && frameAt(run.trace(e),step);
  const index = run?.index ?? -1;
  const active = frame && (type === "edge" ? frame.edge : frame.current) === index;
  const chosen = frame && (type === "edge" ? frame.tree.includes(index) : frame.done[index]);
  const tone = active || (typeof p.current === "function" && p.current(e)) ? "accent" : chosen || p.visited?.(e) ? "reaction" : p.tone ?? (type === "token" ? "accent" : "ink");
  const skin = { ...painted, glow: flat };
  const depth = .24 - flat*.21;
  const round = G.rod(sides(32,64));
  const body = (at: V3, box: boolean, outline: Tone = tone) => {
    const shape = box ? G.box() : round;
    const face = (w: number, z: number, colour?: Tone) => {
      const q: V3 = [at[0],at[1],z];
      put(shape,mul(m,box ? compose(q,[0,0,0],[w,w,depth]) : along(q,[0,0,1],1,[w,depth,w])),alpha,box ? .035 : 0,skin,colour ? theme.tones[colour] : paper[Number(theme.dark)]);
    };
    const width = box ? 1 : 2*(p.radius ?? .35);
    face(width,0,outline);
    face(width-.07,.012);
  };
  const stroke = (a: V3,b: V3, colour: Tone, arrow = false) => {
    const d = sub(b,a), l = len(d);
    if (l < 1e-6) return;
    const w = arrow ? .16 : .033;
    put(arrow ? G.cone(16) : G.rod(10),mul(m,along(arrow ? a : mix(a,b,.5),unit(d),1,[w,l,w])),alpha,0,skin,theme.tones[colour]);
  };
  if (type === "vertex") {
    body([0,0,0],false);
    const distance = p.distance?.(e) ?? (run?.kind === "kruskal" ? undefined : frame?.values[index]);
    if (distance !== undefined && !p.named) {
      const offset = Math.min((p.radius ?? .35)*.49, kit.u*2.75);
      words([0,offset,.16],"center");
      return value("distance",[0,-offset,.16],number(distance));
    }
    return words([0,0,.16],"center");
  }
  if (type === "grid") {
    const rows = p.rows!, columns = p.columns!, [i,j] = p.indices!;
    const at = (r: number, c: number): V3 => [(c-(columns.length-1)/2)*1.3, ((rows.length-1)/2-r)*1.3, .16];
    const current = Array.isArray(p.current) ? p.current.map(f => f(e)) : [];
    const lo = p.range?.[0](e) ?? 0, hi = p.range?.[1](e) ?? 1;
    rows.forEach((name,r) => { if (name) value("r"+r,at(r,-1),name); });
    columns.forEach((name,c) => { if (name) value("c"+c,at(-1,c),name); });
    for (let r = 0; r < rows.length; r++) for (let c = 0; c < columns.length; c++) {
      e[i] = r;
      e[j] = c;
      const v = p.value!(e), q = at(r,c);
      const mark = current[0] === r && current[1] === c;
      if (mark) put(G.box(),mul(m,compose([q[0],q[1],-.025],[0,0,0],[1.29,1.29,depth])),alpha,0,skin,theme.tones.accent);
      const colour = Number.isFinite(v) ? colorAt(p.map ?? "depth",(v-lo)/(hi-lo)) : paper[Number(theme.dark)];
      put(G.box(),mul(m,compose([q[0],q[1],0],[0,0,0],[1.12,1.12,depth])),alpha,0,skin,colour);
      if (p.numbers !== false && Number.isFinite(v)) value(r+"."+c,q,number(v));
    }
    if (current.length) for (const pair of p.depends ?? []) {
      const a = at(pair[0](e),pair[1](e)), b = at(current[0],current[1]);
      const l = len(sub(a,b));
      if (l < 1) continue;
      const base = mix(b,a,.65/l);
      stroke(mix(a,b,.38/l),base,"ink");
      stroke(base,mix(b,a,.37/l),"ink",true);
    }
    return words(at(-2,(columns.length-1)/2),"center");
  }
  if (type === "array") {
    const swap = frame?.swap ? [...frame.swap,step%1] : p.swap?.map(f => f(e));
    const n = frame?.values.length ?? clamp(Math.floor(p.count?.(e) ?? p.values!.length),1,p.values!.length);
    // Keep the address visible while its contents travel.
    if (swap) for (let k = 0; k < 2; k++) {
      const index = swap[k];
      if (!Number.isInteger(index) || index < 0 || index >= n) continue;
      const x = cellAt(index, n)[0];
      const z = -depth * .6;
      kit.line([x-.5,-.5,z, x+.5,-.5,z, x+.5,.5,z, x-.5,.5,z, x-.5,-.5,z], alpha*.65, 1.5, "muted");
    }
    for (let i = 0; i < n; i++) {
      const q = cellAt(i,n,swap);
      const compared = frame?.pair?.includes(i) || frame?.current === i;
      const moving = swap && (swap[0] === i || swap[1] === i);
      body(q,true,compared ? "accent" : moving ? "velocity" : frame?.done[i] ? "reaction" : p.tone ?? "ink");
      const v = frame?.values[i] ?? p.values![i](e);
      if (Number.isFinite(v)) value("cell"+i,[q[0],q[1],.16],number(v));
    }
    for (const sign of [1,-1]) {
      const index = (sign === 1 ? p.head : p.tail)?.(e);
      if (index === undefined || !(index >= 0 && index <= n-1)) continue;
      const x = cellAt(index,n)[0];
      const y = sign*.6;
      const c = sign === 1 ? "accent" : "velocity";
      stroke([x,y+.6*sign,-.16],[x,y+.25*sign,-.16],c);
      stroke([x,y+.28*sign,-.16],[x,y,-.16],c,true);
    }
    return words([0,swap || frame ? 1.95 : 1.34,0],"top");
  }
  if (type === "token" && !p.route) return;
  const path = edgePath(p.route ?? p as Link,e);
  const mid = path[path.length >> 1];
  if (type === "token" || (active && step%1)) {
    const fraction = type === "token" ? p.s!(e) : frame?.reverse ? 1-step%1 : step%1;
    const t = clamp(fraction,0,1)*(path.length-1);
    if (!Number.isFinite(t)) return;
    const i = Math.min(Math.floor(t),path.length-2);
    const at = mix(path[i],path[i+1],t-i);
    // Take the marker around the printed weight so neither disappears.
    if (p.weight || p.named || p.route?.weight) {
      const d = unit(sub(path.at(-1)!,path[0]));
      const lift = Math.max(.23,kit.u*3.5) * Math.max(0,1-len(sub(at,mid))/.55);
      at[0] += d[1]*lift;
      at[1] -= d[0]*lift;
    }
    at[2] += .15;
    put(G.ball(sides(16,32)),mul(m,compose(at,[0,0,0],[.32,.32,.32])),alpha,0,skin,theme.tones[tone]);
    if (type === "token") return words(at,"bottom");
  }
  const weight = p.weight?.(e);
  const gap = p.named || weight !== undefined ? Math.max(.13,kit.u*(number(weight ?? 0).length+1)*1.15) : 0;
  for (let i=1;i<path.length;i++) {
    let a = path[i-1], b = path[i];
    const cut = Math.min(.57,gap/len(sub(a,b)));
    if (a === mid) a = mix(a,b,cut);
    if (b === mid) b = mix(b,a,cut);
    if (p.directed && i === path.length-1) {
      const base = mix(b,a,Math.min(.9,.2/len(sub(b,a))));
      stroke(a,base,tone);
      stroke(base,b,tone,true);
    } else stroke(a,b,tone);
  }
  if (weight !== undefined && !p.named) value("weight",mid,number(weight));
  else words(mid,"center");
}

// ------------------------------------------------------------------ the vocabulary

/** Two vertices for a new edge */
const PAIR: Record<string, SceneNode> = { A: { type: "vertex", at: [-1.3, 0] }, B: { type: "vertex", at: [1.3, 0] } };

export const graphs: Vocab = {
  name: "Graphs and memory",
  turns: true,
  types: {
    vertex: { doc: "A graph node. Put it in a group with layout tree, layered or circle. Leave out at. Its name is the default label.", fields: {
      visited: expr("Nonzero marks a settled node"), current: expr("Nonzero highlights this node"), distance: expr("Value beside the name. A custom label replaces both"), tone: one(TONES),
    }, whole: true, start: { label: "A" } },
    edge: { doc: "Link two vertices by name. Routes around a middle vertex and separates opposite directions. A link to itself makes a loop.", fields: {
      from: req(place("Start vertex", { node: ["vertex"], here: true })), to: req(place("End vertex", { node: ["vertex"], here: true })), directed: f("bool","Arrow at the end"), weight: expr("Cost or probability, shown unless label is given"), bend: expr("Signed distance of the midpoint to the left of the straight line"), current: expr("Nonzero highlights this link"), tone: one(TONES),
    }, start: { from: "A", to: "B", directed: true }, with: PAIR },
    token: { doc: "A marker on an edge. Put both in the same group.", fields: { edge: req(node(["edge"], "Name of the edge", { here: true })), s: req(expr("From 0 at the start to 1 at the end")), tone: one(TONES), opacity: expr() }, start: { edge: "link", s: 0.5 }, with: { ...PAIR, link: { type: "edge", from: "A", to: "B", directed: true } } },
    array: { doc: "A row of memory cells. Address the first place as row.cell0. Use head alone for a stack or both pointers for a queue.", fields: {
      run: one(["bubble", "insertion", "selection", "quick", "merge", "binary"], "Sort or search. For row use row_steps(), row_comparisons(s), row_value(i,s) or row_found(s) for binary search"),
      step: expr("Comparison or move from zero, t by default. Fractions animate swaps"), count: expr("Use this many leading cells"), target: expr("Value to find with binary search on ascending values"),
      values: req(list(expr(),"One formula per cell. none leaves a blank",{ min: 1 })), head: expr("Index from zero, above the row"), tail: expr("Index below the row"), swap: list(expr(),"[first index, second index, progress from 0 to 1]. Keep values in their original order",{ min: 3, max: 3 }), tone: one(TONES),
    }, whole: true, start: { values: [4, 2, 6], head: 0 } },
    grid: { doc: "A table or image. Give the names of the rows and columns. The formula runs over i (row) and j (column), both from zero.", fields: {
      rows: req(list(f("string"), "Row names, empty strings hide them", { min: 1, max: 64 })),
      columns: req(list(f("string"), "Column names", { min: 1, max: 64 })),
      value: req(expr("Entry as a function of i and j, none for blank")), map: one(MAPS), range: f("span","Colour limits, [0,1] by default"), numbers: f("bool","False for an image"),
      current: f("point","Highlighted [row,column]"), depends: list(f("point"),"Arrows from these [row,column] addresses to current"),
    }, whole: true, counts: ["i", "j"], start: { rows: ["A", "B"], columns: ["X", "Y"], value: "i+j", range: [0,2] } },
  },
  layouts: {
    tree: { doc: "For vertex children, tree grows down, layered goes right and circle follows document order. Connect parents to children with edge." },
    layered: { doc: "" }, circle: { doc: "" },
  },
  group: {
    run: one(["bfs", "dfs", "dijkstra", "prim", "kruskal"], "Visit vertices in this group by named edges. Dijkstra needs nonnegative weights. Prim and Kruskal need undirected edges. For a group net use net_steps(), net_comparisons(s) and net_distance(i,s), with vertex index i from zero in document order"),
    start: node(["vertex"], "First vertex by default"),
    step: expr("Edge inspection number from zero, t by default. A fraction moves the token"),
  },
  model: algorithms,
  gives: ["steps", "comparisons", "distance", "value", "found"],
  plan: (doc) => {
    const { positions, bends, radii } = graphLayout(doc.nodes);
    return (id, raw) => ({
      ...raw, radius: radii.get(id),
      ...(raw.type === "vertex" && raw.at === undefined && positions.has(id) && { at: positions.get(id) }),
      ...(raw.type === "edge" && raw.bend === undefined && { bend: bends.get(id) ?? 0 }),
    });
  },
  compile: (n, c) => {
    const { type, raw, p, id } = n;
    if (type === "token") {
      const edge = String(raw.edge), link = c.doc.nodes[edge];
      if (link?.type !== "edge" || link.in !== n.parent?.id) c.err(c.path, "Name an edge in the same group");
      else p.route = c.follow(edge)?.p;
    }
    if (type === "grid") p.indices = ["i", "j"].map(k => n.scope.slots.get(k));
    const run = c.program.runs.get(id) as Run | undefined;
    if (run) {
      p.algorithm = run;
      p.progress = c.formula(run.step, c.path + ".step");
      run.deps.forEach(d => c.deps.add(d));
    }
    p.radius = raw.radius;
    p.named = raw.label !== undefined;
    if (type === "vertex") n.label ??= c.say(id, "label");
  },
  ports: (n) => n.type === "array" ? (n.p.values as Fn[]).map((_, i) => "cell" + i) : n.type === "edge" ? ["from", "to", "mid"] : undefined,
  place: ({ type, p }, port, e) => {
    if (type === "array" && port) return { at: cellAt(Number(port.slice(4)), p.count ? clamp(Math.floor(p.count(e)),1,p.values.length) : p.values.length) };
    if (type !== "edge" || port === "from" || port === "to") return;
    const path = edgePath({ from: p.from, to: p.to, bend: p.bend, radius: p.radius }, e);
    return { at: path[path.length >> 1] };
  },
  draw: ({ type, p }, kit) => {
    const size = !kit.small && type === "vertex" ? clamp((p.radius ?? .35) / (kit.u * 2.4), 1, 1.65) : undefined;
    const own = size === undefined ? kit : { ...kit, words: (at: V3, side: string) => kit.say(at, side, undefined, { size }) };
    drawGraph(type, p, own, (key, at, content, tone) => {
      const cache: Map<string, Words> = p.wordCache ??= new Map();
      let parts = cache.get(content);
      if (!parts) {
        if (cache.size >= 512) cache.clear();
        cache.set(content, parts = { "": [{ t: "text", s: content } satisfies Part] });
      }
      kit.say(at, "center", parts, { tone: tone ?? "ink", key, size });
    });
  },
};
