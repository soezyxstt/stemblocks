import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { light } from "../src/look.ts";
import { atomRadius, chargeText, crystalData, elementOf, moleculeOf, shellsOf } from "../src/matter.ts";
import { len, dot, sub, unit } from "../src/math.ts";
import { compileBlock, type Block } from "../src/block.ts";
import { Sim } from "../src/model.ts";
import { SceneRunner } from "../src/scene.ts";
import type { StemDoc } from "../src/types.ts";

const base = { stem: 1 as const, id: "m", title: "Matter", about: "A chemistry test" };

function run(doc: StemDoc, t = 0, flat = 0) {
  const b = compileBlock(doc) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), []);
  const sim = new Sim(b.program);
  sim.at(t);
  const r = new SceneRunner(b.scene, sim);
  return { r, sim, items: r.items({ theme: light, width: 8, flat }) };
}

test("elements give distinct relative radii and colours, and charges format cleanly", () => {
  const h = elementOf("H");
  const o = elementOf("oxygen");
  const na = elementOf("Na");
  const cl = elementOf("Cl");
  assert.equal(o.symbol, "O");
  assert.ok(atomRadius(h) < atomRadius(o) && atomRadius(o) < atomRadius(na));
  assert.ok(atomRadius(na, 1) < atomRadius(na, 0));
  assert.ok(atomRadius(cl, -1) > atomRadius(cl, 0));
  assert.deepEqual(chargeText(1), { text: "⁺", partial: false, sign: 1 });
  assert.deepEqual(chargeText(-2), { text: "²⁻", partial: false, sign: -1 });
  assert.deepEqual(chargeText(0.33), { text: "δ⁺", partial: true, sign: 1 });
  assert.deepEqual(chargeText(-0.66), { text: "δ⁻", partial: true, sign: -1 });
  assert.equal(chargeText(0), null);
});

test("known molecules have right bond lengths and angles", () => {
  const h2o = moleculeOf({ formula: "H2O" });
  const o = h2o.atoms.find((a) => a.id === "O")!.at;
  const h1 = h2o.atoms.find((a) => a.id === "H1")!.at;
  const h2 = h2o.atoms.find((a) => a.id === "H2")!.at;
  const d1 = sub(h1, o);
  const d2 = sub(h2, o);
  assert.ok(Math.abs(len(d1) - 0.958) < 1e-4);
  assert.ok(Math.abs(Math.acos(dot(unit(d1), unit(d2))) * (180 / Math.PI) - 104.5) < 0.05);

  const ch4 = moleculeOf({ formula: "CH4" });
  const c = ch4.atoms[0].at;
  for (let i = 1; i <= 4; i++) {
    assert.ok(Math.abs(len(sub(ch4.atoms[i].at, c)) - 1.09) < 1e-4);
    for (let j = i + 1; j <= 4; j++) {
      const ang = Math.acos(dot(unit(sub(ch4.atoms[i].at, c)), unit(sub(ch4.atoms[j].at, c)))) * (180 / Math.PI);
      assert.ok(Math.abs(ang - 109.4712) < 0.05, `CH4 angle ${ang}`);
    }
  }

  const nh3 = moleculeOf({ formula: "NH3" });
  const n = nh3.atoms[0].at;
  for (let i = 1; i <= 3; i++) for (let j = i + 1; j <= 3; j++) {
    const ang = Math.acos(dot(unit(sub(nh3.atoms[i].at, n)), unit(sub(nh3.atoms[j].at, n)))) * (180 / Math.PI);
    assert.ok(Math.abs(ang - 107.0) < 0.05, `NH3 angle ${ang}`);
  }

  const co2 = moleculeOf({ formula: "CO2" });
  const co2Ang = Math.acos(dot(unit(co2.atoms[1].at), unit(co2.atoms[2].at))) * (180 / Math.PI);
  assert.ok(Math.abs(co2Ang - 180) < 1e-4);
  assert.equal(co2.bonds[0].order, 2);

  const c2h4 = moleculeOf({ formula: "C2H4" });
  assert.equal(c2h4.atoms.length, 6);
  assert.equal(c2h4.bonds[0].order, 2);

  const nacl = moleculeOf({ formula: "NaCl" });
  assert.equal(nacl.ionic, true);
  assert.equal(nacl.atoms[0].charge, 1);
  assert.equal(nacl.atoms[1].charge, -1);
});

