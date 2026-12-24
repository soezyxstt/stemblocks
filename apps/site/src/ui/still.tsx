import type { CSSProperties } from "react";
import { useHydrated } from "./hooks.ts";
import { url } from "../site.ts";

const file = (name: string, theme: string) => url(`/stills/${name}-${theme}.webp`);
/** A picture of a block ("gyroscope") or an element ("el-spring"). Only the one for the open theme is loaded. */
export function Still({ name, alt = "", aspect, className = "", now }: { name: string; alt?: string; aspect: number; className?: string; /** In the first screen: do not wait */ now?: boolean }) {
  const [w, h] = [960, Math.round(960 / aspect)];
  return (
    <span className={`still ${className}`} style={{ aspectRatio: aspect }}>
      {["light", "dark"].map((t) => <img key={t} data-on={t} src={file(name, t)} width={w} height={h} alt={alt} loading={now ? "eager" : "lazy"} decoding="async" />)}
    </span>
  );
}
/** The same picture behind a live scene, until that has drawn itself. */
export const behind = (name: string): CSSProperties => ({ "--still-light": `url(${file(name, "light")})`, "--still-dark": `url(${file(name, "dark")})` }) as CSSProperties;
export { useHydrated };
