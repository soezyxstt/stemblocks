/** The checks of an ensemble: is it seen, do its runs differ, are their settings allowed, and do they stay in the picture? */
import type { Block } from "./block.ts";
import { project } from "./camera.ts";
import { Ensemble, valuesOf } from "./ensemble.ts";
import { each, framesOf } from "./frame.ts";
import { light } from "./look.ts";
import { Stem } from "./stem.ts";
import { samplePlot } from "./plot.ts";
import type { Issue } from "./types.ts";

const MOMENTS = [0.21, 0.5, 0.83, 1];

export function* ensembleIssues(b: Block, out: Issue[]): Generator<void, void> {
  if (!b.ensembles || out.some((i) => i.level === "error")) return;
  const { doc } = b;
  const list = [{ of: b.ensembles.doc, beat: undefined as string | undefined, path: "ensemble" }, ...b.ensembles.beats.map((of, i) => ({ of, beat: doc.story![i].id, path: `story.${i}.ensemble` }))];
  for (const { of, beat, path } of list) {
    if (!of) continue;
    const say = (at: string, message: string, hint: string, level: Issue["level"] = "warning") => {
      if (!out.some((i) => i.path === path + at)) out.push({ level, path: path + at, message, hint });
    };
    if (!doc.time) {
      say("", "There is no time in this document, so there are no runs to compare", 'Add "time"', "error");
      continue;
    }
    const s = new Stem(doc, { calm: true });
    if (beat !== undefined) {
      s.goto(beat);
      if (s.asking) s.answer("skipped");
    }
    s.sim.at(0);
    const params = s.snap.params;
    for (const [k, v] of valuesOf(of, doc, s.env, params, true).entries()) for (const { name } of of.vary) {
      const p = doc.params![name];
      const [x, at] = [v[name], `.vary.${name}`];
      if (!Number.isFinite(x)) say(at, `Run ${k} gets no number`, "Look at its formula", "error");
      else if (p.options ? !p.options.some((o) => o.value === x) : x < (p.min ?? -Infinity) || x > (p.max ?? Infinity)) say(at, `Run ${k} gets ${+x.toPrecision(4)}, which is ${p.options ? "not one of the options" : `outside ${p.min} to ${p.max}`}`, "Keep every run inside the limits of the parameter", "error");
    }
    const many = new Ensemble(b, of, valuesOf(of, doc, s.env, params));
    while (many.next()) yield;
    if (new Set(many.values.map((v) => JSON.stringify(v))).size < of.runs) say(".vary", "Some runs have the same settings", "Let the formula differ for each k");
    const shown = doc.story?.find((q) => q.id === beat)?.show;
    const plots = b.plots.filter((c) => c.kind === "time" && (!shown || shown.includes(c.id)) && c.y.some((q) => q.as === "line" && !q.band));
    if (!of.nodes.length && !plots.length) {
      say("", "Nobody sees these runs: no chart over time stands beside the scene, and no node is named", 'Name a trail in "nodes", or show a chart over time');
      continue;
    }
    const look = { theme: light, coarse: true, width: framesOf(b)[s.snap.mode].width, flat: +(s.snap.mode === "2d") };
    // Curves and paths that all lie on each other show no spread
    const curves = plots.map((c) => {
      s.sim.at(s.t);
      return [samplePlot(c, s.sim, new Float64Array(s.env.length)), ...many.curves(c, 0)];
    });
    let differ = curves.some(([live, ...all]) => live.ys.some((_, i) => all.some((q) => q.ys[i].some((y, n) => Math.abs(y - all[0].ys[i][n]) > 0.02 * (live.y[1] - live.y[0])))));
    let drawn = !of.nodes.length;
    for (const q of of.nodes.length ? MOMENTS : []) {
      const places = many.values.map((_, i) => {
        const at: number[] = [];
        for (const it of many.items(q * s.duration, s.env, look, i)) each(it, (x, y, z) => void at.push(...[x, y, z].map((v) => Math.round((v / look.width) * 100))));
        return at.join();
      });
      drawn ||= places.some((x) => x !== "");
      differ ||= new Set(places).size > 1;
    }
    if (!drawn) say(".nodes", "None of these nodes is drawn at any time", "Look at their `show`");
    else if (!differ) say("", "All runs look the same", "Vary something that this model depends on, or by more");
    if (!of.nodes.length) continue;
    const cam = s.settled();
    for (const q of MOMENTS) {
      yield;
      let [n, gone] = [0, 0];
      const t = q * s.duration;
      for (const it of many.items(t, s.env, look)) each(it, (x, y, z) => {
        const p = project(cam, x, y, z);
        n++;
        if (p[0] < -0.01 || p[0] > 1.01 || p[1] < -0.01 || p[1] > 1.01) gone++;
      });
      if (gone > n * 0.02) say(".nodes", `At t = ${+t.toPrecision(3)}, ${Math.round((gone / n) * 100)}% of what the runs draw is outside the picture`, "Set view.center and view.width, or vary by less");
    }
  }
}
