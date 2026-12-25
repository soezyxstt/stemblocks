/**
 * The small second picture. It is drawn from the items that the scene has just drawn, with another
 * camera, so the scene is worked out once. A mark shows from where the large picture looks.
 */
import { project, type Camera } from "./camera.ts";
import type { Env } from "./expr.ts";
import { dot, type V3 } from "./math.ts";
import type { Item, LabelItem } from "./scene.ts";
import type { Stem } from "./stem.ts";
import { toneCss } from "./style.ts";
import { math, partText, plain, texNow } from "./text.ts";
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
const SIDE: Record<string, string> = { left: "translate(calc(-100% - 5px), -50%)", right: "translate(5px, -50%)", top: "translate(-50%, calc(-100% - 4px))", bottom: "translate(-50%, 5px)", center: "translate(-50%, -50%)" };
const SIDES = ["top", "bottom", "right", "left", "center"] as const;

export type MiniLabel = { item: LabelItem; x: number; y: number; side: string; alpha: number; text: string };
type Rect = [x0: number, y0: number, x1: number, y1: number];
const hits = (a: Rect, b: Rect) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** Places readable, non-overlapping part names inside the small picture, clear of its corner controls. */
export function miniLabels(items: readonly Item[], mini: Camera, w: number, h: number, o: { env: Env; locale: string; fade: (node: string) => number }): MiniLabel[] {
  if (w < 60 || h < 40) return [];
  // Keep clear of the view name at top-left and the close button at top-right
  const taken: Rect[] = [[0, 0, 56, 24], [w - 30, 0, w, 28]];
  const out: MiniLabel[] = [];
  const boxFor = (px: number, py: number, side: string, bw: number, bh: number): Rect => {
    if (side === "left") return [px - 5 - bw, py - bh / 2, px - 5, py + bh / 2];
    if (side === "right") return [px + 5, py - bh / 2, px + 5 + bw, py + bh / 2];
    if (side === "top") return [px - bw / 2, py - 4 - bh, px + bw / 2, py - 4];
    if (side === "bottom") return [px - bw / 2, py + 5, px + bw / 2, py + 5 + bh];
    return [px - bw / 2, py - bh / 2, px + bw / 2, py + bh / 2];
  };
  for (const l of items) {
    if (l.t !== "label" || l.inside) continue;
    const alpha = l.alpha * o.fade(l.node);
    if (alpha <= 0.2) continue;
    const p = project(mini, ...l.at);
    if (!(p[2] > 0 && p[0] > 0.02 && p[0] < 0.98 && p[1] > 0.02 && p[1] < 0.98)) continue;
    const text = plain(l.text, l.values ?? o.env, o.locale).trim();
    if (!text) continue;
    const bw = Math.min(w, text.length * 6.4 + 4);
    const bh = 14;
    if (bw > w * 0.72) continue;
    const [px, py] = [p[0] * w, p[1] * h];
    const order = [l.side, ...SIDES.filter((s) => s !== l.side)];
    for (const side of order) {
      const r = boxFor(px, py, side, bw, bh);
      if (r[0] < 3 || r[2] > w - 3 || r[1] < 2 || r[3] > h - 2) continue;
      if (taken.some((b) => hits(r, b))) continue;
      taken.push([r[0] - 2, r[1] - 1, r[2] + 2, r[3] + 1]);
      out.push({ item: l, x: px, y: py, side, alpha: Math.round(alpha * 100) / 100, text });
      break;
    }
  }
  return out;
}

/** The mark in a picture of w by h: where the eye stands, what it sees, and whether it stands behind the scene. */
export function eyeOf(main: Pick<Camera, "dir" | "right" | "up">, mini: Pick<Camera, "dir" | "right" | "up">, w: number, h: number): { x: number; y: number; cone: string; behind: boolean } {
  const r = (Math.min(w, h) / 2) * REACH;
  const at = (v: V3, k: number): [number, number] => [w / 2 + dot(v, mini.right) * r * k, h / 2 - dot(v, mini.up) * r * k];
  const [x, y] = at(main.dir, 1);
  const wedge = (v: V3) => `M${x.toFixed(1)} ${y.toFixed(1)}L${[WIDE, -WIDE].map((k) => at(v, k).map((q) => q.toFixed(1)).join(" ")).join("L")}Z`;
  return { x, y, cone: wedge(main.right) + wedge(main.up), behind: dot(main.dir, mini.dir) < -0.1 };
}

