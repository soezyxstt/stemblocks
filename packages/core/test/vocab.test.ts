import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, type Block } from "../src/block.ts";
import type { CLegend } from "../src/legend.ts";
import { Sim } from "../src/model.ts";
import { placeOf, portsOf } from "../src/place.ts";
import { formatOf } from "../src/format.ts";
import { COMMON, isCommon, NODES } from "../src/spec.ts";
import type { StemDoc } from "../src/types.ts";
import { VOCABS, vocabOf } from "../src/vocabularies.ts";

const block = (nodes: Record<string, unknown>, more: object = {}) => {
  const b = compileBlock({ stem: 1, id: "x", title: "A test", about: "Only here for a test.", nodes, ...more } as unknown as StemDoc) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), []);
  return b;
};
const rows = (b: Block) => {
  const { e } = new Sim(b.program);
  return b.legend.map((r: CLegend) => [r.label, +r.f(e).toPrecision(4), r.unit, r.tone]);
};

test("a type belongs to one vocabulary, and the format knows it", () => {
  const all = VOCABS.flatMap((v) => Object.keys(v.types));
  assert.equal(new Set(all).size, all.length);
  for (const v of VOCABS) for (const [type, t] of Object.entries(v.types)) {
    assert.equal(vocabOf(type), v);
    assert.equal(NODES[type], t);
    // Other nodes that come along are known too, and so are the types that a field asks for
    for (const n of Object.values(t.with ?? {})) assert.ok(NODES[n.type], n.type);
    for (const f of Object.values(t.fields)) for (const n of f.node ?? []) assert.ok(NODES[n], `${type} asks for ${n}`);
  }
  assert.equal(vocabOf("box"), undefined);
  // Every layout of a group can be chosen
  const { values } = NODES.group.fields.layout;
  for (const v of VOCABS) for (const k of Object.keys(v.layouts ?? {})) assert.ok(values!.includes(k));
});
test("the ports that a node has are places", () => {
  const b = block({
    crate: { type: "slopeBlock", from: [0, 0], to: [4, 1] }, amp: { type: "opamp" }, tube: { type: "pipe", from: [0, 0], to: [2, 1] }, pool: { type: "compartment" }, vein: { type: "vessel", from: [0, 0], to: [2, 1] },
    sand: { type: "stratum", kind: "sand" }, hole: { type: "well", from: "sand", to: "sand" }, drop: { type: "molecule", formula: "H2O" }, row: { type: "array", values: [1, 2] }, r: { type: "resistor", from: [0, 0], to: [1, 0] },
    rod: { type: "spring", from: [0, 0], to: [1, 0] }, spot: { type: "sphere", r: 1 },
  });
  const { e } = new Sim(b.program);
  for (const n of b.scene.nodes) for (const port of portsOf(n)) assert.ok(placeOf(n, port, e).at.every(Number.isFinite), `${n.id}.${port}`);
  const at = (id: string) => portsOf(b.scene.byId.get(id)!).join(" ");
  assert.equal(at("tube"), "from to mid");
  assert.equal(at("rod"), "from to");
  assert.equal(at("spot"), "");
  assert.equal(at("row"), "cell0 cell1");
});
test("a sum keeps the sign that the author gives, and gets the others from its wires", () => {
  const b = block({
    net: { type: "group", layout: "flow" }, a: { type: "terminal", in: "net" }, s: { type: "sum", in: "net", signs: { bottom: "+" } }, g: { type: "transfer", in: "net", text: "G" },
    one: { type: "signal", in: "net", from: "a.out", to: "s.in" }, two: { type: "signal", in: "net", from: "s.out", to: "g.in" }, back: { type: "signal", in: "net", from: "g.bottom", to: "s.bottom" },
  });
  assert.deepEqual(b.scene.byId.get("s")!.raw.signs, { in: "+", bottom: "+" });
});
test("forces, loads, rates and meters have a row in the legend, with a unit", () => {
  const params = { P: { value: 6, unit: "kN", min: 1, max: 9, label: "Pull" }, w: { value: 2, unit: "kN/m", min: 1, max: 9 }, i: { value: -3, unit: "mA", min: -9, max: 9 }, k: { value: 4, unit: "mol/s", min: 1, max: 9 }, bare: { value: 1, min: 0, max: 2 } };
  const beam = { beam: { type: "member", from: [0, 0], to: [4, 0] } };
  assert.deepEqual(rows(block({ ...beam, left: { type: "support", kind: "pin", at: "beam.from", rx: "P", ry: "P/2", ryLabel: "Left" }, rain: { type: "load", from: "beam.from", to: "beam.to", w: "w" } }, { params })), [
    ["Pull", 6, "kN", "reaction"], ["Left", 3, "kN", "reaction"], ["Load per length", 2, "kN/m", "force"],
  ]);
  // A reading has its sign. A value without a unit is no row
  assert.deepEqual(rows(block({ a: { type: "ammeter", from: [0, 0], to: [1, 0], value: "i" }, v: { type: "voltmeter", from: [0, 1], to: [1, 1], value: "bare" } }, { params })), [["Current", -3, "mA", "accent"]]);
  assert.deepEqual(rows(block({ ex: { type: "exchange", from: [0, 0], to: [2, 0], rate: "k", label: "Into the cell" } }, { params })), [["Into the cell", 4, "mol/s", "accent"]]);
  assert.deepEqual(rows(block({ ex: { type: "exchange", from: [0, 0], to: [2, 0], rate: "k", legend: "none" } }, { params })), []);
});
test("no more than six rows make themselves", () => {
  const params = Object.fromEntries(Array.from({ length: 9 }, (_, k) => [`F${k}`, { value: k + 1, unit: "N", min: 0, max: 9, label: `Force ${k}` }]));
  const nodes = Object.fromEntries(Array.from({ length: 9 }, (_, k) => [`s${k}`, { type: "support", kind: "pin", at: [k, 0], ry: `F${k}` }]));
  assert.equal(block(nodes, { params }).legend.length, 6);
});

test("a type that uses a common name for something of its own is read that way", () => {
  const own = Object.entries(NODES).flatMap(([type, n]) => Object.keys(n.fields).filter((k) => k in COMMON && !isCommon(type, k)).map((k) => `${type}.${k}`));
  // A new one here is worth a thought: the parts of the core that read the common field must leave it alone
  assert.deepEqual(own.sort(), ["fieldmap.scale", "grains.drag", "pile.cut"]);
  for (const k of Object.keys(COMMON)) assert.ok(isCommon("box", k));
  assert.match(formatOf("fieldmap")!, /it also takes in, about, at, rot, aim, legend/);
});
