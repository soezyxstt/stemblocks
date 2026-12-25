/**
 * A sheet of pixels with lines, areas and words on it. The scene is painted by raster.ts; this adds
 * what a page shows around it, so an agent sees the names and the plots where a reader sees them.
 */
import type { Env } from "./expr.ts";
import { BOLD, REGULAR } from "./glyphs.ts";
import { hex } from "./look.ts";
import { drawn, parseTex, partText, pieces, ROOMY, texNow, type Part, type Tex } from "./text.ts";

export type P2 = [number, number];
/** 0 to 255 */
export type Ink = [number, number, number];
export const ink = (c: string | readonly number[]): Ink => {
  const s = typeof c === "string" ? c : hex(c);
  return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as Ink;
};
export type Pixels = { width: number; height: number; data: Uint8Array };

/** Lines across each row of pixels. The share of a pixel along a line is exact. */
const ROWS = 5;

export class Canvas implements Pixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
  constructor(width: number, height: number, background: string) {
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.data = new Uint8Array(this.width * this.height * 4);
    const c = ink(background);
    for (let i = 0; i < this.data.length; i += 4) this.data.set([c[0], c[1], c[2], 255], i);
  }
  /** Puts another picture on this one, with its corner at x and y. */
  blit(p: Pixels, x: number, y: number): void {
    const n = Math.min(p.width, this.width - x);
    for (let j = 0; j < p.height && y + j < this.height; j++) this.data.set(p.data.subarray(j * p.width * 4, (j * p.width + n) * 4), ((y + j) * this.width + x) * 4);
  }
  /** Fills outlines. Where they lie over each other in the same direction, the colour is put on once. */
  fill(loops: readonly (readonly P2[])[], c: Ink, alpha = 1): void {
    const { width: W, height: H, data } = this;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const l of loops) for (const [x, y] of l) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    if (!(x1 > x0) || !(alpha > 0)) return;
    const [left, right] = [Math.max(0, Math.floor(x0)), Math.min(W, Math.ceil(x1) + 1)];
    if (left >= right) return;
    const cover = new Float32Array(right - left);
    for (let j = Math.max(0, Math.floor(y0)); j < Math.min(H, Math.ceil(y1)); j++) {
      cover.fill(0);
      for (let r = 0; r < ROWS; r++) {
        const y = j + (r + 0.5) / ROWS;
        const cuts: [number, number][] = [];
        for (const l of loops) for (let k = 0; k < l.length; k++) {
          const [a, b] = [l[k], l[k + 1 === l.length ? 0 : k + 1]];
          if (a[1] <= y !== b[1] <= y) cuts.push([a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]), a[1] < b[1] ? 1 : -1]);
        }
        cuts.sort((a, b) => a[0] - b[0]);
        for (let k = 0, wind = 0; k + 1 < cuts.length; k++) {
          wind += cuts[k][1];
          if (!wind) continue;
          const [a, b] = [Math.max(left, cuts[k][0]), Math.min(right, cuts[k + 1][0])];
          for (let i = Math.floor(a); i < b; i++) cover[i - left] += (Math.min(b, i + 1) - Math.max(a, i)) / ROWS;
        }
      }
      for (let i = left; i < right; i++) {
        const a = Math.min(1, cover[i - left]) * alpha;
        if (a <= 0) continue;
        const o = (j * W + i) * 4;
        for (let q = 0; q < 3; q++) data[o + q] = Math.round(data[o + q] + (c[q] - data[o + q]) * a);
      }
    }
  }
  stroke(p: readonly P2[], width: number, c: Ink, alpha = 1, dash?: readonly [number, number]): void {
    for (const l of dash ? dashes(p, dash) : [p]) this.fill(outline(l, width / 2, false), c, alpha);
  }
  circle(x: number, y: number, r: number, c: Ink, alpha = 1): void {
    this.fill([ring(x, y, r)], c, alpha);
  }
  /** Writes words with their baseline at y. `casing` is the colour of the crisp edge that names in a scene have. */
  words(w: Words, x: number, y: number, c: Ink, o: { alpha?: number; casing?: Ink; edge?: number } = {}): void {
    const loops = w.marks.flatMap((g) => outlineOf(g, x, y));
    const bars = w.bars.map((b): P2[] => [[x + b[0], y + b[1]], [x + b[2], y + b[1]], [x + b[2], y + b[3]], [x + b[0], y + b[3]]]);
    if (o.casing) this.fill([...loops, ...bars].flatMap((l) => outline(l, o.edge ?? 2, true)), o.casing, o.alpha);
    // One at a time: a letter may lean over its neighbour
    for (const g of w.marks) this.fill(outlineOf(g, x, y), c, o.alpha);
    this.fill(bars, c, o.alpha);
  }
}
const ring = (x: number, y: number, r: number): P2[] => {
  const n = Math.max(8, Math.min(40, Math.ceil(r * 3)));
  return Array.from({ length: n }, (_, k): P2 => [x + Math.cos((k / n) * Math.PI * 2) * r, y + Math.sin((k / n) * Math.PI * 2) * r]);
};
/** A line as areas that all go round the same way. */
function outline(p: readonly P2[], r: number, closed: boolean): P2[][] {
  const out: P2[][] = [];
  for (let k = 0; k < p.length; k++) {
    if (r > 0.8) out.push(ring(...p[k], r));
    const [a, b] = [p[k], p[k + 1] ?? (closed ? p[0] : p[k])];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    const [nx, ny] = [(-dy / l) * r, (dx / l) * r];
    out.push([[a[0] - nx, a[1] - ny], [b[0] - nx, b[1] - ny], [b[0] + nx, b[1] + ny], [a[0] + nx, a[1] + ny]]);
  }
  return out;
}
function dashes(p: readonly P2[], [on, off]: readonly [number, number]): P2[][] {
  const out: P2[][] = [];
  let [left, open] = [on, true];
  let now: P2[] = p.length ? [p[0]] : [];
  for (let k = 0; k + 1 < p.length; k++) {
    let a = p[k];
    const b = p[k + 1];
    for (let d = Math.hypot(b[0] - a[0], b[1] - a[1]); d > 0;) {
      const s = Math.min(d, left);
      a = [a[0] + ((b[0] - a[0]) * s) / d, a[1] + ((b[1] - a[1]) * s) / d];
      if (open) now.push(a);
      d -= s;
      left -= s;
      if (left > 1e-9) break;
      if (open) out.push(now);
      open = !open;
      left = open ? on : off;
      now = [a];
    }
  }
  if (open && now.length > 1) out.push(now);
  return out;
}

