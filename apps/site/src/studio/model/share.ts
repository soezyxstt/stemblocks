/**
 * A link that holds the whole document. It stands after the #, which a browser does not send to any
 * server. What comes out of such a link is from a stranger: it is bounded, read as data, and checked.
 */
import { tooLarge } from "./core.ts";
import { readJson } from "./json.ts";
import { isObj } from "./paths.ts";

export const KEY = "doc";
/** Longer links are cut by some mail and chat programs. */
export const LONG = 8000;
const MAX_LINK = 400_000;
const MAX_TEXT = 1_000_000;

const toUrl = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};
const fromUrl = (s: string) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/** Reads a stream, and stops when more comes out than a document can be. */
async function drain(stream: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let size = 0;
  const r = stream.getReader();
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await r.cancel().catch(() => {});
      throw new Error("The document in this link is too large");
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
const pass = (b: Uint8Array, by: CompressionStream | DecompressionStream) => new Blob([b as BlobPart]).stream().pipeThrough(by as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);

export async function pack(doc: object): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(doc));
  return `1.${toUrl(await drain(pass(bytes, new CompressionStream("deflate-raw")), MAX_LINK))}`;
}
export async function unpack(s: string): Promise<object> {
  if (s.length > MAX_LINK) throw new Error("The document in this link is too large");
  if (!/^1\.[A-Za-z0-9_-]+$/.test(s)) throw new Error("This link is not complete. Ask for it again, or for the JSON file");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await drain(pass(fromUrl(s.slice(2)), new DecompressionStream("deflate-raw")), MAX_TEXT));
  } catch (e) {
    if (/too large/.test((e as Error).message)) throw e;
    throw new Error("This link is damaged. A part of it may be missing. Ask for it again, or for the JSON file");
  }
  const { value, slip } = readJson(text);
  if (slip || !isObj(value)) throw new Error("There is no StemBlocks document in this link");
  const large = tooLarge(value);
  if (large) throw new Error(large);
  return value;
}
export async function linkTo(doc: object, page: string): Promise<string> {
  const url = new URL(page);
  url.search = "";
  url.hash = `${KEY}=${await pack(doc)}`;
  return url.href;
}
export const fromHash = (hash: string): string | null => new URLSearchParams(hash.replace(/^#/, "")).get(KEY);
