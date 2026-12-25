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

/** Finaliser of MurmurHash3: spreads every bit across 32 bits. */
function mix32(x: number): number {
  let h = x | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Deterministic uniform hash strictly in (0, 1) with 52-bit precision. Never hits 0 or 1. */
export function hash01(i: number, k = 0): number {
  if (!Number.isFinite(i) || !Number.isFinite(k)) return NaN;
  const ia = i | 0;
  const ib = ((i - ia) * 0x10000000) | 0;
  const ka = k | 0;
  const kb = ((k - ka) * 0x10000000) | 0;
  const s = mix32(Math.imul(ka, 0x9e3779b1) ^ mix32(kb ^ 0x243f6a88));
  const a = mix32(Math.imul(ia, 0x85ebca6b) ^ s ^ mix32(ib ^ 0xb7e15162));
  const b = mix32(a ^ Math.imul(ia + 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(ka ^ 0x517cc1b7, 0x27d4eb2f));
  // 52 random bits centred in each bin so (n + 0.5) / 2^52 is strictly inside (0, 1) in float64
  return ((a >>> 6) * 67108864 + (b >>> 6) + 0.5) / 4503599627370496;
}

const SQRT2 = Math.SQRT2;
const SQRT_TAU = Math.sqrt(2 * Math.PI);

/** Cumulative distribution function of the standard normal distribution. */
export function normCdf(z: number): number {
  if (Number.isNaN(z)) return NaN;
  return 0.5 * erfc(-z / SQRT2);
}

const ACKLAM_A = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
const ACKLAM_B = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
const ACKLAM_C = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
const ACKLAM_D = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];

/** Inverse CDF (quantile) of the standard normal distribution. Accurate to ~1e-13 across (0, 1). */
export function normInv(p: number): number {
  if (!(p >= 0 && p <= 1)) return NaN;
  if (p === 0) return -Infinity;
  if (p === 1) return Infinity;
  if (p === 0.5) return 0;
  const lo = 0.02425;
  let x: number;
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((ACKLAM_C[0] * q + ACKLAM_C[1]) * q + ACKLAM_C[2]) * q + ACKLAM_C[3]) * q + ACKLAM_C[4]) * q + ACKLAM_C[5]) /
      ((((ACKLAM_D[0] * q + ACKLAM_D[1]) * q + ACKLAM_D[2]) * q + ACKLAM_D[3]) * q + 1);
  } else if (p <= 1 - lo) {
    const q = p - 0.5;
    const r = q * q;
    x = (((((ACKLAM_A[0] * r + ACKLAM_A[1]) * r + ACKLAM_A[2]) * r + ACKLAM_A[3]) * r + ACKLAM_A[4]) * r + ACKLAM_A[5]) * q /
      (((((ACKLAM_B[0] * r + ACKLAM_B[1]) * r + ACKLAM_B[2]) * r + ACKLAM_B[3]) * r + ACKLAM_B[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((ACKLAM_C[0] * q + ACKLAM_C[1]) * q + ACKLAM_C[2]) * q + ACKLAM_C[3]) * q + ACKLAM_C[4]) * q + ACKLAM_C[5]) /
      ((((ACKLAM_D[0] * q + ACKLAM_D[1]) * q + ACKLAM_D[2]) * q + ACKLAM_D[3]) * q + 1);
  }
  // One Halley polish step removes the remaining ~1e-9 rational error
  const e = p > 0.5 ? (1 - p) - 0.5 * erfc(x / SQRT2) : 0.5 * erfc(-x / SQRT2) - p;
  const u = e * SQRT_TAU * Math.exp(0.5 * x * x);
  return x - u / (1 + 0.5 * x * u);
}

/** Deterministic standard normal draw from index i and optional seed k. */
export const rnorm = (i: number, k = 0): number => normInv(hash01(i, k));
