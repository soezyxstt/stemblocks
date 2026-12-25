/**
 * Chemistry and materials: atoms, bonds, molecules, Bohr electron shells, and crystal lattices.
 * In 3D they are solid models; in 2D they are clean textbook drawings.
 * The library lays out geometry and ports from names and formulas; the author writes the physics.
 */
import { nearest, type Env, type Fn } from "./expr.ts";
import { ENDS, expr, f, list, obj, one, req, SHADE, side, TONES, vec } from "./form.ts";
import type { Vocab } from "./vocab.ts";
import type { Kit } from "./circuit.ts";
import * as G from "./geo.ts";
import { materials, onDark, painted, rgb, type RGB, type Surface, type Tone } from "./look.ts";
import { along, clamp, cross, dot, len, mix, mul, scaled, sub, unit, type M4, type V3 } from "./math.ts";

export type MatterEnd = { at: V3; out?: V3; r?: number };
export type MatterKit = Kit & {
  say: (at: V3, text: string, side: string, tone: Tone, name: string, alpha?: number) => void;
  dash: (pts: number[], alpha: number, w: number, tone: Tone) => void;
  small?: boolean;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>;
type P2 = [number, number];

// ------------------------------------------------------------------ elements

export type ElementInfo = {
  symbol: string;
  z: number;
  /** Covalent or metallic radius in Angstroms. */
  r: number;
  color: RGB;
  metal?: boolean;
};

type RawEl = [symbol: string, z: number, r: number, hex: string, metal?: boolean, alias?: string];
const RAW_ELEMENTS: RawEl[] = [
  ["H", 1, 0.37, "#dce3e6", false, "hydrogen"],
  ["He", 2, 0.32, "#65b8d4", false, "helium"],
  ["Li", 3, 1.34, "#856ad1", true, "lithium"],
  ["Be", 4, 0.90, "#3b9987", true, "beryllium"],
  ["B", 5, 0.82, "#d9826c", false, "boron"],
  ["C", 6, 0.77, "#3e444a", false, "carbon"],
  ["N", 7, 0.75, "#2b74c4", false, "nitrogen"],
  ["O", 8, 0.73, "#d2481c", false, "oxygen"],
  ["F", 9, 0.71, "#4aa86c", false, "fluorine"],
  ["Ne", 10, 0.69, "#53a8c9", false, "neon"],
  ["Na", 11, 1.54, "#745ec5", true, "sodium"],
  ["Mg", 12, 1.30, "#2f8c7a", true, "magnesium"],
  ["Al", 13, 1.18, "#9ea7ae", true, "aluminium"],
  ["Si", 14, 1.11, "#9c8a72", false, "silicon"],
  ["P", 15, 1.06, "#d97724", false, "phosphorus"],
  ["S", 16, 1.02, "#cfa01b", false, "sulfur"],
  ["Cl", 17, 0.99, "#2f8a4c", false, "chlorine"],
  ["Ar", 18, 0.97, "#53a8c9", false, "argon"],
  ["K", 19, 1.96, "#6f56bf", true, "potassium"],
  ["Ca", 20, 1.74, "#2f8c7a", true, "calcium"],
  ["Ti", 22, 1.36, "#9aa3aa", true, "titanium"],
  ["Cr", 24, 1.27, "#8a99ab", true, "chromium"],
  ["Mn", 25, 1.39, "#8e6d9e", true, "manganese"],
  ["Fe", 26, 1.25, "#9c5e42", true, "iron"],
  ["Co", 27, 1.26, "#5579b0", true, "cobalt"],
  ["Ni", 28, 1.21, "#5c9e76", true, "nickel"],
  ["Cu", 29, 1.28, "#cf5a2b", true, "copper"],
  ["Zn", 30, 1.22, "#7e8a9c", true, "zinc"],
  ["Br", 35, 1.14, "#9c3d28", false, "bromine"],
  ["Kr", 36, 1.10, "#53a8c9", false, "krypton"],
  ["Ag", 47, 1.44, "#bcc3c7", true, "silver"],
  ["Sn", 50, 1.41, "#828f99", true, "tin"],
  ["I", 53, 1.33, "#7a4aa8", false, "iodine"],
  ["Cs", 55, 2.35, "#684cb8", true, "cesium"],
  ["Ba", 56, 1.98, "#2b8270", true, "barium"],
  ["W", 74, 1.37, "#6c7a89", true, "tungsten"],
  ["Pt", 78, 1.36, "#adb4b8", true, "platinum"],
  ["Au", 79, 1.44, "#d0a748", true, "gold"],
  ["Hg", 80, 1.49, "#9aa4ac", true, "mercury"],
  ["Pb", 82, 1.47, "#61686e", true, "lead"],
  ["Po", 84, 1.40, "#8f7a68", true, "polonium"],
  ["U", 92, 1.56, "#3b8c6e", true, "uranium"],
];

export const ELEMENTS: Record<string, ElementInfo> = Object.create(null);
const ELEMENT_ALIAS: Record<string, ElementInfo> = Object.create(null);
for (const [symbol, z, r, hexColor, metal, alias] of RAW_ELEMENTS) {
  const info: ElementInfo = { symbol, z, r, color: rgb(hexColor), metal };
  ELEMENTS[symbol] = info;
  ELEMENT_ALIAS[symbol.toLowerCase()] = info;
  if (alias) ELEMENT_ALIAS[alias] = info;
}
ELEMENT_ALIAS.aluminum = ELEMENTS.Al;
ELEMENT_ALIAS.sulphur = ELEMENTS.S;
ELEMENT_ALIAS.caesium = ELEMENTS.Cs;

export function elementOf(name: string | undefined): ElementInfo {
  const clean = (name ?? "C").trim();
  const hit = ELEMENT_ALIAS[clean.toLowerCase()];
  if (hit) return hit;
  const sym = clean.slice(0, 2);
  return { symbol: sym || "X", z: 6, r: 0.77, color: rgb("#8b9396") };
}

/** Visual ball-and-stick radius in Angstrom scene units. */
export function atomRadius(el: ElementInfo, charge = 0): number {
  const base = clamp(0.16 + 0.25 * (el.r / 0.77), 0.21, 0.52);
  // Cations shrink slightly and anions swell slightly when clearly ionic
  const ionic = Math.abs(charge) >= 0.8 ? clamp(-0.04 * Math.sign(charge), -0.05, 0.05) : 0;
  return clamp(base + ionic, 0.19, 0.54);
}

/** Formats integer or partial charge as crisp superscript or delta text. */
export function chargeText(q: number): { text: string; partial: boolean; sign: 1 | -1 } | null {
  if (!Number.isFinite(q) || Math.abs(q) < 0.05) return null;
  const sign: 1 | -1 = q > 0 ? 1 : -1;
  const n = Math.round(Math.abs(q));
  if (n >= 1 && Math.abs(Math.abs(q) - n) < 0.08) {
    const sup = n === 1 ? "" : [...String(n)].map((c) => "⁰¹²³⁴⁵⁶⁷⁸⁹"[+c] ?? c).join("");
    return { text: sup + (sign > 0 ? "⁺" : "⁻"), partial: false, sign };
  }
  return { text: sign > 0 ? "δ⁺" : "δ⁻", partial: true, sign };
}

// ------------------------------------------------------------------ Bohr shells

// Aufbau subshell order: [shellIndex (0-based), capacity]
const SUBSHELLS: [number, number][] = [
  [0, 2], [1, 2], [1, 6], [2, 2], [2, 6], [3, 2], [2, 10], [3, 6],
  [4, 2], [3, 10], [4, 6], [5, 2], [3, 14], [4, 10], [5, 6], [6, 2], [4, 14], [5, 10], [6, 6],
];
const SHELL_EXCEPTIONS: Record<number, number[]> = {
  24: [2, 8, 13, 1], // Cr
  29: [2, 8, 18, 1], // Cu
  47: [2, 8, 18, 18, 1], // Ag
  78: [2, 8, 18, 32, 17, 1], // Pt
  79: [2, 8, 18, 32, 18, 1], // Au
};

/** Ground-state electron shell occupancies for atomic number z and net charge q. */
export function shellsOf(z: number, charge = 0): number[] {
  const total = Math.max(0, z - charge);
  if (total < 1e-4) return [];
  const whole = Math.floor(total + 1e-9);
  const frac = total - whole;
  const out = fillShells(whole);
  if (frac > 1e-3) {
    const next = fillShells(whole + 1);
    while (out.length < next.length) out.push(0);
    for (let i = 0; i < next.length; i++) if (next[i] > out[i]) out[i] += frac;
  }
  return out;
}

function fillShells(n: number): number[] {
  if (n <= 0) return [];
  if (SHELL_EXCEPTIONS[n]) return [...SHELL_EXCEPTIONS[n]];
  const out: number[] = [];
  let rem = n;
  for (const [s, cap] of SUBSHELLS) {
    if (rem <= 0) break;
    const take = Math.min(rem, cap);
    while (out.length <= s) out.push(0);
    out[s] += take;
    rem -= take;
  }
  return out;
}

// ------------------------------------------------------------------ molecules

export type MolAtom = { id: string; element: string; at: V3; charge?: number };
export type MolBond = { from: string; to: string; order: number; kind?: "covalent" | "hydrogen" | "ionic" };
export type MolData = { atoms: MolAtom[]; bonds: MolBond[]; ionic?: boolean };

const DEG = Math.PI / 180;
const TET = Math.acos(-1 / 3); // 109.4712 deg

function triatomic(c: string, s: string, lenA: number, angleRad: number, order: number, qC: number, qS: number): MolData {
  const h = angleRad / 2;
  const dx = lenA * Math.sin(h);
  const dy = -lenA * Math.cos(h);
  return {
    atoms: [
      { id: c, element: c, at: [0, 0, 0], charge: qC },
      { id: `${s}1`, element: s, at: [-dx, dy, 0], charge: qS },
      { id: `${s}2`, element: s, at: [dx, dy, 0], charge: qS },
    ],
    bonds: [
      { from: c, to: `${s}1`, order },
      { from: c, to: `${s}2`, order },
    ],
  };
}

function diatomic(a: string, b: string, lenA: number, order: number, qA = 0, qB = 0, kind: "covalent" | "ionic" = "covalent"): MolData {
  const idA = a === b ? `${a}1` : a;
  const idB = a === b ? `${b}2` : b;
  return {
    atoms: [
      { id: idA, element: a, at: [-lenA / 2, 0, 0], charge: qA },
      { id: idB, element: b, at: [lenA / 2, 0, 0], charge: qB },
    ],
    bonds: [{ from: idA, to: idB, order, kind }],
    ionic: kind === "ionic",
  };
}

function pyramid(c: string, s: string, lenA: number, angleRad: number, qC: number, qS: number): MolData {
  // Exact polar angle theta from -y so every pair of legs meets at angleRad
  const cosT = Math.sqrt(clamp((2 * Math.cos(angleRad) + 1) / 3, 0, 1));
  const sinT = Math.sqrt(Math.max(0, 1 - cosT * cosT));
  // Slight azimuthal twist keeps all three peripheral atoms distinct in 2D front view
  const twist = 0.28;
  const legs: MolAtom[] = [0, 1, 2].map((k) => {
    const phi = twist + (k * 2 * Math.PI) / 3;
    return { id: `${s}${k + 1}`, element: s, at: [lenA * sinT * Math.cos(phi), -lenA * cosT, lenA * sinT * Math.sin(phi)], charge: qS };
  });
  return {
    atoms: [{ id: c, element: c, at: [0, 0, 0], charge: qC }, ...legs],
    bonds: legs.map((a) => ({ from: c, to: a.id, order: 1 })),
  };
}

function tetrahedral(c: string, s: string, lenA: number, qC = 0, qS = 0): MolData {
  // Alternating cube corners give exact 109.47 deg tetrahedral angles and zero overlap in 2D front view
  const k = lenA / Math.sqrt(3);
  const dirs: V3[] = [[k, k, k], [-k, k, -k], [k, -k, -k], [-k, -k, k]];
  return {
    atoms: [
      { id: c, element: c, at: [0, 0, 0], charge: qC },
      ...dirs.map((at, i) => ({ id: `${s}${i + 1}`, element: s, at, charge: qS })),
    ],
    bonds: [1, 2, 3, 4].map((i) => ({ from: c, to: `${s}${i}`, order: 1 })),
  };
}

type MolBuilder = (angle?: number, length?: number) => MolData;

const MOL_BUILDERS: Record<string, MolBuilder> = {
  H2: (_a, l) => diatomic("H", "H", l ?? 0.74, 1),
  O2: (_a, l) => diatomic("O", "O", l ?? 1.21, 2),
  N2: (_a, l) => diatomic("N", "N", l ?? 1.10, 3),
  Cl2: (_a, l) => diatomic("Cl", "Cl", l ?? 1.99, 1),
  F2: (_a, l) => diatomic("F", "F", l ?? 1.42, 1),
  HCl: (_a, l) => diatomic("H", "Cl", l ?? 1.27, 1, 0.18, -0.18),
  HF: (_a, l) => diatomic("H", "F", l ?? 0.92, 1, 0.41, -0.41),
  CO: (_a, l) => diatomic("C", "O", l ?? 1.13, 3, -0.1, 0.1),
  NO: (_a, l) => diatomic("N", "O", l ?? 1.15, 2.5),
  NaCl: (_a, l) => diatomic("Na", "Cl", l ?? 2.36, 1, 1, -1, "ionic"),
  MgO: (_a, l) => diatomic("Mg", "O", l ?? 1.96, 1, 2, -2, "ionic"),
  "OH-": (_a, l) => diatomic("O", "H", l ?? 0.97, 1, -1, 0),
  H2O: (a, l) => triatomic("O", "H", l ?? 0.958, a ?? 104.5 * DEG, 1, -0.66, 0.33),
  CO2: (a, l) => triatomic("C", "O", l ?? 1.16, a ?? Math.PI, 2, 0.70, -0.35),
  SO2: (a, l) => triatomic("S", "O", l ?? 1.43, a ?? 119.5 * DEG, 1.5, 0.60, -0.30),
  O3: (a, l) => {
    const L = l ?? 1.28;
    const h = (a ?? 116.8 * DEG) / 2;
    return {
      atoms: [
        { id: "O1", element: "O", at: [0, 0, 0], charge: 0.3 },
        { id: "O2", element: "O", at: [-L * Math.sin(h), -L * Math.cos(h), 0], charge: -0.15 },
        { id: "O3", element: "O", at: [L * Math.sin(h), -L * Math.cos(h), 0], charge: -0.15 },
      ],
      bonds: [
        { from: "O1", to: "O2", order: 1.5 },
        { from: "O1", to: "O3", order: 1.5 },
      ],
    };
  },
  H2S: (a, l) => triatomic("S", "H", l ?? 1.34, a ?? 92.1 * DEG, 1, -0.24, 0.12),
  NH3: (a, l) => pyramid("N", "H", l ?? 1.012, a ?? 107.0 * DEG, -0.84, 0.28),
  "H3O+": (a, l) => pyramid("O", "H", l ?? 0.97, a ?? 113.0 * DEG, 0.25, 0.25),
  CH4: (_a, l) => tetrahedral("C", "H", l ?? 1.09, -0.20, 0.05),
  "NH4+": (_a, l) => tetrahedral("N", "H", l ?? 1.02, 0.2, 0.2),
  BF3: (_a, l) => {
    const L = l ?? 1.31;
    const fs: MolAtom[] = [0, 1, 2].map((k) => {
      const th = Math.PI / 2 + (k * 2 * Math.PI) / 3;
      return { id: `F${k + 1}`, element: "F", at: [L * Math.cos(th), L * Math.sin(th), 0], charge: -0.3 };
    });
    return {
      atoms: [{ id: "B", element: "B", at: [0, 0, 0], charge: 0.9 }, ...fs],
      bonds: fs.map((a) => ({ from: "B", to: a.id, order: 1 })),
    };
  },
  CH2O: (_a, l) => {
    const s = l ? l / 1.21 : 1;
    const Lco = 1.21 * s;
    const Lch = 1.10 * s;
    const a = 60 * DEG;
    return {
      atoms: [
        { id: "C", element: "C", at: [0, 0, 0], charge: 0.30 },
        { id: "O", element: "O", at: [0, Lco, 0], charge: -0.40 },
        { id: "H1", element: "H", at: [-Lch * Math.sin(a), -Lch * Math.cos(a), 0], charge: 0.05 },
        { id: "H2", element: "H", at: [Lch * Math.sin(a), -Lch * Math.cos(a), 0], charge: 0.05 },
      ],
      bonds: [
        { from: "C", to: "O", order: 2 },
        { from: "C", to: "H1", order: 1 },
        { from: "C", to: "H2", order: 1 },
      ],
    };
  },
  C2H4: (_a, l) => {
    const s = l ? l / 1.34 : 1;
    const cc = 0.67 * s;
    const ch = 1.09 * s;
    const dx = ch * Math.cos(60 * DEG);
    const dy = ch * Math.sin(60 * DEG);
    return {
      atoms: [
        { id: "C1", element: "C", at: [-cc, 0, 0] },
        { id: "C2", element: "C", at: [cc, 0, 0] },
        { id: "H1", element: "H", at: [-cc - dx, dy, 0] },
        { id: "H2", element: "H", at: [-cc - dx, -dy, 0] },
        { id: "H3", element: "H", at: [cc + dx, dy, 0] },
        { id: "H4", element: "H", at: [cc + dx, -dy, 0] },
      ],
      bonds: [
        { from: "C1", to: "C2", order: 2 },
        { from: "C1", to: "H1", order: 1 },
        { from: "C1", to: "H2", order: 1 },
        { from: "C2", to: "H3", order: 1 },
        { from: "C2", to: "H4", order: 1 },
      ],
    };
  },
  C2H2: (_a, l) => {
    const s = l ? l / 1.20 : 1;
    const cc = 0.60 * s;
    const ch = 1.06 * s;
    return {
      atoms: [
        { id: "C1", element: "C", at: [-cc, 0, 0] },
        { id: "C2", element: "C", at: [cc, 0, 0] },
        { id: "H1", element: "H", at: [-cc - ch, 0, 0] },
        { id: "H2", element: "H", at: [cc + ch, 0, 0] },
      ],
      bonds: [
        { from: "C1", to: "C2", order: 3 },
        { from: "C1", to: "H1", order: 1 },
        { from: "C2", to: "H2", order: 1 },
      ],
    };
  },
  C2H6: (_a, l) => {
    const s = l ? l / 1.54 : 1;
    const cc = 0.77 * s;
    const ch = 1.09 * s;
    const dx = ch * (-Math.cos(TET));
    const rad = ch * Math.sin(TET);
    const atoms: MolAtom[] = [
      { id: "C1", element: "C", at: [-cc, 0, 0] },
      { id: "C2", element: "C", at: [cc, 0, 0] },
    ];
    const bonds: MolBond[] = [{ from: "C1", to: "C2", order: 1 }];
    for (let k = 0; k < 3; k++) {
      const p1 = 0.25 + (k * 2 * Math.PI) / 3;
      const p2 = p1 + Math.PI / 3; // staggered
      atoms.push({ id: `H${k + 1}`, element: "H", at: [-cc - dx, rad * Math.cos(p1), rad * Math.sin(p1)] });
      atoms.push({ id: `H${k + 4}`, element: "H", at: [cc + dx, rad * Math.cos(p2), rad * Math.sin(p2)] });
      bonds.push({ from: "C1", to: `H${k + 1}`, order: 1 });
      bonds.push({ from: "C2", to: `H${k + 4}`, order: 1 });
    }
    return { atoms, bonds };
  },
  C6H6: (_a, l) => {
    const s = l ? l / 1.39 : 1;
    const rc = 1.39 * s;
    const rh = rc + 1.09 * s;
    const atoms: MolAtom[] = [];
    const bonds: MolBond[] = [];
    for (let k = 0; k < 6; k++) {
      const th = (k * Math.PI) / 3;
      atoms.push({ id: `C${k + 1}`, element: "C", at: [rc * Math.cos(th), rc * Math.sin(th), 0] });
      atoms.push({ id: `H${k + 1}`, element: "H", at: [rh * Math.cos(th), rh * Math.sin(th), 0] });
    }
    for (let k = 0; k < 6; k++) {
      bonds.push({ from: `C${k + 1}`, to: `C${((k + 1) % 6) + 1}`, order: 1.5 });
      bonds.push({ from: `C${k + 1}`, to: `H${k + 1}`, order: 1 });
    }
    return { atoms, bonds };
  },
  SF6: (_a, l) => {
    const L = l ?? 1.56;
    const dirs: V3[] = [[L, 0, 0], [-L, 0, 0], [0, L, 0], [0, -L, 0], [0, 0, L], [0, 0, -L]];
    return {
      atoms: [{ id: "S", element: "S", at: [0, 0, 0] }, ...dirs.map((at, k) => ({ id: `F${k + 1}`, element: "F", at }))],
      bonds: dirs.map((_, k) => ({ from: "S", to: `F${k + 1}`, order: 1 })),
    };
  },
};

export const MOLECULES = Object.keys(MOL_BUILDERS);
const MOL_ALIAS: Record<string, string> = Object.assign(Object.create(null), {
  water: "H2O", methane: "CH4", ammonia: "NH3", oxygen: "O2", nitrogen: "N2", hydrogen: "H2",
  ethene: "C2H4", ethylene: "C2H4", ethyne: "C2H2", acetylene: "C2H2", ethane: "C2H6",
  benzene: "C6H6", salt: "NaCl", formaldehyde: "CH2O", ozone: "O3",
});
for (const k of MOLECULES) MOL_ALIAS[k.toLowerCase()] = k;
export const knownMolecule = (name: string): boolean => Object.hasOwn(MOL_ALIAS, name.trim().toLowerCase());

/** Builds a known molecule by formula/name, or lays out a custom atom/bond list. */
export function moleculeOf(raw: Props, p?: Props, e?: Env): MolData {
  const num = (f: Fn | undefined) => (f && e ? f(e) : undefined);
  const formula = typeof raw.formula === "string" ? raw.formula.trim() : "";
  if (formula) {
    const key = MOL_ALIAS[formula.toLowerCase()] ?? formula;
    const make = MOL_BUILDERS[key];
    if (make) {
      const a = num(p?.angle) ?? (typeof raw.angle === "number" ? raw.angle : undefined);
      const l = num(p?.length) ?? (typeof raw.length === "number" ? raw.length : undefined);
      return make(Number.isFinite(a) ? a : undefined, Number.isFinite(l) && l! > 1e-4 ? l : undefined);
    }
  }
  const rawAtoms = (raw.atoms ?? []) as Props[];
  const pAtoms = (p?.atoms ?? []) as Props[];
  const rawBonds = (raw.bonds ?? []) as Props[];
  const pBonds = (p?.bonds ?? []) as Props[];
  const seen = new Map<string, number>();
  const atoms: MolAtom[] = rawAtoms.map((ra, i) => {
    const el = elementOf(ra.element);
    const id = typeof ra.id === "string" && ra.id ? ra.id : uniqueId(el.symbol, seen);
    const pa = pAtoms[i];
    const at: V3 = pa?.at && e ? [pa.at[0](e), pa.at[1](e), pa.at[2](e)] : [NaN, NaN, NaN];
    const q = pa?.charge && e ? (pa.charge as Fn)(e) : typeof ra.charge === "number" ? ra.charge : undefined;
    return { id, element: el.symbol, at, charge: q };
  });
  const bonds: MolBond[] = rawBonds.map((rb, i) => {
    const pb = pBonds[i];
    const order = pb?.order && e ? (pb.order as Fn)(e) : typeof rb.order === "number" ? rb.order : 1;
    return { from: String(rb.from), to: String(rb.to), order, kind: rb.kind };
  });
  if (atoms.some((a) => !Number.isFinite(a.at[0]))) autoPlace(atoms, bonds);
  return { atoms, bonds };
}

function uniqueId(sym: string, seen: Map<string, number>): string {
  const n = (seen.get(sym) ?? 0) + 1;
  seen.set(sym, n);
  return n === 1 ? sym : `${sym}${n}`;
}

/** Places custom atoms that have no coordinates using covalent radii and clean VSEPR angles. */
function autoPlace(atoms: MolAtom[], bonds: MolBond[]): void {
  if (!atoms.length) return;
  const byId = new Map(atoms.map((a, i) => [a.id, i]));
  const adj: { to: number; order: number }[][] = atoms.map(() => []);
  for (const b of bonds) {
    const i = byId.get(b.from);
    const j = byId.get(b.to);
    if (i !== undefined && j !== undefined && i !== j) {
      adj[i].push({ to: j, order: b.order });
      adj[j].push({ to: i, order: b.order });
    }
  }
  const placed = atoms.map((a) => Number.isFinite(a.at[0]));
  // Start BFS from an already placed atom, or the atom with the most bonds
  let root = placed.findIndex(Boolean);
  if (root < 0) {
    root = 0;
    for (let i = 1; i < atoms.length; i++) if (adj[i].length > adj[root].length) root = i;
    atoms[root].at = [0, 0, 0];
    placed[root] = true;
  }
  const queue = atoms.map((_, i) => i).filter((i) => placed[i]);
  while (queue.length) {
    const u = queue.shift()!;
    const unplaced = adj[u].filter((nb) => !placed[nb.to]);
    const existing = adj[u].filter((nb) => placed[nb.to]);
    const total = adj[u].length;
    const back = existing.length ? unit(sub(atoms[existing[0].to].at, atoms[u].at)) : ([-1, 0, 0] as V3);
    const fwd: V3 = [-back[0], -back[1], -back[2]];
    const up: V3 = Math.abs(fwd[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1];
    const side = unit(cross(up, fwd));
    const elU = elementOf(atoms[u].element);
    unplaced.forEach((nb, idx) => {
      const elV = elementOf(atoms[nb.to].element);
      const scale = nb.order >= 2.5 ? 0.78 : nb.order >= 1.5 ? 0.87 : 1;
      const dist = Math.max(0.7, (elU.r + elV.r) * scale);
      let dir: V3;
      if (existing.length === 0) {
        if (total === 4) {
          const dirs: V3[] = [[0, 1, 0], [Math.sin(TET) * Math.cos(0.3), -1 / 3, Math.sin(TET) * Math.sin(0.3)], [Math.sin(TET) * Math.cos(0.3 + (2 * Math.PI) / 3), -1 / 3, Math.sin(TET) * Math.sin(0.3 + (2 * Math.PI) / 3)], [Math.sin(TET) * Math.cos(0.3 + (4 * Math.PI) / 3), -1 / 3, Math.sin(TET) * Math.sin(0.3 + (4 * Math.PI) / 3)]];
          dir = dirs[idx % 4];
        } else {
          const th = total === 2 ? idx * Math.PI : Math.PI / 2 + (idx * 2 * Math.PI) / Math.max(1, total);
          dir = [Math.cos(th), Math.sin(th), 0];
        }
      } else {
        const spread = total <= 2 ? 0 : total === 3 ? 60 * DEG : 54.7 * DEG;
        const k = unplaced.length === 1 ? 0 : (idx / (unplaced.length - 1)) * 2 - 1;
        const ang = k * spread;
        dir = unit([fwd[0] * Math.cos(ang) + side[0] * Math.sin(ang), fwd[1] * Math.cos(ang) + side[1] * Math.sin(ang), fwd[2] * Math.cos(ang) + side[2] * Math.sin(ang)]);
      }
      atoms[nb.to].at = [atoms[u].at[0] + dir[0] * dist, atoms[u].at[1] + dir[1] * dist, atoms[u].at[2] + dir[2] * dist];
      placed[nb.to] = true;
      queue.push(nb.to);
    });
  }
  let xOff = 1.8;
  for (let i = 0; i < atoms.length; i++) {
    if (!placed[i]) {
      atoms[i].at = [xOff, 0, 0];
      xOff += 1.6;
    }
  }
}

// ------------------------------------------------------------------ crystals

export const LATTICES = ["sc", "bcc", "fcc", "hcp", "NaCl", "diamond"] as const;
export type LatticeKind = (typeof LATTICES)[number];

export type CrystalSite = {
  at: V3;
  frac: V3;
  species: 0 | 1;
  onPlane: boolean;
  upper: boolean;
};

export type CrystalData = {
  kind: LatticeKind;
  a: number;
  sites: CrystalSite[];
  cellEdges: [V3, V3][];
  bonds: [number, number][];
  planePoly: V3[];
  planeCenter: V3;
  planeNormal: V3;
  slipVec: V3;
  coreAt?: V3;
  touchR: [number, number];
  half: V3;
};

const FCC_BASIS: V3[] = [[0, 0, 0], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5]];
const LATTICE_DEFAULTS: Record<LatticeKind, { el: string; other?: string; bonds: boolean }> = {
  sc: { el: "Fe", bonds: false },
  bcc: { el: "Fe", bonds: false },
  fcc: { el: "Cu", bonds: false },
  hcp: { el: "Mg", bonds: false },
  NaCl: { el: "Na", other: "Cl", bonds: true },
  diamond: { el: "C", bonds: true },
};

/** Generates a crystal lattice, its unit cell wireframe, chosen plane, and slip or dislocation. */
export function crystalData(raw: Props, p?: Props, e?: Env): CrystalData {
  const num = (f: Fn | undefined, rawVal: unknown, d: number) => (f && e ? f(e) : typeof rawVal === "number" ? rawVal : d);
  const kind = (LATTICES.includes(raw.kind) ? raw.kind : "fcc") as LatticeKind;
  const a = Math.max(0.2, num(p?.a, raw.a, 2));
  const cellsRaw: V3 = p?.cells && e ? [p.cells[0](e), p.cells[1](e), p.cells[2](e)] : Array.isArray(raw.cells) ? [Number(raw.cells[0] ?? 1), Number(raw.cells[1] ?? 1), Number(raw.cells[2] ?? 1)] : [1, 1, 1];
  const nx = clamp(Math.round(cellsRaw[0] || 1), 1, 6);
  const ny = clamp(Math.round(cellsRaw[1] || 1), 1, 6);
  const nz = clamp(Math.round(cellsRaw[2] || 1), 1, 6);

  const sites: CrystalSite[] = [];
  const seen = new Set<string>();
  const addSite = (at: V3, frac: V3, species: 0 | 1) => {
    const k = `${Math.round(at[0] * 1000)},${Math.round(at[1] * 1000)},${Math.round(at[2] * 1000)}`;
    if (seen.has(k)) return;
    seen.add(k);
    sites.push({ at, frac, species, onPlane: false, upper: false });
  };

  let cellEdges: [V3, V3][] = [];
  let touchR: [number, number] = [a * 0.5, a * 0.5];
  let bondMax = 0;
  let boxMin: V3 = [-nx * a * 0.5, -ny * a * 0.5, -nz * a * 0.5];
  let boxMax: V3 = [nx * a * 0.5, ny * a * 0.5, nz * a * 0.5];

  if (kind === "hcp") {
    const c = a * Math.sqrt(8 / 3);
    const s3 = Math.sqrt(3) / 2;
    touchR = [a * 0.5, a * 0.5];
    bondMax = a * 1.03;
    const isSingle = nx === 1 && ny === 1 && nz === 1;
    if (isSingle) {
      const y0 = -c / 2;
      const y1 = c / 2;
      const ring = (y: number, fy: number) => {
        addSite([0, y, 0], [0, fy, 0], 0);
        for (let k = 0; k < 6; k++) {
          const th = (k * Math.PI) / 3;
          addSite([a * Math.cos(th), y, a * Math.sin(th)], [Math.cos(th), fy, Math.sin(th)], 0);
        }
      };
      ring(y0, 0);
      ring(y1, 1);
      const rB = a / Math.sqrt(3);
      for (let k = 0; k < 3; k++) {
        const th = Math.PI / 6 + (k * 2 * Math.PI) / 3;
        addSite([rB * Math.cos(th), 0, rB * Math.sin(th)], [rB * Math.cos(th) / a, 0.5, rB * Math.sin(th) / a], 0);
      }
      const hex = (y: number): V3[] => Array.from({ length: 6 }, (_, k) => [a * Math.cos((k * Math.PI) / 3), y, a * Math.sin((k * Math.PI) / 3)]);
      const bot = hex(y0);
      const top = hex(y1);
      for (let k = 0; k < 6; k++) {
        cellEdges.push([bot[k], bot[(k + 1) % 6]], [top[k], top[(k + 1) % 6]], [bot[k], top[k]]);
      }
      boxMin = [-a, y0, -a * s3];
      boxMax = [a, y1, a * s3];
    } else {
      const cx = (nx + nz * 0.5) * a * 0.5;
      const cy = ny * c * 0.5;
      const cz = nz * a * s3 * 0.5;
      const toW = (u: number, v: number, w: number): V3 => [(u + w * 0.5) * a - cx, v * c - cy, w * a * s3 - cz];
      for (let ix = 0; ix <= nx; ix++) for (let iy = 0; iy <= ny; iy++) for (let iz = 0; iz <= nz; iz++) {
        addSite(toW(ix, iy, iz), [ix, iy, iz], 0);
        if (ix < nx && iy < ny && iz < nz) addSite(toW(ix + 1 / 3, iy + 0.5, iz + 1 / 3), [ix + 1 / 3, iy + 0.5, iz + 1 / 3], 0);
      }
      const c0 = toW(0, 0, 0);
      const corners = (u: number, v: number, w: number) => toW(u, v, w);
      cellEdges = [
        [c0, corners(1, 0, 0)], [c0, corners(0, 1, 0)], [c0, corners(0, 0, 1)],
        [corners(1, 0, 0), corners(1, 1, 0)], [corners(1, 0, 0), corners(1, 0, 1)],
        [corners(0, 1, 0), corners(1, 1, 0)], [corners(0, 1, 0), corners(0, 1, 1)],
        [corners(0, 0, 1), corners(1, 0, 1)], [corners(0, 0, 1), corners(0, 1, 1)],
        [corners(1, 1, 0), corners(1, 1, 1)], [corners(1, 0, 1), corners(1, 1, 1)], [corners(0, 1, 1), corners(1, 1, 1)],
      ];
      boxMin = [Math.min(...sites.map((s) => s.at[0])), -cy, -cz];
      boxMax = [Math.max(...sites.map((s) => s.at[0])), cy, cz];
    }
  } else {
    const ox = -nx * a * 0.5;
    const oy = -ny * a * 0.5;
    const oz = -nz * a * 0.5;
    const toW = (u: number, v: number, w: number): V3 => [ox + u * a, oy + v * a, oz + w * a];
    const basis: [V3, 0 | 1][] =
      kind === "sc" ? [[[0, 0, 0], 0]] :
      kind === "bcc" ? [[[0, 0, 0], 0], [[0.5, 0.5, 0.5], 0]] :
      kind === "fcc" ? FCC_BASIS.map((b) => [b, 0]) :
      kind === "NaCl" ? [
        ...FCC_BASIS.map((b): [V3, 0 | 1] => [b, 0]),
        [[0.5, 0, 0], 1], [[0, 0.5, 0], 1], [[0, 0, 0.5], 1], [[0.5, 0.5, 0.5], 1],
      ] : [
        ...FCC_BASIS.map((b): [V3, 0 | 1] => [b, 0]),
        [[0.25, 0.25, 0.25], 0], [[0.75, 0.75, 0.25], 0], [[0.75, 0.25, 0.75], 0], [[0.25, 0.75, 0.75], 0],
      ];

    for (let ix = 0; ix <= nx; ix++) for (let iy = 0; iy <= ny; iy++) for (let iz = 0; iz <= nz; iz++) {
      for (const [b, sp] of basis) {
        const u = ix + b[0];
        const v = iy + b[1];
        const w = iz + b[2];
        if (u <= nx + 1e-6 && v <= ny + 1e-6 && w <= nz + 1e-6) addSite(toW(u, v, w), [u, v, w], sp);
      }
    }
    const p0 = (u: number, v: number, w: number) => toW(u, v, w);
    cellEdges = [
      [p0(0, 0, 0), p0(1, 0, 0)], [p0(0, 0, 0), p0(0, 1, 0)], [p0(0, 0, 0), p0(0, 0, 1)],
      [p0(1, 0, 0), p0(1, 1, 0)], [p0(1, 0, 0), p0(1, 0, 1)],
      [p0(0, 1, 0), p0(1, 1, 0)], [p0(0, 1, 0), p0(0, 1, 1)],
      [p0(0, 0, 1), p0(1, 0, 1)], [p0(0, 0, 1), p0(0, 1, 1)],
      [p0(1, 1, 0), p0(1, 1, 1)], [p0(1, 0, 1), p0(1, 1, 1)], [p0(0, 1, 1), p0(1, 1, 1)],
    ];
    touchR =
      kind === "sc" ? [a * 0.5, a * 0.5] :
      kind === "bcc" ? [a * Math.sqrt(3) / 4, a * Math.sqrt(3) / 4] :
      kind === "fcc" ? [a * Math.SQRT2 / 4, a * Math.SQRT2 / 4] :
      kind === "NaCl" ? [a * 0.21, a * 0.29] :
      [a * Math.sqrt(3) / 8, a * Math.sqrt(3) / 8];
    bondMax =
      kind === "diamond" ? a * Math.sqrt(3) / 4 * 1.05 :
      kind === "NaCl" ? a * 0.5 * 1.05 :
      kind === "bcc" ? a * Math.sqrt(3) / 2 * 1.05 :
      kind === "fcc" ? a * Math.SQRT2 / 2 * 1.05 : a * 1.05;
  }

  const bonds: [number, number][] = [];
  const showBonds = raw.bonds !== undefined ? !!raw.bonds : LATTICE_DEFAULTS[kind].bonds;
  if (showBonds && bondMax > 0) {
    const b2 = bondMax * bondMax;
    for (let i = 0; i < sites.length; i++) {
      for (let j = i + 1; j < sites.length; j++) {
        if (kind === "NaCl" && sites[i].species === sites[j].species) continue;
        const d = sub(sites[j].at, sites[i].at);
        const l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
        if (l2 > 1e-6 && l2 <= b2) bonds.push([i, j]);
      }
    }
  }

  const hasPlane = raw.plane !== undefined;
  let planeNormal: V3 = [0, 1, 0];
  let planeD = 0;
  let planePoly: V3[] = [];
  let planeCenter: V3 = [0, 0, 0];

  if (hasPlane) {
    const hkl: V3 = p?.plane && e ? [p.plane[0](e), p.plane[1](e), p.plane[2](e)] : (raw.plane as number[]).map(Number) as V3;
    const rawN: V3 = kind === "hcp" ? [hkl[0], hkl[2], hkl[1]] : hkl;
    if (len(rawN) > 1e-6) {
      planeNormal = unit(rawN);
      const levels = uniqueSorted(sites.map((s) => dot(planeNormal, s.at)));
      const midVal = (dot(planeNormal, boxMin) + dot(planeNormal, boxMax)) * 0.5;
      const singleTextbook = kind !== "hcp" && nx === 1 && ny === 1 && nz === 1 && hkl[0] >= 0 && hkl[1] >= 0 && hkl[2] >= 0;
      const want = singleTextbook ? dot(planeNormal, boxMin) + a / len(rawN) : midVal;
      const inner = levels.length > 2 ? levels.slice(1, -1) : levels;
      planeD = inner.reduce((best, v) => (Math.abs(v - want) < Math.abs(best - want) ? v : best), inner[0] ?? 0);
      for (const s of sites) {
        const dist = dot(planeNormal, s.at) - planeD;
        if (Math.abs(dist) < a * 0.04) s.onPlane = true;
        if (dist > a * 0.04) s.upper = true;
      }
      planePoly = kind === "hcp" && nx === 1 && ny === 1 && nz === 1 && Math.abs(planeNormal[1]) > 0.99
        ? Array.from({ length: 6 }, (_, k): V3 => [a * Math.cos((k * Math.PI) / 3), planeD * Math.sign(planeNormal[1]), a * Math.sin((k * Math.PI) / 3)])
        : clipPlaneToBox(planeNormal, planeD, boxMin, boxMax);
      if (planePoly.length) {
        planeCenter = planePoly.reduce<V3>((acc, q) => [acc[0] + q[0] / planePoly.length, acc[1] + q[1] / planePoly.length, acc[2] + q[2] / planePoly.length], [0, 0, 0]);
      }
    }
  } else {
    const levels = uniqueSorted(sites.map((s) => s.at[1]));
    planeD = levels.length > 1 ? levels[Math.floor((levels.length - 1) / 2)] + a * 0.01 : 0;
    for (const s of sites) if (s.at[1] > planeD) s.upper = true;
  }

  let slipVec = defaultSlipVec(kind, a, planeNormal);
  if (raw.slipDir !== undefined) {
    const sv: V3 = p?.slipDir && e ? [p.slipDir[0](e), p.slipDir[1](e), p.slipDir[2](e)] : (raw.slipDir as number[]).map(Number) as V3;
    const rawS: V3 = kind === "hcp" ? [sv[0], sv[2], sv[1]] : sv;
    const proj: V3 = [rawS[0] - planeNormal[0] * dot(rawS, planeNormal), rawS[1] - planeNormal[1] * dot(rawS, planeNormal), rawS[2] - planeNormal[2] * dot(rawS, planeNormal)];
    const d = len(proj) > 1e-6 ? unit(proj) : unit(rawS);
    const bLen = shortestRepeat(kind, a, d);
    slipVec = [d[0] * bLen, d[1] * bLen, d[2] * bLen];
  }

  const slipVal = num(p?.slip, raw.slip, 0);
  const liftVal = num(p?.lift, raw.lift, 0);
  const hasDisl = raw.dislocation !== undefined;
  let coreAt: V3 | undefined;

  if (hasDisl) {
    const pos = num(p?.dislocation, raw.dislocation, 0.5);
    const bLen = len(slipVec) || a;
    const bHat = unit(slipVec);
    const projs = sites.map((s) => dot(s.at, bHat));
    const sMin = Math.min(...projs);
    const sMax = Math.max(...projs);
    const xCore = mix(sMin - bLen * 0.35, sMax + bLen * 0.35, pos);
    const wCore = bLen * 0.52;
    const aboveDists = sites.filter((s) => s.upper).map((s) => dot(planeNormal, s.at) - planeD);
    const gap = aboveDists.length ? Math.min(...aboveDists) : a * 0.5;
    const cutD = planeD + gap * 0.5;
    const cAlongB = dot(planeCenter, bHat);
    const cAlongN = dot(planeCenter, planeNormal);
    coreAt = [
      planeCenter[0] + bHat[0] * (xCore - cAlongB) + planeNormal[0] * (cutD - cAlongN),
      planeCenter[1] + bHat[1] * (xCore - cAlongB) + planeNormal[1] * (cutD - cAlongN),
      planeCenter[2] + bHat[2] * (xCore - cAlongB) + planeNormal[2] * (cutD - cAlongN),
    ];
    for (const s of sites) {
      const xi = dot(s.at, bHat) - xCore;
      const eta = dot(s.at, planeNormal) - cutD;
      if (eta > 0) {
        const frac = 0.5 - Math.atan(xi / (wCore + 0.35 * eta)) / Math.PI;
        const u = bLen * frac;
        const bump = liftVal * a * Math.exp(-(xi * xi) / (wCore * wCore * 1.4));
        s.at = [s.at[0] + bHat[0] * u + planeNormal[0] * bump, s.at[1] + bHat[1] * u + planeNormal[1] * bump, s.at[2] + bHat[2] * u + planeNormal[2] * bump];
      } else {
        const relax = -0.12 * bLen * (xi * wCore) / (xi * xi + eta * eta + wCore * wCore);
        s.at = [s.at[0] + bHat[0] * relax, s.at[1] + bHat[1] * relax, s.at[2] + bHat[2] * relax];
      }
    }
  } else if (Math.abs(slipVal) > 1e-6 || Math.abs(liftVal) > 1e-6) {
    const dx = slipVec[0] * slipVal + planeNormal[0] * liftVal * a;
    const dy = slipVec[1] * slipVal + planeNormal[1] * liftVal * a;
    const dz = slipVec[2] * slipVal + planeNormal[2] * liftVal * a;
    for (const s of sites) {
      if (s.upper) s.at = [s.at[0] + dx, s.at[1] + dy, s.at[2] + dz];
    }
  }

  const half: V3 = [(boxMax[0] - boxMin[0]) * 0.5, (boxMax[1] - boxMin[1]) * 0.5, (boxMax[2] - boxMin[2]) * 0.5];
  return { kind, a, sites, cellEdges, bonds, planePoly, planeCenter, planeNormal, slipVec, coreAt, touchR, half };
}

function uniqueSorted(xs: number[]): number[] {
  const s = [...xs].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of s) if (!out.length || v - out[out.length - 1] > 1e-4) out.push(v);
  return out;
}

