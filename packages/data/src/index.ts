type Estimate = { typical: true; range: [number, number] } | { typical?: never; range?: never };
/** One value, or one for each temperature of the record. It has its own source and condition when they differ from those of the record. */
export type Property = Estimate & { value: number | number[]; unit: string; source?: string; condition?: string };
export type Entry = {
  id: string;
  name: string;
  /** Its letter in a formula, or the name of a unit. Case matters: g is not G */
  symbol?: string;
  tex?: string;
  /** Other words to find it by. One with "_" also counts as a symbol */
  also?: string;
  source: string;
  condition: string;
  kelvin?: number[];
  properties: Record<string, Property>;
};
export type Value = Estimate & { label: string; value: number; unit: string; condition: string; source: string };

export const sources: Record<string, { title: string; publisher: string; year: number; url: string; licence: string }> = {
  codata: { title: "CODATA fundamental physical constants", publisher: "NIST", year: 2022, url: "https://physics.nist.gov/cuu/Constants/Table/allascii.txt", licence: "Public domain" },
  sp811: { title: "Guide for the Use of the International System of Units, SP 811, Appendix B.8", publisher: "NIST", year: 2008, url: "https://www.nist.gov/pml/special-publication-811/nist-guide-si-appendix-b-conversion-factors/nist-guide-si-appendix-b8", licence: "Public domain" },
  jplastro: { title: "Astrodynamic Parameters", publisher: "NASA JPL", year: 2026, url: "https://ssd.jpl.nasa.gov/astro_par.html", licence: "Individual published facts" },
  ptable: { title: "Periodictable 2.1.0, mass and covalent_radius", publisher: "Paul Kienzle et al.", year: 2026, url: "https://pypi.org/project/periodictable/2.1.0/", licence: "Public domain" },
  coolprop: { title: "CoolProp 8.1.0, PropsSI", publisher: "CoolProp developers", year: 2026, url: "https://pypi.org/project/CoolProp/8.1.0/", licence: "MIT" },
  nistmat: { title: "X-Ray Mass Attenuation Coefficients, Table 1", publisher: "NIST", year: 1995, url: "https://physics.nist.gov/PhysRefData/XrayMassCoef/tab1.html", licence: "Public domain" },
  nist2: { title: "X-Ray Mass Attenuation Coefficients, Table 2", publisher: "NIST", year: 1995, url: "https://physics.nist.gov/PhysRefData/XrayMassCoef/tab2.html", licence: "Public domain" },
  lbl: { title: "Buildings HeatTransfer.Data.Solids", publisher: "Berkeley Lab", year: 2026, url: "https://github.com/lbl-srg/modelica-buildings/blob/master/Buildings/HeatTransfer/Data/Solids.mo", licence: "Modified BSD, see SOURCES.md" },
  m58342: { title: "Stress, Strain, and Elastic Modulus", publisher: "OpenStax", year: 2023, url: "https://github.com/OpenStax/osbooks-university-physics-bundle/blob/06cc8042e552a2770ea463cd8fecb2e0e9601c7b/modules/m58342/index.cnxml", licence: "CC BY 4.0" },
  m58731: { title: "Resistivity and Resistance", publisher: "OpenStax", year: 2023, url: "https://github.com/OpenStax/osbooks-university-physics-bundle/blob/06cc8042e552a2770ea463cd8fecb2e0e9601c7b/modules/m58731/index.cnxml", licence: "CC BY 4.0" },
  m58386: { title: "Thermal Expansion", publisher: "OpenStax", year: 2023, url: "https://github.com/OpenStax/osbooks-university-physics-bundle/blob/06cc8042e552a2770ea463cd8fecb2e0e9601c7b/modules/m58386/index.cnxml", licence: "CC BY 4.0" },
  m58387: { title: "Heat Transfer, Specific Heat, and Calorimetry", publisher: "OpenStax", year: 2023, url: "https://github.com/OpenStax/osbooks-university-physics-bundle/blob/06cc8042e552a2770ea463cd8fecb2e0e9601c7b/modules/m58387/index.cnxml", licence: "CC BY 4.0" },
  m58389: { title: "Mechanisms of Heat Transfer", publisher: "OpenStax", year: 2023, url: "https://github.com/OpenStax/osbooks-university-physics-bundle/blob/06cc8042e552a2770ea463cd8fecb2e0e9601c7b/modules/m58389/index.cnxml", licence: "CC BY 4.0" },
  m58304: { title: "Friction", publisher: "OpenStax", year: 2023, url: "https://github.com/OpenStax/osbooks-university-physics-bundle/blob/06cc8042e552a2770ea463cd8fecb2e0e9601c7b/modules/m58304/index.cnxml", licence: "CC BY 4.0" },
  m58505: { title: "The Propagation of Light", publisher: "OpenStax", year: 2023, url: "https://github.com/OpenStax/osbooks-university-physics-bundle/blob/06cc8042e552a2770ea463cd8fecb2e0e9601c7b/modules/m58505/index.cnxml", licence: "CC BY 4.0" },
  m58452: { title: "Molecular Model of a Dielectric", publisher: "OpenStax", year: 2023, url: "https://github.com/OpenStax/osbooks-university-physics-bundle/blob/06cc8042e552a2770ea463cd8fecb2e0e9601c7b/modules/m58452/index.cnxml", licence: "CC BY 4.0" },
  m58599: { title: "Band Theory of Solids", publisher: "OpenStax", year: 2023, url: "https://github.com/OpenStax/osbooks-university-physics-bundle/blob/06cc8042e552a2770ea463cd8fecb2e0e9601c7b/modules/m58599/index.cnxml", licence: "CC BY 4.0" },
  m68866: { title: "Ionization Constants of Weak Acids", publisher: "OpenStax", year: 2023, url: "https://github.com/OpenStax/osbooks-chemistry-bundle/blob/f1f1298acc9d18adde4ce54cad4a0902aa05e48b/modules/m68866/index.cnxml", licence: "CC BY 4.0" },
  m68865: { title: "Standard Thermodynamic Properties for Selected Substances", publisher: "OpenStax", year: 2023, url: "https://github.com/OpenStax/osbooks-chemistry-bundle/blob/f1f1298acc9d18adde4ce54cad4a0902aa05e48b/modules/m68865/index.cnxml", licence: "CC BY 4.0" },
  m68870: { title: "Standard Electrode (Half-Cell) Potentials", publisher: "OpenStax", year: 2023, url: "https://github.com/OpenStax/osbooks-chemistry-bundle/blob/f1f1298acc9d18adde4ce54cad4a0902aa05e48b/modules/m68870/index.cnxml", licence: "CC BY 4.0" },
  m58388: { title: "Phase Changes", publisher: "OpenStax", year: 2023, url: "https://github.com/OpenStax/osbooks-university-physics-bundle/blob/06cc8042e552a2770ea463cd8fecb2e0e9601c7b/modules/m58388/index.cnxml", licence: "CC BY 4.0" },
  epanet: { title: "EPANET 2.2 User Manual, Table 3.2", publisher: "US EPA", year: 2020, url: "https://nepis.epa.gov/Exe/ZyPDF.cgi/P10113EM.PDF?Dockey=P10113EM.PDF", licence: "Public domain" },
  ussa76: { title: "U.S. Standard Atmosphere, 1976, NOAA-S/T 76-1562", publisher: "NOAA, NASA and US Air Force", year: 1976, url: "https://ntrs.nasa.gov/citations/19770009539", licence: "Public domain" },
  tn2312: { title: "Phase Transition Temperatures of the Solid Elements at Atmospheric Pressure, NIST TN 2312", publisher: "NIST", year: 2025, url: "https://nvlpubs.nist.gov/nistpubs/TechnicalNotes/NIST.TN.2312.pdf", licence: "Public domain" },
  nsrds8: { title: "Thermal Conductivity of Selected Materials, NSRDS-NBS 8, Table 2b", publisher: "National Bureau of Standards (NIST)", year: 1966, url: "https://nvlpubs.nist.gov/nistpubs/Legacy/NSRDS/nbsnsrds8.pdf", licence: "Public domain" },
  ledbetter74: { title: "Elastic Properties of Metals and Alloys. II. Copper, J. Phys. Chem. Ref. Data 3, 897", publisher: "National Bureau of Standards (NIST)", year: 1974, url: "https://srd.nist.gov/jpcrdreprint/1.3253150.pdf", licence: "Public domain" },
  specialmetals600: { title: "INCONEL alloy 600 Technical Bulletin, Table 4", publisher: "Special Metals Corporation", year: 2008, url: "https://www.specialmetals.com/documents/technical-bulletins/inconel/inconel-alloy-600.pdf", licence: "Individual published facts" },
  cezairliyan71: { title: "High-Speed Measurement of Heat Capacity, Electrical Resistivity, and Thermal Radiation Properties of Tungsten, J. Res. NBS 75A, 283", publisher: "National Bureau of Standards (NIST)", year: 1971, url: "https://nvlpubs.nist.gov/nistpubs/jres/75A/jresv75An4p283_A1b.pdf", licence: "Public domain" },
  ioffe: { title: "NSM Archive: Band Structure of Silicon", publisher: "Ioffe Institute", year: 2026, url: "https://www.ioffe.ru/SVA/NSM/Semicond/Si/bandstr.html", licence: "Individual published facts" },
  nssdca: { title: "Planetary Fact Sheets (Moon and Sun)", publisher: "NASA NSSDCA", year: 2026, url: "https://nssdc.gsfc.nasa.gov/planetary/factsheet/", licence: "Public domain" },
  webbook: { title: "NIST Chemistry WebBook, Thermophysical Properties of Fluid Systems", publisher: "NIST", year: 2026, url: "https://webbook.nist.gov/chemistry/fluid/", licence: "Copyright US Secretary of Commerce. One published fact" },
  nistgcr14: { title: "Use of High-Strength Reinforcement in Earthquake-Resistant Concrete Structures, NIST GCR 14-917-30", publisher: "NIST", year: 2014, url: "https://nvlpubs.nist.gov/nistpubs/gcr/2014/NIST.GCR.14-917-30.pdf", licence: "Public domain" },
  pubchem: { title: "Periodic Table of Elements", publisher: "PubChem, US National Library of Medicine", year: 2026, url: "https://pubchem.ncbi.nlm.nih.gov/rest/pug/periodictable/CSV", licence: "US government work. See SOURCES.md" },
  mil: { title: "MIL-HDBK-5H, Metallic Materials and Elements for Aerospace Vehicle Structures", publisher: "US Department of Defense", year: 1998, url: "https://www.kitplanes.com/wp-content/uploads/2019/06/MIL-HDBK-5H.pdf", licence: "Public domain" },
  nist304: { title: "Cryogenic Material Properties, 304 Stainless", publisher: "NIST", year: 2026, url: "https://trc.nist.gov/cryogenics/materials/304Stainless/304Stainless_rev.htm", licence: "Public domain" },
  nist316: { title: "Cryogenic Material Properties, 316 Stainless", publisher: "NIST", year: 2026, url: "https://trc.nist.gov/cryogenics/materials/316Stainless/316Stainless_rev.htm", licence: "Public domain" },
  nist6061: { title: "Cryogenic Material Properties, 6061-T6 Aluminum", publisher: "NIST", year: 2026, url: "https://trc.nist.gov/cryogenics/materials/6061%20Aluminum/6061_T6Aluminum_rev.htm", licence: "Public domain" },
  nistcu: { title: "Cryogenic Material Properties, OFHC Copper", publisher: "NIST", year: 2026, url: "https://trc.nist.gov/cryogenics/materials/OFHC%20Copper/OFHC_Copper_rev1.htm", licence: "Public domain" },
  wood: { title: "Wood Handbook, FPL-GTR-113, chapter 4", publisher: "USDA Forest Products Laboratory", year: 1999, url: "https://web.archive.org/web/2016/http://www.fpl.fs.fed.us/documnts/fplgtr/fplgtr113/ch04.pdf", licence: "Public domain" },
  fhwasoil: { title: "Soils and Foundations, volume I, FHWA-NHI-06-088", publisher: "US Federal Highway Administration", year: 2006, url: "https://web.archive.org/web/2020/https://www.fhwa.dot.gov/engineering/geotech/pubs/nhi06088.pdf", licence: "Public domain" },
  fhwasteel: { title: "Steel Bridge Design Handbook, volume 1, FHWA-HIF-16-002", publisher: "US Federal Highway Administration", year: 2015, url: "https://web.archive.org/web/2020/https://www.fhwa.dot.gov/bridge/steel/pubs/hif16002/volume01.pdf", licence: "Public domain" },
  fp14: { title: "Standard Specifications for Construction of Roads and Bridges, FP-14", publisher: "US Federal Highway Administration", year: 2014, url: "https://web.archive.org/web/2020/https://flh.fhwa.dot.gov/resources/specs/fp-14/fp14.pdf", licence: "Public domain" },
  rosetta: { title: "Rosetta 1.2, class average hydraulic parameters", publisher: "M. G. Schaap, US Salinity Laboratory and University of Arizona", year: 2002, url: "https://cales.arizona.edu/research/rosetta/download/rosetta.pdf", licence: "Individual published facts" },
  ir8263: { title: "Thermophysical Properties of Polyol Ester Lubricants, NIST IR 8263", publisher: "NIST", year: 2019, url: "https://nvlpubs.nist.gov/nistpubs/ir/2019/NIST.IR.8263.pdf", licence: "Public domain" },
  gmu: { title: "ThermoML: The viscosity of glycerol", publisher: "NIST Thermodynamics Research Center", year: 2017, url: "https://trc.nist.gov/ThermoML/10.1016/j.jct.2017.05.042.html", licence: "Individual measured facts" },
  grho: { title: "ThermoML: Liquid glycerol, experimental densities", publisher: "NIST Thermodynamics Research Center", year: 2016, url: "https://trc.nist.gov/ThermoML/10.1016/j.jct.2016.05.006.html", licence: "Individual measured facts" },
  m58353: { title: "Fluids, Density, and Pressure", publisher: "OpenStax", year: 2023, url: "https://github.com/OpenStax/osbooks-university-physics-bundle/blob/06cc8042e552a2770ea463cd8fecb2e0e9601c7b/modules/m58353/index.cnxml", licence: "CC BY 4.0" },
  m58359: { title: "Viscosity and Turbulence", publisher: "OpenStax", year: 2023, url: "https://github.com/OpenStax/osbooks-university-physics-bundle/blob/06cc8042e552a2770ea463cd8fecb2e0e9601c7b/modules/m58359/index.cnxml", licence: "CC BY 4.0" },
  jpl: { title: "Planetary Physical Parameters", publisher: "NASA JPL", year: 2026, url: "https://ssd.jpl.nasa.gov/planets/phys_par.html", licence: "Individual published facts" },
};

