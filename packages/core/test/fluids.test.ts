import assert from "node:assert/strict";
import { test } from "node:test";
import { FLUIDS } from "../src/fluids.ts";

const f = (name: string, ...a: number[]) => FLUIDS[name].f(...a);
const near = (a: number, b: number, tol = 1e-8) => assert.ok(Math.abs(a - b) <= tol * Math.abs(b), `${a} is not ${b}`);

test("water agrees with the verification tables of IAPWS-IF97", () => {
  // Table 5, region 1
  near(f("water_v", 3000, 300), 0.00100215168);
  near(f("water_h", 3000, 300), 115.331273);
  near(f("water_s", 3000, 500), 2.58041912);
  near(f("water_h", 80000, 300), 184.142828);
  // Table 15, region 2
  near(f("water_v", 3.5, 300), 39.4913866);
  near(f("water_h", 3.5, 700), 3335.68375);
  near(f("water_s", 30000, 700), 5.17540298);
  near(f("water_h", 30000, 700), 2631.49474);
  // Table 33, region 3
  near(f("water_h", 25583.7018, 650), 1863.43019, 1e-7);
  near(f("water_s", 22293.0643, 650), 4.85438792, 1e-6);
  // Tables 35 and 36, saturation
  near(f("water_Psat", 500), 2638.89776);
  near(f("water_Tsat", 10000), 584.149488);
});

test("the inverse functions of water lead back", () => {
  for (const [P, T] of [[10, 300], [10, 500], [3000, 450], [3000, 623.15], [8000, 800], [25000, 700], [25000, 550], [18000, 640], [600, 1000]]) {
    near(f("water_T_ps", P, f("water_s", P, T)), T, 1e-7);
    near(f("water_T_ph", P, f("water_h", P, T)), T, 1e-7);
  }
  // An ideal turbine from 3 MPa and 350 degrees to 10 kPa ends wet: Cengel, example 10-3
  const s = f("water_s", 3000, 623.15);
  near(f("water_x_ps", 10, s), 0.8128, 2e-3);
  near(f("water_h_ps", 10, s), 2136.1, 1e-3);
});

test("the dome has no gap where one equation ends and the next begins", () => {
  for (const k of ["h", "s", "v"]) {
    let last = NaN;
    for (let i = 0; i <= 2000; i++) {
      const v = f(`water_dome_${k}`, i / 2000);
      assert.ok(Number.isFinite(v));
      if (k !== "v" && i) assert.ok(Math.abs(v - last) < (k === "h" ? 12 : 0.03), `${k} jumps at ${i / 2000}: ${last} to ${v}`);
      last = v;
    }
  }
});

test("R134a agrees with published tables", () => {
  // Reference state: 200 kJ/kg and 1 kJ/kg/K for boiling liquid at 0 degrees
  near(f("r134a_h_px", f("r134a_Psat", 273.15), 0), 200, 1e-4);
  near(f("r134a_s_px", f("r134a_Psat", 273.15), 0), 1, 1e-4);
  near(f("r134a_Psat", 273.15), 292.8, 1e-3);
  near(f("r134a_h_px", f("r134a_Psat", 273.15), 1), 398.6, 1e-3);
  near(f("r134a_Psat", 313.15), 1016.6, 1e-3);
  near(f("r134a_h_px", f("r134a_Psat", 313.15), 0), 256.41, 1e-3);
  for (const [P, T] of [[140, 263.15], [800, 323.15], [800, 290], [3000, 400]]) {
    near(f("r134a_T_ps", P, f("r134a_s", P, T)), T, 1e-7);
    near(f("r134a_T_ph", P, f("r134a_h", P, T)), T, 1e-7);
  }
});

test("outside of what the equations cover there is no value", () => {
  assert.ok(Number.isNaN(f("water_h", 100, 200)));
  assert.ok(Number.isNaN(f("water_h_px", 100, 1.2)));
  assert.ok(Number.isNaN(f("r134a_Tsat", 9000)));
});
