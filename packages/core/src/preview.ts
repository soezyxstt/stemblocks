/**
 * What a reader sees, without a browser: the scene with its words, the plots with their markers below
 * it, and several moments on one sheet. It also tells which words cannot be read.
 */
import { dayOf, overLight, PALE_EDGE } from "./behind.ts";
import { outlines } from "./outline.ts";
import { inLocale, infoOf } from "./block.ts";
import { askedOf, coveredIn, lineIn, markAt, shownTo, shutIn, windowOf, type Drawn } from "./guess.ts";
import { Canvas, ink, line, paragraph, typeset, type Ink, type P2, type Said } from "./canvas.ts";
import { project } from "./camera.ts";
import { framesOf } from "./frame.ts";
import { bars, baseOf, edges, layout, sizeOf, spot, stretches, type Chart, type Stretch } from "./chart.ts";
import { bandOf, isBand, marksOf, stemOf } from "./marking.ts";
import { alike, wide } from "./pin.ts";
import { PALE_CURVE, spread, strands } from "./ensemble.ts";
import { markerOf, samplePlot, stacks, type CPlot } from "./plot.ts";
import { toPixels, type Mark } from "./raster.ts";
import type { LabelItem } from "./scene.ts";
import type { Stem } from "./stem.ts";
import { told } from "./shown.ts";
import { mathSpans, pick, plainMaths, rawPick } from "./text.ts";
import { uiOf } from "./ui.ts";

/** A page shows a scene about this wide, in pixels. Everything here is that page, larger or smaller. */
const pageOf = (s: Stem) => (s.small ? 360 : 720);
export type Look = { width: number; background: string; fade?: (node: string) => number; marks?: Mark[]; /** No words */ plain?: boolean };
/** Words in the picture and the place they take, in pixels. */
export type Placed = { node: string; s: string; box: [number, number, number, number] };

const soft = (dark: boolean): Ink => ink(dark ? "#9ba7ab" : "#566066");
const faint = (dark: boolean): Ink => ink(dark ? "#333b3e" : "#d3d8d6");
const said = (s: Stem): Said => ({ env: s.env, locale: s.locale, tex: (n) => infoOf(s.block.doc, n)?.tex });
/** Names carry the colour of what they name, a little closer to the text. */
const toned = (s: Stem, tone: string, theme = s.theme): Ink => {
  const [a, b] = [ink(theme.tones[tone as LabelItem["tone"]]), ink(theme.tones.ink)];
  return a.map((v, i) => Math.round(v * 0.78 + b[i] * 0.22)) as Ink;
};

/** The scene at the moment the block is at, with its words. */
export function sceneView(s: Stem, o: Look): { picture: Canvas; words: Placed[] } {
  s.sim.at(s.t);
  const [items, cam, k] = [s.items(), s.camera(), o.width / pageOf(s)];
  // As the page would do it, whatever the size of this picture
  s.arrange(items, cam, pageOf(s), pageOf(s) / cam.aspect);
  const pale = s.pale(items);
  const p = toPixels([...s.runs(), ...pale, ...outlines(pale, cam, s.theme), ...items], cam, { width: o.width, theme: s.theme, background: o.background, fade: o.fade, marks: o.marks, stroke: k });
  const picture = new Canvas(p.width, p.height, o.background);
  picture.blit(p, 0, 0);
  const words: Placed[] = [];
  if (o.plain || o.marks) return { picture, words };
  const size = (s.small ? 13 : 15) * k;
  for (const l of items) {
    if (l.t !== "label") continue;
    const alpha = Math.min(1, l.alpha * (o.fade?.(l.node) ?? 1));
    const at = project(cam, ...l.at);
    if (alpha < 0.1 || at[2] <= 0) continue;
    const env = l.values ?? s.env;
    const w = typeset(l.text, { ...said(s), env }, { size: size * (l.size ?? 1), bold: true });
    const [x, y] = [at[0] * p.width, at[1] * p.height];
    const left = l.side === "left" ? x - w.w - 9 * k : l.side === "right" ? x + 9 * k : x - w.w / 2;
    const base = l.side === "top" ? y - 6 * k - w.down : l.side === "bottom" ? y + 7 * k + w.up : y + (w.up - w.down) / 2;
    const day = s.theme.dark && overLight(items, cam, l, p.width / k, p.height / k, w.w / k);
    picture.words(w, left, base, toned(s, l.tone, day ? dayOf(s.block.doc) : s.theme), { alpha, casing: ink(day ? PALE_EDGE : o.background), edge: 2 * k });
    if (alpha > 0.3) words.push({ node: l.node, s: w.marks.map((g) => g.ch).join(""), box: [left, base - w.up, left + w.w, base + w.down] });
  }
  // The mark that the reader moves, or has moved
  const mark = markAt(s);
  if (mark) {
    const at = project(cam, ...mark.at);
    const [x, y, tone] = [at[0] * p.width, at[1] * p.height, ink(s.theme.tones.ink)];
    const ring = circle(x, y, 11 * k);
    picture.stroke(ring, 5 * k, ink(o.background), 0.9);
    picture.stroke(ring, 2 * k, tone, 1, mark.waits ? undefined : [4 * k, 3 * k]);
    picture.circle(x, y, 2.5 * k, tone);
    const w = line("Your mark", size, true);
    picture.words(w, x - w.w / 2, y + 27 * k, tone, { casing: ink(o.background), edge: 2 * k });
  }
  return { picture, words };
}