/** What the short names of the properties mean. */
export const labels: Record<string, string> = {
  rho: "Density", mu: "Dynamic viscosity", k: "Thermal conductivity", cp: "Specific heat capacity at constant pressure", cv: "Specific heat capacity at constant volume",
  sound: "Speed of sound", Pr: "Prandtl number", alpha: "Thermal diffusivity", E: "Young's modulus of elasticity", G: "Shear modulus", nu: "Poisson's ratio",
  yieldStrength: "Yield strength", ultimate: "Ultimate tensile strength", compressive: "Compressive strength", rupture: "Bending strength, modulus of rupture", crushing: "Compressive strength along the grain",
  resistivity: "Electrical resistivity", tempco: "Temperature coefficient of resistivity", expansion: "Linear thermal expansion coefficient", Z: "Atomic number", Ar: "Atomic weight, molar mass in g/mol", radius: "Radius",
  electronegativity: "Electronegativity", ionization: "First ionization energy", melting: "Melting point", boiling: "Boiling point", fusion: "Latent heat of fusion", vaporization: "Latent heat of vaporization", value: "Value",
  phi: "Friction angle", c: "Cohesion", cSat: "Cohesion when saturated", e: "Void ratio", w: "Water content", Ksat: "Hydraulic conductivity, permeability", thetaS: "Saturated water content, porosity", thetaR: "Residual water content",
  static: "Static friction coefficient", kinetic: "Kinetic friction coefficient", n: "Refractive index", epsilonR: "Relative permittivity, dielectric constant", Eg: "Band gap", Ka: "Acid constant", Ka1: "First acid constant", Ka2: "Second acid constant", Ka3: "Third acid constant",
  Hf: "Enthalpy of formation", E0: "Standard reduction potential", epsilon: "Roughness", emissivity: "Emissivity", altitude: "Altitude", T: "Temperature", p: "Pressure", g: "Gravity", mass: "Mass",
};

