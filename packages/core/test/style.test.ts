import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, compiled, type Block } from "../src/block.ts";
import { check } from "../src/check.ts";
import { colorAt, dark, gradientOf, hex, light, mapText, rgb, type MapName, type Tone } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { expand } from "../src/parts.ts";
import { SceneRunner, type Item, type LabelItem, type LineItem, type MeshItem } from "../src/scene.ts";
import { docSchema } from "../src/spec.ts";
import { Stem } from "../src/stem.ts";
import { contrast, themeOf, toneCss } from "../src/style.ts";
import { toSvg } from "../src/svg.ts";
import type { StemDoc } from "../src/types.ts";

const make = (more: object) => ({ stem: 1, id: "x", title: "Styles", about: "A test of the looks that a document defines itself.", ...more }) as unknown as StemDoc;
const BOX = { type: "box", size: [1, 1, 1] };
const block = (doc: StemDoc): Block => {
  const b = compileBlock(doc);
  assert.ok(compiled(b), JSON.stringify(b.issues));
  return b;
};
const draw = (doc: StemDoc, theme = light): Item[] => {
  const b = block(doc);
  const sim = new Sim(b.program);
  sim.at(0);
  return new SceneRunner(b.scene, sim).items({ theme, width: 5 });
};
const flat = (doc: StemDoc) => {
  const q = expand(doc);
  assert.deepEqual(q.issues, []);
  return q.doc.nodes;
};
const wrong = (doc: StemDoc, path: string, message: RegExp) => {
  const { issues } = compileBlock(doc);
  assert.ok(issues.some((i) => i.path === path && message.test(i.message)), JSON.stringify(issues));
};

test("the closest word wins: node, its style, groups, type, all", () => {
  const n = flat(make({
    styles: { all: { opacity: 0.1, labelSize: 2 }, box: { opacity: 0.2 }, dim: { opacity: 0.3 }, clear: { opacity: 0.4 }, last: { opacity: 0.5 } },
    nodes: {
      s: { type: "sphere", r: 1 }, b: BOX, g: { type: "group", style: "dim" }, h: { type: "group", in: "g" }, in: { ...BOX, in: "h" }, own: { ...BOX, in: "h", style: "clear" },
      two: { ...BOX, style: ["clear", "last"] }, said: { ...BOX, in: "g", style: "clear", opacity: 1 },
    },
  }));
  assert.deepEqual(["s", "b", "in", "own", "two", "said"].map((k) => n[k].opacity), [0.1, 0.2, 0.3, 0.4, 0.5, 1]);
  assert.equal(n.said.labelSize, 2);
});

test("a style takes only what the type knows, and gives way to another kind of paint", () => {
  const n = flat(make({
    styles: { all: { width: 4, tone: "field", tip: "dot" }, steel: { material: "steel" } },
    nodes: { b: BOX, m: { ...BOX, style: "steel" }, c: { ...BOX, color: "1", style: "steel" }, k: { ...BOX, material: "copper" }, l: { type: "line", points: [[0, 0, 0], [1, 0, 0]] }, a: { type: "arrow", vec: [1, 0, 0], style: "steel" } },
  }));
  assert.deepEqual([n.b.tone, n.b.width, n.b.tip], ["field", undefined, undefined]);
  assert.deepEqual([n.m.material, n.m.tone], ["steel", undefined]);
  assert.deepEqual([n.c.material, n.c.tone], [undefined, "field"]);
  assert.deepEqual([n.k.material, n.k.tone], ["copper", undefined]);
  assert.equal(n.l.width, 4);
  // An arrow means something, so it is not made of steel
  assert.deepEqual([n.a.tip, n.a.tone, n.a.material], ["dot", "field", undefined]);
});

test("a hatching is put on what has a cut, also on a group", () => {
  const n = flat(make({ styles: { all: { hatch: { tone: "cold", gap: 0.2 } } }, nodes: { b: BOX, c: { ...BOX, cut: { gap: 0.1 } }, g: { type: "group", cut: { face: "part" } } } }));
  assert.deepEqual([n.b.cut, n.c.cut, n.g.cut], [undefined, { tone: "cold", gap: 0.1 }, { tone: "cold", gap: 0.2, face: "part" }]);
});