function defaultSlipVec(kind: LatticeKind, a: number, n: V3): V3 {
  const candidates: V3[] =
    kind === "fcc" || kind === "NaCl" || kind === "diamond"
      ? [[0.5, -0.5, 0], [0.5, 0, -0.5], [0, 0.5, -0.5], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5], [1, 0, 0], [0, 1, 0], [0, 0, 1]]
      : kind === "bcc"
        ? [[0.5, -0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1, 0, 0], [0, 1, 0], [0, 0, 1]]
        : [[1, 0, 0], [0.5, 0, Math.sqrt(3) / 2], [0, 0, 1], [0, 1, 0]];
  let best: V3 | null = null;
  let bestLen = Infinity;
  for (const c of candidates) {
    if (Math.abs(dot(c, n)) > 1e-4) continue;
    const l = len(c);
    if (l < bestLen - 1e-6) {
      bestLen = l;
      best = c;
    }
  }
  if (best) return [best[0] * a, best[1] * a, best[2] * a];
  const up: V3 = Math.abs(n[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
  const d = unit(cross(n, up));
  return [d[0] * a, d[1] * a, d[2] * a];
}

function shortestRepeat(kind: LatticeKind, a: number, dir: V3): number {
  const candidates: V3[] =
    kind === "fcc" || kind === "NaCl" || kind === "diamond"
      ? [[0.5, -0.5, 0], [0.5, 0, -0.5], [0, 0.5, -0.5], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5], [1, 0, 0], [0, 1, 0], [0, 0, 1]]
      : kind === "bcc"
        ? [[0.5, -0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1, 0, 0], [0, 1, 0], [0, 0, 1]]
        : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (const c of candidates) {
    if (Math.abs(dot(unit(c), dir)) > 0.995) return len(c) * a;
  }
  return a;
}

