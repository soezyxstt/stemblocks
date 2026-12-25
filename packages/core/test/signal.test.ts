import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, type Block } from "../src/block.ts";
import { light } from "../src/look.ts";
import type { V3 } from "../src/math.ts";
import { Sim } from "../src/model.ts";
import { SceneRunner, type Item } from "../src/scene.ts";
import { joined } from "../src/place.ts";
import { CHIPS, chipPort, flowPlaces, portsOf, routeAll, TWO, type Body, type Job } from "../src/signal.ts";
import { plain } from "../src/text.ts";
import type { StemDoc } from "../src/types.ts";

const base = { stem: 1 as const, id: "x", title: "Signals", about: "Parts of electronics that are only here for a test." };
const run = (nodes: object, more: object = {}, flat = 1) => {
  const b = compileBlock({ ...base, nodes, ...more } as unknown as StemDoc) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), []);
  const sim = new Sim(b.program);
  const r = new SceneRunner(b.scene, sim);
  return { b, r, sim, draw: () => r.items({ theme: light, width: 10, flat }) };
};
const errors = (nodes: object) => compileBlock({ ...base, nodes } as unknown as StemDoc).issues.map((i) => `${i.path} ${i.message} ${i.hint}`).join();
const nearly = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-6, `${a} is not ${b}`));
/** The length of a way inside a box */
const inside = (way: readonly V3[], [x0, y0, x1, y1]: Body) => way.slice(1).reduce((s, q, i) => {
  const p = way[i];
  const cut = (k: number, lo: number, hi: number) => Math.min(Math.max(p[k], q[k]), hi) - Math.max(Math.min(p[k], q[k]), lo);
  const [w, h] = [cut(0, x0, x1), cut(1, y0, y1)];
  return s + (w >= 0 && h >= 0 ? w + h : 0);
}, 0);
const loop = {
  g: { type: "group", layout: "flow" }, r: { type: "terminal", in: "g" }, e: { type: "sum", in: "g" }, c: { type: "transfer", in: "g", text: "K" }, p: { type: "transfer", in: "g", text: "G" }, k: { type: "takeoff", in: "g" }, y: { type: "terminal", in: "g" }, h: { type: "transfer", in: "g", text: "H" },
  s1: { type: "signal", in: "g", from: "r.out", to: "e.in" }, s2: { type: "signal", in: "g", from: "e.out", to: "c.in" }, s3: { type: "signal", in: "g", from: "c.out", to: "p.in" }, s4: { type: "signal", in: "g", from: "p.out", to: "k.in" }, s5: { type: "signal", in: "g", from: "k.out", to: "y.in" }, s6: { type: "signal", in: "g", from: "k.bottom", to: "h.in" }, s7: { type: "signal", in: "g", from: "h.out", to: "e.bottom" },
};
const line = (items: Item[], id: string) => {
  const l = items.find((i) => i.node === id && i.t === "line")!;
  assert.ok(l && l.t === "line", id);
  return Array.from({ length: l.p.length / 3 }, (_, k): V3 => [l.p[3 * k], l.p[3 * k + 1], l.p[3 * k + 2]]);
};

test("a block diagram runs from left to right, with the feedback below and turned round", () => {
  const { r } = run(loop);
  const at = (id: string) => r.placeOf(id)!;
  const xs = ["r", "e", "c", "p", "k", "y"].map((id) => at(id)[0]);
  xs.slice(1).forEach((x, i) => assert.ok(x > xs[i] + 0.3));
  for (const id of ["e", "c", "p", "k", "y"]) assert.ok(Math.abs(at(id)[1] - at("r")[1]) < 1e-9, id);
  assert.ok(at("h")[1] < at("c")[1] - 1 && at("h")[0] > at("e")[0] && at("h")[0] < at("k")[0]);
  const spots = flowPlaces({ a: { type: "sum" }, b: { type: "transfer" }, d: { type: "terminal" } }, [{ from: "a.out", to: "b.in" }, { from: "d.out", to: "a.top" }]);
  assert.ok(spots.d.at[1] > spots.a.at[1] && spots.d.dir === "down" && Math.abs(spots.d.at[0] - spots.a.at[0]) < 1e-9);
});

