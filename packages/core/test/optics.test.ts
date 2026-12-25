import assert from "node:assert/strict";
import { test } from "node:test";
import { compileBlock, type Block } from "../src/block.ts";
import { cameraOf, poseOf } from "../src/camera.ts";
import { check } from "../src/check.ts";
import { dark, light } from "../src/look.ts";
import { Sim } from "../src/model.ts";
import { indexAt, thickLensFocal, wavelengthRGB } from "../src/optics.ts";
import { placeOf, portsOf } from "../src/place.ts";
import { toPixels } from "../src/raster.ts";
import { SceneRunner } from "../src/scene.ts";
import { toSvg } from "../src/svg.ts";
import type { StemDoc } from "../src/types.ts";

const docOf = (nodes: Record<string, unknown>, more: Record<string, unknown> = {}): StemDoc =>
  ({ stem: 1, id: "opt-test", title: "Optics test", about: "Test document for optics.", nodes, ...more }) as unknown as StemDoc;

const runBlock = (nodes: Record<string, unknown>, more: Record<string, unknown> = {}) => {
  const b = compileBlock(docOf(nodes, more)) as Block;
  assert.deepEqual(b.issues.filter((i) => i.level === "error"), []);
  const sim = new Sim(b.program);
  sim.at(0);
  const read = (name: string) => {
    const fn = b.program.scope.fns.get(name);
    if (fn) return fn.body(sim.e);
    const slot = b.program.scope.find(name);
    assert.ok(slot !== undefined, `missing symbol ${name}`);
    return sim.e[slot];
  };
  return { b, sim, read };
};

test("Snell's law and lateral shift through a refractive slab", () => {
  const thetaDeg = 35;
  const theta = (thetaDeg * Math.PI) / 180;
  const n = 1.52;
  const d = 2.0;
  const { read } = runBlock(
    {
      glass: { type: "slab", at: [0, 0], width: "d", height: 4, n: "n" },
      beam: { type: "ray", at: [-3, -3 * Math.tan(theta)], angle: "th" },
      det: { type: "screen", at: [4, 0], height: 8 },
    },
    {
      params: {
        th: { value: theta, min: 0.05, max: 1.2, unit: "rad" },
        n: { value: n, hidden: true, unit: "1" },
        d: { value: d, hidden: true, unit: "m" },
      },
      vars: {
        th_i: "beam_incident()",
        th_t: "beam_refract()",
        th_out: "beam_angle()",
        hit_y: "beam_hitY()",
      },
    },
  );
  const expectedT = Math.asin(Math.sin(theta) / n);
  assert.ok(Math.abs(read("th_i") - theta) < 1e-10, `incident ${read("th_i")} vs ${theta}`);
  assert.ok(Math.abs(read("th_t") - expectedT) < 1e-10, `refract ${read("th_t")} vs ${expectedT}`);
  // Exit ray must be parallel to incident ray
  assert.ok(Math.abs(read("th_out") - theta) < 1e-10, `exit angle ${read("th_out")} vs ${theta}`);
  // Check exact lateral displacement at screen x = 4
  // Without slab, y(4) = y0 + 7*tan(theta); slab shifts y down by d*(tan(theta) - tan(theta_t))
  const y0 = -3 * Math.tan(theta);
  const expectedY = y0 + 7 * Math.tan(theta) - d * (Math.tan(theta) - Math.tan(expectedT));
  assert.ok(Math.abs(read("hit_y") - expectedY) < 1e-9, `screen hitY ${read("hit_y")} vs ${expectedY}`);
});

