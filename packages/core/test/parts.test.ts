import assert from "node:assert/strict";
import { test } from "node:test";
import { describe, moment } from "../src/agent.ts";
import { compileBlock, compiled, infoOf, validateDoc, type Block } from "../src/block.ts";
import { check } from "../src/check.ts";
import { formatList, formatOf } from "../src/format.ts";
import { light } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { expand } from "../src/parts.ts";
import { SceneRunner, type Item, type LabelItem, type LineItem, type MeshItem } from "../src/scene.ts";
import { Stem } from "../src/stem.ts";
import { plain } from "../src/text.ts";
import type { Issue, StemDoc } from "../src/types.ts";

const base = { stem: 1, id: "x", title: "Parts", about: "A test of parts that a document defines itself." } as const;
const CELL = {
  about: "One cell",
  inputs: { V: { value: 3.7, unit: "V", label: "Voltage" }, r: 0.2, name: { kind: "text", value: "" }, c: { kind: "tone", value: "accent" } },
  vars: { mid: "h/2", h: { expr: "0.6 + V/10*k" } },
  nodes: {
    can: { type: "cylinder", r: "r", h: "h", at: [0, "mid", 0], tone: "c" },
    beads: { type: "sphere", r: 0.02, at: ["r*cos(i)", 0, "r*sin(i)"], repeat: { i: 3 } },
    name: { type: "label", text: "{name} {V}", at: [0, "mid", "r"] },
  },
  ports: { plus: [0, "h", 0], minus: [0, 0, 0], can: "can" },
  legend: "V",
};
const make = (more: object): StemDoc => ({ ...base, params: { V1: { value: 4, min: 1, max: 9, unit: "V", label: "Main voltage" }, k: { value: 1, min: 0, max: 2, unit: "1/V" } }, parts: { cell: CELL }, ...more }) as unknown as StemDoc;
const block = (doc: StemDoc): Block => {
  const b = compileBlock(doc);
  assert.ok(compiled(b), JSON.stringify(b.issues));
  return b;
};
const draw = (b: Block, set: Record<string, number> = {}): Item[] => {
  const sim = new Sim(b.program);
  for (const n in set) sim.set(n, set[n]);
  sim.at(0);
  return new SceneRunner(b.scene, sim).items({ theme: light, width: 5 });
};
const issues = (doc: unknown): Issue[] => {
  const b = compileBlock(doc as StemDoc);
  return b.issues;
};
const wrong = (doc: unknown, path: string, message: RegExp) => {
  const all = issues(doc);
  assert.ok(all.some((i) => i.path === path && message.test(i.message)), `${path} ${message}: ${JSON.stringify(all, null, 1)}`);
};
const heights = (items: Item[], node: string) => items.filter((i): i is MeshItem => i.t === "mesh" && i.node === node).flatMap((i) => Array.from({ length: i.n }, (_, k) => +Math.hypot(...i.m.subarray(k * 16 + 4, k * 16 + 7)).toFixed(6)));

test("a document without own parts passes through as it is", () => {
  const doc = { ...base, nodes: { b: { type: "box", size: [1, 1, 1] } } } as unknown as StemDoc;
  assert.equal(expand(doc).doc, doc);
  assert.equal(block(doc).flat, doc);
});

test("each use has its own inputs, and draws the same as parts written by hand", () => {
  const b = block(make({ nodes: { a: { type: "cell", V: "V1", at: [1, 0, 0] }, b: { type: "cell", r: 0.5 } } }));
  const hand = block({ ...base, params: make({}).params, nodes: { g: { type: "group", at: [1, 0, 0] }, can: { type: "cylinder", in: "g", r: 0.2, h: "0.6 + V1/10*k", at: [0, "(0.6 + V1/10*k)/2", 0], tone: "accent" } } } as unknown as StemDoc);
  const one = (items: Item[], node: string) => items.find((i): i is MeshItem => i.t === "mesh" && i.node === node)!;
  for (const V1 of [2, 7]) {
    const [x, y] = [one(draw(b, { V1 }), "a/can"), one(draw(hand, { V1 }), "can")];
    assert.deepEqual([[...x.m], [...x.c]], [[...y.m], [...y.c]]);
    assert.deepEqual(heights(draw(b, { V1 }), "b/can"), [0.97]);
  }
});

