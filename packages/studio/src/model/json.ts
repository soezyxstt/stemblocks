/** Reads JSON and remembers where everything stands, so that an error has a place and a place has an entry. */
export type Range = { /** The name, or the value in a list */ from: number; value: number; to: number };
export type Slip = { at: number; line: number; column: number; message: string };
export type Read = { value?: unknown; slip?: Slip; places: Map<string, Range> };

const SHOW: Record<string, string> = { "": "the end of the text" };
class Stop extends Error {
  at: number;
  constructor(message: string, at: number) {
    super(message);
    this.at = at;
  }
}
export function lineOf(text: string, at: number): { line: number; column: number } {
  const before = text.slice(0, at);
  const line = before.split("\n").length;
  return { line, column: at - before.lastIndexOf("\n") };
}
export function readJson(text: string): Read {
  const places = new Map<string, Range>();
  let p = 0;
  const found = () => `"${SHOW[text[p] ?? ""] ?? text[p]}"`.replace(/^"(the end.*)"$/, "$1");
  const space = () => {
    while (p < text.length && " \t\n\r".includes(text[p])) p++;
  };
  const string = (): string => {
    const from = p++;
    while (p < text.length && text[p] !== '"') {
      if (text[p] === "\n") throw new Stop("The text is not closed. Put a \" at its end", from);
      p += text[p] === "\\" ? 2 : 1;
    }
    if (p >= text.length) throw new Stop("The text is not closed. Put a \" at its end", from);
    p++;
    try {
      return JSON.parse(text.slice(from, p)) as string;
    } catch {
      throw new Stop("This text has a \\ or a character that JSON does not know. Write \\\\ for a \\", from);
    }
  };
  const value = (path: string, depth: number): void => {
    if (depth > 60) throw new Stop("Nested too deeply", p);
    space();
    const ch = text[p];
    if (ch === "{" || ch === "[") {
      const [close, map] = ch === "{" ? ["}", true] : ["]", false];
      p++;
      const names = new Set<string>();
      for (let i = 0; ; i++) {
        space();
        if (text[p] === close && !i) break;
        if (text[p] === close) throw new Stop(`There is a comma before the "${close}". Take the comma out`, text.lastIndexOf(",", p));
        const from = p;
        let key = String(i);
        if (map) {
          if (text[p] !== '"') throw new Stop(text[p] === undefined ? `A "}" is missing at the end` : `Expected a name in quotes, but found ${found()}`, p);
          key = string();
          if (names.has(key)) throw new Stop(`The name "${key}" is here twice`, from);
          if (key === "__proto__") throw new Stop(`The name "${key}" cannot be used`, from);
          names.add(key);
          space();
          if (text[p] !== ":") throw new Stop(`Expected a ":" after "${key}", but found ${found()}`, p);
          p++;
          space();
        }
        const own = path ? `${path}.${key}` : key;
        const start = p;
        // Known while it is read, so that a broken entry still has a place
        places.set(own, { from, value: start, to: text.length });
        value(own, depth + 1);
        places.set(own, { from, value: start, to: p });
        space();
        if (text[p] === ",") p++;
        else if (text[p] === close) break;
        else throw new Stop(text[p] === undefined ? `A "${close}" is missing at the end` : `Expected a "," or a "${close}", but found ${found()}`, p);
      }
      p++;
    } else if (ch === '"') string();
    else {
      const word = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)(?![\w.])/.exec(text.slice(p, p + 400));
      if (!word) throw new Stop(ch === undefined ? "A value is missing at the end" : /[A-Za-z_]/.test(ch) ? "Put a formula in quotes" : `Expected a value, but found ${found()}`, p);
      p += word[0].length;
    }
  };
  try {
    value("", 0);
    space();
    if (p < text.length) throw new Stop(`Nothing may follow the document, but there is ${found()}`, p);
    return { value: JSON.parse(text), places };
  } catch (e) {
    const at = Math.min(e instanceof Stop ? e.at : p, text.length);
    return { slip: { at, ...lineOf(text, at), message: (e as Error).message }, places };
  }
}
/** The innermost entry at a position. */
export function pathAt(places: Read["places"], at: number): string {
  let best = "";
  let size = Infinity;
  for (const [path, r] of places) if (at >= r.from && at <= r.to && r.to - r.from <= size) [best, size] = [path, r.to - r.from];
  return best;
}
/** Where a place of the checker is. A missing field is shown at the entry it is missing from. */
export function rangeOf(places: Read["places"], path: string): Range | undefined {
  for (let at = path; at; at = at.includes(".") ? at.slice(0, at.lastIndexOf(".")) : "") {
    const r = places.get(at);
    if (r) return r;
  }
  return undefined;
}
