import assert from "node:assert/strict";
import { test } from "node:test";
import { moment, stemTools } from "../src/agent.ts";
import { compileBlock, type Block } from "../src/block.ts";
import { light } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { applyPatch } from "../src/patch.ts";
import { momentsOf } from "../src/moments.ts";
import { outline, outlines } from "../src/outline.ts";
import { alike, around, Pin, wide } from "../src/pin.ts";
import { samplePlot } from "../src/plot.ts";
import { aim, draw } from "../src/render.ts";
import { SceneRunner, type LineItem, type MeshItem } from "../src/scene.ts";
import { parseCite, Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const doc = {
  stem: 1, id: "cart", title: "Cart", about: "A cart that rolls until it reaches the wall",
  params: { v: { label: "Speed", value: 2, min: 1, max: 4 }, far: { label: "Way", value: 8, min: 4, max: 16 }, tint: { value: 0, hidden: true } },
  vars: { x: "v*t" }, time: { duration: "far/v" },
  nodes: {
    wall: { type: "box", at: [-2, 0, 0], size: [0.2, 2, 2], label: "Wall" },
    cart: { type: "sphere", at: ["x", 0, 0], r: 0.5, label: "Cart {x}" },
  },
  plots: { way: { y: ["x"] } }, readouts: ["x"],
  story: [
    { id: "one", title: "One", say: "It rolls." },
    { id: "two", title: "Two", say: "Faster than before.", set: { v: 4 }, pin: { set: { v: 1 }, label: "The slow one" } },
    { id: "guess", title: "Guess", say: "At {x}.", at: 1, until: 2, pin: {}, ask: { question: "Where?", options: [{ text: "Here", reply: "No, at {x}.", right: false }, { text: "There", reply: "Yes, {x}.", right: true }] } },
  ],
} as unknown as StemDoc;
const made = (patch = {}, o = {}) => new Stem(applyPatch(doc, patch) as StemDoc, { calm: true, ...o });
const pale = (s: Stem) => {
  s.sim.at(s.t);
  return s.pale(s.items());
};
const x = (s: Stem) => s.pinned!.at(s.t)[s.block.program.scope.find("x")!];

test("a pinned setting draws only what differs, pale and without words", () => {
  const s = made();
  s.seek(1);
  assert.equal(pale(s).length, 0, "nothing is pinned");
  s.pin();
  assert.equal(pale(s).length, 0, "both settings are the same");
  s.set({ v: 4 });
  const items = pale(s);
  assert.deepEqual([...new Set(items.map((i) => i.node))], ["cart"], "the wall stands where it stood");
  assert.ok(items.every((i) => i.t !== "label" && i.t !== "loupe" && i.pale));
  const [ghost] = items as MeshItem[];
  const real = s.items().find((i) => i.node === "cart" && i.t === "mesh") as MeshItem;
  assert.ok(Math.abs(ghost.m[12] - 2) < 1e-6 && Math.abs(real.m[12] - 4) < 1e-6);
  assert.ok(ghost.c[3] < 0.5 * real.c[3]);
  assert.ok(real.c[3] > 0.99 && !real.pale, "the live one keeps its colour");
  s.unpin();
  assert.equal(pale(s).length, 0);
});

test("another colour at the same place is not drawn twice", () => {
  const s = made({ nodes: { wall: { opacity: "1 - tint/2" } }, params: { tint: { min: 0, max: 1 } } });
  s.pin();
  s.set({ tint: 1 });
  assert.equal(pale(s).length, 0);
});

test("both run at the same time, and the shorter run waits at its end", () => {
  const s = made();
  s.pin({ v: 4 });
  assert.equal(s.pinned!.sim.duration, 2);
  s.seek(1);
  assert.equal(x(s), 4);
  s.seek(3);
  assert.equal(s.t, 3);
  assert.equal(x(s), 8);
  s.seek(0.5);
  assert.equal(x(s), 2, "it comes back from its end");
});

test("the setting that was on the screen is not solved again", () => {
  const s = made({ params: { g: { label: "Pull", value: 9, min: 1, max: 20 } }, states: { y: { init: 0, rate: "g - y" } } });
  s.sim.at(1);
  const before = s.sim.run;
  assert.ok(before);
  s.pin();
  s.set({ g: 5 });
  s.sim.at(1);
  assert.notEqual(s.sim.run, before);
  s.pinned!.at(1);
  assert.equal(s.pinned!.sim.run, before);
});

test("nothing is made for a pin until something is drawn, and nothing at all without one", () => {
  const s = made();
  assert.equal(s.pinned, null);
  s.pin();
  assert.equal((s.pinned as unknown as { model: unknown }).model, null);
  s.set({ v: 3 });
  pale(s);
  assert.ok((s.pinned as unknown as { model: unknown }).model);
});

test("a scene with too much of it shows the pin in charts and values only, unless the document wants it", () => {
  const many = { view: { mode: "3d" }, nodes: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`b${i}`, { type: "box", at: ["x", i, 0], size: [1, 1, 1] }])) };
  const s = made(many);
  s.seek(1);
  s.pin();
  s.set({ v: 4 });
  assert.equal(pale(s).length, 0);
  assert.equal(s.pinned!.crowded, true);
  assert.equal(x(s), 2, "the values go on");
  const wanted = made({ ...many, pin: { set: { v: 4 }, scene: true } });
  wanted.seek(1);
  assert.ok(pale(wanted).length > 16);
  assert.equal(wanted.pinned!.crowded, false);
  const never = made({ pin: { set: { v: 4 }, scene: false } });
  never.seek(1);
  assert.equal(pale(never).length, 0);
  assert.equal(x(never), 4);
});