// In the order of the hits: the material as it is used comes before its atom
const loaders = {
  constant: () => import("./constant.ts"),
  unit: () => import("./unit.ts"),
  gas: () => import("./gas.ts"),
  liquid: () => import("./liquid.ts"),
  solid: () => import("./solid.ts"),
  soil: () => import("./soil.ts"),
  element: () => import("./element.ts"),
  friction: () => import("./friction.ts"),
  optics: () => import("./optics.ts"),
  dielectric: () => import("./dielectric.ts"),
  semiconductor: () => import("./semiconductor.ts"),
  acid: () => import("./acid.ts"),
  formation: () => import("./formation.ts"),
  reduction: () => import("./reduction.ts"),
  phase: () => import("./phase.ts"),
  pipe: () => import("./pipe.ts"),
  emissivity: () => import("./emissivity.ts"),
  atmosphere: () => import("./atmosphere.ts"),
  planet: () => import("./planet.ts"),
};

const SAME: Record<string, string> = { aluminium: "aluminum", sulphur: "sulfur", caesium: "cesium", vapour: "vapor", mould: "mold", grey: "gray", fibre: "fiber", petrol: "gasoline", glycerin: "glycerol", glycerine: "glycerol", youngs: "young", poissons: "poisson", elasticity: "elastic", ionisation: "ionization", conversion: "unit", conversions: "unit", constants: "constant", metre: "meter", litre: "liter" };
const SKIP = new Set(["of", "the", "a", "for", "in", "at", "and", "to"]);
const words = (s: string) => s.replace(/['’]s\b/g, "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9.+]+/).filter(Boolean).map((w) => SAME[w] ?? w);

function distance(a: string, b: string) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const c of a) {
    const next = [prev[0] + 1];
    for (let i = 0; i < b.length; i++) next.push(Math.min(next[i] + 1, prev[i + 1] + 1, prev[i] + Number(c !== b[i])));
    prev = next;
  }
  return prev[b.length];
}