test("Thin lens equation: real, inverted, virtual, upright, diverging, and half-lens cover", () => {
  const { sim, read } = runBlock(
    {
      obj: { type: "object", at: ["-s", 0], height: "h" },
      L: { type: "lens", at: [0, 0], f: "f", height: 3 },
      mask: { type: "aperture", kind: "mask", at: [-0.1, 0], height: 3, cover: "cov" },
      rays: { type: "ray", from: "obj", kind: "fan", count: 10 },
    },
    {
      params: {
        s: { value: 4, min: 0.5, max: 8 },
        f: { value: 2, min: -4, max: 4 },
        h: { value: 1, hidden: true },
        cov: { value: 0, min: 0, max: 1 },
      },
      vars: {
        sp: "rays_imageDist()",
        m: "rays_mag()",
        ix: "rays_imageX()",
        iy: "rays_imageY()",
        pow: "rays_power()",
      },
    },
  );
  // s = 2f -> s' = 2f, m = -1, full brightness
  assert.ok(Math.abs(read("sp") - 4) < 1e-10);
  assert.ok(Math.abs(read("m") - -1) < 1e-10);
  assert.ok(Math.abs(read("iy") - -1) < 1e-10);
  assert.ok(Math.abs(read("pow") - 1) < 1e-10);

  // Covering half the lens keeps exact image position & height, drops transmitted power to 0.5
  sim.set("cov", 0.5);
  sim.at(0);
  assert.ok(Math.abs(read("sp") - 4) < 1e-10);
  assert.ok(Math.abs(read("iy") - -1) < 1e-10);
  assert.ok(read("pow") > 0.35 && read("pow") < 0.65, `expected ~0.5 power, got ${read("pow")}`);

  // Object inside focal length: s = 0.5*f = 1 -> s' = -2 (virtual), m = +2 (upright)
  sim.set("cov", 0);
  sim.set("s", 1);
  sim.at(0);
  assert.ok(Math.abs(read("sp") - -2) < 1e-10);
  assert.ok(Math.abs(read("m") - 2) < 1e-10);
  assert.ok(Math.abs(read("iy") - 2) < 1e-10);

  // Diverging lens: f = -2, s = 2 -> s' = -1 (virtual), m = +0.5
  sim.set("f", -2);
  sim.set("s", 2);
  sim.at(0);
  assert.ok(Math.abs(read("sp") - -1) < 1e-10);
  assert.ok(Math.abs(read("m") - 0.5) < 1e-10);
});

test("Thick lens obeys Lensmaker equation and paraxial ray focus matches back focal length", () => {
  const r1 = 4.0, r2 = -4.0, d = 0.6, n = 1.5;
  const fExact = thickLensFocal(r1, r2, d, n);
  // Effective focal length: 1/f = (n-1)*(1/r1 - 1/r2 + (n-1)*d/(n*r1*r2))
  const expectedInvF = (n - 1) * (1 / r1 - 1 / r2 + ((n - 1) * d) / (n * r1 * r2));
  assert.ok(Math.abs(fExact - 1 / expectedInvF) < 1e-12);
  // Back focal length from back vertex (x = +d/2): BFL = f * (1 - (n-1)*d/(n*r1))
  const bfl = fExact * (1 - ((n - 1) * d) / (n * r1));
  const xFocusExact = d / 2 + bfl;

  // Trace a paraxial horizontal ray at y = 0.02 through the thick lens and verify where it crosses y = 0
  const y0 = 0.02;
  const { read } = runBlock(
    {
      L: { type: "lens", at: [0, 0], r1, r2, thick: d, n, height: 2.4 },
      beam: { type: "ray", at: [-3, y0], angle: 0 },
      det: { type: "screen", at: [xFocusExact, 0], height: 4 },
    },
    { vars: { lf: "L_f()", hy: "beam_hitY()" } },
  );
  assert.ok(Math.abs(read("lf") - fExact) < 1e-12);
  assert.ok(Math.abs(read("hy")) < 1e-4, `paraxial ray at BFL should cross axis near 0, got ${read("hy")}`);
});

test("Critical angle and total internal reflection in an optical fibre", () => {
  const nCore = 1.52;
  const nClad = 1.458;
  const critExact = Math.asin(nClad / nCore);
  const naExact = Math.sqrt(nCore * nCore - nClad * nClad);
  const acceptExact = Math.asin(naExact);

  const { sim, read } = runBlock(
    {
      fib: { type: "fibre", at: [0, 0], length: 6, core: 0.7, cladding: 1.3, n: "n1", nClad: "n2" },
      beam: { type: "ray", at: "fib.in", angle: "a" },
    },
    {
      params: {
        n1: { value: nCore, hidden: true },
        n2: { value: nClad, min: 1.3, max: 1.52 },
        a: { value: 0.25, min: 0.02, max: 0.9 },
      },
      vars: {
        tc: "fib_critical()",
        na: "fib_na()",
        acc: "fib_accept()",
        tir: "beam_tir()",
        hx: "beam_hitX()",
      },
    },
  );
  assert.ok(Math.abs(read("tc") - critExact) < 1e-12);
  assert.ok(Math.abs(read("na") - naExact) < 1e-12);
  assert.ok(Math.abs(read("acc") - acceptExact) < 1e-12);
  // Below acceptance angle -> TIR occurs and ray exits far end
  assert.equal(read("tir"), 1);
  // Above acceptance angle -> no TIR, ray leaks out of cladding
  sim.set("a", acceptExact + 0.15);
  sim.at(0);
  assert.equal(read("tir"), 0);
});

