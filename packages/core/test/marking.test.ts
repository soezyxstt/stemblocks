import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { bars, layout, spot, stretches, under, type Chart } from "../src/chart.ts";
import { copyEnv } from "../src/expr.ts";
import { bandOf, fiveOf, marksOf, stemOf } from "../src/marking.ts";
import { samplePlot, stacks } from "../src/plot.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const base = { stem: 1, id: "x", title: "Test", about: "A test of charts.", time: { duration: 4 }, params: { a: { value: 1, min: -3, max: 3 } }, nodes: { s: { type: "sphere", r: 1 } } };
const make = (plots: object, more: object = {}, w = 400) => {
  const s = new Stem({ ...base, ...more, plots } as unknown as StemDoc);
  const charts = stacks(s.block.plots).flatMap((g) => layout(g.map((plot) => ({ plot, curves: samplePlot(plot, s.sim, copyEnv(s.env)) })), w, { doc: s.block.doc, locale: "en" }));
  return { s, charts };
};
const faults = (plots: object) => check({ ...base, plots }).issues.filter((i) => i.level === "error");
/** Area of an outline in the units of the axes. */
const size = (c: Chart, p: [number, number][]) => {
  const [kx, ky] = [(c.r - c.l) / (c.xAt(c.r) - c.xAt(c.l)), Math.abs(c.Y(1) - c.Y(0))];
  return Math.abs(p.reduce((n, [x, y], i) => n + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * y, 0) / 2) / kx / ky;
};

