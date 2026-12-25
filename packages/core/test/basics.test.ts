import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, compiled } from "../src/block.ts";
import { check } from "../src/check.ts";
import { compile, Scope } from "../src/expr.ts";
import { dark, light, type RGB } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { SceneRunner, type Item, type MeshItem } from "../src/scene.ts";
import { themeOf } from "../src/style.ts";
import type { StemDoc } from "../src/types.ts";

const make = (more: object) => ({ stem: 1, id: "x", title: "Basics", about: "Test of new basic helpers and elements.", ...more }) as unknown as StemDoc;
const draw = (doc: StemDoc, t = 0, theme = light, flat = 0): Item[] => {
  const b = compileBlock(doc);
  assert.ok(compiled(b), JSON.stringify(b.issues));
  const sim = new Sim(b.program);
  sim.at(t);
  return new SceneRunner(b.scene, sim).items({ theme: themeOf(doc, theme), width: 6, flat });
};
const evalExpr = (src: string, vars: Record<string, number> = {}): number => {
  const scope = new Scope();
  const slots: [number, number][] = Object.entries(vars).map(([k, v]) => [scope.add(k), v]);
  const c = compile(src, scope);
  const e = new Float64Array(scope.size.n + 4);
  for (const [s, v] of slots) e[s] = v;
  return c.f(e);
};
const closeRgb = (a: ArrayLike<number>, b: RGB, off = 0) => {
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(a[off + i] - b[i]) < 1e-4, `channel ${i}: ${a[off + i]} vs ${b[i]}`);
};

test("pick selects by rounded clamped index and checks units", () => {
  assert.equal(evalExpr("pick(0, 10, 20, 30)"), 10);
  assert.equal(evalExpr("pick(1, 10, 20, 30)"), 20);
  assert.equal(evalExpr("pick(2.4, 10, 20, 30)"), 30);
  assert.equal(evalExpr("pick(-5, 10, 20, 30)"), 10);
  assert.equal(evalExpr("pick(99, 10, 20, 30)"), 30);
  assert.ok(Number.isNaN(evalExpr("pick(none, 10, 20, 30)")));

  const good = check(make({
    params: { k: { value: 1, min: 0, max: 2, step: 1 } },
    vars: { d: { expr: "pick(k, 1, 2, 3) * 1", unit: "m" } },
    nodes: { b: { type: "box", size: [1, 1, 1] } },
  }));
  assert.ok(good.ok, JSON.stringify(good.issues));

  const bad = check(make({
    params: { k: { value: 1, min: 0, max: 2, step: 1 }, L: { value: 2, min: 1, max: 3, unit: "m" }, T: { value: 2, min: 1, max: 3, unit: "s" } },
    vars: { x: "pick(k, L, T)" },
    nodes: { b: { type: "box", size: [1, 1, 1] } },
  }));
  assert.ok(!bad.ok && bad.issues.some((i) => /pick\(\) mixes/.test(i.message)), JSON.stringify(bad.issues));
});

test("formula-valued tone switches per copy and supports pick and custom tones", () => {
  const doc = make({
    tones: { custom: { light: "#3d8f5a", dark: "#6cc58c" } },
    params: { mode: { value: 1, min: 0, max: 2, step: 1 } },
    nodes: {
      dots: { type: "sphere", repeat: { i: 3 }, at: ["i - 1", 0, 0], r: 0.2, tone: "pick(i, cold, custom, accent)" },
      flag: { type: "box", at: [0, 1, 0], size: [0.5, 0.5, 0.5], tone: "mode > 0.5 ? hot : cold" },
    },
  });
  const r = check(doc);
  assert.ok(r.ok, JSON.stringify(r.issues));
  assert.ok(!r.issues.some((i) => i.path === "tones.custom"), "custom tone in formula must not warn as unused");

  for (const theme of [light, dark]) {
    const items = draw(doc, 0, theme);
    const t = themeOf(doc, theme);
    const dots = items.find((i): i is MeshItem => i.t === "mesh" && i.node === "dots")!;
    assert.equal(dots.n, 3);
    closeRgb(dots.c, t.tones.cold, 0);
    closeRgb(dots.c, t.tones["custom" as keyof typeof t.tones], 4);
    closeRgb(dots.c, t.tones.accent, 8);
    const flag = items.find((i): i is MeshItem => i.t === "mesh" && i.node === "flag")!;
    closeRgb(flag.c, t.tones.hot, 0);
  }
});

test("unknown tone typo gives a helpful error", () => {
  const b = compileBlock(make({ nodes: { a: { type: "box", size: [1, 1, 1], tone: "acsent" } } }));
  assert.ok(!compiled(b));
  assert.ok(b.issues.some((i) => i.path === "nodes.a.tone" && /not a tone/.test(i.message) && /accent/.test(i.hint ?? "")), JSON.stringify(b.issues));
});
