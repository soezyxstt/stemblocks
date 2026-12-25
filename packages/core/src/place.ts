/** Where nodes and their ports are, and the ways of pipes and wires between them. */
import type { Env, Fn } from "./expr.ts";
import { along, apply, compose, ident, invert, len, mul, sub, turn, unit, type M4, type V3 } from "./math.ts";
import type { CNode, End, Props } from "./vocab.ts";

export const v3 = (f: Fn[], e: Env): V3 => [f[0](e), f[1](e), f[2](e)];

// ------------------------------------------------------------------ ways

/** A point at a distance along a way, and the direction there. */
export function onWay(way: readonly V3[], s: number): { at: V3; dir: V3 } {
  for (let k = 1; k < way.length; k++) {
    const d = sub(way[k], way[k - 1]);
    const l = len(d);
    if (s <= l || k === way.length - 1) return { at: way[k - 1].map((v, i) => v + (d[i] / (l || 1)) * Math.min(s, l)) as V3, dir: unit(d) };
    s -= l;
  }
  return { at: way[0], dir: [1, 0, 0] };
}
export const lengthOf = (way: readonly V3[]) => way.reduce((s, q, k) => (k ? s + len(sub(q, way[k - 1])) : 0), 0);
/** One way through several, each turned so that it starts where the one before it ended. */
export function joined(ways: readonly V3[][]): V3[] {
  const out: V3[] = [];
  ways.forEach((w, k) => {
    const [a, b] = [w[0], w.at(-1)!];
    const next = ways[k + 1];
    const gap = (p: V3, q: V3[]) => Math.min(len(sub(p, q[0])), len(sub(p, q.at(-1)!)));
    const turned = out.length ? len(sub(out.at(-1)!, b)) < len(sub(out.at(-1)!, a)) - 1e-9 : !!next && gap(a, next) < gap(b, next) - 1e-9;
    for (const q of turned ? [...w].reverse() : w) if (!out.length || len(sub(q, out.at(-1)!)) > 1e-9) out.push(q);
  });
  return out;
}

// ------------------------------------------------------------------ places

