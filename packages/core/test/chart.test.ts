import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { shutIn } from "../src/guess.ts";
import { bars, edges, layout, open, seen, stretches, type Sheet } from "../src/chart.ts";
import { copyEnv } from "../src/expr.ts";
import { through } from "../src/math.ts";
import { samplePlot, stacks, ticksAcross } from "../src/plot.ts";
import { Stem } from "../src/stem.ts";
import { compileBlock, type Block } from "../src/block.ts";
import { Sim } from "../src/model.ts";
import type { StemDoc } from "../src/types.ts";

const base = { stem: 1, id: "x", title: "Test", about: "A test of charts.", time: { duration: 4 }, params: { n: { value: 3, min: 1, max: 9, step: 2 } }, nodes: { a: { type: "sphere", r: 1 } } };
const make = (plots: object, more: object = {}, w = 300) => {
  const s = new Stem({ ...base, ...more, plots } as unknown as StemDoc);
  const sheets: Sheet[] = s.block.plots.map((plot) => ({ plot, curves: samplePlot(plot, s.sim, copyEnv(s.env)) }));
  return { s, sheets, charts: stacks(s.block.plots).flatMap((g) => layout(g.map((p) => sheets.find((q) => q.plot === p)!), w, { doc: s.block.doc, locale: "en" })) };
};

