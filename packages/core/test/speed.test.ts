/** What keeps a page fast, told by what is worked out and how often. Nothing here looks at a clock. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { compile, Scope, type Env } from "../src/expr.ts";
import { type Sand } from "../src/grains.ts";
import { Grains } from "../src/granular.ts";
import { forget, Pace } from "../src/pace.ts";
import { samplePlot } from "../src/plot.ts";
import { Stem } from "../src/stem.ts";
import type { MeshItem } from "../src/scene.ts";
import type { StemDoc } from "../src/types.ts";

/** Counts how often a function of the document is asked for. */
function counted(scope: Scope, name: string, f: (x: number, e: Env) => number, reads: number[] = []): () => number {
  let n = 0;
  const x = new Scope(scope).add("x");
  scope.fns.set(name, { args: ["x"], slots: [x], body: (e) => (n++, f(e[x], e)), cost: 20, ast: { k: "sym", name: "x", pos: 0 }, deps: new Set(reads) });
  return () => n;
}

test("a sum that is asked for again works out only what has changed", () => {
  const s = new Scope();
  const [t, i] = [s.add("t"), s.add("i")];
  const asked = counted(s, "walk", (x, e) => x * e[t], [t]);
  s.fns.get("walk")!.ast = { k: "sym", name: "t", pos: 0 };
  const { f } = compile("sum(j, 0, 99, round(walk(j)) == i)", s);
  const e: Env = new Float64Array(s.size.n + 8);
  e[t] = 0.25;
  const bars = () => Array.from({ length: 25 }, (_, k) => {
    e[i] = k;
    return f(e);
  });
  const all = bars();
  assert.equal(all.reduce((a, b) => a + b, 0), 98, "two walks of the 100 end beyond the last bar");
  assert.equal(asked(), 100, "25 bars share one set of walks");
  e[t] = 0.5;
  assert.notDeepEqual(bars(), all);
  assert.equal(asked(), 200, "at another moment they are worked out once more");
});

test("a list that reads its own earlier values in a sum gets the new ones", () => {
  const doc = { stem: 1, id: "own", title: "Own", about: "A list.", params: { k: { value: 1, min: 1, max: 3 } }, lists: { a: { count: 6, expr: "i < 1 ? k : sum(j, 0, i - 1, sin(a[j]) + i)" } }, nodes: { b: { type: "sphere", r: "a[5]" } } } as unknown as StemDoc;
  const by = (k: number) => {
    const a = [k];
    for (let i = 1; i < 6; i++) a.push(a.reduce((s, v) => s + (Math.sin(v) + i), 0));
    return a[5];
  };
  const [one, two] = [new Stem(doc, { calm: true }), new Stem(doc, { calm: true })];
  const at = (s: Stem) => s.sim.at(0)[s.block.program.scope.rows.get("a")!.slot + 5];
  for (const k of [2, 1, 3]) {
    one.set({ k });
    assert.ok(Math.abs(at(one) - by(k)) < 1e-9, `k = ${k}`);
    assert.ok(Math.abs(at(two) - by(1)) < 1e-9, "the other block keeps its own");
  }
});

const doc = {
  stem: 1, id: "still", title: "Still", about: "A ball.", params: { m: { value: 1, min: 1, max: 3 } }, time: { duration: 4 },
  vars: { far: "m*t", heavy: "sum(j, 1, 50, sin(j*m))", near: "far + 1" },
  nodes: { b: { type: "sphere", at: ["near", 0, 0], r: 0.2 } },
  plots: { x: { y: ["far"] }, m: { over: { m: [1, 3] }, y: ["m^2"] } },
} as unknown as StemDoc;

test("the same moment is worked out once, however many ask for it", () => {
  const s = new Stem(doc, { calm: true });
  const v = s.block.program.vars.find((q) => q.name === "near")!;
  let n = 0;
  const { f } = v;
  v.f = (e) => (n++, f(e));
  s.sim.at(1);
  n = 0;
  for (let k = 0; k < 5; k++) s.sim.at(2);
  assert.equal(n, 1);
  s.set({ m: 2 });
  assert.equal(s.sim.at(2)[v.slot], 5);
});

