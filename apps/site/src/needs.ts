/**
 * The vocabularies that a document uses, loaded with it. A page with a pendulum then does not carry the optics and the
 * chemistry of the others. In the built site build/vocabularies.ts writes what `load` does. The server that writes the
 * pages, and the site of a developer, have all of them from the start.
 */
import { load, of } from "virtual:vocabularies";
import { numbers } from "./numbers.ts";
import { keep } from "./ui/keep.ts";

const got = new Map<string, Promise<void>>();
const DONE = keep(Promise.resolve());
Object.assign(DONE, { status: "fulfilled", value: undefined });
const fetched = (which: number[]) => {
  if (!which.length) return DONE;
  const key = which.join();
  const p = got.get(key) ?? load(which).catch((e: unknown) => {
    // A phone in a tunnel may try again
    got.delete(key);
    throw e;
  });
  got.set(key, p);
  return keep(p);
};
export const needs = (doc: unknown): Promise<void> => fetched(numbers(doc, of));
export const all = () => fetched([...new Set(Object.values(of).flatMap((x) => Object.values(x)))].sort((a, b) => a - b));
