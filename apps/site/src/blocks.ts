import type { StemDoc } from "@stemblocks/core";
import list from "virtual:blocks";
import { heroDoc } from "./home/engine.ts";
import { keep } from "./ui/keep.ts";

const files = import.meta.glob<StemDoc>("../../../blocks/json/*.json", { import: "default" });

/** In the order in which they are shown. New ones come last until they get a place here. */
const FIRST = ["heat-exchanger", "critical-insulation-radius", "blackbody-radiation-wien-stefan", "gyroscope", "hohmann-orbit-transfer", "earth-tilt-seasons-insolation", "beam-deflection", "influence-line-moving-load", "euler-column-buckling", "coupled-carts", "simple-harmonic-phase", "standing-wave-harmonics", "forced-resonance-phase", "induction-motor", "slider-crank", "planetary-gear-ratios", "double-integral", "riemann-sum-signed-area", "derivative-secant-to-tangent", "solid-of-revolution-washer", "collision", "projectile-independence", "center-of-mass-throw", "rolling-vs-sliding-ramp", "rolling-without-slipping", "rc-circuit", "gauss-shell-field", "rlc-resonance-voltage-gain", "ac-reactive-power-slosh", "kirchhoff-series-parallel", "thevenin-maximum-power", "faraday-lenz-induction", "mohr-circle", "shaft-torsion-shear", "rotating-field", "three-phase-neutral-cancellation", "complex-exponential", "spherical-coordinates", "unit-circle-trig-waves", "lti-convolution-overlap", "nyquist-sampling-aliasing", "thin-lens-image", "total-internal-reflection-fibre", "double-slit", "tunnelling", "eigenvectors", "matrix-2d-transformation-det", "vector-dot-projection-3d", "least-squares-orthogonal-projection", "divergence", "curl", "otto-cycle", "isothermal-vs-adiabatic", "rankine-cycle", "refrigerator", "diffusion", "archimedes-buoyancy-depth", "bayes-base-rate-updating", "maxwell-arrhenius-tail", "equilibrium-q-vs-k", "acid-base-buffer-curve", "cstr-vs-pfr-decay", "mccabe-thiele-distillation-stages", "binary-eutectic-lever-rule", "galvanic-cell", "terzaghi-consolidation-lag", "slope-stability-slices", "angle-of-repose", "confined-artesian-theis", "central-limit-theorem-skewed", "hypothesis-test-power-errors", "bernoulli-venturi-throat", "pipe-flow-probe", "laminar-pipe-velocity-shear-profile", "bond-energy", "limiting-reagent-stoichiometry", "film-boiling", "truss", "static-friction", "uniform-load", "contours", "cylinder-flow", "water-polarity", "vsepr-lone-pair-squeeze", "wave-orbits", "rectifier", "mosfet-pinch-off-saturation", "drug-compartments", "cardiac-cycle-pressure-valves", "pid-terms-windup-tradeoff", "pharmacokinetics-two-compartment-dosing", "hodgkin-huxley-action-potential", "michaelis-menten-enzyme-inhibition", "dijkstra", "sorting-work", "mm1-queue-utilization-explosion", "linear-programming-feasible-corner"];
const rank = (id: string) => FIRST.indexOf(id) + 1 || 99;
export const entries = list.toSorted((a, b) => rank(a.id) - rank(b.id));
export const entryOf = (id: string) => entries.find((e) => e.id === id);
export const titleOf = (id: string) => entryOf(id)?.title ?? id;

/** Fields of engineering, for the filter of the gallery. The first one that fits a topic counts. */
const FIELDS: [string, RegExp][] = [
  ["Civil and Earth", /civil engineering|structural|geomatics|ocean engineering|coastal|geotechnical|soil|petroleum/],
  ["Life sciences", /biomedical|physiology|pharmaco/],
  ["Computing", /informatics|algorithm|machine learning/],
  ["Industry", /industrial|operations research/],
  ["Fluids", /^fluid|aerodynamics/],
  ["Mechanics", /\bdynamics|statics|mechanical vibration|vibrations\b|materials|kinematic|gyroscope|impact|bending|rotation|orbital|\bwaves/],
  ["Electricity", /electr|circuit|motor|three-phase|electric field/],
  ["Heat", /heat|thermo/],
  ["Chemistry", /chemi|diffusion/],
  ["Optics", /optics|lenses|refraction|optical fibre/],
  ["Modern physics", /quantum|modern|wave-particle|tunnel/],
  ["Mathematics", /calculus|complex|integral|euler|eigen|linear algebra|statistics|signals/],
];
export const fieldOf = (id: string) => {
  const words = entryOf(id)?.topics.join(" ").toLowerCase() ?? "";
  return FIELDS.find(([, r]) => r.test(words))?.[0] ?? "Other";
};
export const fields = [...FIELDS.map(([n]) => n), "Other"].filter((n) => entries.some((e) => fieldOf(e.id) === n));

