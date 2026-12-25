import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock } from "../src/block.ts";
import { cameraOf, project } from "../src/camera.ts";
import { capsOf, facesOf, gone, leaves, type Cap, type Cut } from "../src/cut.ts";
import { light } from "../src/look.ts";
import { apply, cross, dot, type M4, type V3 } from "../src/math.ts";
import { toPixels } from "../src/raster.ts";
import { pick, type Item, type MeshItem } from "../src/scene.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const near = (a: number, b: number, tol = 1e-6, say = "") => assert.ok(Math.abs(a - b) <= tol, `${say} ${a} is not ${b}`);
const docOf = (nodes: object, more: object = {}) => ({ stem: 1, id: "t", title: "A cut", about: "Only here for a test.", nodes, ...more }) as unknown as StemDoc;
const stem = (nodes: object, more: object = {}) => new Stem(docOf(nodes, more), { calm: true });
const mesh = (s: Stem, id: string) => s.items().find((i): i is MeshItem => i.t === "mesh" && i.node === id)!;
const errs = (nodes: object) => compileBlock(docOf(nodes)).issues.filter((i) => i.level === "error").map((i) => i.path);

/** The faces of an item in the scene. */
const facesIn = (it: MeshItem): V3[][][] => {
  const m = [...it.m.slice(0, 16)] as unknown as M4;
  return facesOf(it.geo).map((f) => f.map((r) => r.map((i) => apply(m, it.geo.c[i * 3], it.geo.c[i * 3 + 1], it.geo.c[i * 3 + 2]))));
};
/** Twice the area of a ring, as a vector. */
const swept = (r: V3[]) => r.reduce<V3>((s, p, k) => {
  const c = cross(p, r[(k + 1) % r.length]);
  return [s[0] + c[0], s[1] + c[1], s[2] + c[2]];
}, [0, 0, 0]);
const areaOf = (r: V3[]) => Math.hypot(...swept(r)) / 2;
/** Area of a cap: what is inside an odd number of rings. The rings of these shapes lie in one another or apart. */
const capArea = (c: Cap) => {
  const by = [...c.rings].sort((a, b) => areaOf(b) - areaOf(a));
  const [t, q] = [0, 1, 2].filter((i) => i !== [0, 1, 2].reduce((m, i) => (Math.abs(c.plane[i]) > Math.abs(c.plane[m]) ? i : m), 0));
  const inside = (p: V3, r: V3[]) => r.reduce((on, a, k) => {
    const b = r[(k + 1) % r.length];
    return a[q] > p[q] !== b[q] > p[q] && p[t] < ((b[t] - a[t]) * (p[q] - a[q])) / (b[q] - a[q]) + a[t] ? !on : on;
  }, false);
  return by.reduce((s, r, i) => s + (by.slice(0, i).filter((o) => inside(r[0], o)).length % 2 ? -1 : 1) * areaOf(r), 0);
};
const caps = (it: MeshItem) => capsOf(facesIn(it), it.cut!, 1e-6, 8);
/** Volume under what is left and its caps, from the flux of the place through the skin. It is right only when the skin is closed. */
const volume = (it: MeshItem) => {
  const faces = facesIn(it);
  let v = 0;
  for (const f of faces) for (const piece of leaves(f, it.cut!, 1e-6)) for (const r of piece) v += dot(r[0], swept(r)) / 6;
  for (const c of caps(it)) {
    const n = Math.hypot(c.plane[0], c.plane[1], c.plane[2]);
    // The face of the cut looks to the side that is gone
    v += (c.plane[3] / n) * capArea(c) / 3;
  }
  return v;
};
const TAU = Math.PI * 2;

