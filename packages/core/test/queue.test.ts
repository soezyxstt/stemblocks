import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../src/check.ts";
import { READS, simulate, type Load, type Run } from "../src/events.ts";
import { tokensAt } from "../src/queue.ts";
import { Stem } from "../src/stem.ts";
import type { StemDoc } from "../src/types.ts";

const plain: Omit<Load, "arrive" | "work"> = { until: 100, servers: 1, order: "first", slice: 1e30, change: 0, room: 1e9, own: false, seed: 1 };
const read = (r: Run, k: string, a: number) => READS[k].f(r, a);
const doc = (nodes: object, more: object = {}) => ({ stem: 1, id: "q", title: "A queue", about: "A test of waiting lines.", time: { duration: 3000, unit: "min" }, nodes, ...more }) as unknown as StemDoc;
const sim = (q: object, more: object = {}) => new Stem(doc({ desk: { type: "queue", arrive: 0.5, work: 1, ...q } }, more)).sim;
const near = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol * Math.abs(b), `${a} is not near ${b}`);

test("turns: jobs that share a processor finish as in the book", () => {
  const jobs = { ...plain, arrive: [0, 1, 2, 3], work: [8, 4, 9, 5] };
  const waits = (more: Partial<Load>) => { const r = simulate({ ...jobs, ...more }); return [0, 1, 2, 3].map((i) => read(r, "wait", i)); };
  assert.deepEqual(waits({}), [0, 7, 10, 18]);
  assert.deepEqual(waits({ order: "shortest" }), [0, 7, 15, 9]);
  assert.deepEqual(waits({ slice: 3 }), [15, 11, 15, 13]);
  // One unit is lost at each of three changes
  assert.deepEqual(waits({ change: 1 }), [0, 8, 12, 21]);
});
test("a job alone does not pay for a change to itself", () => {
  assert.equal(read(simulate({ ...plain, arrive: [0], work: [9], slice: 2, change: 5 }), "leave", 0), 9);
});
test("a very short job late in a long run comes to an end", () => {
  const r = simulate({ ...plain, arrive: [98765.4321], work: [1e-9], until: 1e5 });
  assert.equal(r.visits.length, 1);
  assert.equal(read(r, "served", 1e5), 1);
});
test("a full line turns people away, and one who comes as another leaves gets in", () => {
  const r = simulate({ ...plain, arrive: [0, 1, 2, 3], work: [10, 1, 1, 1], room: 1 });
  assert.equal(read(r, "lost", 5), 2);
  assert.equal(read(r, "arrived", 5), 2);
  const tight = simulate({ ...plain, arrive: [0, 2, 4], work: [2, 2, 2], room: 0 });
  assert.equal(read(tight, "lost", 10), 0);
});
test("Little: the mean number inside is all the time that they spend there", () => {
  for (const servers of [1, 3]) for (const own of [false, true]) {
    const arrive = Array.from({ length: 60 }, (_, i) => i * 0.4);
    const r = simulate({ ...plain, arrive, work: arrive.map((_, i) => 0.2 + ((i * 7) % 5) * 0.4), servers, own, until: 200 });
    const spent = arrive.reduce((n, _, i) => n + read(r, "leave", i) - arrive[i], 0);
    near(read(r, "mean_inside", 200) * 200, spent, 1e-9);
    assert.equal(read(r, "served", 200), 60);
  }
});
test("random arrivals: the mean wait and the use are those of the formulas", () => {
  const long = { time: { duration: 6000, unit: "min" } };
  // Over ten kinds of luck, because one run is still luck
  const mean = (q: object, f: string) => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].reduce((n, seed) => { const s = sim({ ...q, seed }, long); s.at(6000); return n + s.p.scope.fns.get(`desk_${f}`)!.body(at(s, f, 6000)); }, 0) / 10;
  const at = (s: ReturnType<typeof sim>, f: string, v: number) => { const e = s.e; e[s.p.scope.fns.get(`desk_${f}`)!.slots[0]] = v; return e; };
  near(mean({}, "use"), 0.5, 0.03);
  near(mean({}, "mean_wait"), 1, 0.08);
  // Regular work halves it (Pollaczek and Khinchine)
  near(mean({ workSpread: 0 }, "mean_wait"), 0.5, 0.08);
  // Two servers with one line at the same use: rho^2 / (1 - rho^2)
  near(mean({ arrive: 0.5, work: 0.5, servers: 2 }, "mean_wait"), 2 / 3, 0.1);
  assert.equal(mean({ spread: 0 }, "mean_wait"), 0);
});
test("the same luck each time, and another seed is another day", () => {
  const w = (seed: number) => { const s = sim({ seed }); s.at(500); const f = s.p.scope.fns.get("desk_arrive")!; s.e[f.slots[0]] = 30; return f.body(s.e); };
  assert.equal(w(1), w(1));
  assert.notEqual(w(1), w(2));
});
test("people never jump, and nobody stands on another in the line", () => {
  const arrive = Array.from({ length: 30 }, (_, i) => i * 0.3);
  const r = simulate({ ...plain, arrive, work: arrive.map(() => 0.8), until: 40 });
  const s = { c: 1, lanes: 1, columns: 5, rows: 2 };
  const old = new Map<number, readonly number[]>();
  for (let t = 0; t < 30; t += 0.01) {
    const { all, more } = tokensAt(r, s, t, 0.2);
    const line = all.filter((q) => q.state === "wait" && q.alpha === 1 && t - r.arrive[q.who] > 0.2);
    line.forEach((a, i) => line.slice(i + 1).forEach((b) => assert.ok(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) > 0.3, `at ${t}`)));
    for (const q of all) {
      const p = old.get(q.who);
      if (p && !more[0]) assert.ok(Math.hypot(q.at[0] - p[0], q.at[1] - p[1]) < 0.6, `${q.who} jumps at ${t}`);
    }
    old.clear();
    all.forEach((q) => old.set(q.who, [...q.at]));
  }
});
test("errors say what to do", () => {
  const said = (nodes: object, more: object = {}) => check(JSON.parse(JSON.stringify(doc(nodes, more))) as StemDoc).issues.filter((i) => i.level === "error").map((i) => `${i.message} ${i.hint ?? ""}`).join();
  assert.match(said({ d: { type: "queue", arrive: 50, work: 60 } }), /Shorten `time.duration`/);
  assert.match(said({ d: { type: "queue", arrive: [0, 1], work: 1 } }), /go together/);
  assert.match(said({ d: { type: "queue", arrive: [3, 1], work: [1, 1] } }), /order in which they come/);
  assert.match(said({ d: { type: "queue", arrive: 1, work: 2 } }, { time: undefined }), /needs time/);
  assert.match(said({ d: { type: "schedule" } }), /"of": "desk"/);
});