test("custom molecule list lays out atoms from bonds when coordinates are left out", () => {
  const hcn = moleculeOf({
    atoms: [{ id: "H", element: "H" }, { id: "C", element: "C" }, { id: "N", element: "N" }],
    bonds: [{ from: "H", to: "C", order: 1 }, { from: "C", to: "N", order: 3 }],
  });
  assert.equal(hcn.atoms.length, 3);
  assert.ok(hcn.atoms.every((a) => a.at.every(Number.isFinite)));
  const dHC = len(sub(hcn.atoms[0].at, hcn.atoms[1].at));
  const dCN = len(sub(hcn.atoms[2].at, hcn.atoms[1].at));
  assert.ok(dHC > 0.8 && dHC < 1.4);
  assert.ok(dCN > 0.9 && dCN < 1.4);
});

test("bonds attach to atoms and molecule ports by name and animate with formulas", () => {
  const doc: StemDoc = {
    ...base,
    params: { theta: { value: 104.5, min: 90, max: 180, unit: "deg" }, ord: { value: 0.5, min: 0, max: 3, unit: "1" } },
    nodes: {
      w1: { type: "molecule", formula: "H2O", angle: "theta*pi/180", charges: true },
      w2: { type: "molecule", formula: "H2O", at: [2.8, 0, 0] },
      hb: { type: "bond", from: "w1.H2", to: "w2.O", kind: "hydrogen", order: "ord" },
      tip: { type: "sphere", r: 0.05, at: "w1.H2" },
    },
  };
  const { r, sim } = run(doc, 0, 1);
  const p104 = r.placeOf("tip")!;
  assert.ok(Math.abs(p104[0] - 0.958 * Math.sin((104.5 * Math.PI) / 360)) < 1e-4);
  sim.set("theta", 180);
  const p180 = r.placeOf("tip")!;
  assert.ok(Math.abs(p180[0] - 0.958) < 1e-4 && Math.abs(p180[1]) < 1e-4);

  const bad = compileBlock({ ...base, nodes: { w: { type: "molecule", formula: "H2O" }, b: { type: "bond", from: "w.H9", to: [1, 0, 0] } } }).issues;
  assert.match(bad.map((i) => `${i.message} ${i.hint}`).join(), /no port "H9".*O, H1, H2, mid/);
  const badMol = compileBlock({ ...base, nodes: { w: { type: "molecule", formula: "H2O2" } } }).issues;
  assert.match(badMol.map((i) => `${i.message} ${i.hint}`).join(), /Unknown molecule "H2O2"/);
});

test("Bohr shells follow atomic number and net charge", () => {
  assert.deepEqual(shellsOf(1, 0), [1]);
  assert.deepEqual(shellsOf(6, 0), [2, 4]);
  assert.deepEqual(shellsOf(8, 0), [2, 6]);
  assert.deepEqual(shellsOf(11, 0), [2, 8, 1]);
  assert.deepEqual(shellsOf(11, 1), [2, 8]);
  assert.deepEqual(shellsOf(17, 0), [2, 8, 7]);
  assert.deepEqual(shellsOf(17, -1), [2, 8, 8]);
  assert.deepEqual(shellsOf(29, 0), [2, 8, 18, 1]);
  // Fractional charge fades the outer electron smoothly
  const partial = shellsOf(11, 0.4);
  assert.equal(partial.length, 3);
  assert.ok(Math.abs(partial[2] - 0.6) < 1e-9);

  const { r } = run({
    ...base,
    nodes: {
      na: { type: "shells", element: "Na", charge: 0 },
      mark: { type: "sphere", r: 0.05, at: "na.valence" },
    },
  });
  const v = r.placeOf("mark")!;
  assert.ok(Math.abs(v[0]) < 1e-6 && Math.abs(v[1] - (0.58 + 2 * 0.42)) < 1e-6);
});

