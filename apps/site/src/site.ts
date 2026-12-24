import site from "virtual:site";
import type { MetaDescriptor } from "react-router";

export const REPO = "https://github.com/soezyxstt/stemblocks";
export const SPONSOR = "https://github.com/sponsors/soezyxstt";
/** Set this to true once the packages are on npm. All install commands on the site follow it. */
export const ON_NPM = false;

/** An address on this site that a file or a plain link can use, with the base path in it. */
export const url = (path: string) => site.base + path.replace(/^\//, "");
/** The full address, for search engines and previews. Pages end with a slash, as the files are served. */
export const full = (path: string) => site.origin + url(path) + (path === "/" || /\.\w+$/.test(path) ? "" : "/");

/** Title, description and preview of a page. */
export function head(path: string, title: string, description: string, image = "/og/home.png"): MetaDescriptor[] {
  const name = path === "/" ? title : `${title} | StemBlocks`;
  return [
    { title: name },
    { name: "description", content: description },
    { tagName: "link", rel: "canonical", href: full(path) },
    { property: "og:type", content: "website" }, { property: "og:site_name", content: "StemBlocks" },
    { property: "og:title", content: title }, { property: "og:description", content: description }, { property: "og:url", content: full(path) },
    { property: "og:image", content: full(image) }, { property: "og:image:width", content: "1200" }, { property: "og:image:height", content: "630" },
    { name: "twitter:card", content: "summary_large_image" },
  ];
}