test("gates stand in layers, inputs keep their order, and a size sets the width", () => {
  const parts = { a: { type: "terminal" }, b: { type: "terminal" }, c: { type: "terminal" }, x: { type: "gate", kind: "and" }, y: { type: "gate", kind: "or" }, q: { type: "terminal" } };
  const links = [["a.out", "x.a"], ["b.out", "x.b"], ["x.out", "y.a"], ["c.out", "y.b"], ["y.out", "q.in"]].map(([from, to]) => ({ from, to }));
  const s = flowPlaces(parts, links, [8, 0]);
  assert.ok(s.a.at[1] > s.b.at[1] && s.b.at[1] > s.c.at[1]);
  assert.ok(s.a.at[0] === s.c.at[0] && s.a.at[0] < s.x.at[0] && s.x.at[0] < s.y.at[0]);
  assert.ok(Math.abs(s.q.at[0] - s.a.at[0] - 8) < 1e-9);
  assert.deepEqual([s.a.side, s.q.side], ["left", "right"]);
  // Two gates that feed each other still get a place each
  const latch = flowPlaces({ s: { type: "gate", kind: "nor" }, r: { type: "gate", kind: "nor" } }, [{ from: "s.out", to: "r.a" }, { from: "r.out", to: "s.b" }]);
  assert.ok(latch.s.at.every(Number.isFinite) && latch.s.at[0] !== latch.r.at[0]);
});

test("wires turn at right angles, go round parts and never lie on each other", () => {
  const wall: Body = [-0.5, -1, 0.5, 1];
  const right = { out: [1, 0, 0] as V3 };
  const left = { out: [-1, 0, 0] as V3 };
  const jobs: Job[] = [
    { a: { at: [-2, 0, 0], ...right }, b: { at: [2, 0, 0], ...left } },
    { a: { at: [-2, 0.4, 0], ...right }, b: { at: [2, 0.4, 0], ...left } },
    { a: { at: [-2, -0.4, 0], ...right }, b: { at: [2, 0.8, 0], ...left } },
  ];
  const { ways, dots } = routeAll([wall], jobs, 0.2);
  ways.forEach((w, k) => {
    nearly(w[0], jobs[k].a.at);
    nearly(w.at(-1)!, jobs[k].b.at);
    assert.equal(inside(w, wall), 0, `wire ${k} runs through the part`);
    w.slice(1).forEach((q, i) => assert.ok(Math.min(Math.abs(q[0] - w[i][0]), Math.abs(q[1] - w[i][1])) < 1e-9));
  });
  for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) for (let i = 1; i < ways[b].length; i++) {
    const [p, q] = [ways[b][i - 1], ways[b][i]];
    const both = inside(ways[a], [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]);
    assert.ok(both < 1e-9, `wires ${a} and ${b} share ${both}`);
  }
  assert.equal(dots.length, 0, "wires that only cross are not joined");
});

test("wires from one port are one net with a dot, and show their bit once", () => {
  const nodes = { a: { type: "terminal", at: [-3, 0, 0] }, x: { type: "gate", kind: "and", at: [0, 1.5, 0] }, y: { type: "gate", kind: "or", at: [0, -1.5, 0] }, w1: { type: "wire", from: "a.out", to: "x.a", bit: "A" }, w2: { type: "wire", from: "a.out", to: "y.a", bit: "A" } };
  const { draw, sim } = run(nodes, { params: { A: { value: 1, min: 0, max: 1 } } });
  const items = draw();
  const words = (all: Item[]) => all.flatMap((i) => (i.t === "label" ? [plain(i.text, i.values ?? sim.e)] : []));
  assert.deepEqual(words(items), ["1"]);
  assert.equal(items.filter((i) => i.t === "mesh" && i.node.startsWith("w")).length, 1);
  const wide = (all: Item[]) => all.flatMap((i) => (i.t === "line" && i.node === "w1" ? [i.width] : []))[0];
  sim.set("A", 0);
  sim.at(0);
  assert.deepEqual(words(draw()), ["0"]);
  assert.ok(wide(items) > wide(draw()));
});