const got = new Map<string, Promise<StemDoc>>();
/** The same promise each time, so that React can wait for it. */
export function docOf(id: string): Promise<StemDoc> {
  const p = got.get(id) ?? files[`../../../blocks/json/${id}.json`]?.() ?? Promise.reject(new Error(`There is no block "${id}"`));
  got.set(id, p);
  return keep(p);
}
let engine: Promise<StemDoc> | undefined;
export const engineDoc = () => (engine ??= docOf("slider-crank").then(heroDoc));

/** One change worth trying in each block, without giving away the block's own question. */
export const TRY: Record<string, { say: string; patch: unknown }> = {
  "planetary-gear-ratios": { say: "Take a sun with 12 teeth and count how often it turns for one turn of the carrier.", patch: { params: { Ns: { value: 12 } } } },
  "bond-energy": { say: "Give the atoms a stronger kick and watch for a turn.", patch: { params: { kick: { value: 5.5 } } } },
  "film-boiling": { say: "Take a little less power, 1100 in place of 1200, and see how hot the strip gets.", patch: { params: { P: { value: 1100 } } } },
  "uniform-load": { say: "Move the section to midspan and compare the shear and moment.", patch: { params: { s: { value: 0.5 } } } },
  "static-friction": { say: "Wet the bed and see how early both crates let go.", patch: { params: { mu: { value: 0.2 } } } },
  truss: { say: "Start at the middle and watch the diagonal as the load moves right.", patch: { params: { start: { value: 0.25 } } } },
  "cylinder-flow": { say: "Drag the mark along the wall and find the place where the pressure is that of the open air.", patch: { params: { qx: { value: -0.9 }, qy: { value: 0.55 } } } },
  contours: { say: "Move the survey point south and compare the bend in the water path.", patch: { params: { south: { value: 0.65 } } } },
  divergence: { say: "Turn the top and bottom arrows outwards and add the face values again.", patch: { params: { flowType: { value: 1 } } } },
  curl: { say: "Drop the dye into the channel and see which of its two lines turns.", patch: { params: { straight: { value: 1 }, dye: { value: 1 } } } },
  diffusion: { say: "Lower the diffusion coefficient and compare the width at the same time.", patch: { params: { D: { value: 0.06 } } } },
  "otto-cycle": { say: "Add less heat and compare the loop area and efficiency.", patch: { params: { q: { value: 360 } } } },
  "rankine-cycle": { say: "Raise the condenser to 100 kPa and watch the loop on the chart lose its lower part.", patch: { params: { low: { value: 100 } } } },
  dijkstra: { say: "Lower the bridge cost and follow the new route to F.", patch: { params: { bridge: { value: 2 } } } },
  "hypothesis-test-power-errors": { say: "Let the machine overfill by 6 mL and see how few days are missed with the same four bottles.", patch: { params: { d: { value: 6 } } } },
  "mm1-queue-utilization-explosion": { say: "Let 54 people an hour come on another day, and see how much luck decides.", patch: { params: { come: { value: 54 }, day: { value: 8 } } } },
  "sorting-work": { say: "Lengthen both rows and compare the work.", patch: { params: { n: { value: 12 } } } },
  refrigerator: { say: "Let the condenser work at a higher pressure and compare the two heat arrows with the work.", patch: { params: { high: { value: 1300 } } } },
  eigenvectors: { say: "Give the diagonal entries different values and track the copper arrows.", patch: { params: { a: { value: 1.2 }, d: { value: 0.9 } } } },
  "heat-exchanger": { say: "Make it twice as easy for heat to cross the wall and compare the two outlet temperatures.", patch: { params: { UA: { value: 4800 } } } },
  "beam-deflection": { say: "Make the beam 32 cm tall instead of 20 cm and watch how much less it sags.", patch: { params: { h: { value: 0.32 } } } },
  "coupled-carts": { say: "Make the middle spring four times as stiff and watch how the rhythm of the two carts changes.", patch: { params: { kc: { value: 120 } } } },
  collision: { say: "Make the copper puck twice as heavy and watch how much speed it keeps after the hit.", patch: { params: { m1: { value: 2 } } } },
  "double-integral": { say: "Cut the space into 24 slices instead of 6 and watch the columns follow the surface.", patch: { params: { n: { value: 24 } } } },
  "rotating-field": { say: "Swap two of the three wires and watch how the turning field responds.", patch: { params: { swap: { value: 1 } } } },
  "complex-exponential": { say: "Let the arrow shrink while it turns and watch the path its tip traces.", patch: { params: { s: { value: -0.3 } } } },
  "double-slit": { say: "Move the slits closer together and watch how the spacing on the screen changes.", patch: { params: { d: { value: 170 } } } },
  tunnelling: { say: "Give the electron more energy than the wall needs and watch what happens at the barrier.", patch: { params: { E: { value: 0.8 }, V: { value: 0.6 } } } },
  "mohr-circle": { say: "Remove the pull and push, leaving only shear, and see where the centre of the circle moves.", patch: { params: { sx: { value: 0 }, sy: { value: 0 } } } },
  gyroscope: { say: "Let the wheel spin the other way and watch how the axle responds.", patch: { params: { spin: { value: -9 } } } },
  "induction-motor": { say: "Give the rotor bars five times the resistance and compare the starting torque and running speed.", patch: { params: { Rr: { value: 2 } } } },
  "rc-circuit": { say: "Halve the capacitance and see how quickly the capacitor fills.", patch: { params: { C: { value: 0.1 } } } },
  rectifier: { say: "Take a smaller capacitor and compare the lamp voltage between two bursts.", patch: { params: { C: { value: 0.2 } } } },
  "slider-crank": { say: "Give the engine a longer rod and compare the piston motion at top and bottom.", patch: { params: { l: { value: 0.22 } } } },
  "drug-compartments": { say: "Slow the return from tissue and compare the early drop with the late tail.", patch: { params: { k21: { value: 0.15 } } } },
  "wave-orbits": { say: "Make the wavelength 12 m and compare the orbit shape near the seabed with shorter waves.", patch: { params: { L: { value: 12 } } } },
  "water-polarity": { say: "Open the H-O-H bond angle to 180 degrees and watch the net dipole drop to zero.", patch: { params: { theta: { value: 180 } } } },
  "pipe-flow-probe": { say: "Open the tap only a fifth. The water stands much higher in the last tube.", patch: { params: { tap: { value: 0.2 } } } },
  "bernoulli-venturi-throat": { say: "Open the throat to the full pipe width. Compare the three water levels.", patch: { params: { ratio: { value: 1 } } } },
  "central-limit-theorem-skewed": { say: "Switch to the bimodal population and watch where the sample averages land compared to the empty gap.", patch: { params: { shape: { value: 1 } } } },
  "critical-insulation-radius": { say: "Wrap a hot pipe in place of the thin cable. Now the jacket keeps the heat in.", patch: { params: { a: { value: 0.025 }, d: { value: 20 } } } },
  "euler-column-buckling": { say: "Clamp both ends and play again: the long bar now carries the load.", patch: { params: { K: { value: 0.5 } } } },
  "faraday-lenz-induction": { say: "Double the turns at the same resistance and compare the voltage peaks.", patch: { params: { N: { value: 200 } } } },
  "forced-resonance-phase": { say: "Halve the damping at the natural frequency. Compare the swing and the lag.", patch: { params: { damping: { value: 0.1 } } } },
  "hohmann-orbit-transfer": { say: "Switch Burn 2 off and follow the craft after it passes apogee.", patch: { params: { burn2On: { value: 0 } } } },
  "influence-line-moving-load": { say: "Move the cut towards the far support and find the new peak.", patch: { params: { a: { value: 9 } } } },
  "isothermal-vs-adiabatic": { say: "Switch to diatomic air and compare the final temperatures and pressures.", patch: { params: { gamma: { value: 1.4 } } } },
  "kirchhoff-series-parallel": { say: "Raise the internal resistance to 3 ohm and watch the potential stair chart sag while both lamps run.", patch: { params: { ri: { value: 3 } } } },
  "matrix-2d-transformation-det": { say: "Make the off-diagonal entries larger than the diagonal ones and watch the letter F flip over.", patch: { params: { a: { value: 0.5 }, b: { value: 1.5 }, c: { value: 1.5 }, d: { value: 0.5 } } } },
  "nyquist-sampling-aliasing": { say: "Shift the phase to 90 degrees at 5 Hz and watch where every sample dot lands.", patch: { params: { f0: { value: 5 }, phase: { value: 90 } } } },
  "rlc-resonance-voltage-gain": { say: "Double the inductance and watch where the resonance peak moves on the frequency chart.", patch: { params: { L: { value: 200 } } } },
  "rolling-vs-sliding-ramp": { say: "Make each body wider. Watch the dots turn less on the way to the same finish times.", patch: { params: { R: { value: 0.42 } } } },
  "rolling-without-slipping": { say: "Double the time per turn. Compare the mark and hub speeds at the top.", patch: { params: { period: { value: 8 } } } },
  "solid-of-revolution-washer": { say: "Move the highlighted strip to x = 0.65 and compare the hollow copper washer with the solid disc.", patch: { params: { xs: { value: 0.65 } } } },
  "standing-wave-harmonics": { say: "Switch to the fourth harmonic and watch how the wavelength and frequency change.", patch: { params: { n: { value: 4 } } } },
  "terzaghi-consolidation-lag": { say: "Halve the clay thickness and compare how long the grains need to take over the load.", patch: { params: { H: { value: 2 } } } },
  "derivative-secant-to-tangent": { say: "Switch to x^3 at x = 0 and check why a flat tangent does not make a peak.", patch: { params: { fn: { value: 1 }, x0: { value: 0 }, h: { value: 0.01 } } } },
  "projectile-independence": { say: "Fire the ball flat from 10 m and watch both balls reach the floor together.", patch: { params: { theta: { value: 0 }, h0: { value: 10 } } } },
  "center-of-mass-throw": { say: "Double the head mass to 3 kg and watch the handle loops grow wider while the parabola stays put.", patch: { params: { mHead: { value: 3 } } } },
  "simple-harmonic-phase": { say: "Pull the block farther out to 1.3 m and check whether one full cycle takes any longer.", patch: { params: { A: { value: 1.3 } } } },
  "gauss-shell-field": { say: "Start with the charge even over the shell and watch the beads inside.", patch: { params: { h: { value: 0 } } } },
  "maxwell-arrhenius-tail": { say: "Heat the right box to 500 K. The molecules get only a little faster, but far more of them react.", patch: { params: { T: { value: 500 } } } },
  "shaft-torsion-shear": { say: "Make the wall of the tube thinner. It keeps its weight and turns even less.", patch: { params: { hole: { value: 0.85 } } } },
  "bayes-base-rate-updating": { say: "Run a third positive test in a row and watch how quickly the true defect share climbs.", patch: { params: { tests: { value: 3 } } } },
  "lti-convolution-overlap": { say: "Switch to a unit box impulse response with a 1 s pulse and watch a symmetric triangle appear.", patch: { params: { shape: { value: 1 }, W: { value: 1 } } } },
  "three-phase-neutral-cancellation": { say: "Double the Phase C load to 48 ohm and watch the closed current triangle open up.", patch: { params: { Rc: { value: 48 } } } },
  "archimedes-buoyancy-depth": { say: "Switch to an ice block in seawater and watch where it stops.", patch: { params: { rhoO: { value: 917 }, rhoF: { value: 1025 } } } },
  "riemann-sum-signed-area": { say: "Switch to x^2 with 8 right-endpoint rectangles and compare the sum with the exact integral.", patch: { params: { fn: { value: 1 }, N: { value: 8 }, rule: { value: 2 } } } },
  "spherical-coordinates": { say: "Move the point from 30 to 5 degrees from the pole. Both points still turn by 60 degrees.", patch: { params: { th: { value: 5 } } } },
  "unit-circle-trig-waves": { say: "Double the frequency factor to 2 and compare the width of one cycle with the reference wave.", patch: { params: { B: { value: 2 } } } },
  "least-squares-orthogonal-projection": { say: "Raise the middle measurement to 4. The ball lands on the floor, and one line meets all three points.", patch: { params: { b2: { value: 4 } } } },
  "thevenin-maximum-power": { say: "Double the source resistance to 12 ohm and watch where the load-power peak moves on the chart.", patch: { params: { Rth: { value: 12 } } } },
  "vector-dot-projection-3d": { say: "Lift u to height 3 and turn v to 30 degrees, then compare the 3D drop with the coordinate sum.", patch: { params: { uz: { value: 3 }, vAng: { value: 30 } } } },
  "acid-base-buffer-curve": { say: "Put five times less buffer into the right beaker. It gives way after the first few millilitres.", patch: { params: { c: { value: 0.02 } } } },
  "equilibrium-q-vs-k": { say: "Warm the vessel to 390 K and watch K climb while the forward arrow widens.", patch: { params: { T: { value: 390 } } } },
  "vsepr-lone-pair-squeeze": { say: "Lower the lone-pair repulsion factor to 1 and watch the bonds relax back to the dashed 109.5-degree lines.", patch: { params: { q: { value: 1 } } } },
  "ac-reactive-power-slosh": { say: "Set resistance to 0 ohm and watch large current oscillate while net work drops to zero.", patch: { params: { R: { value: 0 } } } },
  "blackbody-radiation-wien-stefan": { say: "Give the bulb only 20 W. It still gets hot, but hardly any of its energy is light.", patch: { params: { power: { value: 20 } } } },
  "laminar-pipe-velocity-shear-profile": { say: "Make the lower pipe 40 percent narrower and find the push that fills both cups together.", patch: { params: { R2: { value: 3 } } } },
  "cstr-vs-pfr-decay": { say: "Let the pollutant decay five times slower and compare the two jars again.", patch: { params: { k: { value: 0.2 } } } },
  "galvanic-cell": { say: "Halve the resistance of the lamp and watch how fast the electrons run.", patch: { params: { R: { value: 5 } } } },
  "thin-lens-image": { say: "Move the object inside the focal point to 0.9 m and watch the rays and image flip.", patch: { params: { s: { value: 0.9 } } } },
  "total-internal-reflection-fibre": { say: "Steepen the launch angle to 32 degrees and compare the beam with the dashed acceptance cone.", patch: { params: { theta0: { value: 32 } } } },
  "confined-artesian-theis": { say: "Make the sand less permeable and watch the cone get deep and narrow.", patch: { params: { T: { value: 9 } } } },
  "slope-stability-slices": { say: "Let the rain fill the soil up to 90 % and watch the grains slide", patch: { params: { m: { value: 0.9 } } } },
  "angle-of-repose": { say: "Take rounder grains and see both heaps go flat", patch: { params: { roll: { value: 0.1 } } } },
  "hodgkin-huxley-action-potential": { say: "Block 80% of the sodium channels, as the poison of the puffer fish does, and see that even a strong push no longer fires.", patch: { params: { block: { value: 80 } } } },
  "limiting-reagent-stoichiometry": { say: "Take 32 g of oxygen for the 4 g of hydrogen. Now the amounts fit the recipe and nothing is left.", patch: { params: { mO: { value: 32 } } } },
  "mccabe-thiele-distillation-stages": { say: "Raise the relative volatility to 3.5 and watch the steps get larger and the limit of the reflux fall.", patch: { params: { alpha: { value: 3.5 } } } },
  "michaelis-menten-enzyme-inhibition": { say: "Choose the inhibitor with the side pocket and play again. The same flood of substrate no longer helps.", patch: { params: { side: { value: 1 } } } },
  "binary-eutectic-lever-rule": { say: "Take the mixture that electronics uses. It stays melt down to 183 °C and then freezes all in stripes.", patch: { params: { C0: { value: 62 } } } },
  "linear-programming-feasible-corner": { say: "Let a table and a chair earn the same. The profit line then lies on a whole edge, and all plans on it are equally good.", patch: { params: { c1: { value: 20 }, c2: { value: 20 } } } },
  "mosfet-pinch-off-saturation": { say: "Pinch the channel hard with 6 V at the drain and no growth of the gap. The current is exactly the top value.", patch: { params: { VD: { value: 6 }, lam: { value: 0 } } } },
  "pharmacokinetics-two-compartment-dosing": { say: "A sick liver makes the half-life 12 hours. The same pills now push the peaks above the green band.", patch: { params: { th: { value: 12 } } } },
  "cardiac-cycle-pressure-valves": { say: "Weaken the heart muscle and see how much blood stays behind in the ventricle.", patch: { params: { Emax: { value: 1.3 } } } },
  "earth-tilt-seasons-insolation": { say: "Lean the axis by 40 degrees and compare the sunlight of June and December.", patch: { params: { tilt: { value: 40 } } } },
  "pid-terms-windup-tradeoff": { say: "Turn on the guard and see that the same controller no longer floods the tank.", patch: { params: { guard: { value: 1 } } } },
};
