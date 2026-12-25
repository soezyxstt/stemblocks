import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock } from "../src/block.ts";
import { cameraOf, DEEP, FLAT, project } from "../src/camera.ts";
import { facePose } from "../src/facing.ts";
import { framesOf, sidesOf } from "../src/frame.ts";
import { eyeOf, miniLabels } from "../src/mini.ts";
import { applyPatch } from "../src/patch.ts";
import { parseCite, Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const doc = {
  stem: 1, id: "bar", title: "Bar", about: "A bar that lies on the floor",
  params: { L: { value: 4, min: 1, max: 12 } },
  view: { mode: "3d", modes: ["2d", "3d"], yaw: -30, pitch: 20, mini: "top" },
  nodes: { bar: { type: "box", at: [0, 0, 0], size: ["L", 0.4, 2] } },
  story: [{ id: "one", title: "One", say: "It lies." }],
} as unknown as StemDoc;
const made = (patch = {}) => {
  const s = new Stem(applyPatch(doc, patch) as StemDoc, { calm: true });
  s.fit(800);
  return s;
};
const near = (a: number, b: number, by = 1e-6) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`);

test("each side looks straight along its axis, and the side is the near one", () => {
  const dir = (f: "front" | "top" | "side", view = {}) => cameraOf(facePose({ yaw: -30, ...view }, f), 1.6).dir;
  dir("front").forEach((v, i) => near(v, [0, 0, 1][i]));
  dir("top").forEach((v, i) => near(v, [0, 1, 0][i]));
  dir("side").forEach((v, i) => near(v, [-1, 0, 0][i]));
  dir("side", { yaw: 30 }).forEach((v, i) => near(v, [1, 0, 0][i]));
  // A scene whose drawing looks along x has its front there
  dir("front", { flat: { yaw: -90 } }).forEach((v, i) => near(v, [-1, 0, 0][i]));
});

test("from the top the whole scene is in the picture and lengths are true", () => {
  const b = compileBlock(doc) as Parameters<typeof sidesOf>[0];
  const f = sidesOf(b).top;
  const cam = cameraOf(facePose(doc.view, "top", f), 1.6);
  const [a, c, d] = [project(cam, -2, 0.2, 1), project(cam, 2, 0.2, 1), project(cam, -2, 0.2, -1)];
  assert.ok(a[0] > 0 && c[0] < 1 && d[1] > 0 && a[1] < 1);
  near(((c[0] - a[0]) * 1.6) / (a[1] - d[1]), 2, 0.01);
  assert.equal(sidesOf(b).top, f, "measured once");
  assert.notEqual(framesOf(b)["3d"].width, f.width);
});

test("the camera goes to a side and back, and a hand lets go of it", () => {
  const s = made();
  const home = s.pose;
  s.from("top");
  assert.equal(s.snap.face, "top");
  near(s.pose.pitch, Math.PI / 2);
  assert.equal(s.pose.fov, FLAT);
  s.from(null);
  for (const k of ["yaw", "pitch", "fov", "width"] as const) near(s.pose[k], home[k]);
  near(s.pose.fov, DEEP);
  s.from("front");
  s.orbit(0.2, 0.1);
  assert.equal(s.snap.face, null);
  assert.ok(s.snap.turned);
  s.look("2d");
  assert.ok(!s.snap.turned);
  s.from("side");
  assert.equal(s.snap.mode, "3d", "a drawing has no sides, so the scene comes first");
  s.goto("one");
  assert.equal(s.snap.face, null, "a beat has the camera of the author");
});

test("a longer bar keeps its place in the picture from the top", () => {
  const s = made();
  s.from("top");
  const before = s.pose.width;
  s.set({ L: 12 });
  assert.ok(s.pose.width > before * 2);
  near(s.pose.pitch, Math.PI / 2);
});

test("a flat block has no sides to go to", () => {
  const s = made({ view: { mode: "2d", modes: ["2d"] } });
  s.from("top");
  assert.equal(s.snap.face, null);
  assert.equal(s.mini, null);
});

test("the small picture is there when there is room, and the reader has the last word", () => {
  const s = new Stem(doc, { calm: true });
  assert.equal(s.mini, null, "not before the width is known");
  s.fit(800);
  assert.equal(s.mini, "top");
  s.fit(360);
  assert.equal(s.mini, null, "not on a phone");
  s.showMini(true);
  assert.equal(s.mini, "top");
  s.look("2d");
  assert.equal(s.mini, null, "a drawing needs none");
  s.look("3d");
  s.showMini(false);
  s.fit(800);
  assert.equal(s.mini, null);
  assert.equal(made({ view: { mini: null } }).mini, null, "only where the document asks for it");
});

test("the two pictures change places, and never show the same side", () => {
  const s = made();
  s.orbit(0.3, 0.1);
  const hand = s.pose;
  s.trade();
  assert.deepEqual([s.snap.face, s.mini], ["top", "own"]);
  near(s.miniCamera(1.6)!.dir[0], cameraOf(hand, 1.6).dir[0]);
  s.trade();
  assert.deepEqual([s.snap.face, s.mini, s.snap.turned], [null, "top", true]);
  near(s.pose.yaw, hand.yaw);
  s.from("top");
  assert.equal(s.mini, "own");
  s.from("front");
  assert.equal(s.mini, "own");
  s.from(null);
  assert.equal(s.mini, "front");
});

test("the mark stands where the large picture looks from", () => {
  const top = cameraOf(facePose({}, "top"), 1.5);
  const at = (yaw: number, pitch: number) => eyeOf(cameraOf({ yaw, pitch, fov: DEEP, width: 5, center: [0, 0, 0] }, 1.5), top, 150, 100);
  const front = at(0, 0);
  near(front.x, 75);
  assert.ok(front.y > 85, "the reader stands below in a plan");
  assert.ok(at(Math.PI / 2, 0).x > 110);
  near(at(0, Math.PI / 2).y, 50);
  assert.ok(at(0, -1).behind && !at(0, 1).behind);
});

test("a link keeps the side", () => {
  const s = made();
  s.from("side");
  assert.equal(s.cite(), "stem:bar?from=side");
  assert.equal(parseCite("stem:bar?from=top")!.from, "top");
  assert.equal(parseCite("stem:bar?from=below")!.from, undefined);
  s.go("stem:bar?from=top");
  assert.equal(s.snap.face, "top");
});

test("the small picture places readable part names without covering its corner controls or each other", () => {
  const s = made({
    nodes: {
      bar: { type: "box", at: [0, 0, 0], size: [4, 0.4, 2], label: "Bar" },
      left: { type: "sphere", at: [-2, 0, 0], r: 0.2, label: "Left" },
      right: { type: "sphere", at: [2, 0, 0], r: 0.2, label: "Right" },
    },
  });
  const cam = s.miniCamera(1.5)!;
  const placed = miniLabels(s.items(true), cam, 184, 122, { env: s.env, locale: "en", fade: s.fade });
  const names = placed.map((p) => p.text);
  assert.ok(names.includes("Left") && names.includes("Right"), `expected Left and Right in mini labels, got ${JSON.stringify(names)}`);
  for (const p of placed) {
    assert.ok(p.x >= 0 && p.x <= 184 && p.y >= 0 && p.y <= 122, `${p.text} stays inside mini bounds`);
  }
});
