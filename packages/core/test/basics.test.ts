import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compileBlock, compiled } from "../src/block.ts";
import { check } from "../src/check.ts";
import { compile, Scope } from "../src/expr.ts";
import { dark, light, type RGB } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { placeOf } from "../src/place.ts";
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

test("spacing, timing and waveform helpers compute exact values and respect units", () => {
  assert.equal(evalExpr("even(0, 5, -2, 2)"), -2);
  assert.equal(evalExpr("even(2, 5, -2, 2)"), 0);
  assert.equal(evalExpr("even(4, 5, -2, 2)"), 2);
  assert.equal(evalExpr("even(0, 1, -2, 2)"), 0);

  assert.equal(evalExpr("slot(0, 4, 0, 8)"), 1);
  assert.equal(evalExpr("slot(3, 4, 0, 8)"), 7);

  assert.equal(evalExpr("unmix(2, 6, 1)"), 0);
  assert.equal(evalExpr("unmix(2, 6, 4)"), 0.5);
  assert.equal(evalExpr("unmix(2, 6, 9)"), 1);

  assert.equal(evalExpr("remap(4, 2, 6, 10, 20)"), 15);
  assert.equal(evalExpr("remap(0, 2, 6, 10, 20)"), 10);
  assert.equal(evalExpr("remap(9, 2, 6, 10, 20)"), 20);

  assert.ok(Math.abs(evalExpr("bounce(0)") - 0) < 1e-12);
  assert.ok(Math.abs(evalExpr("bounce(0.5)") - 0.5) < 1e-12);
  assert.ok(Math.abs(evalExpr("bounce(1)") - 1) < 1e-12);
  assert.ok(Math.abs(evalExpr("bounce(1.5)") - 0.5) < 1e-12);
  assert.ok(Math.abs(evalExpr("bounce(2)") - 0) < 1e-12);
  assert.ok(Math.abs(evalExpr("bounce(-0.25)") - 0.25) < 1e-12);

  assert.equal(evalExpr("pulse(1, 2, 4, 5, 0.5)"), 0);
  assert.equal(evalExpr("pulse(1, 2, 4, 5, 3)"), 1);
  assert.equal(evalExpr("pulse(1, 2, 4, 5, 6)"), 0);
  assert.ok(Math.abs(evalExpr("pulse(1, 2, 4, 5, 1.5)") - 0.5) < 1e-12);

  const ok = check(make({
    time: { duration: 4, unit: "s" },
    params: {
      a: { value: 1, min: 0, max: 2, unit: "m" },
      b: { value: 5, min: 3, max: 8, unit: "m" },
      sec: { value: 1, hidden: true, unit: "s" },
    },
    vars: {
      p: { expr: "even(1, 3, a, b)", unit: "m" },
      q: { expr: "slot(0, 4, a, b)", unit: "m" },
      u: { expr: "unmix(0*sec, 4*sec, t)", unit: "1" },
      y: { expr: "remap(t, 0*sec, 4*sec, a, b)", unit: "m" },
      w: { expr: "pulse(0.5*sec, 1*sec, 3*sec, 3.5*sec, t)", unit: "1" },
      z: { expr: "bounce(t/sec)", unit: "1" },
    },
    nodes: { box: { type: "box", at: ["y/a", 0, 0], size: [1, 1, 1] } },
  }));
  assert.ok(ok.ok, JSON.stringify(ok.issues));
});

