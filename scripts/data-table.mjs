import { readFileSync, writeFileSync } from "node:fs";
import { search } from "../packages/data/src/index.ts";

const path = "apps/site/content/docs/guides/data.mdx";
const groups = new Map();
for (const row of await search()) {
  const keys = Object.keys(row.properties);
  if (row.kelvin) keys.push("Pr", "alpha");
  const key = [row.id.split("/")[0], keys.join(", "), row.source].join(" | ");
  groups.set(key, (groups.get(key) ?? 0) + 1);
}
const intro = readFileSync(path, "utf8").split("## Catalogue")[0];
writeFileSync(path, intro + "## Catalogue\n\n| Kind | Properties | Source | Records |\n| --- | --- | --- | ---: |\n" +
  Array.from(groups, ([key, count]) => `| ${key} | ${count} |\n`).join(""));
