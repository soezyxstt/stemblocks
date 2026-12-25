import assert from "node:assert/strict";
import { test } from "node:test";
import { describe, moment } from "../src/agent.ts";
import { compileBlock, type Block } from "../src/block.ts";
import { cameraOf, poseOf } from "../src/camera.ts";
import { check } from "../src/check.ts";
import { light } from "../src/look.ts";
import {
  activePlaneOf,
  defaultPoints,
  defaultProtractor,
  hitPlane,
  measureIssues,
  measureItems,
  nearestSnap,
  planeBasis,
  projectToPlane,
  protractorReading,
  rulerReading,
  scaleOf,
  snapPointsOf,
} from "../src/measure.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const scaledDoc: StemDoc = {
  stem: 1,
  id: "measure-sample",
  title: "Measure sample",
  about: "Two balls at a known distance.",
  params: { d: { label: "Spacing", value: 3, min: 1, max: 6, unit: "m" } },
  view: { mode: "2d", modes: ["2d", "3d"], scale: { unit: "m", plane: "xy" } },
  nodes: {
    a: { type: "sphere", at: [0, 0, 0], r: 0.25, label: "Left ball" },
    b: { type: "sphere", at: ["d", 4, 0], r: 0.25, label: "Right ball" },
  },
  story: [
    {
      id: "ask-beat",
      title: "Guess",
      say: "Distance is {hypot(d, 4):2}.",
      ask: {
        question: "How far apart are the balls?",
        options: [
          { text: "5 m", reply: "Right.", right: true },
          { text: "7 m", reply: "Too large.", right: false },
        ],
      },
    },
  ],
};

test("scaleOf returns null without a true length unit and validates per and plane", () => {
  const noScale: StemDoc = { ...scaledDoc, view: { mode: "2d" } };
  assert.equal(scaleOf(noScale), null);

  const s = scaleOf(scaledDoc)!;
  assert.deepEqual(s, { per: 1, unit: "m", plane: "xy", at: 0 });

  // Defaults to xz when view.flat looks from above
  const topDown: StemDoc = { ...scaledDoc, view: { mode: "3d", flat: { yaw: 0, pitch: 90 }, scale: { per: 10, unit: "cm", at: 0.02 } } };
  assert.deepEqual(scaleOf(topDown), { per: 10, unit: "cm", plane: "xz", at: 0.02 });

  // Invalid units or non-positive per are rejected by scaleOf and measureIssues
  const badUnit: StemDoc = { ...scaledDoc, view: { scale: { unit: "kg" } } };
  assert.equal(scaleOf(badUnit), null);
  assert.ok(measureIssues(badUnit).some((i) => i.path === "view.scale.unit" && i.level === "error"));
  assert.equal(check(badUnit).ok, false);

  const badPer: StemDoc = { ...scaledDoc, view: { scale: { unit: "m", per: 0 } } };
  assert.equal(scaleOf(badPer), null);
  assert.ok(measureIssues(badPer).some((i) => i.path === "view.scale.per" && i.level === "error"));
});

test("rulerReading and protractorReading measure true 2D and 3D plane distances and angles", () => {
  const scale = { per: 10, unit: "cm", plane: "xy" as const, at: 0 };
  const xy = planeBasis("xy", 0);
  const r = rulerReading([0, 0, 0], [3, 4, 0], scale, xy);
  assert.ok(Math.abs(r.dist - 50) < 1e-9);
  assert.ok(Math.abs(r.du - 30) < 1e-9);
  assert.ok(Math.abs(r.dv - 40) < 1e-9);
  assert.equal(r.diagonal, true);

  // Purely horizontal segment is not flagged as diagonal
  const horiz = rulerReading([0, 1, 0], [2, 1, 0], scale, xy);
  assert.equal(horiz.diagonal, false);

  // Horizontal xz table plane in 3D: 90-degree angle detected accurately
  const xz = planeBasis("xz", 0.01);
  const ang90 = protractorReading([0, 0.01, 0], [1, 0.01, 0], [0, 0.01, -1], xz);
  assert.ok(Math.abs(ang90.deg - 90) < 1e-9);
  assert.equal(ang90.right, true);

  const ang45 = protractorReading([0, 0.01, 0], [1, 0.01, 0], [1, 0.01, -1], xz);
  assert.ok(Math.abs(ang45.deg - 45) < 1e-9);
  assert.equal(ang45.right, false);
});

