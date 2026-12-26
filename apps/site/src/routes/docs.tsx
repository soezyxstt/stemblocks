import "@stemblocks/react/styles.css";
import "../styles/live.css";
import "../styles/docs.css";
import { Drawer, DrawerBackdrop, DrawerClose, DrawerContent, DrawerTitle, DrawerTrigger } from "@ui-sdk/react/drawer";
import docs from "virtual:docs";
import type { MDXContent } from "mdx/types";
import { use, useEffect, useState } from "react";
import { Link, useParams, type MetaArgs } from "react-router";
import type { DocMeta, Heading } from "../../build/content.ts";
import { head, REPO } from "../site.ts";
import { Copy } from "@stemblocks/studio/ui/copy";
import { Bars, Cross } from "../ui/icons.tsx";
import { mdx } from "../ui/mdx.tsx";
import Lost from "./lost.tsx";
import { today } from "../release.ts";

const pages = import.meta.glob<MDXContent>("../../content/docs/**/*.mdx", { import: "default" });
const sources = import.meta.glob<string>("../../content/docs/**/*.mdx", { query: "?raw", import: "default" });
const got = new Map<string, Promise<MDXContent>>();
const pageOf = (d: DocMeta) => {
  const p = got.get(d.file) ?? pages[`../../content/docs/${d.file}`]();
  got.set(d.file, p);
  return p;
};
const at = (d: DocMeta) => `/docs${d.path ? `/${d.path}` : ""}`;
const find = (path = "") => docs.find((d) => d.path === path.replace(/\/$/, ""));

export function meta({ params }: MetaArgs) {
  const d = find(params["*"]);
  return d ? head(at(d), d.title, d.description) : [{ title: "No such page | StemBlocks" }];
}
export default function Docs() {
  const d = find(useParams()["*"]);
  return d ? <Page key={d.path} d={d} /> : <Lost />;
}
function Page({ d }: { d: DocMeta }) {
  const Content = use(pageOf(d));
  const i = docs.indexOf(d);
  const [prev, next] = [docs[i - 1], docs[i + 1]];
  const source = async () => {
    const src = today(await sources[`../../content/docs/${d.file}`]());
    return `# ${d.title}\n\n${d.description}\n\n${src.replace(/^---[\s\S]*?\n---\n*/, "")}`;
  };
  return (
    <div className="docs">
      <div className="docs-side"><Side now={d} /></div>
      <main id="main" className="docs-main" tabIndex={-1}>
        <Small now={d} />
        <header>
          <div className="docs-title-row">
            <h1>{d.title}</h1>
            <Copy text={source}>Copy as Markdown</Copy>
          </div>
          {d.description && <p>{d.description}</p>}
        </header>
        {/* The page comes from a fixed table, one component for each file */}
        {/* oxlint-disable-next-line react/static-components */}
        <article className="prose"><Content components={mdx} /></article>
        <footer>
          <a href={`${REPO}/edit/main/apps/site/content/docs/${d.file}`}>Edit this page on GitHub</a>
          <nav aria-label="Pages before and after">
            {prev ? <Link to={at(prev)} rel="prev" viewTransition prefetch="intent"><small>Previous</small>{prev.title}</Link> : <span />}
            {next && <Link to={at(next)} rel="next" viewTransition prefetch="intent"><small>Next</small>{next.title}</Link>}
          </nav>
        </footer>
      </main>
      <div className="docs-toc">{d.toc.length > 1 && <Toc toc={d.toc} />}</div>
    </div>
  );
}
function Side({ now }: { now: DocMeta }) {
  const groups = [...new Set(docs.map((d) => d.group))];
  return (
    <nav aria-label="Docs">
      {groups.map((g) => (
        <section key={g}>
          <h2>{g}</h2>
          <ul>{docs.filter((d) => d.group === g).map((d) => <li key={d.path}><Link to={at(d)} aria-current={d === now ? "page" : undefined} viewTransition prefetch="intent">{d.title}</Link></li>)}</ul>
        </section>
      ))}
    </nav>
  );
}
function Small({ now }: { now: DocMeta }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="docs-small">
      <Drawer side="left" open={open} onOpenChange={setOpen}>
        <DrawerTrigger className="tool"><Bars /><span>{now.group}</span></DrawerTrigger>
        <DrawerBackdrop className="shade" />
        <DrawerContent className="sheet">
          <div className="sheet-head"><DrawerTitle>Docs</DrawerTitle><DrawerClose className="tool" aria-label="Close"><Cross /></DrawerClose></div>
          <Side now={now} />
        </DrawerContent>
      </Drawer>
    </div>
  );
}
/** The heading that was last above the upper third of the window is the open one. */
function Toc({ toc }: { toc: Heading[] }) {
  const [now, set] = useState<string | undefined>(toc[0]?.id);
  useEffect(() => {
    let wait = 0;
    const look = () => {
      wait = 0;
      const end = scrollY + innerHeight >= document.documentElement.scrollHeight - 4;
      const past = toc.filter((h) => (document.getElementById(h.id)?.getBoundingClientRect().top ?? Infinity) < innerHeight * 0.3);
      set((end ? toc.at(-1) : (past.at(-1) ?? toc[0]))?.id);
    };
    const later = () => void (wait ||= requestAnimationFrame(look));
    look();
    addEventListener("scroll", later, { passive: true });
    return () => {
      removeEventListener("scroll", later);
      cancelAnimationFrame(wait);
    };
  }, [toc]);
  return (
    <nav aria-label="On this page">
      <h2>On this page</h2>
      <ul>{toc.map((h) => <li key={h.id} data-level={h.level}><a href={`#${h.id}`} aria-current={h.id === now ? "location" : undefined}>{h.text}</a></li>)}</ul>
    </nav>
  );
}
