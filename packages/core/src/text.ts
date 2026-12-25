/**
 * Words with values and maths in them: "At {t} the force is {F}, so $\ddot{x}$ is zero."
 * Maths is a small part of TeX, drawn with plain elements and read aloud as text.
 */
import type { Env, Fn, Scope } from "./expr.ts";
import { tryCompile } from "./model.ts";
import type { Issue, Text } from "./types.ts";

export const pick = (x: Text | undefined, locale = "en"): string => (x === undefined ? "" : typeof x === "string" ? x : (x[locale] ?? x[locale.split("-")[0]] ?? x.en ?? Object.values(x)[0] ?? ""));

const formats = new Map<string, Intl.NumberFormat>();
/**
 * A number for people: three significant digits, powers of ten when it is very large or small.
 * `top` is the largest size it is known to reach; the number of decimals follows that.
 */
export function fmt(v: number, digits = 3, locale = "en", top = 0): string {
  if (!Number.isFinite(v)) return "–";
  if (Math.abs(v) < 1e-12) v = 0;
  if (top >= 1e-3 && Math.abs(v) < top * 1e-9) v = 0;
  const a = Math.max(Math.abs(v), top >= 1e-3 && top < 1e6 ? top : 0);
  if (v !== 0 && (a >= 1e6 || a < 1e-3)) {
    const p = Math.floor(Math.log10(a));
    return `${fmt(v / 10 ** p, digits, locale)}×10${[...String(p)].map((c) => (c === "-" ? "⁻" : "⁰¹²³⁴⁵⁶⁷⁸⁹"[+c])).join("")}`;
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
  (u ?? "").replace(/\^\(?(-?\d+)\)?/g, (_, p: string) => [...p].map((c) => (c === "-" ? "⁻" : "⁰¹²³⁴⁵⁶⁷⁸⁹"[+c])).join("")).replace(/\*/g, "·").replace(/\b([a-zA-Z]?)ohm\b/g, "$1Ω").replace(/\bdeg([CFR])\b/g, "°$1").replace(/\bdeg\b/g, "°");
export const withUnit = (v: string, u?: string) => (!u || u === "1" || v === "–" ? v : v + (u === "°" || u === "deg" ? "" : "\u202f") + unitText(u));

// ------------------------------------------------------------------ rich text

export type Part =
  | { t: "text"; s: string }
  | { t: "tex"; s: string }
  | { t: "value"; f: Fn; src: string; unit?: string; digits: number; deps: Set<number> }
  | { t: "ref"; s: string; to: string };

type UnitOf = (name: string) => string | undefined;

/** Reads `expression:digits|unit`. A colon that belongs to `a ? b : c` stays in the expression. */
function slot(s: string): { body: string; digits: number; unit?: string } {
  const [, left, unit] = /^(.*[^|])\|(?!\|)([^|]*)$/.exec(s) ?? [null, s, undefined];
  const d = /^(.*):\s*(\d)\s*$/.exec(left!);
  const count = (x: string, c: string) => x.split(c).length - 1;
  return d && count(d[1], "?") === count(d[1], ":") ? { body: d[1].trim(), digits: +d[2], unit } : { body: left!.trim(), digits: 3, unit };
}

export function richText(src: string, scope: Scope, unitOf: UnitOf, path: string, issues: Issue[]): Part[] {
  const out: Part[] = [];
  const re = /\$([^$]+)\$|\{([^{}]+)\}|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m.index > last) out.push({ t: "text", s: src.slice(last, m.index) });
    last = re.lastIndex;
    if (m[1]) out.push({ t: "tex", s: m[1] });
    else if (m[2]) {
      const { body, digits, unit } = slot(m[2]);
      const c = tryCompile(body, scope, path, issues);
      if (c) out.push({ t: "value", f: c.f, src: body, unit: unit ?? unitOf(body), digits, deps: c.deps });
    } else out.push({ t: "ref", s: m[3], to: m[4] });
  }
  if (last < src.length) out.push({ t: "text", s: src.slice(last) });
  return out;
}
export const partText = (p: Part, e: Env, locale: string): string =>
  p.t === "value" ? withUnit(fmt(p.f(e), p.digits, locale), p.unit) : p.t === "tex" ? texText(p.s) : p.s;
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
  | { t: "gap"; w: number };