test("the left margin has room for the longest number, or a power of ten goes into the name", () => {
  const { charts: [small, long, huge] } = make({ a: { y: ["t"] }, b: { y: ["-12345*t"] }, c: { y: [{ expr: "3e8*t", unit: "J" }] } });
  assert.ok(long.l > small.l, `${long.l} > ${small.l}`);
  assert.match(huge.yName, /10⁹ J/);
  assert.ok(huge.yt.every((q) => q.s.length < 4), huge.yt.map((q) => q.s).join());
  assert.equal(huge.l, small.l);
});
test("on a log axis every power of ten is equally far from the next", () => {
  const { charts: [c] } = make({ a: { over: { w: [1, 10000] }, log: "both", y: ["1/w"] } });
  for (const [f, k] of [[c.X, 1], [c.Y, -1]] as const) {
    const d = [1, 2, 3].map((p) => f(10 ** (k * p)) - f(10 ** (k * (p - 1))));
    assert.ok(Math.abs(d[0]) > 5 && Math.abs(d[0] - d[1]) < 1e-6 && Math.abs(d[1] - d[2]) < 1e-6, d.join());
  }
  assert.ok(Math.abs(c.xAt(c.X(37)) - 37) < 1e-6);
});
test("check says so when a log axis has nothing above zero", () => {
  const said = (expr: string) => check({ ...base, plots: { a: { log: "y", y: [expr] } } }).issues.filter((i) => i.path === "plots.a.log");
  assert.equal(said("-1 - t").length, 1);
  assert.equal(said("1 + t").length, 0);
});
test("bars start at zero, keep apart, and two series share the room", () => {
  const { s, charts: [c] } = make({ a: { over: { k: [0, 4] }, y: [{ expr: "k - 2", as: "bars" }, { expr: "k", as: "bars" }] } });
  const [p, q] = [bars(c, 0, s.env), bars(c, 1, s.env)];
  assert.equal(p.length, 5);
  assert.ok(Math.abs(p[0][1] - c.Y(0)) < 1e-6 && Math.abs(p[0][3] - c.Y(-2)) < 1e-6, "a negative bar hangs from zero");
  assert.ok(Math.abs(p[4][3] - c.Y(0)) < 1e-6 && Math.abs(p[4][1] - c.Y(2)) < 1e-6);
  for (let i = 0; i < 5; i++) assert.ok(p[i][2] <= q[i][0] + 1e-6 && (i === 4 || q[i][2] < p[i + 1][0]));
  assert.ok(p[0][0] >= c.l && q[4][2] <= c.r + 1e-6, "the outer bars are whole");
});
test("stems of whole numbers stand on whole numbers, and so do the ticks", () => {
  const { sheets, charts: [c] } = make({ a: { over: { k: [1, 12] }, y: [{ expr: "1/k", as: "stems" }] } });
  assert.deepEqual([...sheets[0].curves.xss[0]], Array.from({ length: 12 }, (_, i) => i + 1));
  assert.ok(c.xt.length > 1 && c.xt.every((q) => Number.isInteger(q.v)));
});
test("bars that stand beside their whole number still have whole ticks", () => {
  const y = [{ expr: "k", x: "k - 0.2", as: "bars", width: 0.38 }, { expr: "2*k", x: "k + 0.2", as: "bars", width: 0.38 }];
  for (const w of [300, 600]) {
    const { charts: [c] } = make({ a: { over: { k: [1, 9] }, y } }, {}, w);
    assert.ok(c.xt.length > 1 && c.xt.every((q) => Number.isInteger(q.v)), `${w}: ${c.xt.map((q) => q.v)}`);
  }
  const { charts: [c] } = make({ a: { over: { q: [0, 1] }, y: ["q"] } });
  assert.ok(c.xt.some((q) => !Number.isInteger(q.v)), "a smooth axis keeps its parts");
});
test("a parameter with whole steps is sampled at its steps only", () => {
  const { sheets } = make({ a: { over: { n: [1, 9] }, y: ["n^2"] } });
  assert.deepEqual([...sheets[0].curves.xss[0]], [1, 3, 5, 7, 9]);
});
test("charts below each other share the axis and its numbers stand once", () => {
  const { charts: [a, b, c] } = make({ a: { y: ["t"] }, b: { under: "a", y: ["50000*t"] }, c: { over: { u: [0, 1] }, y: ["u"] } });
  assert.deepEqual([a.l, a.r], [b.l, b.r]);
  for (const v of [0, 1.3, 4]) assert.equal(a.X(v), b.X(v));
  assert.ok(a.xt.every((q) => !q.s) && b.xt.some((q) => q.s));
  assert.equal(a.xName, "");
  assert.ok(c.xt.some((q) => q.s));
});
test("under needs a plot that exists, and no circle", () => {
  const said = (plots: object) => check({ ...base, plots }).issues.filter((i) => i.level === "error").map((i) => i.message).join();
  assert.match(said({ a: { y: ["t"] }, b: { under: "aa", y: ["t"] } }), /no plot "aa"/);
  assert.notEqual(said({ a: { under: "b", y: ["t"] }, b: { under: "a", y: ["t"] } }), "");
});
test("the name of a point fills its values and its maths", () => {
  const points = { p: { x: 2, y: 2, label: "Top {2*n:2|m}" }, q: { x: 1, y: 1, label: { en: "At {n}", de: "Bei {n:2}" } }, r: { x: 3, y: 3, label: "$x_{0} = {t:2}$" }, s: { x: 0, y: 0 } };
  const { s, sheets: [{ plot }], charts: [c] } = make({ a: { y: ["t"], points } }, { params: { n: { value: 1.5, min: 1, max: 9, unit: "kg" } } });
  assert.deepEqual(c.points.map((q) => q.s), ["Top 3.0\u202fm", "At 1.50\u202fkg", "x₀ = 0 s", "s"]);
  assert.ok(plot.lively && plot.deps.includes(s.block.program.t), "a value that runs is written again");
  s.set({ n: 4 });
  s.seek(2);
  s.sim.at(2);
  const [next] = layout([{ plot, curves: samplePlot(plot, s.sim, copyEnv(s.env)) }], 300, { doc: s.block.doc, locale: "de" });
  s.sim.at(0);
  assert.deepEqual(next.points.map((q) => q.s).slice(0, 3), ["Top 8,0\u202fm", "Bei 4,0\u202fkg", "x₀ = 2,0 s"], "the values are those of its moment");
  assert.ok(!make({ a: { y: ["t"], points: { p: { x: 1, y: 1, label: "{n}" } } } }).sheets[0].plot.lively);
});
test("an unknown name in the name of a point is an error", () => {
  const { issues } = check({ ...base, plots: { a: { y: ["t"], points: { p: { x: 1, y: 1, label: "At {nn}" } } } } });
  assert.ok(issues.some((i) => i.level === "error" && i.path === "plots.a.points.p.label"), JSON.stringify(issues));
});
test("names of points stay inside the chart, off the curve and off each other", () => {
  for (const f of ["sin(t)", "t^2", "exp(-t)", "-t", "abs(t - 2) - 1"]) for (const w of [240, 460]) {
    const at = (x: number) => f.replace(/(?<![a-z])t/g, `(${x})`);
    const points = Object.fromEntries([0, 1.4, 2, 4].map((x, i) => [`p${i}`, { x, y: at(x), label: ["Start", "Middle", "Turn", "The very end"][i] }]));
    const { charts: [c] } = make({ a: { y: [f], points } }, {}, w);
    const box = c.points.map((q) => {
      const long = q.s.length * 13 * 0.55;
      const x = q.anchor === "end" ? q.tx - long : q.anchor === "start" ? q.tx : q.tx - long / 2;
      return [x + 3, q.ty - 8, x + long - 3, q.ty] as const;
    });
    const { xss, ys } = c.curves;
    box.forEach((b, i) => {
      assert.ok(b[0] >= c.l - 1 && b[2] <= c.w + 1 && b[1] >= 0 && b[3] <= c.b, `${f} ${w}: "${c.points[i].s}" is inside`);
      let hit = 0;
      for (let k = 1; k < ys[0].length; k++) hit += through(b, [c.X(xss[0][k - 1]), c.Y(ys[0][k - 1])], [c.X(xss[0][k]), c.Y(ys[0][k])]);
      assert.ok(hit < 9, `${f} ${w}: the curve runs ${hit} px through "${c.points[i].s}"`);
      box.slice(i + 1).forEach((o) => assert.ok(Math.min(b[2], o[2]) <= Math.max(b[0], o[0]) || Math.min(b[3], o[3]) <= Math.max(b[1], o[1]), `${f} ${w}: names apart`));
    });
  }
});
test("a side of a point may be a formula", () => {
  const side = (n: number, src = "n > 4 ? left : right") => make({ a: { y: ["t"], points: { p: { x: 2, y: 2, side: src } } } }, { params: { n: { value: n, min: 1, max: 9 } } }).charts[0].points[0].side;
  assert.deepEqual([side(2), side(8)], ["right", "left"]);
  assert.equal(side(8, 'n > 4 ? "left" : "right"'), "left", "quotes do no harm");
});

