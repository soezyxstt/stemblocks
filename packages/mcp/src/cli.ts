#!/usr/bin/env node
import { parseArgs } from "node:util";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { rootsOf } from "./files.ts";
import { serveHttp } from "./http.ts";
import { Pool } from "./pool.ts";
import { createServer, VERSION } from "./server.ts";

const HELP = `stemblocks-mcp [options]

An MCP server that writes, checks, draws and edits StemBlocks documents. It speaks over stdio.

  --root <folder>    Documents may be read below this folder. May be given more than once.
                     Without it, that is the folder the server is started in
  --write            Lets stem_patch write files below these folders, when it is asked to
  --http <port>      Streamable HTTP at http://127.0.0.1:<port>/mcp instead of stdio
  --timeout <s>      The most seconds for one document, 20 by default
  --version, --help`;

// stdout belongs to the protocol, so everything for people goes to stderr
const fail = (s: string): never => {
  console.error(s);
  process.exit(1);
};
try {
  const { values: o } = parseArgs({ options: { root: { type: "string", multiple: true }, write: { type: "boolean" }, http: { type: "string" }, timeout: { type: "string" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" } } });
  if (o.help || o.version) {
    console.log(o.help ? HELP : VERSION);
    process.exit(0);
  }
  const seconds = +(o.timeout ?? 20);
  if (!(seconds > 0 && seconds <= 600)) fail("--timeout wants seconds, from 1 to 600");
  const roots = rootsOf(o.root ?? []);
  const pool = new Pool({ seconds });
  const make = () => createServer({ roots, pool, write: o.write });
  const files = roots.length ? `Files below ${roots.map((r) => r.given).join(", ")}, ${o.write ? "read and write" : "read only"}` : "No files. Give a folder with --root";
  let close: () => Promise<void>;
  if (o.http !== undefined) {
    const port = +o.http;
    if (!o.http || !Number.isInteger(port) || port < 0 || port > 65535) fail("--http wants a port, as in --http 3900");
    const http = await serveHttp(make, port);
    console.error(`StemBlocks MCP server at ${http.url}. ${files}`);
    close = http.close;
  } else {
    const stdio = serveStdio(make, { onerror: (e) => console.error(e.message) });
    console.error(`StemBlocks MCP server on stdio. ${files}`);
    close = () => stdio.close();
  }
  const stop = () => void close().then(() => pool.close()).then(() => process.exit(0));
  process.once("SIGINT", stop).once("SIGTERM", stop);
} catch (e) {
  fail(`${(e as Error).message}\n\n${HELP}`);
}
