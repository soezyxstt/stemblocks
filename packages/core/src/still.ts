/** One moment as a picture, for the page a server sends before any script runs. */
import type { Stem } from "./stem.ts";
import { toSvg } from "./svg.ts";

const shown = (stem: Stem) => {
  const items = stem.items(true);
  return [...stem.runs(true), ...stem.pale(items, true), ...items];
};
export const still = (stem: Stem): string => toSvg(shown(stem), stem.camera(), { env: stem.env, theme: stem.theme, locale: stem.locale });