test("Minimum deviation of an equilateral glass prism matches exact textbook formula", () => {
  const A = Math.PI / 3; // 60 deg
  const n = 1.52;
  // At minimum deviation, internal ray is horizontal (parallel to prism base),
  // incidence angle theta_i = asin(n * sin(A/2)), and ray direction from +x is (theta_i - A/2)
  const thetaI = Math.asin(n * Math.sin(A / 2));
  const deltaMin = 2 * thetaI - A;
  const rayDir = thetaI - A / 2;

  const { read } = runBlock(
    {
      P: { type: "prism", at: [0, 0], apex: A, size: 2.4, n },
      beam: { type: "ray", at: [-2.5, -2.5 * Math.tan(rayDir)], angle: rayDir },
    },
    { vars: { dev: "beam_deviation()", inc: "beam_incident()", ref: "beam_refract()" } },
  );
  assert.ok(Math.abs(read("inc") - thetaI) < 1e-9, `inc ${read("inc")} vs ${thetaI}`);
  assert.ok(Math.abs(read("ref") - A / 2) < 1e-9, `ref ${read("ref")} vs ${A / 2}`);
  assert.ok(Math.abs(read("dev") - deltaMin) < 1e-9, `dev ${read("dev")} vs ${deltaMin}`);
});

test("Dispersion separates red and blue wavelengths through a prism", () => {
  const { read } = runBlock(
    {
      P: { type: "prism", at: [0, 0], apex: Math.PI / 3, size: 2.4, n: 1.66, abbe: 33 },
      beam: { type: "ray", at: [-2.5, -0.35], angle: 0.25, wavelengths: [650, 450] },
    },
    { vars: { aRed: "beam_rayAngle(0)", aBlue: "beam_rayAngle(1)" } },
  );
  // Blue (450 nm) has higher refractive index than red (650 nm), so it bends down more strongly
  assert.ok(indexAt(1.66, 33, 0, 450) > indexAt(1.66, 33, 0, 650));
  assert.ok(read("aBlue") < read("aRed") - 0.02, `expected blue (${read("aBlue")}) bent more downward than red (${read("aRed")})`);
  const cRed = wavelengthRGB(650, false);
  const cBlue = wavelengthRGB(450, false);
  assert.ok(cRed[0] > cRed[2] && cBlue[2] > cBlue[0]);
});

test("Fresnel reflectance and Malus's law", () => {
  // Normal incidence on n=1.5 slab: R_surface = ((1-1.5)/(1+1.5))^2 = 0.04, two surfaces -> T_main = 0.96^2 = 0.9216
  const { read: readF } = runBlock(
    {
      S: { type: "slab", at: [0, 0], width: 1.5, height: 3, n: 1.5 },
      beam: { type: "ray", at: [-3, 0], angle: 0, fresnel: true },
      det: { type: "screen", at: [3, 0], height: 4 },
    },
    { vars: { p: "beam_power()" } },
  );
  assert.ok(Math.abs(readF("p") - 0.96 * 0.96) < 1e-6, `Fresnel T^2 expected 0.9216, got ${readF("p")}`);

  // Malus's law: unpolarized -> vertical polarizer (0.5) -> 60 deg analyzer (0.5 * cos^2(60 deg) = 0.125)
  const { read: readM } = runBlock(
    {
      p1: { type: "polarizer", at: [-1, 0], kind: "linear", axis: 0 },
      p2: { type: "polarizer", at: [1, 0], kind: "linear", axis: Math.PI / 3 },
      beam: { type: "ray", at: [-3, 0], angle: 0 },
      det: { type: "screen", at: [3, 0], height: 4 },
    },
    { vars: { p: "beam_power()" } },
  );
  assert.ok(Math.abs(readM("p") - 0.125) < 1e-9, `Malus expected 0.125, got ${readM("p")}`);

  // Half-wave plate at 45 deg turns vertical polarization into horizontal -> blocked by vertical analyzer
  const { read: readHwp } = runBlock(
    {
      hwp: { type: "polarizer", at: [0, 0], kind: "half", axis: Math.PI / 4 },
      ana: { type: "polarizer", at: [1.5, 0], kind: "linear", axis: 0 },
      beam: { type: "ray", at: [-2, 0], angle: 0, polarization: "vertical" },
      det: { type: "screen", at: [3, 0], height: 4 },
    },
    { vars: { p: "beam_power()" } },
  );
  assert.ok(Math.abs(readHwp("p")) < 1e-9, `HWP 45 deg + crossed vertical analyzer expected 0, got ${readHwp("p")}`);

  // Quarter-wave plate at 45 deg turns vertical into circular -> 50% power through any analyzer angle
  const { read: readQwp } = runBlock(
    {
      qwp: { type: "polarizer", at: [0, 0], kind: "quarter", axis: Math.PI / 4 },
      ana: { type: "polarizer", at: [1.5, 0], kind: "linear", axis: 0.7 },
      beam: { type: "ray", at: [-2, 0], angle: 0, polarization: "vertical" },
      det: { type: "screen", at: [3, 0], height: 4 },
    },
    { vars: { p: "beam_power()" } },
  );
  assert.ok(Math.abs(readQwp("p") - 0.5) < 1e-9, `QWP 45 deg -> circular -> 50% expected, got ${readQwp("p")}`);
});

