const CODES: Record<string, string> = { "<": "\\u003c", ">": "\\u003e", "\u2028": "\\u2028", "\u2029": "\\u2029" };
/** A value as JavaScript source. It cannot end the script element that it stands in. */
export const literal = (v: unknown): string => JSON.stringify(v).replace(/[<>\u2028\u2029]/g, (c) => CODES[c]);
