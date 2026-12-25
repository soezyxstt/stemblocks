import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { check } from "../../../../../packages/core/src/check.ts";
import { compileBlock } from "../../../../../packages/core/src/block.ts";
import { DOC, NODES, print, type StemDoc } from "../model/core.ts";
import { History } from "../model/history.ts";
import { pathAt, rangeOf, readJson } from "../model/json.ts";
import { compare } from "../model/lines.ts";
import { badName, rename, renameIn, renameInner } from "../model/names.ts";
import { addEntry, addNode, duplicateEntry, duplicateNode, moveNode, removeEntry, removeNode, retype, stepNode, treeOf } from "../model/ops.ts";
import { blank, PALETTE, paletteOf } from "../model/parts.ts";
import { get, put } from "../model/paths.ts";
import { fromHash, linkTo, pack, unpack } from "../model/share.ts";
import { EMPTY, TEMPLATES } from "../model/templates.ts";

const dir = new URL("../../../../../blocks/json/", import.meta.url);
const blocks: StemDoc[] = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(new URL(f, dir), "utf8")));
const errors = (d: StemDoc) => {
  const b = compileBlock(d);
  return b.issues.filter((i) => i.level === "error").map((i) => `${i.path}: ${i.message}`);
};

test("every name in every bundled block can be renamed, and the block still compiles", () => {
  for (const doc of blocks) {
    assert.deepEqual(errors(doc), [], doc.id);
    for (const section of ["params", "vars", "fns", "states", "lists", "fields", "nodes", "plots", "equations"]) {
      for (const name of Object.keys((doc as unknown as Record<string, object>)[section] ?? {})) {
        const to = `renamed_${name.replaceAll("-", "_")}`;
        const next = rename(doc, section, name, to);
        assert.deepEqual(errors(next), [], `${doc.id}: ${section}.${name}`);
        // And back again: nothing else has changed
        if (badName(next, section, name)) continue;
        assert.deepEqual(rename(next, section, to, name), doc, `${doc.id}: ${section}.${name} and back`);
      }
    }
  }
});
test("a part called water does not take the functions of the steam tables with it", () => {
  const doc = { stem: 1, id: "x", title: "x", about: "x", vars: { v: { expr: "water_v(300, 100000)" } }, nodes: { water: { type: "sphere", r: 1 } } } as unknown as StemDoc;
  assert.deepEqual(rename(doc, "nodes", "water", "pool").vars, doc.vars);
});
test("a rename finds a value between two dollar signs that are written as such", () => {
  const doc = { stem: 1, id: "x", title: "x", about: "x", params: { k: { value: 1 } }, nodes: { l: { type: "label", text: "\\$2, {k:1}, $x_{k}$ and \\$3" } } } as unknown as StemDoc;
  assert.equal(rename(doc, "params", "k", "stiff").nodes.l.text, "\\$2, {stiff:1}, $x_{k}$ and \\$3");
});
test("a rename leaves the running name of a sum alone, and finds names in unfinished formulas", () => {
  const to = (n: string) => (n === "k" ? "stiff" : undefined);
  assert.equal(renameIn("sum(k, 1, k, k*a) + k + kk", to), "sum(k, 1, stiff, k*a) + stiff + kk");
  assert.equal(renameIn("a*k +", to), "a*stiff +");
  assert.equal(renameIn("2*k", to, new Set(["k"])), "2*k");
});
test("a rename reaches texts, links, equations, the story and the lists of names", () => {
  const doc: StemDoc = {
    ...EMPTY, params: { k: { value: 1, min: 0, max: 2 } }, states: { x: { init: "k", rate: "-k*x" } }, time: { duration: 1 },
    nodes: { g: { type: "group" }, ball: { type: "sphere", in: "g", r: 0.1, at: ["k", 0, 0], drag: { param: "k" }, label: "{k:2|N} and $\\sym{k}$ and $x_{k} = {k}$" } },
    events: [{ when: "x - k", set: { x: "k" } }], equations: { law: { tex: "\\sym{x} = \\sym{k}" } }, readouts: ["k", { expr: "2*k" }], log: ["k", { expr: "2*k", label: "Double" }], plots: { p: { over: { k: [0, "k"] }, y: ["k*x"] } },
    story: [{ id: "a", title: "T", say: "[Ball](ball) has [stiffness](k) {k > 0 ? k : 1:3}.", set: { k: 1 }, focus: ["ball"], show: ["k", "2*k", "p"], view: { at: "ball" } }],
    checks: [{ about: "c", expr: "k == k", with: { k: 1 } }],
  };
  const d = rename(rename(rename(doc, "params", "k", "s"), "nodes", "ball", "bob"), "nodes", "g", "swing");
  assert.equal(d.nodes.bob.label, "{s:2|N} and $\\sym{s}$ and $x_{k} = {s}$");
  assert.deepEqual([d.nodes.bob.in, (d.nodes.bob.drag as { param: string }).param], ["swing", "s"]);
  const tip = rename({ ...doc, nodes: { f: { type: "arrow", vec: ["k", 0, 0], drag: { tip: ["k"] } } }, story: [] }, "params", "k", "s");
  assert.deepEqual(tip.nodes.f.drag, { tip: ["s"] });
  assert.equal(d.story![0].say, "[Ball](bob) has [stiffness](s) {s > 0 ? s : 1:3}.");
  assert.deepEqual([d.story![0].show, d.story![0].focus, d.story![0].view, d.story![0].set], [["s", "2*s", "p"], ["bob"], { at: "bob" }, { s: 1 }]);
  assert.deepEqual([d.events, d.readouts, d.log, d.plots!.p.over, d.checks![0].with], [[{ when: "x - s", set: { x: "s" } }], ["s", { expr: "2*s" }], ["s", { expr: "2*s", label: "Double" }], { s: [0, "s"] }, { s: 1 }]);
  assert.deepEqual(d.plots!.p.y, ["s*x"]);
  assert.equal(d.equations!.law.tex, "\\sym{x} = \\sym{s}");
});
test("a part keeps its links when another part gets a new name, and a word that is no name stays", () => {
  const nodes = {
    left: { type: "stratum", kind: "sand" }, hole: { type: "well", from: "left", to: "left" }, wet: { type: "seepage", layer: "left", field: [1, 0], from: "left" },
    A: { type: "vertex" }, B: { type: "vertex" }, link: { type: "edge", from: "A", to: "B" }, dot: { type: "token", edge: "link", s: 0.5 },
    row: { type: "array", values: [3, 1, 2], run: "bubble" }, sum: { type: "label", text: "{row_comparisons(1)}" },
  };
  let d = { ...EMPTY, time: { duration: 6 }, nodes } as unknown as StemDoc;
  for (const [was, now] of [["left", "bed"], ["A", "start"], ["link", "road"], ["row", "cells"]]) d = rename(d, "nodes", was, now);
  assert.deepEqual([d.nodes.hole.from, d.nodes.hole.to, d.nodes.wet.layer, d.nodes.wet.from], ["bed", "bed", "bed", "left"]);
  assert.deepEqual([d.nodes.road.from, d.nodes.road.to, d.nodes.dot.edge], ["start", "B", "road"]);
  assert.equal(d.nodes.sum.text, "{cells_comparisons(1)}");
  assert.deepEqual(errors(d), []);
});
test("a name that is taken, reserved or counting somewhere is refused", () => {
  const d: StemDoc = { ...EMPTY, params: { a: { value: 1 } }, vars: { b: "sum(q, 0, 3, q)" }, nodes: { c: { type: "sphere", r: 1, repeat: { i: 3 } } } };
  for (const n of ["b", "t", "pi", "sin", "sum", "i", "q", "1a", "", "a-b", "constructor"]) assert.ok(badName(d, "params", n), n);
  assert.equal(badName(d, "params", "mass"), null);
  assert.equal(badName(d, "nodes", "a-b"), null);
  assert.throws(() => rename(d, "params", "a", "b"), /already used/);
});