test("a curve works out only the formulas that it reads", () => {
  const s = new Stem(doc, { calm: true });
  const names = (id: string) => s.block.plots.find((p) => p.id === id)!.along.map((v) => v.name);
  assert.deepEqual(names("x"), ["far"]);
  assert.deepEqual(names("m"), []);
  const x = samplePlot(s.block.plots[0], s.sim, new Float64Array(s.env.length));
  assert.ok(Math.abs(x.ys[0].at(-1)! - 4) < 1e-12);
});

/** The sharpness after some pictures, `gap` milliseconds apart. */
function after(p: Pace, n: number, gap: number, from = 0): number {
  for (let k = 0; k < n; k++) p.drawn(from + k * gap, true);
  return p.quality;
}
test("the slower a device, the sooner it gets fewer pixels", () => {
  forget();
  assert.equal(after(new Pace(), 1000, 16.7), 1);
  assert.equal(after(new Pace(), 20, 40), 0.7);
  forget();
  // A second for each picture, as without a graphics card: that was too slow to be noticed once
  assert.equal(after(new Pace(), 5, 1000), 0.5);
});
test("one long wait takes no pixels away, and a quick device gets them back", () => {
  forget();
  const p = new Pace();
  after(p, 100, 16.7);
  assert.equal(after(p, 100, 16.7, 60000), 1);
  assert.equal(after(p, 5, 1000, 70000), 0.5);
  assert.equal(after(p, 2000, 16.7, 75000), 1);
  // Nothing plays: pictures come when a hand moves something
  for (let k = 0; k < 50; k++) p.drawn(200000 + k * 900, false);
  assert.equal(p.quality, 1);
});

/** The sharpness after a hand has moved something `n` times, every `every` milliseconds, on a page with a frame every `gap`. */
function byHand(p: Pace, n: number, every: number, gap: number): number {
  let [next, more] = [0, false];
  for (let t = 0; next < n; t += gap) {
    if (more) more = p.frame(t);
    if (t < next * every) continue;
    p.moved(t);
    more = true;
    next++;
  }
  return p.quality;
}
test("a slider on a slow device gets fewer pixels too, and a slow hand is no slow device", () => {
  forget();
  assert.equal(byHand(new Pace(), 20, 16, 90), 0.5);
  forget();
  assert.equal(byHand(new Pace(), 20, 16, 40), 0.7);
  forget();
  assert.equal(byHand(new Pace(), 400, 16, 16.7), 1);
  forget();
  assert.equal(byHand(new Pace(), 100, 300, 16.7), 1);
});
test("the next scene knows what the last one found out", () => {
  forget();
  const [slow, beside] = [new Pace(), new Pace()];
  assert.equal(after(slow, 5, 1000), 0.5);
  const next = new Pace();
  assert.equal(next.quality, 0.5, "the next page need not find out again");
  beside.moved(6000);
  assert.equal(beside.quality, 0.5, "nor a scene that was there before");
  assert.equal(after(next, 120, 16.7), 1, "a lighter one is sharp after two seconds");
  assert.equal(new Pace().quality, 0.5, "which says nothing about the device");
  assert.equal(after(slow, 2000, 16.7, 60000), 1);
  assert.equal(new Pace().quality, 1, "a device that has become quicker is believed");
  forget();
});
test("what nobody can see gets no triangles", () => {
  const size = (width: number, node: object, sharp = 1) => {
    const s = new Stem({ stem: 1, id: "small", title: "Small", about: "Small things.", view: { width }, nodes: { a: node } } as unknown as StemDoc, { calm: true });
    s.sharp = sharp;
    const it = s.items().find((i) => i.t === "mesh");
    return it?.t === "mesh" ? it.geo.i.length / 3 : 0;
  };
  const [ball, box] = [{ type: "sphere", r: 0.1, repeat: { i: 3 }, at: ["i", 0, 0] }, { type: "box", size: [1, 1, 1], round: 0.02 }];
  assert.ok(size(200, ball) < size(10, ball) && size(10, ball) < size(1, ball));
  assert.ok(size(10, ball) < size(10, { type: "sphere", r: 0.1 }), "one alone may hide the end of a rod");
  assert.ok(size(10, { type: "sphere", r: 0.4 }, 0.5) < size(10, { type: "sphere", r: 0.4 }), "a picture with half the pixels cannot show them");
  assert.deepEqual([size(100, box), size(20, box), size(3, box)], [12, 108, 588]);
});
test("a run that is still worked out does not count as something that moves", () => {
  const s = new Stem(JSON.parse(readFileSync(new URL("../../../blocks/json/angle-of-repose.json", import.meta.url), "utf8")) as StemDoc, { calm: true });
  s.onFrame(() => {});
  s.show(true);
  for (let k = 0; k < 60 && !s.solving; k++) s.step(0.016);
  assert.ok(s.solving, "the grains take longer than one picture");
  s.touch();
  s.step(0.016);
  assert.ok(!s.solving, "a hand asked for this picture");
});