const GREEK = "alpha α beta β gamma γ delta δ epsilon ε varepsilon ε zeta ζ eta η theta θ vartheta ϑ iota ι kappa κ lambda λ mu μ nu ν xi ξ pi π rho ρ sigma σ tau τ upsilon υ phi φ varphi φ chi χ psi ψ omega ω Gamma Γ Delta Δ Theta Θ Lambda Λ Xi Ξ Pi Π Sigma Σ Phi Φ Psi Ψ Omega Ω hbar ℏ ell ℓ infty ∞ partial ∂ nabla ∇ degree °";
const OPER = "cdot · times × approx ≈ le ≤ leq ≤ ge ≥ geq ≥ ne ≠ neq ≠ pm ± mp ∓ to → rightarrow → Rightarrow ⇒ propto ∝ equiv ≡ int ∫ iint ∬ oint ∮ sum ∑ prod ∏ perp ⊥ parallel ∥ ll ≪ gg ≫ in ∈ cdots ⋯ dots … langle ⟨ rangle ⟩ lvert | rvert | Vert ‖";
const dict = (s: string) => {
  const w = s.split(" ");
  return new Map(w.flatMap((k, i) => (i % 2 ? [] : [[k, w[i + 1]] as const])));
};
const [greek, oper] = [dict(GREEK), dict(OPER)];
const NAMED = new Set(["sin", "cos", "tan", "exp", "ln", "log", "max", "min", "arctan", "arcsin", "arccos", "sinh", "cosh", "tanh", "det", "lim"]);
const OVER = new Map([["dot", "˙"], ["ddot", "¨"], ["vec", "→"], ["hat", "^"], ["bar", "¯"], ["overline", "¯"], ["tilde", "~"]]);
const GAPS: Record<string, number> = { ",": 0.17, ":": 0.22, ";": 0.28, "!": 0, quad: 1, qquad: 2, " ": 0.25 };

export function parseTex(src: string, symTex: (name: string) => string | undefined = () => undefined): Tex {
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
    if (cmd === "frac" || cmd === "dfrac" || cmd === "tfrac") return { t: "frac", a: group(), b: group() };
    if (cmd === "sqrt") return { t: "root", a: group() };
    if (cmd === "text" || cmd === "mathrm" || cmd === "operatorname" || cmd === "mathbf") return { t: "w", v: word() };
    if (cmd === "left" || cmd === "right") return src[p] === "." ? (p++, null) : null;
    if (cmd === "sym") {
      const name = word();
      const own = src[p] === "{" ? word() : symTex(name);
      return { t: "sym", name, a: parseTex(own ?? name) };
    }
    const o = OVER.get(cmd);
    if (o) return { t: "over", v: o, a: group() };
    if (greek.has(cmd)) return { t: "i", v: greek.get(cmd)! };
    if (oper.has(cmd)) return { t: "o", v: oper.get(cmd)! };
    if (NAMED.has(cmd)) return { t: "w", v: cmd };
    return { t: "o", v: cmd };
  };
  const all: Tex[] = [];
  while (p < src.length) {
    all.push(row());
    if (src[p] === "}") p++;
  }
  return all.length === 1 ? all[0] : { t: "row", c: all };
}

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const RELATION = /^[=<>≈≤≥≠→⇒∝≡≪≫∈]$/;
const BINARY = /^[+−±∓×·]$/;
/**
 * Maths as plain elements, laid out by a few rules in the stylesheet. Many phones have no font
 * for MathML and draw roots and fractions badly; this looks the same everywhere, and breaks
 * before = and + where a line is too short. Safe to insert: all text is escaped.
 */