// ------------------------------------------------------------------ letters

type Letter = { ch: string; x: number; y: number; size: number; bold: boolean; lean: boolean };
/** Words with a place for every letter, from the start of the baseline. y goes down. */
export type Words = { w: number; up: number; down: number; marks: Letter[]; /** Lines of fractions and roots: x0, y0, x1, y1 */ bars: [number, number, number, number][] };
type Style = { size: number; bold?: boolean };

const shapes = [new Map<string, { w: number; loops: P2[][] }>(), new Map<string, { w: number; loops: P2[][] }>()];
/** The outline of a letter on an em of 1, y up. An unknown one becomes the letter it is based on, or a box. */
function letter(ch: string, bold: boolean): { w: number; loops: P2[][] } {
  const known = shapes[+bold];
  let g = known.get(ch);
  if (g) return g;
  const set = bold ? BOLD : REGULAR;
  const src = set[ch === "\u202f" || ch === "\u00a0" ? " " : ch] ?? set[ch.normalize("NFD")[0]] ?? "600|60 0,60 700,540 700,540 0;110 50,490 50,490 650,110 650";
  const [w, d] = src.split("|");
  const loops = d.split(";").filter(Boolean).map((l) => {
    const p = l.split(",").map((q) => {
      const [x, y] = q.replace("~", "").split(" ").map(Number);
      return { x: x / 1000, y: y / 1000, on: q[0] !== "~" };
    });
    // Between two control points lies a point of the curve
    const all = p.flatMap((q, k) => {
      const b = p[(k + 1) % p.length];
      return q.on || b.on ? [q] : [q, { x: (q.x + b.x) / 2, y: (q.y + b.y) / 2, on: true }];
    });
    const first = all.findIndex((q) => q.on);
    const out: P2[] = [];
    for (let k = 0; k < all.length; k++) {
      const [a, q, b] = [0, 1, 2].map((i) => all[(first + k + i) % all.length]);
      if (!a.on) continue;
      out.push([a.x, a.y]);
      if (!q.on) for (const s of [0.25, 0.5, 0.75]) out.push([(1 - s) ** 2 * a.x + 2 * s * (1 - s) * q.x + s * s * b.x, (1 - s) ** 2 * a.y + 2 * s * (1 - s) * q.y + s * s * b.y]);
    }
    return out;
  });
  known.set(ch, (g = { w: (ch === "\u202f" ? 0.55 : 1) * (+w / 1000), loops }));
  return g;
}
const outlineOf = (g: Letter, x: number, y: number): P2[][] =>
  letter(g.ch, g.bold).loops.map((l) => l.map(([a, b]): P2 => [x + g.x + (a + (g.lean ? b * 0.2 : 0)) * g.size, y + g.y - b * g.size]));

