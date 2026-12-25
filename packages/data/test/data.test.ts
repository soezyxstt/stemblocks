import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { data, labels, lookup, search, sources } from "../src/index.ts";
import { parseUnit, sameDim } from "../../core/src/units.ts";
import { check } from "../../core/src/check.ts";
import type { StemDoc } from "../../core/src/types.ts";

const close = (a: number, b: number, tol: number, what = "") => assert.ok(Math.abs(a / b - 1) <= tol, `${what} ${a} is not ${b}`);
const rows = await search();
const at = async (id: string, key: string, kelvin?: number) => (await lookup(id, kelvin)).values[key].value;

test("each property has a unit, a label, a source and a condition", () => {
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
  assert.equal(rows.filter((r) => r.id.startsWith("element/")).length, 118);
  const used = new Set<string>();
  for (const r of rows) {
    assert.ok(r.condition && Object.keys(r.properties).length, r.id);
    if (r.kelvin) assert.ok(r.kelvin.every((t, i) => !i || t > r.kelvin![i - 1]), r.id);
    for (const [key, p] of Object.entries(r.properties)) {
      const what = `${r.id}.${key}`;
      const source = p.source ?? r.source;
      used.add(source);
      assert.ok(sources[source], `${what}: source ${source}`);
      assert.ok(parseUnit(p.unit) && labels[key], what);
      if (Array.isArray(p.value)) assert.ok(p.value.length === r.kelvin?.length && p.value.every((v) => v > 0), what);
      else assert.ok(Number.isFinite(p.value), what);
      if (p.typical) assert.ok(p.range[0] <= Number(p.value) && Number(p.value) <= p.range[1], what);
    }
  }
  assert.deepEqual(Object.keys(sources).filter((s) => !used.has(s)), []);
});

test("one material is one record, and a grade has its own", () => {
  const names = rows.filter((r) => r.id.startsWith("solid/")).map((r) => r.name);
  assert.equal(new Set(names).size, names.length);
  const copper = rows.find((r) => r.id === "solid/copper")!;
  for (const key of ["rho", "E", "G", "k", "cp", "expansion", "resistivity"]) assert.ok(copper.properties[key], key);
  assert.equal(rows.find((r) => r.id === "solid/steel")!.properties.yieldStrength, undefined);
});

test("solids make physical sense", () => {
  for (const { id, properties: p } of rows.filter((r) => r.id.startsWith("solid/"))) {
    const v = (key: string) => p[key] && Number(p[key].value);
    // Rounded moduli of a handbook agree to a few percent
    if (p.E && p.G && p.nu) close(v("G")!, v("E")! / (2 * (1 + v("nu")!)), 0.06, id);
    if (p.nu) assert.ok(v("nu")! > 0 && v("nu")! < 0.5, id);
    if (p.yieldStrength) assert.ok(v("yieldStrength")! < v("ultimate")! && v("ultimate")! < 2200, id);
    if (p.rho) assert.ok(v("rho")! > 20 && v("rho")! < 23000, id);
    if (p.E) assert.ok(p.E.unit === "GPa" && v("E")! > 5 && v("E")! < 250, id);
  }
});

