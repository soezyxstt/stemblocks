/**
 * Special functions for formulas: the exponential integral, the error function, gamma and Bessel functions.
 * Each uses a series where it is short and exact, and a fraction or an asymptotic series beyond that.
 * All are good to about 1e-13 of their value, the Bessel functions to about 1e-11 near their zeros.
 */
const EULER = 0.5772156649015329;
const ROOT = Math.sqrt(Math.PI);

/** The exponential integral E1: the integral of exp(-s)/s from x to infinity. The well function of Theis. */
export function expint(x: number): number {
  if (!(x >= 0)) return NaN;
  if (x === 0) return Infinity;
  if (x > 745) return 0;
  if (x < 2) {
    let term = 1, sum = 0;
    for (let k = 1; k < 40; k++) {
      term *= -x / k;
      sum -= term / k;
      if (Math.abs(term) < 1e-18) break;
    }
    return sum - Math.log(x) - EULER;
  }
  // The continued fraction, from its far end
  const n = Math.ceil(20 + 160 / x);
  let f = x + 2 * n + 1;
  for (let k = n; k > 0; k--) f = x + 2 * k - 1 - (k * k) / f;
  return Math.exp(-x) / f;
}

/** What is left of erfc for x of 2 and more */
function tail(x: number): number {
  let f = x;
  for (let k = 60; k > 0; k--) f = x + k / 2 / f;
  return Math.exp(-x * x) / (f * ROOT);
}
export function erf(x: number): number {
  const a = Math.abs(x);
  if (a >= 2) return Math.sign(x) * (1 - tail(a));
  if (Number.isNaN(x)) return NaN;
  // All terms have the same sign, so nothing is lost
  let term = x, sum = x;
  for (let k = 1; k < 60; k++) {
    term *= (2 * x * x) / (2 * k + 1);
    sum += term;
    if (Math.abs(term) < 1e-18) break;
  }
  return (2 / ROOT) * Math.exp(-x * x) * sum;
}
export const erfc = (x: number): number => (x >= 2 ? tail(x) : 1 - erf(x));

const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
export function gamma(x: number): number {
  if (Number.isInteger(x)) {
    if (x <= 0) return NaN;
    if (x > 171) return Infinity;
    let v = 1;
    for (let k = 2; k < x; k++) v *= k;
    return v;
  }
  if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x));
  if (x > 171.7) return Infinity;
  const z = x - 1;
  let sum = LANCZOS[0];
  for (let k = 1; k < 9; k++) sum += LANCZOS[k] / (z + k);
  const t = z + 7.5;
  // The power in two halves, which are both small enough for a number
  const half = Math.pow(t, (z + 0.5) / 2);
  return Math.sqrt(2 * Math.PI) * half * Math.exp(-t) * half * sum;
}

function bessel(n: 0 | 1, x: number): number {
  const a = Math.abs(x);
  const flip = n && x < 0 ? -1 : 1;
  if (a === Infinity) return 0;
  if (a < 13) {
    const q = (-a * a) / 4;
    let term = n ? a / 2 : 1, sum = term;
    for (let k = 1; k < 60; k++) {
      term *= q / (k * (k + n));
      sum += term;
      if (Math.abs(term) < 1e-18) break;
    }
    return flip * sum;
  }
  let [p, q, term] = [0, 0, 1];
  for (let k = 0; k < 24; k++) {
    if (k % 2) q += (k % 4 === 1 ? 1 : -1) * term;
    else p += (k % 4 === 0 ? 1 : -1) * term;
    const next = (term * (4 * n * n - (2 * k + 1) ** 2)) / ((k + 1) * 8 * a);
    if (Math.abs(next) > Math.abs(term) || Math.abs(next) < 1e-17) break;
    term = next;
  }
  const at = a - (n * Math.PI) / 2 - Math.PI / 4;
  return flip * Math.sqrt(2 / (Math.PI * a)) * (p * Math.cos(at) - q * Math.sin(at));
}
export const besselJ0 = (x: number): number => bessel(0, x);
export const besselJ1 = (x: number): number => bessel(1, x);
