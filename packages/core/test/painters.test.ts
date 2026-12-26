import assert from "node:assert/strict";
import { test } from "node:test";
import { cameraOf, project, type Camera } from "../src/camera.ts";
import { Canvas, ink, line, paragraph, typeset, type Said } from "../src/canvas.ts";
import { hex, light } from "../src/look.ts";
import { contactSheet, pageView, sceneView, trouble } from "../src/preview.ts";
import { toPixels } from "../src/raster.ts";
import type { Item } from "../src/scene.ts";
import { Stem } from "../src/stem.ts";
import { still } from "../src/still.ts";
import { toSvg } from "../src/svg.ts";
import type { StemDoc } from "../src/types.ts";

export const tiny = (nodes: object, more: object = {}): Stem => new Stem({ stem: 1, id: "t", title: "t", about: "t", nodes, ...more } as unknown as StemDoc, { calm: true });
const WHITE = "#ffffff";
const W = 320;
const front: Camera = cameraOf({ yaw: 0, pitch: 0, fov: 0.012, width: 8, center: [0, 0, 0] }, 1.6);
const paint = (items: readonly Item[], cam = front) => {
  const p = toPixels(items, cam, { width: W, theme: light, background: WHITE });
  return (x: number, y: number) => {
    const q = project(cam, x, y, 0);
    return [...p.data.subarray((Math.floor(q[1] * p.height) * W + Math.floor(q[0] * W)) * 4).subarray(0, 3)];
  };
};
/** The fills of an SVG in the order they are drawn, which is what decides who is in front. */
const drawn = (svg: string) => [...svg.matchAll(/<(path|circle)[^>]*>/g)].map((m) => m[0]);
const reddish = (c: number[]) => c[0] > c[2] + 60;
const bluish = (c: number[]) => c[2] > c[0] + 60;

// A red block behind, a blue one in front of its right half, and a clear one in front of its left half
const SCENE = {
  near: { type: "box", at: [1, 0, 1], size: [2, 1, 0.5], tone: "velocity" },
  far: { type: "box", at: [0, 0, -1], size: [4, 3, 0.5], tone: "force", label: "Wall {2 + 1:2|m}" },
  pane: { type: "box", at: [-1.2, 0, 1], size: [1, 1, 0.5], tone: "velocity", opacity: 0.5 },
  name: { type: "label", at: [0, 2, 0], text: "$v_0$ & <b>" },
};

test("pixels: what is nearer hides what is behind it, whatever the order of the nodes", () => {
  for (const nodes of [SCENE, Object.fromEntries(Object.entries(SCENE).reverse())]) {
    const at = paint(tiny(nodes).items());
    assert.ok(bluish(at(1, 0)), `front: ${at(1, 0)}`);
    assert.ok(reddish(at(1, 1.2)), `beside it: ${at(1, 1.2)}`);
    assert.deepEqual(at(3.5, 0), [255, 255, 255]);
  }
});
test("pixels: a clear part mixes with what is behind it, and hides nothing", () => {
  const items = tiny(SCENE).items();
  const at = paint(items);
  const [through, wall, block] = [at(-1.2, 0), at(-1.2, 1.2), at(1, 0)];
  for (const i of [0, 2]) assert.ok((through[i] - wall[i]) * (block[i] - through[i]) > 0, `${through} lies between ${wall} and ${block}`);
  // Behind the wall it is not seen at all
  const hidden = paint(tiny({ far: SCENE.far, pane: { ...SCENE.pane, at: [-1.2, 0, -3] } }).items());
  assert.deepEqual(hidden(-1.2, 0), paint(tiny({ far: SCENE.far }).items())(-1.2, 0));
});
test("pixels: a cut part shows its section, and a line lies on a face", () => {
  const cut = paint(tiny({ b: { type: "box", size: [3, 2, 2], material: "steel", cut: { at: [0, 0, 0], normal: [0, 0, -1] } } }).items());
  assert.ok(reddish(cut(0, 0)), `${cut(0, 0)}`);
  const lined = paint(tiny({ b: { type: "box", size: [3, 2, 1], material: "white" }, l: { type: "line", points: [[-1, 0, 0.5], [1, 0, 0.5]], tone: "ink", width: 4 } }).items());
  assert.ok(lined(0, 0)[0] < 90 && lined(0, 0.6)[0] > 150, `${lined(0, 0)} on ${lined(0, 0.6)}`);
});

