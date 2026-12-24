import sharp from "sharp";

type Point = [number, number];

/** Simplify a contour to within one pixel of the projected model. */
function simplify(points: Point[]): Point[] {
  const [x, y] = points[0];
  const [u, v] = points[points.length - 1];
  const dx = u - x, dy = v - y;
  let far = 1.15, at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b] = points[i];
    const t = Math.max(0, Math.min(1, ((a - x) * dx + (b - y) * dy) / (dx * dx + dy * dy || 1)));
    const distance = Math.hypot(a - x - t * dx, b - y - t * dy);
    if (distance > far) { far = distance; at = i; }
  }
  return at ? [...simplify(points.slice(0, at + 1)).slice(0, -1), ...simplify(points.slice(at))] : [[x, y], [u, v]];
}

/** Follow the outside edges of three tones in the model's own hidden-surface render.
 * Each contour runs clockwise around the darker pixels. Sort by height for the pen. */
export async function outline(file: URL) {
  const w = 1080, h = 800;
  const pixels = await sharp(file.pathname).resize(w, h).greyscale().blur(0.9).raw().toBuffer();
  const lines: { y: number; d: string; tone: number }[] = [];
  for (const tone of [225, 154, 72]) {
    const edges = new Map<number, number>();
    for (let i = w; i < pixels.length - w; i++) {
      if (pixels[i] >= tone) continue;
      if (pixels[i - w] >= tone) edges.set(i, i + 1);
      if (pixels[i + 1] >= tone) edges.set(i + 1, i + 1 + w);
      if (pixels[i + w] >= tone) edges.set(i + 1 + w, i + w);
      if (pixels[i - 1] >= tone) edges.set(i + w, i);
    }
    for (const start of edges.keys()) {
      const points: Point[] = [];
      let i = start;
      while (edges.has(i)) {
        points.push([i % w, Math.floor(i / w)]);
        const next = edges.get(i)!;
        edges.delete(i);
        i = next;
      }
      if (points.length < 20) continue;
      const path = simplify(points);
      if (path.length < 3) continue;
      const y = points.reduce((sum, p) => sum + p[1], 0) / points.length;
      lines.push({ y, d: "M" + path.join(" ") + (i === start ? "Z" : ""), tone });
    }
  }
  return lines.sort((a, b) => b.y - a.y).map(({ y, d, tone }) =>
    `<path pathLength="1" style="--delay:${Math.round(1550 * (1 - y / h))}ms" opacity="${tone === 225 ? 1 : 0.56}" d="${d}"/>`
  ).join("");
}