test("bucket draws single fill, stacked layers, wave, mark, spout and live ports", () => {
  const doc = make({
    maps: { when: ["#173f7a", "#59b8a8", "#d9572b"] },
    params: { h: { value: 0.6, min: 0, max: 1, step: 0.05 } },
    nodes: {
      cup: { type: "bucket", at: [-2, 0, 0], size: [1.8, 2.2], level: "h", mark: 0.8, markLabel: "10 ml", spout: "right", spoutAt: 0.85, wave: "0.03*sin(6*px)", tone: "cold", label: "Cup" },
      stack: { type: "bucket", at: [2, 0, 0], size: [1.8, 2.2], shape: "round", layers: { count: 4, height: "0.15", color: "i" }, map: "when", range: [0, 3], label: "Layers" },
      floatDot: { type: "sphere", at: "cup.surface", r: 0.08, tone: "accent" },
      drain: { type: "line", points: ["cup.spout", [0, -1, 0]], tone: "cold" },
    },
  });
  const r = check(doc);
  assert.ok(r.ok, JSON.stringify(r.issues));
  for (const flat of [0, 1]) {
    const items = draw(doc, 0, light, flat);
    const cupMeshes = items.filter((i): i is MeshItem => i.t === "mesh" && i.node === "cup");
    const stackMeshes = items.filter((i): i is MeshItem => i.t === "mesh" && i.node === "stack");
    assert.ok(cupMeshes.length >= 1, `cup meshes at flat=${flat}`);
    assert.ok(stackMeshes.some((m) => m.n >= 4), `stacked layers mesh at flat=${flat}`);
    const dot = items.find((i): i is MeshItem => i.t === "mesh" && i.node === "floatDot")!;
    // surface port sits above bucket bottom (-1.1) and below top (+1.1)
    assert.ok(dot.m[13] > -0.5 && dot.m[13] < 0.8, `surface port y=${dot.m[13]}`);
  }
});

test("wheel draws all five kinds and rotates rim/mark ports with angle", () => {
  const doc = make({
    params: { th: { value: 1.2, min: 0, max: 6.28, step: 0.1 } },
    nodes: {
      sp: { type: "wheel", at: [-4, 0, 0], r: 0.8, kind: "spokes", count: 6, angle: "th", mark: true, label: "Flywheel" },
      bl: { type: "wheel", at: [-2, 0, 0], r: 0.8, kind: "blades", count: 8, angle: "th", tone: "accent", label: "Turbine" },
      gr: { type: "wheel", at: [0, 0, 0], r: 0.8, kind: "gear", count: 14, angle: "-th", mark: true, label: "Gear" },
      ds: { type: "wheel", at: [2, 0, 0], r: 0.8, kind: "disc", angle: "th", label: "Disc" },
      tr: { type: "wheel", at: [4, 0, 0], r: 0.8, kind: "tyre", angle: "-th", mark: true, label: "Tyre" },
      pin: { type: "sphere", at: "sp.rim", r: 0.08, tone: "accent" },
    },
  });
  const r = check(doc);
  assert.ok(r.ok, JSON.stringify(r.issues));
  const items = draw(doc, 0, light, 0);
  for (const id of ["sp", "bl", "gr", "ds", "tr"]) {
    assert.ok(items.some((i) => i.t === "mesh" && i.node === id), `${id} drawn`);
  }
  const pin = items.find((i): i is MeshItem => i.t === "mesh" && i.node === "pin")!;
  assert.ok(Math.abs(pin.m[12] - (-4 + 0.8 * Math.cos(1.2))) < 1e-4);
  assert.ok(Math.abs(pin.m[13] - (0.8 * Math.sin(1.2))) < 1e-4);
});