/** Names only what is close. A far guess would send the reader to the wrong material. */
function unknown(word: string, choices: string[]): never {
  const q = word.toLowerCase();
  const close = choices.map((name) => ({ name, far: distance(q, name.toLowerCase()) })).filter((c) => c.far <= Math.max(1, Math.ceil(q.length / 4))).sort((a, b) => a.far - b.far).slice(0, 3);
  throw new Error(`Nothing found for "${word}". ${close.length ? `Did you mean ${close.map((c) => c.name).join(", ")}?` : "Try fewer or other words, or search for a kind: " + Object.keys(loaders).join(", ")}`);
}

const keysOf = (r: Entry) => {
  const has = (k: string) => Array.isArray(r.properties[k]?.value);
  return [...Object.keys(r.properties), ...(has("mu") && has("cp") && has("k") ? ["Pr"] : []), ...(has("k") && has("rho") && has("cp") ? ["alpha"] : [])];
};
const all = async (kind?: string) => (await Promise.all((kind && Object.hasOwn(loaders, kind) ? [loaders[kind as keyof typeof loaders]] : Object.values(loaders)).map((f) => f()))).flatMap((m) => m.default);

const GREEK: Record<string, string> = { ε: "epsilon", ϵ: "epsilon", μ: "mu", µ: "mu", σ: "sigma", λ: "lambda", α: "alpha", Φ: "Phi", ν: "nu", ħ: "hbar", ℏ: "hbar", "∞": "inf" };
/** One spelling for k_B, kB, $k_{B}$, \\epsilon_0, ε₀ and eps0. Case stays */
const letter = (s: string) => s.replace(/[εϵμµσλαΦνħℏ∞]/g, (c) => GREEK[c]).replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 0x2080)).replace(/[$\\{}_\s]/g, "").replace(/^(var)?eps(ilon)?(?=0$|$)/, "epsilon").replace("infty", "inf");
const isSymbol = (r: Entry, text: string) => r.symbol !== undefined && [r.symbol, ...(r.also ?? "").split(" ").filter((w) => w.includes("_"))].some((s) => letter(s) === letter(text));