test("physical sense checks across all records", async () => {
  const seen = new Map<string, Map<string, string>>();
  for (const r of rows) {
    const p = r.properties;
    const kind = r.id.split("/")[0];
    // cp is never below cv
    if (p.cp && p.cv && !Array.isArray(p.cp.value) && !Array.isArray(p.cv.value)) {
      assert.ok(p.cp.value >= p.cv.value, `${r.id}: cp (${p.cp.value}) < cv (${p.cv.value})`);
    }
    // G = E / (2 (1 + nu)) within 6 % where all three exist
    if (p.E && p.G && p.nu && !Array.isArray(p.E.value) && !Array.isArray(p.G.value) && !Array.isArray(p.nu.value)) {
      close(p.G.value, p.E.value / (2 * (1 + p.nu.value)), 0.06, `${r.id} isotropic elasticity`);
    }
    // Melting point is strictly below boiling point where both exist
    if (p.melting && p.boiling) {
      assert.ok(Number(p.melting.value) < Number(p.boiling.value), `${r.id}: melting (${p.melting.value}) >= boiling (${p.boiling.value})`);
    }
    // Planet gravity states whether rotation is included
    if (kind === "planet" && p.g) {
      assert.match(p.g.condition ?? r.condition, /rotation/i, `${r.id}.g should state rotation`);
    }
    // No property twice for the same substance unless the names say why
    if (kind !== "constant" && kind !== "unit" && kind !== "planet") {
      const name = r.name.toLowerCase();
      if (!seen.has(name)) seen.set(name, new Map());
      const props = seen.get(name)!;
      for (const key of Object.keys(p)) {
        assert.equal(props.get(key), undefined, `duplicate ${key} for "${r.name}": ${props.get(key)} and ${r.id}`);
        props.set(key, r.id);
      }
    }
  }

  // US Standard Atmosphere 1976 at 0, 5000 and 11000 m geopotential altitude
  const pAtm = await at("constant/standard-atmosphere", "value");
  const expected: [string, number, number, number][] = [
    ["atmosphere/0-m", 288.15, pAtm / 1000, 1.225],
    ["atmosphere/5000-m", 255.65, 54.0199, 0.736115],
    ["atmosphere/11000-m", 216.65, 22.6321, 0.363918],
  ];
  for (const [id, T, p, rho] of expected) {
    close(await at(id, "T"), T, 1e-5, `${id}.T`);
    close(await at(id, "p"), p, 1e-4, `${id}.p`);
    close(await at(id, "rho"), rho, 1e-4, `${id}.rho`);
  }

  // An independent check of two CoolProp curves with NIST Chemistry WebBook
  const wbPoints: [string, number, number, number, number, number, number][] = [
    ["gas/carbon-monoxide", 280.0, 1.21979, 1.69215e-05, 0.0235894, 1041.97, 341.147],
    ["gas/carbon-monoxide", 390.0, 0.875086, 2.1736e-05, 0.0311255, 1047.3, 402.246],
    ["gas/carbon-monoxide", 470.0, 0.726016, 2.48482e-05, 0.0361086, 1058.48, 440.64],
    ["liquid/r134a", 185.0, 1551.04, 0.00127137, 0.136242, 1190.51, 1043.34],
    ["liquid/r134a", 210.0, 1483.22, 0.000702919, 0.122408, 1218.49, 918.764],
    ["liquid/r134a", 235.0, 1412.44, 0.000453865, 0.109709, 1257.78, 798.748],
  ];
  for (const [id, T, ...want] of wbPoints) {
    const { values } = await lookup(id, T);
    ["rho", "mu", "k", "cp", "sound"].forEach((key, i) => values[key] && close(values[key].value, want[i], 0.005, `${id}.${key} at ${T} K`));
  }
  close(await at("gas/carbon-monoxide", "rho", 450), 101325 * 28.0101 / 1000 / (8.314462618 * 450), 0.01, "CO ideal gas");

  // New properties and repaired records
  close(await at("phase/water", "fusion"), 334, 1e-6);
  close(await at("phase/water", "vaporization"), 2256, 1e-6);
  close(await at("solid/copper", "tempco"), 0.0039, 1e-6);
  close(await at("solid/nichrome", "tempco"), 0.0004, 1e-6);
  close(await at("element/Al", "melting"), 933.473, 1e-6);
  close(await at("semiconductor/si", "Eg"), 1.12, 1e-6);
  close(await at("solid/inconel-600", "G"), 80.8, 1e-6);
  close(await at("solid/rebar-a615-grade-60", "yieldStrength"), 413.685, 1e-6);
});

test("fluids stay within 0.5 % of the source between the points of the table", async () => {
  const points: [string, number, ...number[]][] = JSON.parse(readFileSync(new URL("coolprop.json", import.meta.url), "utf8"));
  assert.ok(points.length > 90);
  for (const [id, T, ...want] of points) {
    const { values } = await lookup(id, T);
    ["rho", "mu", "k", "cp", "sound"].forEach((key, i) => want[i] && close(values[key].value, want[i], 0.005, `${id}.${key} at ${T} K`));
    const [rho, mu, k, cp] = want;
    if (values.Pr) close(values.Pr.value, mu * cp / k, 0.005, `${id}.Pr`);
    if (values.alpha) close(values.alpha.value, k / rho / cp, 0.005, `${id}.alpha`);
  }
});

test("gases follow the ideal gas law far from boiling", async () => {
  const R = 8.314462618;
  for (const [id, M] of [["air", 28.96546], ["nitrogen", 28.0134], ["helium", 4.0026], ["carbon-dioxide", 44.0098], ["steam", 18.01527]] as const)
    close(await at(`gas/${id}`, "rho", 600), 101325 * M / 1000 / (R * 600), 0.01, id);
});