test("every part of the palette starts as something that passes and is drawn", () => {
  assert.deepEqual(PALETTE.flatMap((g) => g.types).sort(), Object.keys(NODES).sort());
  for (const type of Object.keys(NODES)) {
    const { doc, at } = addNode(EMPTY, type);
    const r = check(doc);
    assert.deepEqual(r.issues.filter((i) => !["about", "checks", "view"].includes(i.path)), [], type);
    assert.equal(at, `nodes.${type}`);
    for (const other of ["box", "spring", "wire"]) assert.deepEqual(errors(retype(doc, type, other)), [], `${type} to ${other}`);
  }
});
test("a new entry in every section compiles, can be copied and taken away", () => {
  for (const [section, f] of Object.entries(DOC)) {
    if (section === "nodes" || section === "topics" || section === "units" || (f.t !== "map" && f.t !== "list")) continue;
    for (const base of [EMPTY, TEMPLATES[1].doc]) {
      const a = addEntry(base, section);
      assert.deepEqual(errors(a.doc), [], section);
      const b = duplicateEntry(a.doc, a.at);
      assert.notEqual(b.at, a.at);
      assert.deepEqual(errors(b.doc), [], `${section} twice`);
      assert.deepEqual(removeEntry(b.doc, b.at), a.doc);
    }
  }
});
test("templates pass the checker without a warning", () => {
  for (const t of TEMPLATES) assert.deepEqual(check(t.doc).issues, [], t.id);
});
test("groups: move in and out, no loops, copy and delete with what is inside", () => {
  let d: StemDoc = { ...EMPTY, nodes: { a: { type: "box", size: [1, 1, 1] }, g: { type: "group" }, h: { type: "group", in: "g" }, b: { type: "box", size: [1, 1, 1], in: "h" }, c: { type: "sphere", r: 1 } } };
  d = moveNode(d, "a", { in: "h", before: "b" });
  assert.deepEqual(Object.keys(d.nodes), ["g", "h", "a", "b", "c"]);
  assert.equal(moveNode(d, "g", { in: "h" }), d);
  assert.deepEqual(treeOf(d.nodes).map((b) => b.id), ["g", "c"]);
  assert.deepEqual(Object.keys(stepNode(d, "b", -1).nodes), ["g", "h", "b", "a", "c"]);
  assert.deepEqual(Object.keys(stepNode(d, "a", 1).nodes), ["g", "h", "b", "a", "c"]);
  const two = duplicateNode(d, "g");
  assert.equal(two.at, "nodes.g2");
  assert.deepEqual([two.doc.nodes.h2.in, two.doc.nodes.b2.in, Object.keys(two.doc.nodes).length], ["g2", "h2", 9]);
  const told = { ...d, story: [{ id: "s", title: "T", say: "See [the box](b) and [ball](c).", focus: ["b", "c"], view: { at: "b", zoom: 2, yaw: 3 } }] };
  const left = removeNode(told, "g");
  assert.deepEqual(Object.keys(left.nodes), ["c"]);
  assert.deepEqual(left.story, [{ id: "s", title: "T", say: "See the box and [ball](c).", focus: ["c"], view: { yaw: 3 } }]);
  // A document that is already broken does not hang the tree
  assert.equal(treeOf({ x: { type: "group", in: "y" }, y: { type: "group", in: "x" } }).length, 2);
});
test("a place can be read and written, and the order stays", () => {
  const d = { a: { x: [1, 2, 3] }, b: 1 };
  assert.deepEqual(put(d, "a.x.1", 9), { a: { x: [1, 9, 3] }, b: 1 });
  assert.deepEqual(put(d, "a.x.1", undefined), { a: { x: [1, 3] }, b: 1 });
  assert.deepEqual(Object.keys(put(d, "a.y.z", 1)), ["a", "b"]);
  assert.equal(get(d, "a.x.2"), 3);
  assert.equal(get(d, "constructor"), undefined);
});

