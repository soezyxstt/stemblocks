/** The document format in short, made from the spec. The command line and the MCP server show it. */
import { BINDERS, BUILTINS, CONSTANTS } from "./expr.ts";
import { DASH, LABEL_SIZE, PAINT, TIP, TIP_SIZE } from "./form.ts";
import { COMMON, DOC, isCommon, NODES, ownType, STYLE, type Field } from "./spec.ts";
import { styleFields } from "./style.ts";

export const SECTIONS: readonly string[] = Object.keys(DOC);
export const NODE_TYPES: readonly string[] = Object.keys(NODES);

const fluids = Object.entries(BUILTINS).filter(([, b]) => b.units);

const words = (f: Field): string => {
  const t = f.t === "expr" ? "number or formula" : f.t === "vec" ? (f.place ? '[x, y, z] or "node.port"' : "[x, y, z]") : f.t === "point" ? "[x, y]" : f.t === "span" ? "[from, to]" : f.t === "enum" ? f.values!.join(" | ") : f.t === "list" ? `list of ${f.of ? words(f.of) : "values"}` : f.t === "map" ? "object by name" : f.t;
  return f.or ? `${t}, or ${words(f.or)}` : t;
};
const table = (fs: Record<string, Field>, pad = "  "): string[] => Object.entries(fs).flatMap(([k, f]) => {
  const inner = f.fields ?? (f.t === "map" || f.t === "list" ? f.of?.fields : undefined);
  return [`${pad}${k}${f.req ? " (needed)" : ""}: ${words(f)}${f.doc ? `. ${f.doc}` : ""}`, ...(inner && pad.length < 6 ? table(inner, pad + "  ") : [])];
});

type Own = { parts?: Record<string, unknown>; styles?: Record<string, unknown>; tones?: Record<string, unknown>; maps?: Record<string, unknown> };
const names = (x: Record<string, unknown> | undefined) => Object.keys(x ?? {});
/** All sections and node types, one line each. With a document also what it defines for itself. */
export const formatList = (doc?: Own): string => [
  "Sections of a document:", ...Object.entries(DOC).map(([k, f]) => `  ${k}${f.req ? " (needed)" : ""}: ${f.doc ?? words(f)}`),
  ...(names(doc?.parts).length ? ["\nParts of this document, used like types:", ...names(doc!.parts).map((k) => `  ${k}: ${ownType(doc, k)?.doc}`)] : []),
  ...(["styles", "tones", "maps"] as const).flatMap((k) => (names(doc?.[k]).length ? [`\nIts own ${k}: ${names(doc![k]).join(", ")}`] : [])),
  "\nNode types:", ...Object.entries(NODES).map(([k, n]) => `  ${k}: ${n.doc}`),
].join("\n");

/** Fields that every node takes, and the ones for colour and lines that many share */
const ANY: Record<string, Field> = Object.assign(Object.create(null), PAINT, { dash: DASH, tip: TIP, tipSize: TIP_SIZE, labelSize: LABEL_SIZE }, COMMON);

const PARTS = `Example:
  "parts": { "cell": {
    "about": "One battery cell",
    "inputs": { "V": { "value": 3.7, "unit": "V", "label": "Voltage" }, "name": { "kind": "text", "value": "" } },
    "vars": { "h": "0.6 + V/10" },
    "nodes": {
      "can": { "type": "cylinder", "r": 0.2, "h": "h", "at": [0, "h/2", 0], "material": "copper" },
      "name": { "type": "label", "text": "{name}", "at": [0, "h/2", 0.2] }
    },
    "ports": { "plus": [0, "h", 0], "minus": [0, 0, 0] },
    "legend": "V"
  } },
  "nodes": { "a": { "type": "cell", "V": "V1", "name": "A" }, "b": { "type": "cell", "at": [1, 0, 0] }, "w": { "type": "wire", "from": "a.plus", "to": "b.minus" } }
Formulas inside know the inputs, the vars of the part, and every name of the document. What is inside is called a/can from outside.`;
const STYLES = `Example:
  "styles": { "all": { "labelSize": 0.9 }, "arrow": { "tip": "dot" }, "ghost": { "opacity": 0.3 } }
  "nodes": { "old": { "type": "box", "size": [1, 1, 1], "style": "ghost" } }`;