/** Draws the small picture into an element for as long as it is there. Returns what takes it away again. */
export function mountMini(stem: Stem, host: HTMLElement, o: { tex?: (src: string) => string } = {}): () => void {
  const canvas = document.createElement("canvas");
  const still = document.createElement("div");
  const labels = document.createElement("div");
  labels.dataset.slot = "stem-mini-labels";
  labels.setAttribute("aria-hidden", "true");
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
  host.append(canvas, still, labels, mark);
  const ctx = canvas.getContext("2d");
  let [w, h] = [host.clientWidth, host.clientHeight];
  let was = "";
  type Word = { el: HTMLElement; src: unknown; live: { at: Text | HTMLElement; k: number; was?: string }[]; seen: number; side?: string };
  const pool = new Map<string, Word>();
  let round = 0;
  const maths = (s: string) => (o.tex ? o.tex(s) : math(s, (n) => stem.block.flat.params?.[n]?.tex));
  const build = (l: LabelItem): Word => {
    const el = document.createElement("span");
    el.dataset.slot = "stem-label";
    el.dataset.tone = l.tone;
    const own = toneCss(stem.block.doc, l.tone);
    if (own) el.style.setProperty("--tone", own);
    const live: Word["live"] = [];
    l.text.forEach((q, k) => {
      if (q.t === "tex") {
        const s = el.appendChild(document.createElement("span"));
        if (q.live) live.push({ at: s, k });
        else s.innerHTML = maths(q.s);
      } else {
        const at = el.appendChild(document.createTextNode(""));
        if (q.t === "value") live.push({ at, k });
        else at.data = q.s;
      }
    });
    labels.append(el);
    return { el, src: l.text, live, seen: 0 };
  };
  const paint = ({ items: all, cam, gl, svg, quality }: Drawn) => {
    if (!w || !h) return;
    const mini = stem.miniCamera(w / h);
    if (!mini) return;
    const { theme } = stem;
    // A zoom lens belongs to the large picture
    const items = stem.block.scene.loupes.size ? all.filter((i) => i.t !== "loupe") : all;
    if (gl && ctx) {
      if (canvas.style.display) {
        canvas.style.display = "";
        still.replaceChildren();
      }
      const dpr = Math.min(window.devicePixelRatio || 1, 2) * quality;
      const [pw, ph] = [Math.round(w * dpr), Math.round(h * dpr)];
      if (canvas.width !== pw || canvas.height !== ph) [canvas.width, canvas.height] = [pw, ph];
      gl.dpr = dpr;
      gl.paint(ctx, pw, ph, { items, cam: mini, theme, fade: stem.fade, mark: stem.snap.selected ? stem.mark : undefined, shadows: false });
    } else if (svg) {
      canvas.style.display = "none";
      still.innerHTML = svg.toSvg(items, mini, { width: w, theme, env: stem.env, fade: stem.focused ? stem.fade : undefined, labels: false });
    }
    round++;
    for (const p of miniLabels(items, mini, w, h, { env: stem.env, locale: stem.locale, fade: stem.fade })) {
      const l = p.item;
      let q = pool.get(l.key);
      if (q && q.src !== l.text) {
        q.el.remove();
        q = undefined;
      }
      if (!q) pool.set(l.key, (q = build(l)));
      q.seen = round;
      const env: Env = l.values ?? stem.env;
      for (const one of q.live) {
        const x = l.text[one.k];
        const s = x.t === "tex" ? texNow(x, env, stem.locale) : partText(x, env, stem.locale);
        if (one.was === s) continue;
        one.was = s;
        if (x.t === "tex") (one.at as HTMLElement).innerHTML = maths(s);
        else (one.at as Text).data = s;
      }
      q.el.style.opacity = String(p.alpha);
      q.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) ${SIDE[p.side] ?? SIDE.right}`;
    }
    for (const [k, q] of pool) if (q.seen !== round) (q.el.remove(), pool.delete(k));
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
    pool.clear();
    host.replaceChildren();
  };
}