/** The place and turn of a node inside its group, or null when it has none. It may be written into `into`, which must start as `ident()`. */
export function own(p: Props, e: Env, explode = 0, into?: M4): M4 | null {
  const m = stand(p, e, explode, into);
  if (p.layout !== "table") return m;
  // Lies down on the way from the flat view to the others
  const a = (1 - (e.flat ?? 0)) * -Math.PI / 2;
  const w = compose([0, 0, 0], [a, 0, 0], [1, 1, 1]);
  return m ? mul(m, w) : w;
}
function stand(p: Props, e: Env, explode: number, into?: M4): M4 | null {
  const at: V3 = p.at ? [p.at[0](e), p.at[1](e), p.at[2](e)] : [0, 0, 0];
  if (explode && p.explode) for (let i = 0; i < 3; i++) at[i] += (p.explode as Fn[])[i](e) * explode;
  if (p.aim || p.rot || p.scale) {
    const s: V3 = !p.scale ? [1, 1, 1] : Array.isArray(p.scale) ? [p.scale[0](e), p.scale[1](e), p.scale[2](e)] : [p.scale(e), p.scale(e), p.scale(e)];
    const r: V3 = p.rot ? [p.rot[0](e), p.rot[1](e), p.rot[2](e)] : [0, 0, 0];
    return p.aim ? mul(along(at, [p.aim[0](e), p.aim[1](e), p.aim[2](e)], 0, [1, 1, 1]), compose([0, 0, 0], r, s)) : compose(at, r, s);
  }
  if (!(at[0] || at[1] || at[2])) return null;
  const m = into ?? ident();
  m[12] = at[0];
  m[13] = at[1];
  m[14] = at[2];
  return m;
}
/** The place of a node in the scene. Only for nodes that are not repeated. */
export function matrixOf(node: CNode, e: Env): M4 {
  let m = ident();
  for (const c of node.chain) {
    for (const l of c.lets) e[l.slot] = l.f(e);
    const w = own(c.p, e);
    if (w) m = mul(m, w);
  }
  return m;
}
/** Parts around a rectangle, clockwise from the middle of the left side. Each one points along the way round. */
export function loopPlaces(n: number, w: number, h: number): { at: V3; dir: string }[] {
  const sides: number[][] = [[], [], [], []];
  for (let i = 0; i < n; i++) sides[Math.floor(((i / n + 1 / 8) % 1) * 4 + 1e-9)].push(i);
  const out: { at: V3; dir: string }[] = [];
  sides.forEach((all, s) => all.forEach((i, k) => {
    const f = (k + 1) / (all.length + 1) - 0.5;
    const at = [[-w / 2, f * h], [f * w, h / 2], [w / 2, -f * h], [-f * w, -h / 2]][s] as [number, number];
    out[i] = { at: [...at, 0], dir: ["up", "right", "down", "left"][s] };
  }));
  return out;
}
export function portsOf(n: CNode): readonly string[] {
  return n.vocab?.ports?.(n) ?? (n.p.from && n.p.to ? ["from", "to"] : []);
}
/** A node or one of its ports, seen from the group `from`. */
export function placeOf(node: CNode, port: string | undefined, e: Env, from?: CNode): End {
  const { p, vocab } = node;
  let here = vocab?.place?.(node, port, e);
  if (!here && p.from && p.to) {
    if (port === "from" || port === "to") here = { at: v3(p[port], e), loose: true };
    else {
      const way = vocab?.way?.(node, e);
      if (way) here = { at: onWay(way, lengthOf(way) / 2).at };
      else {
        const [a, b] = [v3(p.from, e), v3(p.to, e)];
        here = { at: a.map((v, i) => (v + b[i]) / 2) as V3 };
      }
    }
  }
  here ??= { at: [0, 0, 0] };
  // Inside the same group only the node itself counts
  let m = node.parent === from ? (own(p, e) ?? ident()) : matrixOf(node, e);
  if (node.parent === from) for (const l of node.lets) e[l.slot] = l.f(e);
  if (node.parent !== from && from) m = mul(invert(matrixOf(from, e)), m);
  return { at: apply(m, ...here.at), out: here.out && unit(turn(m, ...here.out)), loose: here.loose, r: here.r !== undefined ? here.r * len(turn(m, 1, 0, 0)) : undefined };
}
/** An end that a field gives. When it names a port, the way out of that part comes with it. */
export const endOf = (f: Fn[] & { out?: () => V3 | undefined; loose?: () => boolean | undefined }, e: Env): End => ({ at: [f[0](e), f[1](e), f[2](e)], out: f.out?.(), loose: f.loose?.() });
/** The way of a wire, pipe or part between two ends, in its own group. Null for anything else. */
export function wayOf(n: CNode, e: Env): V3[] | null {
  return n.vocab?.way?.(n, e) ?? (n.p.from && n.p.to ? [endOf(n.p.from, e).at, endOf(n.p.to, e).at] : null);
}
/** The way through several parts and wires, in the group of the node that names them in `along`. */
export function alongOf(node: CNode, e: Env, flat: number): V3[] {
  const names = node.raw.along as unknown[];
  return joined((node.p.along as (Fn[] & { node?: CNode })[]).map((f, i): V3[] => {
    const to = typeof names[i] === "string" && !(names[i] as string).includes(".") ? f.node : undefined;
    const way = to && wayOf(to, e);
    if (!way) {
      const [q, port] = String(names[i]).split(".");
      const after = String(names[i + 1]).split(".");
      const inner = (f.node && port && after[0] === q && after[1] && f.node.vocab?.through?.(f.node, port, after[1], e, flat)) || [];
      const m = f.node && inner.length ? mul(node.parent ? invert(matrixOf(node.parent, e)) : ident(), matrixOf(f.node, e)) : undefined;
      return [v3(f, e), ...inner.map((v) => apply(m!, ...v))];
    }
    if (to.parent === node.parent) return way;
    const m = mul(node.parent ? invert(matrixOf(node.parent, e)) : ident(), to.parent ? matrixOf(to.parent, e) : ident());
    return way.map((q) => apply(m, ...q));
  }));
}