/**
 * Words that cover each other or leave the picture, as sentences with the ids of the nodes. In a closer
 * look (`close`) it is meant that some names are out of sight, so only those that are cut count.
 */
export function trouble(all: readonly Placed[], width: number, height: number, close = false): string[] {
  const words = close ? all.filter(({ box: [x0, y0, x1, y1] }) => x1 > 0 && x0 < width && y1 > 0 && y0 < height) : all;
  const out: string[] = [];
  words.forEach((a, i) => {
    const [x0, y0, x1, y1] = a.box;
    const gone = [x0 < 0 && "left", x1 > width && "right", y0 < 0 && "top", y1 > height && "bottom"].filter(Boolean);
    if (gone.length) out.push(`${a.node}: "${a.s}" leaves the picture at the ${gone.join(" and ")}`);
    for (const b of words.slice(i + 1)) {
      const [w, h] = [Math.min(x1, b.box[2]) - Math.max(x0, b.box[0]), Math.min(y1, b.box[3]) - Math.max(y0, b.box[1])];
      if (w > 1 && h > 1) out.push(`${a.node} and ${b.node}: "${a.s}" and "${b.s}" cover each other by ${Math.ceil(w)} by ${Math.ceil(h)} pixels`);
    }
  });
  return out;
}

// ------------------------------------------------------------------ plots

