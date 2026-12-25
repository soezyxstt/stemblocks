/**
 * The singular value decomposition of a table of numbers: each table is a sum of pieces, and a piece is
 * one column times one row times a size. Columns are turned against each other until all of them stand
 * at right angles (one-sided Jacobi), which is exact to rounding also for small sizes.
 */
export type Pieces = {
  /** From the largest to the smallest */
  size: Float64Array;
  /** Column k of the left side is at [i + rows*k], of the right side at [j + columns*k]. Each has length 1, or 0 where the size is 0 */
  left: Float64Array; right: Float64Array;
  rows: number; columns: number;
};

/** `a` is read row by row. */
export function svd(a: ArrayLike<number>, rows: number, columns: number): Pieces {
  // The shorter side is turned, so a wide table is worked out lying down
  const flat = columns > rows;
  const [m, n] = flat ? [columns, rows] : [rows, columns];
  const u = new Float64Array(m * n);
  const v = new Float64Array(n * n);
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) u[i + m * j] = flat ? a[j * columns + i] : a[i * columns + j];
  for (let j = 0; j < n; j++) v[j + n * j] = 1;
  const roll = (x: Float64Array, len: number, p: number, q: number, c: number, s: number) => {
    for (let i = 0; i < len; i++) {
      const f = x[p + i];
      const g = x[q + i];
      x[p + i] = c * f - s * g;
      x[q + i] = s * f + c * g;
    }
  };
  let all = 0;
  for (const x of u) all += x * x;
  for (let sweep = 0, busy = true; busy && sweep < 40; sweep++) {
    busy = false;
    for (let p = 0; p < n - 1; p++) for (let q = p + 1; q < n; q++) {
      let f = 0;
      let g = 0;
      let h = 0;
      for (let i = 0; i < m; i++) {
        const x = u[m * p + i];
        const y = u[m * q + i];
        f += x * x;
        g += y * y;
        h += x * y;
      }
      // At right angles already, or nothing but rounding
      if (!(Math.abs(h) > 1e-14 * Math.sqrt(f * g)) || !(Math.abs(h) > 1e-30 * all)) continue;
      busy = true;
      const z = (g - f) / (2 * h);
      const t = (z < 0 ? -1 : 1) / (Math.abs(z) + Math.hypot(1, z));
      const c = 1 / Math.hypot(1, t);
      roll(u, m, m * p, m * q, c, c * t);
      roll(v, n, n * p, n * q, c, c * t);
    }
  }
  const long = Float64Array.from({ length: n }, (_, j) => Math.hypot(...u.subarray(m * j, m * j + m)));
  const order = [...long.keys()].sort((p, q) => long[q] - long[p]);
  const size = Float64Array.from(order, (j) => long[j]);
  const tall = new Float64Array(m * n);
  const short = new Float64Array(n * n);
  order.forEach((j, k) => {
    // A piece stays the same when both sides change their sign. The column has its largest value above zero
    let most = 0;
    for (let i = 0; i < m; i++) if (Math.abs(u[m * j + i]) > Math.abs(most) * (1 + 1e-9)) most = u[m * j + i];
    const by = size[k] > 1e-13 * Math.sqrt(all) ? Math.sign(most) || 1 : 0;
    for (let i = 0; i < m; i++) tall[m * k + i] = by && (by * u[m * j + i]) / size[k];
    for (let i = 0; i < n; i++) short[n * k + i] = by * v[n * j + i];
    if (!by) size[k] = 0;
  });
  return { size, left: flat ? short : tall, right: flat ? tall : short, rows, columns };
}

const kept = new Map<string, Pieces>();
/** The same for a list in the environment. Its version says which numbers it holds, so nothing is worked out twice. */
export function svdOf(e: Float64Array, slot: number, n: number, version: number, rows: number, spend: (n: number) => void): Pieces | null {
  const columns = n / rows;
  if (!Number.isInteger(rows) || rows < 1 || !Number.isInteger(columns)) return null;
  const key = `${version}|${slot}|${rows}`;
  let one = kept.get(key);
  if (!one) {
    const a = e.subarray(slot, slot + n);
    if (!a.every(Number.isFinite)) return null;
    spend(n * 8);
    one = svd(a, rows, columns);
    if (kept.size > 7) kept.delete(kept.keys().next().value!);
    kept.set(key, one);
  }
  return one;
}
