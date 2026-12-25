/** The document format in short, made from the spec. The command line and the MCP server show it. */
import { BINDERS, BUILTINS, CONSTANTS } from "./expr.ts";
import { COMMON, DOC, NODES, type Field } from "./spec.ts";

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

/** All sections and node types, one line each. */
export const formatList = (): string => [
  "Sections of a document:", ...Object.entries(DOC).map(([k, f]) => `  ${k}${f.req ? " (needed)" : ""}: ${f.doc ?? words(f)}`),
  "\nNode types:", ...Object.entries(NODES).map(([k, n]) => `  ${k}: ${n.doc}`),
].join("\n");

/** One section, one node type, "nodes" or "formulas". Undefined when there is no such topic. */
export function formatOf(topic: string): string | undefined {
  if (Object.hasOwn(NODES, topic)) return [`${topic}: ${NODES[topic].doc}`, ...table(NODES[topic].fields), `Like every node it also takes ${Object.keys(COMMON).join(", ")}. See: format nodes`].join("\n");
  if (topic === "nodes") return ["What every node takes:", ...table(COMMON)].join("\n");
  if (topic === "formulas") return [
    `A formula is a number or text such as "A*cos(w*t) + (x > 0 ? 1 : 0)". It knows t, params, vars, states, lists, fns and ${Object.keys(CONSTANTS).join(", ")}, where none leaves a value out.\nOperators: + - * / % ^ < > <= >= == != && || ! and c ? a : b. A product needs its *. Angles are in radians.\nFunctions:`,
    ...Object.entries(BUILTINS).filter(([, b]) => !b.units).map(([k, b]) => `  ${b.doc.startsWith(`${k}(`) ? b.doc : `${k}: ${b.doc}`}`), ...Object.values(BINDERS).map((b) => `  ${b}`),
    "Properties of water, steam and R134a, such as water_h(P, T): see format fluids",
  ].join("\n");
  if (topic === "fluids") return ["Properties of water, steam and the refrigerant R134a, for formulas. P in kPa, T in K, h in kJ/kg, s in kJ/kg/K, v in m^3/kg. Outside of their range they give no value:", ...fluids.map(([, b]) => `  ${b.doc}`)].join("\n");
  if (Object.hasOwn(DOC, topic)) return table({ [topic]: DOC[topic] }).join("\n");
}
export const noFormat = (topic: string): string => `There is no "${topic}". Sections: ${SECTIONS.join(", ")}. Nodes: ${NODE_TYPES.join(", ")}. Also: nodes, formulas, fluids`;
