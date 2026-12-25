import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compileBlock, Stem, uiOf, type Block, type StemDoc } from "../src/index.ts";

const read = (id: string) => JSON.parse(readFileSync(new URL(`../../../blocks/json/${id}.json`, import.meta.url), "utf8")) as StemDoc;
const base: StemDoc = {
  stem: 1, id: "push", title: "Push", about: "A push.",
  params: { F: { value: 3, min: 0, max: 10, unit: "N", label: "Force" } },
  vars: { G: { expr: "F + F" }, Fx: { expr: "-F", unit: "N", label: "Side force" } },
  nodes: {
    a: { type: "arrow", at: [0, 0, 0], vec: ["-F", 0, 0], tone: "force" },
    b: { type: "arrow", at: [0, 1, 0], vec: ["F", "F", 0], about: "The slanted push. It is longer." },
    c: { type: "arrow", at: [0, 2, 0], vec: [1, 0, 0], about: "An axis" },
    d: { type: "sphere", r: 0.1, legend: { value: "G", label: "twice" } },
  },
} as unknown as StemDoc;

test("the legend makes itself from arrows, with a size and a unit that follow the model", () => {
  const s = new Stem(base);
  const rows = s.rows();
  assert.deepEqual(rows.map((r) => [r.node, r.label, r.unit]), [["d", "Twice", "N"], ["a", "Force", "N"], ["b", "The slanted push", "N"]]);
  assert.deepEqual(rows.map((r) => +r.value.toFixed(3)), [6, 3, 4.243]);
  s.set({ F: 5 });
  assert.equal(s.rows()[1].value, 5);
});
test("a node leaves its row out, and the document adds one", () => {
  const s = new Stem({ ...base, nodes: { ...base.nodes, a: { ...base.nodes.a, legend: "none" } }, legend: ["Fx"] } as StemDoc);
  assert.deepEqual(s.rows().map((r) => r.label), ["Twice", "Side force", "The slanted push"]);
});
test("a wrong formula in the legend is reported at its place", () => {
  assert.throws(() => new Stem({ ...base, legend: ["nope"] } as StemDoc), (e: { issues: { path: string }[] }) => e.issues.some((i) => i.path.startsWith("legend.0")));
});
test("machines give a row for the heat and work they take", () => {
  assert.ok((compileBlock(read("rankine-cycle")) as Block).legend.some((r) => r.label === "Boiler: heat in" && r.unit === "kJ/kg"));
});
test("a place comes from the page, then from the document, then by default", () => {
  const doc = { ...base, ui: { legend: "beside", controls: { at: "top-left", width: 200 } } } as StemDoc;
  assert.equal(uiOf(base, "legend").place, "box");
  assert.equal(uiOf(doc, "legend").place, "beside");
  assert.equal(uiOf(doc, "controls").place, "over");
  assert.deepEqual([uiOf(doc, "controls", { controls: "below" }).place, uiOf(doc, "controls", { controls: "below" }).width], ["below", 200]);
});
test("what a reader folds stays folded through an edit that does not speak of it", () => {
  const s = new Stem(base);
  s.fold("legend", false);
  s.replace({ ...base, title: "Pull" } as StemDoc);
  assert.equal(s.snap.folds.legend, false);
  s.replace({ ...base, ui: { legend: { open: true } } } as StemDoc);
  assert.equal(s.snap.folds.legend, undefined);
});
