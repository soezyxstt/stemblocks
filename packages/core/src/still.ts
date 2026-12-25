/** One moment as a picture, for the page a server sends before any script runs. */
import type { Stem } from "./stem.ts";
import { toSvg } from "./svg.ts";

export const still = (stem: Stem): string => toSvg(stem.items(true), stem.camera(), { env: stem.env, theme: stem.theme, locale: stem.locale });
