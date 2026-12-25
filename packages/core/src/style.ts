/**
 * Looks as data: named styles, and the own colours of a document. Styles are put on the nodes once,
 * before anything is compiled, so a frame does not know of them. From weak to strong: `all`, the type,
 * the groups around the node, its own `style`, and what the node says itself.
 */
import { nearest } from "./expr.ts";
import type { Fields } from "./form.ts";
import { rgb, type RGB, type Theme } from "./look.ts";
import { fields, NODES, ownType, STYLE } from "./spec.ts";
import type { Issue, OwnTone, SceneNode, StemDoc } from "./types.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** What a style may say: one for a type also the fields of that type that can be left out. */
export function styleFields(doc: unknown, name: string): Fields {
  const type = Object.hasOwn(NODES, name) && name !== "group" ? NODES[name].fields : undefined;
  const free = (fs: Fields): Fields => Object.fromEntries(Object.entries(fs).flatMap(([k, f]) => (f.req || k === "label" || k === "about" ? [] : [[k, f]])));
  if (type) return { ...Object.fromEntries(Object.entries(STYLE).filter(([k]) => Object.hasOwn(type, k) || ["finish", "hatch", "about"].includes(k))), ...free(type) };
  const own = ownType(doc, name);
  return own ? { ...STYLE, ...Object.fromEntries(Object.entries(own.fields).filter(([k]) => k !== "label").map(([k, f]) => [k, { ...f, req: false }])) } : STYLE;
}