test("particles draws stream, rise, gas, radial, shear profile, and variable speed", () => {
  const doc = make({
    time: { duration: 4, unit: "s" },
    nodes: {
      pipe: { type: "particles", kind: "stream", from: [-3, 1.5, 0], to: [3, 1.5, 0], width: 0.8, count: 80, r: 0.04, speed: "2*(1 - (2*py)^2)", tone: "cold" },
      nozzle: { type: "particles", kind: "stream", from: [-3, 0, 0], to: [3, 0, 0], width: 0.6, count: 60, r: 0.04, speed: "1 + 3*exp(-((px - 0.5)/0.15)^2)", tone: "velocity" },
      steam: { type: "particles", kind: "rise", from: [-2, -2, 0], to: [-2, -0.5, 0], width: 0.3, spread: 0.5, grow: 1.2, fade: true, count: 40, r: 0.04, speed: 1, tone: "muted" },
      atoms: { type: "particles", kind: "gas", at: [0, -1.5, 0], size: [1.4, 1.2], count: 40, r: 0.05, speed: 1.5, tone: "hot" },
      burst: { type: "particles", kind: "radial", at: [2.5, -1.5, 0], width: 1.1, fade: true, count: 40, r: 0.04, speed: 1.2, color: "u", map: "thermal", range: [0, 1] },
    },
  });
  const r = check(doc);
  assert.ok(r.ok, JSON.stringify(r.issues));
  const f0 = draw(doc, 0, light, 0);
  const f1 = draw(doc, 1.2, light, 0);
  for (const id of ["pipe", "nozzle", "steam", "atoms", "burst"]) {
    const m0 = f0.find((i): i is MeshItem => i.t === "mesh" && i.node === id)!;
    const m1 = f1.find((i): i is MeshItem => i.t === "mesh" && i.node === id)!;
    assert.ok(m0 && m1 && m0.n > 0 && m1.n > 0, `${id} drawn`);
    // Particles actually moved between t = 0 and t = 1.2
    let moved = false;
    for (let k = 0; k < Math.min(m0.n, m1.n); k++) {
      if (Math.abs(m0.m[k * 16 + 12] - m1.m[k * 16 + 12]) > 1e-3 || Math.abs(m0.m[k * 16 + 13] - m1.m[k * 16 + 13]) > 1e-3) {
        moved = true;
        break;
      }
    }
    assert.ok(moved, `${id} must move over time`);
  }
});

test("1000 particles render well under 1 ms per frame in Node with reused buffers", () => {
  const doc = make({
    time: { duration: 10, unit: "s" },
    nodes: {
      p: { type: "particles", kind: "stream", from: [-5, 0, 0], to: [5, 0, 0], width: 1.5, count: 1000, r: 0.04, speed: "2*(1 - (2*py)^2)", tone: "cold" },
    },
  });
  const b = compileBlock(doc);
  assert.ok(compiled(b), JSON.stringify(b.issues));
  const sim = new Sim(b.program);
  const runner = new SceneRunner(b.scene, sim);
  const opts = { theme: light, width: 10, flat: 0 };
  // Warm up JIT and allocate reusable typed arrays once
  for (let k = 0; k < 20; k++) {
    sim.at(k * 0.05);
    runner.items(opts);
  }
  const first = runner.items(opts).find((i): i is MeshItem => i.t === "mesh" && i.node === "p")!;
  assert.equal(first.n, 1000);
  const refM = first.m;
  // The best of some short runs, so that other work on the machine does not count
  let best = Infinity;
  for (let q = 0; q < 12; q++) {
    const t0 = performance.now();
    for (let k = 0; k < 20; k++) {
      sim.at(1 + (q * 20 + k) * 0.03);
      const mesh = runner.items(opts)[0] as MeshItem;
      assert.equal(mesh.m, refM, "instance matrix buffer must be reused across frames");
    }
    best = Math.min(best, (performance.now() - t0) / 20);
  }
  assert.ok(best < 1, `1000 particles took ${best.toFixed(3)} ms/frame, expected < 1 ms`);
});

/** Every copy of the meshes of a node: its place, and how far it reaches along x and y */
const pieces = (items: Item[], id: string) => items.flatMap((i) => (i.t === "mesh" && i.node === id ? Array.from({ length: i.n }, (_, k) => {
  const m = i.m.subarray(k * 16, k * 16 + 16);
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let q = 0; q < i.geo.c.length; q += 3) {
    const [a, b, c] = i.geo.c.subarray(q, q + 3);
    const [x, y] = [m[0] * a + m[4] * b + m[8] * c + m[12], m[1] * a + m[5] * b + m[9] * c + m[13]];
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return { x0, x1, y0, y1, corners: i.geo.c.length / 3, color: [...i.c.subarray(k * 4, k * 4 + 3)] };
}) : []));
const near = (a: number, b: number, tol = 1e-3) => assert.ok(Math.abs(a - b) < tol, `${a} is not ${b}`);
const placed = (doc: StemDoc, t = 0) => {
  const b = compileBlock(doc);
  assert.ok(compiled(b), JSON.stringify(b.issues));
  const sim = new Sim(b.program);
  sim.at(t);
  return (id: string, port?: string) => placeOf(b.scene.byId.get(id)!, port, sim.e).at;
};

