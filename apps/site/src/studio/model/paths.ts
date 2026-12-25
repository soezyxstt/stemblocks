/** Places in a document, written as the checker writes them: "nodes.spring.from.0". */
export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
export const split = (path: string): string[] => (path ? path.split(".") : []);
const own = (v: unknown, k: string): unknown => (typeof v === "object" && v !== null && Object.hasOwn(v, k) ? (v as Obj)[k] : undefined);
export const get = (v: unknown, path: string): unknown => split(path).reduce(own, v);

/** A copy with another value at a place. `undefined` takes the entry out. The order of names stays. */
export function put<T>(root: T, path: string | string[], value: unknown): T {
  const [k, ...rest] = typeof path === "string" ? split(path) : path;
  if (k === undefined) return value as T;
  const old = own(root, k);
  const next = rest.length ? put(old ?? (/^\d+$/.test(rest[0]) ? [] : {}), rest, value) : value;
  if (Array.isArray(root)) {
    const out = [...root];
    if (next === undefined) out.splice(+k, 1);
    else out[Math.min(+k, out.length)] = next;
    return out as T;
  }
  const out = { ...(isObj(root) ? root : {}) } as Obj;
  if (next === undefined) delete out[k];
  else out[k] = next;
  return out as T;
}
/** Gives an entry another name and leaves it where it stands. */
export const rekey = (o: Obj, from: string, to: string): Obj => Object.fromEntries(Object.entries(o).map(([k, v]) => [k === from ? to : k, v]));

/** Sections whose entries have a name or a number, so that an entry can be selected. */
export const ENTRIES = ["nodes", "params", "states", "lists", "vars", "fns", "fields", "events", "plots", "readouts", "equations", "story", "checks", "parts", "styles", "tones", "maps"] as const;
/** The entry a place belongs to: "nodes.spring.from.0" is in "nodes.spring", "time.rate" in "time". */
export function entryOf(path: string): string | null {
  const [a, b] = split(path);
  if (!a) return null;
  return (ENTRIES as readonly string[]).includes(a) ? (b === undefined ? null : `${a}.${b}`) : "block";
}
export const within = (path: string, place: string) => path === place || path.startsWith(`${place}.`);
