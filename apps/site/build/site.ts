/** Where the site lives. Set SITE_BASE to "/stemblocks/" for GitHub Pages, SITE_ORIGIN for another domain. */
const slash = (s: string) => `/${s.replace(/^\/+|\/+$/g, "")}/`.replace("//", "/");
export const BASE = slash(process.env.SITE_BASE ?? "/");
export const ORIGIN = (process.env.SITE_ORIGIN ?? "https://soezyxstt.github.io").replace(/\/+$/, "");
export const ROOT = new URL("../", import.meta.url);
export const REPO = new URL("../../../", import.meta.url);
