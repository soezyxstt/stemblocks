/** The moment that shows a block best, for its card in the gallery. A card that is pointed at plays from there. The page of the block opens at 0. */
export const STILL: Record<string, number> = {
  "heat-exchanger": 5, gyroscope: 1.2, "coupled-carts": 2.3, "induction-motor": 0.03, collision: 1.3, "rc-circuit": 1.5, "rotating-field": 1.3, "complex-exponential": 0.5, "double-slit": 4, tunnelling: 4, "slider-crank": 1.3,
  "ac-reactive-power-slosh": 18, "acid-base-buffer-curve": 7, "angle-of-repose": 1.2, "archimedes-buoyancy-depth": 0.6, "bayes-base-rate-updating": 7.8,
  "beam-deflection": 5.4, "binary-eutectic-lever-rule": 7.6, "blackbody-radiation-wien-stefan": 9.6, "center-of-mass-throw": 0.4, "central-limit-theorem-skewed": 10.8,
  "critical-insulation-radius": 9.6, "cstr-vs-pfr-decay": 1.7, diffusion: 20, dijkstra: 9.2, "double-integral": 6.5,
  eigenvectors: 3.6, "euler-column-buckling": 5, "faraday-lenz-induction": 3.4, "film-boiling": 270, "hodgkin-huxley-action-potential": 7.5,
  "hypothesis-test-power-errors": 13.3, "influence-line-moving-load": 9.3, "kitchen-scale-bridge": 54, "laminar-pipe-velocity-shear-profile": 9.8, "limiting-reagent-stoichiometry": 2.5,
  "linear-programming-feasible-corner": 5.7, "lti-convolution-overlap": 4.6, "mass-spectrometer-isotopes": 9.5, "maxwell-arrhenius-tail": 8, "mccabe-thiele-distillation-stages": 5.5, "meatball-biot-number": 21,
  "mm1-queue-utilization-explosion": 144, "mohr-circle": 9.5, "otto-cycle": 0.72, "pharmacokinetics-two-compartment-dosing": 43, "pid-terms-windup-tradeoff": 6,
  "projectile-independence": 1.05, "rain-random-clumps": 9.4, rectifier: 150, "riemann-sum-signed-area": 7.6, "rlc-resonance-voltage-gain": 47.1,
  "rolling-vs-sliding-ramp": 1.26, "rolling-without-slipping": 0.05, "simpsons-paradox": 4.8, "solid-of-revolution-washer": 8.2, "static-friction": 5.8,
  "svd-photo-few-numbers": 9.5, "terzaghi-consolidation-lag": 432, "thevenin-maximum-power": 570, "total-internal-reflection-fibre": 5.4, truss: 7.2,
  "unit-circle-trig-waves": 5, "variance-bessel-correction": 11.4, "vector-dot-projection-3d": 1.44, "michaelis-menten-enzyme-inhibition": 12, "isothermal-vs-adiabatic": 4.8,
  "shaft-torsion-shear": 5.4, "guitar-string-touch": 49, "spherical-coordinates": 6, "regression-to-the-mean": 10, "tampering-control-limits": 8.5,
  "forced-resonance-phase": 27.2,
  "standing-wave-harmonics": 38,
  "simple-harmonic-phase": 4,
  "matrix-2d-transformation-det": 8.5,
  "hohmann-orbit-transfer": 30,
  "derivative-secant-to-tangent": 1.4,
  "gauss-shell-field": 5.5,
  "planetary-gear-ratios": 7,
  "sorting-work": 13.4,
  "mosfet-pinch-off-saturation": 5,
};
/**
 * The picture that stands in for a live block while it loads: its start, where the live block opens too.
 * The best moment often shows the answer to the first question.
 */
export const startOf = (id: string): string => (STILL[id] ? `start-${id}` : id);
