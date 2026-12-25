import test from "node:test";
import assert from "node:assert/strict";
import { data, lookup, search, sources } from "../src/index.ts";
import { parseUnit } from "../../core/src/units.ts";

test("each property has a source, a condition and a known unit", async () => {
  const rows = await search();
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length);
  assert.equal((await search("element")).length, 118);
  for (const r of rows) {
    assert.ok(sources[r.source] && r.condition);
    for (const p of Object.values(r.properties)) {
      assert.ok(parseUnit(p.unit), p.unit);
      if (Array.isArray(p.value)) {
        assert.equal(p.value.length, r.kelvin?.length);
        assert.ok(p.value.every(v => Number.isFinite(v) && v > 0));
      } else assert.ok(Number.isFinite(p.value));
    }
    if (!r.kelvin) continue;
    for (const t of [280, 302.5, 340]) {
      const {Pr, mu, cp, rho, k, alpha} = (await lookup(r.id, t)).values;
      assert.equal(Pr.value, mu.value * cp.value / k.value);
      assert.equal(alpha.value, k.value / (rho.value * cp.value));
    }
  }
});

test("NIST Chemistry WebBook water at 300 K and 1 atm, and dilute air", async () => {
  const water = (await lookup("liquid/water", 300)).values;
  assert.ok(Math.abs(water.rho.value - 996.56) < 0.01);
  assert.ok(Math.abs(water.sound.value - 1501.5) < 0.1);
  assert.ok(Math.abs(water.mu.value * 1e6 - 853.74) < 0.02);
  const air = (await lookup("gas/air", 300)).values;
  assert.ok(Math.abs(air.rho.value - 101325 / (287 * 300)) < 0.002);
  const mid = (await lookup("liquid/water", 302.5)).values;
  assert.ok(Math.abs(mid.rho.value - (996.56 + 995.08) / 2) < 0.01);
});

test("bounded lookups and document parameters", async () => {
  await assert.rejects(lookup("gas/air", 341), /280 to 340/);
  await assert.rejects(lookup("gas/ari", 300), /gas\/air/);
  await assert.rejects(data("gas/air", 300, "muu", "mu"), /mu/);
  assert.deepEqual(await data("planet/mars", undefined, "g", "gravity"), {
    params: { gravity: { hidden: true, unit: "m/s^2", value: 3.71, about: "planet/mars.g (Equatorial surface, jpl)" } },
  });
});

test("isotropic solids and reported intervals", async () => {
  for (const row of await search()) {
    const { E, G, nu } = row.properties;
    if (G) assert.ok(Math.abs(Number(E.value) - 2 * Number(G.value) * (1 + Number(nu.value))) < 1e-10);
    for (const p of Object.values(row.properties)) {
      if (p.typical) assert.ok(p.range[0] <= Number(p.value) && Number(p.value) <= p.range[1]);
    }
  }
});
