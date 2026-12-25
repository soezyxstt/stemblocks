import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { data, labels, lookup, search, sources } from "../src/index.ts";
import { parseUnit } from "../../core/src/units.ts";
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
    if (p.G && p.nu) close(v("E")!, 2 * v("G")! * (1 + v("nu")!), 0.06, id);
    if (p.nu) assert.ok(v("nu")! > 0 && v("nu")! < 0.5, id);
    if (p.yieldStrength) assert.ok(v("yieldStrength")! < v("ultimate")! && v("ultimate")! < 2200, id);
    if (p.rho) assert.ok(v("rho")! > 20 && v("rho")! < 23000, id);
    if (p.E) assert.ok(p.E.unit === "GPa" && v("E")! > 5 && v("E")! < 250, id);
  }
});

test("fluids stay within 0.5 % of the source between the points of the table", async () => {
  const points: [string, number, ...number[]][] = JSON.parse(readFileSync(new URL("coolprop.json", import.meta.url), "utf8"));
  assert.ok(points.length > 90);
  for (const [id, T, ...want] of points) {
    const { values } = await lookup(id, T);
    ["rho", "mu", "k", "cp", "sound"].forEach((key, i) => want[i] && close(values[key].value, want[i], 0.005, `${id}.${key} at ${T} K`));
    const [rho, mu, k, cp] = want;
    close(values.Pr.value, mu * cp / k, 0.005, `${id}.Pr`);
    close(values.alpha.value, k / rho / cp, 0.005, `${id}.alpha`);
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
    params: { gravity: { value: 3.71, unit: "m/s^2", hidden: true, about: "planet/mars.g (Equatorial surface). Planetary Physical Parameters, NASA JPL 2026" } },
  });
  // The source of the property, and not that of the record
  assert.match(JSON.stringify(await data("solid/copper", { property: "k", as: "k" })), /OpenStax/);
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
