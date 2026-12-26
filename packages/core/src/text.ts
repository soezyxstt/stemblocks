/**
 * Words with values and maths in them: "At {t} the force is {F}, so $\ddot{x}$ is zero."
 * Maths is a small part of TeX, drawn with plain elements and read aloud as text.
 */
import { nearest, type Env, type Fn, type Scope } from "./expr.ts";
import { tryCompile } from "./model.ts";
import { tidy } from "./tidy.ts";
import { isGap, isTemperature, told, type Gap } from "./shown.ts";
import type { Issue, Text } from "./types.ts";

/** `\$` is a dollar sign. One that stands alone starts maths. */
export const dollars = (s: string): string => s.replaceAll("\\$", "$");
/** Maths between two dollar signs, for a regular expression. Its first group is what stands between them. */
export const MATHS = String.raw`(?<!\\)\$((?:[^$\\]|\\[^])+)\$`;
/** The raw words of a text in one language, before unescaping `\$` or reading `$...$`. */
export const rawPick = (x: Text | undefined, locale = "en"): string => (x === undefined ? "" : typeof x === "string" ? x : (x[locale] ?? x[locale.split("-")[0]] ?? x.en ?? Object.values(x)[0] ?? ""));
/** The words of a text in one language, as plain words. */
export const pick = (x: Text | undefined, locale = "en"): string => dollars(rawPick(x, locale));

const LETTER_NAMES = "alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|phi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Phi|Psi|Omega";
const LETTER = String.raw`(?<![\w\\$.])(?:\\?(?:${LETTER_NAMES})|[A-Za-zα-ωΑ-Ω])`;
const SYMBOL = String.raw`${LETTER}_(?:\{[^{}]+\}|[A-Za-z0-9]+)(?![\w(]|\.\w)`;
// A short formula in words: q = [y_G, theta]^T, d_1 = L/6 - x_G. A letter may have a number or one more letter before it, as in 2k and kd_1
const FORMULA = (() => {
  const up = String.raw`(?:\^(?:\{[^{}]+\}|-?\d+|[A-Za-z]))?`;
  const name = String.raw`(?:\\?(?:${LETTER_NAMES})|[A-Za-z](?=[A-Za-z]_)[A-Za-z]|[A-Za-zα-ωΑ-Ω])(?:_(?:\{[^{}]+\}|[A-Za-z0-9]+))?(?![A-Za-z_])${up}`;
  const one = String.raw`-?(?:\d+(?:\.\d+)?${name}|${name}|\d+(?:\.\d+)?(?![\w.]*\w)${up})`;
  const sign = String.raw`\s*(?:[-+*/=<>≤≥≈·−×]|<=|>=)\s*`;
  const group = String.raw`(?:(?:sin|cos|tan|exp|ln|log|sqrt)\s*)?[([]\s*${one}(?:(?:${sign}|,\s*)${one})*\s*[)\]]${up}`;
  const part = `(?:${group}|${one}(?:${group})?)`;
  return String.raw`(?<![\w\\$.^/*?&#])${part}(?:${sign}${part})+(?![\w(]|\.\w)`;
})();
const PLAIN = new RegExp(`(${FORMULA})|(${SYMBOL})`, "g");
/** What an author wrote in plain letters, as TeX */
const texOf = (s: string): string => s
  .replace(/_([A-Za-z0-9]+)/g, "_{$1}").replace(/\^(-?\d+|[A-Za-z])/g, "^{$1}")
  .replace(/sqrt\s*\(([^()]*)\)/g, "\\sqrt{$1}")
  .replace(new RegExp(String.raw`(?<![\\A-Za-z{])(${LETTER_NAMES}|sin|cos|tan|exp|ln|log)(?![A-Za-z])`, "g"), "\\$1")
  .replace(/\s*\*\s*/g, " \\cdot ").replace(/<=/g, "\\le ").replace(/>=/g, "\\ge ");
/** Plain words in which an author forgot the dollar signs: x_G, K_12 and x = L/6 are maths, wherever they stand. */
export function bare(s: string): ({ t: "text"; s: string } | { t: "tex"; s: string })[] {
  if (!/[_=≈^]/.test(s)) return s ? [{ t: "text", s }] : [];
  const out: ({ t: "text"; s: string } | { t: "tex"; s: string })[] = [];
  let last = 0;
  for (const m of s.matchAll(PLAIN)) {
    // C=O is a molecule
    if (/^[A-Z]=[A-Z]$/.test(m[0])) continue;
    // Without an equals sign it may be a unit, a date or a path
    if (m[1] && !/[=≈]/.test(m[1]) && !/_|[)\]]\^/.test(m[1])) continue;
    if (m.index > last) out.push({ t: "text", s: s.slice(last, m.index) });
    out.push({ t: "tex", s: texOf(m[0]).trim() });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ t: "text", s: s.slice(last) });
  return out;
}