export function checkStyles(doc: StemDoc, out: Issue[]): void {
  for (const [name, s] of Object.entries(doc.styles ?? {})) {
    if (!isObj(s)) out.push({ level: "error", path: `styles.${name}`, message: "Expected an object with the fields of a style", hint: `Such as ${Object.keys(STYLE).join(", ")}` });
    else fields(s, styleFields(doc, name), `styles.${name}`, out, doc);
  }
  for (const [name, m] of Object.entries(doc.maps ?? {})) {
    let last = -1;
    const placed = m.filter((x) => Array.isArray(x)).length;
    if (placed && placed !== m.length) out.push({ level: "error", path: `maps.${name}`, message: "Mixes colours with a place and colours without", hint: 'Write every colour as "#rrggbb", or every one as [place, "#rrggbb"]' });
    else if (placed) m.forEach((x, i) => {
      const [s, c] = x as [unknown, unknown];
      const path = `maps.${name}.${i}`;
      if (typeof s !== "number" || !(s > last) || s > 1 || (i === 0 && s !== 0) || (i === m.length - 1 && s !== 1)) out.push({ level: "error", path: `${path}.0`, message: "The places go up from 0 to 1", hint: "The first colour is at 0 and the last at 1" });
      if (typeof s === "number") last = s;
      if (typeof c !== "string" || !/^#[0-9a-f]{6}$/i.test(c)) out.push({ level: "error", path: `${path}.1`, message: `"${String(c)}" is not a colour`, hint: "Write it as #rrggbb, such as #2a7fd0" });
    });
  }
}

type Layer = { name: string; s: Obj };
/** Which of two ways to paint a part an author meant: the one that is said closest to it. */
const PAINTED = ["tone", "color"];

/** The nodes with the styles on them. `from` learns which field came from which style. */
export function styled(doc: StemDoc, nodes: Record<string, SceneNode>, from: ReadonlyMap<string, Record<string, string>>, partOf: (id: string) => string | undefined, out: Issue[]): Record<string, SceneNode> {
  const styles = doc.styles ?? {};
  const layer = (name: string): Layer[] => (Object.hasOwn(styles, name) ? [{ name, s: styles[name] as Obj }] : []);
  const asked = (id: string): Layer[] => {
    const s = nodes[id].style;
    return (Array.isArray(s) ? s : s === undefined ? [] : [s]).flatMap((n) => {
      const name = String(n);
      if (Object.hasOwn(styles, name)) return layer(name);
      const near = nearest(name, Object.keys(styles));
      out.push({ level: "error", path: `nodes.${id}.style`, message: `There is no style "${name}"`, hint: near ? `Did you mean "${near}"?` : `Add it to styles: "${name}": { "opacity": 0.4 }` });
      return [];
    });
  };
  /** The style of an own part goes to what is in it. Its inputs have been given to the part already */
  const looks = (part: string): Layer[] => layer(part).map(({ name, s }) => ({ name, s: Object.fromEntries(Object.entries(s).filter(([k]) => Object.hasOwn(STYLE, k) && !Object.hasOwn(doc.parts?.[part]?.inputs ?? {}, k))) }));
  /** What a group passes on, the outermost group first */
  const passed = new Map<string, Layer[]>();
  const around = (id: string | undefined, depth = 0): Layer[] => {
    if (id === undefined || !Object.hasOwn(nodes, id) || depth > 32) return [];
    let ls = passed.get(id);
    if (!ls) {
      const part = partOf(id);
      passed.set(id, (ls = [...around(nodes[id].in, depth + 1), ...(part ? looks(part) : layer("group")), ...asked(id)]));
    }
    return ls;
  };
  const done: Record<string, SceneNode> = {};
  const all = layer("all");
  for (const id in nodes) {
    const n = nodes[id];
    const kind = Object.hasOwn(NODES, n.type) ? NODES[n.type] : undefined;
    done[id] = n;
    if (!kind) continue;
    if (n.type === "group") {
      around(id);
      continue;
    }
    const layers = [...all, ...layer(n.type), ...around(n.in), ...asked(id)];
    if (!layers.length) continue;
    const next: SceneNode = { ...n };
    const own = from.get(id);
    let changed = false;
    for (const { name, s } of layers.reverse()) {
      const before = new Set(Object.keys(next));
      const clash = (k: string) => (k === "material" ? PAINTED.some((x) => before.has(x)) || (n.type === "arrow" && name !== "arrow") : k === "tone" ? before.has("material") : kind.oneOf?.some((g) => g.includes(k) && g.some((x) => x !== k && before.has(x))));
      for (const [k, v] of Object.entries(s)) {
        if (k === "about") continue;
        if (k === "hatch") {
          if (!isObj(next.cut) || !isObj(v)) continue;
          next.cut = { ...v, ...next.cut };
        } else {
          if (before.has(k) || clash(k) || !(Object.hasOwn(kind.fields, k) || k === "finish")) continue;
          next[k] = v;
        }
        if (own) own[k === "hatch" ? "" : k] ??= `styles.${name}.${k}`;
        changed = true;
      }
    }
    if (changed) done[id] = next;
  }
  // A cut of a group is painted there
  for (const id in nodes) if (nodes[id].type === "group" && isObj(nodes[id].cut)) {
    let cut = nodes[id].cut as Obj;
    for (const { s } of [...all, ...around(id)].reverse()) if (isObj(s.hatch)) cut = { ...s.hatch, ...cut };
    if (cut !== nodes[id].cut) done[id] = { ...nodes[id], cut };
  }
  return done;
}

// ------------------------------------------------------------------ colours

export const lightOf = (t: OwnTone): string => (typeof t === "string" ? t : t.light);
export const darkOf = (t: OwnTone): string => (typeof t === "string" ? t : (t.dark ?? t.light));
const themes = new WeakMap<object, Map<string, Theme>>();
/** A theme with the own colours of a document in it. Made once for each. */
export function themeOf(doc: StemDoc, theme: Theme): Theme {
  if (!doc.tones) return theme;
  let had = themes.get(doc.tones);
  if (!had) themes.set(doc.tones, (had = new Map()));
  let t = had.get(theme.id);
  if (!t) {
    const own = Object.fromEntries(Object.entries(doc.tones).map(([k, c]) => [k, rgb((theme.dark ? darkOf : lightOf)(c))]));
    had.set(theme.id, (t = { ...theme, tones: { ...theme.tones, ...own } }));
  }
  return t;
}
/** The colour of a tone for the page around the scene, which knows light and dark by itself. Undefined for a tone of the format. */
export function toneCss(doc: StemDoc, tone: string): string | undefined {
  const t = doc.tones && Object.hasOwn(doc.tones, tone) ? doc.tones[tone] : undefined;
  return t === undefined ? undefined : `var(--stem-day, ${lightOf(t)}) var(--stem-night, ${darkOf(t)})`;
}

const bright = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
export const contrast = (a: RGB, b: RGB): number => {
  const [x, y] = [bright(a) + 0.05, bright(b) + 0.05];
  return x > y ? x / y : y / x;
};
/** The grounds that a scene stands on */
const GROUNDS = { light: rgb("#f6f6f6"), dark: rgb("#1b1b1c") };
/** Own colours that would be hard to see. */
export function faint(doc: StemDoc): Issue[] {
  return Object.entries(doc.tones ?? {}).flatMap(([name, t]) => (["light", "dark"] as const).flatMap((page): Issue[] => {
    const c = (page === "light" ? lightOf : darkOf)(t);
    const k = contrast(rgb(c), GROUNDS[page]);
    if (k >= 3) return [];
    const path = typeof t === "string" ? `tones.${name}` : `tones.${name}.${page === "dark" && t.dark === undefined ? "light" : page}`;
    return [{ level: "warning", path, message: `${c} is hard to see on a ${page} page: its contrast is ${k.toFixed(1)}, and 3 is needed`, hint: page === "light" ? "Take a darker colour for `light`" : typeof t === "string" || t.dark === undefined ? 'Give it a lighter colour for dark pages: { "light": "...", "dark": "..." }' : "Take a lighter colour for `dark`" }];
  }));
}