const story = [{ id: "a", title: "A", at: 0, until: 1, say: "One." }, { id: "b", title: "B", at: 1, until: 4, say: "Two.", ask: { question: "Which?", options: [{ text: "Up", right: true, reply: "Yes." }, { text: "Down", reply: "No." }] } }, { id: "c", title: "C", say: "Three." }];
test("while a question lies ahead the future is closed, and the answer opens it", () => {
  const { s } = make({ a: { y: ["t"] } }, { story });
  assert.equal(s.ahead, false, "outside the story");
  s.goto("a");
  assert.equal(s.ahead, true);
  s.goto("b");
  assert.equal(s.ahead, true);
  s.answer(0);
  assert.equal(s.ahead, false);
});
test("with future: false a chart keeps the run to itself outside the story too", () => {
  const { s, charts } = make({ a: { y: ["t"] }, b: { y: ["t"], future: false }, c: { y: ["t"], future: true } }, { story });
  const shut = () => charts.map((c) => shutIn(s, c.plot));
  assert.deepEqual(shut(), [false, true, false], "before the story");
  s.goto("b");
  assert.deepEqual(shut(), [true, true, false], "while the question waits");
  s.answer(0);
  assert.deepEqual(shut(), [false, false, false], "after the answer");
});
test("the scale before the answer does not end where the curve will", () => {
  const { sheets: [q] } = make({ a: { y: ["t < 1 ? 1 : 1 + 3*(t - 1)"] } });
  const o = open(q.plot, q.curves);
  assert.ok(o.y[1] > 10.5 && o.y[0] <= 0, o.y.join());
  assert.deepEqual(o.x, q.curves.x);
});