/** One section, one node type, "nodes" or "formulas". Undefined when there is no such topic. With a document also its own parts, styles, tones and maps. */
export function formatOf(topic: string, doc?: Own): string | undefined {
  const type = ownType(doc, topic);
  if (type) {
    const def = doc!.parts![topic] as { ports?: Record<string, unknown>; nodes: Record<string, { type: string }> };
    return [`${topic}, a part of this document: ${type.doc}`, ...table(type.fields), ...(names(def.ports).length ? [`Ports: ${names(def.ports).map((p) => `<id>.${p}`).join(", ")}`] : []), `Made of ${Object.entries(def.nodes).map(([k, n]) => `${k} (${n.type})`).join(", ")}`, `Like every node it also takes ${Object.keys(COMMON).join(", ")}. See: format nodes`].join("\n");
  }
  if (Object.hasOwn(NODES, topic)) return [`${topic}: ${NODES[topic].doc}`, ...table(NODES[topic].fields), `Like every node it also takes ${Object.keys(COMMON).filter((k) => isCommon(topic, k)).join(", ")}. See: format nodes`].join("\n");
  if (topic === "nodes") return ["What every node takes:", ...table(COMMON)].join("\n");
  if (topic === "formulas") return [
    `A formula is a number or text such as "A*cos(w*t) + (x > 0 ? 1 : 0)". It knows t, params, vars, states, lists, fns and ${Object.keys(CONSTANTS).join(", ")}, where none leaves a value out.\nOperators: + - * / % ^ < > <= >= == != && || ! and c ? a : b. A product needs its *. Angles are in radians.\nFunctions:`,
    ...Object.entries(BUILTINS).filter(([, b]) => !b.units).map(([k, b]) => `  ${b.doc.startsWith(`${k}(`) ? b.doc : `${k}: ${b.doc}`}`), ...Object.values(BINDERS).map((b) => `  ${b}`),
    "Properties of water, steam and R134a, such as water_h(P, T): see format fluids",
  ].join("\n");
  if (topic === "fluids") return ["Properties of water, steam and the refrigerant R134a, for formulas. P in kPa, T in K, h in kJ/kg, s in kJ/kg/K, v in m^3/kg. Outside of their range they give no value:", ...fluids.map(([, b]) => `  ${b.doc}`)].join("\n");
  if (topic === "parts") return [...table({ parts: DOC.parts }), PARTS].join("\n");
  if (topic === "styles") return [`styles: ${DOC.styles.doc}. For every style:`, ...table(STYLE), "The style of a type takes the other fields of that type as well. From weak to strong: all, the type, the groups around, `style`, the node itself.", STYLES].join("\n");
  const common = ANY[topic];
  if (Object.hasOwn(DOC, topic)) return [...table({ [topic]: DOC[topic] }), ...(common ? ["\nA node has a field of this name too:", ...table({ [topic]: common })] : [])].join("\n");
  if (common) return [`A field of ${Object.hasOwn(COMMON, topic) ? "every node" : "many nodes"}:`, ...table({ [topic]: common })].join("\n");
  for (const k of ["styles", "tones", "maps"] as const) {
    const own = doc?.[k];
    if (own && Object.hasOwn(own, topic)) return [`${topic}, one of the ${k} of this document: ${JSON.stringify(own[topic])}`, ...(k === "styles" ? ["It can say:", ...table(styleFields(doc, topic))] : [])].join("\n");
  }
}
export const noFormat = (topic: string, doc?: Own): string => `There is no "${topic}". Sections: ${SECTIONS.join(", ")}. ${names(doc?.parts).length ? `Parts: ${names(doc!.parts).join(", ")}. ` : ""}Nodes: ${NODE_TYPES.join(", ")}. Also: nodes, formulas, fluids, and the name of a field that nodes share, such as repeat, show or tone`;
