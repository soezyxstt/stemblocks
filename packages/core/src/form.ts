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
  /** A colour, written as #rrggbb */
  hex?: boolean;
  /** The keys of a map are units, such as "m/s", and no names */
  units?: boolean;
  /** The name of a style of the document */
  style?: boolean;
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

/** Shapes that stay readable when many of them lie on each other: the runs of an ensemble */
export const DRAWN = ["trail", "line", "sphere", "cylinder", "box", "extrude", "arrow"] as const;

export const MATERIALS = ["aluminium", "steel", "iron", "graphite", "copper", "brass", "white", "glass", "water", "rubber", "concrete", "wood"] as const;
export const TONES = ["ink", "muted", "accent", "force", "reaction", "velocity", "acceleration", "moment", "field", "current", "hot", "cold", "ok", "warn"] as const;
export const MAPS = ["thermal", "signed", "depth", "phase", "incandescent"] as const;
export const FINISHES = ["matt", "satin", "polished", "metal", "glow"] as const;
export const TIPS = ["cone", "both", "dot", "bar", "none"] as const;

/** A tone, or a formula that picks one by state: "bad ? accent : cold" or "pick(k, cold, warn, accent)". */
export const freeTone = (doc = 'Meaning instead of material: forces, velocities, fields. Or a colour of `tones`, or a formula such as "x < 0 ? cold : hot"'): Field => ({ ...one(TONES, doc), or: expr() });

export const PAINT: Fields = {
  material: one(MATERIALS, "What it is made of"),
  tone: freeTone(),
  color: expr("A value shown as colour, through `map` over `range`"),
  map: one(MAPS, "thermal: cold to hot. signed: compression to tension. depth: low to high. phase: cyclic. incandescent: hot bodies, right for a temperature in K with the range [800, 3000]. Or a map of `maps`"),
  range: f("span", "The values at both ends of the colour map"),
  opacity: expr("0 to 1"),
  key: list(text(), 'Words for both ends of the colour map: ["Squeezed", "Pulled"], or ["{Tci}", "{Thi}"]. Shows a key below the scene', { min: 2, max: 2 }),
};
export const SHADE: Fields = { color: PAINT.color, map: PAINT.map, range: PAINT.range, key: PAINT.key };
const share = (doc: string) => f("number", doc);
export const FINISH: Field = {
  ...one(FINISHES, "How its surfaces take the light, with any colour: matt, satin, polished, metal, or glow, which shows its colour in any light"),
  or: obj({ rough: share("0 is a mirror, 1 is chalk"), metal: share("0 to 1"), glow: share("0 to 1") }, "Its own mixture"),
};
export const DASH: Field = { ...f("bool", "true, or a number that makes the dashes longer: 2 is twice as long"), or: f("number") };
export const LABEL_SIZE = f("number", "Size of its words, 1 by default");
export const TIP = one(TIPS, "Its head: cone by default, both ends, a dot, a bar or none");
export const TIP_SIZE = f("number", "Size of the head, 1 by default");
export const ENDS: Fields = { from: req(place("One end")), to: req(place("Other end")) };
/** Where a label stands */
export const side = (doc: string) => one(["left", "right", "top", "bottom"], doc);
/** The same, where the picture chooses by itself when nothing is said, and a formula may choose as well */
export const freeSide = (doc: string): Field => ({ ...one(["auto", "left", "right", "top", "bottom"], doc), or: expr() });
