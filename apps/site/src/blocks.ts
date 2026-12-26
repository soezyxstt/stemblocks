import type { StemDoc } from "@stemblocks/core";
import list from "virtual:blocks";
import { heroDoc } from "./home/engine.ts";
import { keep } from "./ui/keep.ts";
import { needs } from "./needs.ts";

const files = new Map(Object.entries(import.meta.glob<StemDoc>("../../../blocks/json/*.json", { import: "default" })));

/** In the order in which they are shown. New ones come last until they get a place here. */
const FIRST = ["heat-exchanger", "critical-insulation-radius", "meatball-biot-number", "blackbody-radiation-wien-stefan", "gyroscope", "hohmann-orbit-transfer", "earth-tilt-seasons-insolation", "beam-deflection", "influence-line-moving-load", "euler-column-buckling", "coupled-carts", "simple-harmonic-phase", "guitar-string-touch", "standing-wave-harmonics", "forced-resonance-phase", "induction-motor", "slider-crank", "planetary-gear-ratios", "regression-leverage", "simpsons-paradox", "rain-random-clumps", "variance-bessel-correction", "survivorship-bias", "p-value-shuffling", "confidence-intervals", "regression-to-the-mean", "tampering-control-limits", "double-integral", "riemann-sum-signed-area", "derivative-secant-to-tangent", "solid-of-revolution-washer", "collision", "projectile-independence", "center-of-mass-throw", "rolling-vs-sliding-ramp", "rolling-without-slipping", "rc-circuit", "gauss-shell-field", "rlc-resonance-voltage-gain", "ac-reactive-power-slosh", "kirchhoff-series-parallel", "thevenin-maximum-power", "kitchen-scale-bridge", "faraday-lenz-induction", "mass-spectrometer-isotopes", "mohr-circle", "shaft-torsion-shear", "rotating-field", "three-phase-neutral-cancellation", "complex-exponential", "spherical-coordinates", "unit-circle-trig-waves", "lti-convolution-overlap", "nyquist-sampling-aliasing", "thin-lens-image", "total-internal-reflection-fibre", "double-slit", "tunnelling", "svd-photo-few-numbers", "eigenvectors", "matrix-2d-transformation-det", "vector-dot-projection-3d", "least-squares-orthogonal-projection", "divergence", "curl", "otto-cycle", "isothermal-vs-adiabatic", "rankine-cycle", "refrigerator", "diffusion", "archimedes-buoyancy-depth", "bayes-base-rate-updating", "maxwell-arrhenius-tail", "equilibrium-q-vs-k", "acid-base-buffer-curve", "cstr-vs-pfr-decay", "mccabe-thiele-distillation-stages", "binary-eutectic-lever-rule", "galvanic-cell", "terzaghi-consolidation-lag", "groundwater-sinking-house", "slope-stability-slices", "angle-of-repose", "confined-artesian-theis", "central-limit-theorem-skewed", "hypothesis-test-power-errors", "bernoulli-venturi-throat", "pipe-flow-probe", "laminar-pipe-velocity-shear-profile", "bond-energy", "limiting-reagent-stoichiometry", "film-boiling", "truss", "static-friction", "contours", "cylinder-flow", "water-polarity", "vsepr-lone-pair-squeeze", "wave-orbits", "rectifier", "mosfet-pinch-off-saturation", "cardiac-cycle-pressure-valves", "pid-terms-windup-tradeoff", "pharmacokinetics-two-compartment-dosing", "hodgkin-huxley-action-potential", "michaelis-menten-enzyme-inhibition", "dijkstra", "sorting-work", "mm1-queue-utilization-explosion", "linear-programming-feasible-corner"];
const rank = (id: string) => FIRST.indexOf(id) + 1 || FIRST.length + 1;
export const entries = list.toSorted((a, b) => rank(a.id) - rank(b.id));
export const entryOf = (id: string) => entries.find((e) => e.id === id);
export const titleOf = (id: string) => entryOf(id)?.title ?? id;

