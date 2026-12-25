import assert from "node:assert/strict";
import { test } from "node:test";
import { compile } from "../src/expr.ts";
import { check } from "../src/check.ts";
import { compileModel, Sim } from "../src/model.ts";
import { markerOf, samplePlot } from "../src/plot.ts";
import { Stem } from "../src/stem.ts";
import type { Field, StemDoc } from "../src/types.ts";

const sim = (fields: Record<string, Field>, duration: number, more: Partial<StemDoc> = {}) => {
  const p = compileModel({ stem: 1, id: "t", title: "t", about: "t", nodes: {}, fields, time: { duration }, ...more });
  assert.deepEqual(p.issues, []);
  // A formula adds slots of its own, so each question gets values that are long enough
  const ask = (src: string, t: number) => {
    const { f } = compile(src, p.scope);
    return f(new Sim(p).at(t));
  };
  return { s: new Sim(p), ask };
};
const near = (a: number, b: number, tol: number, what = "") => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} is not ${b}`);

test("heat fades as the exact solution says", () => {
  const { ask } = sim({ T: { kind: "heat", over: { x: [0, 1] }, c: 0.1, start: "sin(pi*x)" } }, 2);
  for (const t of [0, 0.05, 0.7, 2]) for (const x of [0.1, 0.5, 0.83]) near(ask(`T(${x})`, t), Math.exp(-0.1 * Math.PI ** 2 * t) * Math.sin(Math.PI * x), 2e-4, `T(${x}) at ${t}`);
  near(ask("T_x(0.25)", 1), Math.exp(-0.1 * Math.PI ** 2) * Math.PI * Math.cos(Math.PI / 4), 1e-3);
});

test("a wall in air settles where conduction and convection agree", () => {
  const { ask } = sim({ T: { kind: "heat", over: { x: [0, 1] }, c: 1, start: 20, left: { value: 100 }, right: { to: 20, by: 2 } } }, 6);
  near(ask("T(1)", 6), 140 / 3, 1e-3);
  near(ask("T(0.5)", 6), (100 + 140 / 3) / 2, 1e-3);
  // Two layers: the slope is steeper in the poor conductor, the flow is the same
  const two = sim({ T: { kind: "heat", over: { x: [0, 1] }, c: "x < 0.5 ? 1 : 0.25", start: 0, left: { value: 1 } } }, 12);
  near(two.ask("T_x(0.75) / T_x(0.25)", 12), 4, 1e-2);
});

test("an insulated bar keeps its heat, and a flow through one end adds up", () => {
  const { ask } = sim({ T: { kind: "heat", over: { x: [0, 1] }, c: 0.3, start: "x < 0.3 ? 1 : 0", left: { slope: 0 }, right: { slope: 0.5 } } }, 3);
  const all = "sum(i, 0, 199, T(i/199)*(i == 0 || i == 199 ? 0.5 : 1))/199";
  near(ask(all, 3) - ask(all, 0), 0.3 * 0.5 * 3, 1e-4);
});

test("a wave runs both ways and comes back from its ends", () => {
  const f = (right: Field["right"]) => sim({ u: { kind: "wave", over: { x: [0, 10] }, n: 500, c: 2, start: ["exp(-4*(x - 5)^2)", "16*(x - 5)*exp(-4*(x - 5)^2)"], left: { open: true }, right } }, 6);
  // The start makes it run to the right only. After 4 s it has come back to where it was
  near(f({ value: 0 }).ask("u(8)", 1.5), 1, 5e-3, "on its way");
  near(f({ value: 0 }).ask("u(7)", 4), -1, 1e-2, "from a fixed end");
  near(f({ slope: 0 }).ask("u(7)", 4), 1, 1e-2, "from a free end");
  near(f({ open: true }).ask("u(7)", 4), 0, 1e-2, "from an open end");
});

test("a quantum packet keeps its total and spreads at the right rate", () => {
  const g = "(2*pi)^-0.25*exp(-x^2/4)";
  const { ask, s } = sim({ psi: { kind: "quantum", over: { x: [-20, 40] }, n: 900, c: 1, start: [`${g}*cos(3*x)`, `${g}*sin(3*x)`] } }, 6);
  const sum = (f: string) => `sum(i, 0, 899, (${f})*60/899)`;
  for (const t of [0, 2.5, 6]) {
    const x = "(-20 + i*60/899)";
    near(ask(sum(`psi_p${x}`), t), 1, 2e-4, "total");
    const mean = ask(sum(`psi_p${x}*${x}`), t);
    near(mean, 3 * t, 0.03 * Math.max(1, t), "centre");
    near(Math.sqrt(ask(sum(`psi_p${x}*${x}^2`), t) - mean ** 2), Math.sqrt(1 + (t / 2) ** 2), 0.02, "width");
  }
  s.at(1);
  const [before] = s.fields;
  s.set("nothing", 1);
  s.at(2);
  assert.equal(s.fields[0], before, "it is not solved again for nothing");
});

test("a barrier lets the exact share through", () => {
  const [k, V, w] = [2, 2.4, 0.8];
  const g = "(2*pi*9)^-0.25*exp(-(x + 14)^2/36)";
  const { ask } = sim({ psi: { kind: "quantum", over: { x: [-50, 50] }, n: 1200, c: 1, v: `x > 0 && x < ${w} ? ${V} : 0`, start: [`${g}*cos(${k}*x)`, `${g}*sin(${k}*x)`] } }, 15);
  const T = (q: number) => {
    const E = (q * q) / 2;
    const a = Math.sqrt(2 * Math.abs(V - E));
    const s = E < V ? Math.sinh(a * w) : Math.sin(a * w);
    return 1 / (1 + (V * V * s * s) / (4 * E * Math.abs(V - E)));
  };
  let want = 0;
  for (let i = -400; i <= 400; i++) want += T(k + i / 400) * Math.exp(-2 * 9 * (i / 400) ** 2) * Math.sqrt((2 * 9) / Math.PI) / 400;
  near(ask("integral(x, 1, 50, psi_p(x))", 15), want, 0.015, "through");
});

test("it is solved again only when something it rests on changes", () => {
  const { s } = sim({ T: { kind: "heat", over: { x: [0, 1] }, c: "a", start: "x" } }, 1, { params: { a: { value: 1, min: 0, max: 2 }, b: { value: 1, min: 0, max: 2 } } });
  s.at(0.5);
  const [one] = s.fields;
  s.set("b", 2);
  s.at(0.5);
  assert.equal(s.fields[0], one);
  s.set("a", 2);
  s.at(0.5);
  assert.notEqual(s.fields[0], one);
});

test("two fields driven by the same moving end are both solved again when it changes", () => {
  const drive: Field = { kind: "wave", over: { x: [0, 1] }, n: 60, c: 1, start: 0, left: { value: "drive" }, right: { open: true } };
  const { s } = sim({ a: drive, b: drive }, 2, { params: { A: { label: "A", value: 1, min: 0, max: 3 } }, vars: { drive: { expr: "A*sin(3*t)" } } });
  s.at(1);
  const was = s.fields.map((f) => f.data[0].reduce((m, v) => Math.max(m, Math.abs(v)), 0));
  s.set("A", 2);
  s.at(1);
  s.fields.forEach((f, i) => near(f.data[0].reduce((m, v) => Math.max(m, Math.abs(v)), 0) / was[i], 2, 1e-3, `field ${i}`));
});

test("a run that is too long is solved roughly, and one that is hopeless is refused at once", () => {
  const w = (c: number, T: number) => sim({ u: { kind: "wave", over: { x: [0, 1] }, n: 1000, c, start: "sin(pi*x)" } }, T).s;
  const slow = w(10, 20);
  slow.at(0);
  assert.equal(slow.fields[0].rough, true);
  assert.ok(slow.fields[0].n < 1000 && slow.fields[0].n > 100, `${slow.fields[0].n} points`);
  const from = performance.now();
  const never = w(10000, 1000);
  never.at(0);
  assert.equal(never.fields[0].lost, true);
  assert.ok(performance.now() - from < 250);
});

test("a field over time and place can be read in a local plot over x and its marker", () => {
  const doc: StemDoc = {
    stem: 1, id: "fp", title: "Heat profile", about: "Temperature along a bar.",
    time: { duration: 2 },
    fields: { T: { kind: "heat", over: { x: [0, 1] }, c: 0.1, start: "sin(pi*x)", left: { value: 0 }, right: { value: 0 } } },
    nodes: { bar: { type: "box", size: [1, 0.1, 0.1] } },
    plots: { profile: { over: { x: [0, 1, 20] }, y: ["T(x)", "T_x(x)"], now: "0.5" } },
  };
  const s = new Stem(doc, { calm: true });
  const plot = s.block.plots[0];
  assert.ok(plot.lively && plot.deps.includes(s.block.program.t));
  const scratch = new Float64Array(s.env.length);
  for (const t of [0, 0.5]) {
    s.seek(t);
    s.sim.at(t);
    const curves = samplePlot(plot, s.sim, scratch);
    const decay = Math.exp(-0.1 * Math.PI ** 2 * t);
    assert.ok([...curves.ys[0]].every(Number.isFinite), `T(x) at t=${t} has NaNs`);
    near(curves.ys[0][10], decay, 5e-4, `T(0.5) at t=${t}`);
    near(curves.ys[1][5], decay * Math.PI * Math.cos(Math.PI / 4), 2e-3, `T_x(0.25) at t=${t}`);
    const mark = markerOf(plot, s.sim, scratch);
    assert.ok(mark);
    near(mark.y[0], decay, 5e-4, `marker T(0.5) at t=${t}`);
  }
  assert.deepEqual(check(doc).issues.filter((i) => i.level === "error"), []);
});