/** Splits plain text into plain words and `$...$` maths spans. */
export function mathSpans(src: string): ({ t: "text"; s: string } | { t: "tex"; s: string })[] {
  if (!src.includes("$")) return bare(src);
  const out: ({ t: "text"; s: string } | { t: "tex"; s: string })[] = [];
  const re = new RegExp(MATHS, "g");
  let last = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m.index > last) out.push(...bare(dollars(src.slice(last, m.index))));
    out.push({ t: "tex", s: m[1] });
    last = re.lastIndex;
  }
  if (last < src.length) out.push(...bare(dollars(src.slice(last))));
  return out;
}
/** Turns `$...$` in plain text into maths characters, for SVG labels, measurement and speech. */
export function plainMaths(src: string, symTex?: (n: string) => string | undefined): string {
  if (!/[$_=≈^]/.test(src)) return src;
  return mathSpans(src).map((p) => (p.t === "tex" ? texText(p.s, symTex) : p.s)).join("");
}

/** The signs beside ASCII that glyphs.ts has outlines for. They stand here so that a page can check words without the font. */
export const DRAWN = "°²³·×±µßæøåéèêëáàäãâíïóöôõúüçñÆØÅÄÖÜÉ–—‘’“”…′″αβγδεζηθϑικλμνξπρστυφχψωΓΔΘΛΞΠΣΦΨΩℏℓ∞∂∇≈≤≥≠∓→←⇒⇐⇔↔↑↓⇌∝≡∼≃≅¬∧∨∀∃∉⊂⊆∪∩∅∘•⊕⊗∠⌊⌋⌈⌉∴ıȷ∫∑∏√∬∮⊥∥‖∣∗÷≪≫∈⋯⟨⟩−⁰¹⁴⁵⁶⁷⁸⁹⁺⁻ⁿ₀₁₂₃₄₅₆₇₈₉ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ";
/** The signs of a text that a PNG would draw as a box, or without their accent. */
export const undrawn = (s: string): string[] => [...new Set(s.normalize("NFC").match(/[^\s -~]/gu) ?? [])].filter((c) => !DRAWN.includes(c));

const formats = new Map<string, Intl.NumberFormat>();
/**
 * A number for people: three significant digits, powers of ten when it is very large or small.
 * `top` is the largest size it is known to reach; the number of decimals follows that, and what is a
 * billion times smaller is zero. Without it no value is too small to print: "zero but for rounding" is
 * for tidy.ts, which knows the formula.
 */
export function fmt(v: number, digits = 3, locale = "en", top = 0): string {
  if (!Number.isFinite(v)) return "–";
  if (Math.abs(v) < top * 1e-9) v = 0;
  const a = Math.max(Math.abs(v), top >= 1e-3 && top < 1e6 ? top : 0);
  if (v !== 0 && (a >= 1e6 || a < 1e-3)) {
    let p = Math.floor(Math.log10(a));
    // 9.999 reads as 10.0, and that is the next power
    if (+(a / 10 ** p).toPrecision(Math.max(1, digits)) >= 10) p++;
    return `${fmt(+(v / 10 ** p).toPrecision(Math.max(1, digits)), digits, locale)}×10${[...String(p)].map((c) => (c === "-" ? "⁻" : "⁰¹²³⁴⁵⁶⁷⁸⁹"[+c])).join("")}`;
  }
  // The number of decimals follows the size, and stays put while the value moves inside it
  const d = a === 0 ? 0 : Math.max(0, Math.min(6, digits - 1 - Math.floor(Math.log10(a * 1.0000001))));
  const key = `${locale}|${d}`;
  let f = formats.get(key);
  if (!f) formats.set(key, (f = new Intl.NumberFormat(locale, { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: a >= 1e4 })));
  return f.format(v).replace("-", "\u2212").replace(/^\u2212(0([.,]0+)?)$/, "$1");
}
/** Units as people write them: m/s^2 becomes m/s². */
export const unitText = (u?: string) =>
  (u ?? "").replace(/\^(?:\((-?\d+)\)|(-?\d+))/g, (_, q?: string, p = q!) => [...p].map((c) => (c === "-" ? "⁻" : "⁰¹²³⁴⁵⁶⁷⁸⁹"[+c])).join("")).replace(/\*/g, "·").replace(/\b([a-zA-Z]?)ohm\b/g, "$1Ω").replace(/\bu(?=(?:A|C|F|H|J|K|L|N|Pa|S|T|V|W|g|m|mol|s)\b|Ω)/g, "µ").replace(/\bdeg([CFR])\b/g, "°$1").replace(/\bdeg\b/g, "°");
