/**
 * Writes src/glyphs.ts: the outlines of the characters that a picture on the command line needs.
 * Run it from the repository after a change of the font:
 *   node packages/core/tools/glyphs.mjs <b612 400 .woff> <b612 700 .woff> <DejaVuSans.ttf> <DejaVuSans-Bold.ttf>
 * B612 comes first, as on the site. What it does not have (Greek, small digits, signs) comes from DejaVu.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

const CHARS = [
  ...Array.from({ length: 95 }, (_, k) => String.fromCharCode(32 + k)),
  ..."°²³·×±µßæøåéèêëáàäãâíïóöôõúüçñÆØÅÄÖÜÉ–—‘’“”…′″",
  ..."αβγδεζηθϑικλμνξπρστυφχψωΓΔΘΛΞΠΣΦΨΩℏℓ∞∂∇",
  ..."≈≤≥≠∓→←⇒⇐⇔↔↑↓⇌∝≡∼≃≅¬∧∨∀∃∉⊂⊆∪∩∅∘•⊕⊗∠⌊⌋⌈⌉∴ıȷ∫∑∏√∬∮⊥∥‖∣∗÷≪≫∈⋯⟨⟩−⁰¹⁴⁵⁶⁷⁸⁹⁺⁻ⁿ₀₁₂₃₄₅₆₇₈₉ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ",
];

function font(path) {
  const file = readFileSync(path);
  const v = new DataView(file.buffer, file.byteOffset, file.length);
  const tables = {};
  const woff = v.getUint32(0) === 0x774f4646;
  for (let k = 0; k < v.getUint16(woff ? 12 : 4); k++) {
    const at = woff ? 44 + k * 20 : 12 + k * 16;
    const tag = file.toString("latin1", at, at + 4);
    const [from, size, full] = woff ? [v.getUint32(at + 4), v.getUint32(at + 8), v.getUint32(at + 12)] : [v.getUint32(at + 8), v.getUint32(at + 12), v.getUint32(at + 12)];
    const raw = file.subarray(from, from + size);
    const d = size < full ? inflateSync(raw) : raw;
    tables[tag] = new DataView(d.buffer, d.byteOffset, d.length);
  }
  const { head, hhea, hmtx, loca, glyf, cmap } = tables;
  const em = head.getUint16(18);
  const long = head.getInt16(50);
  const wide = hhea.getUint16(34);
  const place = (g) => (long ? loca.getUint32(g * 4) : loca.getUint16(g * 2) * 2);
  let sub = 0;
  for (let k = 0; k < cmap.getUint16(2); k++) {
    const at = cmap.getUint32(8 + k * 8);
    if (cmap.getUint16(at) === 4) sub = at;
  }
  const glyph = (c) => {
    const n = cmap.getUint16(sub + 6) / 2;
    for (let k = 0; k < n; k++) {
      if (cmap.getUint16(sub + 14 + k * 2) < c) continue;
      const start = cmap.getUint16(sub + 16 + n * 2 + k * 2);
      if (start > c) return 0;
      const delta = cmap.getUint16(sub + 16 + n * 4 + k * 2);
      const spot = sub + 16 + n * 6 + k * 2;
      const off = cmap.getUint16(spot);
      if (!off) return (c + delta) & 65535;
      const g = cmap.getUint16(spot + off + (c - start) * 2);
      return g ? (g + delta) & 65535 : 0;
    }
    return 0;
  };
  const outline = (g) => {
    let at = place(g);
    if (place(g + 1) === at) return [];
    const count = glyf.getInt16(at);
    at += 10;
    if (count < 0) {
      const out = [];
      for (let more = true; more;) {
        const [flags, part] = [glyf.getUint16(at), glyf.getUint16(at + 2)];
        at += 4;
        const [dx, dy] = flags & 1 ? [glyf.getInt16(at), glyf.getInt16(at + 2)] : [glyf.getInt8(at), glyf.getInt8(at + 1)];
        at += flags & 1 ? 4 : 2;
        let m = [1, 0, 0, 1];
        const f = () => ((at += 2), glyf.getInt16(at - 2) / 16384);
        if (flags & 8) { const s = f(); m = [s, 0, 0, s]; }
        else if (flags & 64) m = [f(), 0, 0, f()];
        else if (flags & 128) m = [f(), f(), f(), f()];
        out.push(...outline(part).map((c) => c.map(([x, y, on]) => [x * m[0] + y * m[2] + dx, x * m[1] + y * m[3] + dy, on])));
        more = !!(flags & 32);
      }
      return out;
    }
    const ends = Array.from({ length: count }, (_, k) => glyf.getUint16(at + k * 2));
    at += count * 2;
    at += 2 + glyf.getUint16(at);
    const n = ends.at(-1) + 1;
    const flags = [];
    while (flags.length < n) {
      const f = glyf.getUint8(at++);
      flags.push(f);
      if (f & 8) for (let r = glyf.getUint8(at++); r; r--) flags.push(f);
    }
    const axis = (short, same) => {
      let p = 0;
      return flags.map((f) => {
        if (f & short) p += glyf.getUint8(at++) * (f & same ? 1 : -1);
        else if (!(f & same)) { p += glyf.getInt16(at); at += 2; }
        return p;
      });
    };
    const xs = axis(2, 16);
    const ys = axis(4, 32);
    return ends.map((e, k) => xs.slice(k ? ends[k - 1] + 1 : 0, e + 1).map((x, i) => {
      const j = i + (k ? ends[k - 1] + 1 : 0);
      return [x, ys[j], flags[j] & 1];
    }));
  };
  return (ch) => {
    const g = glyph(ch.codePointAt(0));
    if (!g) return null;
    const s = 1000 / em;
    const r = (x) => Math.round(x * s);
    const wideness = hmtx.getUint16(Math.min(g, wide - 1) * 4);
    // Corners as they are, control points marked with a tilde
    return `${r(wideness)}|${outline(g).map((c) => c.map(([x, y, on]) => `${on ? "" : "~"}${r(x)} ${r(y)}`).join(",")).join(";")}`;
  };
}

const [plain, bold, more, moreBold] = process.argv.slice(2).map(font);
const set = (...fonts) => Object.fromEntries(CHARS.map((c) => [c, fonts.map((f) => f(c)).find(Boolean)]).filter(([, g]) => g));
const out = [set(plain, more), set(bold, moreBold)];
writeFileSync(new URL("../src/glyphs.ts", import.meta.url), `/**
 * Made by tools/glyphs.mjs, do not edit. Outlines on an em of 1000, so that the command line can write
 * words without a browser. "advance|x y,~x y;..." where ~ marks the control point of a curve.
 * B612: Copyright 2012 The B612 Project Authors, SIL Open Font License 1.1.
 * Characters it lacks: DejaVu Sans, Bitstream Vera and DejaVu licence.
 */
export const REGULAR: Record<string, string> = ${JSON.stringify(out[0])};
export const BOLD: Record<string, string> = ${JSON.stringify(out[1])};
`);
console.log(CHARS.filter((c) => !out[0][c]).join(" ") || "all there", Object.keys(out[0]).length);