test("SVG: the same scene, farthest first, with its opacity", () => {
  const s = tiny(SCENE);
  const svg = toSvg(s.items(true), front, { env: s.env, width: W });
  const tone = (d: string) => {
    const c = ink(/fill="(#\w{6})"/.exec(d)![1]);
    return reddish(c) ? "far" : d.includes("opacity") ? "pane" : "near";
  };
  const all = drawn(svg).map(tone);
  assert.deepEqual([...new Set(all)].sort(), ["far", "near", "pane"]);
  assert.ok(all.lastIndexOf("far") < Math.min(all.indexOf("near"), all.indexOf("pane")), all.join());
  assert.match(svg, /opacity="0\.5"/);
});
test("SVG: a part that is fully hidden is not written", () => {
  const nodes = { wall: { type: "box", size: [4, 3, 0.5], tone: "force" }, ball: { type: "sphere", at: [0, 0, -2], r: 0.4, tone: "velocity" } };
  const [a, b] = [nodes, { wall: nodes.wall, ball: { ...nodes.ball, at: [0, 0, 2] } }].map((n) => {
    const s = tiny(n);
    return toSvg(s.items(true), front, { env: s.env });
  });
  assert.ok(!a.includes("<circle") && b.includes("<circle"));
});
test("SVG: words are escaped, placed at their point, and can be left out", () => {
  const s = tiny(SCENE);
  const svg = toSvg(s.items(true), front, { env: s.env, width: 800, title: 'A "b" <c>' });
  assert.match(svg, /<text x="400" [^>]*text-anchor="middle"[^>]*>v₀ &amp; &lt;b&gt;<\/text>/);
  assert.match(svg, />Wall 3\.0\u202fm<\/text>/);
  assert.match(svg, /aria-label="A &quot;b&quot; &lt;c&gt;"/);
  assert.ok(!toSvg(s.items(true), front, { env: s.env, labels: false }).includes("<text"));
  // The colour behind the scene comes from the page around it, and cannot leave its attribute
  assert.ok(toSvg(s.items(true), front, { env: s.env, background: '"/><script>' }).includes('fill="&quot;/&gt;&lt;script&gt;"'));
  assert.match(toSvg(s.items(true), front, { env: s.env, fade: (n) => (n === "name" ? 0.13 : 1) }), /opacity="0\.13">v₀/);
});

test("canvas: areas, lines and overlaps cover what they should", () => {
  const c = new Canvas(20, 10, WHITE);
  // Half of a pixel, and twice the same place
  c.fill([[[2, 2], [5.5, 2], [5.5, 5], [2, 5]], [[3, 2], [5, 2], [5, 5], [3, 5]]], [0, 0, 0], 0.5);
  const at = (x: number, y: number) => c.data[(y * 20 + x) * 4];
  assert.deepEqual([at(1, 3), at(2, 3), at(4, 3), at(5, 3), at(6, 3), at(4, 6)], [255, 128, 128, 191, 255, 255]);
  c.stroke([[10, 5], [18, 5]], 2, [0, 0, 0]);
  assert.deepEqual([at(14, 3), at(14, 4), at(14, 5), at(14, 6)], [255, 0, 0, 255]);
  // Outside the picture nothing happens
  c.fill([[[-9, -9], [-1, -9], [-1, -1]], [[90, 90], [99, 90], [99, 99]]], [0, 0, 0]);
});
test("canvas: maths has small letters, fractions and roots, and a paragraph keeps to its width", () => {
  const o: Said = { env: new Float64Array(1) as Said["env"], locale: "en" };
  const set = (s: string) => typeset([{ t: "tex", s }], o, { size: 20 });
  const v = set("v_C");
  assert.equal(v.marks.length, 2);
  assert.ok(v.marks[1].size < v.marks[0].size && v.marks[1].y > 0);
  assert.equal(set("\\frac{a}{b}").bars.length, 1);
  assert.ok(set("\\frac{a}{b}").up > set("a").up);
  assert.equal(set("\\sqrt{x}").bars.length, 1);
  const all = paragraph([{ t: "text", s: "One two three four five six seven, and " }, { t: "tex", s: "v^2" }, { t: "text", s: ", then more." }], o, { size: 14 }, 120);
  assert.ok(all.length > 2 && all.every((l) => l.w <= 120), all.map((l) => l.w).join());
  assert.equal(all.flatMap((l) => l.marks.map((g) => g.ch)).join("").replace(/ /g, ""), "Onetwothreefourfivesixseven,andv2,thenmore.");
  // A letter without an outline still takes its place
  assert.ok(line("漢", 14).w > 5);
});