function clipPlaneToBox(n: V3, d: number, mn: V3, mx: V3): V3[] {
  const corners: V3[] = [];
  for (let i = 0; i < 8; i++) corners.push([i & 1 ? mx[0] : mn[0], i & 2 ? mx[1] : mn[1], i & 4 ? mx[2] : mn[2]]);
  const edges: [number, number][] = [
    [0, 1], [2, 3], [4, 5], [6, 7],
    [0, 2], [1, 3], [4, 6], [5, 7],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const pts: V3[] = [];
  const pushUnique = (q: V3) => {
    if (!pts.some((p) => len(sub(p, q)) < 1e-4)) pts.push(q);
  };
  for (const [i, j] of edges) {
    const a = corners[i];
    const b = corners[j];
    const da = dot(n, a) - d;
    const db = dot(n, b) - d;
    if (Math.abs(da) < 1e-5) pushUnique(a);
    if (Math.abs(db) < 1e-5) pushUnique(b);
    if ((da > 1e-5 && db < -1e-5) || (da < -1e-5 && db > 1e-5)) {
      const t = da / (da - db);
      pushUnique([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  if (pts.length < 3) return [];
  const center: V3 = pts.reduce<V3>((acc, q) => [acc[0] + q[0] / pts.length, acc[1] + q[1] / pts.length, acc[2] + q[2] / pts.length], [0, 0, 0]);
  const ref: V3 = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const u = unit(cross(ref, n));
  const v = cross(n, u);
  pts.sort((a, b) => Math.atan2(dot(sub(a, center), v), dot(sub(a, center), u)) - Math.atan2(dot(sub(b, center), v), dot(sub(b, center), u)));
  return pts;
}

// ------------------------------------------------------------------ ports

const CARDINAL: Record<string, V3> = { left: [-1, 0, 0], right: [1, 0, 0], top: [0, 1, 0], bottom: [0, -1, 0] };

/** Valid port names of a chemistry/materials node, for validation and hints. */
export function matterPorts(type: string, raw: Props): string[] {
  switch (type) {
    case "atom": return ["left", "right", "top", "bottom"];
    case "bond": return ["from", "to", "mid"];
    case "molecule": {
      const m = moleculeOf(raw);
      return [...m.atoms.map((a) => a.id), "mid"];
    }
    case "shells": return ["inner", "outer", "valence", "left", "right", "top", "bottom"];
    case "crystal": return ["plane", "core", "cell", "left", "right", "top", "bottom"];
    default: return [];
  }
}

/** Local position, outward direction, and optional atom radius of a node or its port. */
export function matterPortOf(type: string, p: Props, raw: Props, e: Env, port?: string): MatterEnd | null {
  const num = (f: Fn | undefined, d: number) => (f ? f(e) : d);
  switch (type) {
    case "atom": {
      const el = elementOf(raw.element);
      const q = num(p.charge, 0);
      const r = num(p.r, atomRadius(el, q));
      if (!port) return { at: [0, 0, 0], r };
      const d = CARDINAL[port];
      return d ? { at: [d[0] * r, d[1] * r, 0], out: d, r: 0 } : null;
    }
    case "bond": return null;
    case "molecule": {
      const m = moleculeOf(raw, p, e);
      if (!port) return { at: [0, 0, 0] };
      if (port === "mid") {
        const rest = m.atoms.length > 2 ? m.atoms.slice(1) : m.atoms;
        const c = rest.reduce<V3>((acc, a) => [acc[0] + a.at[0] / rest.length, acc[1] + a.at[1] / rest.length, acc[2] + a.at[2] / rest.length], [0, 0, 0]);
        return { at: c };
      }
      const hit = m.atoms.find((a) => a.id === port);
      if (!hit) return null;
      const el = elementOf(hit.element);
      return { at: hit.at, r: atomRadius(el, hit.charge ?? 0) };
    }
    case "shells": {
      const { r0, step, counts, spin } = shellMetrics(raw, p, e);
      const outer = r0 + Math.max(0, counts.length - 1) * step;
      if (!port) return { at: [0, 0, 0], r: outer };
      if (port === "inner") return { at: [0, r0, 0], out: [0, 1, 0] };
      if (port === "outer") return { at: [outer, 0, 0], out: [1, 0, 0] };
      if (port === "valence") {
        const ang = Math.PI / 2 - spin;
        const dir: V3 = [Math.cos(ang), Math.sin(ang), 0];
        return { at: [dir[0] * outer, dir[1] * outer, 0], out: dir };
      }
      const d = CARDINAL[port];
      return d ? { at: [d[0] * outer, d[1] * outer, 0], out: d } : null;
    }
    case "crystal": {
      const c = crystalData(raw, p, e);
      if (!port) return { at: [0, 0, 0] };
      if (port === "plane") return { at: c.planeCenter, out: c.planeNormal };
      if (port === "core") return { at: c.coreAt ?? c.planeCenter, out: unit(c.slipVec) };
      if (port === "cell") return { at: c.cellEdges[0]?.[0] ?? [0, 0, 0] };
      const d = CARDINAL[port];
      return d ? { at: [d[0] * c.half[0], d[1] * c.half[1], 0], out: d } : null;
    }
    default: return null;
  }
}

// ------------------------------------------------------------------ shared drawing helpers

const flatly = (color: RGB): Surface & { color: RGB } => ({ ...painted, glow: 1, color });
const atM = (q: V3): M4 => Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...q, 1);

/** Cached unit-radius flat disc in the xy plane, reused across all 2D atoms. */
const discGeo = (seg: number) => G.shape(`mdisc${seg}`, () => G.extrude(G.circle(0, 0, 1, seg), [], 0.008));

const RING_CACHE = new Map<number, P2[]>();
function unitRing(seg: number): P2[] {
  let pts = RING_CACHE.get(seg);
  if (!pts) {
    pts = [];
    for (let k = 0; k <= seg; k++) {
      const th = (k / seg) * Math.PI * 2;
      pts.push([Math.cos(th), Math.sin(th)]);
    }
    RING_CACHE.set(seg, pts);
  }
  return pts;
}

function ringPts(c: V3, r: number, seg: number, zOff = 0): number[] {
  const ring = unitRing(seg);
  const pts: number[] = [];
  for (let k = 0; k < ring.length; k++) {
    pts[k * 3] = c[0] + ring[k][0] * r;
    pts[k * 3 + 1] = c[1] + ring[k][1] * r;
    pts[k * 3 + 2] = c[2] + zOff;
  }
  return pts;
}

function atomColor(el: ElementInfo, kit: MatterKit, tone?: Tone): RGB {
  if (kit.shade) return kit.shade;
  if (tone) return kit.theme.tones[tone];
  return kit.theme.dark ? onDark(el.color) : el.color;
}

function atomSurface(el: ElementInfo): Surface {
  return el.metal ? { rough: 0.30, metal: 0.68, glow: 0 } : { rough: 0.40, metal: 0.04, glow: 0.05 };
}

/** Draws one atom ball (3D) or outlined disc (2D), plus optional symbol and charge mark. */
function drawOneAtom(
  kit: MatterKit,
  pos: V3,
  el: ElementInfo,
  r: number,
  charge: number,
  opts: { showSymbol: boolean; showCharge: boolean; tone?: Tone; alpha?: number; keyPrefix: string; chargeDir?: P2 },
): void {
  const alpha = opts.alpha ?? kit.alpha;
  if (alpha < 0.004 || !(r > 1e-5)) return;
  const { flat, sides, theme } = kit;
  const solid = alpha * (1 - flat);
  const drawn = alpha * flat;
  const col = atomColor(el, kit, opts.tone);

  if (solid > 0.004) {
    // One atom that fills the picture must not show corners
    kit.put(G.ball(sides(14, r > kit.u * 12 ? 64 : 32)), scaled(mul(kit.m, atM(pos)), 2 * r, 2 * r, 2 * r), solid, 0, atomSurface(el), col);
  }
  if (drawn > 0.004) {
    const fillCol = theme.dark ? col : mixColor(col, [1, 1, 1], el.symbol === "C" ? 0.25 : 0.14);
    kit.put(discGeo(sides(20, 36)), scaled(mul(kit.m, atM(pos)), r, r, 1), drawn, 0, flatly(fillCol), fillCol);
    kit.line(ringPts(pos, r, sides(24, 40), 0.012), drawn, 1.8, "ink");
  }

  const qInfo = opts.showCharge ? chargeText(charge) : null;
  if (qInfo) {
    const qTone: Tone = qInfo.sign > 0 ? "hot" : "cold";
    const haloR = r * 1.18;
    const ringAlpha = (qInfo.partial ? 0.65 : 0.9) * alpha;
    if (drawn > 0.004) {
      const nArc = 14;
      for (let k = 0; k < nArc; k++) {
        const a0 = (k / nArc) * Math.PI * 2;
        const a1 = ((k + 0.55) / nArc) * Math.PI * 2;
        const aM = (a0 + a1) / 2;
        kit.line([
          pos[0] + Math.cos(a0) * haloR, pos[1] + Math.sin(a0) * haloR, pos[2] + 0.015,
          pos[0] + Math.cos(aM) * haloR, pos[1] + Math.sin(aM) * haloR, pos[2] + 0.015,
          pos[0] + Math.cos(a1) * haloR, pos[1] + Math.sin(a1) * haloR, pos[2] + 0.015,
        ], ringAlpha * flat, 1.5, qTone);
      }
    }
    else if (solid > 0.004) {
      const key = `qhalo${sides(16, 28)},${haloR.toFixed(3)}`;
      const tube = Math.max(0.016, r * 0.055);
      const pts3 = unitRing(sides(16, 28)).slice(0, -1).map(([x, y]): V3 => [x * haloR, y * haloR, 0]);
      kit.put(G.shape(key, () => G.wire(pts3, sides(6, 10), tube, true)), mul(kit.m, atM(pos)), solid * 0.6, 0, { ...painted, glow: 0.45 }, theme.tones[qTone]);
    }
  }

  const zText = pos[2] + (flat > 0.5 ? 0.025 : r * 1.05);
  if (opts.showSymbol) {
    const text = qInfo && !qInfo.partial ? `${el.symbol}${qInfo.text}` : el.symbol;
    const tone: Tone = qInfo && !qInfo.partial ? (qInfo.sign > 0 ? "hot" : "cold") : "ink";
    kit.say([pos[0], pos[1], zText], text, "center", tone, `${opts.keyPrefix}s`, alpha);
  }
  if (qInfo && (qInfo.partial || !opts.showSymbol)) {
    const qTone: Tone = qInfo.sign > 0 ? "hot" : "cold";
    if (!opts.showSymbol) {
      kit.say([pos[0], pos[1], zText], qInfo.text, "center", qTone, `${opts.keyPrefix}q`, alpha);
    } else {
      const dir = opts.chargeDir ?? (qInfo.sign > 0 ? [0, -1] : [0, 1]);
      const side = Math.abs(dir[0]) > Math.abs(dir[1]) ? (dir[0] > 0 ? "right" : "left") : (dir[1] > 0 ? "top" : "bottom");
      const dist = r * 1.24;
      kit.say([pos[0] + dir[0] * dist, pos[1] + dir[1] * dist, zText], qInfo.text, side, qTone, `${opts.keyPrefix}q`, alpha);
    }
  }
}

function mixColor(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Draws one bond (single, double, triple, partial, hydrogen, or ionic) between two 3D points. */
function drawOneBond(
  kit: MatterKit,
  a: V3,
  b: V3,
  order: number,
  kind: "covalent" | "hydrogen" | "ionic",
  opts: { rA: number; rB: number; rodR?: number; tone?: Tone; alpha?: number },
): void {
  const alpha = opts.alpha ?? kit.alpha;
  if (alpha < 0.004 || !(order > 0.02)) return;
  const d = sub(b, a);
  const L = len(d);
  if (!(L > 1e-5)) return;
  const dir = unit(d);
  const { flat, sides, theme } = kit;
  const solid = alpha * (1 - flat);
  const drawn = alpha * flat;

  const trimA = Math.min(opts.rA, L * 0.42);
  const trimB = Math.min(opts.rB, L * 0.42);
  const pA: V3 = [a[0] + dir[0] * trimA, a[1] + dir[1] * trimA, a[2] + dir[2] * trimA];
  const pB: V3 = [b[0] - dir[0] * trimB, b[1] - dir[1] * trimB, b[2] - dir[2] * trimB];
  const gap = len(sub(pB, pA));
  if (!(gap > 1e-4)) return;

  const ref: V3 = Math.abs(dir[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1];
  const perp = unit(cross(ref, dir));

  if (kind === "hydrogen" || kind === "ionic") {
    const strength = clamp(order, 0, 1);
    const tone: Tone = opts.tone ?? (kind === "hydrogen" ? "cold" : "muted");
    const col = kit.shade ?? theme.tones[tone];
    const aUse = alpha * (0.25 + 0.75 * strength);
    if (drawn > 0.004) {
      if (kind === "hydrogen") {
        const nDots = clamp(Math.round(gap / 0.20), 3, 12);
        const rDot = clamp((opts.rodR ?? 0.048) * 0.95, 0.036, 0.056);
        for (let k = 0; k < nDots; k++) {
          const f = (k + 0.5) / nDots;
          const q: V3 = [mix(pA[0], pB[0], f), mix(pA[1], pB[1], f), mix(pA[2], pB[2], f) + 0.008];
          kit.put(discGeo(12), scaled(mul(kit.m, atM(q)), rDot, rDot, 1), aUse * flat, 0, flatly(col), col);
        }
      } else {
        const nSeg = clamp(Math.round(gap / 0.26), 3, 10);
        for (let k = 0; k < nSeg; k++) {
          const f0 = (k + 0.18) / nSeg;
          const f1 = (k + 0.72) / nSeg;
          kit.line([mix(pA[0], pB[0], f0), mix(pA[1], pB[1], f0), mix(pA[2], pB[2], f0), mix(pA[0], pB[0], f1), mix(pA[1], pB[1], f1), mix(pA[2], pB[2], f1)], aUse * flat, 1.9, tone);
        }
      }
    }
    if (solid > 0.004) {
      const nDots = clamp(Math.round(gap / 0.19), 3, 14);
      const rDot = (opts.rodR ?? 0.05) * (kind === "hydrogen" ? 0.92 : 0.8) * (0.6 + 0.4 * strength);
      for (let k = 0; k < nDots; k++) {
        const f = (k + 0.5) / nDots;
        const q: V3 = [mix(pA[0], pB[0], f), mix(pA[1], pB[1], f), mix(pA[2], pB[2], f)];
        kit.put(G.ball(sides(8, 14)), scaled(mul(kit.m, atM(q)), 2 * rDot, 2 * rDot, 2 * rDot), aUse * (1 - flat), 0, painted, col);
      }
    }
    return;
  }

  const ord = clamp(order, 0, 3);
  const full = Math.floor(ord + 0.02);
  const part = ord - full > 0.02 ? ord - full : 0;
  const slots = Math.min(3, full + (part > 0 ? 1 : 0));
  const rodR = opts.rodR ?? (slots >= 3 ? 0.042 : slots === 2 ? 0.048 : 0.058);
  const spread = slots >= 3 ? rodR * 2.5 : rodR * 2.3;
  const col = kit.shade ?? (opts.tone ? theme.tones[opts.tone] : theme.dark ? onDark(materials.aluminium.color) : rgb("#767d82"));
  const surf: Surface = opts.tone || kit.shade ? painted : materials.aluminium;
  const lineTone: Tone = opts.tone ?? "ink";

  for (let i = 0; i < slots; i++) {
    const off = (i - (slots - 1) / 2) * spread;
    const isPartial = i >= full;
    const frac = isPartial ? clamp(part, 0, 1) : 1;
    const sA: V3 = [pA[0] + perp[0] * off, pA[1] + perp[1] * off, pA[2] + perp[2] * off];
    const sB: V3 = [pB[0] + perp[0] * off, pB[1] + perp[1] * off, pB[2] + perp[2] * off];
    const aLine = alpha * (isPartial ? 0.3 + 0.7 * frac : 1);

    if (drawn > 0.004) {
      if (isPartial) {
        const segs = clamp(Math.round(gap / 0.24), 3, 9);
        const pTone: Tone = opts.tone ?? "accent";
        for (let k = 0; k < segs; k++) {
          const f0 = (k + 0.14) / segs;
          const f1 = (k + 0.14 + 0.56 * (0.45 + 0.55 * frac)) / segs;
          kit.line([mix(sA[0], sB[0], f0), mix(sA[1], sB[1], f0), mix(sA[2], sB[2], f0), mix(sA[0], sB[0], f1), mix(sA[1], sB[1], f1), mix(sA[2], sB[2], f1)], aLine * flat, 2.2, pTone);
        }
      } else kit.line([...sA, ...sB], aLine * flat, slots >= 3 ? 1.8 : 2.3, lineTone);
    }
    if (solid > 0.004) {
      if (isPartial) {
        const segs = clamp(Math.round(gap / 0.22), 3, 10);
        const rDash = rodR * (0.65 + 0.35 * frac);
        const dashCol = opts.tone ? col : theme.tones.accent;
        for (let k = 0; k < segs; k++) {
          const f0 = (k + 0.15) / segs;
          const f1 = (k + 0.15 + 0.55 * (0.45 + 0.55 * frac)) / segs;
          const mid: V3 = [mix(sA[0], sB[0], (f0 + f1) / 2), mix(sA[1], sB[1], (f0 + f1) / 2), mix(sA[2], sB[2], (f0 + f1) / 2)];
          kit.put(G.rod(sides(8, 14)), mul(kit.m, along(mid, dir, 1, [2 * rDash, gap * (f1 - f0), 2 * rDash])), aLine * (1 - flat), 0, painted, dashCol);
        }
      } else {
        const eA: V3 = [a[0] + dir[0] * trimA * 0.55 + perp[0] * off, a[1] + dir[1] * trimA * 0.55 + perp[1] * off, a[2] + dir[2] * trimA * 0.55 + perp[2] * off];
        const eB: V3 = [b[0] - dir[0] * trimB * 0.55 + perp[0] * off, b[1] - dir[1] * trimB * 0.55 + perp[1] * off, b[2] - dir[2] * trimB * 0.55 + perp[2] * off];
        const mid: V3 = [(eA[0] + eB[0]) / 2, (eA[1] + eB[1]) / 2, (eA[2] + eB[2]) / 2];
        kit.put(G.rod(sides(10, 18)), mul(kit.m, along(mid, dir, 1, [2 * rodR, len(sub(eB, eA)), 2 * rodR])), aLine * (1 - flat), 0, surf, col);
      }
    }
  }
}

function shellMetrics(raw: Props, p: Props, e: Env) {
  const num = (f: Fn | undefined, d: number) => (f ? f(e) : d);
  const el = elementOf(raw.element);
  const q = num(p.charge, 0);
  const counts: number[] = p.counts
    ? (p.counts as Fn[]).map((f) => Math.max(0, f(e)))
    : shellsOf(el.z, q);
  const r0 = Math.max(0.15, num(p.r, 0.58));
  const step = Math.max(0.15, num(p.step, 0.42));
  const spin = num(p.run, 0);
  return { el, q, counts, r0, step, spin };
}

// ------------------------------------------------------------------ main drawer

export function drawMatter(type: string, p: Props, raw: Props, kit: MatterKit): void {
  const { e, theme, sides, flat, alpha } = kit;
  const num = (f: Fn | undefined, d: number) => (f ? f(e) : d);
  const v3 = (f: Fn[]) => [f[0](e), f[1](e), f[2](e)] as V3;
  const tone = raw.tone as Tone | undefined;

  if (type === "atom") {
    const el = elementOf(raw.element);
    const q = num(p.charge, 0);
    const r = num(p.r, atomRadius(el, q));
    drawOneAtom(kit, [0, 0, 0], el, r, q, {
      showSymbol: raw.symbol !== false,
      showCharge: true,
      tone,
      keyPrefix: "a",
    });
    const lift = r + 0.14;
    const side = (raw.side as string) ?? "right";
    const o = { left: [-1, 0], right: [1, 0], top: [0, 1], bottom: [0, -1] }[side] ?? [1, 0];
    kit.words([o[0] * lift, o[1] * lift, flat > 0.5 ? 0.03 : r], side);
    return;
  }

  if (type === "bond") {
    const from = v3(p.from);
    const to = v3(p.to);
    if (![...from, ...to].every(Number.isFinite)) return;
    const rA = (p.from as { r?: () => number | undefined }).r?.() ?? 0;
    const rB = (p.to as { r?: () => number | undefined }).r?.() ?? 0;
    const order = num(p.order, 1);
    const kind = (raw.kind as "covalent" | "hydrogen" | "ionic" | undefined) ?? "covalent";
    drawOneBond(kit, from, to, order, kind, { rA, rB, rodR: p.r ? num(p.r, 0.05) : undefined, tone });
    const lies = Math.abs(to[0] - from[0]) >= Math.abs(to[1] - from[1]);
    const side = (raw.side as string) ?? (lies ? "top" : "right");
    const slots = Math.min(3, Math.ceil(clamp(order, 0, 3) - 0.02));
    const pad = (slots > 1 ? 0.12 : 0.04) * (kind === "covalent" ? 1 : 0.5);
    const o = { left: [-1, 0], right: [1, 0], top: [0, 1], bottom: [0, -1] }[side] ?? [0, 1];
    const mid: V3 = [(from[0] + to[0]) / 2 + o[0] * pad, (from[1] + to[1]) / 2 + o[1] * pad, (from[2] + to[2]) / 2 + 0.05];
    kit.words(mid, side);
    return;
  }

  if (type === "molecule") {
    const m = moleculeOf(raw, p, e);
    const showSymbols = raw.symbols !== false;
    const showCharges = raw.charges !== undefined ? !!raw.charges : !!m.ionic;
    const byId = new Map(m.atoms.map((a) => [a.id, a]));
    const centroid = m.atoms.reduce<V3>((acc, a) => [acc[0] + a.at[0] / m.atoms.length, acc[1] + a.at[1] / m.atoms.length, acc[2] + a.at[2] / m.atoms.length], [0, 0, 0]);
    for (const b of m.bonds) {
      const a1 = byId.get(b.from);
      const a2 = byId.get(b.to);
      if (!a1 || !a2) continue;
      const r1 = atomRadius(elementOf(a1.element), a1.charge ?? 0);
      const r2 = atomRadius(elementOf(a2.element), a2.charge ?? 0);
      drawOneBond(kit, a1.at, a2.at, b.order, b.kind ?? "covalent", { rA: r1, rB: r2, tone });
    }
    m.atoms.forEach((a, idx) => {
      const el = elementOf(a.element);
      const q = a.charge ?? 0;
      const r = atomRadius(el, q);
      const outX = a.at[0] - centroid[0];
      const outY = a.at[1] - centroid[1];
      const outL = Math.hypot(outX, outY);
      const chargeDir: P2 = outL > 1e-4 ? [outX / outL, outY / outL] : [0, q < 0 ? 1 : -1];
      drawOneAtom(kit, a.at, el, r, q, {
        showSymbol: showSymbols,
        showCharge: showCharges || (raw.atoms !== undefined && a.charge !== undefined),
        keyPrefix: `m${idx}`,
        chargeDir,
      });
    });
    const hasTopCharge = showCharges && m.atoms.some((a) => {
      const qi = chargeText(a.charge ?? 0);
      if (!qi || !qi.partial) return false;
      const outY = a.at[1] - centroid[1];
      const outL = Math.hypot(a.at[0] - centroid[0], outY);
      return (outL > 1e-4 ? outY / outL : qi.sign < 0 ? 1 : -1) > 0.45;
    });
    const topY = Math.max(...m.atoms.map((a) => a.at[1] + atomRadius(elementOf(a.element), a.charge ?? 0)), 0);
    kit.words([centroid[0], topY + (hasTopCharge ? 0.62 : 0.22), 0.05], (raw.side as string) ?? "top");
    return;
  }

  if (type === "shells") {
    const { el, q, counts, r0, step, spin } = shellMetrics(raw, p, e);
    const solid = alpha * (1 - flat);
    const drawn = alpha * flat;
    const showValence = raw.valence !== false;
    const lastActive = counts.reduce((last, c, i) => (c > 0.02 ? i : last), -1);

    const rNuc = Math.min(r0 * 0.48, 0.30);
    if (raw.nucleus !== false) {
      drawOneAtom(kit, [0, 0, 0], el, rNuc, q, {
        showSymbol: true,
        showCharge: true,
        tone,
        keyPrefix: "n",
      });
    }

    const eRad = clamp(step * 0.17, 0.055, 0.095);
    const ringSeg = sides(28, 56);
    counts.forEach((count, s) => {
      if (count <= 0.01) return;
      const rs = r0 + s * step;
      const isValence = showValence && s === lastActive;
      const shellFade = clamp(count, 0, 1);
      const ringAlpha = alpha * shellFade * (isValence ? 0.92 : 0.55);
      const ringTone: Tone = isValence ? "ink" : "muted";
      const eTone: Tone = isValence ? "accent" : "cold";

      if (drawn > 0.004) {
        kit.line(ringPts([0, 0, 0], rs, ringSeg, 0.004), ringAlpha * flat, isValence ? 1.8 : 1.25, ringTone);
      }
      if (solid > 0.004) {
        const tube = isValence ? 0.018 : 0.012;
        const key = `sring${ringSeg},${rs.toFixed(3)},${tube.toFixed(3)}`;
        const pts3 = unitRing(ringSeg).slice(0, -1).map(([x, y]): V3 => [x * rs, y * rs, 0]);
        kit.put(G.shape(key, () => G.wire(pts3, sides(6, 10), tube, true)), kit.m, ringAlpha * (1 - flat), 0, painted, theme.tones[ringTone]);
      }

      const nDraw = Math.ceil(count - 1e-6);
      const phase = Math.PI / 2 - spin / (1 + s * 0.45);
      for (let k = 0; k < nDraw; k++) {
        const eAlpha = alpha * clamp(count - k, 0, 1);
        const th = phase - (k * 2 * Math.PI) / nDraw;
        const pos: V3 = [rs * Math.cos(th), rs * Math.sin(th), 0];
        const eCol = theme.tones[eTone];
        if (solid > 0.004) {
          kit.put(G.ball(sides(10, 18)), scaled(mul(kit.m, atM(pos)), 2 * eRad, 2 * eRad, 2 * eRad), eAlpha * (1 - flat), 0, { ...painted, glow: 0.3 }, eCol);
        }
        if (drawn > 0.004) {
          kit.put(discGeo(sides(14, 24)), scaled(mul(kit.m, atM([pos[0], pos[1], 0.01])), eRad, eRad, 1), eAlpha * flat, 0, flatly(eCol), eCol);
          kit.line(ringPts(pos, eRad, sides(14, 20), 0.016), eAlpha * flat, 1.2, "ink");
        }
      }
    });

    const outer = r0 + Math.max(0, counts.length - 1) * step;
    kit.words([0, outer + eRad + 0.16, 0.04], (raw.side as string) ?? "top");
    return;
  }

  if (type === "crystal") {
    const c = crystalData(raw, p, e);
    const defs = LATTICE_DEFAULTS[c.kind];
    const el0 = elementOf(raw.element ?? defs.el);
    const el1 = elementOf(raw.other ?? defs.other ?? "Cl");
    const packing = clamp(num(p.packing, 0.55), 0.15, 1.05);
    const r0 = c.touchR[0] * packing;
    const r1 = c.touchR[1] * packing;
    const solid = alpha * (1 - flat);
    const drawn = alpha * flat;

    if (raw.cell !== false) {
      const edgeR = Math.max(0.014, c.a * 0.012);
      const edgeCol = theme.tones.muted;
      for (const [a0, b0] of c.cellEdges) {
        if (drawn > 0.004) kit.line([...a0, ...b0], alpha * 0.7 * flat, 1.4, "muted");
        if (solid > 0.004) {
          const mid: V3 = [(a0[0] + b0[0]) / 2, (a0[1] + b0[1]) / 2, (a0[2] + b0[2]) / 2];
          kit.put(G.rod(sides(6, 10)), mul(kit.m, along(mid, sub(b0, a0), 1, [2 * edgeR, len(sub(b0, a0)), 2 * edgeR])), alpha * 0.65 * (1 - flat), 0, painted, edgeCol);
        }
      }
    }

    const bondR = Math.max(0.025, c.a * 0.026);
    for (const [i, j] of c.bonds) {
      const sA = c.sites[i];
      const sB = c.sites[j];
      const d = len(sub(sB.at, sA.at));
      if (d > c.a * 1.35) continue;
      drawOneBond(kit, sA.at, sB.at, 1, "covalent", { rA: sA.species ? r1 : r0, rB: sB.species ? r1 : r0, rodR: bondR, alpha: alpha * 0.85 });
    }

    if (c.planePoly.length >= 3) {
      const n = c.planeNormal;
      const ref: V3 = Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      const uAx = unit(cross(ref, n));
      const vAx = cross(n, uAx);
      const pts2: P2[] = c.planePoly.map((q) => [dot(sub(q, c.planeCenter), uAx), dot(sub(q, c.planeCenter), vAx)]);
      const planeM = mul(kit.m, Float64Array.of(...uAx, 0, ...vAx, 0, ...n, 0, ...c.planeCenter, 1));
      const key = `cplane|${pts2.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(";")}`;
      const pCol = theme.tones.accent;
      kit.put(G.shape(key, () => G.extrude(pts2, [], 0.014)), planeM, alpha * 0.24, 0, { ...painted, glow: 0.4 + 0.6 * flat }, pCol, true);
      const loopPts = [...c.planePoly, c.planePoly[0]].flat();
      kit.line(loopPts, alpha * 0.92, 2.2, "accent");
    }

    const zMin = Math.min(...c.sites.map((s) => s.at[2]));
    const zMax = Math.max(...c.sites.map((s) => s.at[2]));
    const zSpan = zMax - zMin;
    const planeTone: Tone | undefined = raw.plane !== undefined ? "accent" : undefined;
    for (const s of c.sites) {
      const el = s.species ? el1 : el0;
      const r = s.species ? r1 : r0;
      const depth = zSpan > 1e-4 ? (s.at[2] - zMin) / zSpan : 1;
      const col = s.onPlane && planeTone ? mixColor(atomColor(el, kit, tone), theme.tones[planeTone], 0.45) : atomColor(el, kit, tone);
      const aAtom = alpha * (flat > 0.5 ? 0.55 + 0.45 * depth : 1);
      if (solid > 0.004) {
        kit.put(G.ball(sides(10, 20)), scaled(mul(kit.m, atM(s.at)), 2 * r, 2 * r, 2 * r), alpha * (1 - flat), 0, atomSurface(el), col);
      }
      if (drawn > 0.004) {
        const fillCol = theme.dark ? col : mixColor(col, [1, 1, 1], 0.15 + 0.2 * (1 - depth));
        kit.put(discGeo(sides(14, 24)), scaled(mul(kit.m, atM(s.at)), r, r, 1), aAtom * flat, 0, flatly(fillCol), fillCol);
        kit.line(ringPts(s.at, r, sides(16, 24), 0.012), aAtom * flat, s.onPlane ? 2.1 : 1.4, s.onPlane ? "accent" : "ink");
      }
    }

    if (c.coreAt) {
      const bHat = unit(c.slipVec);
      const nHat = c.planeNormal;
      const sz = c.a * 0.34;
      const front = c.half[2] + r0 + 0.28;
      const p0: V3 = [c.coreAt[0], c.coreAt[1], Math.max(c.coreAt[2], front)];
      const L: V3 = [p0[0] - bHat[0] * sz, p0[1] - bHat[1] * sz, p0[2] - bHat[2] * sz];
      const R: V3 = [p0[0] + bHat[0] * sz, p0[1] + bHat[1] * sz, p0[2] + bHat[2] * sz];
      const T: V3 = [p0[0] + nHat[0] * sz * 1.15, p0[1] + nHat[1] * sz * 1.15, p0[2] + nHat[2] * sz * 1.15];
      if (drawn > 0.004) {
        kit.line([...L, ...R], alpha * flat, 3.4, "accent");
        kit.line([...p0, ...T], alpha * flat, 3.4, "accent");
      }
      if (solid > 0.004) {
        const barR = Math.max(0.03, c.a * 0.042);
        const col = theme.tones.accent;
        const mH: V3 = [(L[0] + R[0]) / 2, (L[1] + R[1]) / 2, (L[2] + R[2]) / 2];
        const mV: V3 = [(p0[0] + T[0]) / 2, (p0[1] + T[1]) / 2, (p0[2] + T[2]) / 2];
        kit.put(G.rod(10), mul(kit.m, along(mH, sub(R, L), 1, [2 * barR, len(sub(R, L)), 2 * barR])), alpha * (1 - flat), 0, { ...painted, glow: 0.45 }, col);
        kit.put(G.rod(10), mul(kit.m, along(mV, sub(T, p0), 1, [2 * barR, len(sub(T, p0)), 2 * barR])), alpha * (1 - flat), 0, { ...painted, glow: 0.45 }, col);
      }
    }

    kit.words([0, c.half[1] + Math.max(r0, r1) + 0.22, 0.05], (raw.side as string) ?? "top");
  }
}

// ------------------------------------------------------------------ the vocabulary

export const matters: Vocab = {
  name: "Matter",
  types: {
    atom: {
      doc: "One atom. The element sets its colour and relative size, and charge shows an ion or partial charge. Its ports are left, right, top and bottom.",
      fields: {
        element: req(f("string", 'Element symbol or name, such as "O", "H", "Na", "Cl", "Fe"')),
        r: expr("Radius. Relative to the element when left out"),
        charge: expr('Net or partial charge: 1 shows "+", -2 shows "2−", 0.35 shows "δ+", -0.7 shows "δ−"'),
        symbol: f("bool", "Shows the element symbol on the atom. true by default"),
        tone: one(TONES, "Overrides the element colour when a meaning matters more"),
        ...SHADE,
        side: side("Where its label stands"),
        opacity: expr("0 to 1"),
      },
      start: { element: "O", r: 0.14 },
    },
    bond: {
      doc: "A chemical bond between two atoms or places: single, double, triple, partly formed, hydrogen or ionic. Its ports are from, to and mid.",
      fields: {
        ...ENDS,
        order: expr("Bond order as a formula: 1 single, 2 double, 3 triple, 0 to 1 partly formed, 1.5 resonance. 1 by default"),
        kind: one(["covalent", "hydrogen", "ionic"], "covalent by default. hydrogen draws a dotted attraction"),
        r: expr("Radius of one rod in 3d"),
        tone: one(TONES),
        ...SHADE,
        side: side("Where its label stands"),
        opacity: expr("0 to 1"),
      },
      start: { order: 1 },
    },
    molecule: {
      doc: "A molecule with real bond lengths and angles, given by a known formula or a short list of atoms and bonds. Each atom id is a port, plus mid.",
      fields: {
        formula: f("string", 'Known molecule such as "H2O", "CO2", "CH4", "NH3", "O2", "N2", "C2H4", "C2H2", "C2H6", "C6H6", "HCl", "HF", "NaCl", "MgO", "BF3", "SO2", "CH2O", "SF6"'),
        atoms: list(obj({ id: f("string", "Name for bonds and ports"), element: req(f("string", "Element symbol or name")), at: vec("Position; worked out from bonds when left out"), charge: expr("Net or partial charge") }), "Custom atoms when formula is not used", { min: 1 }),
        bonds: list(obj({ from: req(f("string", "Atom id")), to: req(f("string", "Other atom id")), order: expr("1 single, 2 double, 3 triple, 0 to 1 partly formed"), kind: one(["covalent", "hydrogen", "ionic"]) }), "Bonds between custom atoms"),
        angle: expr("Overrides the main bond angle in radians, for triatomic or pyramidal molecules such as H2O or NH3"),
        length: expr("Overrides the bond length in Angstroms"),
        charges: f("bool", "Shows partial or ionic charge marks on a known molecule. true for ionic pairs, false otherwise"),
        symbols: f("bool", "Shows element symbols on the atoms. true by default"),
        tone: one(TONES),
        side: side("Where its label stands"),
        opacity: expr("0 to 1"),
      },
      oneOf: [["formula", "atoms"]], start: { formula: "H2O", scale: 0.25 },
    },
    shells: {
      doc: "A Bohr-like picture of an atom and its electron shells. Its ports are inner, outer, valence, left, right, top and bottom.",
      fields: {
        element: req(f("string", 'Element symbol or name, such as "C", "O", "Na", "Cl"')),
        charge: expr("Net charge as a formula: 1 removes one outer electron, -1 adds one. 0 by default"),
        counts: list(expr("Electrons in this shell"), "Explicit electron counts from inner shell outward, such as [2, 8, 1]", { min: 1, max: 7 }),
        run: expr("Turns the electrons around the nucleus, in radians. 0 by default"),
        r: expr("Radius of the innermost shell, 0.58 by default"),
        step: expr("Gap between shells, 0.42 by default"),
        nucleus: f("bool", "Shows the nucleus at the centre. true by default"),
        valence: f("bool", "Highlights the outermost occupied shell. true by default"),
        tone: one(TONES),
        side: side("Where its label stands"),
        opacity: expr("0 to 1"),
      },
      start: { element: "Na", r: 0.16, step: 0.11 },
    },
    crystal: {
      doc: "A crystal lattice with its unit cell, an optional Miller plane, and rigid slip or a gliding edge dislocation. Its ports are plane, core, cell, left, right, top and bottom.",
      fields: {
        kind: req(one(["sc", "bcc", "fcc", "hcp", "NaCl", "diamond"], "Crystal structure")),
        a: expr("Lattice constant (edge length of one unit cell). 2 by default"),
        cells: vec("Unit cells along x, y and z, such as [2, 2, 1]. [1, 1, 1] by default"),
        element: f("string", 'Element of the atoms, such as "Cu", "Fe", "Si", "Na"'),
        other: f("string", 'Second element for two-species lattices such as NaCl ("Cl" by default)'),
        packing: expr("Atom radius as a share of touching hard spheres: 0.45 ball-and-stick, 1 space-filling. 0.55 by default"),
        cell: f("bool", "Draws the unit cell outline. true by default"),
        bonds: f("bool", "Draws nearest-neighbour bonds. true for diamond and NaCl, false for metals"),
        plane: vec("Miller indices [h, k, l] of a highlighted plane, such as [1, 1, 1] or [1, 0, 0]"),
        slip: expr("Shift of the upper half along the slip plane, in Burgers vectors. 0 by default"),
        slipDir: vec("Slip direction [u, v, w] in the plane. Shortest lattice vector in the plane by default"),
        lift: expr("Normal lift of the upper half off the slip plane, in units of a. 0 by default"),
        dislocation: expr("Position of a gliding edge dislocation along the slip direction, 0 to 1"),
        tone: one(TONES),
        ...SHADE,
        side: side("Where its label stands"),
        opacity: expr("0 to 1"),
      },
      start: { kind: "fcc", a: 0.4, plane: [1, 1, 1] },
    },
  },
  compile: ({ type, raw }, c) => {
    if (type !== "molecule") return;
    if (!raw.formula && !raw.atoms) c.err(c.path, "A molecule needs formula or atoms", 'Give a formula such as "H2O", or a list of atoms');
    if (typeof raw.formula === "string" && !knownMolecule(raw.formula)) {
      const near = nearest(raw.formula, MOLECULES);
      c.err(`${c.path}.formula`, `Unknown molecule "${raw.formula}"`, near ? `Did you mean "${near}"?` : `Known: ${MOLECULES.join(", ")}`);
    }
  },
  ports: (n) => matterPorts(n.type, n.raw),
  place: (n, port, e) => (n.type === "bond" ? undefined : (matterPortOf(n.type, n.p, n.raw, e, port) ?? { at: [0, 0, 0] })),
  draw: (n, kit) => drawMatter(n.type, n.p, n.raw, {
    ...kit,
    dash: (pts, alpha, w, tone) => kit.stroke(pts, alpha, w, tone, true),
    say: (at, text, side, tone, key, alpha) => kit.say(at, side, text, { tone, key, alpha }),
  }),
};