/** Charts that share an x axis, `w` wide on the page and `k` times as large here, the way the page draws them. */
export function plotView(s: Stem, plots: readonly CPlot[], w: number, k: number, background: string): Canvas {
  const { sim, locale } = s;
  const scratch = new Float64Array(s.env.length);
  const end = windowOf(s, plots);
  const all = plots.map((plot) => {
    sim.at(s.t);
    const c = samplePlot(plot, sim, scratch);
    // Before the answer the chart keeps to itself what comes
    const shut = shutIn(s, plot);
    sim.at(s.t);
    const was = s.pinned?.curves(plot, s.t);
    const runs = s.ensemble?.curves(plot, s.t) ?? [];
    return { plot, shut, was, runs, curves: shownTo(s, plot, spread(was ? wide(c, was) : c, runs), end), now: markerOf(plot, sim, scratch) };
  });
  sim.at(s.t);
  const charts = layout(all, w, { doc: s.block.doc, locale, env: s.env, measure: (t, size, bold) => line(t, size, bold).w });
  const parts = charts.map((c, i) => chartView(s, c, all[i], k, background));
  const out = new Canvas(w * k, parts.reduce((h, p) => h + p.height, 0) + (parts.length - 1) * 6 * k, background);
  let y = 0;
  for (const p of parts) {
    out.blit(p, 0, Math.round(y));
    y += p.height + 6 * k;
  }
  return out;
}
function chartView(s: Stem, c: Chart, { shut, was, runs, now }: { shut: boolean; was?: Chart["curves"]; runs: Omit<Chart["curves"], "now">[]; now: ReturnType<typeof markerOf> }, k: number, background: string): Canvas {
  const { theme, locale } = s;
  const { plot, curves, w, h } = c;
  const dark = theme.dark;
  const [grey, hair, text] = [soft(dark), faint(dark), ink(theme.tones.ink)];
  const page = ink(background);

  // The title, then what each curve is and its value now
  const symTex = (n: string) => infoOf(s.block.doc, n)?.tex;
  const titleRaw = rawPick(plot.raw.title, locale);
  const title = plainMaths(titleRaw, symTex);
  const titleWords = (t: string) => (t.includes("$") ? typeset(mathSpans(t), said(s), { size: 14 * k, bold: true }) : line(t, 14 * k, true));
  // A long title goes on in the next line, as it does on the page
  const names = titleRaw ? [titleWords(titleRaw)] : [];
  if (names.length && names[0].w > w * k) {
    names.length = 0;
    let saidLine = "";
    for (const word of titleRaw.split(" ")) {
      const more = saidLine ? `${saidLine} ${word}` : word;
      if (saidLine && titleWords(more).w > w * k) {
        names.push(titleWords(saidLine));
        saidLine = word;
      } else saidLine = more;
    }
    names.push(titleWords(saidLine));
  }
  const top = Math.max(Math.abs(curves.y[0]), Math.abs(curves.y[1]));
  const own = askedOf(s);
  const covered = coveredIn(s, plot, curves.ys);
  const keys = plot.y.map((y, i) => {
    const labelRaw = rawPick(y.label, locale);
    const labelPlain = plainMaths(labelRaw, symTex);
    const showLabel = y.label && (!y.tex || y.named) && !(plot.y.length === 1 && labelPlain === title);
    const tex = y.tex || !y.label ? (y.tex ?? infoOf(s.block.doc, y.src)?.tex ?? `\\text{${y.src}}`) : "";
    const parts = [...(showLabel ? [...mathSpans(labelRaw), { t: "text" as const, s: " " }] : []), ...(tex ? [{ t: "tex" as const, s: tex }, { t: "text" as const, s: " " }] : [])];
    const words = typeset(parts, said(s), { size: 14 * k });
    return { y, words, gone: !!covered?.[i] && (own!.guess as { curve: number }).curve !== i, value: line(now && y.mark && !covered ? told(now.y[i], plot.whole && !y.unit && Number.isInteger(now.y[i]) ? 1 : 3, y, s.env, locale, top) : "", 14 * k, true) };
  });
  const seen = keys.filter((q) => !q.gone);
  const rows: { x: number; row: number }[] = [];
  let [x, row] = names.length ? [names.at(-1)!.w + 20 * k, names.length - 1] : [0, 0];
  for (const q of seen) {
    const wide = 20 * k + q.words.w + q.value.w;
    if (x > 0 && x + wide > w * k) [x, row] = [0, row + 1];
    rows.push({ x, row });
    x += wide + 16 * k;
  }
  const head = (row + 1) * 21 + 5;
  const cv = new Canvas(w * k, (head + h + (c.xName ? 18 : 0)) * k, background);
  names.forEach((n, i) => cv.words(n, 0, (15 + i * 21) * k, text));
  seen.forEach((q, i) => {
    const [x, y] = [rows[i].x, (15 + rows[i].row * 21) * k];
    const [tone, m] = [ink(theme.tones[q.y.tone]), y - 5 * k];
    if (q.y.as === "bars" || q.y.as === "boxes" || q.y.band) cv.fill([[[x + 2 * k, m - 5 * k], [x + 12 * k, m - 5 * k], [x + 12 * k, m + 5 * k], [x + 2 * k, m + 5 * k]]], tone, q.y.band ? 0.35 : 0.75);
    else if (q.y.as === "line") cv.stroke([[x, m], [x + 14 * k, m]], 2.5 * k, tone, 1, q.y.dash ? [4 * k, 3 * k] : undefined);
    else {
      if (q.y.as === "stems") cv.stroke([[x + 7 * k, m - 2 * k], [x + 7 * k, m + 6 * k]], 2 * k, tone);
      cv.circle(x + 7 * k, m - (q.y.as === "stems" ? 3 : 0) * k, 3.2 * k, tone);
    }
    cv.words(q.words, x + 20 * k, y, text);
    cv.words(q.value, x + 20 * k + q.words.w, y, text);
  });

  const at = (x: number, y: number): P2 => [x * k, (head + y) * k];
  const small = (t: string, x: number, y: number, side: "start" | "middle" | "end", tone = grey, casing?: Ink) => {
    const n = line(t, 12.5 * k);
    const [px, py] = at(x, y);
    cv.words(n, side === "end" ? px - n.w : side === "middle" ? px - n.w / 2 : px, py, tone, casing && { casing, edge: 2 * k });
  };
  const { round } = c;
  if (round) {
    for (const p of round.rays) cv.stroke([at(round.cx, round.cy), at(...p)], k, hair);
    for (const r of [...round.rings, round.R]) cv.stroke(circle(round.cx, round.cy, r).map((p) => at(...p)), k, r === round.R ? grey : hair, r === round.R ? 0.7 : 1);
    for (const q of round.rim) small(q.s, q.x, q.y, q.anchor);
  }
  // With two axes the numbers have the colour of their curve, when it is the only one
  const only = (right: boolean) => {
    const mine = plot.y.filter((q) => q.right === right && !q.band);
    return c.y2 && mine.length === 1 ? toned(s, mine[0].tone) : grey;
  };
  for (const q of c.yt) {
    cv.stroke([at(c.l, q.at), at(c.r, q.at)], k, q.v === 0 && curves.y[0] < 0 && curves.y[1] > 0 ? grey : hair);
    small(q.s, c.l - 7, q.at + 4.3, "end", only(false));
  }
  for (const q of c.y2?.ticks ?? []) {
    cv.stroke([at(c.r - 4, q.at), at(c.r, q.at)], k, grey, 0.6);
    small(q.s, c.r + 7, q.at + 4.3, "start", only(true));
  }
  for (const y of c.small.y) cv.stroke([at(c.l, y), at(c.l + 4, y)], k, grey, 0.6);
  for (const x of c.small.x) cv.stroke([at(x, c.b), at(x, c.b - 4)], k, grey, 0.6);
  for (const q of c.xt) {
    if (plot.log.x || !q.s) cv.stroke([at(q.at, c.t), at(q.at, c.b)], k, hair);
    small(q.s, q.at, h - 7, q.end ? "end" : "middle");
  }
  if (c.yName) small(c.yName, 0, 11, "start", only(false));
  if (c.y2?.name) small(c.y2.name, w, 11, "end", only(true));
  const time = plot.kind === "time";
  if (own?.guess.kind === "sketch" && own.guess.plot === plot) {
    const [x0, x1] = [c.X(own.span.from), c.X(own.span.to)];
    if (own.waits) cv.fill([[at(x0, c.t), at(x1, c.t), at(x1, c.b), at(x0, c.b)]], text, 0.06);
    if (own.shown) cv.stroke(lineIn(c, own.guess.curve, own.shown as Drawn).map((p) => at(...p)), 2.5 * k, text, own.waits ? 1 : 0.5);
    else if (own.waits) small("Draw here", (x0 + x1) / 2, time ? c.t + 18 : c.b - 9, "middle");
  }
  const free = plot.raw.x !== undefined || !!round;
  const env = s.env;
  // Regions lie behind the curves
  plot.y.forEach((y, i) => {
    if (!isBand(c, i) || covered?.[i]) return;
    let most = Infinity;
    if (time) for (most = -1; most + 1 < curves.run.length && curves.run[most + 1] <= s.t + 1e-9 * curves.run.at(-1)!; ) most++;
    const tone = ink(theme.tones[y.tone]);
    for (const p of bandOf(c, i, most)) cv.fill([p.map((q) => at(...q))], tone, 0.22);
    if (time && !shut) for (const p of bandOf(c, i)) cv.fill([p.map((q) => at(...q))], tone, 0.07);
  });
  // The other runs, thin and pale, as far as time has come
  plot.y.forEach((y, i) => {
    for (const q of strands(plot, curves, runs, i)) for (const run of stretches({ ...c, curves: { ...q, x: curves.x, y: curves.y, y2: curves.y2 } }, i)) {
      const past = run.at.findIndex((n) => curves.run[n] > s.t + 1e-9 * curves.run.at(-1)!);
      cv.stroke((past < 0 ? run.p : run.p.slice(0, past)).map((p) => at(...p)), 1.25 * k, ink(theme.tones[y.tone]), PALE_CURVE);
    }
  });
  // The pinned setting, dashed. Only lines and the tops of bars, stems and dots, and nothing before a question
  if (was && (!shut || (time && !free))) {
    const pale: Chart = { ...c, curves: { ...was, x: curves.x, y: curves.y, y2: curves.y2 } };
    plot.y.forEach((y, i) => {
      if (y.band || y.as === "boxes" || alike(curves, was, i)) return;
      const tone = ink(theme.tones[y.tone]);
      if (shut && (y.x || y.as !== "line")) return;
      const all = (p: P2[]) => p.map(([x, z]) => at(x, z));
      if (y.as === "line") for (const run of stretches(pale, i)) cv.stroke(shut ? before(all(run.p), now ? c.X(now.x) * k : 0) : all(run.p), 1.75 * k, tone, 0.75, [3 * k, 4 * k]);
      else was.ys[i].forEach((v, n) => {
        const [x, z] = spot(pale, was.xss[i][n], v, i);
        if (Number.isFinite(x + z)) cv.stroke([at(x - 4, z), at(x + 4, z)], 1.75 * k, tone, 0.75);
      });
    });
  }
  plot.y.forEach((y, i) => {
    if (y.band || covered?.[i]) return;
    const tone = ink(theme.tones[y.tone]);
    const [xs, ys] = [curves.xss[i], curves.ys[i]];
    const size = sizeOf(y.as, y.width?.(env));
    const late = (n: number) => time && curves.run[n] > s.t + 1e-9 * curves.run.at(-1)!;
    const around = () => {
      for (const q of marksOf(c, i, env)) {
        if (late(q.n) && shut) continue;
        const a = late(q.n) ? 0.25 : 1;
        // On a bar of its own colour an error bar would not be seen
        const own = y.as === "bars" ? text : tone;
        if (q.t === "area") cv.fill([q.p.map((p) => at(...p))], tone, q.alpha * a);
        else if (q.t === "line") cv.stroke(q.p.map((p) => at(...p)), q.w * k, own, a);
        else cv.circle(...at(...q.p), q.r * k, tone, a);
      }
    };
    if (y.as === "boxes") return around();
    if (y.as === "bars") {
      // Bars that do not exist have no box, so they are counted here as they are there
      let n = -1;
      for (const [x0, y0, x1, y1] of bars(c, i, env)) {
        do n++;
        while (!Number.isFinite(ys[n]) || !Number.isFinite(xs[n]));
        if (late(n) && shut) continue;
        cv.fill([[at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)]], tone, late(n) ? 0.2 : 0.75);
      }
      return around();
    }
    if (y.as !== "line") around();
    if (y.as !== "line") return ys.forEach((v, n) => {
      const { foot, tip: [x, z] } = stemOf(c, i, n);
      if (!Number.isFinite(x + z) || (late(n) && shut)) return;
      const a = late(n) ? 0.25 : 1;
      if (y.as === "stems") cv.stroke([at(...foot), at(x, z)], size * k, tone, a);
      if (Number.isFinite(spot(c, xs[n], v, i)[1])) cv.circle(...at(x, z), (y.as === "stems" ? size + 1.4 : size) * k, tone, a);
    });
    const dash = y.dash ? ([5 * k, 5 * k] as const) : undefined;
    const goes = free || !!y.x;
    /** What has been until now. A curve that goes back and forth is cut where time is, any other at the place of the marker */
    const until = ({ p, at: when }: Stretch): P2[] => {
      const run = p.map(([x, y]) => at(x, y));
      if (!time) return run;
      if (!goes) return before(run, now ? c.X(now.x) * k : 0);
      const past = run.filter((_, n) => curves.run[Math.ceil(when[n])] <= s.t + 1e-9 * curves.run.at(-1)!);
      const [mx, my] = now ? spot(c, now.xs[i], now.y[i], i) : [NaN, NaN];
      if (Number.isFinite(mx + my) && past.length && past.length < run.length) past.push(at(mx, my));
      return past;
    };
    for (const run of edges(c, i).filter((r) => (y.fill || y.inside) && r.p.length > 1)) {
      if (y.inside && run.p.length > 2 && !shut) cv.fill([run.p.map(([x, y]) => at(x, y))], tone, 0.12);
      const past = y.fill ? until(run) : [];
      if (past.length > 1) cv.fill([round ? [...past, at(round.cx, round.cy)] : [...past, [past.at(-1)![0], at(0, baseOf(c, i))[1]], [past[0][0], at(0, baseOf(c, i))[1]]]], tone, 0.12);
    }
    for (const run of stretches(c, i).filter((r) => r.p.length > 1)) {
      const past = until(run);
      if (time && !shut) cv.stroke(run.p.map(([x, y]) => at(x, y)), size * k, tone, 0.25, dash);
      if (past.length > 1) cv.stroke(past, size * k, tone, 1, dash);
    }
    if (plot.whole && !y.dash && xs.length <= 60) xs.forEach((v, n) => {
      const p = spot(c, v, ys[n], i);
      if (Number.isFinite(p[0] + p[1])) cv.circle(...at(...p), 2.2 * k, tone);
    });
  });
  for (const q of round?.words ?? []) small(q.s, q.x, q.y, q.anchor, grey, page);
  if (!covered) for (const q of c.points) {
    // A point that lies ahead would tell where the run goes
    if (shut && now && !free && q.x > c.X(now.x) + 1) continue;
    const [x, y] = at(q.x, q.y);
    cv.circle(x, y, 4 * k, page);
    cv.circle(x, y, 2.8 * k, text);
    const n = line(q.s, 13 * k, true);
    const [tx, ty] = at(q.tx, q.ty);
    cv.words(n, q.anchor === "end" ? tx - n.w : q.anchor === "middle" ? tx - n.w / 2 : tx, ty, text);
  }
  if (!covered && now && now.xs.some(Number.isFinite)) {
    if (Number.isFinite(now.x) && !plot.y.some((y) => y.x)) cv.stroke(round ? [at(round.cx, round.cy), at(...round.at(now.x, curves.y[1]))] : [at(c.X(now.x), c.t), at(c.X(now.x), c.b)], k, text, 0.45);
    now.y.forEach((v, i) => {
      const [x, y] = at(...spot(c, now.xs[i], v, i));
      if (!Number.isFinite(x + y)) return;
      cv.circle(x, y, (plot.y[i].x ? 7 : 5) * k, page);
      cv.circle(x, y, (plot.y[i].x ? 5.4 : 3.4) * k, ink(theme.tones[plot.y[i].tone]));
    });
  }
  if (c.xName) {
    const n = c.xNameRaw ? typeset(mathSpans(c.xNameRaw), said(s), { size: 13 * k }) : line(c.xName, 13 * k);
    cv.words(n, w * k - n.w, (head + h + 12) * k, grey);
  }
  return cv;
}
const circle = (x: number, y: number, r: number): P2[] => Array.from({ length: 73 }, (_, i) => [x + r * Math.cos((i * Math.PI) / 36), y + r * Math.sin((i * Math.PI) / 36)]);
/** The part of a curve up to x, for a curve that runs to the right. */
function before(run: readonly P2[], x: number): P2[] {
  const at = run.findIndex((p) => p[0] > x);
  if (at < 0) return [...run];
  if (!at) return [];
  const [a, b] = [run[at - 1], run[at]];
  return [...run.slice(0, at), [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])]];
}