test("agrees with a second source", async () => {
  // NIST Chemistry WebBook, 1 atm
  close(await at("liquid/water", "rho", 300), 996.56, 1e-3);
  close(await at("liquid/water", "mu", 300), 853.74e-6, 5e-3);
  close(await at("liquid/water", "sound", 300), 1501.5, 1e-3);
  // OpenStax University Physics, tables of density and viscosity
  close(await at("gas/air", "mu", 293.15), 1.81e-5, 0.01);
  close(await at("gas/air", "rho", 273.15), 1.29, 0.01);
  close(await at("liquid/glycerol", "rho", 298.15), 1260, 0.01);
  // NIST IR 8263, table 23, measured in another instrument than the table behind the curve
  close(await at("liquid/engine-oil-turbine", "rho", 313.15), 976.97, 1e-3);
});

test("search forgives, and does not guess", async () => {
  const ids = async (q: string) => (await search(q)).map((r) => r.id);
  assert.deepEqual(await ids("aluminum"), await ids("Aluminium"));
  assert.ok((await ids("aluminium")).includes("solid/aluminum"));
  assert.ok((await search("yield")).length > 20 && (await search("yield")).every((r) => r.properties.yieldStrength));
  assert.equal((await ids("copper conductivity"))[0], "solid/copper");
  assert.ok((await ids("CO2")).includes("gas/carbon-dioxide"));
  assert.ok((await ids("engine oil")).every((id) => /oil/.test(id)));
  assert.deepEqual(await ids("sea water"), ["liquid/seawater"]);
  assert.ok((await ids("hydrogn")).includes("gas/hydrogen"));
  await assert.rejects(search("unobtainium"), (e: Error) => /Nothing found/.test(e.message) && !/mean/.test(e.message));
  await assert.rejects(lookup("gas/ari", 300), /gas\/air/);
  const [hit] = await data("copper conductivity") as { properties: string[] }[];
  assert.ok(hit.properties.includes("k"));
});

test("a value for a document", async () => {
  await assert.rejects(lookup("gas/air", 1001), /200 to 1000 K/);
  await assert.rejects(lookup("gas/air"), /200 to 1000 K/);
  await assert.rejects(lookup("solid/copper", 300), /no temperature curve/);
  await assert.rejects(data("gas/air", { kelvin: 300, property: "muu", as: "mu" }), /It has rho, mu/);
  await assert.rejects(data("gas/air", { kelvin: 300, property: "mu", as: "2" }), /air_mu/);
  assert.deepEqual(await data("planet/mars", { property: "g", as: "gravity" }), {
    params: { gravity: { value: 3.71, unit: "m/s^2", hidden: true, about: "planet/mars.g (Equatorial surface, without rotation). Planetary Physical Parameters, NASA JPL 2026" } },
  });
  // The source of the property, and not that of the record
  assert.match(JSON.stringify(await data("solid/copper", { property: "k", as: "k" })), /NSRDS-NBS 8/);
  assert.match(JSON.stringify(await data("solid/copper", { property: "resistivity", as: "rho_e" })), /OpenStax/);
});

test("a curve for a document", async () => {
  await assert.rejects(data("solid/copper", { property: "k", as: "k", curve: "T" }), /no temperature curve/);
  await assert.rejects(data("gas/air", { property: "mu", as: "mu", curve: "T", kelvin: 300 }), /kelvin/);
  const { fns } = await data("gas/air", { property: "mu", as: "air_mu", curve: "T" }) as Pick<StemDoc, "fns">;
  const doc = (max: number, unit = "Pa*s"): StemDoc => ({
    stem: 1, id: "wind", title: "Air gets thicker when it is hot", about: "A box as high as the viscosity of air at the temperature that you choose.",
    params: { temp: { value: 300, min: 250, max, unit: "K" }, ref: { value: 300, unit: "K", hidden: true }, S: { value: 110.4, unit: "K", hidden: true } }, fns,
    vars: { mu: { expr: "air_mu(temp)", unit } },
    nodes: { box: { type: "box", at: [0, 0, 0], size: [1, 1, "mu/air_mu(ref)"] } },
    checks: [{ about: "Sutherland's law", expr: "mu/air_mu(ref)", equals: "(temp/ref)^1.5*(ref + S)/(temp + S)", tol: 0.04 }],
  });
  const errors = (d: StemDoc) => check(d).issues.filter((i) => i.level === "error").map((i) => `${i.path}: ${i.message}`).join("\n");
  assert.equal(errors(doc(900)), "");
  assert.match(errors(doc(1200)), /fns\.air_mu: "air_mu" knows 200 to 1000 K, and it is asked for 1200/);
  assert.match(errors(doc(900, "kg")), /"mu" is in kg/);
  const meters = doc(900);
  meters.params!.temp.unit = "m";
  assert.match(errors(meters), /takes K/);
});