test("a shaded tail begins exactly at its limit and has the area of the tail", () => {
  const { charts: [c] } = make({ p: { over: { x: [-4, 4] }, y: [{ expr: "exp(-x^2/2)/sqrt(2*pi)" }, { expr: "exp(-x^2/2)/sqrt(2*pi)", to: 0, between: ["a", 4] }] } });
  const [p, ...rest] = bandOf(c, 1);
  assert.equal(rest.length, 0);
  assert.ok(Math.abs(Math.min(...p.map((q) => q[0])) - c.X(1)) < 1e-9);
  assert.ok(Math.abs(size(c, p) - 0.158624) < 2e-4, `${size(c, p)}`);
  assert.deepEqual(c.curves.x, [-4, 4], "a piece does not shrink the axis");
});
test("a region between limits that have crossed is empty", () => {
  const { charts: [c] } = make({ p: { over: { x: [0, 1] }, y: ["x", { expr: "x", to: 0, between: [0.8, 0.2] }] } });
  assert.deepEqual(bandOf(c, 1), []);
});
test("the scale has room for error bars, regions and values far out", () => {
  const { charts: [c, d, e] } = make({ p: { over: { k: [1, 3] }, y: [{ expr: "k", as: "dots", err: [1, 5], errX: 2 }] }, q: { over: { x: [0, 1] }, y: [{ expr: "x", to: 9 }, "x"] }, r: { over: { k: [0, 1] }, y: [{ expr: "i == 3 ? 40 : i", as: "boxes", sample: { i: 10 } }] } });
  assert.ok(c.curves.y[1] >= 8 && c.curves.y[0] <= 0 && c.curves.x[0] <= -1 && c.curves.x[1] >= 5);
  assert.ok(d.curves.y[1] >= 9);
  assert.ok(e.curves.y[1] >= 40);
});
test("error bars end at their values, and one that is cut has no cap there", () => {
  const { s, charts: [c, d] } = make({ p: { over: { k: [0, 2] }, y: [{ expr: "k", as: "dots", err: [0.5, 1] }] }, q: { over: { k: [0, 2] }, range: [0, 2], y: [{ expr: "k", as: "dots", err: 1 }] } });
  const lines = marksOf(c, 0, s.env).filter((m) => m.n === 1);
  assert.equal(lines.length, 3);
  assert.deepEqual(lines[0].p, [[c.X(1), c.Y(0.5)], [c.X(1), c.Y(2)]]);
  assert.equal(marksOf(d, 0, s.env).filter((m) => m.n === 2).length, 2);
});
test("a box: quartiles, whiskers within 1.5 boxes, and the rest outside", () => {
  const q = fiveOf([1, 2, 3, 4, 5, 6, 7, 8, 30, NaN]);
  assert.deepEqual([...q.five], [1, 3, 5, 7, 8]);
  assert.deepEqual(q.out, [30]);
  assert.ok(Number.isNaN(fiveOf([]).five[2]));
  assert.deepEqual([...fiveOf([4]).five], [4, 4, 4, 4, 4]);
});
test("a residual joins the dot and the fit, and bars may float", () => {
  const { s, charts: [c, d] } = make({ p: { over: { k: [0, 4] }, y: [{ expr: "k^2", as: "dots", to: "2*k" }] }, q: { over: { k: [1, 3] }, y: [{ expr: "k + 2", to: "k", as: "bars" }] } });
  const m = marksOf(c, 0, s.env).find((q) => q.n === 3)!;
  assert.deepEqual(m.p, [[c.X(3), c.Y(9)], [c.X(3), c.Y(6)]]);
  const b = bars(d, 0, s.env)[1];
  assert.ok(Math.abs(b[1] - d.Y(4)) < 1e-9 && Math.abs(b[3] - d.Y(2)) < 1e-9);
});
test("the second axis has its own scale, and charts below each other still line up", () => {
  const { charts: [c, d] } = make({ p: { y: [{ expr: "t" }, { expr: "1000*t", axis: "right", unit: "Pa" }] }, q: { under: "p", y: ["t"] } });
  assert.ok(c.y2 && Math.abs(c.y2.Y(4000) - c.Y(4)) < 1, "both fill the field");
  assert.ok(c.y2.ticks.length > 1 && c.y2.ticks.some((q) => q.v >= 1000));
  assert.deepEqual([c.l, c.r], [d.l, d.r]);
  assert.ok(Math.abs(spot(c, 2, 2000, 1)[1] - spot(c, 2, 2, 0)[1]) < 1);
});
test("round: the angle goes around, the value is the distance, and a hand gives the angle back", () => {
  const { charts: [c, d, e] } = make({
    p: { polar: true, over: { q: [0, "2*pi"] }, y: ["2*cos(q)"] },
    q: { polar: { zero: "top", clockwise: true }, over: { q: [0, "2*pi"] }, range: [-40, 0], y: [{ expr: "-20" }, { expr: "-90" }] },
    r: { polar: true, over: { k: [0, 3] }, x: "k*pi/2", y: [{ expr: "k + 1", as: "stems" }] },
  });
  const { cx, cy, R } = c.round!;
  assert.equal(c.curves.y[1], 2);
  // r = 2 cos q is a circle around (1, 0), and its negative half lies on it as well
  for (const [x, y] of stretches(c, 0).flatMap((q) => q.p)) assert.ok(Math.abs(Math.hypot(x - cx - R / 2, y - cy) - R / 2) < 1e-6);
  const near = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${a} ${b}`));
  const o = d.round!;
  near(o.at(0, 0), [o.cx, o.cy - o.R]);
  near(o.at(Math.PI / 2, -20), [o.cx + o.R / 2, o.cy]);
  near(o.at(1, -90), [o.cx, o.cy]);
  for (const a of [0.3, 3, 5, 9]) assert.ok(Math.abs(under(d, ...o.at(a, -10), a + 0.2) - a) < 1e-9);
  near(stemOf(e, 0, 1).foot, [e.round!.cx, e.round!.cy]);
});
test("a round curve that leaves a fixed rim ends on it", () => {
  const { charts: [c] } = make({ p: { polar: true, range: [0, 1], over: { q: [0, "2*pi"] }, y: ["2*cos(q)^2"] } });
  const all = stretches(c, 0);
  assert.ok(all.length >= 2);
  const { cx, cy, R } = c.round!;
  for (const [x, y] of [all[0].p.at(-1)!, all[1].p[0]]) assert.ok(Math.abs(Math.hypot(x - cx, y - cy) - R) < 0.5);
});
test("names stand under whole numbers, and a long one is cut", () => {
  const { charts: [c] } = make({ p: { over: { k: [1, 3] }, names: ["Control", "New", "A name that is far too long for its place"], y: [{ expr: "k", as: "bars" }] } });
  assert.deepEqual(c.xt.map((q) => q.v), [1, 2, 3]);
  assert.equal(c.xt[0].s, "Control");
  assert.match(c.xt[2].s, /…$/);
});
test("errors say what to do", () => {
  const hint = (plot: object) => faults({ p: { over: { k: [0, 3] }, ...plot } }).map((i) => `${i.message}. ${i.hint}`).join();
  assert.match(hint({ y: [{ expr: "k", as: "boxes" }] }), /"sample": \{ "i": 20 \}/);
  assert.match(hint({ y: [{ expr: "k", sample: { i: 3 } }] }), /"as": "boxes"/);
  assert.match(hint({ y: ["k"], right: { unit: "Pa" } }), /"axis": "right"/);
  assert.match(hint({ y: [{ expr: "k", as: "bars" }], polar: true }), /lines, dots and stems/);
  assert.equal(hint({ y: [{ expr: "k", err: 1 }] }), "");
});