test("history: typing is one step, an answer is one step, redo ends with a new edit", () => {
  const h = new History("0");
  h.push("1", "Edit k", { key: "k", at: 1000 });
  h.push("12", "Edit k", { key: "k", at: 1500 });
  h.push("123", "Edit k", { key: "k", at: 9000 });
  assert.equal(h.undo(), "12");
  assert.equal(h.redo(), "123");
  h.push("a", "Assistant", { key: "ai", at: 10_000, lasting: true });
  h.push("b", "Assistant", { key: "ai", at: 99_000, lasting: true });
  assert.equal(h.before, "123");
  assert.equal(h.undo(), "123");
  assert.equal(h.redoLabel, "Assistant");
  h.push("c", "Edit", {});
  assert.equal(h.redo(), null);
  assert.deepEqual([h.undo(), h.undo(), h.undo(), h.undo()], ["123", "12", "0", null]);
  h.push("1", "Edit k", { key: "k", at: 1 });
  assert.equal(h.undo(), "0");
});

test("JSON: errors have a place and say what to do; a place has an entry", () => {
  const text = print(TEMPLATES[1].doc);
  const r = readJson(text);
  assert.deepEqual(r.value, TEMPLATES[1].doc);
  assert.equal(pathAt(r.places, text.indexOf('"copper"') + 2), "nodes.spring.material");
  assert.equal(text.slice(r.places.get("params.k.value")!.value, r.places.get("params.k.value")!.to), "40");
  assert.equal(rangeOf(r.places, "nodes.spring.nothing.0"), r.places.get("nodes.spring"));
  const slip = (s: string) => readJson(s).slip;
  assert.deepEqual([slip('{\n "a": 1,\n}')!.line, slip('{\n "a": 1,\n}')!.message], [2, 'There is a comma before the "}". Take the comma out']);
  assert.match(slip('{"a": k*x}')!.message, /formula in quotes/);
  assert.match(slip('{"a": 1 "b": 2}')!.message, /Expected a ","/);
  assert.match(slip('{"a": 1, "a": 2}')!.message, /twice/);
  assert.match(slip('{"a": [1, 2')!.message, /missing at the end/);
  assert.match(slip('{"a": "x')!.message, /not closed/);
  assert.ok(slip("[".repeat(5000)));
  for (const s of ['{"a":01}', '{"a":1.}', "", "{} x", '{"a":"\\q"}', '{"__proto__": 1}', "nul"]) assert.ok(slip(s), s);
  for (const d of blocks) assert.deepEqual(readJson(print(d)).value, d);
});