function text(s: string, { size, bold = false }: Style, lean = false): Words {
  const marks: Letter[] = [];
  let w = 0;
  for (const ch of s) {
    // A combining mark sits on the letter before it
    if (/\p{M}/u.test(ch)) continue;
    marks.push({ ch, x: w, y: 0, size, bold, lean });
    w += letter(ch, bold).w * size;
  }
  return { w, up: size * 0.76, down: size * 0.2, marks, bars: [] };
}
const moved = (a: Words, x: number, y: number): Words => ({ w: a.w, up: a.up - y, down: a.down + y, marks: a.marks.map((g) => ({ ...g, x: g.x + x, y: g.y + y })), bars: a.bars.map((b) => [b[0] + x, b[1] + y, b[2] + x, b[3] + y]) });
function join(parts: readonly Words[]): Words {
  const out: Words = { w: 0, up: 0, down: 0, marks: [], bars: [] };
  for (const p of parts) {
    const q = moved(p, out.w, 0);
    out.marks.push(...q.marks);
    out.bars.push(...q.bars);
    out.w += p.w;
    out.up = Math.max(out.up, p.up);
    out.down = Math.max(out.down, p.down);
  }
  return out;
}
function maths(x: Tex, st: Style): Words {
  const { size } = st;
  switch (x.t) {
    case "i": return text(x.v, st, true);
    case "n": case "w": return text(x.v, st);
    case "o": return text(/^[=<>≈≤≥≠+−±×→⇒∝≡]$/.test(x.v) || ROOMY.includes(x.v) ? ` ${drawn(x.v)} ` : x.v, st);
    case "gap": return { w: x.w * size, up: 0, down: 0, marks: [], bars: [] };
    case "row": return join(x.c.map((c) => maths(c, st)));
    case "sym": case "term": return maths(x.a, st);
    case "over": {
      const a = maths(x.a, st);
      const v = { "˙": ".", "¨": "..", "→": "→", "^": "^", "¯": "–", "~": "~" }[x.v] ?? x.v;
      const mark = text(v, { ...st, size: size * (v === "→" ? 0.6 : 0.9) });
      const top = v[0] === "." ? -a.up : v === "→" ? -a.up * 0.78 : v === "–" ? -a.up * 0.6 : -a.up * 0.4;
      return { ...a, up: a.up * 1.2, marks: [...a.marks, ...moved(mark, (a.w - mark.w) / 2, top).marks] };
    }
    case "root": {
      const [sign, a] = [text("√", st), maths(x.a, st)];
      const all = join([sign, a]);
      all.bars.push([sign.w * 0.9, -all.up - size * 0.12, all.w, -all.up - size * 0.05]);
      return { ...all, up: all.up + size * 0.15 };
    }
    case "frac": {
      const [a, b] = [maths(x.a, { ...st, size: size * 0.82 }), maths(x.b, { ...st, size: size * 0.82 })];
      const w = Math.max(a.w, b.w) + size * 0.2;
      const mid = -size * 0.3;
      const [p, q] = [moved(a, (w - a.w) / 2, mid - a.down - size * 0.08), moved(b, (w - b.w) / 2, mid + b.up + size * 0.1)];
      return { w, up: p.up, down: q.down, marks: [...p.marks, ...q.marks], bars: [...p.bars, ...q.bars, [0, mid - size * 0.03, w, mid + size * 0.04]] };
    }
    case "script": {
      const a = maths(x.a, st);
      const small = { ...st, size: size * 0.7 };
      const [lo, hi] = [x.sub && moved(maths(x.sub, small), a.w, size * 0.2), x.sup && moved(maths(x.sup, small), a.w, -size * 0.36)];
      return {
        w: a.w + Math.max(lo?.w ?? 0, hi?.w ?? 0) + size * 0.04, up: Math.max(a.up, hi?.up ?? 0), down: Math.max(a.down, lo?.down ?? 0),
        marks: [a, lo, hi].flatMap((q) => q?.marks ?? []), bars: [a, lo, hi].flatMap((q) => q?.bars ?? []),
      };
    }
  }
}