test("all six crystal lattices have right site counts, planes, slip and dislocation", () => {
  assert.equal(crystalData({ kind: "sc" }).sites.length, 8);
  assert.equal(crystalData({ kind: "bcc" }).sites.length, 9);
  assert.equal(crystalData({ kind: "fcc" }).sites.length, 14);
  assert.equal(crystalData({ kind: "hcp" }).sites.length, 17);
  assert.equal(crystalData({ kind: "NaCl" }).sites.length, 27);
  assert.equal(crystalData({ kind: "diamond" }).sites.length, 18);

  // FCC (111) plane in 1x1x1 unit cell hits 6 close-packed atoms and forms a triangle
  const fcc111 = crystalData({ kind: "fcc", plane: [1, 1, 1] });
  assert.equal(fcc111.sites.filter((s) => s.onPlane).length, 6);
  assert.equal(fcc111.planePoly.length, 3);
  // Shortest Burgers vector in FCC (111) has length a / sqrt(2)
  assert.ok(Math.abs(len(fcc111.slipVec) - 2 / Math.SQRT2) < 1e-6);

  // Uniform slip shifts only upper-half atoms by slipVec
  const before = crystalData({ kind: "fcc", cells: [2, 2, 1], plane: [0, 1, 0] });
  const after = crystalData({ kind: "fcc", cells: [2, 2, 1], plane: [0, 1, 0], slip: 1 });
  const upperIdx = before.sites.findIndex((s) => s.upper);
  const lowerIdx = before.sites.findIndex((s) => !s.upper);
  assert.ok(Math.abs(len(sub(after.sites[upperIdx].at, before.sites[upperIdx].at)) - len(before.slipVec)) < 1e-6);
  assert.ok(len(sub(after.sites[lowerIdx].at, before.sites[lowerIdx].at)) < 1e-9);

  // Edge dislocation creates a core and leaves a full Burgers-vector step behind it
  const d0 = crystalData({ kind: "sc", cells: [4, 2, 1], plane: [0, 1, 0], dislocation: 0.5 });
  assert.ok(d0.coreAt);
  const upperRow = d0.sites.filter((s) => s.upper && Math.abs(s.frac[2]) < 1e-4).sort((a, b) => a.frac[0] - b.frac[0]);
  const baseRow = crystalData({ kind: "sc", cells: [4, 2, 1], plane: [0, 1, 0] }).sites.filter((s) => s.upper && Math.abs(s.frac[2]) < 1e-4).sort((a, b) => a.frac[0] - b.frac[0]);
  const shiftLeft = upperRow[0].at[0] - baseRow[0].at[0];
  const shiftRight = upperRow.at(-1)!.at[0] - baseRow.at(-1)!.at[0];
  assert.ok(shiftLeft > shiftRight + 0.8, `Expected larger shift behind core: left=${shiftLeft}, right=${shiftRight}`);
});

test("water and hydrogen bond layout stays clean on desktop and phone", () => {
  const doc: StemDoc = {
    ...base,
    view: { mode: "2d", modes: ["2d", "3d"] },
    nodes: {
      w1: { type: "molecule", formula: "H2O", charges: true },
      w2: { type: "molecule", formula: "H2O", at: [2.9, -0.4, 0], charges: true },
      hb: { type: "bond", from: "w1.H2", to: "w2.O", kind: "hydrogen", order: 1 },
    },
  };
  const r = check(doc);
  assert.equal(r.ok, true);
  assert.deepEqual(r.issues.filter((i) => /cover|leave/.test(i.message)), []);
});