test("preview: words are on the picture, and trouble is told with ids", () => {
  const nodes = { a: { type: "label", at: [0, 0, 0], text: "First name" }, b: { type: "label", at: [0.2, 0.05, 0], text: "Second name" }, c: { type: "label", at: [3.9, 1, 0], side: "right", text: "Outside" }, d: { type: "label", at: [0, -1.5, 0], text: "Alone" } };
  const s = tiny(nodes, { view: { mode: "2d", center: [0, 0, 0], width: 8 } });
  const { picture, words } = sceneView(s, { width: 720, background: WHITE });
  const said = trouble(words, picture.width, picture.height);
  assert.equal(said.length, 2, said.join("\n"));
  assert.match(said[0], /^a and b: "First name" and "Second name" cover/);
  assert.match(said[1], /^c: "Outside" leaves the picture at the right/);
  const [x0, y0, x1, y1] = words.find((w) => w.node === "d")!.box;
  let dark = 0;
  for (let y = Math.floor(y0); y < y1; y++) for (let x = Math.floor(x0); x < x1; x++) if (picture.data[(y * picture.width + x) * 4] < 100) dark++;
  assert.ok(dark > 60, `${dark} dark pixels`);
  // In a closer look, what is wholly out of sight is meant to be
  assert.equal(trouble([{ node: "x", s: "x", box: [-50, 5, -10, 20] }], 100, 100, true).length, 0);
  assert.equal(trouble([{ node: "x", s: "x", box: [-5, 5, 10, 20] }], 100, 100, true).length, 1);
});
test("preview: the plots stand below the scene, and the marker moves with time", () => {
  const s = tiny({ b: { type: "box", size: [1, 1, 1] } }, { time: { duration: 10 }, plots: { p: { title: "Line", y: [{ expr: "t", tone: "force" }] } } });
  const o = { width: 720, background: WHITE };
  const scene = sceneView(s, o).picture;
  const red = hex(light.tones.force);
  const reach = (t: number) => {
    s.seek(t);
    const { picture } = pageView(s, o);
    assert.ok(picture.height > scene.height + 120);
    let far = 0;
    for (let y = scene.height + 40; y < picture.height; y++) for (let x = 0; x < picture.width; x++) if (ink(red).every((v, i) => Math.abs(v - picture.data[(y * picture.width + x) * 4 + i]) < 4)) far = Math.max(far, x);
    return far;
  };
  const [a, b] = [reach(2), reach(8)];
  assert.ok(a > 100 && b - a > 300, `${a} and ${b}`);
  assert.equal(pageView(s, { ...o, plain: true }).picture.height, scene.height);
});
test("a sheet has a place for every picture", () => {
  const all = ["#ff0000", "#00ff00", "#0000ff", "#ffff00", "#00ffff"].map((c, k) => new Canvas(50, 30 + k, c));
  const sheet = contactSheet(all, WHITE, false);
  const seen = new Set<string>();
  for (let i = 0; i < sheet.data.length; i += 4) seen.add(sheet.data.subarray(i, i + 3).join());
  for (const c of all) assert.ok(seen.has(c.data.subarray(0, 3).join()));
  assert.equal(sheet.width, 3 * 50 + 4 * 24);
});

test("preview: a beat draws only the plots that it shows", () => {
  const plot = (title: string) => ({ title, y: [{ expr: "t", tone: "force" as const }] });
  const s = tiny({ b: { type: "box", size: [1, 1, 1] } }, { time: { duration: 10 }, plots: { p: plot("One"), q: plot("Two") }, story: [{ id: "none", title: "None", say: "Look.", show: [] }, { id: "one", title: "One", say: "Look.", show: ["q"] }] });
  const tall = (id: string) => (s.goto(id), pageView(s, { width: 600, background: "#ffffff", fade: () => 1 }, "Title").picture.height);
  assert.ok(tall("one") > tall("none") + 60);
});

test("the picture of the server knows the own tones of a document", () => {
  const s = new Stem({ stem: 1, id: "own", title: "Own", about: "Own", tones: { brick: "#a03020" }, nodes: { l: { type: "label", at: [0, 0, 0], text: "Wall", tone: "brick" } } } as never);
  assert.match(still(s), /fill="#a03020"[^>]*>Wall/);
});