test("two heaps settle one after the other before either runs, and the same picture is not drawn again until then", () => {
  const doc = JSON.parse(readFileSync(new URL("../../../blocks/json/angle-of-repose.json", import.meta.url), "utf8")) as StemDoc;
  // As in a browser, where a run is solved between the pictures
  const page = globalThis as { requestAnimationFrame?: unknown };
  page.requestAnimationFrame = () => 1;
  const s = new Stem(doc, { calm: true });
  delete page.requestAnimationFrame;
  s.show(true);
  s.set({ roll: 0.3 });
  s.play();
  s.step(0.016);
  let drawn = 0;
  s.onFrame(() => drawn++);
  const runs = [...s.block.program.runs.values()].map((r) => (r as Sand).trace(s.sim.e));
  assert.ok(s.stuck && runs.length === 2);
  for (let k = 0; s.sim.known < 0; k++) {
    assert.ok(k < 5000);
    s.step(0.016);
  }
  // One for the hand, and one when it rests
  assert.ok(drawn < 4, `${drawn} pictures`);
  assert.ok(runs.every((g) => g.settled && !g.done), "time moves long before the first heap is solved to its end");
  for (let k = 0; s.sim.known < Infinity && k < 20000; k++) s.step(0.016);
  assert.ok(drawn > 0 && !s.stuck);
  // The same as when each is solved alone, in one go
  const alone = new Stem(doc, { calm: true });
  alone.set({ roll: 0.3 });
  [...alone.block.program.runs.values()].forEach((r, i) => {
    const g = new Grains((r as Sand).trace(alone.sim.e).s);
    g.finish();
    assert.deepEqual(runs[i].frames[runs[i].frames.length - 1], g.frames[g.frames.length - 1]);
  });
});
test("a small figure of a person has fewer triangles than a large one, and in the drawing no limb twice", () => {
  const cost = (width: number, mode: "2d" | "3d", pose = "stand") => {
    const s = new Stem({ stem: 1, id: "p", title: "P", about: "A person.", nodes: { p: { type: "person", height: 1, pose } }, view: { mode, modes: [mode], width, center: [0, 0.5, 0] } } as unknown as StemDoc, { calm: true });
    const all = s.items(false).filter((i) => i.t === "mesh" && i.node === "p") as MeshItem[];
    return { bits: all.reduce((n, i) => n + i.n, 0), triangles: all.reduce((n, i) => n + (i.n * i.geo.i.length) / 3, 0) };
  };
  const [small, large] = [cost(16, "2d"), cost(1.5, "2d")];
  assert.ok(small.triangles < 2200, `${small.triangles}`);
  assert.ok(large.triangles > small.triangles * 1.5, `${large.triangles}`);
  assert.equal(small.bits, large.bits);
  assert.ok(small.bits < cost(16, "3d").bits, "the far arm and leg lie behind the near ones");
  assert.equal(cost(16, "2d", "push").bits, cost(16, "3d", "push").bits, "here all four limbs are seen");
});