/** The rows of the legend, `w` pixels wide, as they stand under the scene. */
function legendView(s: Stem, w: number, k: number, background: string): Canvas | null {
  const own = uiOf(s.block.doc, "legend");
  const shows = own.place !== "none" && (s.snap.folds.legend ?? own.open) !== false;
  const all = shows ? s.rows() : [];
  if (all.every((r) => r.away)) return null;
  const items = all.map((r) => ({
    r, name: typeset([{ t: "text", s: `${pick(r.label, s.locale)} ` }, ...(r.tex ? [{ t: "tex", s: r.tex } as const] : [])], said(s), { size: 13.5 * k }),
    value: line(r.told ? (r.most?.now ? "≤ " : "") + told(r.value, r.digits, r, s.env, s.locale) : "", 13.5 * k, true),
  }));
  const gap = 22 * k;
  const need = Math.max(...items.map((q) => 26 * k + q.name.w + 10 * k + q.value.w));
  const cols = Math.max(1, Math.min(3, items.length, Math.floor((w + gap) / (need + gap))));
  const wide = (w - gap * (cols - 1)) / cols;
  const cv = new Canvas(w, Math.ceil(items.length / cols) * 23 * k + 6 * k, background);
  items.forEach((q, i) => {
    if (q.r.away) return;
    const [x, y] = [(i % cols) * (wide + gap), (Math.floor(i / cols) * 23 + 17) * k];
    const [tone, a] = [ink(s.theme.tones[q.r.tone]), q.r.seen ? 1 : 0.4];
    const m = y - 4.5 * k;
    if (q.r.sign === "dot") cv.circle(x + 8 * k, m, 4.5 * k, tone, a);
    else if (q.r.sign === "area") cv.fill([[[x + 3 * k, m - 5 * k], [x + 13 * k, m - 5 * k], [x + 13 * k, m + 5 * k], [x + 3 * k, m + 5 * k]]], tone, a);
    else cv.stroke([[x, m], [x + (q.r.sign === "arrow" ? 11 : 17) * k, m]], 2.5 * k, tone, a);
    if (q.r.sign === "arrow") cv.fill([[[x + 10 * k, m - 4.5 * k], [x + 18 * k, m], [x + 10 * k, m + 4.5 * k]]], tone, a);
    const text = q.r.seen ? ink(s.theme.tones.ink) : soft(s.theme.dark);
    cv.words(q.name, x + 26 * k, y, text);
    cv.words(q.value, x + 34 * k + q.name.w, y, text);
  });
  return cv;
}