test("a beat has its own pin, and a question hides it until the answer", () => {
  const s = made();
  s.pin({ v: 3 });
  s.goto("one");
  assert.equal(s.snap.pin, null, "the pin of the reader does not go into the story");
  s.goto("two");
  assert.equal(s.snap.pin!.params.v, 1);
  assert.equal(s.snap.pin!.by, "document");
  assert.equal(s.snap.params.v, 4);
  s.goto("guess");
  assert.ok(s.asking && s.snap.pin);
  assert.equal(s.pinned, null);
  assert.doesNotMatch(moment(s), /pinned/);
  s.answer(1);
  assert.ok(s.pinned);
  s.goto(null);
  assert.equal(s.snap.pin, null);
});

test("closing the story keeps the pin of the reader, reset goes back to that of the document", () => {
  const s = made({ pin: { set: { v: 3 } } });
  assert.equal(s.snap.pin!.params.v, 3);
  s.goto("one");
  s.pin();
  s.goto(null);
  assert.equal(s.snap.pin!.by, "reader");
  s.reset();
  assert.deepEqual([s.snap.pin!.by, s.snap.pin!.params.v], ["document", 3]);
  s.unpin();
  assert.equal(s.snap.pin, null);
});

test("an edit keeps the pin of the reader, with the values that still fit", () => {
  const s = made();
  s.pin({ v: 4, far: 12 });
  assert.ok(s.patch({ params: { far: { max: 10 } }, nodes: { cart: { r: 0.8 } } }).ok);
  assert.deepEqual([s.snap.pin!.params.v, s.snap.pin!.params.far], [4, 8]);
  assert.equal(s.pinned!.sim.p, s.sim.p, "the pinned model is the edited one");
  s.undo();
  assert.equal(s.snap.pin!.params.v, 4);
});

test("an address carries the pin of the reader", () => {
  const s = made();
  assert.doesNotMatch(s.cite(), /pin/);
  s.pin();
  assert.match(s.cite(), /pin=start/);
  assert.deepEqual(parseCite(s.cite())!.pin, {});
  s.pin({ v: 3, far: 12 });
  const other = made();
  assert.ok(other.go(parseCite(s.cite())!));
  assert.deepEqual(other.snap.pin!.params, s.snap.pin!.params);
  other.go(parseCite("stem:cart?pin=v:99,nothing:1,far:x")!);
  assert.deepEqual([other.snap.pin!.params.v, other.snap.pin!.params.far], [4, 8]);
  assert.ok(!("nothing" in other.snap.pin!.params));
});

test("the document is told when a pinned value cannot be", () => {
  const of = (patch: Record<string, unknown>) => compileBlock(applyPatch(doc, patch) as StemDoc).issues.filter((i) => i.level === "error").map((i) => i.path);
  assert.deepEqual(of({ pin: { set: { v: 9 } } }), ["pin.set.v"]);
  assert.deepEqual(of({ pin: { set: { w: 1 } } }), ["pin.set.w"]);
  assert.deepEqual(of({ story: { one: { pin: { set: { v: 0 } } } } }), ["story.0.pin.set.v"]);
  assert.deepEqual(of({ pin: {} }), []);
});