test("mistakes in a style name the style", () => {
  wrong(make({ styles: { box: { opacty: 1 } }, nodes: { b: BOX } }), "styles.box.opacty", /Unknown field/);
  wrong(make({ styles: { dim: { size: [1, 1, 1] } }, nodes: { b: BOX } }), "styles.dim.size", /Unknown field/);
  wrong(make({ styles: { dim: { opacity: 1 } }, nodes: { b: { ...BOX, style: "dimm" } } }), "nodes.b.style", /There is no style "dimm"/);
  wrong(make({ nodes: { b: { ...BOX, style: "dimm" } } }), "nodes.b.style", /There is no style "dimm"/);
  wrong(make({ styles: { dim: { opacity: "q" } }, nodes: { b: { ...BOX, style: "dim" }, c: { ...BOX, style: "dim" } } }), "styles.dim.opacity", /Unknown name "q"/);
  wrong(make({ tones: { p: "blue" }, nodes: { b: BOX } }), "tones.p", /not a colour/);
  wrong(make({ maps: { p: [[0, "#ffffff"], [0.9, "#000000"]] }, nodes: { b: BOX } }), "maps.p.1.0", /from 0 to 1/);
  assert.ok(check(make({ styles: { dim: { opacity: 1 } }, nodes: { b: BOX } })).issues.some((i) => i.path === "styles.dim" && /not used/.test(i.message)));
});

test("an own tone has a colour for each page, in every painter", () => {
  const doc = make({ tones: { plasma: { light: "#7a2fd0", dark: "#c79bff" }, force: "#1f63c9" }, nodes: { b: { ...BOX, tone: "plasma", label: "Hot gas" }, f: { type: "arrow", vec: [1, 0, 0] } } });
  const mesh = (items: Item[], node: string) => items.find((i): i is MeshItem => i.t === "mesh" && i.node === node)!;
  assert.equal(hex([...mesh(draw(doc), "b").c]), "#7a2fd0");
  assert.equal(hex([...mesh(draw(doc, dark), "b").c]), "#c79bff");
  assert.equal(hex([...mesh(draw(doc), "f").c]), "#1f63c9");
  assert.equal(themeOf(doc, light), themeOf(doc, light));
  const s = new Stem(doc, { calm: true });
  s.theme = dark;
  assert.match(toSvg(s.items(true), s.camera(), { env: s.env, width: 300, theme: s.theme }), /fill="#c79bff"[^>]*>(<[^>]*>)*Hot gas/);
  assert.equal(toneCss(doc, "plasma"), "var(--stem-day, #7a2fd0) var(--stem-night, #c79bff)");
  assert.equal(toneCss(doc, "cold"), undefined);
});

test("an own colour that is hard to see is told, for the page where it is", () => {
  const warn = (t: unknown) => check(make({ tones: { p: t }, nodes: { b: { ...BOX, tone: "p" } } })).issues.filter((i) => i.path.startsWith("tones")).map((i) => i.path);
  assert.deepEqual(warn({ light: "#7a2fd0", dark: "#c79bff" }), []);
  assert.deepEqual(warn({ light: "#ffe680", dark: "#ffe680" }), ["tones.p.light"]);
  assert.deepEqual(warn({ light: "#10204a" }), ["tones.p.light"]);
  assert.deepEqual(warn("#10204a"), ["tones.p"]);
});

test("the tones of the format can be seen on both pages", () => {
  for (const [theme, ground] of [[light, "#f6f6f6"], [dark, "#1b1b1c"]] as const) for (const k of Object.keys(theme.tones) as Tone[]) if (k !== "muted") assert.ok(contrast(theme.tones[k], rgb(ground)) >= 2.9, `${theme.id} ${k}`);
});