// ------------------------------------------------------------------ pages and sheets

/** The page: what the beat says, the scene, and the plots. */
export function pageView(s: Stem, o: Look, title = ""): { picture: Canvas; words: Placed[]; trouble: string[] } {
  const page = pageOf(s);
  const k = o.width / page;
  const { picture, words } = sceneView(s, o);
  const beat = s.block.say.find((b) => b.beat.id === s.snap.beat);
  const head = title ? line(title, 15 * k, true) : null;
  // A question that waits stands in the place of the text, with its choices
  const asked = s.asking && beat?.ask;
  const parts = asked ? [asked.question, ...asked.options.map((q) => q.text), ...(asked.guess ? [{ "": [{ t: "text", s: asked.guess.kind === "sketch" ? "The reader draws the curve in the chart below" : "The reader drags the mark in the picture" } as const] }] : [])] : beat ? [beat.words] : [];
  const text = parts.flatMap((q, i) => paragraph([...(asked && i && !asked.guess ? [{ t: "text", s: `${String.fromCharCode(64 + i)}. ` } as const] : []), ...inLocale(q, s.locale)], said(s), { size: 14 * k }, o.width - 24 * k));
  // What stands beside the scene in this beat, in a line of words
  if (beat && !asked && !o.plain) {
    const { doc, readouts } = s.block;
    const more = [
      ...readouts.filter((r) => beat.show.readouts.includes(r.id)).map((r) => `${pick(r.label, s.locale) || r.id} ${told(r.f(s.env), r.digits, r, s.env, s.locale)}`),
      ...beat.show.params.map((n) => `the control of ${pick(doc.params![n].label, s.locale) || n}`),
      ...beat.show.equations.map((n) => `the equation ${n}`),
    ];
    if (more.length) text.push(...paragraph([{ t: "text", s: `Beside it: ${more.join(", ")}` }], said(s), { size: 14 * k }, o.width - 24 * k));
  }
  const gap = 24;
  // Two beside each other, as on a page this wide
  // A beat shows only what it names, and nothing while its question waits, as on the page
  const drawn = beat?.ask?.guess?.kind === "sketch" ? beat.ask.guess.plot.id : undefined;
  const plots = stacks(beat ? s.block.plots.filter((p) => p.id === drawn || (!asked && beat.show.plots.includes(p.id))) : s.block.plots);
  const cols = o.plain ? 0 : Math.min(s.small ? 1 : 2, plots.length);
  const wide = (page - gap * (cols + 1)) / Math.max(1, cols);
  const views = o.plain ? [] : plots.map((p) => plotView(s, p, wide, k, o.background));
  const legend = o.plain ? null : legendView(s, o.width - 24 * k, k, o.background);
  const under = legend ? legend.height + 6 * k : 0;
  const tall: number[] = [];
  views.forEach((v, i) => (tall[Math.floor(i / cols)] = Math.max(tall[Math.floor(i / cols)] ?? 0, v.height)));
  const top = Math.round((head ? 30 * k : 0) + (text.length ? (text.length * 20 + (head ? 2 : 12)) * k : 0));
  const out = new Canvas(o.width, top + picture.height + under + tall.reduce((a, b) => a + b + 14 * k, 0), o.background);
  const color = ink(s.theme.tones.ink);
  if (head) out.words(head, 12 * k, 21 * k, color);
  text.forEach((l, i) => out.words(l, 12 * k, ((head ? 42 : 22) + i * 20) * k, soft(s.theme.dark)));
  out.blit(picture, 0, top);
  if (legend) out.blit(legend, Math.round(12 * k), Math.round(top + picture.height + 4 * k));
  let y = top + picture.height + under + 6 * k;
  views.forEach((v, i) => {
    out.blit(v, Math.round((gap + (i % cols) * (wide + gap)) * k), Math.round(y));
    if (i % cols === cols - 1) y += tall[Math.floor(i / cols)] + 14 * k;
  });
  return { picture: out, words, trouble: trouble(words, picture.width, picture.height, s.pose.width < framesOf(s.block, s.snap.explode > 0.5, s.snap.params, s.small)[s.snap.mode].width * 0.95) };
}
/** Puts pictures of the same width in rows, with a line between them. */
export function contactSheet(all: readonly Canvas[], background: string, dark: boolean): Canvas {
  const cols = all.length <= 1 ? 1 : all.length <= 4 ? 2 : 3;
  const gap = 24;
  const w = Math.max(...all.map((c) => c.width));
  const rows = Array.from({ length: Math.ceil(all.length / cols) }, (_, r) => all.slice(r * cols, (r + 1) * cols));
  const out = new Canvas(cols * w + (cols + 1) * gap, rows.reduce((h, r) => h + Math.max(...r.map((c) => c.height)) + gap, gap), background);
  let y = gap;
  rows.forEach((r, i) => {
    if (i) out.stroke([[gap, y - gap / 2], [out.width - gap, y - gap / 2]], 1, faint(dark));
    r.forEach((c, k) => out.blit(c, gap + k * (w + gap), y));
    y += Math.max(...r.map((c) => c.height)) + gap;
  });
  return out;
}