/** Fields of engineering, for the filter of the gallery. The first one that fits a topic counts. */
const FIELDS: [string, RegExp][] = [
  ["Civil and Earth", /civil engineering|structural|geomatics|ocean engineering|coastal|geotechnical|soil|petroleum|geography/],
  ["Life sciences", /biomedical|physiology|pharmaco/],
  ["Computing", /informatics|algorithm|machine learning/],
  ["Statistics", /probability|statistics|bayes|hypothesis|sampling distribution|queueing/],
  ["Industry", /industrial|operations research/],
  ["Fluids", /^fluid|aerodynamics/],
  ["Mechanics", /\bdynamics|statics|mechanical vibration|vibrations\b|materials|kinematic|gyroscope|impact|bending|rotation|orbital|\bwaves|oscillations/],
  ["Electricity", /electr|circuit|motor|three-phase|electric field/],
  ["Heat", /heat|thermo/],
  ["Chemistry", /chemi|diffusion/],
  ["Optics", /optics|lenses|refraction|optical fibre/],
  ["Modern physics", /quantum|modern|wave-particle|tunnel/],
  ["Mathematics", /calculus|complex|integral|euler|eigen|linear algebra|signals/],
];
export const fieldOf = (id: string) => {
  const words = entryOf(id)?.topics.join(" ").toLowerCase() ?? "";
  return FIELDS.find(([, r]) => r.test(words))?.[0] ?? "Other";
};
export const fields = [...FIELDS.map(([n]) => n), "Other"].filter((n) => entries.some((e) => fieldOf(e.id) === n));

const got = new Map<string, Promise<StemDoc>>();
/** The same promise each time, so that React can wait for it. */
export function docOf(id: string): Promise<StemDoc> {
  const load = files.get(`../../../blocks/json/${id}.json`);
  const p = got.get(id) ?? (typeof load === "function" ? load() : undefined)?.then((doc) => needs(doc).then(() => doc)) ?? Promise.reject(new Error(`There is no block "${id}"`));
  got.set(id, p);
  return keep(p);
}
let engine: Promise<StemDoc> | undefined;
export const engineDoc = () => (engine ??= docOf("slider-crank").then(heroDoc).then((doc) => needs(doc).then(() => doc)));

