/** The pieces that the format is written with: kinds of fields, and the ones that many nodes share. */
export type Field = {
  t: "expr" | "vec" | "point" | "span" | "text" | "string" | "number" | "bool" | "enum" | "list" | "map" | "object" | "any";
  doc?: string;
  req?: boolean;
  of?: Field;
  values?: readonly string[];
  fields?: Fields;
  /** Another accepted shape */
  or?: Field;
  min?: number;
  max?: number;
  /** Also takes the name of a node, or of one of its ports, instead of three numbers */
  place?: boolean;
  /** It is the name of a node, and these are the types that fit. It follows when that node gets another name */
  node?: readonly string[];
  /** The node must be in the same group */
  here?: boolean;
};
export type Fields = Record<string, Field>;

export const f = (t: Field["t"], doc?: string, more: Partial<Field> = {}): Field => ({ t, doc, ...more });
export const req = (x: Field): Field => ({ ...x, req: true });
export const expr = (doc?: string) => f("expr", doc);
export const vec = (doc?: string) => f("vec", doc);
/** A place in the scene: three numbers, or "pump.out" */
export const place = (doc?: string, more: Partial<Field> = {}) => f("vec", doc, { place: true, ...more });
/** The name of another node, of one of these types */
export const node = (types: readonly string[], doc?: string, more: Partial<Field> = {}) => f("string", doc, { node: types, ...more });
export const text = (doc?: string) => f("text", doc);
export const one = (values: readonly string[], doc?: string) => f("enum", doc, { values });
export const list = (of: Field, doc?: string, more: Partial<Field> = {}) => f("list", doc, { of, ...more });
export const map = (of: Field, doc?: string) => f("map", doc, { of });
export const obj = (fields: Fields, doc?: string) => f("object", doc, { fields });

export const MATERIALS = ["aluminium", "steel", "iron", "graphite", "copper", "brass", "white", "glass", "water", "rubber", "concrete", "wood"] as const;
export const TONES = ["ink", "muted", "accent", "force", "reaction", "velocity", "acceleration", "moment", "field", "current", "hot", "cold", "ok", "warn"] as const;
export const MAPS = ["thermal", "signed", "depth", "phase"] as const;

export const PAINT: Fields = {
  material: one(MATERIALS, "What it is made of"),
  tone: one(TONES, "Meaning instead of material: forces, velocities, fields"),
  color: expr("A value shown as colour, through `map` over `range`"),
  map: one(MAPS, "thermal: cold to hot. signed: compression to tension. depth: low to high. phase: cyclic"),
  range: f("span", "The values at both ends of the colour map"),
  opacity: expr("0 to 1"),
  key: list(text(), 'Words for both ends of the colour map: ["Squeezed", "Pulled"], or ["{Tci}", "{Thi}"]. Shows a key below the scene', { min: 2, max: 2 }),
};
export const SHADE: Fields = { color: PAINT.color, map: PAINT.map, range: PAINT.range, key: PAINT.key };
export const ENDS: Fields = { from: req(place("One end")), to: req(place("Other end")) };
/** Where a label stands */
export const side = (doc: string) => one(["left", "right", "top", "bottom"], doc);
/** The same, where the picture chooses by itself when nothing is said, and a formula may choose as well */
export const freeSide = (doc: string): Field => ({ ...one(["auto", "left", "right", "top", "bottom"], doc), or: expr() });
