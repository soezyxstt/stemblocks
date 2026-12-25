/** The number of the vocabulary behind a type of node, a layout and a field of a group */
export type Numbers = Record<"type" | "layout" | "field", Record<string, number>>;

/** The vocabularies that a document, a patch or a list of them names. */
export function numbers(doc: unknown, of: Numbers): number[] {
  const found = new Set<number>();
  const add = (table: Record<string, number>, k: unknown) => {
    if (typeof k === "string" && Object.hasOwn(table, k)) found.add(table[k]);
  };
  const walk = (x: unknown) => {
    if (!x || typeof x !== "object") return;
    const { type, layout } = x as { type?: unknown; layout?: unknown };
    add(of.type, type);
    add(of.layout, layout);
    if (type === "group") Object.keys(x).forEach((k) => add(of.field, k));
    Object.values(x).forEach(walk);
  };
  walk(doc);
  return [...found].sort((a, b) => a - b);
}
