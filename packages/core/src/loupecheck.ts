/** The checks of a zoom lens: is it in the picture, does it leave free what it explains, and does it show anything that changes? */
import { finish } from "./expr.ts";
import type { Block } from "./block.ts";
import { cameraOf, poseOf, project } from "./camera.ts";
import { each, framesOf, wordBox } from "./frame.ts";
import { aspectOf } from "./layout.ts";
import { light } from "./look.ts";
import { covers, roundOf } from "./loupe.ts";
import { ringsOf } from "./loupehands.ts";
import { Sim } from "./model.ts";
import { pick, SceneRunner, type Item } from "./scene.ts";
import { same, sight } from "./sight.ts";
import type { Issue, Mode } from "./types.ts";

type Settings = Record<string, number>;
const MOMENTS = [0, 0.21, 0.5, 0.83, 1];
/** The share of what the ring sits on that a lens may hide */
const HIDES = 0.04;

export function* lensIssues(b: Block, out: Issue[]): Generator<void, void> {
  const { loupes } = b.scene;
  if (!loupes.size) return;
  const { doc } = b;
  const rings = ringsOf(b);
  const say = (id: string, field: string, message: string, hint: string, level: Issue["level"] = "warning") => {
    const path = `nodes.${id}.magnify${field}`;
    if (!out.some((i) => i.path === path && i.message.split(":")[0] === message.split(":")[0])) out.push({ level, path, message, hint });
  };
  for (const [n, parts] of loupes) {
    const { drag } = n.raw.magnify as { drag?: string };
    if (!parts.length) say(n.id, "", "This zoom lens shows nothing", `Give the parts of the small world "in": "${n.id}"`, "error");
    if (drag && doc.params?.[drag] && !rings.some((r) => r.node === n)) say(n.id, ".drag", `This ring cannot be moved: "${drag}" has no \`min\` and \`max\``, "Give the parameter both, or `options`", "error");
  }
  if (loupes.size > 2) say([...loupes.keys()][2].id, "", `${loupes.size} zoom lenses are too many`, "One lens explains one thing. Let the reader move it, or show another one in another beat");

  const base: Settings = Object.fromEntries(Object.entries(doc.params ?? {}).map(([k, p]) => [k, p.value]));
  const told = { ...base };
  const all: Settings[] = [base, ...(doc.story ?? []).map((q) => ({ ...Object.assign(told, q.set) }))];
  const modes = [...new Set([doc.view?.mode ?? "3d", ...(doc.view?.modes ?? [])])] as Mode[];
  const sim = new Sim(b.program);
  const run = new SceneRunner(b.scene, sim);
  /** The first look into each lens, until another one differs */
  const first = new Map<string, ReturnType<typeof sight>>();
  const alive = new Set<string>();
  const moved = new Set<string>();
  const seen = new Set<string>();
  const inside = (it: Item & { t: "loupe" }, cam: ReturnType<typeof cameraOf>) => sight([{ ...it, on: it.at, alpha: 1 }], cam, sim.e, false);
  const tried = new Set<string>();
  for (const s of all) {
    const key = JSON.stringify(s);
    if (tried.has(key)) continue;
    tried.add(key);
    for (const k in s) sim.set(k, s[k]);
    yield* sim.prepare();
    for (const mode of modes) {
      const frame = framesOf(b, false, s)[mode];
      const cam = cameraOf(poseOf(doc.view, mode, frame), aspectOf(doc, false));
      const draw = () => run.items({ theme: light, coarse: true, width: frame.width, flat: +(mode === "2d") });
      for (const t of sim.duration ? MOMENTS.map((q) => q * sim.duration) : [0]) {
        yield;
        sim.at(t);
        const items = draw();
        const rest = items.filter((i) => i.t !== "loupe" && !(i.t === "label" && i.inside));
        const where = `in the ${mode} view at t = ${+t.toPrecision(3)}`;
        const rounds = items.flatMap((i) => (i.t === "loupe" && i.alpha > 0.3 ? [{ it: i, q: roundOf(i, cam) }] : []));
        for (const { it, q } of rounds) {
          seen.add(it.node);
          const high = 1 / cam.aspect;
          if (q.x - q.r < -0.01 || q.x + q.r > 1.01 || q.y - q.r < -0.01 || q.y + q.r > high + 0.01) say(it.node, ".at", `The round picture leaves the frame ${where}`, "Move `at`, or leave out view.center and view.width to have the scene framed with it");
          if (q.on.x < 0 || q.on.x > 1 || q.on.y < 0 || q.on.y > high || !q.ahead) say(it.node, ".on", `The spot of the lens lies outside the frame ${where}`, "Let `on` follow from the same formulas as the part that it looks at");
          if (q.r < 0.08) say(it.node, ".size", `The round picture is only ${Math.round(q.r * 200)}% of the picture wide ${where}`, "Below a sixth nobody can read it. Make `size` larger");
          if (Math.hypot(q.x - q.on.x, q.y - q.on.y) < q.r + q.on.r) say(it.node, ".at", `The round picture covers its own spot ${where}`, "Move `at` away from `on`");
          const hit = pick(rest, cam, q.on.x, q.on.y * cam.aspect, 720, 720 / cam.aspect)?.node;
          if (hit) {
            let [hidden, n] = [0, 0];
            for (const i of rest) if (i.node === hit) each(i, (x, y, z) => {
              const p = project(cam, x, y, z);
              n++;
              if (covers(q, p[0], p[1] / cam.aspect)) hidden++;
            });
            if (hidden > n * HIDES) say(it.node, ".at", `The round picture hides ${Math.round((hidden / n) * 100)}% of "${hit}", which it explains, ${where}`, "Put it where the scene is empty");
          }
          for (const l of rest) if (l.t === "label" && l.alpha > 0.3) {
            const { s: words, box: [x0, y0, x1, y1] } = wordBox(l, cam, sim.e);
            const near = (v: number, a: number, z: number) => Math.min(z, Math.max(a, v));
            if (covers(q, near(q.x, x0, x1), near(q.y, y0 / cam.aspect, y1 / cam.aspect))) say(it.node, ".at", `The round picture covers the words "${words}" ${where}`, "Move one of them");
          }
          for (const o of rounds) if (o.it !== it && Math.hypot(q.x - o.q.x, q.y - o.q.y) < q.r + o.q.r) say(it.node, ".at", `The round pictures of "${it.node}" and "${o.it.node}" cover each other ${where}`, "Move one of them");
          if (alive.has(it.node)) continue;
          const now = inside(it, cam);
          const was = first.get(it.node + mode);
          if (!was) first.set(it.node + mode, now);
          else if (!same(was, now)) alive.add(it.node);
        }
        // Another spot has to look different, or there is no reason to go there
        for (const ring of rings) {
          const { grip, node } = ring;
          if (moved.has(node.id)) continue;
          const looks = [grip.lo, (grip.lo + grip.hi) / 2, grip.hi].map((v) => {
            sim.set(grip.name, v);
            finish(sim.prepare());
            sim.at(Math.min(t, sim.duration));
            const it = draw().find((i) => i.t === "loupe" && i.node === node.id);
            return it?.t === "loupe" ? inside(it, cam) : null;
          });
          sim.set(grip.name, s[grip.name]);
          finish(sim.prepare());
          if (looks.some((a) => a && looks.some((q) => q && !same(a, q)))) {
            moved.add(node.id);
            alive.add(node.id);
          }
        }
      }
    }
  }
  for (const [n, parts] of loupes) {
    if (!seen.has(n.id)) say(n.id, "", "This zoom lens is never shown", "Look at its `show`");
    else if (parts.length && !alive.has(n.id)) say(n.id, "", "What this zoom lens shows never changes: it is the same at every moment and setting that was tried", "Let its parts follow from the value of the model at the spot");
    else if (rings.some((r) => r.node === n) && !moved.has(n.id)) say(n.id, ".drag", "The lens shows the same wherever its ring goes", "Let its parts follow from the value of the model at the spot, or leave `drag` out");
  }
}
