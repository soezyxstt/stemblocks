import type { CSSProperties } from "react";
import { useHydrated } from "@stemblocks/studio/ui/hooks";
import { url } from "../site.ts";
import { DARK, useChoice } from "@stemblocks/studio/ui/theme";

const file = (name: string, theme: string) => url(`/stills/${name}-${theme}.webp`);
/**
 * A picture of a block ("gyroscope") or an element ("el-spring"), in the open theme. It is one image, and not one for each
 * theme with one of them hidden: on a slow network a browser asks for both before it knows the styles.
 */
export function Still({ name, alt = "", aspect, className = "", now }: { name: string; alt?: string; aspect: number; className?: string; /** In the first screen: before the others */ now?: boolean }) {
  const [w, h] = [960, Math.round(960 / aspect)];
  return (
    <span className={`still ${className}`} style={{ aspectRatio: aspect }}>
      <picture>
        <source media={DARK[useChoice()]} srcSet={file(name, "dark")} />
        <img src={file(name, "light")} width={w} height={h} alt={alt} loading="lazy" fetchPriority={now ? "high" : undefined} decoding="async" />
      </picture>
    </span>
  );
}
/** The same picture behind a live scene, until that has drawn itself. */
export const behind = (name: string): CSSProperties => ({ "--still-light": `url(${file(name, "light")})`, "--still-dark": `url(${file(name, "dark")})` }) as CSSProperties;
export { useHydrated };
