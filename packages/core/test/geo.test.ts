import assert from "node:assert/strict";
import { test } from "node:test";
import * as G from "../src/geo.ts";
import { cross, sub } from "../src/math.ts";
import { apply, along, compose, invert, mul } from "../src/math.ts";

const TAU = Math.PI * 2;
/** Volume from the surface, and how many triangles look the wrong way. */
function audit(g: G.Geo) {
  let v = 0;
  let wrong = 0;
  const p = (i: number) => [g.c[i * 3], g.c[i * 3 + 1], g.c[i * 3 + 2]];
  for (let k = 0; k < g.i.length; k += 3) {
    const [a, b, c] = [p(g.i[k]), p(g.i[k + 1]), p(g.i[k + 2])];
    const [u, w] = [b.map((x, i) => x - a[i]), c.map((x, i) => x - a[i])];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    v += (a[0] * n[0] + a[1] * n[1] + a[2] * n[2]) / 6;
    if (Math.hypot(...n) < 1e-9) continue;
    const m = [0, 1, 2].map((i) => g.n[g.i[k] * 3 + i] + g.n[g.i[k + 1] * 3 + i] + g.n[g.i[k + 2] * 3 + i]);
    if (m[0] * n[0] + m[1] * n[1] + m[2] * n[2] < 0) wrong++;
  }
  return { v, wrong };
}
const near = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);

test("shapes enclose the right volume and face outwards", () => {
  const cases: [string, G.Geo, number, number][] = [
    ["box", G.box(), 1, 1e-6],
    ["rod", G.rod(64), Math.PI / 4, 0.003],
    ["ball", G.ball(48), Math.PI / 6, 0.005],
    ["cone", G.cone(64), Math.PI / 12, 0.002],
    ["pipe", G.lathe([[0.5, 0], [1, 0], [1, 2], [0.5, 2], [0.5, 0]], 0, TAU, 128), Math.PI * 1.5, 0.01],
    ["pipe, other way round", G.lathe([[0.5, 0], [0.5, 2], [1, 2], [1, 0], [0.5, 0]], 0, TAU, 128), Math.PI * 1.5, 0.01],
    ["quarter disc", G.lathe([[0, 0], [1, 0], [1, 1], [0, 1]], 0.3, TAU / 4, 128), Math.PI / 4, 0.005],
    ["plate with a hole", G.extrude(G.rect(2, 1, 0, 1), [G.circle(0.3, 0, 0.2, 64)], 0.001), (2 - Math.PI * 0.04) * 0.001, 1e-6],
    ["wire", G.wire([[0, 0, 0], [0, 1, 0], [0, 2, 0]], 48, 0.1, false), Math.PI * 0.02, 0.001],
  ];
  for (const [name, g, v, tol] of cases) {
    const a = audit(g);
    assert.equal(a.wrong, 0, `${name}: ${a.wrong} triangles look inwards`);
    near(a.v, v, tol);
  }
  assert.equal(audit(G.coil(8, 8, 20)).wrong, 0);
  assert.equal(audit(G.extrude(G.link(2, 0.3, 0.2, 16), [G.circle(0, 0, 0.1, 24), G.circle(2, 0, 0.08, 24)], 0.2)).wrong, 0);
});

test("matrices", () => {
  const m = compose([1, 2, 3], [0.3, -0.7, 1.1], [2, 3, 0.5]);
  const id = mul(m, invert(m));
  id.forEach((v, i) => near(v, i % 5 === 0 ? 1 : 0, 1e-12));
  for (const axis of [0, 1, 2] as const) {
    const a = along([1, 1, 1], [0.2, -3, 1], axis, [1, 1, 1]);
    const e = [0, 0, 0];
    e[axis] = 1;
    const q = apply(a, e[0], e[1], e[2]);
    const l = Math.hypot(0.2, 3, 1);
    near(q[0], 1 + 0.2 / l, 1e-12);
    near(q[1], 1 - 3 / l, 1e-12);
    const det = a[0] * (a[5] * a[10] - a[6] * a[9]) - a[4] * (a[1] * a[10] - a[2] * a[9]) + a[8] * (a[1] * a[6] - a[2] * a[5]);
    near(det, 1, 1e-12);
  }
});

