/** Lets use() read a promise at once after it has settled, so a page that was loaded ahead opens without its waiting state. */
export function keep<T>(p: Promise<T>): Promise<T> {
  const q = p as Promise<T> & { status?: string; value?: T; reason?: unknown };
  if (q.status) return q;
  q.status = "pending";
  q.then((v) => { q.status = "fulfilled"; q.value = v; }, (e: unknown) => { q.status = "rejected"; q.reason = e; });
  return q;
}
