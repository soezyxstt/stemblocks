/**
 * The painter leaves out the back of every solid, so a shape that says `solid` and is not closed, or whose
 * triangles are the wrong way round, loses a part of itself. This draws every type of every vocabulary and looks.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import * as G from "../src/geo.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";
import type { Fields } from "../src/form.ts";
import { VOCABS } from "../src/vocabularies.ts";

/**
 * What is wrong with a solid, or nothing. For a closed surface the areas of its triangles add up to nothing, and
 * place times area adds up to the volume along each axis and to nothing across them. A missing end shows in
 * one of the two. Corners need not meet corners for this, as they do when edges are matched.
 */
function fault(g: G.Geo, edge = 0): string {
  const [f, d] = g.inset ? [1 - 2 * edge, edge] : [1, 0];
  const p = (i: number, k: number) => g.c[i * 3 + k] * f + g.n[i * 3 + k] * d;
  const sum = [0, 0, 0];
  const m = Array.from({ length: 9 }, () => 0);
  let [all, turned, far] = [0, 0, 0];
  for (let t = 0; t < g.i.length; t += 3) {
    const v = [g.i[t], g.i[t + 1], g.i[t + 2]];
    const [a, b, c] = v.map((i) => [p(i, 0), p(i, 1), p(i, 2)]);
    const [u, w] = [b.map((x, k) => x - a[k]), c.map((x, k) => x - a[k])];
    const s = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const size = Math.hypot(...s);
    all += size;
    far = Math.max(far, Math.hypot(...a));
    if (s.reduce((q, x, k) => q + x * v.reduce((n, i) => n + g.n[i * 3 + k], 0), 0) < 0) turned += size;
    for (let j = 0; j < 3; j++) {
      sum[j] += s[j];
      for (let k = 0; k < 3; k++) m[j * 3 + k] += ((a[j] + b[j] + c[j]) / 3) * s[k];
    }
  }
  const volume = (m[0] + m[4] + m[8]) / 3;
  if (!(volume > 0)) return "its triangles look inwards, or it encloses nothing";
  if (Math.hypot(...sum) > 1e-5 * all) return "it is open";
  if (m.some((x, i) => Math.abs(x - (i % 4 ? 0 : volume)) > 1e-3 * volume + 1e-6 * all * far)) return "it is open on two sides";
  // Where a thick jet bends sharply its skin folds, inside the liquid
  if (turned > 0.05 * all) return `${Math.round((100 * turned) / all)} % of it looks against its normals`;
  return "";
}

const doc = (nodes: object, mode = "3d") => ({ stem: 1, id: "closed", title: "Closed", about: "Solids.", view: { mode }, time: { duration: 1 }, nodes }) as unknown as StemDoc;
let seen = 0;
function look(name: string, d: StemDoc, bad: string[]) {
  const s = new Stem(d, { calm: true });
  s.sim.at(0.37);
  for (const it of s.items()) {
    if (it.t !== "mesh" || !it.geo.solid || it.geo.hull) continue;
    seen++;
    const why = fault(it.geo, it.b[0]);
    if (why) bad.push(`${name}, ${it.node}: ${why}`);
  }
}

test("a solid with a missing part is found", () => {
  const box = G.cube();
  assert.equal(fault(box), "");
  const without = (...sides: number[]) => ({ ...box, i: box.i.filter((_, k) => !sides.includes(Math.floor(k / 6))) });
  assert.match(fault(without(0)), /open/);
  assert.match(fault(without(0, 3)), /open on two sides/);
  assert.match(fault({ ...box, i: box.i.map((_, k) => box.i[k - (k % 3) + 2 - (k % 3)]) }), /inwards/);
  assert.match(fault({ ...box, n: box.n.map((x) => -x) }), /against its normals/);
});

test("every solid that a vocabulary draws is closed and looks outwards", () => {
  const bad: string[] = [];
  for (const v of VOCABS) for (const [type, t] of Object.entries(v.types)) {
    const more: Record<string, unknown> = {};
    if ((t.fields as Fields).from?.req) more.from = [0, 0, 0];
    if ((t.fields as Fields).to?.req) more.to = [1.5, 1, 0];
    look(type, doc({ x: { type, ...more, ...t.start }, ...t.with }), bad);
  }
  assert.ok(seen > 300, `only ${seen} solids were drawn`);
  assert.deepEqual(bad, []);
});

test("so are the ones that a setting changes", () => {
  const bad: string[] = [];
  look("waves", doc({ x: { type: "bucket", level: 0.5, wave: "0.05*sin(8*px)" } }), bad);
  look("a small cell", doc({ x: { type: "livingCell", volume: 0.3 } }), bad);
  look("a flat layer", doc({ x: { type: "stratum", kind: "sand" }, y: { type: "water", at: [0, 3, 0] } }, "2d"), bad);
  // Thinner than the chamfer of its edges
  look("a film", doc({ x: { type: "extrude", curve: { over: { u: [0, 2, 65] }, at: ["u < 1 ? 12*u : 12*(2 - u)", "u < 1 ? 0 : 0.004 + 0.1*sin(3*u)^2"] }, depth: 0.05 } }), bad);
  assert.deepEqual(bad, []);
});