test("only what reads an input is worked out again", () => {
  const b = block(make({ nodes: { a: { type: "cell", V: "V1*2" } } }));
  const slot = b.program.scope.find("V1")!;
  assert.deepEqual(["a/can", "a/beads", "a/name"].map((n) => b.scene.byId.get(n)!.deps.includes(slot)), [true, false, true]);
});

test("names inside never meet names outside", () => {
  // The part counts with i, has a variable h and a node can. So does the document, with other meanings
  const doc = make({
    params: { ...make({}).params, h: { value: 9, min: 1, max: 20 } },
    nodes: { can: { type: "box", size: ["h", 1, 1] }, row: { type: "cell", V: "1 + 0*h + i", repeat: { i: 2 }, at: ["i", 0, 0] } },
  });
  const items = draw(block(doc));
  assert.deepEqual(heights(items, "row/can"), [0.7, 0.8]);
  assert.equal(items.filter((i): i is MeshItem => i.t === "mesh" && i.node === "row/beads").reduce((n, i) => n + i.n, 0), 6);
});

test("words of a part take its texts and its values with their units", () => {
  const b = block(make({ nodes: { a: { type: "cell", V: "V1", name: { en: "Left", id: "Kiri" } }, b: { type: "cell" }, c: { type: "cell", V: "V1/2", label: "third" } } }));
  const items = draw(b);
  const say = (node: string) => {
    const l = items.find((i): i is LabelItem => i.t === "label" && i.node === node)!;
    return plain(l.text, l.values ?? new Sim(b.program).e, "en").replace(/\u202f/g, " ");
  };
  assert.equal(say("a/name"), "Left 4.00 V");
  assert.equal(say("b/name"), " 3.70 V");
  assert.equal(say("c/name"), " 2.00 V");
  assert.equal(say("c/@label"), "third");
});

test("ports join parts, also through a part in a part", () => {
  const doc = make({
    parts: { cell: CELL, pair: { inputs: { V: { unit: "V" } }, nodes: { low: { type: "cell", V: "V" }, high: { type: "cell", V: "2*V", at: [0, 2, 0] }, w: { type: "line", points: ["low.plus", "high.minus"] } }, ports: { top: "high.plus", foot: "low.minus" } } },
    nodes: { p: { type: "pair", V: "V1", at: [3, 0, 0] }, w: { type: "line", points: ["p.top", "p.foot", [0, 0, 0]] } },
  });
  const lines = draw(block(doc)).filter((i): i is LineItem => i.t === "line");
  const near = (a: ArrayLike<number>, b: number[]) => b.forEach((v, i) => assert.ok(Math.abs(a[i] - v) < 1e-6, `${[...Array.from(a)]} against ${b}`));
  near(lines.find((l) => l.node === "w")!.p, [3, 2 + 0.6 + 0.8, 0, 3, 0, 0, 0, 0, 0]);
  near(lines.find((l) => l.node === "p/w")!.p, [3, 1, 0, 3, 2, 0]);
});

test("the legend has a row for each part, and names it", () => {
  const b = block(make({ nodes: { a: { type: "cell", V: "2*V1", name: "x", label: "Left" }, b: { type: "cell", label: "Right" } } }));
  const e = new Sim(b.program).at(0);
  draw(b);
  assert.deepEqual(b.legend.map((r) => [r.label, r.unit, r.f(e), r.node]), [["Voltage, Left", "V", 8, "a"], ["Voltage, Right", "V", 3.7, "b"]]);
});

test("a count, a plain number and a parameter to drag can be inputs", () => {
  const doc = make({
    parts: { fan: { inputs: { n: 3, w: 2, p: {} }, vars: { m: "n*2" }, nodes: { l: { type: "line", points: [[0, 0, 0], ["i", 1, 0]], width: "w", repeat: { i: "m + 1" } }, h: { type: "box", size: [1, 1, 1], drag: { param: "p" } } } } },
    nodes: { f: { type: "fan", n: 2, w: 5, p: "V1" } },
  });
  const b = block(doc);
  const lines = draw(b).filter((i): i is LineItem => i.t === "line");
  assert.deepEqual([lines.length, lines[0].width], [5, 5]);
  assert.equal((b.flat.nodes["f/h"].drag as { param: string }).param, "V1");
});

