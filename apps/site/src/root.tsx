import "@ui-sdk/core/layer.css";
import "@stemblocks/studio/base.css";
import "@stemblocks/studio/controls.css";
import "./styles/shell.css";
import "./styles/code.css";
import regular from "@fontsource/b612/files/b612-latin-400-normal.woff2?url";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Links, Meta, Outlet, Scripts, ScrollRestoration, useLocation, useNavigate } from "react-router";
import { literal } from "./literal.ts";
import { url } from "./site.ts";
import { glide } from "./ui/glide.ts";
import { Footer, Header } from "./ui/shell.tsx";
import { FIRST_PAINT } from "@stemblocks/studio/ui/theme";

/** Old addresses had the block in the query: /?b=gyroscope */
const OLD_LINKS = `(function(){var b=new URLSearchParams(location.search).get("b");if(b&&/^[a-z0-9-]+$/.test(b))location.replace(${literal(url("/blocks/"))}+b+"/"+location.hash)})()`;

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <script dangerouslySetInnerHTML={{ __html: OLD_LINKS + ";" + FIRST_PAINT }} />
        <link rel="icon" type="image/svg+xml" href={url("/favicon.svg")} />
        <link rel="preload" as="font" type="font/woff2" href={regular} crossOrigin="anonymous" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}
export default function Root() {
  const { pathname } = useLocation();
  // Says when the page can be used, for tests and for styles that must not run before
  useEffect(() => void (document.documentElement.dataset.ready = ""), []);
  // The style of the first page is in its HTML, see scripts/finish.ts. It goes when the page is left
  useLayoutEffect(() => {
    for (const s of document.querySelectorAll<HTMLElement>("style[data-for]")) if (!document.querySelector(`link[rel="stylesheet"][href*="/${s.dataset.for}"]`)) s.remove();
  }, [pathname]);
  const navigate = useNavigate();
  const go = useRef(navigate);
  useEffect(() => void (go.current = navigate));
  useEffect(() => glide((hash) => void go.current({ search: location.search, hash })), []);
  const wide = /\/studio\/?$/.test(pathname);
  return (
    <>
      <a className="skip" href="#main">Skip to the content</a>
      <Header />
      <Outlet />
      {!wide && <Footer />}
    </>
  );
}
