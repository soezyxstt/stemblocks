/**
 * The edge of a pinned part where the live scene covers it. A part that lies inside another one would
 * not be seen at all. It is dashed, as the pinned curve in a chart, and cased, so that it reads on any metal.
 */
import type { Camera } from "./camera.ts";
import type { Geo } from "./geo.ts";
import type { Theme } from "./look.ts";
import { apply, invert, type M4 } from "./math.ts";
import type { Item, LineItem, MeshItem } from "./scene.ts";

/** Two corners and the one or two faces that meet there, four numbers for each edge */
type Edges = { at: Float64Array; ends: Int32Array; face: Float64Array };
const MOST = 9000;
const known = new WeakMap<Geo, Edges | null>();

function edgesOf(g: Geo): Edges | null {
  let out = known.get(g);
  if (out !== undefined) return out;
  if (g.i.length > MOST * 3) out = null;
  else {
    // Corners are there once for each face that meets in them, with other normals
    const near = 1e-4 * (g.r || 1);
    const ids = new Map<string, number>();
    const at: number[] = [];
    const id = Int32Array.from({ length: g.c.length / 3 }, (_, k) => {
      const p = [g.c[k * 3], g.c[k * 3 + 1], g.c[k * 3 + 2]];
      const key = p.map((v) => Math.round(v / near)).join();
      let n = ids.get(key);
      if (n === undefined) {
        ids.set(key, (n = at.length / 3));
        at.push(...p);
      }
      return n;
    });
    const face: number[] = [];
    const edges = new Map<string, number[]>();
    for (let k = 0; k < g.i.length; k += 3) {
      const t = [id[g.i[k]], id[g.i[k + 1]], id[g.i[k + 2]]];
      if (t[0] === t[1] || t[1] === t[2] || t[2] === t[0]) continue;
      const [a, b, c] = t.map((q) => at.slice(q * 3, q * 3 + 3));
      const [u, v] = [b, c].map((q) => q.map((x, i) => x - a[i]));
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const f = face.length / 4;
      face.push(...n, -(n[0] * a[0] + n[1] * a[1] + n[2] * a[2]));
      for (const [p, q] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) {
        const key = p < q ? `${p},${q}` : `${q},${p}`;
        const e = edges.get(key);
        if (!e) edges.set(key, [p, q, f, -1]);
        else if (e[3] < 0) e[3] = f;
      }
    }
    out = { at: Float64Array.from(at), ends: Int32Array.from([...edges.values()].flat()), face: Float64Array.from(face) };
  }
  known.set(g, out);
  return out;
}

/** The outline of one copy as this eye sees it: ways through the edges between a face that shows and one that does not. */
export function outline(g: Geo, m: M4, eye: readonly [number, number, number]): number[][] {
  const E = edgesOf(g);
  if (!E) return [];
  const [x, y, z] = apply(invert(m), ...(eye as [number, number, number]));
  const { at, ends, face } = E;
  const seen = (f: number) => face[f * 4] * x + face[f * 4 + 1] * y + face[f * 4 + 2] * z + face[f * 4 + 3] > 0;
  const next = new Map<number, number[]>();
  const join = (a: number, b: number) => {
    const l = next.get(a);
    if (l) l.push(b);
    else next.set(a, [b]);
  };
  for (let k = 0; k < ends.length; k += 4) {
    if (ends[k + 3] >= 0 && seen(ends[k + 2]) === seen(ends[k + 3])) continue;
    join(ends[k], ends[k + 1]);
    join(ends[k + 1], ends[k]);
  }
  const out: number[][] = [];
  const drop = (a: number, b: number) => {
    const l = next.get(a)!;
    l.splice(l.indexOf(b), 1);
    if (!l.length) next.delete(a);
  };
  // Open ways first, from their ends. What is left goes round
  const starts = [...next.keys()].filter((a) => next.get(a)!.length === 1);
  for (let a = starts.pop(); a !== undefined || next.size; a = starts.pop()) {
    let here = a ?? next.keys().next().value!;
    if (!next.has(here)) continue;
    const way: number[] = [];
    const put = (q: number) => way.push(...apply(m, at[q * 3], at[q * 3 + 1], at[q * 3 + 2]));
    put(here);
    for (let l = next.get(here); l; l = next.get(here)) {
      const to = l[0];
      drop(here, to);
      drop(to, here);
      put(to);
      here = to;
    }
    out.push(way);
  }
  return out;
}

const PAGE = { light: [0.92, 0.92, 0.92], dark: [0.012, 0.012, 0.012] } as const;
/** The outlines of pale parts, for painters that know what covers a line. */
export function outlines(pale: readonly Item[], cam: Camera, theme: Theme): LineItem[] {
  const out: LineItem[] = [];
  const page = PAGE[theme.dark ? "dark" : "light"];
  const ink = theme.tones.ink;
  // On a small dot the dashes would be larger than the dot
  const least = cam.width * 0.03;
  for (const it of pale) {
    if (it.t !== "mesh") continue;
    const { turn } = it;
    const by = turn?.by ?? 1;
    for (let k = 0; k < it.n; k++) for (const way of outline(it.geo, Float64Array.from((it as MeshItem).m.subarray(k * 16, k * 16 + 16)), cam.eye)) {
      const p = Float32Array.from(way);
      if (!wider(p, least)) continue;
      const more = { t: "line", node: it.node, p, pale: true, behind: true, turn } as const;
      out.push({ ...more, c: [page[0], page[1], page[2], 0.5 * by], width: 3.5, dash: false }, { ...more, c: [ink[0], ink[1], ink[2], 0.9 * by], width: 1.5, dash: 0.7 });
    }
  }
  return out;
}
const wider = (p: Float32Array, least: number): boolean => {
  for (let k = 3; k < p.length; k += 3) if (Math.hypot(p[k] - p[0], p[k + 1] - p[1], p[k + 2] - p[2]) > least) return true;
  return false;
};
