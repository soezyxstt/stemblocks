/** The finished blocks as a list: their order and their fields. The site and the desktop app both show it. */
export type Entry = { id: string; title: string; topics: string[] };

/** In the order in which they are shown. New ones come last until they get a place here. */
const FIRST = ["heat-exchanger", "critical-insulation-radius", "meatball-biot-number", "blackbody-radiation-wien-stefan", "gyroscope", "hohmann-orbit-transfer", "earth-tilt-seasons-insolation", "beam-deflection", "influence-line-moving-load", "euler-column-buckling", "coupled-carts", "simple-harmonic-phase", "guitar-string-touch", "standing-wave-harmonics", "forced-resonance-phase", "induction-motor", "slider-crank", "planetary-gear-ratios", "regression-leverage", "simpsons-paradox", "rain-random-clumps", "variance-bessel-correction", "survivorship-bias", "p-value-shuffling", "confidence-intervals", "regression-to-the-mean", "tampering-control-limits", "double-integral", "riemann-sum-signed-area", "derivative-secant-to-tangent", "solid-of-revolution-washer", "collision", "projectile-independence", "center-of-mass-throw", "rolling-vs-sliding-ramp", "rolling-without-slipping", "rc-circuit", "gauss-shell-field", "rlc-resonance-voltage-gain", "ac-reactive-power-slosh", "kirchhoff-series-parallel", "thevenin-maximum-power", "kitchen-scale-bridge", "faraday-lenz-induction", "mass-spectrometer-isotopes", "mohr-circle", "shaft-torsion-shear", "rotating-field", "three-phase-neutral-cancellation", "complex-exponential", "spherical-coordinates", "unit-circle-trig-waves", "lti-convolution-overlap", "nyquist-sampling-aliasing", "thin-lens-image", "total-internal-reflection-fibre", "double-slit", "tunnelling", "svd-photo-few-numbers", "eigenvectors", "matrix-2d-transformation-det", "vector-dot-projection-3d", "least-squares-orthogonal-projection", "divergence", "curl", "otto-cycle", "isothermal-vs-adiabatic", "rankine-cycle", "refrigerator", "diffusion", "archimedes-buoyancy-depth", "bayes-base-rate-updating", "maxwell-arrhenius-tail", "equilibrium-q-vs-k", "acid-base-buffer-curve", "cstr-vs-pfr-decay", "mccabe-thiele-distillation-stages", "binary-eutectic-lever-rule", "galvanic-cell", "terzaghi-consolidation-lag", "groundwater-sinking-house", "slope-stability-slices", "angle-of-repose", "confined-artesian-theis", "central-limit-theorem-skewed", "hypothesis-test-power-errors", "bernoulli-venturi-throat", "pipe-flow-probe", "laminar-pipe-velocity-shear-profile", "bond-energy", "limiting-reagent-stoichiometry", "film-boiling", "truss", "static-friction", "contours", "cylinder-flow", "water-polarity", "vsepr-lone-pair-squeeze", "wave-orbits", "rectifier", "mosfet-pinch-off-saturation", "cardiac-cycle-pressure-valves", "pid-terms-windup-tradeoff", "pharmacokinetics-two-compartment-dosing", "hodgkin-huxley-action-potential", "michaelis-menten-enzyme-inhibition", "dijkstra", "sorting-work", "mm1-queue-utilization-explosion", "linear-programming-feasible-corner"];
const rank = (id: string) => FIRST.indexOf(id) + 1 || FIRST.length + 1;
export const inOrder = <T extends { id: string }>(list: readonly T[]): T[] => list.toSorted((a, b) => rank(a.id) - rank(b.id));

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
export const fieldOf = (e: Pick<Entry, "topics"> | undefined): string => {
  const words = e?.topics.join(" ").toLowerCase() ?? "";
  return FIELDS.find(([, r]) => r.test(words))?.[0] ?? "Other";
};
/** The fields that have at least one block, in their order. */
export const fieldsOf = (list: readonly Entry[]): string[] => [...FIELDS.map(([n]) => n), "Other"].filter((n) => list.some((e) => fieldOf(e) === n));
