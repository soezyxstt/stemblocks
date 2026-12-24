/** Streamable HTTP for this machine only. A web page must not reach it, also not through a name that points here. */
import { createServer as listen, type Server } from "node:http";
import { localhostHostValidation, localhostOriginValidation, toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, type McpServer } from "@modelcontextprotocol/server";

export async function serveHttp(make: () => McpServer, port: number): Promise<{ url: string; close: () => Promise<void> }> {
  const handler = createMcpHandler(make, { onerror: (e) => console.error(e.message) });
  const node = toNodeHandler(handler);
  const [host, origin] = [localhostHostValidation(), localhostOriginValidation()];
  const http: Server = listen((req, res) => {
    if (!host(req, res) || !origin(req, res)) return;
    if (new URL(req.url ?? "/", "http://localhost").pathname !== "/mcp") {
      res.writeHead(404, { "content-type": "text/plain" }).end("The MCP endpoint is /mcp");
      return;
    }
    void node(req, res);
  });
  await new Promise<void>((done, fail) => http.once("error", fail).listen(port, "127.0.0.1", done));
  const at = http.address() as { port: number };
  return {
    url: `http://127.0.0.1:${at.port}/mcp`,
    close: async () => {
      await handler.close();
      http.closeAllConnections();
      await new Promise((done) => http.close(done));
    },
  };
}
