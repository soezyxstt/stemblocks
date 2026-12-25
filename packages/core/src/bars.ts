/** Bars that stand in the scene itself: a value each, on one base line, with an earlier value behind them. */
import { metal, num, piece, trace } from "./brush.ts";
import type { Env, Fn } from "./expr.ts";
import { expr, list, one, PAINT, req, side, text, vec, type Field } from "./form.ts";
import * as G from "./geo.ts";
import { colorAt, finishOf, materials, painted, type MapName, type MaterialName, type RGB, type Tone } from "./look.ts";
import { clamp, type V3 } from "./math.ts";
import type { Text } from "./types.ts";
import type { CNode, Draw, End, Maker, NodeType, Row, Words } from "./vocab.ts";

const MOST = 64;
const RGB_NOW: RGB = [0, 0, 0];

const across = (n: CNode) => n.raw.dir === "right";
const listed = (n: CNode) => (Array.isArray(n.raw.values) ? n.raw.values.length : undefined);
const countOf = (n: CNode, e: Env) => listed(n) ?? clamp(Math.round(num(n.p.count, e, 0)), 0, MOST);
/** A list has a formula for each bar, and one formula serves them all with `i`. */
function valueOf(n: CNode, f: Fn[] | Fn | undefined, i: number, e: Env): number {
  e[n.scope.slots.get("i")!] = i;
  return (typeof f === "function" ? f : f?.[i])?.(e) ?? NaN;
}
/** The room of all bars, along the base line and away from it. */
const roomOf = (n: CNode, e: Env): [number, number] => {
  const s = n.p.size as Fn[] | undefined;
  return [Math.max(0.05, num(s?.[0], e, 3)), Math.max(0.05, num(s?.[1], e, 2))];
};
/** From along the base line and away from it to the plane. The first bar of a lying row is on top. */
const turned = (n: CNode, along: number, away: number): [number, number] => (across(n) ? [away, -along] : [along, away]);

export function barsPorts(n: CNode): readonly string[] {
  const count = listed(n) ?? (typeof n.raw.count === "number" ? Math.min(MOST, n.raw.count) : 12);
  return ["base", ...Array.from({ length: count }, (_, k) => `bar${k + 1}`)];
}
export function barsPlace(n: CNode, port: string | undefined, e: Env): End | null {
  if (port === undefined || port === "base") return { at: [0, 0, 0] };
  const k = Number(/^bar(\d+)$/.exec(port)?.[1]) - 1;
  const count = countOf(n, e);
  if (!(k >= 0 && k < count)) return null;
  const [wide, high] = roomOf(n, e);
  const v = valueOf(n, n.p.values, k, e) || 0;
  const [x, y] = turned(n, ((k + 0.5) / count - 0.5) * wide, (v / num(n.p.max, e, 1)) * high);
  const [a, b] = turned(n, 0, v < 0 ? -1 : 1);
  return { at: [x, y, 0], out: [a, b, 0] };
}

export function compileBars(n: CNode, c: Maker): void {
  for (const k of ["labels", "reads"] as const) if (n.raw[k]) n.p[k] = (n.raw[k] as Text[]).map((t, i) => c.say(t, `${c.path}.${k}.${i}`));
  if (!Array.isArray(n.raw.values) && n.raw.count === undefined) c.err(`${c.path}.count`, "One formula for all bars needs `count`", 'Add "count", or give `values` as a list with a formula for each bar');
}