test("activePlaneOf stays honest in 3D and switches when looking edge-on", () => {
  const xzScale = { per: 1, unit: "m", plane: "xz" as const, at: 0 };
  // Looking down at pitch 56°: keeps xz table plane
  const angledCam = cameraOf(poseOf({ mode: "3d", yaw: -14, pitch: 56 }, "3d"), 1.6);
  assert.equal(activePlaneOf(xzScale, angledCam, null).plane, "xz");

  // Looking straight from Front (pitch 0°, edge-on to xz): switches to xy front plane
  const frontCam = cameraOf(poseOf({ mode: "2d", flat: { yaw: 0, pitch: 0 } }, "2d"), 1.6);
  assert.equal(activePlaneOf(xzScale, frontCam, "front").plane, "xy");

  // Ray-plane intersection lands exactly on the plane
  const pl = planeBasis("xz", 0.006);
  const hit = hitPlane(angledCam, pl, 0.5, 0.5)!;
  assert.ok(hit);
  assert.ok(Math.abs(hit[1] - 0.006) < 1e-6);
  const proj = projectToPlane([1.5, 4.2, -0.7], pl);
  assert.equal(proj[0], 1.5);
  assert.ok(Math.abs(proj[1] - 0.006) < 1e-12);
  assert.equal(proj[2], -0.7);
});

test("snapPointsOf finds scene part centres and nearestSnap picks within pixel radius", () => {
  const s = new Stem(scaledDoc, { calm: true });
  const items = s.items();
  const cam = s.camera(1.6);
  const pl = planeBasis("xy", 0);
  const snaps = snapPointsOf(items, cam, pl);
  assert.ok(snaps.some((p) => p.node === "a" && Math.hypot(p.at[0], p.at[1]) < 1e-3));
  assert.ok(snaps.some((p) => p.node === "b" && Math.hypot(p.at[0] - 3, p.at[1] - 4) < 1e-3));

  const hit = nearestSnap(snaps, cam, 800, 500, 0, 0, 2);
  assert.equal(hit, null, "nothing near top-left corner");
});

test("measureItems returns zero allocations when stowed and draws cased lines when active", () => {
  const s = new Stem(scaledDoc, { calm: true });
  const cam = s.camera(1.6);
  const scale = scaleOf(scaledDoc)!;
  const pl = planeBasis("xy", 0);

  const empty1 = measureItems(null, null, scale, pl, cam, light);
  const empty2 = measureItems(null, null, scale, pl, cam, light);
  assert.equal(empty1, empty2, "reuses shared empty array when stowed");
  assert.equal(empty1.length, 0);

  const ruler = measureItems("ruler", defaultPoints(cam, pl), scale, pl, cam, light);
  assert.ok(ruler.length >= 6, "draws cased ruler line and end ticks");
  assert.ok(ruler.every((it) => it.t === "line" && it.over === true));

  const prot = measureItems("protractor", defaultProtractor(cam, pl), scale, pl, cam, light);
  assert.ok(prot.length >= 6, "draws cased protractor rays and arc");
});

test("Stem.setMeasure is off by default, blocked without scale and while a question waits", () => {
  const unscaled = new Stem({ ...scaledDoc, view: { mode: "2d" } }, { calm: true });
  assert.equal(unscaled.snap.measure, null);
  unscaled.setMeasure("ruler");
  assert.equal(unscaled.snap.measure, null, "not offered without view.scale");

  const s = new Stem(scaledDoc, { calm: true });
  assert.equal(s.snap.measure, null);
  s.setMeasure("ruler");
  assert.equal(s.snap.measure, "ruler");
  s.setMeasure("protractor");
  assert.equal(s.snap.measure, "protractor");
  s.setMeasure(null);
  assert.equal(s.snap.measure, null);

  // Blocked while a story question waits
  s.goto("ask-beat");
  assert.ok(s.asking);
  s.setMeasure("ruler");
  assert.equal(s.snap.measure, null);
});

test("agent.ts reports view.scale in describe and active measuring tool in moment", () => {
  const b = compileBlock(scaledDoc) as Block;
  const text = describe(b);
  assert.match(text, /Scene scale:.*1.*m.*xy.*ruler.*protractor/i);
  const unscaled = compileBlock({ ...scaledDoc, view: { mode: "2d" } }) as Block;
  assert.doesNotMatch(describe(unscaled), /Scene scale:/);

  const s = new Stem(scaledDoc, { calm: true });
  assert.doesNotMatch(moment(s), /measuring tool/);
  s.setMeasure("ruler");
  assert.match(moment(s), /ruler/);
});
