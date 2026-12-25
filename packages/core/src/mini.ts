/**
 * The small second picture. It is drawn from the items that the scene has just drawn, with another
 * camera, so the scene is worked out once. A mark shows from where the large picture looks.
 */
import type { Camera } from "./camera.ts";
import { dot, type V3 } from "./math.ts";
import type { Item } from "./scene.ts";
import type { Stem } from "./stem.ts";
import type { Painter } from "./webgl.ts";

type Svg = typeof import("./svg.ts");
/** What the stage hands over after each picture. */
export type Drawn = { items: readonly Item[]; cam: Camera; gl: Painter | null; svg: Svg | null; quality: number };
const open = new WeakMap<Stem, (d: Drawn) => void>();
/** The small picture of a block, while there is one. */
export const miniOf = (s: Stem): ((d: Drawn) => void) | undefined => open.get(s);

const NS = "http://www.w3.org/2000/svg";
/** Share of half the smaller side at which the eye stands */
const REACH = 0.84;
/** The field that the eye sees, across and up, seen from the middle */
const WIDE = 0.5;

/** The mark in a picture of w by h: where the eye stands, what it sees, and whether it stands behind the scene. */
export function eyeOf(main: Pick<Camera, "dir" | "right" | "up">, mini: Pick<Camera, "dir" | "right" | "up">, w: number, h: number): { x: number; y: number; cone: string; behind: boolean } {
  const r = (Math.min(w, h) / 2) * REACH;
  const at = (v: V3, k: number): [number, number] => [w / 2 + dot(v, mini.right) * r * k, h / 2 - dot(v, mini.up) * r * k];
  const [x, y] = at(main.dir, 1);
  const wedge = (v: V3) => `M${x.toFixed(1)} ${y.toFixed(1)}L${[WIDE, -WIDE].map((k) => at(v, k).map((q) => q.toFixed(1)).join(" ")).join("L")}Z`;
  return { x, y, cone: wedge(main.right) + wedge(main.up), behind: dot(main.dir, mini.dir) < -0.1 };
}

/** Draws the small picture into an element for as long as it is there. Returns what takes it away again. */
export function mountMini(stem: Stem, host: HTMLElement): () => void {
  const canvas = document.createElement("canvas");
  const still = document.createElement("div");
  const mark = document.createElementNS(NS, "svg");
  const cone = document.createElementNS(NS, "path");
  const eye = document.createElementNS(NS, "g");
  mark.setAttribute("aria-hidden", "true");
  cone.setAttribute("data-part", "cone");
  eye.setAttribute("data-part", "eye");
  for (const [part, d] of [["ball", "M-9 0Q0 -9.5 9 0Q0 9.5 -9 0Z"], ["pupil", "M-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z"]]) {
    const p = eye.appendChild(document.createElementNS(NS, "path"));
    p.setAttribute("data-part", part);
    p.setAttribute("d", d);
  }
  mark.append(cone, eye);
  host.append(canvas, still, mark);
  const ctx = canvas.getContext("2d");
  let [w, h] = [host.clientWidth, host.clientHeight];
  let was = "";
  const paint = ({ items: all, cam, gl, svg, quality }: Drawn) => {
    if (!w || !h) return;
    const mini = stem.miniCamera(w / h);
    if (!mini) return;
    const { theme } = stem;
    // A zoom lens belongs to the large picture
    const items = stem.block.scene.loupes.size ? all.filter((i) => i.t !== "loupe") : all;
    if (gl && ctx) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2) * quality;
      const [pw, ph] = [Math.round(w * dpr), Math.round(h * dpr)];
      if (canvas.width !== pw || canvas.height !== ph) [canvas.width, canvas.height] = [pw, ph];
      gl.dpr = dpr;
      gl.paint(ctx, pw, ph, { items, cam: mini, theme, fade: stem.fade, mark: stem.snap.selected ? stem.mark : undefined, shadows: false });
    } else if (svg) still.innerHTML = svg.toSvg(items, mini, { width: w, theme, env: stem.env, fade: stem.focused ? stem.fade : undefined, labels: false });
    const { x, y, cone: field, behind } = eyeOf(cam, mini, w, h);
    if (field === was) return;
    was = field;
    cone.setAttribute("d", field);
    eye.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    mark.toggleAttribute("data-behind", behind);
  };
  open.set(stem, paint);
  const size = new ResizeObserver(() => {
    [w, h] = [host.clientWidth, host.clientHeight];
    was = "";
    stem.touch();
  });
  size.observe(host);
  stem.touch();
  return () => {
    size.disconnect();
    if (open.get(stem) === paint) open.delete(stem);
    host.replaceChildren();
  };
}