export function drawBars(n: CNode, kit: Draw): void {
  const { e, theme, alpha } = kit;
  if (alpha < 0.004) return;
  const count = countOf(n, e);
  if (!count) return;
  const [wide, high] = roomOf(n, e);
  const scale = high / (num(n.p.max, e, 1) || 1);
  const step = wide / count;
  const w = step * (1 - clamp(num(n.p.gap, e, 0.3), 0, 0.95));
  const deep = Math.max(0.005, num(n.p.depth, e, Math.min(0.3, w * 0.5)));
  const front = deep / 2 + 0.02;
  const lies = across(n);
  const i = n.scope.slots.get("i")!;

  const mat = n.raw.material as MaterialName | undefined;
  const look = finishOf(n.raw.finish) ?? (mat ? materials[mat] : painted);
  const span = n.p.range as Fn[] | undefined;
  const [lo, hi] = [num(span?.[0], e, 0), num(span?.[1], e, 1)];
  const [labels, reads] = [n.p.labels as Words[] | undefined, n.p.reads as Words[] | undefined];

  for (let k = 0; k < count; k++) {
    const v = valueOf(n, n.p.values, k, e);
    if (!Number.isFinite(v)) continue;
    const tone: Tone | undefined = n.tone ? n.tone(e) : (n.raw.tone as Tone | undefined);
    const color: RGB = n.p.color ? colorAt((n.raw.map as MapName | undefined) ?? "thermal", ((n.p.color as Fn)(e) - lo) / (hi - lo || 1), RGB_NOW) : mat && !tone ? metal(kit, mat) : theme.tones[tone ?? "ink"];
    const at = ((k + 0.5) / count - 0.5) * wide;
    const tall = v * scale;
    // A value of nothing still leaves a thin mark on the base line
    const seen = Math.max(Math.abs(tall), 0.008);
    const [x, y] = turned(n, at, (tall < 0 ? -seen : seen) / 2);
    piece(kit, G.box(), kit.m, x, y, 0, lies ? seen : w, lies ? w : seen, deep, look, color, alpha, 0, Math.min(0.015, seen * 0.2, deep * 0.2));

    // The value before: a pale bar behind, with a line at its end that shows in front of a longer one too
    const old = n.p.ghost ? valueOf(n, n.p.ghost, k, e) * scale : NaN;
    if (Number.isFinite(old) && Math.abs(old) > high * 0.004) {
      const [gx, gy] = turned(n, at, old / 2);
      piece(kit, G.box(), kit.m, gx, gy, -deep * 0.3, lies ? Math.abs(old) : w, lies ? w : Math.abs(old), deep * 0.3, painted, theme.tones.muted, alpha * 0.28);
      trace(kit, [...turned(n, at - w / 2, old), ...turned(n, at + w / 2, old)], front, alpha * 0.8, 1.8, "ink");
    }

    // The name on one side of both, the value on the other
    const [low, top] = [Math.min(0, tall, old || 0), Math.max(0, tall, old || 0)];
    const air = 0.06;
    if (labels?.[k]) kit.say([...turned(n, at, low - air), front] as V3, lies ? "left" : "bottom", labels[k], { key: `:l${k}`, tone: "ink", size: n.raw.labelSize as number | undefined });
    e[i] = k;
    if (reads?.[k]) kit.say([...turned(n, at, top + air), front] as V3, lies ? "right" : "top", reads[k], { key: `:r${k}`, tone: tone ?? "ink", size: n.raw.labelSize as number | undefined });
  }

  // The base: a line when drawn, a thin plate in the round
  const [p, q] = [turned(n, -wide / 2, 0), turned(n, wide / 2, 0)];
  if (kit.flat > 0.5) trace(kit, [...p, ...q], front, alpha, 2);
  else piece(kit, G.box(), kit.m, 0, 0, 0, lies ? 0.02 : wide, lies ? wide : 0.02, deep * 1.25, painted, theme.tones.muted);
  if (!n.label) return;
  // The name of the whole stands above, or below when `side` says so
  if (n.raw.side === "bottom") kit.words(lies ? [high / 2, -wide / 2 - 0.1, 0] : [0, labels ? -0.45 : -0.1, 0], "bottom");
  else kit.words(lies ? [high / 2, wide / 2 + 0.1, 0] : [0, high + (reads ? 0.4 : 0.1), 0], "top");
}

/** The first bars, when the scene does not write their values already. */
export function barsLegend(n: CNode): Row[] {
  const { values, labels, reads, tone } = n.raw as { values?: unknown; labels?: Text[]; reads?: unknown; tone?: string };
  if (reads || !labels || !Array.isArray(values) || values.length > 4) return [];
  return values.flatMap((v, k) => (labels[k] === undefined ? [] : [{ src: [String(v)], or: labels[k], signed: true, tone: n.tone ? undefined : (tone as Tone | undefined) }]));
}

const each = (doc: string, more: Partial<Field> = {}): Field => ({ ...list(expr(), doc, { min: 1, max: MOST }), or: expr(), ...more });
export const bars: NodeType = {
  doc: "A row of bars that stands in the scene: a value each, on one base line, below it when negative. For numbers that belong to a thing in the picture. A curve over time belongs in `plots`. Its place is the middle of the base line. Ports: base, bar1, bar2, ...",
  locals: ["i"],
  sign: "area",
  tone: "ink",
  start: { values: [3, 5, 2], max: 5, size: [1.6, 1.2], labels: ["A", "B", "C"], tone: "accent" },
  words: "chart columns histogram compare energy budget share level",
  fields: {
    values: req(each('One formula for each bar: ["Ek", "Ep"]. Or one formula for all, with i from 0 and `count`: "m[i]"')),
    count: expr("How many bars, when `values` is one formula. Up to 64"),
    max: req(expr("The value that is as high as `size` says. Keep it the same while things change, or the bars cannot be compared")),
    size: vec("[along the base line, height of `max`]. [3, 2] by default"),
    dir: one(["up", "right"], "Way the bars grow. up by default. right gives long names room"),
    labels: list(text(), "Names, one for each bar"),
    reads: list(text(), 'Values at their ends: ["{Ek:2}", "{Ep:2}"]'),
    ghost: each("Values from before or from somewhere else, as pale bars behind with a line at the end"),
    gap: expr("Share of each place that stays empty, 0.3 by default"),
    depth: expr("Thickness in 3D"),
    side: side("bottom puts the label of the whole below, top above"),
    ...PAINT,
  },
};