export const withUnit = (v: string, u?: string) => (!u || u === "1" || v === "–" ? v : v + (u === "°" || u === "deg" ? "" : "\u202f") + unitText(u));

// ------------------------------------------------------------------ rich text

export type ValuePart = { t: "value"; f: Fn; src: string; unit?: string; /** A difference between two temperatures */ gap?: Gap; digits: number; deps: Set<number> };
export type Part =
  | { t: "text"; s: string }
  /** `live` are the values in it. They stand in `s` as \live{0}, \live{1}, and `src` is what the author wrote */
  | { t: "tex"; s: string; src?: string; live?: ValuePart[] }
  | ValuePart
  | { t: "ref"; s: string; to: string };

/** What the document says about a name: its unit, and the digits it needs when it only comes whole. */
export type Known = (name: string) => { unit?: string; digits?: number } | undefined;

/** Reads `expression:digits|unit`. A colon that belongs to `a ? b : c` stays in the expression. */
function slot(s: string): { body: string; digits?: number; unit?: string } {
  const [, left, unit] = /^(.*[^|])\|(?!\|)([^|]*)$/.exec(s) ?? [null, s, undefined];
  const d = /^(.*):\s*(\d)\s*$/.exec(left!);
  const count = (x: string, c: string) => x.split(c).length - 1;
  return d && count(d[1], "?") === count(d[1], ":") ? { body: d[1].trim(), digits: +d[2], unit } : { body: left!.trim(), unit };
}

/**
 * Finds the live values in maths: braces that nothing asks for, as in `v = {v}`. The braces of `x_{0}`,
 * `\frac{a}{b}` and `\text{m}` belong to TeX; a value in there has braces of its own, `\frac{{a}}{{b}}`.
 */
export function liveIn(src: string, put: (body: string) => string): string {
  let p = 0;
  const close = () => {
    let depth = 0;
    const from = p;
    for (; p < src.length; p++) {
      if (src[p] === "{") depth++;
      else if (src[p] === "}" && --depth === 0) return src.slice(from + 1, p++);
    }
    return src.slice(from + 1);
  };
  const run = (end: string): string => {
    let out = "";
    // How many groups that follow belong to what stands before them
    let wants = 0;
    while (p < src.length && src[p] !== end) {
      const ch = src[p];
      if (ch === "\\") {
        const cmd = /^\\([A-Za-z]+|.?)/.exec(src.slice(p))![0];
        p += cmd.length;
        out += cmd;
        const name = cmd.slice(1);
        if (WORDS.has(name) || name === "sym") {
          for (let k = 0; src[p] === "{" && k < (name === "sym" ? 2 : 1); k++) out += `{${close()}}`;
          wants = 0;
        } else if (name === "term") {
          if (src[p] === "{") out += `{${close()}}`;
          wants = 1;
        } else wants = FRACS.has(name) ? 2 : name === "sqrt" || OVER.has(name) || GROUPED.has(name) ? 1 : 0;
      } else if (ch === "{" && !wants) {
        const from = p;
        const body = close();
        if (/[\\{}]/.test(body) || !body.trim()) {
          p = from + 1;
          out += `{${run("}")}}`;
          p++;
        } else out += put(body);
      } else if (ch === "{") {
        p++;
        out += `{${run("}")}}`;
        p++;
        wants--;
      } else {
        p++;
        out += ch;
        if (ch === "_" || ch === "^") wants = 1;
        else if (ch !== " ") wants = Math.max(0, wants - 1);
      }
    }
    return out;
  };
  return run("");
}