/** All records in which every word is found: in the name, in another name or in a property. The best names come first. */
export async function search(query = ""): Promise<Entry[]> {
  const text = query.trim();
  const rows = await all(text.split("/")[0].toLowerCase());
  const exact = rows.find((r) => r.id.toLowerCase() === text.toLowerCase());
  if (exact) return [exact];
  const named = text ? rows.filter((r) => isSymbol(r, text)) : [];
  const ask = words(text).filter((w) => !SKIP.has(w));
  if (!ask.length) return named.length ? named : rows;
  const index = rows.map((r) => ({ r, name: words(`${r.id} ${r.name}`), also: words(r.also ?? ""), about: words(keysOf(r).map((k) => `${k} ${labels[k] ?? ""}`).join(" ")) }));
  const find = (fits: (word: string, w: string) => boolean) => index.flatMap(({ r, name, also, about }) => {
    let score = 0;
    for (const w of ask) {
      const s = name.includes(w) ? 5 : also.includes(w) ? 4 : name.some((x) => fits(x, w)) ? 3 : also.some((x) => fits(x, w)) ? 2 : about.some((x) => fits(x, w)) ? 1 : 0;
      if (!s) return [];
      score += s;
    }
    return [{ r, score: score - name.length / 100 }];
  });
  let hits = find((x, w) => w.length > 2 ? x.startsWith(w) || (w.endsWith("s") && x === w.slice(0, -1)) : x === w);
  if (!hits.length && !named.length) hits = find((x, w) => w.length > 4 && distance(x, w) <= (w.length > 7 ? 2 : 1));
  if (!hits.length && !named.length) unknown(text, rows.map((r) => r.id));
  return [...new Set([...named, ...hits.sort((a, b) => b.score - a.score).map((h) => h.r)])];
}

