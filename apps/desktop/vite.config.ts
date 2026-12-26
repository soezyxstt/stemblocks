import { createReadStream, existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { FIRST_PAINT } from "../../packages/studio/src/ui/first-paint.ts";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const JSONS = at("../../blocks/json/");
const STILLS = at("../site/public/stills/");
const ids = readdirSync(JSONS).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));

/** The list of the finished blocks, without their documents. */
const list = () => ids.map((id) => {
  const d = JSON.parse(readFileSync(`${JSONS}${id}.json`, "utf8")) as { title?: string; topics?: string[] };
  return { id, title: d.title ?? id, topics: d.topics ?? [] };
});
/** Blocks, their pictures and the script of the theme, so that the app works without a network. */
const content = (): Plugin => ({
  name: "stemblocks-desktop",
  resolveId: (id) => (id === "virtual:desktop-blocks" ? `\0${id}` : null),
  load: (id) => (id === "\0virtual:desktop-blocks" ? `export default ${JSON.stringify(list())}` : null),
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const path = (req.url ?? "").split("?")[0];
      if (path === "/first-paint.js") return void res.setHeader("content-type", "text/javascript").end(FIRST_PAINT);
      const name = /^\/stills\/([\w-]+\.webp)$/.exec(path)?.[1];
      if (!name || !existsSync(STILLS + name)) return next();
      res.setHeader("content-type", "image/webp");
      createReadStream(STILLS + name).pipe(res);
    });
  },
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "first-paint.js", source: FIRST_PAINT });
    for (const id of ids) for (const theme of ["light", "dark"]) {
      const name = `${id}-${theme}.webp`;
      if (!existsSync(STILLS + name)) this.error(`There is no picture ${name}. Run "pnpm stills" first`);
      this.emitFile({ type: "asset", fileName: `stills/${name}`, source: readFileSync(STILLS + name) });
    }
  },
});

export default defineConfig({
  clearScreen: false,
  ...(process.env.VITE_CACHE_DIR ? { cacheDir: process.env.VITE_CACHE_DIR } : {}),
  plugins: [content(), react()],
  // The WebViews of Windows, macOS 14 and Linux know light-dark()
  // Speech recognition: only the smaller of its engines, without the graphics card
  resolve: { alias: { "onnxruntime-web/webgpu": "onnxruntime-web/wasm" } },
  optimizeDeps: { exclude: ["@huggingface/transformers", "onnxruntime-web"] },
  worker: { format: "es" },
  build: { cssTarget: ["chrome123", "safari17.5"], chunkSizeWarningLimit: 2000 },
  server: { fs: { allow: ["../.."] }, watch: { ignored: ["**/src-tauri/**"] } },
});
