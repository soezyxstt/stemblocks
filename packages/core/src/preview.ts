/**
 * What a reader sees, without a browser: the scene with its words, the plots with their markers below
 * it, and several moments on one sheet. It also tells which words cannot be read.
 */
import { inLocale, infoOf } from "./block.ts";
import { Canvas, ink, line, paragraph, typeset, type Ink, type P2, type Said } from "./canvas.ts";
import { project } from "./camera.ts";
import { framesOf } from "./frame.ts";
import { markerOf, samplePlot, ticks, ticksAcross, type CPlot } from "./plot.ts";
import { toPixels, type Mark } from "./raster.ts";
import type { LabelItem } from "./scene.ts";
import type { Stem } from "./stem.ts";
import { fmt, pick, unitText, withUnit } from "./text.ts";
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
const toned = (s: Stem, tone: string): Ink => {
  const [a, b] = [ink(s.theme.tones[tone as LabelItem["tone"]]), ink(s.theme.tones.ink)];
  return a.map((v, i) => Math.round(v * 0.78 + b[i] * 0.22)) as Ink;
};

/** The scene at the moment the block is at, with its words. */
export function sceneView(s: Stem, o: Look): { picture: Canvas; words: Placed[] } {
  s.sim.at(s.t);
  const [items, cam, k] = [s.items(), s.camera(), o.width / pageOf(s)];
  const p = toPixels(items, cam, { width: o.width, theme: s.theme, background: o.background, fade: o.fade, marks: o.marks, stroke: k });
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
    picture.words(w, left, base, toned(s, l.tone), { alpha, casing: ink(o.background), edge: 2 * k });
    if (alpha > 0.3) words.push({ node: l.node, s: w.marks.map((g) => g.ch).join(""), box: [left, base - w.up, left + w.w, base + w.down] });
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

const PAD = { l: 44, r: 10, t: 8, b: 24 };
const round = (v: number, all: readonly number[], locale: string) => {
  const step = Math.abs((all[1] ?? 1) - (all[0] ?? 0)) || 1;
  return Math.abs(v) >= 1e5 || (v && Math.abs(v) < 1e-3) ? fmt(v, 2, locale) : v.toLocaleString(locale, { maximumFractionDigits: Math.max(0, Math.min(6, 1 - Math.floor(Math.log10(step)))) }).replace("-", "−");
};
/** One plot, `w` wide on the page and `k` times as large here, the way the page draws it. */
export function plotView(s: Stem, plot: CPlot, w: number, k: number, background: string): Canvas {
  const { sim, theme, locale } = s;
  const scratch = new Float64Array(s.env.length);
  sim.at(s.t);
  const c = samplePlot(plot, sim, scratch);
  sim.at(s.t);
  const now = markerOf(plot, sim, scratch);
  sim.at(s.t);
  const dark = theme.dark;
  const [grey, hair, text] = [soft(dark), faint(dark), ink(theme.tones.ink)];
  const page = ink(background);
  const high = plot.raw.equal ? Math.min(300, (w - PAD.l - PAD.r) * ((c.y[1] - c.y[0]) / (c.x[1] - c.x[0])) + PAD.t + PAD.b) : plot.high;

  // The title, then what each curve is and its value now
  const title = pick(plot.raw.title, locale);
  const name = line(title, 14 * k, true);
  const keys = plot.y.map((y, i) => {
    const label = y.label && (!y.tex || y.named) && !(plot.y.length === 1 && pick(y.label, locale) === title) ? pick(y.label, locale) : "";
    const tex = y.tex || !y.label ? (y.tex ?? infoOf(s.block.doc, y.src)?.tex ?? `\\text{${y.src}}`) : "";
    const top = Math.max(Math.abs(c.y[0]), Math.abs(c.y[1]));
    const words = typeset([{ t: "text", s: label ? `${label} ` : "" }, ...(tex ? [{ t: "tex", s: tex } as const, { t: "text", s: " " } as const] : [])], said(s), { size: 14 * k });
    return { y, words, value: line(now && y.mark ? withUnit(fmt(now.y[i], plot.whole && !y.unit && Number.isInteger(now.y[i]) ? 1 : 3, locale, top), y.unit) : "", 14 * k, true) };
  });
  const rows: { x: number; row: number }[] = [];
  let [x, row] = [title ? name.w + 20 * k : 0, 0];
  for (const q of keys) {
    const wide = 20 * k + q.words.w + q.value.w;
    if (x > 0 && x + wide > w * k) [x, row] = [0, row + 1];
    rows.push({ x, row });
    x += wide + 16 * k;
  }
  const head = (row + 1) * 21 + 5;
  const cv = new Canvas(w * k, (head + high + 18) * k, background);
  if (title) cv.words(name, 0, 15 * k, text);
  keys.forEach((q, i) => {
    const [x, y] = [rows[i].x, (15 + rows[i].row * 21) * k];
    cv.stroke([[x, y - 5 * k], [x + 14 * k, y - 5 * k]], 2.5 * k, ink(theme.tones[q.y.tone]), 1, q.y.dash ? [4 * k, 3 * k] : undefined);
    cv.words(q.words, x + 20 * k, y, text);
    cv.words(q.value, x + 20 * k + q.words.w, y, text);
  });

  const X = (v: number) => (PAD.l + ((v - c.x[0]) / (c.x[1] - c.x[0])) * (w - PAD.l - PAD.r)) * k;
  const Y = (v: number) => (head + high - PAD.b - ((v - c.y[0]) / (c.y[1] - c.y[0])) * (high - PAD.t - PAD.b)) * k;
  const inside = (v: number) => Math.min(Math.max(Y(v), (head + PAD.t - 4) * k), (head + high - PAD.b + 4) * k);
  const [xt, yt] = [ticksAcross(c.x[0], c.x[1], w), ticks(c.y[0], c.y[1], 3)];
  for (const v of yt) {
    cv.stroke([[PAD.l * k, Y(v)], [(w - PAD.r) * k, Y(v)]], k, v === 0 && c.y[0] < 0 && c.y[1] > 0 ? grey : hair);
    const n = line(round(v, yt, locale), 12.5 * k);
    cv.words(n, (PAD.l - 7) * k - n.w, Y(v) + 4.3 * k, grey);
  }
  for (const v of xt) {
    const n = line(round(v, xt, locale), 12.5 * k);
    cv.words(n, X(v) > (w - PAD.r - 12) * k ? X(v) - n.w : X(v) - n.w / 2, (head + high - 7) * k, grey);
  }
  const time = plot.kind === "time";
  plot.y.forEach((y, i) => {
    const tone = ink(theme.tones[y.tone]);
    // A value that does not exist leaves a gap
    const runs: P2[][] = [[]];
    c.ys[i].forEach((v, n) => {
      if (Number.isFinite(v) && Number.isFinite(c.xss[i][n])) runs.at(-1)!.push([X(c.xss[i][n]), inside(v)]);
      else if (runs.at(-1)!.length) runs.push([]);
    });
    const dash = y.dash ? ([5 * k, 5 * k] as const) : undefined;
    for (const run of runs.filter((r) => r.length > 1)) {
      const past = time ? before(run, now ? X(now.x) : 0) : run;
      if (y.inside && run.length > 2) cv.fill([run], tone, 0.12);
      if (y.fill && past.length > 1) cv.fill([[...past, [past.at(-1)![0], inside(Math.max(0, c.y[0]))], [past[0][0], inside(Math.max(0, c.y[0]))]]], tone, 0.12);
      if (time) cv.stroke(run, 2 * k, tone, 0.25, dash);
      if (past.length > 1) cv.stroke(past, 2 * k, tone, 1, dash);
    }
    if (plot.whole && !y.dash && c.xs.length <= 60) c.xs.forEach((v, n) => Number.isFinite(c.ys[i][n]) && cv.circle(X(v), inside(c.ys[i][n]), 2.2 * k, tone));
  });
  for (const q of c.points) {
    if (!Number.isFinite(q.x + q.y)) continue;
    const [x, y] = [X(q.x), inside(q.y)];
    cv.circle(x, y, 4 * k, page);
    cv.circle(x, y, 2.8 * k, text);
    const n = line(pick(q.label, locale), 13 * k, true);
    const [dx, dy] = { left: [-8 * k - n.w, 4.5 * k], right: [8 * k, 4.5 * k], top: [-n.w / 2, -8 * k], bottom: [-n.w / 2, 17 * k] }[q.side];
    cv.words(n, x + dx, y + dy, text);
  }
  if (now && now.xs.some(Number.isFinite)) {
    if (Number.isFinite(now.x) && !plot.y.some((y) => y.x)) cv.stroke([[X(now.x), (head + PAD.t) * k], [X(now.x), (head + high - PAD.b) * k]], k, text, 0.45);
    now.y.forEach((v, i) => {
      if (!Number.isFinite(v)) return;
      cv.circle(X(now.xs[i]), inside(v), (plot.y[i].x ? 7 : 5) * k, page);
      cv.circle(X(now.xs[i]), inside(v), (plot.y[i].x ? 5.4 : 3.4) * k, ink(theme.tones[plot.y[i].tone]));
    });
  }
  const own = infoOf(s.block.doc, plot.raw.x === undefined ? plot.name : String(plot.raw.x));
  const below = `${pick(plot.raw.xLabel, locale) || pick(own?.label, locale)}${plot.xUnit && plot.xUnit !== "1" ? ` (${unitText(plot.xUnit)})` : ""}`;
  const n = line(below, 13 * k);
  cv.words(n, w * k - n.w, (head + high + 12) * k, grey);
  return cv;
}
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
  if (!all.length) return null;
  const items = all.map((r) => ({
    r, name: typeset([{ t: "text", s: `${pick(r.label, s.locale)} ` }, ...(r.tex ? [{ t: "tex", s: r.tex } as const] : [])], said(s), { size: 13.5 * k }),
    value: line(withUnit(fmt(r.value, r.digits, s.locale), r.unit), 13.5 * k, true),
  }));
  const gap = 22 * k;
  const need = Math.max(...items.map((q) => 26 * k + q.name.w + 10 * k + q.value.w));
  const cols = Math.max(1, Math.min(3, items.length, Math.floor((w + gap) / (need + gap))));
  const wide = (w - gap * (cols - 1)) / cols;
  const cv = new Canvas(w, Math.ceil(items.length / cols) * 23 * k + 6 * k, background);
  items.forEach((q, i) => {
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
  const parts = asked ? [asked.question, ...asked.options.map((q) => q.text)] : beat ? [beat.words] : [];
  const text = parts.flatMap((q, i) => paragraph([...(asked && i ? [{ t: "text", s: `${String.fromCharCode(64 + i)}. ` } as const] : []), ...inLocale(q, s.locale)], said(s), { size: 14 * k }, o.width - 24 * k));
  // What stands beside the scene in this beat, in a line of words
  if (beat && !asked && !o.plain) {
    const { doc, readouts } = s.block;
    const more = [
      ...readouts.filter((r) => beat.show.readouts.includes(r.id)).map((r) => `${pick(r.label, s.locale) || r.id} ${withUnit(fmt(r.f(s.env), r.digits, s.locale), r.unit)}`),
      ...beat.show.params.map((n) => `the control of ${pick(doc.params![n].label, s.locale) || n}`),
      ...beat.show.equations.map((n) => `the equation ${n}`),
    ];
    if (more.length) text.push(...paragraph([{ t: "text", s: `Beside it: ${more.join(", ")}` }], said(s), { size: 14 * k }, o.width - 24 * k));
  }
  const gap = 24;
  // Two beside each other, as on a page this wide
  // A beat shows only what it names, and nothing while its question waits, as on the page
  const plots = asked ? [] : beat ? s.block.plots.filter((p) => beat.show.plots.includes(p.id)) : s.block.plots;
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
