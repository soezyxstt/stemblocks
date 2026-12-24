/**
 * Files, seen from outside: only JSON below the allowed folders, after every link is followed. The
 * caller is an assistant that may repeat what a web page told it, so a path is never trusted.
 */
import { constants, realpathSync } from "node:fs";
import { open, realpath, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** Larger than any document that the core accepts, with room for white space. */
const MOST = 2_000_000;
export type Roots = readonly { /** As it was given */ given: string; /** Without links */ real: string }[];

/**
 * The folders that may be used. Without any, it is the folder the server was started in, unless that is
 * the whole disk or the whole home folder: desktop apps start a server there, and nobody chose it.
 */
export function rootsOf(given: readonly string[], cwd = process.cwd()): Roots {
  const real = (p: string) => {
    try {
      return realpathSync(p);
    } catch {
      throw new Error(`--root ${p}: there is no such folder`);
    }
  };
  if (given.length) return given.map((p) => ({ given: resolve(cwd, p), real: real(resolve(cwd, p)) }));
  const here = real(cwd);
  return here === dirname(here) || here === real(homedir()) ? [] : [{ given: cwd, real: here }];
}

const inside = (root: string, path: string) => {
  const r = relative(root, path);
  return r !== ".." && !r.startsWith(`..${sep}`) && !isAbsolute(r);
};
const code = (e: unknown) => (e as NodeJS.ErrnoException).code;

/** Where a path leads, or an error that says what is allowed. The folder must exist, the file need not. */
async function locate(roots: Roots, path: string): Promise<{ real: string; exists: boolean }> {
  if (!roots.length) throw new Error('This server may not use files, because it was started without a folder. Give the document inline as "document", or ask the user to start the server with --root <folder>');
  const where = roots.map((r) => r.given).join(", ");
  if (!path.toLowerCase().endsWith(".json") || path.includes("\0")) throw new Error(`"${path}" is not a .json file. Documents are JSON files below ${where}`);
  const out = `"${path}" is outside the folders of this server. Use a .json file below ${where}, or give the document inline as "document"`;
  let folder = false;
  for (const r of roots) {
    const full = resolve(r.given, path);
    // Nothing outside is touched, so an error does not tell whether a file is there
    if (!inside(r.given, full) && !inside(r.real, full)) continue;
    folder = true;
    try {
      const real = await realpath(full);
      if (!roots.some((q) => inside(q.real, real))) throw new Error(`"${path}" is a link that leads outside the folders of this server. Use a .json file that is itself below ${where}`);
      if (!real.toLowerCase().endsWith(".json")) throw new Error(`"${path}" is a link to something that is not a .json file`);
      return { real, exists: true };
    } catch (e) {
      if (code(e) !== "ENOENT") throw e;
    }
  }
  if (!folder) throw new Error(out);
  // A new file: its folder has to be there and be allowed
  for (const r of roots) {
    const full = resolve(r.given, path);
    if (!inside(r.given, full) && !inside(r.real, full)) continue;
    try {
      const dir = await realpath(dirname(full));
      if (!roots.some((q) => inside(q.real, dir))) throw new Error(`The folder of "${path}" is a link that leads outside the folders of this server. Use a folder that is itself below ${where}`);
      return { real: join(dir, basename(full)), exists: false };
    } catch (e) {
      if (code(e) !== "ENOENT") throw e;
    }
  }
  throw new Error(`The folder of "${path}" does not exist below ${where}. Create it first, or use another path`);
}

export async function readText(roots: Roots, path: string): Promise<string> {
  const { real, exists } = await locate(roots, path);
  if (!exists) throw new Error(`There is no file "${path}" below ${roots.map((r) => r.given).join(", ")}. Check the path, or give the document inline as "document"`);
  // Not through a link that came in the meantime, and without waiting at a pipe
  const file = await open(real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const s = await file.stat();
    if (!s.isFile()) throw new Error(`"${path}" is not a file`);
    if (s.size > MOST) throw new Error(`"${path}" has ${s.size} bytes. A document has at most ${MOST}`);
    // One byte more than allowed, for a file that grows while it is read
    const { buffer, bytesRead } = await file.read(Buffer.alloc(MOST + 1), 0, MOST + 1, 0);
    if (bytesRead > MOST) throw new Error(`"${path}" is too large`);
    return buffer.toString("utf8", 0, bytesRead);
  } finally {
    await file.close();
  }
}

/** Says early whether `save` can work, before the time for a check is spent. */
export async function mayWrite(roots: Roots, to: string, from?: string): Promise<void> {
  const target = await locate(roots, to);
  if (target.exists && (!from || (await locate(roots, from)).real !== target.real)) throw new Error(`"${to}" exists already, and only the file that was read can be replaced. To edit it, give it as "path" and in "save_to". For a new file choose another name`);
}
/** Writes a new file, or replaces the file that was read if it is still what was read. */
export async function writeText(roots: Roots, to: string, text: string, from?: { path: string; text: string }): Promise<void> {
  await mayWrite(roots, to, from?.path);
  const { real, exists } = await locate(roots, to);
  if (!exists) {
    const file = await open(real, "wx");
    await file.writeFile(text).finally(() => file.close());
    return;
  }
  if ((await readText(roots, to)) !== from!.text) throw new Error(`"${to}" was changed by somebody else in the meantime. Nothing was written. Read it again and repeat the patch`);
  // Whole or not at all
  const next = `${real}.${process.pid}.${Date.now()}.tmp`;
  try {
    const old = await open(real, "r");
    const { mode } = await old.stat().finally(() => old.close());
    const file = await open(next, "wx", mode & 0o777);
    await file.writeFile(text).finally(() => file.close());
    await rename(next, real);
  } catch (e) {
    await rm(next, { force: true });
    throw e;
  }
}
