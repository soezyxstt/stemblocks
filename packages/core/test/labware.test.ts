import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { compileBlock, type Block } from "../src/block.ts";
import { heightOf, radiusAt, sharesOf, tonesOf, volumeTo, type P2 } from "../src/apparatus.ts";
import { SHAPES, ionCharge, levelOf, roundStep } from "../src/labware.ts";
import { light } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { SceneRunner } from "../src/scene.ts";
import type { StemDoc } from "../src/types.ts";

const base = { stem: 1 as const, id: "x", title: "Laboratory test", about: "A small scene of apparatus used only for tests." };
const run = (doc: StemDoc, t = 0, flat = 1) => {
  const b = compileBlock(doc) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), []);
  const sim = new Sim(b.program);
  sim.at(t);
  const r = new SceneRunner(b.scene, sim);
  return { r, items: r.items({ theme: light, width: 12, flat }) };
};
const near = (a: number, b: number, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`);
/** Volume under a height by many thin slices: a second way to get what volumeTo works out from cones. */
const sliced = (of: readonly P2[], y: number, n = 40000) => {
  const y0 = of[0][1];
  let v = 0;
  for (let i = 0; i < n; i++) v += Math.PI * radiusAt(of, y0 + ((i + 0.5) / n) * (y - y0)) ** 2 * ((y - y0) / n);
  return v;
};

test("volumes of simple shapes are those of geometry", () => {
  near(volumeTo([[0, 0], [1, 0], [1, 2]], 2), 2 * Math.PI);
  near(volumeTo([[0, 0], [1, 3]], 3), Math.PI);
  near(heightOf([[0, 0], [1, 3]], Math.PI / 8), 1.5, 1e-4);
});

test("the level of every vessel holds the volume that is asked for", () => {
  for (const [kind, shape] of Object.entries(SHAPES) as [keyof typeof SHAPES, (typeof SHAPES)[keyof typeof SHAPES]][]) {
    const full = sliced(shape.of, levelOf(kind, 1));
    let last = -Infinity;
    for (const share of [0.1, 0.35, 0.6, 1]) {
      const y = levelOf(kind, share);
      assert.ok(y > last, `${kind} rises`);
      last = y;
      near(sliced(shape.of, y) / full, share, 0.004);
    }
  }
});

test("a conical flask fills fast at first in volume, so its level is below that of a beaker's share", () => {
  const share = (k: "conical" | "beaker") => (levelOf(k, 0.5) - SHAPES[k].of[0][1]) / (levelOf(k, 1) - SHAPES[k].of[0][1]);
  near(share("beaker"), 0.5, 0.03);
  assert.ok(share("conical") < 0.42);
});

test("equal volumes stay equal in vessels that share a scale, and the surface port is on the level", () => {
  const { r } = run({ ...base, nodes: {
    a: { type: "glassware", kind: "beaker", capacity: 100, volume: 50 },
    b: { type: "glassware", kind: "conical", capacity: 250, volume: 50, at: [3, 0, 0] },
    c: { type: "sphere", r: 0.1, at: "a.surface" }, d: { type: "sphere", r: 0.1, at: "b.surface" },
    ab: { type: "sphere", r: 0.1, at: "a.bottom" }, bb: { type: "sphere", r: 0.1, at: "b.bottom" }, at: { type: "sphere", r: 0.1, at: "a.top" }, bt: { type: "sphere", r: 0.1, at: "b.top" },
  } });
  const y = (id: string) => r.placeOf(id)![1];
  // Real volume in the scene: the outline scaled to the drawn height, up to the surface
  const held = (kind: "beaker" | "conical", s: string, b: string, t: string) => {
    const of = SHAPES[kind].of, y0 = of[0][1], k = (y(t) - y(b)) / (of.at(-1)![1] - y0);
    return volumeTo(of, y0 + (y(s) - y(b)) / k) * k ** 3;
  };
  const [a, b] = [held("beaker", "c", "ab", "at"), held("conical", "d", "bb", "bt")];
  near(a / b, 1, 0.03);
});

test("steps of a scale are round and not too many", () => {
  for (const [span, most] of [[100, 10], [50, 12], [7, 5]]) {
    const s = roundStep(span, most);
    assert.ok(span / s <= most + 1e-9, `${span}/${s}`);
    near(Number(s.toPrecision(2)), s);
  }
});

test("a burette empties by what was used", () => {
  const top = (used: number) => run({ ...base, nodes: { b: { type: "burette", used, capacity: 50 }, s: { type: "sphere", r: 0.1, at: "b.surface" } } }).r.placeOf("s")![1];
  const [a, b, c] = [top(0), top(10), top(20)];
  assert.ok(a > b);
  near(a - b, b - c, 1e-6);
});

test("a gas syringe holds a length that follows the volume", () => {
  const x = (volume: number) => run({ ...base, nodes: { b: { type: "gasSyringe", volume }, s: { type: "sphere", r: 0.1, at: "b.plunger" } } }).r.placeOf("s")![0];
  near(x(80) - x(40), x(40) - x(0), 1e-6);
  assert.ok(Math.abs(x(80) - x(0)) > 0.5);
});

test("electrons and ions stand still when no charge moves, and move when it does", () => {
  const seen = (moved: string, t: number) => JSON.stringify(run({ ...base, time: { duration: 5 }, nodes: { c: { type: "electrocell", moved } } }, t).items.map((i) => (i.t === "mesh" ? [i.n, ...Array.from((i as { at?: ArrayLike<number>; m?: ArrayLike<number> }).at ?? (i as { m?: ArrayLike<number> }).m ?? [])] : i)));
  assert.equal(seen("2", 1), seen("2", 3));
  assert.notEqual(seen("t", 1), seen("t", 1.3));
});

test("ions carry the charge that chemistry gives them", () => {
  assert.deepEqual(["Ag", "Zn", "Cu", "Al"].map(ionCharge), [1, 2, 2, 3]);
});

test("one species has one tone in the whole document, and shares stay between 0 and 1", () => {
  const doc = { ...base, nodes: { a: { type: "glassware", mix: { Salt: 0.3, Acid: 0.2 } }, b: { type: "flash", mix: { Acid: 1 }, mixTones: { Acid: "hot" } } } } as unknown as StemDoc;
  const tones = tonesOf(doc);
  assert.equal(tones.get("Acid"), "hot");
  assert.notEqual(tones.get("Salt"), "hot");
  const fixed = (v: number) => ({ name: "x", tone: "hot", f: () => v });
  const s = sharesOf([fixed(-0.2), fixed(0.5)] as never, [] as never);
  assert.ok(s.every((v) => v >= 0 && v <= 1));
});

test("wrong names get an error that says what to write", () => {
  const issue = (node: object) => check({ ...base, nodes: { a: node } } as unknown as StemDoc).issues.map((i) => `${i.message} ${i.hint ?? ""}`).join("\n");
  assert.match(issue({ type: "glassware", kind: "jug" }), /beaker/);
  assert.match(issue({ type: "glassware", mix: { A: "nope*2" } }), /nope/);
  assert.match(issue({ type: "burette", usd: 3 }), /used/);
});
