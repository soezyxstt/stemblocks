/** The Studio on the site: the shared package, with what a browser can give it. */
import Studio from "@stemblocks/studio";
import type { Host } from "@stemblocks/studio/host";
import { docOf, entries } from "./blocks.ts";
import { ON_NPM, url } from "./site.ts";

const host: Host = {
  kind: "web",
  blocks: entries,
  block: docOf,
  still: (id, theme) => url(`/stills/${id}-${theme}.webp`),
  skill: async () => (await import("../../../skills/stemblocks/SKILL.md?raw")).default,
  page: () => location.href,
  onNpm: ON_NPM,
};
export default () => <Studio host={host} />;
