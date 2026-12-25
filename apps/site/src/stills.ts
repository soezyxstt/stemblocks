/** The moment that shows a block best, for its card in the gallery. It shows what the title asks about and never the answer. A card that is pointed at plays from there. The page of the block opens at 0. */
export const STILL: Record<string, number> = {
  "ac-reactive-power-slosh": 0.8, "angle-of-repose": 0.5, "archimedes-buoyancy-depth": 0.6, "bayes-base-rate-updating": 1.6, "beam-deflection": 5.4,
  "binary-eutectic-lever-rule": 1, "blackbody-radiation-wien-stefan": 1.9, "bond-energy": 20, "center-of-mass-throw": 0.1, "central-limit-theorem-skewed": 1.7,
  collision: 0.35, "complex-exponential": 0.07, "confidence-intervals": 1.9, "coupled-carts": 0.6, "cstr-vs-pfr-decay": 1.7, "derivative-secant-to-tangent": 0.77,
  diffusion: 2.9, dijkstra: 9.2, "double-integral": 1.6, "double-slit": 1.2, eigenvectors: 3.6, "euler-column-buckling": 1.4, "film-boiling": 99,
  "forced-resonance-phase": 5, "gauss-shell-field": 0.3, "guitar-string-touch": 36, "heat-exchanger": 1.1, "hodgkin-huxley-action-potential": 7.5,
  "hohmann-orbit-transfer": 30, "hypothesis-test-power-errors": 13.3, "induction-motor": 0.004, "influence-line-moving-load": 3, "isothermal-vs-adiabatic": 0.7,
  "kitchen-scale-bridge": 54, "laminar-pipe-velocity-shear-profile": 9.8, "limiting-reagent-stoichiometry": 0.5, "linear-programming-feasible-corner": 1.3,
  "lti-convolution-overlap": 2, "mass-spectrometer-isotopes": 2.2, "matrix-2d-transformation-det": 2.4, "mccabe-thiele-distillation-stages": 5.5, "meatball-biot-number": 3.5,
  "michaelis-menten-enzyme-inhibition": 12, "mm1-queue-utilization-explosion": 29, "mohr-circle": 2.2, "mosfet-pinch-off-saturation": 5, "otto-cycle": 0.72,
  "p-value-shuffling": 5.2, "pharmacokinetics-two-compartment-dosing": 16, "pid-terms-windup-tradeoff": 2.2, "planetary-gear-ratios": 7, "projectile-independence": 1.05,
  "rain-random-clumps": 9.4, rectifier: 150, "regression-to-the-mean": 3.5, "riemann-sum-signed-area": 7.6, "rlc-resonance-voltage-gain": 9.4,
  "rolling-vs-sliding-ramp": 0.6, "rolling-without-slipping": 0.019, "rotating-field": 1.3, "simple-harmonic-phase": 1.8, "solid-of-revolution-washer": 1.6,
  "sorting-work": 4.4, "spherical-coordinates": 6, "standing-wave-harmonics": 8.8, "static-friction": 5.8, "svd-photo-few-numbers": 3.5, "tampering-control-limits": 8.5,
  "terzaghi-consolidation-lag": 432, "thevenin-maximum-power": 30, "total-internal-reflection-fibre": 5.4, truss: 7.2, tunnelling: 4, "unit-circle-trig-waves": 5,
  "variance-bessel-correction": 11.4, "vector-dot-projection-3d": 0.3,
};
/**
 * The picture that stands in for a live block while it loads: its start, where the live block opens too.
 * The best moment often shows the answer to the first question.
 */
export const startOf = (id: string): string => (STILL[id] ? `start-${id}` : id);