test("without a word more, the front half goes and the face is closed", () => {
  const it = mesh(stem({ a: { type: "box", at: [1, 2, 3], size: [2, 1, 4], cut: {} } }), "a");
  assert.deepEqual([...it.cut!.a].map((v) => v + 0), [0, 0, -1, 3]);
  const [cap, ...more] = caps(it);
  assert.equal(more.length, 0);
  near(capArea(cap), 2, 1e-9, "face");
  near(volume(it), 4, 1e-6, "what is left");
});
test("a pipe keeps its bore: the face has two strips, not one sheet", () => {
  const it = mesh(stem({ a: { type: "cylinder", axis: "x", h: 3, r: 1, inner: 0.8, cut: {} } }), "a");
  const [cap] = caps(it);
  assert.equal(cap.rings.length, 2);
  near(capArea(cap), 2 * 3 * 0.2, 0.01);
  // Straight across it, the hole is a hole in the face
  const across = mesh(stem({ a: { type: "cylinder", axis: "x", h: 3, r: 1, inner: 0.8, cut: { normal: [1, 0, 0] } } }), "a");
  near(capArea(caps(across)[0]), Math.PI * (1 - 0.64), 0.03);
});
test("lathes, extrusions and balls are closed too", () => {
  const cup = { type: "lathe", profile: [[0, 0], [1, 0], [1, 1], [0.8, 1], [0.8, 0.2], [0, 0.2]], cut: {} };
  near(capArea(caps(mesh(stem({ a: cup }), "a"))[0]), 2 * (0.2 + 0.2 * 0.8), 0.01, "cup");
  const plate = { type: "extrude", rect: { w: 2, h: 2 }, holes: [{ r: 0.5 }], depth: 0.5, cut: { normal: [1, 0, 0] } };
  near(capArea(caps(mesh(stem({ a: plate }), "a"))[0]), 2 * 0.5 - 1 * 0.5, 0.02, "plate");
  near(capArea(caps(mesh(stem({ a: { type: "sphere", r: 1, cut: {} } }), "a"))[0]), Math.PI, 0.05, "ball");
});
test("a wedge takes out its angle, also when that is more than half a turn", () => {
  for (const [angle, share] of [["pi/2", 0.75], ["pi", 0.5], ["3*pi/2", 0.25]] as const) {
    const it = mesh(stem({ a: { type: "cylinder", h: 2, r: 1, cut: { wedge: angle } } }), "a");
    near(volume(it) / (Math.PI * 2), share, 0.01, angle);
    // Two faces from the axis to the skin
    near(caps(it).reduce((s, c) => s + capArea(c), 0), 4, 0.03, `faces of ${angle}`);
  }
});
test("a wedge opens to the reader, or away from `normal`", () => {
  const open = (cut: object) => mesh(stem({ a: { type: "cylinder", h: 2, r: 1, cut } }), "a").cut!;
  assert.ok(gone(open({ wedge: 1 }), [-0.5, 0, 0.5]) && !gone(open({ wedge: 1 }), [0.5, 0, -0.5]));
  assert.ok(gone(open({ wedge: 1, normal: [-1, 0, 0] }), [0.5, 0, 0]) && !gone(open({ wedge: 1, normal: [-1, 0, 0] }), [-0.5, 0, 0.5]));
});
test("amount goes from whole to cut, evenly, and stays between them", () => {
  const s = stem({ a: { type: "box", size: [2, 2, 2], cut: { amount: "k" } } }, { params: { k: { value: 0, min: -1, max: 2 } } });
  const left = (k: number) => (s.set({ k }), mesh(s, "a"));
  assert.equal(left(0).cut, undefined);
  assert.equal(left(-1).cut, undefined);
  for (const [k, v] of [[0.25, 7], [0.5, 6], [1, 4], [2, 4]]) near(volume(left(k)), v, 1e-6, `k = ${k}`);
  // A slice opens from nothing
  const w = stem({ a: { type: "cylinder", h: 2, r: 1, cut: { wedge: "pi", amount: "k" } } }, { params: { k: { value: 0.5, min: 0, max: 1 } } });
  near(volume(mesh(w, "a")) / TAU, 0.75, 0.01);
});
test("a group cuts all of its parts at one plane, and one of them can stay whole", () => {
  const s = stem({
    g: { type: "group", at: [0, 0, 1], cut: { amount: "k" } },
    big: { type: "box", in: "g", size: [2, 2, 4] },
    small: { type: "box", in: "g", size: [1, 1, 1] },
    core: { type: "sphere", in: "g", r: 0.3, cut: "none" },
  }, { params: { k: { value: 0.5, min: 0, max: 1 } } });
  // The plane starts at the front of the largest part, at z = 3, and ends at the group, at z = 1
  for (const id of ["big", "small"]) near(mesh(s, id).cut!.a[3], 2, 1e-6, id);
  assert.equal(mesh(s, "core").cut, undefined);
  s.set({ k: 1 });
  near(mesh(s, "big").cut!.a[3], 1);
});
test("`local` lets the cut turn with its part", () => {
  const cut = (more: object) => mesh(stem({ a: { type: "box", at: [2, 0, 0], rot: [0, "pi/2", 0], size: [1, 1, 1], cut: { normal: [0, 0, -1], ...more } } }), "a").cut!.a;
  const turned = cut({ local: true });
  near(turned[0], -1);
  near(turned[2], 0);
  near(turned[3], 2);
  near(cut({})[2], -1);
});
test("a hand goes through the opening and takes what is inside, or the face", () => {
  const cam = cameraOf({ yaw: 0, pitch: 0, fov: 0.012, width: 8, center: [0, 0, 0] }, 1.6);
  const at = (cut: object | undefined, x: number, y: number) => {
    const s = stem({ shell: { type: "cylinder", axis: "x", h: 3, r: 1, inner: 0.8, ...(cut && { cut }) }, core: { type: "sphere", r: 0.3 } });
    const [px, py] = project(cam, x, y, 0);
    return pick(s.items(), cam, px, py, 800, 500);
  };
  assert.equal(at(undefined, 0, 0)?.node, "shell");
  assert.equal(at({}, 0, 0)?.node, "core");
  const face = at({}, 0, 0.9)!;
  assert.equal(face.node, "shell");
  near(face.at[2], 0, 0.02, "the face of the cut");
});
test("pixels: the face is copper with lines, or plain, or has the colour that is asked for", () => {
  const cam = cameraOf({ yaw: 0, pitch: 0, fov: 0.012, width: 4, center: [0, 0, 0] }, 1);
  const shades = (cut: object) => {
    const p = toPixels(stem({ a: { type: "box", size: [2, 2, 2], material: "steel", cut } }).items() as Item[], cam, { width: 200, theme: light, background: "#ffffff" });
    const seen = new Map<string, number>();
    for (let y = 70; y < 130; y++) for (let x = 70; x < 130; x++) {
      const c = [...p.data.subarray((y * p.width + x) * 4).subarray(0, 3)].join();
      seen.set(c, (seen.get(c) ?? 0) + 1);
    }
    return [...seen].sort((a, b) => b[1] - a[1]);
  };
  const [r, , b] = shades({ face: "plain" })[0][0].split(",").map(Number);
  assert.ok(r > b + 60, "copper");
  assert.equal(shades({ face: "plain" }).length, 1);
  const lined = shades({});
  assert.ok(lined.length > 1 && lined[0][1] > 1200, "lines leave most of the face free");
  const [r2, , b2] = shades({ face: "plain", tone: "cold" })[0][0].split(",").map(Number);
  assert.ok(b2 > r2 + 40, "cold");
});
test("the faces of a cut are given when the solid lies on the edge of the plane", () => {
  const it = mesh(stem({ a: { type: "box", at: [0, 0, 1], size: [2, 2, 2], cut: { at: [0, 0, 0] } } }), "a");
  const c = it.cut as Cut;
  assert.ok(facesIn(it).every((f) => leaves(f, c, 1e-6).every((p) => p.every((r) => r.every((q) => q[2] < 1e-6)))), "all in front is gone");
});
test("faults have a place and say what to do", () => {
  const box = { type: "box", size: [1, 1, 1] };
  assert.deepEqual(errs({ a: { ...box, repeat: { i: 3 }, at: ["2*i", 0, 0], cut: {} } }), ["nodes.a.cut"]);
  assert.deepEqual(errs({ a: { ...box, repeat: { i: 3 }, at: ["2*i", 0, 0], cut: { at: [0, 0, 0] } } }), []);
  assert.deepEqual(errs({ a: { ...box, cut: { axis: "x" } } }), ["nodes.a.cut.axis"]);
  assert.equal(errs({ a: { ...box, cut: { face: "wood" } } }).length, 1);
});