/** As in the stylesheet: a formula is a little larger, and never bold */
const formula = (st: Style): Style => ({ size: st.size * 1.05 });
export type Said = { env: Env; locale: string; tex?: (name: string) => string | undefined };
/** One line of words, values and maths. */
export const typeset = (parts: readonly Part[], o: Said, st: Style): Words =>
  join(parts.map((p) => (p.t === "tex" ? maths(parseTex(texNow(p, o.env, o.locale), o.tex), formula(st)) : text(partText(p, o.env, o.locale), st))));
export const line = (s: string, size: number, bold = false): Words => text(s, { size, bold });
/** Several lines, none wider than `width`. What has no space between goes to the next line as one; only maths that is longer than a line breaks, before a sign. */
export function paragraph(parts: readonly Part[], o: Said, st: Style, width: number): Words[] {
  const out: Words[][] = [[]];
  let w = 0;
  const space = text(" ", st);
  const put = (q: readonly Words[]) => {
    out.at(-1)!.push(...q);
    w += q.reduce((s, x) => s + x.w, 0);
  };
  /** One word with what is glued to it: runs between which a break is allowed */
  let word: Words[][] = [];
  const flush = () => {
    if (!word.length) return;
    const long = word.flat().reduce((s, x) => s + x.w, 0);
    if (w > 0) {
      if (w + space.w + long > width) {
        out.push([]);
        w = 0;
      } else put([space]);
    }
    if (long <= width) put(word.flat());
    else for (const run of word) {
      if (w > 0 && w + run.reduce((s, x) => s + x.w, 0) > width) {
        out.push([]);
        w = 0;
      }
      put(run);
    }
    word = [];
  };
  const glue = (q: Words) => void (word.length ? word.at(-1)!.push(q) : word.push([q]));
  for (const p of parts) {
    if (p.t === "tex") {
      pieces(parseTex(texNow(p, o.env, o.locale), o.tex)).forEach((x, i) => {
        const q = maths(x, formula(st));
        if (i) word.push([q]);
        else glue(q);
      });
      continue;
    }
    const s = p.t === "value" ? partText(p, o.env, o.locale).replace(/ /g, "\u00a0") : partText(p, o.env, o.locale);
    s.split(/( +)/).forEach((q) => {
      if (/^ +$/.test(q)) flush();
      else if (q) glue(text(q, st));
    });
  }
  flush();
  return out.map(join);
}
