import { fileURLToPath } from "node:url";
import mdx from "@mdx-js/rollup";
import { reactRouter } from "@react-router/dev/vite";
import frontmatter from "remark-frontmatter";
import gfm from "remark-gfm";
import { defineConfig, type Plugin } from "vite";
import { rehypeCode, snippets } from "./build/code.ts";
import { content, rehypeIds } from "./build/content.ts";
import { BASE } from "./build/site.ts";
import { vocabularies } from "./build/vocabularies.ts";

const core = (f: string) => fileURLToPath(new URL(`../../packages/core/src/${f}`, import.meta.url));

/** MDX, but a file that is asked for with ?raw stays as it was written. */
const pages = (): Plugin => {
  const m = mdx({ remarkPlugins: [frontmatter, gfm], rehypePlugins: [rehypeIds, rehypeCode] });
  return { name: "stemblocks-mdx", enforce: "pre", config: m.config as Plugin["config"], transform: (src, id) => (id.endsWith(".mdx") ? (m.transform as (s: string, i: string) => Promise<{ code: string }>)(src, id) : null) };
};

export default defineConfig({
  base: BASE,
  ...(process.env.VITE_CACHE_DIR ? { cacheDir: process.env.VITE_CACHE_DIR } : {}),
  plugins: [
    content(),
    vocabularies(),
    snippets(),
    pages(),
    reactRouter(),
  ],
  // The first picture is an image file here (scripts/stills.ts), so a page does not carry it as SVG too
  resolve: { alias: [{ find: "@stemblocks/core/still", replacement: core("still.browser.ts") }] },
  // All parts of UI SDK that a page may load later. Found late, they make the page of a developer load again
  optimizeDeps: { include: ["button", "collapsible", "command", "dialog", "drawer", "menu", "popover", "select", "segmented-control", "slider", "tabs", "toggle", "tooltip", "switch"].map((n) => `@ui-sdk/react/${n}`) },
  // These browsers know light-dark(). Rewritten for older ones, a band in the other theme would keep the colours of the page
  build: { cssTarget: ["chrome123", "edge123", "firefox120", "safari17.5"] },
  server: { fs: { allow: ["../.."] } },
});