export function richText(src: string, scope: Scope, known: Known, path: string, issues: Issue[]): Part[] {
  const out: Part[] = [];
  const re = new RegExp(`${MATHS}|\\{([^{}]+)\\}|\\[([^\\]]+)\\]\\(([^)\\s]+)\\)|(${LETTER}_\\{[^{}]+\\})`, "g");
  let last = 0;
  const value = (s: string): ValuePart | null => {
    const { body, digits, unit } = slot(s);
    const c = tryCompile(body, scope, path, issues);
    if (!c) return null;
    const about = known(body);
    const of = unit === undefined ? about?.unit : dollars(unit);
    return { t: "value", f: tidy(c, scope), src: body, unit: of, ...(isTemperature(of) && { gap: isGap(body, of, known) }), digits: digits ?? about?.digits ?? 3, deps: c.deps };
  };
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m.index > last) out.push(...bare(dollars(src.slice(last, m.index))));
    last = re.lastIndex;
    if (m[1]) {
      checkTex(m[1], path, issues);
      const live: ValuePart[] = [];
      const s = liveIn(m[1], (body) => {
        const v = value(body);
        return v ? `\\live{${live.push(v) - 1}}` : "?";
      });
      out.push(live.length ? { t: "tex", s, src: m[1], live } : { t: "tex", s });
    } else if (m[2]) {
      const v = value(m[2]);
      if (v) out.push(v);
    } else if (m[5]) {
      // `x_{time}` with a quantity of the model shows its value, as it always did. Any other name is a subscript
      const at = m[5].indexOf("{");
      const c = tryCompile(slot(m[5].slice(at + 1, -1)).body, scope, path, []);
      const v = c?.deps.size ? value(m[5].slice(at + 1, -1)) : null;
      out.push(...(v ? [...bare(m[5].slice(0, at)), v] : bare(m[5])));
    }
    else out.push({ t: "ref", s: dollars(m[3]), to: m[4] });
  }
  if (last < src.length) out.push(...bare(dollars(src.slice(last))));
  return out;
}
/** All live values of a text, also those inside its maths. */
export const valuesOf = (ps: readonly Part[]): ValuePart[] => ps.flatMap((p) => (p.t === "value" ? [p] : p.t === "tex" ? (p.live ?? []) : []));
/** What the author wrote, near enough to compare and to read. */
export const sourceOf = (p: Part): string => (p.t === "value" ? `{${p.src}}` : p.t === "tex" ? (p.src ?? p.s) : p.s);
/** The maths of a part with its values as they are now. */
export const texNow = (p: Part & { t: "tex" }, e: Env, locale: string): string => (p.live ? p.s.replace(/\\live\{(\d+)\}/g, (_, k: string) => `\\text{${partText(p.live![+k], e, locale)}}`) : p.s);
export const partText = (p: Part, e: Env, locale: string): string =>
  p.t === "value" ? told(p.f(e), p.digits, p, e, locale) : p.t === "tex" ? texText(texNow(p, e, locale)) : p.s;
/** The same words with their values as they are now, for what is laid out later or in another language. */
export const hold = (ps: readonly Part[], e: Env): Part[] => {
  const now = (p: ValuePart): ValuePart => {
    const v = p.f(e);
    return { ...p, f: () => v };
  };
  return ps.map((p) => (p.t === "value" ? now(p) : p.t === "tex" && p.live ? { ...p, live: p.live.map(now) } : p));
};
export const plain = (ps: readonly Part[], e: Env, locale = "en") => ps.map((p) => partText(p, e, locale)).join("");

// ------------------------------------------------------------------ TeX

export type Tex =
  | { t: "i" | "n" | "o" | "w"; v: string }
  | { t: "row"; c: Tex[] }
  | { t: "frac"; a: Tex; b: Tex }
  | { t: "root"; a: Tex }
  | { t: "script"; a: Tex; sub?: Tex; sup?: Tex }
  | { t: "over"; a: Tex; v: string }
  | { t: "sym"; name: string; a: Tex }
  | { t: "term"; id: string; a: Tex }
  | { t: "gap"; w: number };