test("the liquid in a drawn bucket goes from wall to wall and fills the spout", () => {
  const doc = make({ nodes: { b: { type: "bucket", size: [2, 3], level: 0.5, spout: "right", spoutAt: 0.2 }, w: { type: "bucket", at: [5, 0, 0], size: [2, 3], level: 0.5, wave: "0.1*sin(6.283*px)" } } });
  const [body, spout] = pieces(draw(doc, 0, light, 1), "b");
  near(body.x0, -1); near(body.x1, 1); near(body.y0, -1.5); near(body.y1, 0);
  near(spout.x0, 1);
  const end = placed(doc)("b", "spout");
  near(spout.x1, end[0]);
  near((spout.y0 + spout.y1) / 2, end[1]);
  const [wave] = pieces(draw(doc, 0, light, 1), "w");
  near(wave.y1, 0.1); near(wave.y0, -1.5);
});

test("a wheel is round, and its spokes reach from the hub into the rim", () => {
  for (const kind of ["spokes", "tyre"]) {
    const [rim, ...rest] = pieces(draw(make({ nodes: { w: { type: "wheel", r: 2, kind, count: 4, mark: false } } })), "w");
    near(rim.x1, 2); near(rim.y1, 2);
    // Outer and inner edge, front and back, two normals each: at least 32 corners in each circle
    assert.ok(rim.corners >= 32 * 4, `${rim.corners} corners`);
    const inner = 2 * (kind === "tyre" ? 0.62 : 0.82);
    const spoke = rest.find((p) => p.x0 > 0 && p.x1 - p.x0 > 0.5 && p.y1 - p.y0 < 0.5)!;
    assert.ok(spoke.x0 < 2 * 0.18 && spoke.x1 > inner && spoke.x1 < 2, JSON.stringify(spoke));
  }
});

test("a crank moves the piston like a real one, and the gas fills the bore", () => {
  const doc = (angle: number, more = {}) => make({ nodes: { p: { type: "piston", size: [2, 4], crank: { r: 0.8, rod: 2.4, angle, clearance: 0.5 }, ...more } } });
  for (const a of [0, 0.7, Math.PI / 2, Math.PI, 5]) {
    const at = placed(doc(a));
    // Slider crank: distance from the shaft to the wrist pin
    const reach = at("p", "crank")[1] - at("p", "rod")[1];
    near(reach, 0.8 * Math.cos(a) + Math.sqrt(2.4 ** 2 - (0.8 * Math.sin(a)) ** 2), 1e-9);
    const [gas] = pieces(draw(doc(a), 0, light, 1), "p");
    near(gas.x0, -1); near(gas.x1, 1); near(gas.y1, at("p", "face")[1]);
  }
  near(placed(doc(0))("p", "face")[1], -2 + 0.5);
  // The crank decides, whatever `volume` says
  near(placed(doc(1, { volume: 0.9 }))("p", "face")[1], placed(doc(1))("p", "face")[1]);
  for (const [dir, x, y] of [["up", 0, 1], ["down", 0, -1], ["right", 1, 0], ["left", -1, 0]] as const) {
    const at = placed(make({ nodes: { p: { type: "piston", size: [1, 2], dir, volume: 0.5, rod: 1 } } }));
    assert.ok(at("p", "rod")[0] * x + at("p", "rod")[1] * y > 0.9, dir);
  }
});