async function record(id: string) {
  const rows = await all(id.split("/")[0].toLowerCase());
  return rows.find((r) => r.id.toLowerCase() === id.trim().toLowerCase()) ?? unknown(id, rows.map((r) => r.id));
}

const round = (v: number) => Number(v.toPrecision(6));
/** Two of the properties of a fluid follow from the others. */
const derived = (at: (key: string) => number): Record<string, number> => ({ Pr: at("mu") * at("cp") / at("k"), alpha: at("k") / (at("rho") * at("cp")) });

/** One record. A fluid needs a temperature, and gives values between those of its table. */
export async function lookup(id: string, kelvin?: number) {
  const row = await record(id);
  const grid = row.kelvin;
  if (grid && (kelvin === undefined || !(kelvin >= grid[0] && kelvin <= grid.at(-1)!)))
    throw new RangeError(`${row.id} needs a temperature from ${grid[0]} to ${grid.at(-1)} K. It has ${keysOf(row).join(", ")}`);
  if (!grid && kelvin !== undefined) throw new Error(`${row.id} has no temperature curve`);
  const i = grid ? Math.max(1, grid.findIndex((t) => t >= kelvin!)) : 0;
  const f = grid ? (kelvin! - grid[i - 1]) / (grid[i] - grid[i - 1]) : 0;
  const at = (key: string) => {
    const v = row.properties[key].value;
    return typeof v === "number" ? v : v[i - 1] + f * (v[i] - v[i - 1]);
  };
  const values: Record<string, Value> = {};
  for (const key of keysOf(row)) {
    const p = row.properties[key] as Property | undefined;
    const { value: _, unit = key === "Pr" ? "1" : "m^2/s", source = row.source, condition = row.condition, ...estimate } = p ?? {} as Partial<Property>;
    const moves = grid && typeof p?.value !== "number";
    values[key] = { label: labels[key] ?? key, value: p ? at(key) : derived(at)[key], unit, ...estimate as Estimate, condition: condition.replace(/\.$/, "") + (moves ? `, ${kelvin} K` : ""), source };
  }
  return { id: row.id, name: row.name, ...(row.symbol && { symbol: row.symbol }), condition: row.condition, values, sources: Object.fromEntries([...new Set(Object.values(values).map((v) => v.source))].map((s) => [s, sources[s]])) };
}