test("an own map runs through its colours, at their places", () => {
  const at = (m: string, s: number) => hex(colorAt(m as MapName, s));
  const even = mapText(["#ff0000", "#00ff00", "#0000ff"]);
  assert.deepEqual([0, 0.5, 1, 2, NaN].map((s) => at(even, s)), ["#ff0000", "#00ff00", "#0000ff", "#0000ff", "#ff0000"]);
  const placed = mapText([[0, "#ff0000"], [0.2, "#00ff00"], [1, "#0000ff"]]);
  assert.deepEqual([at(placed, 0), at(placed, 1)], ["#ff0000", "#0000ff"]);
  assert.ok(colorAt(placed as MapName, 0.2)[1] > 0.97);
  assert.equal(gradientOf(placed as MapName), "linear-gradient(90deg, #ff0000 0%, #00ff00 20%, #0000ff 100%)");
  const doc = make({ maps: { ice: ["#ffffff", "#123a63"] }, nodes: { b: { ...BOX, color: "1", map: "ice", key: ["warm", "cold"] } } });
  assert.equal(hex([...(draw(doc)[0] as MeshItem).c]), "#123a63");
  assert.match(block(doc).keys[0].paint, /#ffffff 0%, #123a63 100%/);
  wrong(make({ maps: { ice: ["#ffffff", "#123a63"] }, nodes: { b: { ...BOX, color: "1", map: "icy" } } }), "nodes.b.map", /not one of .*ice/);
});

test("a hot body goes from dark red over orange to white", () => {
  const c = [0, 0.25, 0.5, 0.75, 1].map((s) => [...colorAt("incandescent", s)]);
  const bright = c.map((q) => 0.2126 * q[0] + 0.7152 * q[1] + 0.0722 * q[2]);
  bright.forEach((b, i) => assert.ok(!i || b > bright[i - 1], String(bright)));
  assert.ok(c[0][0] > 0.05 && c[0][1] < c[0][0] * 0.05, "dark red at 800 K");
  // Planck at 3000 K gives about 1 : 0.46 : 0.15 in linear light, the colour of a lamp
  assert.ok(Math.abs(c[4][1] / c[4][0] - 0.46) < 0.04 && Math.abs(c[4][2] / c[4][0] - 0.15) < 0.04, String(c[4]));
});

test("a finish, a tip, dashes and the size of words", () => {
  const items = draw(make({ nodes: {
    b: { ...BOX, tone: "field", finish: "metal", label: "Big", labelSize: 1.5 }, r: { ...BOX, finish: { rough: 0.2, glow: 1 } }, l: { type: "line", points: [[0, 0, 0], [1, 0, 0]], dash: 2 },
    cone: { type: "arrow", vec: [1, 0, 0] }, none: { type: "arrow", vec: [1, 0, 0], tip: "none" }, both: { type: "arrow", vec: [1, 0, 0], tip: "both" }, dot: { type: "arrow", vec: [1, 0, 0], tip: "dot" }, bar: { type: "arrow", vec: [1, 0, 0], tip: "bar" },
  } }));
  const mesh = (n: string) => items.filter((i): i is MeshItem => i.t === "mesh" && i.node === n);
  assert.deepEqual(mesh("b")[0].look, { rough: 0.24, metal: 0.86, glow: 0 });
  assert.deepEqual(mesh("r")[0].look, { rough: 0.2, metal: 0, glow: 1 });
  assert.equal(items.find((i): i is LabelItem => i.t === "label")!.size, 1.5);
  assert.equal(items.find((i): i is LineItem => i.t === "line")!.dash, 2);
  assert.deepEqual(["cone", "none", "both", "dot", "bar"].map((n) => mesh(n).reduce((k, i) => k + i.n, 0)), [2, 1, 3, 2, 2]);
});

test("the schema lets a document use its own names", () => {
  const s = docSchema() as { $defs: { tone: { anyOf: { enum?: string[] }[] } }; properties: { nodes: { additionalProperties: { oneOf: object[] } } } };
  assert.ok(s.$defs.tone.anyOf[0].enum!.includes("force"));
  assert.match(JSON.stringify(s.properties.nodes.additionalProperties.oneOf.at(-1)), /"not":\{"enum"/);
});

test("parts with the same colours and the same words have one key between them", () => {
  const ball = (more: object) => ({ type: "sphere", r: 1, color: "1", range: [0, 2], key: ["Cold", "Hot"], ...more });
  const b = compileBlock({ stem: 1, id: "k", title: "K", about: "K", nodes: { a: ball({}), b: ball({}), c: ball({ map: "depth" }), d: ball({ key: ["Low", "High"] }) } } as unknown as StemDoc);
  assert.ok(compiled(b), JSON.stringify(b.issues));
  assert.deepEqual(b.keys.map((k) => k.id), ["a", "c", "d"]);
});
