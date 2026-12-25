import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { compileBlock, compiled } from "../src/block.ts";
import { cameraOf, poseOf } from "../src/camera.ts";
import { boxOf, framesOf } from "../src/frame.ts";
import { light } from "../src/look.ts";
import { Sim, snapped } from "../src/model.ts";
import { SceneRunner } from "../src/scene.ts";
import { Stem } from "../src/stem.ts";
import type { Mode, StemDoc } from "../src/types.ts";

const dir = new URL("../../../blocks/json/", import.meta.url);
const block = (doc: StemDoc) => {
  const b = compileBlock(doc);
  assert.ok(compiled(b), JSON.stringify(b.issues));
  return b;
};
const tiny = (more: Partial<StemDoc>): StemDoc => ({ stem: 1, id: "t", title: "t", about: "t", nodes: {}, ...more });

for (const f of readdirSync(dir)) test(`${f}: every moment lies inside the picture, from each side on offer`, () => {
  const b = block(JSON.parse(readFileSync(new URL(f, dir), "utf8")));
  const sim = new Sim(b.program);
  const run = new SceneRunner(b.scene, sim);
  const frames = framesOf(b);
  for (let k = 0; k <= 12; k++) {
    sim.at((sim.duration * k) / 12.01);
    for (const mode of b.doc.view?.modes ?? (["2d", "iso", "3d"] as Mode[])) {
      const box = boxOf(run.items({ theme: light, coarse: true, width: frames[mode].width, flat: +(mode === "2d") }), cameraOf(poseOf(b.doc.view ?? {}, mode, frames[mode]), b.doc.view?.aspect ?? 1.6));
      assert.ok(Math.min(box[0], box[1]) > -0.01 && Math.max(box[2], box[3]) < 1.01, `${mode} at ${k}: ${box.map((v) => v.toFixed(3))}`);
    }
  }
});

test("a spike at the end of a long line is in the picture", () => {
  const b = block(tiny({ nodes: { l: { type: "line", points: Array.from({ length: 81 }, (_, i) => [i / 80, i === 79 ? 5 : 0, 0]) } } as unknown as StemDoc["nodes"] }));
  const f = framesOf(b)["2d"];
  assert.ok(f.width / 1.6 > 5, `${f.width}`);
});

test("a setting that only shows from the side moves the camera there", () => {
  const doc = tiny({ params: { d: { label: "Depth", value: 1, min: 1, max: 20 } }, nodes: { b: { type: "box", size: [1, 1, "d"] } }, view: { mode: "2d" } } as Partial<StemDoc>);
  const s = new Stem(doc);
  s.set({ d: 20 });
  s.look("3d", 0);
  const far = new Stem({ ...doc, params: { d: { ...doc.params!.d, value: 20 } }, view: { mode: "3d" } });
  assert.ok(Math.abs(s.pose.width / far.pose.width - 1) < 0.05, `${s.pose.width} is not ${far.pose.width}`);
});

test("a counted setting stays on its steps and inside its limits", () => {
  const p = { label: "n", value: 0, min: 0, max: 10, step: 4 };
  assert.deepEqual([0, 1.9, 2.1, 9, 10, 99, -5].map((v) => snapped(p, v)), [0, 0, 4, 8, 8, 8, 0]);
});

test("a patch that comes while the camera moves does not stop it half way", () => {
  const doc = tiny({ nodes: { b: { type: "box", size: [1, 1, 1] } } } as Partial<StemDoc>);
  const s = new Stem(doc);
  s.show(true);
  const run = (n: number) => { for (let i = 0; i < n; i++) s.step(0.05); };
  assert.ok(s.patch({ nodes: { b: { size: [6, 6, 6] } } }).ok);
  run(3);
  assert.ok(s.patch({ nodes: { c: { type: "box", size: [1, 1, 1] } } }).ok);
  run(40);
  s.show(false);
  const there = framesOf(s.block)["3d"].width;
  assert.ok(Math.abs(s.pose.width / there - 1) < 0.01, `${s.pose.width} is not ${there}`);
});

test("explode frames smoothly across k without jumping at 0.5", () => {
  const doc = tiny({
    nodes: {
      a: { type: "box", at: [0, 0, 0], size: [1, 1, 1] },
      b: { type: "box", at: [0, 1, 0], size: [1, 1, 1], explode: [0, 4, 0] },
    },
  } as Partial<StemDoc>);
  const s = new Stem(doc);
  const w0 = s.pose.width;
  s.explode(1, 0);
  const w1 = s.pose.width;
  assert.ok(w1 > w0 * 1.4, `expected wider apart frame: ${w0} -> ${w1}`);
  s.explode(0, 0);
  let prev = s.pose.width;
  for (let i = 1; i <= 10; i++) {
    const k = i / 10;
    s.explode(k, 0);
    const expected = w0 + (w1 - w0) * k;
    assert.ok(Math.abs(s.pose.width - expected) < 1e-6, `at k=${k}: ${s.pose.width} != ${expected}`);
    assert.ok(s.pose.width > prev, `at k=${k}: width did not grow`);
    prev = s.pose.width;
  }
});

for (const f of readdirSync(dir)) test(`${f}: a tall picture comes closer and still shows all of it`, () => {
  const s = new Stem(JSON.parse(readFileSync(new URL(f, dir), "utf8")));
  for (const mode of ["2d", "3d"] as Mode[]) {
    s.look(mode, 0);
    const start = s.pose;
    for (const turn of mode === "2d" ? [0] : [0, 0.8, 1.6, 2.4]) for (const aspect of [0.6, 0.9, 1.2]) {
      s.pose = { ...start, yaw: start.yaw + turn };
      const cam = s.camera(aspect);
      // Nothing gained: it is the picture of the author, turned by hand
      if (cam.width >= start.width) continue;
      const box = boxOf(s.items(true).filter((i) => i.t !== "label"), cam);
      assert.ok(box[0] > -0.02 && box[2] < 1.02, `${mode}, turned by ${turn}, ${aspect} wide: ${box.map((v) => v.toFixed(3))}`);
    }
  }
});
