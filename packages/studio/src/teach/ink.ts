/** What the teacher draws: strokes that stay with their step, and every change can be taken back. */
export const INKS = [{ name: "Copper", light: "#c4491b", dark: "#ff8a5c" }, { name: "Blue", light: "#1f63c9", dark: "#6aa8ff" }, { name: "Ink", light: "#1c1c1e", dark: "#f1f1f1" }] as const;
/** Places are shares of the width and the height, so a stroke keeps its place when the window changes. */
export type Point = { x: number; y: number; /** 0 to 1 */ press: number };
export type Stroke = { ink: number; /** A pen that feels how hard it is pressed */ soft: boolean; points: Point[] };
/** Changes that can be taken back in one step of the lesson */
const PAST = 100;

export class InkBook {
  private readonly pages = new Map<string, { now: readonly Stroke[]; past: (readonly Stroke[])[] }>();
  private readonly heard = new Set<() => void>();
  strokes = (page: string): readonly Stroke[] => this.pages.get(page)?.now ?? NONE;
  canUndo = (page: string): boolean => !!this.pages.get(page)?.past.length;
  subscribe = (f: () => void): (() => void) => {
    this.heard.add(f);
    return () => void this.heard.delete(f);
  };
  private put(page: string, now: readonly Stroke[]): void {
    const old = this.pages.get(page);
    this.pages.set(page, { now, past: [...(old?.past ?? []), old?.now ?? NONE].slice(-PAST) });
    this.tell();
  }
  add(page: string, s: Stroke): void {
    if (s.points.length) this.put(page, [...this.strokes(page), s]);
  }
  /** Takes every stroke away that comes near the way from a to b. `near` is in pixels of a page w by h. */
  erase(page: string, a: Point, b: Point, near: number, w: number, h: number): void {
    const now = this.strokes(page);
    const left = now.filter((s) => !touches(s, a, b, near, w, h));
    if (left.length < now.length) this.put(page, left);
  }
  clear(page: string): void {
    if (this.strokes(page).length) this.put(page, NONE);
  }
  undo(page: string): void {
    const p = this.pages.get(page);
    if (!p?.past.length) return;
    this.pages.set(page, { now: p.past[p.past.length - 1], past: p.past.slice(0, -1) });
    this.tell();
  }
  private tell(): void {
    for (const f of [...this.heard]) f();
  }
}
const NONE: readonly Stroke[] = [];

type P2 = readonly [number, number];
const toLine = ([px, py]: P2, [ax, ay]: P2, [bx, by]: P2): number => {
  const [dx, dy] = [bx - ax, by - ay];
  const k = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - k * dx, py - ay - k * dy);
};
const side = (a: P2, b: P2, c: P2) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
/** How far two lines are from each other. */
const apart = (a: P2, b: P2, c: P2, d: P2): number =>
  side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0 ? 0 : Math.min(toLine(a, c, d), toLine(b, c, d), toLine(c, a, b), toLine(d, a, b));
export function touches(s: Stroke, a: Point, b: Point, near: number, w: number, h: number): boolean {
  const at = (p: Point): P2 => [p.x * w, p.y * h];
  const [from, to] = [at(a), at(b)];
  return s.points.some((p, i) => apart(at(s.points[Math.max(0, i - 1)]), at(p), from, to) <= near);
}