test("share link: comes back whole, and refuses what is damaged or too large", async () => {
  for (const d of blocks) assert.deepEqual(await unpack(await pack(d)), d);
  const link = await linkTo(TEMPLATES[0].doc, "https://example.org/studio?block=x#old");
  assert.ok(link.startsWith("https://example.org/studio#doc=1."));
  assert.deepEqual(await unpack(fromHash(new URL(link).hash)!), TEMPLATES[0].doc);
  const s = await pack(TEMPLATES[0].doc);
  await assert.rejects(unpack(s.slice(0, -40)), /damaged|no StemBlocks/);
  await assert.rejects(unpack("2.abc"), /not complete/);
  await assert.rejects(unpack(await pack([1])), /no StemBlocks/);
  // A small link that unfolds into something huge
  const bomb = new Uint8Array(await new Response(new Blob([new Uint8Array(20_000_000)]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  await assert.rejects(unpack(`1.${Buffer.from(bomb).toString("base64url")}`), /too large/);
});

test("the difference shows only the lines and the words that changed", () => {
  const a = TEMPLATES[1].doc;
  const c = compare(print(a), print(put(a, "params.k.value", 90)));
  assert.deepEqual([c.added, c.removed, c.lines.length], [1, 1, 2]);
  assert.deepEqual(c.lines[1].bits.filter((b) => b.on).map((b) => b.s), ["90"]);
  const n = compare(print(a), print(addNode(a, "spring").doc));
  assert.equal(n.added - n.removed, 1);
  assert.deepEqual(compare("a", "a").lines, []);
});

test("own parts, styles and colours: a rename reaches everything that uses them, and nothing else", () => {
  const doc = {
    ...EMPTY, params: { V: { value: 4, min: 0, max: 8, unit: "V" }, w: { value: 1, min: 0, max: 2 } },
    parts: {
      cell: {
        inputs: { V: { value: 3, unit: "V" }, paint: { kind: "tone", value: "mine" }, end: { kind: "place", value: [0, 0, 0] } },
        vars: { h: "V/4*w" },
        nodes: { body: { type: "box", size: [1, "h", 1], tone: "paint" }, dots: { type: "sphere", r: 0.1, repeat: { i: 2 }, at: ["i*1.5", 1, 0] }, tip: { type: "arrow", at: "body", vec: [0, "V", 0], label: "{V:1} [body](body)", tone: "mine" }, lead: { type: "line", points: ["end", [0, 1, 0]] } },
        ports: { top: [0, "h", 0], low: "body" }, legend: { value: "V" },
      },
      pack: { nodes: { a: { type: "cell", V: 2, style: "dim" }, l: { type: "line", points: ["a.top", "a.low"] } } },
    },
    styles: { dim: { opacity: 0.5 }, cell: { V: 5, tone: "mine" } }, tones: { mine: "#7a2fd0" }, maps: { ice: ["#ffffff", "#123a63"] },
    nodes: { c1: { type: "cell", V: "V" }, p: { type: "pack", style: ["dim"], at: [4, 0, 0] }, l: { type: "line", points: ["c1.top", "p"] }, m: { type: "sphere", r: 1, color: "w", map: "ice" } },
  } as unknown as StemDoc;
  assert.deepEqual(errors(doc), []);
  const back = (d: StemDoc, f: (d: StemDoc) => StemDoc) => (assert.deepEqual(errors(d), []), assert.deepEqual(f(d), doc), JSON.parse(JSON.stringify(d)));
  let d = back(rename(doc, "parts", "cell", "battery"), (x) => rename(x, "parts", "battery", "cell"));
  assert.deepEqual([d.nodes.c1.type, d.parts.pack.nodes.a.type, Object.keys(d.styles)], ["battery", "battery", ["dim", "battery"]]);
  d = back(rename(doc, "styles", "dim", "soft"), (x) => rename(x, "styles", "soft", "dim"));
  assert.deepEqual([d.nodes.p.style, d.parts.pack.nodes.a.style], [["soft"], "soft"]);
  d = back(rename(doc, "tones", "mine", "gas"), (x) => rename(x, "tones", "gas", "mine"));
  assert.deepEqual([d.styles.cell.tone, d.parts.cell.inputs.paint.value, d.parts.cell.nodes.tip.tone, d.parts.cell.nodes.body.tone], ["gas", "gas", "gas", "paint"]);
  assert.equal(back(rename(doc, "maps", "ice", "snow"), (x) => rename(x, "maps", "snow", "ice")).nodes.m.map, "snow");
  // The V outside is another one than the V inside
  d = back(rename(doc, "params", "V", "U"), (x) => rename(x, "params", "U", "V"));
  assert.deepEqual([d.nodes.c1.V, d.parts.cell.vars.h, d.parts.cell.nodes.tip.label], ["U", "V/4*w", "{V:1} [body](body)"]);
  assert.equal(back(rename(doc, "params", "w", "k"), (x) => rename(x, "params", "k", "w")).parts.cell.vars.h, "V/4*k");
  assert.throws(() => rename(doc, "params", "w", "h"), /The part "cell" has a "h" of its own/);

  d = back(renameInner(doc, "cell", "inputs", "V", "volt"), (x) => renameInner(x, "cell", "inputs", "volt", "V"));
  assert.deepEqual([d.nodes.c1, d.styles.cell, d.parts.pack.nodes.a.volt, d.parts.cell.vars.h, d.parts.cell.legend, d.parts.cell.nodes.tip.label], [{ type: "cell", volt: "V" }, { volt: 5, tone: "mine" }, 2, "volt/4*w", { value: "volt" }, "{volt:1} [body](body)"]);
  d = back(renameInner(doc, "cell", "inputs", "paint", "look"), (x) => renameInner(x, "cell", "inputs", "look", "paint"));
  assert.equal(d.parts.cell.nodes.body.tone, "look");
  assert.equal(back(renameInner(doc, "cell", "inputs", "end", "foot"), (x) => renameInner(x, "cell", "inputs", "foot", "end")).parts.cell.nodes.lead.points[0], "foot");
  d = back(renameInner(doc, "cell", "nodes", "body", "block"), (x) => renameInner(x, "cell", "nodes", "block", "body"));
  assert.deepEqual([d.parts.cell.ports.low, d.parts.cell.nodes.tip.at, d.parts.cell.nodes.tip.label], ["block", "block", "{V:1} [body](block)"]);
  d = back(renameInner(doc, "cell", "ports", "top", "plus"), (x) => renameInner(x, "cell", "ports", "plus", "top"));
  assert.deepEqual([d.nodes.l.points[0], d.parts.pack.nodes.l.points[0]], ["c1.plus", "a.plus"]);
  for (const [to, why] of [["h", /already used/], ["at", /Every node/], ["pi", /reserved/], ["i", /runs or counts/]] as const) assert.throws(() => renameInner(doc, "cell", "inputs", "V", to), why);

  assert.deepEqual(paletteOf(doc)[0], { group: "Parts of this block", types: ["cell", "pack"] });
  const more = addNode(doc, "cell", "c1");
  assert.deepEqual([more.at, errors(more.doc)], ["nodes.cell", []]);
  assert.deepEqual(errors(retype(retype(doc, "m", "cell"), "m", "sphere")), []);
  assert.deepEqual(errors(duplicateNode(doc, "c1").doc), []);
});

test("Studio form for view.scale starts with a valid length unit", () => {
  const scale = blank(DOC.view.fields!.scale, "scale");
  const doc = put(EMPTY, "view.scale", scale);
  assert.deepEqual(check(doc).issues.filter((i) => i.path.startsWith("view.scale")), []);
});