/** The normal of every triangle points the way its corners say. */
function outward(g: G.Geo): boolean {
  const v = (a: Float32Array, i: number) => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]] as [number, number, number];
  for (let k = 0; k < g.i.length; k += 3) {
    const [a, b, c] = [g.i[k], g.i[k + 1], g.i[k + 2]];
    const f = cross(sub(v(g.c, b), v(g.c, a)), sub(v(g.c, c), v(g.c, a)));
    const n = v(g.n, a);
    if (Math.hypot(...f) > 1e-9 && f[0] * n[0] + f[1] * n[1] + f[2] * n[2] <= 0) return false;
  }
  return true;
}
test("a sweep keeps its outside outside, on a bend and with a twist", () => {
  const I: [number, number][] = [[-1, -1], [1, -1], [1, -0.8], [0.1, -0.8], [0.1, 0.8], [1, 0.8], [1, 1], [-1, 1], [-1, 0.8], [-0.1, 0.8], [-0.1, -0.8], [-1, -0.8]];
  for (const outline of [I, [...I].reverse(), G.refine(I, 8)]) {
    const path = Array.from({ length: 21 }, (_, k) => [k, Math.sin(k / 6) * 3, k / 5] as [number, number, number]);
    for (const twist of [0, 0.02]) {
      const g = G.sweep(outline, path, path.map((_, k) => k * twist), path.map(() => 1));
      assert.ok(outward(g));
      assert.ok(outward(G.mirrored(g)));
    }
  }
});
test("a mirrored shape is the same shape in the mirror", () => {
  const g = G.lathe([[0, 0], [1, 0], [0.5, 2], [0, 2]], 0, Math.PI * 2, 24);
  const m = G.mirrored(g);
  assert.equal(m.c[2], -g.c[2]);
  assert.ok(outward(g) && outward(m));
  assert.equal(G.mirrored(g), m);
});

test("the faces of a closed shape cover it and look outwards", () => {
  const shapes = { ball: G.ball(14), rod: G.rod(12), wire: G.wire([[0, 0, 0], [1, 0, 0], [2, 1, 0]], 8, 0.1, false), ring: G.wire([[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], 8, 0.1, true) };
  for (const [name, g] of Object.entries(shapes)) {
    const sum = [0, 0, 0];
    let volume = 0;
    for (const [loop] of g.faces) {
      const p = loop.map((i) => [g.c[i * 3], g.c[i * 3 + 1], g.c[i * 3 + 2]]);
      p.forEach((a, i) => {
        const b = p[(i + 1) % p.length];
        const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        n.forEach((v, k) => { sum[k] += v / 2; });
        volume += (n[0] * p[0][0] + n[1] * p[0][1] + n[2] * p[0][2]) / 6;
      });
    }
    // The areas of a shape without a hole add up to nothing
    assert.ok(Math.hypot(...sum) < 1e-4, `${name} is open: ${sum}`);
    assert.ok(volume > 0, `${name} is turned inside out`);
  }
});
test("a sharp box has few triangles, with the same corners and with normals that look out", () => {
  const [a, b] = [G.cube(), G.box()];
  assert.equal(a.i.length, 36);
  const far = (g: G.Geo) => [0, 1, 2].map((k) => Math.max(...[...g.c].filter((_, i) => i % 3 === k)));
  assert.deepEqual(far(a), far(b));
  for (let t = 0; t < a.i.length; t += 3) {
    const [p, q, r] = [0, 1, 2].map((k) => [...a.c.slice(a.i[t + k] * 3, a.i[t + k] * 3 + 3)]);
    const [u, v] = [q.map((x, k) => x - p[k]), r.map((x, k) => x - p[k])];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const own = [...a.n.slice(a.i[t] * 3, a.i[t] * 3 + 3)];
    assert.ok(n[0] * own[0] + n[1] * own[1] + n[2] * own[2] > 0.99 && n[0] * p[0] + n[1] * p[1] + n[2] * p[2] > 0);
  }
});