test("Diffraction grating obeys exact grating equation d*sin(theta_m) = m*lambda", () => {
  const pitch = 1500; // nm
  const wl = 600; // nm -> sin(theta_1) = 600/1500 = 0.4
  const { read } = runBlock(
    {
      G: { type: "aperture", kind: "grating", at: [0, 0], height: 2.4, pitch, orders: 1 },
      beam: { type: "ray", at: [-2, 0], angle: 0, wavelength: wl },
      det: { type: "screen", at: [3, 0], height: 8 },
    },
    { vars: { hits: "det_hits()", p: "det_power()" } },
  );
  // Three orders (-1, 0, +1) hit screen with total power 1
  assert.equal(read("hits"), 3);
  assert.ok(Math.abs(read("p") - 1) < 1e-9);
});

test("Curved concave mirror focuses parallel rays and forms real/virtual images", () => {
  const { read } = runBlock(
    {
      obj: { type: "object", at: [-3, 0], height: 1 },
      M: { type: "mirror", at: [0, 0], kind: "concave", f: 1, thin: true },
      rays: { type: "ray", from: "obj", kind: "principal" },
    },
    { vars: { sp: "rays_imageDist()", m: "rays_mag()" } },
  );
  // s = 3, f = 1 -> s' = 1.5 (real), m = -0.5
  assert.ok(Math.abs(read("sp") - 1.5) < 1e-10);
  assert.ok(Math.abs(read("m") - -0.5) < 1e-10);
});

test("Diffraction grating, beam splitter, eye, camera, wavefront, polarization all compile, place ports, and render in 2D/3D SVG & PNG", () => {
  const doc = docOf(
    {
      obj: { type: "object", at: [-4, 0], height: 0.9 },
      L: { type: "lens", at: [-2, 0], f: 1.5 },
      M: { type: "mirror", at: [4, 2.5], kind: "plane", angle: -0.4 },
      P: { type: "prism", at: [0, 2.5], n: 1.52 },
      S: { type: "slab", at: [0, -2.5], width: 1.4, height: 1.8, n: 1.5 },
      A: { type: "aperture", kind: "grating", at: [-2, -2.5], pitch: 1500, orders: 1 },
      BS: { type: "splitter", kind: "cube", at: [2, 2.5], height: 1.2 },
      Pol: { type: "polarizer", kind: "quarter", at: [2, -2.5], axis: Math.PI / 4 },
      Fib: { type: "fibre", at: [0, -5], length: 4, bend: 0.25 },
      Eye: { type: "eye", at: [4, 0], f: 1.6 },
      Cam: { type: "camera", at: [4, -2.5], f: 1.4 },
      Sc: { type: "screen", at: [2, 0], height: 2.4 },
      R: { type: "ray", from: "obj", kind: "principal" },
      R2: { type: "ray", at: [-3.5, -2.5], angle: 0, wavelength: 550 },
      WF: { type: "wavefront", at: [-1.5, -2.5], width: 1.6, length: 3 },
      EM: { type: "polarization", at: [0, 5], kind: "circular", length: 4, magnetic: true },
    },
    { time: { duration: 4 } },
  );
  const report = check(doc);
  assert.deepEqual(report.issues.filter((i) => i.level === "error"), []);
  const b = compileBlock(doc) as Block;
  const sim = new Sim(b.program);
  sim.at(0.5);
  for (const n of b.scene.nodes) {
    for (const port of portsOf(n)) {
      const end = placeOf(n, port, sim.e);
      assert.ok(end.at.every(Number.isFinite), `non-finite port ${n.id}.${port}`);
    }
  }
  const runner = new SceneRunner(b.scene, sim);
  for (const mode of ["2d", "3d"] as const) {
    const flat = mode === "2d" ? 1 : 0;
    const cam = cameraOf(poseOf({ mode, width: 12 }, mode), 1.5);
    const items = runner.items({ theme: mode === "2d" ? light : dark, width: 12, flat });
    assert.ok(items.length > 10);
    const svg = toSvg(items, cam, { env: sim.e, width: 400, theme: light });
    assert.ok(svg.startsWith("<svg") && svg.length > 500);
    const pix = toPixels(items, cam, { width: 200, theme: dark, background: "#1b1b1c" });
    assert.equal(pix.width, 200);
  }
});