const GREEK = "alpha α beta β gamma γ delta δ epsilon ε varepsilon ε zeta ζ eta η theta θ vartheta ϑ iota ι kappa κ lambda λ mu μ nu ν xi ξ pi π rho ρ sigma σ tau τ upsilon υ phi φ varphi φ chi χ psi ψ omega ω Gamma Γ Delta Δ Theta Θ Lambda Λ Xi Ξ Pi Π Sigma Σ Phi Φ Psi Ψ Omega Ω hbar ℏ ell ℓ imath ı jmath ȷ infty ∞ partial ∂ nabla ∇ degree °";
const OPER = "cdot · times × approx ≈ le ≤ leq ≤ ge ≥ geq ≥ ne ≠ neq ≠ pm ± mp ∓ to → rightarrow → longrightarrow → mapsto → longmapsto → Rightarrow ⇒ Longrightarrow ⇒ propto ∝ equiv ≡ int ∫ iint ∬ oint ∮ sum ∑ prod ∏ perp ⊥ parallel ∥ ll ≪ gg ≫ in ∈ cdots ⋯ dots … langle ⟨ rangle ⟩ lvert | rvert | vert | Vert ‖ lfloor ⌊ rfloor ⌋ lceil ⌈ rceil ⌉ mid ∣ neg ¬ lnot ¬ circ ∘ ast ∗ star ∗ bullet • land ∧ wedge ∧ lor ∨ vee ∨ forall ∀ exists ∃ notin ∉ subset ⊂ subseteq ⊆ cup ∪ cap ∩ emptyset ∅ varnothing ∅ leftarrow ← longleftarrow ← gets ← leftrightarrow ↔ longleftrightarrow ↔ Longleftrightarrow ⇔ Leftarrow ⇐ Leftrightarrow ⇔ iff ⇔ implies ⇒ uparrow ↑ downarrow ↓ rightleftharpoons ⇌ sim ∼ simeq ≃ cong ≅ oplus ⊕ otimes ⊗ angle ∠ therefore ∴ div ÷ ldots … prime ′ colon :";
const dict = (s: string) => {
  const w = s.split(" ");
  return new Map(w.flatMap((k, i) => (i % 2 ? [] : [[k, w[i + 1]] as const])));
};
const [greek, oper] = [dict(GREEK), dict(OPER)];
const NAMED = new Set(["sin", "cos", "tan", "exp", "ln", "log", "max", "min", "arctan", "arcsin", "arccos", "sinh", "cosh", "tanh", "det", "lim", "sec", "csc", "cot", "arg", "gcd", "sup", "inf", "Pr"]);
const OVER = new Map([["dot", "˙"], ["ddot", "¨"], ["vec", "→"], ["hat", "^"], ["bar", "¯"], ["overline", "¯"], ["tilde", "~"]]);
const FRACS = new Set(["frac", "dfrac", "tfrac"]);
/** What takes plain words */
const WORDS = new Set(["text", "mathrm", "operatorname", "mathbf", "textbf", "textit", "textrm", "live"]);
/** Only a change of style: what is in it is drawn as it is */
const GROUPED = new Set(["mathit", "boldsymbol", "mathcal", "mathbb"]);
/** Asked for by habit, and not needed here */
const IDLE = new Set(["left", "right", "displaystyle", "textstyle", "limits", "nolimits", "big", "Big", "bigl", "bigr", "Bigl", "Bigr"]);
const GAPS: Record<string, number> = { ",": 0.17, ":": 0.22, ";": 0.28, "!": 0, quad: 1, qquad: 2, " ": 0.25 };

export function parseTex(src: string, symTex: (name: string) => string | undefined = () => undefined, unknown?: (cmd: string) => void): Tex {
  let p = 0;
  const row = (end?: string): Tex => {
    const c: Tex[] = [];
    while (p < src.length && src[p] !== end) {
      const a = atom();
      if (!a) continue;
      let q = a;
      while (src[p] === "_" || src[p] === "^") {
        const k = src[p++];
        const s = group();
        // Degrees: 90^\circ
        if (k === "^" && s.t === "o" && s.v === "∘") {
          c.push(q);
          q = { t: "n", v: "°" };
          continue;
        }
        const old = q.t === "script" ? q : { t: "script" as const, a: q };
        q = k === "_" ? { ...old, sub: s } : { ...old, sup: s };
      }
      c.push(q);
    }
    if (end) p++;
    return c.length === 1 ? c[0] : { t: "row", c };
  };
  const group = (): Tex => {
    while (src[p] === " ") p++;
    if (src[p] === "{") {
      p++;
      return row("}");
    }
    return atom() ?? { t: "row", c: [] };
  };
  const word = (): string => {
    if (src[p] !== "{") return src[p++] ?? "";
    let depth = 0;
    const from = ++p;
    while (p < src.length && (src[p] !== "}" || depth)) {
      if (src[p] === "{") depth++;
      if (src[p] === "}") depth--;
      p++;
    }
    return src.slice(from, p++);
  };
  const atom = (): Tex | null => {
    const ch = src[p];
    if (ch === " " || ch === "&") return p++, null;
    if (ch === "{") {
      p++;
      return row("}");
    }
    const n = /^\d+(?:\.\d+)?/.exec(src.slice(p));
    if (n) {
      p += n[0].length;
      return { t: "n", v: n[0] };
    }
    if (ch !== "\\") {
      p++;
      return /[A-Za-z]/.test(ch) ? { t: "i", v: ch } : ch === "'" ? { t: "o", v: "′" } : { t: "o", v: ch === "-" ? "−" : ch };
    }
    p++;
    const cmd = /^([A-Za-z]+|.)/.exec(src.slice(p))?.[0] ?? "";
    p += cmd.length;
    if (cmd in GAPS) return { t: "gap", w: GAPS[cmd] };
    if (FRACS.has(cmd)) return { t: "frac", a: group(), b: group() };
    if (cmd === "sqrt") return { t: "root", a: group() };
    if (WORDS.has(cmd)) return { t: "w", v: dollars(word()) };
    if (GROUPED.has(cmd)) return group();
    if (IDLE.has(cmd)) return (cmd === "left" || cmd === "right") && src[p] === "." ? (p++, null) : null;
    if (cmd === "sym") {
      const name = word();
      const own = src[p] === "{" ? word() : symTex(name);
      return { t: "sym", name, a: parseTex(own ?? name, undefined, unknown) };
    }
    if (cmd === "term") {
      const id = word();
      return { t: "term", id, a: group() };
    }
    const o = OVER.get(cmd);
    if (o) return { t: "over", v: o, a: group() };
    if (greek.has(cmd)) return { t: "i", v: greek.get(cmd)! };
    if (oper.has(cmd)) return { t: "o", v: oper.get(cmd)! };
    if (NAMED.has(cmd)) return { t: "w", v: cmd };
    if (cmd === "|") return { t: "o", v: "‖" };
    if (/^[A-Za-z]/.test(cmd)) unknown?.(cmd);
    return { t: "o", v: cmd };
  };
  const all: Tex[] = [];
  while (p < src.length) {
    all.push(row());
    if (src[p] === "}") p++;
  }
  return all.length === 1 ? all[0] : { t: "row", c: all };
}

