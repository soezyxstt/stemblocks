import { readdirSync, readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const dir = new URL("../../blocks/json/", import.meta.url);

/** Titles and topics of all blocks. The documents themselves are only loaded when they are shown. */
const index = (): Plugin => ({
  name: "stemblocks-index",
  resolveId: (id) => (id === "virtual:blocks" ? "\0blocks" : null),
  load(id) {
    if (id !== "\0blocks") return null;
    const list = readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => {
      this.addWatchFile(new URL(f, dir).pathname);
      const { id, title, topics = [] } = JSON.parse(readFileSync(new URL(f, dir), "utf8"));
      return { id, title, topics };
    });
    return `export default ${JSON.stringify(list)}`;
  },
});

export default defineConfig({ base: "./", plugins: [index(), react()] });