export function math(src: string, symTex?: (n: string) => string | undefined): string {
  const row = (c: readonly Tex[], top: boolean): string => {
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
    return c.map((x, i) => {
      if (tall[i]) return go(x, false, true);
      if (x.t !== "o") return go(x, top);
      const before = c[i - 1];
      const lone = !before || (before.t === "o" && !/^[)\]|]$/.test(before.v)) || before.t === "gap";
      if (RELATION.test(x.v) || (BINARY.test(x.v) && !lone)) return `${top && i ? "<wbr>" : ""}<b data-o="${RELATION.test(x.v) ? "r" : "b"}">${esc(x.v)}</b>`;
      return go(x, false);
    }).join("");
  };
  const go = (x: Tex, top = false, tall = false): string => {
    switch (x.t) {
      case "i": return `<i>${esc(x.v)}</i>`;
      case "n": return esc(x.v);
      case "o": return `<b${"∫∬∮∑∏".includes(x.v) ? ' data-o="big"' : tall ? ' data-o="tall"' : ""}>${esc(x.v)}</b>`;
      case "w": return NAMED.has(x.v) ? `${x.v}<u style="width:.17em"></u>` : `<span>${esc(x.v)}</span>`;
      case "gap": return `<u style="width:${x.w}em"></u>`;
      case "row": return row(x.c, top);
      case "frac": return `<span data-t="frac"><span>${go(x.a)}</span><span>${go(x.b)}</span></span>`;
      case "root": return `<span data-t="root"><svg viewBox="0 0 10 20" preserveAspectRatio="none"><path d="M.4 12.4 2.6 11 5.4 19 9.6.5" vector-effect="non-scaling-stroke"/></svg><span>${go(x.a)}</span></span>`;
      case "over": return `<span data-t="over" data-v="${{ "→": "vec", "¯": "bar" }[x.v] ?? "dot"}">${go(x.a)}<s>${{ "˙": ".", "¨": "..", "^": "ˆ", "¯": "", "~": "˜" }[x.v] ?? esc(x.v)}</s></span>`;
      case "sym": return `<span data-stem-ref="${esc(x.name)}">${go(x.a)}</span>`;
      case "script": {
        const [s, p] = [x.sub && go(x.sub), x.sup && go(x.sup)];
        const over = x.a.t === "o" && "∑∏".includes(x.a.v);
        if (over) return `<span data-t="sum"><span>${p ?? ""}</span>${go(x.a)}<span>${s ?? ""}</span></span>`;
        return go(x.a, false, tall) + (s && p ? `<span data-t="both"><span>${p}</span><span>${s}</span></span>` : s ? `<sub>${s}</sub>` : `<sup>${p}</sup>`);
      }
    }
  };
  const tree = parseTex(src, symTex);
  return `<span data-slot="stem-math" role="math" aria-label="${esc(texText(src, symTex))}"><span aria-hidden="true">${go(tree, true)}</span></span>`;
}
/** Maths as characters, for names, search and plain pictures. */
export function texText(src: string, symTex?: (n: string) => string | undefined): string {
  const SUP = new Map([..."0123456789+-n"].map((c, i) => [c, [..."⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ"][i]]));
  const SUB = new Map([..."0123456789aehijklmnoprstuvx"].map((c, i) => [c, [..."₀₁₂₃₄₅₆₇₈₉ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ"][i]]));
  const small = (s: string, m: Map<string, string>, mark: string) => ([...s].every((c) => m.has(c.replace("−", "-"))) ? [...s].map((c) => m.get(c.replace("−", "-"))).join("") : mark + (s.length > 1 ? `(${s})` : s));
  const go = (x: Tex): string => {
    switch (x.t) {
      case "i": case "n": return x.v;
      case "o": return /^[=<>≈≤≥≠+±→⇒∝≡]$/.test(x.v) ? ` ${x.v} ` : x.v;
      case "w": return NAMED.has(x.v) ? `${x.v} ` : x.v;
      case "gap": return x.w > 0.2 ? " " : "";
      case "row": return x.c.map(go).join("");
      case "frac": return `${wrap(x.a)}/${wrap(x.b)}`;
      case "root": return `√${wrap(x.a)}`;
      case "over": return go(x.a) + ({ "˙": "\u0307", "¨": "\u0308", "→": "\u20d7", "^": "\u0302", "¯": "\u0304", "~": "\u0303" }[x.v] ?? "");
      case "sym": return go(x.a);
      case "script": return go(x.a) + (x.sub ? small(go(x.sub), SUB, "_") : "") + (x.sup ? small(go(x.sup), SUP, "^") : "");
    }
  };
  const wrap = (x: Tex) => (x.t === "row" && x.c.length > 1 ? `(${go(x)})` : go(x));
  return go(parseTex(src, symTex)).replace(/\s+/g, " ").trim();
}
