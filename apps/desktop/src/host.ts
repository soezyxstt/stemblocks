/** What the computer gives the Studio. In an ordinary browser (pnpm dev:web) it is the same without files and agents. */
import { inOrder } from "@stemblocks/studio/catalog";
import type { Host } from "@stemblocks/studio/host";
import type { StemDoc } from "@stemblocks/core";
import { isTauri } from "@tauri-apps/api/core";
import list from "virtual:desktop-blocks";
import { version } from "../package.json";
import { native } from "./native.ts";

const files = import.meta.glob<StemDoc>("../../../blocks/json/*.json", { import: "default" });

export const host: Host = {
  kind: "desktop",
  version,
  blocks: inOrder(list),
  block: (id) => files[`../../../blocks/json/${id}.json`]?.() ?? Promise.reject(new Error(`There is no block "${id}"`)),
  still: (id, theme) => `/stills/${id}-${theme}.webp`,
  skill: async () => (await import("../../../skills/stemblocks/SKILL.md?raw")).default,
  // Links with a block in them open on the site, for people without the app
  page: () => "https://stemblocks.pages.dev/studio/",
  onNpm: false,
  ...(isTauri() ? native() : {}),
};