test("ports follow the part: mirrored to the left, turned up, and named by its kind", () => {
  nearly(chipPort("opamp", { dir: "left" }, 2, "minus")!.at, [1, 0.44, 0]);
  nearly(chipPort("opamp", { dir: "left" }, 2, "out")!.out, [-1, 0, 0]);
  nearly(chipPort("transfer", { dir: "up" }, 1, "out")!.at, [0, 0.66, 0]);
  nearly(chipPort("opamp", { top: "plus" }, 1, "plus")!.at, [-0.5, 0.22, 0]);
  assert.ok(chipPort("transistor", { kind: "npn" }, 1, "emitter")!.at[1] < 0 && chipPort("transistor", { kind: "pnp" }, 1, "emitter")!.at[1] > 0);
  assert.deepEqual(Object.keys(portsOf("gate", { kind: "and", inputs: 3 })), ["a", "b", "c", "out"]);
  assert.deepEqual(Object.keys(portsOf("gate", { kind: "not" })), ["a", "out"]);
  assert.match(errors({ q: { type: "transistor", kind: "nmos" }, w: { type: "wire", from: "q.base", to: [2, 0, 0] } }), /no port "base" It has gate, drain, source/);
  assert.match(errors({ w: { type: "wire" } }), /A wire needs two ends/);
});

test("a wire and the charge in it follow a part that moves", () => {
  const { r, sim, draw } = run({
    a: { type: "resistor", from: [-3, 0, 0], to: [-2, 0, 0] }, b: { type: "lamp", from: [2, "y", 0], to: [3, "y", 0] },
    w: { type: "wire", from: "a.to", to: "b.from" }, mid: { type: "sphere", r: 0.1, at: "w.mid" },
    f: { type: "flow", along: ["a", "w", "b"], moved: 0, gap: 0.5, r: 0.05 },
  }, { params: { y: { value: 0, min: -2, max: 2 } } });
  nearly(r.placeOf("mid")!, [0, 0, 0]);
  const top = () => Math.max(...draw().flatMap((i) => (i.t === "mesh" && i.node === "f" ? Array.from({ length: i.n }, (_, k) => i.m[16 * k + 13]) : [])));
  assert.ok(Math.abs(top()) < 1e-6);
  sim.set("y", 1.5);
  sim.at(0);
  nearly(line(draw(), "w").at(-1)!, [2, 1.5, 0]);
  assert.ok(Math.abs(top() - 1.5) < 1e-6);
});

test("ways are joined end to end, whichever way each was drawn", () => {
  const w = joined([[[1, 0, 0], [0, 0, 0]], [[1, 0, 0], [2, 0, 0]], [[2, 3, 0], [2, 0, 0]]]);
  assert.deepEqual(w, [[0, 0, 0], [1, 0, 0], [2, 0, 0], [2, 3, 0]]);
});

test("every part is solid in 3d, and a symbol with finite numbers in 2d", () => {
  const extra: Record<string, object> = { gate: { kind: "xnor" }, transfer: { text: "K" }, led: { light: 1 }, diode: { on: 1 }, transistor: { on: 1 } };
  for (const type of [...CHIPS, ...TWO]) for (const dir of ["right", "left", "up"]) {
    const where = TWO.has(type) ? { from: [0, 0, 0], to: dir === "up" ? [0, 1, 0] : [dir === "left" ? -1 : 1, 0, 0] } : { dir };
    const nodes = { x: { type, ...where, ...extra[type], label: "Name" } };
    const [round, flat] = [0, 1].map((f) => run(nodes, {}, f).draw());
    assert.equal(round.filter((i) => i.t === "line").length, 0, `${type} has lines in 3d`);
    assert.ok(round.some((i) => i.t === "mesh"), type);
    if (type !== "takeoff") assert.ok(flat.some((i) => i.t === "line"), type);
    for (const i of [...round, ...flat]) {
      if (i.t === "mesh") assert.ok(i.m.subarray(0, i.n * 16).every(Number.isFinite), type);
      if (i.t === "line") assert.ok(i.p.every(Number.isFinite), type);
    }
    assert.ok(flat.some((i) => i.t === "label" && plain(i.text, new Float64Array(4)) === "Name"), type);
  }
});