test("a probe and an algorithm inside a part keep their functions", () => {
  const doc = make({
    parts: {
      meter: { inputs: { v: { unit: "V" } }, nodes: { tag: { type: "probe", value: "2*v", unit: "V", at: [0, 0, 0] }, bar: { type: "box", size: [1, "tag_value()", 1] } } },
      sort: { inputs: { a: 3 }, nodes: { row: { type: "array", values: ["a*2", 1, 2], run: "bubble", step: "row_steps()" }, bar: { type: "box", size: [1, "row_steps() + 1", 1] } } },
    },
    nodes: { m: { type: "meter", v: "V1" }, s: { type: "sort" } },
  });
  const b = block(doc);
  assert.deepEqual(heights(draw(b), "m/bar"), [8]);
  assert.ok(heights(draw(b), "s/bar")[0] > 1);
  assert.match(moment(new Stem(doc, { calm: true })), /Probe m\/tag: m_tag_value\(\) = 8 V/);
});

test("mistakes name the part and the field as the author wrote them", () => {
  const cell = (more: object) => ({ ...CELL, ...more });
  wrong(make({ nodes: { a: { type: "cell", v: 3 } } }), "nodes.a.v", /Unknown field "v"/);
  wrong(make({ nodes: { a: { type: "cel" } } }), "nodes.a.type", /Unknown node type/);
  wrong(make({ nodes: { a: { type: "cell", V: "V2" } } }), "nodes.a.V", /Unknown name "V2"/);
  wrong(make({ nodes: { a: { type: "cell", c: "red" } } }), "nodes.a.c", /"red" is not one of/);
  wrong(make({ parts: { cell: cell({ vars: { h: "0.6 + W", mid: "h" } }) }, nodes: { a: { type: "cell" } } }), "parts.cell.vars.h", /Unknown name "W"/);
  wrong(make({ parts: { cell: cell({ vars: { h: "mid", mid: "h" } }) }, nodes: { a: { type: "cell" } } }), "parts.cell.vars.h", /circle: h, mid, h/);
  wrong(make({ parts: { cell: cell({ nodes: { can: { type: "cylinder", r: "R", h: 1 } } }) }, nodes: { a: { type: "cell" }, b: { type: "cell" } } }), "parts.cell.nodes.can.r", /Unknown name "R"/);
  wrong(make({ nodes: { a: { type: "cell" }, w: { type: "line", points: ["a.top", [0, 0, 0]] } } }), "nodes.w.points", /"a" has no port "top"/);
  wrong(make({ parts: { cell: cell({ inputs: { ...CELL.inputs, V: { unit: "V" } } }) }, nodes: { a: { type: "cell" } } }), "nodes.a.V", /needs "V"/);
  wrong(make({ parts: { cell: cell({ inputs: { at: 3 } }) }, nodes: { a: { type: "cell" } } }), "parts.cell.inputs.at", /field "at" already/);
  wrong(make({ parts: { box: CELL }, nodes: {} }), "parts.box", /type of the format already/);
  // Many copies of a part say it once
  const all = issues(make({ parts: { cell: cell({ nodes: { can: { type: "cylinder", r: "R", h: 1 } } }) }, nodes: { a: { type: "cell" }, b: { type: "cell" } } }));
  assert.equal(all.length, 1);
  assert.match(all[0].hint!, /Seen in "a"/);
  // No name that was made up here reaches the author
  assert.ok(!/__/.test(JSON.stringify(issues(make({ nodes: { a: { type: "cell", V: "V1 + zz" } } })))));
});

test("units of what a part is given are checked", () => {
  const doc = make({ params: { ...make({}).params, m: { value: 2, min: 1, max: 3, unit: "kg" } }, nodes: { a: { type: "cell", V: "2*m" } } });
  assert.ok(check(doc).issues.some((i) => i.path === "nodes.a.V" && /is in V, but the formula gives kg/.test(i.message)));
  assert.ok(!check(make({ nodes: { a: { type: "cell", V: "2 + 0.1*i", repeat: { i: 2 }, at: ["i", 0, 0] } } })).issues.some((i) => i.level === "error"));
});

test("a part that nobody uses is checked as well, and told", () => {
  wrong(make({ parts: { cell: { ...CELL, nodes: { can: { type: "cylinder", radius: 3 } } } }, nodes: {} }), "parts.cell.nodes.can.radius", /Unknown field/);
  assert.ok(check(make({ nodes: { b: { type: "box", size: [1, 1, 1] } } })).issues.some((i) => i.path === "parts.cell" && /not used/.test(i.message)));
});

