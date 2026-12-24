/** A browser draws the scene itself, so it does not have to load the vector painter for this. */
import type { Stem } from "./stem.ts";

export const still = (_: Stem): string => "";