/** One change worth trying in each block, without giving away the block's own question. */
export const TRY: Record<string, { say: string; patch: unknown }> = {
  "planetary-gear-ratios": { say: "Put in a middle gear with 12 teeth. How often must the engine turn now for one turn at the wheels?", patch: { params: { Ns: { value: 12 } } } },
  "bond-energy": { say: "Put a helium atom beside the meeting point and see whether the two stay together.", patch: { params: { he: { value: 1 } } } },
  "film-boiling": { say: "Take a little less power, 1100 in place of 1200, and see how hot the strip gets.", patch: { params: { P: { value: 1100 } } } },
  "meatball-biot-number": { say: "Take the ball out three minutes later, and see if its middle still gets to 70 °C.", patch: { params: { out: { value: 28 } } } },
  "mass-spectrometer-isotopes": { say: "Make the magnet stronger, and see where the two kinds land now.", patch: { params: { B: { value: 110 } } } },
  "kitchen-scale-bridge": { say: "Put a bowl of hot soup on the plate, and watch the display for three minutes.", patch: { params: { soup: { value: 1 } } } },
  "groundwater-sinking-house": { say: "Stop the pump after five years, and see how far the house still sinks.", patch: { params: { stop: { value: 5 } } } },
  "static-friction": { say: "Wet the bed and see how early both crates let go.", patch: { params: { mu: { value: 0.2 } } } },
  truss: { say: "Put a single cable in the middle panel and send the truck across.", patch: { params: { kind: { value: 1 } } } },
  "cylinder-flow": { say: "Roll up the foil on the side of the wind. The storm now pushes from below as well, and the lift grows.", patch: { params: { door: { value: 1 } } } },
  contours: { say: "Let both drops land a little further east. They are now on the same side of the watershed, so both end in the pond.", patch: { params: { mark: { value: -11 } } } },
  divergence: { say: "Put out the flame and see whether the air patch still grows.", patch: { params: { heat: { value: 0 } } } },
  curl: { say: "Drop the dye into the channel and see which of its two lines turns.", patch: { params: { straight: { value: 1 }, dye: { value: 1 } } } },
  diffusion: { say: "Fill the glass only 2 cm deep. It is a quarter of the depth, so it takes a sixteenth of the time.", patch: { params: { depth: { value: 2 } } } },
  "otto-cycle": { say: "Let the left engine squeeze as hard as the right one and watch both weights rise.", patch: { params: { rA: { value: 10 } } } },
  "rankine-cycle": { say: "Raise the pressure in the kettle to 3000 kPa. The fire stays the same, but the lamp gets brighter.", patch: { params: { high: { value: 3000 } } } },
  dijkstra: { say: "Clear High St down to 3 min and watch the search stop before the wave even reaches Hill.", patch: { params: { jam: { value: 3 } } } },
  "hypothesis-test-power-errors": { say: "Raise the limit until no false alarm is left, and count the faults that are missed.", patch: { params: { cut: { value: 506.25 } } } },
  "mm1-queue-utilization-explosion": { say: "Let 51 people an hour come to the front shop and see how much of the line is gone.", patch: { params: { come: { value: 51 } } } },
  "sorting-work": { say: "Put the tallest child at the short end instead. Who is done first now?", patch: { params: { order: { value: 3 } } } },
  refrigerator: { say: "Open the fridge door wide and see which way the kitchen temperature goes.", patch: { params: { door: { value: 100 } } } },
  "svd-photo-few-numbers": { say: "Turn the cat by 45 degrees. The same six patterns now lose more of it.", patch: { params: { tilt: { value: 45 } } } },
  eigenvectors: { say: "Let everybody start in the village and see that the split ends where it did before.", patch: { params: { start: { value: 1 } } } },
  "heat-exchanger": { say: "Let the two streams run against each other, and compare the two temperatures at the end.", patch: { params: { flow: { value: 1 } } } },
  "beam-deflection": { say: "Put the pile 1 m from the support and count the bags until the plank breaks.", patch: { params: { a: { value: 1 } } } },
  "coupled-carts": { say: "Make the middle spring four times as stiff and see how much sooner the motion comes back to cart 1.", patch: { params: { kc: { value: 120 } } } },
  collision: { say: "Make the white ball twice as heavy as the red one. What happens to the angle between their paths?", patch: { params: { m1: { value: 0.34 } } } },
  "double-integral": { say: "Make the block only 3 cm high. The pan gets lower too, and it is still one sixth full.", patch: { params: { c: { value: 3 } } } },
  "rotating-field": { say: "Leave only one coil on. Which way does the magnet turn now?", patch: { params: { coils: { value: 1 } } } },
  "complex-exponential": { say: "Keep the lighthouse at 85 degrees, only 5 less than a right angle. The ship still ends on the rocks.", patch: { params: { hold: { value: 85 } } } },
  "double-slit": { say: "Move the slits closer together and watch how the spacing on the screen changes.", patch: { params: { d: { value: 170 } } } },
  tunnelling: { say: "Lower the needle by a tenth of a nanometre and watch the electrons stream across.", patch: { params: { d: { value: 0.4 } } } },
  "mohr-circle": { say: "Twist clay instead of chalk. It slips straight across, because the largest shear is there.", patch: { params: { mat: { value: 1 } } } },
  gyroscope: { say: "Let the wheel spin the other way and watch how the axle responds.", patch: { params: { spin: { value: -9 } } } },
  "induction-motor": { say: "Load the shaft with 34 N·m. That is more than the motor can pull, and the drum does not get going.", patch: { params: { load: { value: 34 } } } },
  "rc-circuit": { say: "Halve the capacitance and see how quickly the capacitor fills.", patch: { params: { C: { value: 0.1 } } } },
  rectifier: { say: "Put in a capacitor twice as large. How long does the lamp glow after the plug is out?", patch: { params: { C: { value: 2 } } } },
  "slider-crank": { say: "Turn the crank at 300 rpm and see how high the coin flies.", patch: { params: { rpm: { value: 300 } } } },
  "wave-orbits": { say: "Make the wavelength 12 m and compare the orbit shape near the seabed with shorter waves.", patch: { params: { L: { value: 12 } } } },
  "water-polarity": { say: "Straighten the water molecules and see whether they still follow the plates.", patch: { params: { angle: { value: 180 } } } },
  "pipe-flow-probe": { say: "Open the tap only a fifth. The water stands much higher in the last tube.", patch: { params: { tap: { value: 0.2 } } } },
  "bernoulli-venturi-throat": { say: "Make the throat 0.7 times as wide as the pipe. Compare the three water levels.", patch: { params: { ratio: { value: 0.7 } } } },
  "central-limit-theorem-skewed": { say: "Raise the group size to 16 and watch the lower pile narrow around the mean.", patch: { params: { n: { value: 16 } } } },
  "critical-insulation-radius": { say: "Wrap a hot pipe in place of the thin cable. Now the jacket keeps the heat in.", patch: { params: { a: { value: 0.025 }, d: { value: 20 } } } },
  "euler-column-buckling": { say: "Hold the long straws in the middle as well and lay on 14 books. They now carry as much as the short ones.", patch: { params: { card: { value: 1 }, N: { value: 14 } } } },
  "faraday-lenz-induction": { say: "Make the copper wall only half a millimetre thick. The magnet falls much faster, but still far slower than in plastic.", patch: { params: { w: { value: 0.5 } } } },
  "forced-resonance-phase": { say: "Hang the ball on longer cables, so that one swing takes 8 s. The tower keeps its 6.8 s. See how much the ball still helps.", patch: { params: { Tb: { value: 8 } } } },
  "hohmann-orbit-transfer": { say: "Brake only half as hard. How many rounds does it take now?", patch: { params: { dv: { value: -107 }, race: { value: 0 }, rounds: { value: 2.1 } } } },
  "influence-line-moving-load": { say: "Move the gauge to 9 m near the far end. Now the front axle makes the worst peak before the rear axle arrives.", patch: { params: { a: { value: 9 } } } },
  "isothermal-vs-adiabatic": { say: "Take the jacket off after the shot is poured, and watch the right piston sink.", patch: { params: { off: { value: 1 } } } },
  "kirchhoff-series-parallel": { say: "Unscrew one of the two lamps. In a row both go dark, side by side the other one burns on.", patch: { params: { out: { value: 1 } } } },
  "matrix-2d-transformation-det": { say: "Turn the photo by 90 degrees. It leans a lot on the way, and then every tile sits exactly right.", patch: { params: { deg: { value: 90 } } } },
  "nyquist-sampling-aliasing": { say: "Let the fan turn exactly 24 times a second. In the film it stands still.", patch: { params: { f: { value: 24 } } } },
  "rlc-resonance-voltage-gain": { say: "Let the source push 200 times a second. The plates fill far less, and the lamp stays dark.", patch: { params: { f: { value: 200 } } } },
  "rolling-vs-sliding-ramp": { say: "Close the hole of the ring. It is now a drum, and the two cross the line side by side.", patch: { params: { q: { value: 0 } } } },
  "rolling-without-slipping": { say: "Put the spot 0.46 m from the axle, where the wheel runs on the rail. The loop shrinks to a sharp point.", patch: { params: { a: { value: 0.46 } } } },
  "solid-of-revolution-washer": { say: "Move the wall 2 cm out. It is as thick as before, but the left tube needs much more clay.", patch: { params: { c: { value: 2 } } } },
  "guitar-string-touch": { say: "Pluck close to the bridge and touch one fourth of the string. It swings four times as often.", patch: { params: { pluck: { value: 6 }, touch: { value: 16.5 } } } },
  "standing-wave-harmonics": { say: "Let only three half waves fit between the walls, and let the plate turn. Now the middle melts first.", patch: { params: { n: { value: 3 }, turn: { value: 1 } } } },
  "terzaghi-consolidation-lag": { say: "Halve the clay thickness and compare how long the grains need to take over the load.", patch: { params: { H: { value: 2 } } } },
  "derivative-secant-to-tangent": { say: "Take the second photo half a second after the first. Does the driver get a fine?", patch: { params: { h: { value: 0.5 } } } },
  "projectile-independence": { say: "Double the flat launch speed to 24 m/s and watch both balls still reach the ground together.", patch: { params: { v0: { value: 24 }, theta: { value: 0 }, h0: { value: 10 } } } },
  "center-of-mass-throw": { say: "Keep the body stiff and put the bar at 1.80 m. That is all the same jump can clear.", patch: { params: { arc: { value: 0 }, bar: { value: 1.8 } } } },
  "simple-harmonic-phase": { say: "Put 110 kg on the blue chair and read its mass from the time of a swing.", patch: { params: { m: { value: 110 } } } },
  "gauss-shell-field": { say: "Carry the strip far away from the ball. How much of the push is left?", patch: { params: { at: { value: 1.9 } } } },
  "maxwell-arrhenius-tail": { say: "Lower the barrier to 46 kJ/mol, as a catalyst does. Both sticks start brighter and go dark sooner.", patch: { params: { Ea: { value: 46 } } } },
  "shaft-torsion-shear": { say: "Make the wall of the tube thinner. It keeps its weight and turns even less.", patch: { params: { hole: { value: 0.85 } } } },
  "bayes-base-rate-updating": { say: "Cut the false alarms from 5 % to 1 % and compare the two piles in the box.", patch: { params: { fpr: { value: 1 } } } },
  "lti-convolution-overlap": { say: "Make the hole three times as large. The bucket is now fullest soon after the tap was widest open.", patch: { params: { k: { value: 1.5 } } } },
  "three-phase-neutral-cancellation": { say: "Turn on four lamps in house C and watch the return wire start to work.", patch: { params: { on: { value: 3 }, nC: { value: 4 } } } },
  "archimedes-buoyancy-depth": { say: "Switch to an ice block in seawater and watch where it stops.", patch: { params: { rhoO: { value: 917 }, rhoF: { value: 1025 } } } },
  "riemann-sum-signed-area": { say: "Let the robot read its speed only 6 times and see how far from its dock it stops.", patch: { params: { N: { value: 6 } } } },
  "spherical-coordinates": { say: "Move both cities to 80 degrees north. The bend past the pole now saves an even larger share of the way.", patch: { params: { lat: { value: 80 } } } },
  "unit-circle-trig-waves": { say: "Lower the roof to 19 m. Three quarters of the height are free now, but only two thirds of the time.", patch: { params: { roof: { value: 19 } } } },
  "least-squares-orthogonal-projection": { say: "Raise the middle measurement to 4. The ball lands on the floor, and one line meets all three points.", patch: { params: { b2: { value: 4 } } } },
  "thevenin-maximum-power": { say: "Give the left wire 6 Ω, as much as the inside of its battery. Its cup now gets as warm as the best one.", patch: { params: { Ra: { value: 6 } } } },
  "vector-dot-projection-3d": { say: "Turn the pull to 90° and see whether the cart moves at all.", patch: { params: { side: { value: 90 } } } },
  "acid-base-buffer-curve": { say: "Put five times less buffer into the right beaker. It gives way after the first few millilitres.", patch: { params: { c: { value: 0.02 } } } },
  "equilibrium-q-vs-k": { say: "Do not press, but cool the lower syringe to 290 K. About two thirds of the brown colour goes.", patch: { params: { v: { value: 1 }, T1: { value: 290 } } } },
  "vsepr-lone-pair-squeeze": { say: "Take the push of the lone pairs away and watch water become straight.", patch: { params: { q: { value: 0 } } } },
  "ac-reactive-power-slosh": { say: "Put the fitting capacitor beside the coil and watch the charge from the mains come to rest.", patch: { params: { fit: { value: 100 } } } },
  "blackbody-radiation-wien-stefan": { say: "Give the bulb only 20 W. It still gets hot, but hardly any of its energy is light.", patch: { params: { power: { value: 20 } } } },
  "laminar-pipe-velocity-shear-profile": { say: "Make the lower pipe 40 percent narrower and find the push that fills both cups together.", patch: { params: { R2: { value: 3 } } } },
  "cstr-vs-pfr-decay": { say: "Let the pollutant decay five times slower and compare the two jars again.", patch: { params: { k: { value: 0.2 } } } },
  "galvanic-cell": { say: "Halve the resistance of the lamp and watch how fast the electrons run.", patch: { params: { R: { value: 5 } } } },
  "thin-lens-image": { say: "Move the letter closer to the lens. The screen now has to travel farther before the picture gets sharp.", patch: { params: { s: { value: 26 } } } },
  "total-internal-reflection-fibre": { say: "Bend the fibre to a radius of 5 mm and watch the light break out at the first turn.", patch: { params: { bend: { value: 5 } } } },
  "confined-artesian-theis": { say: "Let the farm pump half as much and see if the neighbour keeps water all day.", patch: { params: { Q: { value: 40 } } } },
  "slope-stability-slices": { say: "Let the rain fill the soil up to 90 % and watch the grains slide", patch: { params: { m: { value: 0.9 } } } },
  "angle-of-repose": { say: "Take rounder grains and see both heaps go flat", patch: { params: { roll: { value: 0.1 } } } },
  "hodgkin-huxley-action-potential": { say: "Block 80% of the sodium channels, as the poison of the puffer fish does, and see that even a strong push no longer fires.", patch: { params: { block: { value: 80 } } } },
  "limiting-reagent-stoichiometry": { say: "Take 32 g of oxygen for the 4 g of hydrogen. Now the amounts fit the recipe and nothing is left.", patch: { params: { peek: { value: 1 }, mO: { value: 32 } } } },
  "mccabe-thiele-distillation-stages": { say: "Raise the relative volatility to 3.5 and watch the column need far fewer trays for the same separation.", patch: { params: { alpha: { value: 3.5 } } } },
  "michaelis-menten-enzyme-inhibition": { say: "Choose the inhibitor with the side pocket and play again. The same flood of substrate no longer helps.", patch: { params: { side: { value: 1 } } } },
  "binary-eutectic-lever-rule": { say: "Take the mixture of the classic solder for electronics. It stays melt down to 183 °C and then freezes all in stripes.", patch: { params: { C0: { value: 62 } } } },
  "linear-programming-feasible-corner": { say: "Raise a table to 50 coins and lower a chair to 10. The workshop now stops as soon as wood runs dry, leaving paint on the shelf.", patch: { params: { c1: { value: 50 }, c2: { value: 10 } } } },
  "mosfet-pinch-off-saturation": { say: "Use a battery of 8 V in place of 4 V. The current hardly rises.", patch: { params: { VB: { value: 8 } } } },
  "pharmacokinetics-two-compartment-dosing": { say: "A sick liver makes the half-life 12 hours. The same pills now push the peaks above the green band.", patch: { params: { th: { value: 12 } } } },
  "cardiac-cycle-pressure-valves": { say: "Weaken the heart muscle and see how much blood stays behind in the ventricle.", patch: { params: { Emax: { value: 1.3 } } } },
  "earth-tilt-seasons-insolation": { say: "Lean the axis by 40 degrees and compare the sunlight of June and December.", patch: { params: { tilt: { value: 40 } } } },
  "pid-terms-windup-tradeoff": { say: "Turn on the guard and see that the same controller no longer floods the tank.", patch: { params: { guard: { value: 1 } } } },
  "regression-leverage": { say: "Slide the copper point into the middle of the cluster and see how little the rod turns.", patch: { params: { xOut: { value: 2.5 }, yOut: { value: 7 } } } },
  "simpsons-paradox": { say: "Send 40 severe cases to each clinic, not 70 to Clinic A. The wards heal as before, but the other clinic wins.", patch: { params: { nSevA: { value: 40 } } } },
  "rain-random-clumps": { say: "Sort the tiles by drops. In the rain about as many tiles have no drop as have one.", patch: { params: { look: { value: 2 } } } },
  "variance-bessel-correction": { say: "Drop the sample size to 2 and watch the divided-by-n pile settle at half the true variance.", patch: { params: { n: { value: 2 } } } },
  "survivorship-bias": { say: "Switch to All flights and bolt armour onto the engine to see how many lost planes come home.", patch: { params: { showAll: { value: 1 }, armour: { value: 3 } } } },
  "confidence-intervals": { say: "Raise the soundings per throw to 36 at 95 % confidence and watch the nets shrink without losing catches.", patch: { params: { n: { value: 36 } } } },
  "p-value-shuffling": { say: "Set the extra growth to 0 cm and watch the copper gate move into the middle of the pile.", patch: { params: { boost: { value: 0 } } } },
  "regression-to-the-mean": { say: "Lower the share of luck to 0 % and watch every plane fly flat across the sky.", patch: { params: { luck: { value: 0 } } } },
  "tampering-control-limits": { say: "Add 0.6 mL of valve drift per bottle and watch the hands-off 3 sigma alarm lamp catch the leak at bottle 19.", patch: { params: { drift: { value: 0.6 } } } },
};