test("the chart holds both curves, and leaves out one that is the same", () => {
  const s = made();
  const c = s.block.plots[0];
  const now = () => samplePlot(c, s.sim, new Float64Array(s.sim.e.length));
  const first = now();
  s.pin();
  const kept = s.pinned!.curves(c, 0, first);
  assert.equal(kept, first, "the curves of the screen are taken over");
  s.set({ v: 4 });
  const live = now();
  assert.equal(alike(live, kept, 0), false);
  assert.equal(alike(now(), live, 0), true);
  const both = wide(live, kept);
  assert.deepEqual(both.x, [0, Math.max(live.x[1], kept.x[1])]);
  assert.equal(s.pinned!.curves(c, 1), kept, "it is not worked out again while time runs");
});

test("the picture has room for both", () => {
  const a = { center: [0, 0, 0], width: 4, span: 3 } as const;
  const b = { center: [6, 0, 0], width: 4, span: 5 } as const;
  const f = around(a as never, b as never);
  assert.ok(f.center[0] - f.width / 2 <= -2 + 1e-9 && f.center[0] + f.width / 2 >= 8 - 1e-9);
  assert.equal(f.span, 5);
  assert.equal(around(a as never, b as never), f);
  assert.equal(around(a as never, { center: [0.5, 0, 0], width: 1, span: 1 } as never), a);
});

test("an assistant pins, reads and lets go", async () => {
  const s = made();
  const tools = stemTools(() => [s]);
  const control = tools.find((t) => t.name === "stem_control")!;
  await control.execute({ pin: {}, set: { v: 4 } });
  assert.equal(s.snap.pin!.params.v, 2);
  assert.equal(s.snap.params.v, 4);
  s.seek(1);
  assert.match(moment(s), /The reader has pinned a setting.*v = 2 there, 4 now.*x = 2 there, 4 now/);
  assert.match(await control.execute({ pin: { w: 1 } }), /no parameter w/);
  await control.execute({ unpin: true });
  assert.equal(s.snap.pin, null);
});

test("a picture shows the pin, and says when a name is wrong", () => {
  const s = made();
  aim(s, { t: 1, set: { v: 4 }, pin: { v: 1 } });
  assert.equal(x(s), 1);
  assert.throws(() => aim(made(), { pin: { w: 1 } }), /No parameter w/);
  const [one, two] = [{}, { pin: { v: 1 } }].map((o) => {
    const other = made();
    aim(other, { t: 1, set: { v: 4 }, ...o });
    return draw(other, { width: 300 }).picture.data;
  });
  assert.ok(Buffer.compare(one, two));
});

test("a pin of settings alone needs no scene", () => {
  const s = made();
  const p = new Pin(s.block, { params: { v: 2, far: 8, tint: 0 }, by: "reader" });
  assert.equal(p.same({ v: 2, far: 8, tint: 0 }), true);
  assert.equal(p.same({ v: 3, far: 8, tint: 0 }), false);
});

test("the marks on the time bar are those of the live run, and the pinned one passes its event at its own time", () => {
  const s = new Stem({
    stem: 1, id: "drop", title: "Drop", about: "A ball falls to the floor", params: { h: { label: "Height", value: 5, min: 1, max: 20 } },
    states: { y: { init: "h", rate: "v" }, v: { init: 0, rate: "down*(-10)" }, down: { init: 1, rate: 0 } },
    events: [{ when: "y", dir: "down", set: { v: 0, down: 0, y: 0 }, label: "Lands" }],
    time: { duration: 3 }, nodes: { ball: { type: "sphere", at: [0, "y", 0], r: 0.3 } },
  } as unknown as StemDoc, { calm: true });
  s.pin();
  s.set({ h: 20 });
  s.seek(1.5);
  const y = s.block.program.scope.find("y")!;
  assert.deepEqual(momentsOf(s.sim).map((m) => [m.label, Math.round(m.t * 100)]), [["Lands", 200]]);
  assert.deepEqual(momentsOf(s.pinned!.sim).map((m) => Math.round(m.t * 100)), [100]);
  assert.ok(Math.abs(s.pinned!.at(1.5)[y]) < 1e-9, "it lies on the floor already");
  s.sim.at(s.t);
  assert.ok(Math.abs(s.sim.e[y] - 8.75) < 1e-6);
});