test("a jet falls as a stone does, gets thinner, and lands on a level that rises", () => {
  const doc = make({
    time: { duration: 4 },
    nodes: {
      j: { type: "jet", from: [0, 3, 0], vx: 2, g: 8, floor: -1, r: 0.2, splash: false },
      c: { type: "bucket", at: [4, 0, 0], size: [1, 2], level: "t/4" },
      k: { type: "jet", from: [2, 3, 0], to: "c.surface", g: 8, r: 0.1, splash: false },
    },
  });
  const land = placed(doc)("j", "land");
  near(land[0], 2 * 1); near(land[1], -1); // 4 down at 8 takes 1
  const items = draw(doc, 0, light, 1);
  const ring = (k: number) => {
    const c = (items.find((i) => i.node === "j") as MeshItem).geo.c;
    const at = (j: number) => [c[(k * 10 + j) * 3], c[(k * 10 + j) * 3 + 1], c[(k * 10 + j) * 3 + 2]];
    return Math.hypot(...at(0).map((v, q) => v - at(5)[q])) / 2;
  };
  near(ring(0), 0.2);
  // Speed 2 at the start and hypot(2, 8) at the end: the flow is the same, but for the waves of 7 %
  // One ring before the end, which the ground cuts level
  const thin = 0.2 * Math.sqrt(2 / Math.hypot(2, 8 * 30 / 32));
  near(ring(30), thin, thin * 0.08);
  // In each frame it ends at the level of that frame, not of the one before
  const b = compileBlock(doc);
  assert.ok(compiled(b));
  const sim = new Sim(b.program);
  const run = new SceneRunner(b.scene, sim);
  const skins = new Set<Float32Array>();
  for (const t of [0, 1, 3, 2]) {
    sim.at(t);
    const c = (run.items({ theme: light, width: 6, flat: 1 }).find((i) => i.node === "k") as MeshItem).geo.c;
    skins.add(c);
    near(c[c.length - 2], -1 + t / 2);
    near(c[c.length - 3], 4);
    for (let q = 1; q < c.length; q += 3) assert.ok(c[q] > -1 + t / 2 - 1e-4, "nothing hangs below the surface");
  }
  assert.equal(skins.size, 1, "the buffers stay");
  assert.equal(draw(make({ nodes: { j: { type: "jet", from: [0, 0, 0], floor: 1 } } })).filter((i) => i.node === "j").length, 0, "it cannot land above its opening");
});

test("bars stand on one line, go below it, and keep an earlier value behind", () => {
  const doc = make({ nodes: { b: { type: "bars", values: [2, -1, 4], max: 4, size: [3, 2], ghost: [3, 0, 4], labels: ["P", "I", "Sum"], tone: "pick(i, cold, hot, ink)" } } });
  assert.ok(check(doc).ok, JSON.stringify(check(doc).issues));
  const all = pieces(draw(doc, 0, light, 1), "b");
  const bar = (tone: "cold" | "hot" | "ink") => all.find((p) => Math.abs(p.color[0] - light.tones[tone][0]) < 1e-5 && Math.abs(p.color[2] - light.tones[tone][2]) < 1e-5)!;
  near(bar("cold").y0, 0); near(bar("cold").y1, 1);
  near(bar("hot").y0, -0.5); near(bar("hot").y1, 0);
  near(bar("ink").y1, 2);
  assert.ok(all.some((p) => Math.abs(p.y1 - 1.5) < 1e-3), "the value before");
  const at = placed(doc);
  near(at("b", "bar1")[0], -1); near(at("b", "bar1")[1], 1); near(at("b", "bar2")[1], -0.5);
  const words = draw(doc, 0, light, 1).filter((i) => i.t === "label" && i.node === "b");
  assert.equal(words.length, 3);
  const lies = placed(make({ nodes: { b: { type: "bars", values: "i + 1", count: 2, max: 2, size: [2, 3], dir: "right" } } }));
  near(lies("b", "bar1")[0], 1.5); near(lies("b", "bar1")[1], 0.5); near(lies("b", "bar2")[0], 3);
  const bad = compileBlock(make({ nodes: { b: { type: "bars", values: "i", max: 2 } } }));
  assert.ok(!compiled(bad) && bad.issues.some((i) => i.path === "nodes.b.count"), JSON.stringify(bad.issues));
});

test("in the Otto engine a spoke turns with the crank", () => {
  const doc = JSON.parse(readFileSync(new URL("../../../blocks/json/otto-cycle.json", import.meta.url), "utf8")) as StemDoc;
  const b = compileBlock(doc);
  assert.ok(compiled(b), JSON.stringify(b.issues));
  const sim = new Sim(b.program);
  for (const t of [0.3, 0.9, 1.7]) {
    sim.at(t);
    const engine = b.scene.byId.get("engA")!, wheel = b.scene.byId.get("wheelA")!;
    const hub = placeOf(wheel, "center", sim.e).at, spot = placeOf(wheel, "rim", sim.e).at;
    const pin = placeOf(engine, "pin", sim.e).at;
    near(Math.sin(Math.atan2(pin[1] - hub[1], pin[0] - hub[0]) - Math.atan2(spot[1] - hub[1], spot[0] - hub[0])), 0, 1e-6);
  }
});