/** A command that is not known would be printed as its own name. */
export function checkTex(src: string, path: string, issues: Issue[]): void {
  parseTex(src, undefined, (cmd) => {
    const near = nearest(cmd, [...oper.keys(), ...greek.keys(), ...NAMED, ...OVER.keys(), ...FRACS, ...WORDS, "sqrt"]);
    issues.push({ level: "warning", path, message: `The maths command \\${cmd} is not known, so its name is printed`, hint: near && near !== "live" ? `Did you mean \\${near}?` : `For words write \\text{${cmd}}` });
  });
}

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const RELATION = /^[=<>≈≤≥≠→⇒∝≡≪≫∈∣∼≃≅⊂⊆∉←⇐⇔↔⇌]$/;
const BINARY = /^[+−±∓×·÷∧∨∪∩⊕⊗∘∗]$/;
/** Signs that need room on both sides also where there is no stylesheet */
export const ROOMY = "∣∼≃≅⊂⊆∉←⇐⇔↔⇌÷∧∨∪∩⊕⊗∘∗";
/** A sign between two things, as in `a = b` and not in `-a`: a line may break before it. */
const joint = (c: readonly Tex[], i: number): "r" | "b" | null => {
  const x = c[i];
  if (x.t !== "o") return null;
  const before = c[i - 1];
  const lone = !before || (before.t === "o" && !/^[)\]|]$/.test(before.v)) || before.t === "gap";
  return RELATION.test(x.v) ? "r" : BINARY.test(x.v) && !lone ? "b" : null;
};
/** The equations of a row, "a = 1, b = 2". A comma in a list or in brackets does not part them. */
function statements(c: readonly Tex[]): Tex[][] {
  const out: Tex[][] = [[]];
  let depth = 0;
  for (const x of c) {
    out.at(-1)!.push(x);
    const o = x.t === "o" ? x.v : x.t === "script" && x.a.t === "o" ? x.a.v : "";
    if (/^[([]$/.test(o)) depth++;
    else if (/^[)\]]$/.test(o)) depth--;
    else if (!depth && (o === "," || o === ";" || (x.t === "gap" && x.w >= 1))) out.push([]);
  }
  const whole = (p: Tex[]) => p.some((x) => x.t === "o" && RELATION.test(x.v));
  return out.reduce<Tex[][]>((all, p) => (all.length && (!whole(p) || !whole(all.at(-1)!)) ? [...all.slice(0, -1), [...all.at(-1)!, ...p]] : [...all, p]), []);
}
/** Maths in the parts between which a line may break. */
export function pieces(x: Tex): Tex[] {
  if (x.t !== "row") return [x];
  const out: Tex[][] = [[]];
  x.c.forEach((q, i) => {
    if (i && joint(x.c, i)) out.push([]);
    out.at(-1)!.push(q);
  });
  return out.map((c) => ({ t: "row", c }));
}
/** The bar of "given" is drawn as the plain one: many fonts have no other */
export const drawn = (s: string) => (s === "∣" ? "|" : s);
export type MathOptions = {
  /** Interactive equation rendering: makes linked terms and symbols focusable buttons outside aria-hidden. */
  interactive?: boolean;
  /** Accessible name for a term or symbol when interactive is true. */
  labelOf?: (kind: "term" | "sym", id: string) => string | undefined;
  /** Term ids that have live numbers and bars when "Show numbers" is toggled on. */
  numbers?: ReadonlyMap<string, { ch: number }>;
};

