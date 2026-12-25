type Estimate = { typical: true; range: [number, number] } | { typical?: never; range?: never };

export type Entry = {
  id: string;
  name: string;
  source: string;
  condition: string;
  kelvin?: number[];
  properties: Record<string, Estimate & { value: number | number[]; unit: string }>;
};

export const sources: Record<string, { title: string; publisher: string; year: number; url: string; licence: string }> = {
  codata: { title: "CODATA fundamental physical constants", publisher: "NIST", year: 2022, url: "https://physics.nist.gov/cuu/Constants/Table/allascii.txt", licence: "Public domain" },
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
  glenn: { title: "Earth Atmosphere Model, metric units", publisher: "NASA Glenn", year: 2021, url: "https://www.grc.nasa.gov/www/k-12/airplane/atmosmet.html", licence: "Public domain" },
  jpl: { title: "Planetary Physical Parameters", publisher: "NASA JPL", year: 2026, url: "https://ssd.jpl.nasa.gov/planets/phys_par.html", licence: "Individual published facts" },
};

const loaders = {
  constant: () => import("./constant.ts"),
  element: () => import("./element.ts"),
  gas: () => import("./gas.ts"),
  liquid: () => import("./liquid.ts"),
  solid: () => import("./solid.ts"),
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

function distance(a: string, b: string) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const c of a) {
    const next = [prev[0] + 1];
    for (let i = 0; i < b.length; i++) next.push(Math.min(next[i] + 1, prev[i+1] + 1, prev[i] + Number(c !== b[i])));
    prev = next;
  }
  return prev[b.length];
}

function unknown(word: string, choices: string[]): never {
  const close = choices.map(name => ({ name, score: distance(word.toLowerCase(), name.toLowerCase()) }))
    .sort((a,b) => a.score - b.score).slice(0, 3);
  throw new Error(`Unknown "${word}". Try ${close.map(c => c.name).join(", ")}`);
}

export async function search(query = "") {
  const q = query.trim().toLowerCase();
  const kind = q.split("/")[0];
  const load = Object.hasOwn(loaders, kind) ? loaders[kind as keyof typeof loaders] : undefined;
  const rows = (await Promise.all((load ? [load] : Object.values(loaders)).map(f => f()))).flatMap(m => m.default);
  const hits = rows.filter(r => q.split(/\s+/).every(w => (r.id + " " + r.name).toLowerCase().includes(w)));
  if (!hits.length) unknown(q, rows.map(r => r.id));
  return hits;
}

export async function lookup(id: string, kelvin?: number) {
  const rows = await search(id);
  const row = rows.find(r => r.id.toLowerCase() === id.toLowerCase()) ?? unknown(id, rows.map(r => r.id));
  const grid = row.kelvin;
  if (grid && (kelvin === undefined || !Number.isFinite(kelvin) || kelvin < grid[0] || kelvin > grid.at(-1)!))
    throw new RangeError(`Choose a temperature from ${grid[0]} to ${grid.at(-1)} K`);
  if (!grid && kelvin !== undefined) throw new Error("This record has no temperature curve");
  const values: Record<string, Estimate & { value: number; unit: string }> = {};
  for (const [key, {value, unit, ...estimate}] of Object.entries(row.properties)) {
    if (typeof value === "number") values[key] = {value, unit, ...estimate};
    else {
      const i = Math.max(1, grid!.findIndex(t => t >= kelvin!));
      const f = (kelvin! - grid![i-1]) / (grid![i] - grid![i-1]);
      values[key] = {value: value[i-1] + f * (value[i] - value[i-1]), unit};
    }
  }
  if (grid) {
    const {mu, cp, k, rho} = values;
    values.Pr = {value: mu.value * cp.value / k.value, unit: "1"};
    values.alpha = {value: k.value / (rho.value * cp.value), unit: "m^2/s"};
  }
  const condition = row.condition + (grid ? `, ${kelvin} K` : "");
  return {id: row.id, name: row.name, condition, source: row.source, citation: sources[row.source], values};
}

/** Return ordinary document parameters. No runtime registry or network access. */
export async function data(query: string, kelvin?: number, property?: string, alias?: string) {
  const rows = await search(query);
  if (!rows.some(r => r.id.toLowerCase() === query.toLowerCase())) {
    if (property || alias || kelvin !== undefined) unknown(query, rows.map(r => r.id));
    return rows.map(({id, name}) => ({id, name}));
  }
  const result = await lookup(query, kelvin);
  if (!property && !alias) return result;
  if (!property || !Object.hasOwn(result.values, property)) unknown(property ?? "", Object.keys(result.values));
  if (!alias || !/^[A-Za-z_]\w*$/.test(alias) || alias in Object.prototype) throw new Error("Choose a parameter name");
  const { value, unit, range } = result.values[property];
  const note = range ? ` Typical range ${range[0]} to ${range[1]}${unit === "1" ? "" : " " + unit}.` : "";
  return {params: { [alias]: { value, unit, hidden: true, about: `${result.id}.${property} (${result.condition.replace(/\.$/, "")}, ${result.source})${note}` } }};
}