test("a bulb grows its halo and its rays with the power, and an off one has none", () => {
  const at = (power: number, theme = light) => draw(make({ nodes: { b: { type: "bulb", r: 1, power, socket: "none" } } }), 0, theme, 1);
  const wide = (items: Item[]) => Math.max(...pieces(items, "b").map((p) => p.x1));
  const lines = (items: Item[]) => items.filter((i) => i.t === "line" && i.node === "b").length;
  for (const theme of [light, dark]) {
    const [off, dim, full] = [0, 0.2, 1].map((p) => at(p, theme));
    near(wide(off), 1);
    assert.ok(wide(dim) > 1.2 && wide(full) > wide(dim) + 0.3);
    assert.equal(lines(off), 2, "only its wire and the edge of the glass");
    assert.ok(lines(full) > 8, "rays, which can be read without colour");
  }
  const at2 = placed(make({ nodes: { b: { type: "bulb", at: [1, 2, 0], r: 0.5, socket: "up" } } }));
  near(at2("b", "base")[1], 2 + 0.5 * 1.72); near(at2("b", "left")[0], 0.5);
});

test("a person is as tall as said, stands on the ground, and reaches its hands", () => {
  const box = (more: object) => {
    const all = pieces(draw(make({ nodes: { p: { type: "person", height: 2, ...more } } })), "p");
    return { x0: Math.min(...all.map((p) => p.x0)), x1: Math.max(...all.map((p) => p.x1)), y0: Math.min(...all.map((p) => p.y0)), y1: Math.max(...all.map((p) => p.y1)) };
  };
  const tall = box({});
  near(tall.y1, 2, 0.03);
  for (const pose of ["stand", "push", "pull", "sit"]) {
    const b = box({ pose });
    near(b.y0, 0, 0.03);
    assert.ok(b.y1 <= 2.02, pose);
    const [r, l] = ["right", "left"].map((dir) => placed(make({ nodes: { p: { type: "person", height: 2, pose, dir } } }))("p", "hands"));
    near(r[0], -l[0]); near(r[1], l[1]);
  }
  near(box({ pose: "push" }).x1, placed(make({ nodes: { p: { type: "person", height: 2, pose: "push" } } }))("p", "hands")[0], 0.06);
});

test("the wheels of a vehicle turn as far as it goes, and stand on the ground", () => {
  for (const [kind, r] of [["car", 0.33], ["truck", 0.5], ["bicycle", 0.34], ["cart", 0.2]] as const) {
    for (const [dir, s] of [["right", 1], ["left", -1]] as const) {
      const at = (moved: number) => (draw(make({ nodes: { v: { type: "vehicle", kind, dir, moved } } })) as MeshItem[]).filter((i) => i.t === "mesh" && i.node === "v");
      const all = pieces(at(0), "v");
      near(Math.min(...all.map((p) => p.y0)), 0, 1e-3);
      // A turn of 2*pi*r brings every hole or spoke back, and a small way does not
      const flat = (items: MeshItem[]) => items.flatMap((i) => [...i.m.subarray(0, i.n * 16)]);
      const [a, b, c] = [flat(at(0)), flat(at(2 * Math.PI * r)), flat(at(0.05))];
      assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 1e-4), `${kind} comes round`);
      assert.ok(a.some((v, i) => Math.abs(v - c[i]) > 1e-3), `${kind} turns`);
      const p = placed(make({ nodes: { v: { type: "vehicle", kind, dir } } }));
      assert.ok(p("v", "front")[0] * s > 0 && p("v", "axle2")[0] * s > 0 && p("v", "axle1")[0] * s < 0);
    }
  }
  const v = placed(make({ nodes: { v: { type: "vehicle", kind: "truck", length: 4 } } }));
  near(v("v", "front")[0] - v("v", "back")[0], 4);
});