/** Where a number in a document comes from, for its `about`. */
const cite = (what: string, condition: string, source: string) => `${what} (${condition.replace(/\.$/, "")}). ${sources[source].title}, ${sources[source].publisher} ${sources[source].year}`;

/** A constant as a hidden parameter, with all of its digits */
const constant = (r: Entry, as = r.symbol!) => ({ [as]: { value: Number(r.properties.value.value), unit: r.properties.value.unit, tex: r.tex, hidden: true, about: cite(`${r.name[0].toUpperCase()}${r.name.slice(1)}`, r.condition, r.source) } });

export type Ask = {
  /** Temperature in K, for a fluid */
  kelvin?: number;
  property?: string;
  /** The name that it gets in the document */
  as?: string;
  /** Write the property as a function of temperature. The text names the argument, such as T */
  curve?: string;
};

/** Search by words, read a record by its id, get constants by their symbols as in "g, R, k_B", or get a piece of a document: a hidden parameter, or a function of temperature. The piece holds plain numbers with their units and source, so the document works without this package. */
export async function data(query: string, { kelvin, property, as, curve }: Ask = {}) {
  if (as !== undefined && (!/^[A-Za-z_]\w*$/.test(as) || as in Object.prototype)) throw new Error("Give the parameter or function a name with as, such as air_mu");
  if (kelvin === undefined && curve === undefined && (property === undefined || property === "value")) {
    const parts = query.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
    const rows = await all("constant");
    const found = parts.map((s) => rows.find((r) => isSymbol(r, s) || (as !== undefined || parts.length > 1) && r.id === s.toLowerCase()));
    if (parts.length > 1 && as !== undefined) throw new Error("Several constants keep their own symbols. Leave out as");
    if (parts.length && found.every((r) => r)) return { params: Object.assign({}, ...found.map((r) => constant(r!, as))) };
    const missing = parts.filter((_, i) => !found[i]);
    if (missing.length && missing.length < parts.length) throw new Error(`No constant has the symbol ${missing.join(", ")}. Case matters. Search by a word, or list them all with constant`);
  }
  if (property === undefined && as === undefined && curve === undefined) {
    if (kelvin !== undefined) return lookup(query, kelvin);
    const rows = await search(query);
    if (rows.length === 1 && !rows[0].kelvin && (rows[0].id.toLowerCase() === query.trim().toLowerCase() || isSymbol(rows[0], query))) return lookup(rows[0].id);
    return rows.map((r) => ({ id: r.id, name: r.name, ...(r.symbol && { symbol: r.symbol }), properties: keysOf(r), ...(r.kelvin && { kelvin: [r.kelvin[0], r.kelvin.at(-1)!] }) }));
  }
  const row = await record(query);
  if (!property || !keysOf(row).includes(property)) throw new Error(`${row.id} has no property "${property ?? ""}". It has ${keysOf(row).join(", ")}`);
  if (!as) throw new Error("Give the parameter or function a name with as, such as air_mu");
  if (curve !== undefined) {
    if (!/^[A-Za-z_]\w*$/.test(curve)) throw new Error("curve names the argument of the function, such as T");
    if (kelvin !== undefined) throw new Error("Give kelvin for one value, or curve for a function of temperature");
    const p = row.properties[property] as Property | undefined;
    if (!row.kelvin || typeof p?.value === "number") throw new Error(`${row.id}.${property} has no temperature curve. Leave out curve`);
    const y = p ? p.value as number[] : row.kelvin.map((_, i) => round(derived((key) => (row.properties[key].value as number[])[i])[property]));
    const about = cite(`${row.id}.${property}`, p?.condition ?? row.condition, p?.source ?? row.source);
    return { fns: Object.fromEntries([[as, { args: [curve], table: { x: row.kelvin, y, input: "K", output: p?.unit ?? (property === "Pr" ? "1" : "m^2/s") }, about }]]) };
  }
  const { value, unit, range, condition, source } = (await lookup(row.id, kelvin)).values[property];
  const note = range ? `. Typical range ${range[0]} to ${range[1]}${unit === "1" ? "" : ` ${unit}`}` : "";
  return { params: Object.fromEntries([[as, { value: row.kelvin ? round(value) : value, unit, hidden: true, about: cite(`${row.id}.${property}`, condition, source) + note }]]) };
}