test("numbers below an axis keep apart, also the last one that moves inwards", () => {
  for (const w of [250, 310, 420, 600]) for (const hi of [1, 7, 90, 5000, 80000]) {
    const at = ticksAcross(hi / 25, hi, w);
    assert.ok(at.length >= 1);
    if (at.length < 2) continue;
    const long = Math.max(...at.map((v) => v.toLocaleString("en").length)) * 7;
    const step = ((at[1] - at[0]) / (hi - hi / 25)) * w * 0.85;
    assert.ok(step >= long * (at.at(-1)! > hi * 0.99 ? 1.5 : 1), `${w} px to ${hi}: ${at}`);
  }
});
test("a curve that leaves a fixed range ends exactly on the edge, and comes back there", () => {
  const { charts: [c] } = make({ a: { range: [-1, 1], y: ["2*(t - 2)", "20*sin(20*t)", "5", "1"] } });
  const [run, ...more] = stretches(c, 0);
  assert.equal(more.length, 0);
  // 2(t - 2) is -1 at 1.5 and 1 at 2.5, whatever the samples are
  for (const [q, x, y] of [[run.p[0], 1.5, c.b], [run.p.at(-1)!, 2.5, c.t]] as const) assert.ok(Math.abs(q[0] - c.X(x)) < 1e-6 && Math.abs(q[1] - y) < 1e-6, `${q} is not ${c.X(x)}, ${y}`);
  const all = stretches(c, 1);
  assert.ok(all.length > 20, `${all.length} pieces`);
  assert.ok(all.every((r) => r.p.every(([, y]) => y >= c.t - 1e-6 && y <= c.b + 1e-6)));
  assert.equal(stretches(c, 2).length, 0, "nothing is drawn of a curve that is never inside");
  assert.equal(stretches(c, 3).length, 1, "a curve on the edge is inside");
  assert.ok(Number.isNaN(seen(c, 5)) && Math.abs(seen(c, 1) - c.t) < 1e-9);
});
test("an area goes along the edge while its curve is outside", () => {
  const { charts: [c] } = make({ a: { range: [-1, 1], y: [{ expr: "2*(t - 2)", fill: true }] } });
  const [run, ...more] = edges(c, 0);
  assert.equal(more.length, 0);
  assert.ok(Math.abs(run.p[0][0] - c.X(0)) < 1e-6 && Math.abs(run.p.at(-1)![0] - c.X(4)) < 1e-6);
  const near = run.p.filter(([x]) => Math.abs(x - c.X(1.5)) < 1e-6);
  assert.ok(near.length >= 1 && near.every((q) => Math.abs(q[1] - c.b) < 1e-6), "it has a corner at the crossing");
});

test("a curve over a parameter solves the motion again only when it shows the motion", () => {
  const block = compileBlock({
    stem: 1, id: "x", title: "x", about: "A test of charts.", time: { duration: 2 }, params: { k: { value: 1, min: 0.5, max: 2, label: "k" } },
    states: { y: { init: 1, rate: "-k*y" } }, vars: { half: "ln(2)/k", late: "y*2" }, nodes: { a: { type: "sphere", r: 1 } },
    plots: { still: { over: { k: [0.5, 2] }, y: ["half"] }, moving: { over: { k: [0.5, 2] }, y: ["late"] } },
  } as never) as Block;
  const [still, moving] = block.plots;
  assert.deepEqual([still.solve, moving.solve], [false, true]);
  const sim = new Sim(block.program);
  const e = sim.at(1);
  const at = (p: typeof still, k: number) => {
    const c = samplePlot(p, sim, new Float64Array(e.length), 3);
    return c.ys[0][c.xs.findIndex((x) => Math.abs(x - k) < 1e-9)];
  };
  assert.ok(Math.abs(at(still, 0.5) - Math.log(2) / 0.5) < 1e-9);
  assert.ok(Math.abs(at(moving, 2) - 2 * Math.exp(-2)) < 1e-5);
});

test("maths between dollar signs is read in plot titles, axis names, category names and checked for typos", () => {
  const { charts: [c, b] } = make({
    a: {
      title: "Wave $y(t)$",
      xLabel: "Time $t$ (\\$1)",
      yLabel: "Height $y_0$",
      right: { label: "Phase $\\phi$" },
      y: [{ expr: "sin(t)", label: "Signal $\\alpha$" }, { expr: "cos(t)", axis: "right", unit: "rad", label: "Phase $\\phi$" }],
    },
    b: {
      over: { k: [0, 1] },
      names: ["$x_0$", "$x_1$"],
      y: [{ expr: "k + 1", as: "bars" }],
    },
  });
  assert.equal(c.xName, "Time t ($1) (s)");
  assert.equal(c.yName, "Height y₀");
  assert.equal(c.y2?.name, "Phase φ (rad)");
  assert.deepEqual(b.xt.map((q) => q.s), ["x₀", "x₁"]);
  const bad = check({ ...base, plots: { p: { title: "Bad $\\alpah$", xLabel: "$\\btea$", yLabel: "$\\gama$", y: [{ expr: "t", label: "$\\dlta$" }] } } }).issues;
  for (const path of ["plots.p.title", "plots.p.xLabel", "plots.p.yLabel", "plots.p.y.0.label"]) {
    assert.ok(bad.some((i) => i.path === path), `missing warning for ${path}: ${JSON.stringify(bad)}`);
  }
});