test("constants come by their symbol", async () => {
  const { params } = await data("g, R, k_B, c, \\epsilon_0") as { params: Record<string, { value: number; unit: string; about: string }> };
  assert.deepEqual(Object.entries(params).map(([k, p]) => [k, p.value, p.unit]), [["g", 9.80665, "m/s^2"], ["R", 8.314462618, "J/(mol*K)"], ["k_B", 1.380649e-23, "J/K"], ["c", 299792458, "m/s"], ["epsilon_0", 8.8541878188e-12, "F/m"]]);
  assert.match(params.k_B.about, /Boltzmann.*exact.*NIST 2022/);
  for (const s of ["ε₀", "$\\varepsilon_0$", "eps0", "epsilon_0"]) assert.deepEqual(Object.keys((await data(s) as typeof params & { params: object }).params), ["epsilon_0"], s);
  assert.deepEqual(Object.keys((await data("G") as { params: object }).params), ["G"]);
  assert.deepEqual(Object.keys((await data("c", { as: "c_light" }) as { params: object }).params), ["c_light"]);
  await assert.rejects(data("g, blorp"), /symbol blorp/);
  await assert.rejects(data("g, R", { as: "x" }), /own symbols/);
  assert.equal((await search("speed of light"))[0].id, "constant/speed-of-light-in-vacuum");
  const symbols = rows.filter((r) => r.id.startsWith("constant/")).map((r) => r.symbol);
  assert.equal(new Set(symbols).size, symbols.length);
  assert.ok(symbols.every((s) => s && /^[A-Za-z_]\w*$/.test(s)));
});

test("constants agree with each other", async () => {
  const v = Object.fromEntries(rows.filter((r) => r.id.startsWith("constant/")).map((r) => [r.symbol!, Number(r.properties.value.value)]));
  const pi = Math.PI;
  close(v.R, v.N_A * v.k_B, 1e-9); close(v.F, v.N_A * v.e, 1e-9); close(v.hbar, v.h / 2 / pi, 1e-9);
  close(v.sigma, 2 * pi ** 5 * v.k_B ** 4 / 15 / v.h ** 3 / v.c ** 2, 1e-9);
  close(v.epsilon_0 * v.mu_0 * v.c ** 2, 1, 1e-9); close(v.k_e, 1 / (4 * pi * v.epsilon_0), 1e-9); close(v.Z_0, v.mu_0 * v.c, 1e-9);
  close(v.alpha, v.k_e * v.e ** 2 / v.hbar / v.c, 1e-9); close(v.a_0, v.hbar / v.m_e / v.c / v.alpha, 1e-9);
  close(v.R_inf, v.alpha ** 2 * v.m_e * v.c / 2 / v.h, 1e-9); close(v.Ry, v.R_inf * v.h * v.c, 1e-9); close(v.E_h, 2 * v.Ry, 1e-9);
  close(v.mu_B, v.e * v.hbar / 2 / v.m_e, 1e-9); close(v.lambda_C, v.h / v.m_e / v.c, 1e-9); close(v.r_e, v.alpha ** 2 * v.a_0, 1e-9);
  close(v.V_m_atm, v.R * v.T_0 / v.P_atm, 1e-9); close(v.V_m, v.R * v.T_0 / v.P_std, 1e-9); close(v.n_0, v.N_A / v.V_m_atm, 1e-9);
  close(v.c_2, v.h * v.c / v.k_B, 1e-9); close(v.c_1L, 2 * pi * v.h * v.c ** 2, 1e-9); close(v.e_m, -v.e / v.m_e, 1e-9);
  close(v.l_P, Math.sqrt(v.hbar * v.G / v.c ** 3), 1e-5); close(v.m_P, Math.sqrt(v.hbar * v.c / v.G), 1e-5);
  // The Earth: its mass and radius give g, before the spin
  close(v.G * v.M_earth / 6378136.6 ** 2, 9.798, 1e-3);
});

test("the units are those of the checker and of NIST SP 811", async () => {
  const nist: Record<string, number> = JSON.parse(readFileSync(new URL("sp811.json", import.meta.url), "utf8"));
  const units = rows.filter((r) => r.id.startsWith("unit/"));
  assert.ok(units.length > 60 && Object.keys(nist).length > 55);
  for (const r of units) {
    const { value, unit } = r.properties.value;
    const [own, si] = [parseUnit(r.symbol!), parseUnit(unit)];
    assert.ok(own && si && sameDim(own.d, si.d), r.symbol);
    close(own.f / si.f, Number(value), 1e-11, r.symbol);
    // The guide prints seven digits
    if (nist[r.symbol!]) close(Number(value), nist[r.symbol!], 6e-7, r.symbol);
  }
  assert.equal((await data("psi") as { id: string }).id, "unit/pound-force-per-square-inch");
});