const leadingOp = (x: Tex): boolean => {
  const first = x.t === "row" ? x.c[0] : x;
  return !!first && first.t === "o" && BINARY.test(first.v);
};

/**
 * Maths as plain elements, laid out by a few rules in the stylesheet. Many phones have no font
 * for MathML and draw roots and fractions badly; this looks the same everywhere, and breaks
 * before = and + where a line is too short. Safe to insert: all text is escaped.
 */
export function math(src: string, symTex?: (n: string) => string | undefined, opts?: MathOptions): string {
  const inter = !!opts?.interactive;
  const wrapRuns = inter && !!opts?.numbers?.size;
  const row = (c: readonly Tex[], top: boolean, inTerm: boolean, afterExpr = false): string => {
    if (top && !wrapRuns) {
      // A line breaks between two equations before it breaks inside one
      const all = statements(c);
      if (all.length > 1) return all.map((x) => `<span data-t="part">${row(x, true, inTerm)}</span>`).join("<wbr>");
    }
    const tall = c.map(() => false);
    const open: number[] = [];
    c.forEach((x, i) => {
      if (x.t === "o" && /^[([]$/.test(x.v)) open.push(i);
      const y = x.t === "script" ? x.a : x;
      if (y.t === "o" && /^[)\]]$/.test(y.v)) {
        const from = open.pop() ?? i;
        if (c.slice(from, i).some((q) => q.t === "frac" || (q.t === "script" && q.a.t === "o" && "∫∬∮∑∏".includes(q.a.v)))) tall[from] = tall[i] = true;
      }
    });
    const parts = c.map((x, i) => {
      if (tall[i]) return { term: false, html: go(x, false, true, inTerm) };
      if (x.t === "term") {
        const before = c[i - 1];
        const after = !!before && (before.t !== "o" || /^[)\]|]$/.test(before.v)) && before.t !== "gap";
        const lead = after && leadingOp(x.a);
        return { term: true, html: `${top && lead ? "<wbr>" : ""}${termHtml(x, top, lead)}` };
      }
      if (x.t !== "o") return { term: false, html: go(x, top, false, inTerm) };
      const kind = i === 0 && afterExpr && BINARY.test(x.v) ? "b" : joint(c, i);
      if (kind) return { term: false, html: `${top && i ? "<wbr>" : ""}<b data-o="${kind}">${esc(drawn(x.v))}</b>` };
      return { term: false, html: go(x, false, false, inTerm) };
    });
    if (!top || !wrapRuns || !parts.some((p) => p.term)) return parts.map((p) => p.html).join("");
    let out = "";
    let run = "";
    const flush = () => {
      if (!run) return;
      out += `<span data-slot="stem-math-run">${run}</span>`;
      run = "";
    };
    for (const p of parts) {
      if (p.term) {
        flush();
        out += p.html;
      } else run += p.html;
    }
    flush();
    return out;
  };
  const termHtml = (x: Tex & { t: "term" }, top: boolean, afterExpr: boolean): string => {
    const inner = x.a.t === "row" ? row(x.a.c, false, true, afterExpr) : afterExpr && x.a.t === "o" && BINARY.test(x.a.v) ? `<b data-o="b">${esc(drawn(x.a.v))}</b>` : go(x.a, false, false, true);
    if (!inter) return `<span data-stem-term="${esc(x.id)}">${inner}</span>`;
    const label = opts?.labelOf?.("term", x.id) ?? texText(src, symTex);
    const num = opts?.numbers?.get(x.id);
    const numHtml = num
      ? `<span data-slot="stem-term-num" style="--term-w:${num.ch}ch" aria-hidden="true"><span data-slot="stem-term-val"></span><span data-slot="stem-term-bar"><i data-slot="stem-term-fill"></i></span></span>`
      : "";
    return `<span data-stem-term="${esc(x.id)}"${num ? ' data-has-val=""' : ""} role="button" tabindex="0" aria-label="${esc(label)}"><span data-slot="stem-term-tex" aria-hidden="true">${inner}</span>${numHtml}</span>`;
  };
  const go = (x: Tex, top = false, tall = false, inTerm = false): string => {
    switch (x.t) {
      case "i": return `<i>${esc(x.v)}</i>`;
      case "n": return esc(x.v);
      case "o": return `<b${"∫∬∮∑∏".includes(x.v) ? ' data-o="big"' : tall ? ' data-o="tall"' : ""}>${esc(x.v)}</b>`;
      case "w": return NAMED.has(x.v) ? `${x.v}<u style="width:.17em"></u>` : `<span>${esc(x.v)}</span>`;
      case "gap": return `<u style="width:${x.w}em"></u>`;
      case "row": return row(x.c, top, inTerm);
      case "frac": return `<span data-t="frac"><span>${go(x.a, false, false, inTerm)}</span><span>${go(x.b, false, false, inTerm)}</span></span>`;
      case "root": return `<span data-t="root"><svg viewBox="0 0 10 20" preserveAspectRatio="none"><path d="M.4 12.4 2.6 11 5.4 19 9.6.5" vector-effect="non-scaling-stroke"/></svg><span>${go(x.a, false, false, inTerm)}</span></span>`;
      case "over": return `<span data-t="over" data-v="${{ "→": "vec", "¯": "bar" }[x.v] ?? "dot"}">${go(x.a, false, false, inTerm)}<s>${{ "˙": ".", "¨": "..", "^": "ˆ", "¯": "", "~": "˜" }[x.v] ?? esc(x.v)}</s></span>`;
      case "sym": {
        const inner = go(x.a, false, false, inTerm);
        if (!inter) return `<span data-stem-ref="${esc(x.name)}">${inner}</span>`;
        if (inTerm) return inner;
        const label = opts?.labelOf?.("sym", x.name) ?? x.name;
        return `<span data-stem-ref="${esc(x.name)}" role="button" tabindex="0" aria-label="${esc(label)}"><span aria-hidden="true">${inner}</span></span>`;
      }
      case "term": return termHtml(x, top, false);
      case "script": {
        const [s, p] = [x.sub && go(x.sub, false, false, inTerm), x.sup && go(x.sup, false, false, inTerm)];
        const over = x.a.t === "o" && "∑∏".includes(x.a.v);
        if (over) return `<span data-t="sum"><span>${p ?? ""}</span>${go(x.a, false, false, inTerm)}<span>${s ?? ""}</span></span>`;
        return go(x.a, false, tall, inTerm) + (s && p ? `<span data-t="both"><span>${p}</span><span>${s}</span></span>` : s ? `<sub>${s}</sub>` : `<sup>${p}</sup>`);
      }
    }
  };
  const tree = parseTex(src, symTex);
  if (inter) return `<span data-slot="stem-math" role="group" aria-label="${esc(texText(src, symTex))}">${go(tree, true)}</span>`;
  const said = texText(src, symTex);
  const html = go(tree, true);
  // A short formula in a text stays in one line
  return `<span data-slot="stem-math" role="math" aria-label="${esc(said)}"><span aria-hidden="true">${said.length <= 18 ? html.replaceAll("<wbr>", "") : html}</span></span>`;
}
/** Maths as characters, for names, search and plain pictures. */
export function texText(src: string, symTex?: (n: string) => string | undefined): string {
  const SUP = new Map([..."0123456789+-n"].map((c, i) => [c, [..."⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ"][i]]));
  const SUB = new Map([..."0123456789aehijklmnoprstuvx"].map((c, i) => [c, [..."₀₁₂₃₄₅₆₇₈₉ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ"][i]]));
  const small = (s: string, m: Map<string, string>, mark: string) => ([...s].every((c) => m.has(c.replace("−", "-"))) ? [...s].map((c) => m.get(c.replace("−", "-"))).join("") : mark + (s.length > 1 ? `(${s})` : s));
  const go = (x: Tex): string => {
    switch (x.t) {
      case "i": case "n": return x.v;
      case "o": return /^[=<>≈≤≥≠+±→⇒∝≡]$/.test(x.v) || ROOMY.includes(x.v) ? ` ${drawn(x.v)} ` : x.v;
      case "w": return NAMED.has(x.v) ? `${x.v} ` : x.v;
      case "gap": return x.w > 0.2 ? " " : "";
      case "row": return x.c.map(go).join("");
      case "frac": return `${wrap(x.a)}/${wrap(x.b)}`;
      case "root": return `√${wrap(x.a)}`;
      case "over": return go(x.a) + ({ "˙": "\u0307", "¨": "\u0308", "→": "\u20d7", "^": "\u0302", "¯": "\u0304", "~": "\u0303" }[x.v] ?? "");
      case "sym": return go(x.a);
      case "term": return go(x.a);
      case "script": return go(x.a) + (x.sub ? small(go(x.sub), SUB, "_") : "") + (x.sup ? small(go(x.sup), SUP, "^") : "");
    }
  };
  const wrap = (x: Tex) => (x.t === "row" && x.c.length > 1 ? `(${go(x)})` : go(x));
  return go(parseTex(src, symTex)).replace(/\s+/g, " ").trim();
}