test("dots that wander have no pale double, and a part that stands still among them has", () => {
  const wander = (at: string) => {
    const s = made({ params: { size: { value: 1, min: 1, max: 2 } }, nodes: { ions: { type: "sphere", at: ["i + v*" + at, 2, 0], r: 0.05, repeat: { i: 6 } }, cart: { r: "0.5*size" } } });
    s.seek(1);
    s.pin();
    s.set({ v: 2.5, size: 1.5 });
    return new Set(pale(s).map((i) => i.node));
  };
  assert.deepEqual([...wander("t")], ["cart"]);
  assert.ok(wander("1").has("ions"), "still dots tell something");
});

test("the outline of a pinned part goes around it once", () => {
  const s = made();
  s.seek(1);
  s.pin();
  s.set({ v: 3 });
  const p = pale(s);
  const box = s.items().find((i): i is MeshItem => i.t === "mesh" && i.node === "wall")!;
  const m = Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const ways = outline(box.geo, m, [0, 0, 500]);
  assert.equal(ways.length, 1);
  assert.deepEqual(ways[0].slice(0, 3), ways[0].slice(-3), "it closes");
  const cam = { eye: [0, 0, 50], width: 12 } as never;
  const lines = outlines(p, cam, s.theme);
  assert.ok(lines.length >= 2 && lines.every((l) => l.behind && l.pale && l.node === "cart"));
  assert.equal(outlines([], cam, s.theme).length, 0);
});

/** A part that moves with `x`, pinned where it was, and what is pale of it at a part `flat` of the way to a drawing */
const moved = (node: object) => {
  const b = compileBlock({ stem: 1, id: "moved", title: "Moved", about: "A part that moves", params: { x: { label: "Place", value: 1, min: 0, max: 2 } }, nodes: { part: { at: ["x", 0, 0], ...node } } } as unknown as StemDoc) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), []);
  const pin = new Pin(b, { params: { x: 1 } } as never);
  const sim = new Sim(b.program);
  sim.set("x", 1.1);
  const runner = new SceneRunner(b.scene, sim);
  const at = (flat: number) => {
    const o = { theme: light, width: 6, flat };
    return pin.items(0, runner.items(o), o) as (MeshItem | LineItem)[];
  };
  return { pin, at };
};
const own = (i: MeshItem | LineItem, k = 0) => i.c[k * 4 + 3] / (i.turn?.by ?? 1);

test("a pinned part stays on the way from one look to the other and back", () => {
  const { pin, at } = moved({ type: "wheel", kind: "spokes", count: 6, r: 0.5 });
  const solid = at(0).length;
  assert.ok(solid);
  for (const f of [0.03, 0.3, 0.7, 0.97]) {
    const items = at(f);
    assert.equal(items.filter((i) => !i.turn?.drawn).length, solid, `the solid look at ${f}`);
    assert.ok(items.some((i) => i.turn?.drawn), `the drawing at ${f}`);
  }
  assert.ok(at(1).length);
  assert.equal(at(0).length, solid);
  assert.equal(pin.crowded, false);
});
test("pinned glass is as faint half way as it is by itself, and so are the outlines", () => {
  const { at } = moved({ type: "bucket" });
  const alphas = (items: (MeshItem | LineItem)[]) => items.flatMap((i) => (i.t === "mesh" ? Array.from({ length: i.n }, (_, k) => own(i, k)) : [own(i)])).map((a) => +a.toFixed(4));
  const cam = made().camera();
  const [solid, drawn] = [at(0), at(1)];
  assert.ok(solid.length && drawn.length);
  for (const f of [0.1, 0.5, 0.8, 0.9]) for (const [look, whole] of [[false, solid], [true, drawn]] as const) {
    const items = at(f).filter((i) => i.turn!.drawn === look);
    assert.deepEqual(alphas(items), alphas(whole), `parts at ${f}`);
    const [edges, all] = [outlines(items, cam, light), outlines(whole, cam, light)];
    assert.ok(edges.every((i) => i.turn?.drawn === look), `each outline belongs to a look at ${f}`);
    assert.deepEqual(alphas(edges), alphas(all), `outlines at ${f}`);
  }
});
