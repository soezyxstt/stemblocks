/**
 * A picture of a block at a moment, at a story beat, or of several moments on one sheet, as a PNG.
 * The command line and the MCP server both ask here, so they show the same thing. For Node only.
 */
import { deflateSync } from "node:zlib";
import type { Canvas } from "./canvas.ts";
import { dark, light } from "./look.ts";
import { contactSheet, pageView } from "./preview.ts";
import { marksOf } from "./raster.ts";
import { parseCite, UNFOCUSED, type Stem } from "./stem.ts";
import { pick, withUnit } from "./text.ts";
import type { Face, Mode } from "./types.ts";

export type Aim = {
  /** A cited moment, as in "stem:id?t=2.4&k=300" */ at?: string;
  /** What this story beat shows at its end */ beat?: string;
  t?: number; set?: Record<string, number>; /** Another setting beside it, as a reader pins one */ pin?: Record<string, number>; view?: Mode; /** Straight from one side */ from?: Face; explode?: number; dark?: boolean; /** As on a phone, with the words as large as there */ phone?: boolean;
};
export type Shot = Aim & { /** Every beat on one sheet */ beats?: boolean; /** Several moments on one sheet */ times?: readonly number[]; marks?: boolean; plain?: boolean; width?: number; /** The most pixels of one picture */ limit?: number };
export type Picture = { width: number; height: number; data: Uint8Array };
export type Drawn = {
  picture: Picture; /** Pictures on the sheet */ count: number;
  /** The numbers on the parts */ marks: { n: number; node: string; type: string; about: string }[];
  /** Words that cover each other or leave the picture */ trouble: string[];
};

/** Brings the block to its beat. A beat that asks first is shown after the answer, unless `waiting`. */
function toBeat(s: Stem, id: string, waiting = false): void {
  const b = s.beats.find((x) => x.id === id);
  if (!b) throw new Error(s.beats.length ? `Beats: ${s.beats.map((x) => x.id).join(", ")}` : "This block has no story");
  s.goto(b.id);
  if (s.asking && waiting) return;
  if (s.asking) s.answer("skipped");
  s.seek(b.until ?? b.at ?? 0);
}
/** What was asked for goes on top of what a beat shows. */
function own(s: Stem, o: Aim): void {
  if (o.pin) s.pin(o.pin);
  if (o.set) s.set(o.set);
  if (o.view) s.look(o.view);
  if (o.from) s.from(o.from);
  if (o.explode) s.explode(o.explode);
}
/** Brings the block to the moment that is asked for. The block must be calm, so nothing glides. */
export function aim(s: Stem, o: Aim): void {
  if (o.phone) s.fit(360);
  const { doc } = s.block;
  if (o.at) {
    const c = parseCite(o.at);
    if (!c || !s.go({ ...c, id: s.id })) throw new Error(`"${o.at}" is not an address of this block`);
  }
  const unknown = Object.keys({ ...o.set, ...o.pin }).filter((n) => !doc.params?.[n]);
  if (unknown.length) throw new Error(`No parameter ${unknown.join(", ")}. There is ${Object.keys(doc.params ?? {}).join(", ")}`);
  if (o.beat) toBeat(s, o.beat);
  own(s, o);
  if (o.t !== undefined) s.seek(o.t);
  s.theme = o.dark ? dark : light;
}
/** Parts out of the focus of a beat fade. */
export const fadeOf = (s: Stem) => (id: string): number => {
  const on = s.snap.focus;
  return !on.length || s.block.scene.byId.get(id)!.chain.some((c) => on.includes(c.id)) ? 1 : UNFOCUSED;
};
export const widthOf = (o: Shot): number => Math.round(Math.min(2400, Math.max(200, o.width || (o.beats || o.times ? 600 : 900))));

/** Draws what `aim` has brought the block to. */
export function draw(s: Stem, o: Shot): Drawn {
  const { doc, flat } = s.block;
  const width = widthOf(o);
  // A document can ask for a very tall picture
  if (!((width * width) / s.aspect <= (o.limit ?? 12e6))) throw new Error(`A picture of ${width} by ${Math.round(width / s.aspect)} pixels is too large. Check view.aspect, or ask for a smaller width`);
  const look = { width, background: o.dark ? "#15191a" : "#ffffff", fade: fadeOf(s) };
  const trouble: string[] = [];
  const clock = () => (doc.time ? `t = ${withUnit(String(+s.t.toPrecision(4)), doc.time.unit ?? "s")}` : "");
  if (!o.beats && !o.times) {
    s.sim.at(s.t);
    const marks = o.marks ? marksOf(s.items()) : undefined;
    const plain = o.plain || o.marks;
    const page = pageView(s, { ...look, plain, marks }, plain ? "" : [pick(s.beats.find((b) => b.id === s.snap.beat)?.title, s.locale), clock()].filter(Boolean).join(", "));
    return { picture: page.picture, count: 1, trouble: page.trouble, marks: (marks ?? []).map((m) => ({ n: m.n, node: m.node, type: flat.nodes[m.node].type, about: pick(flat.nodes[m.node].about, "en") })) };
  }
  const pages: Canvas[] = [];
  const add = (title: string, where: string) => {
    const page = pageView(s, { ...look, plain: o.plain }, title);
    trouble.push(...page.trouble.map((q) => `${where}: ${q}`));
    pages.push(page.picture);
  };
  if (o.beats) {
    if (!s.beats.length) throw new Error("This block has no story");
    for (const [i, b] of s.beats.entries()) {
      // A beat that asks first is shown twice: while the question waits, and after the answer
      if (b.ask) {
        toBeat(s, b.id, true);
        own(s, o);
        // The title would give the answer away, so the page keeps it back too
        add(`${i + 1}. The question`, `${b.id}, question`);
      }
      toBeat(s, b.id);
      own(s, o);
      add([`${i + 1}. ${pick(b.title, s.locale)}`, clock()].filter(Boolean).join(", "), b.id);
    }
  } else for (const t of o.times!) {
    s.seek(t);
    add(clock(), `t=${t}`);
  }
  return { picture: contactSheet(pages, look.background, !!o.dark), count: pages.length, marks: [], trouble };
}

/** The smallest PNG writer: one filter, one stream. */
export function png(p: Picture): Buffer {
  const table = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  const chunk = (type: string, d: Uint8Array) => {
    const b = Buffer.concat([Buffer.from(type), d]);
    let c = ~0;
    for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8);
    const out = Buffer.alloc(b.length + 8);
    out.writeUInt32BE(d.length);
    b.copy(out, 4);
    out.writeUInt32BE(~c >>> 0, b.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(p.width);
  head.writeUInt32BE(p.height, 4);
  head.set([8, 6, 0, 0, 0], 8);
  const row = p.width * 4;
  const raw = Buffer.alloc(p.height * (row + 1));
  for (let y = 0; y < p.height; y++) raw.set(p.data.subarray(y * row, (y + 1) * row), y * (row + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