test("parts that hold themselves or grow too large are refused", { timeout: 5000 }, () => {
  const holds = (type: string) => ({ nodes: { x: { type } } });
  wrong(make({ parts: { a: holds("b"), b: holds("c"), c: holds("a") }, nodes: { n: { type: "a" } } }), "parts.a", /Holds itself: a > b > c > a/);
  const twice: Record<string, object> = { p0: { nodes: { x: { type: "sphere", r: 1 } } } };
  for (let i = 1; i < 60; i++) twice[`p${i}`] = { nodes: { x: { type: `p${i - 1}` }, y: { type: `p${i - 1}` } } };
  wrong(make({ parts: twice, nodes: { n: { type: "p59" } } }), "parts", /more than 512 nodes/);
  // Words that double in every part
  const say: Record<string, object> = { p0: { inputs: { s: { kind: "text" } }, nodes: { x: { type: "label", text: "{s}" } } } };
  for (let i = 1; i < 28; i++) say[`p${i}`] = { inputs: { s: { kind: "text" } }, nodes: { x: { type: `p${i - 1}`, s: "{s}{s}" } } };
  wrong(make({ parts: say, nodes: { n: { type: "p27", s: "words" } } }), "parts", /too large/);
  // Counts that double in every formula
  const vars = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`v${i}`, i ? `v${i - 1} + v${i - 1}` : "V1"]));
  wrong(make({ parts: { a: { vars, nodes: { x: { type: "sphere", r: 1, repeat: { i: "v39" } } } } }, nodes: { n: { type: "a" } } }), "parts", /too long/);
  assert.ok(validateDoc(make({ parts: Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`p${i}`, { nodes: {} }])), nodes: {} })).some((i) => /Too many parts/.test(i.message)));
});

test("a reader who points at something inside a part points at the part", () => {
  const s = new Stem(make({ nodes: { a: { type: "cell" }, b: { type: "cell", at: [1, 0, 0] } } }), { calm: true });
  s.select("a/can");
  assert.deepEqual([s.snap.selected, s.mark("a/can"), s.mark("b/can")], ["a", true, false]);
  s.focus(["a/can"]);
  assert.deepEqual(s.snap.focus, ["a/can"]);
  const e = s.patch({ nodes: { a: { V: "V1" } }, parts: { cell: { inputs: { r: 0.4 } } } });
  assert.ok(e.ok, JSON.stringify(e.issues));
  assert.equal(s.block.doc.nodes.a.V, "V1");
});

test("the guide, the description and the names know own parts", () => {
  const doc = make({ nodes: { a: { type: "cell", V: "V1*2" } } });
  const b = block(doc);
  assert.match(formatOf("cell", doc)!, /V: number or formula\. Voltage\. in V\. 3\.7 by default/);
  assert.match(formatList(doc), /cell: One cell/);
  assert.match(describe(b), /cell\(V = 3\.7 V; r = 0\.2; name = "", text; c = "accent", tone\) is made of can, beads, name, with ports plus, minus, can/);
  assert.deepEqual(infoOf(b.flat, "a__V"), { name: "V", kind: "var", label: "Voltage", tex: undefined, unit: "V", about: undefined });
});

test("the row of a part takes the tone of the part, or another input", () => {
  const doc = (legend: unknown) => ({ stem: 1, id: "x", title: "Rows", about: "Rows of the legend with colours.", parts: { p: { inputs: { v: { unit: "m" }, paint: { kind: "tone", value: "cold" }, two: { kind: "tone", value: "ok" } }, nodes: { b: { type: "sphere", r: 1, tone: "paint" } }, legend } }, nodes: { a: { type: "p", v: 1 }, b: { type: "p", v: 2, paint: "field", at: [3, 0, 0] } } }) as unknown as StemDoc;
  const tones = (legend: unknown) => { const f = expand(doc(legend)); assert.deepEqual(f.issues, []); return ["a", "b"].map((k) => (f.doc.nodes[`${k}/@legend`].legend as { tone: string }).tone); };
  assert.deepEqual(tones("v"), ["cold", "field"]);
  assert.deepEqual(tones({ value: "v", tone: "two" }), ["ok", "ok"]);
  assert.deepEqual(tones({ value: "v", tone: "warn" }), ["warn", "warn"]);
  assert.match(expand(doc({ value: "v", tone: "nope" })).issues[0].message, /"nope" is not one of/);
});
