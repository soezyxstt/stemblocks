import "@stemblocks/react/styles.css";
import "../styles/live.css";
import "../styles/docs.css";
import "../styles/pages.css";
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { lazy, Suspense, use, useMemo } from "react";
import { Link, useParams, type MetaArgs } from "react-router";
import { docOf, entries, entryOf, TRY } from "../blocks.ts";
import { head, REPO } from "../site.ts";
import { CodeBlock, snippet } from "../ui/code.tsx";
import { startOf } from "../stills.ts";
import { json } from "../ui/json.ts";
import { Still } from "../ui/still.tsx";
import { live, Wake } from "../ui/wake.tsx";
import Lost from "./lost.tsx";

function LiveBlock({ id }: { id: string }) {
  const { LiveBlock: Live } = use(live());
  return <Live id={id} heading={1} />;
}
const Try = lazy(() => import("../ui/try.tsx").then((m) => ({ default: m.Try })));

export function meta({ params }: MetaArgs) {
  const e = entryOf(params.id ?? "");
  return e ? head(`/blocks/${e.id}`, e.title, e.about, `/og/${e.id}.png`) : [{ title: "No such block | StemBlocks" }];
}
export default function Block() {
  const { id = "" } = useParams();
  return entryOf(id) ? <Page key={id} id={id} /> : <Lost />;
}
function Page({ id }: { id: string }) {
  const e = entryOf(id)!;
  const i = entries.indexOf(e);
  const next = [1, 2, 3].map((n) => entries[(i + n) % entries.length]);
  return (
    <main id="main" className="page block-page" tabIndex={-1}>
      <nav className="trail" aria-label="Where you are">
        <Link to="/blocks" viewTransition>Blocks</Link>
        <Link className="button" to={`/studio?block=${id}`}>Open in Studio</Link>
      </nav>
      <Suspense fallback={<div className="block-wait"><h1>{e.title}</h1><Still name={startOf(id)} aspect={e.aspect || 1.6} now /></div>}><LiveBlock id={id} /></Suspense>
      <div className="pair">
        <section aria-labelledby="use">
          <h2 id="use">Use it</h2>
          <Use id={id} />
        </section>
        <section aria-labelledby="change">
          <h2 id="change">Change it</h2>
          <p>{TRY[id]?.say ?? "Write only what should change. The block checks the edit first, and refuses it when a law would no longer hold."}</p>
          <Suspense fallback={<div className="desk" />}><Try id={id} /></Suspense>
        </section>
      </div>
      <section className="source" aria-labelledby="source">
        <div>
          <h2 id="source">The whole document</h2>
          <p>Everything above comes from this text: the model, the parts, the plots, the story and the laws that it is checked against.</p>
          <p><a href={`${REPO}/blob/main/blocks/json/${id}.json`}>Read it on GitHub</a></p>
        </div>
        <Suspense fallback={<div className="code" style={{ minHeight: "40rem" }} />}><Source id={id} /></Suspense>
      </section>
      <section className="more" aria-labelledby="more">
        <h2 id="more">Go on with</h2>
        <ul className="shelf">
          {next.map((n) => <li key={n.id}><Wake to={`/blocks/${n.id}`} name={n.id} block={n.id} aspect={1.6}><strong>{n.title}</strong></Wake></li>)}
        </ul>
      </section>
    </main>
  );
}
function Source({ id }: { id: string }) {
  return <CodeBlock file={`${id}.json`} code={json(use(docOf(id)), 100)} lines={32} />;
}
/** Coloured when the site is built. The id goes in later, in the place of BLOCK_ID. */
const WAYS = [
  { name: "React", file: "page.tsx", code: snippet("tsx", `import { StemBlock } from "@stemblocks/react";
import "@stemblocks/react/styles.css";
import doc from "@stemblocks/blocks/BLOCK_ID.json";

export default function Page() {
  return <StemBlock doc={doc} />;
}`) },
  { name: "Coding agent", file: "A request", code: snippet("md", `Read skills/stemblocks/SKILL.md.
Copy blocks/json/BLOCK_ID.json and change the copy
so that it shows ...

Run the check, and look at the pictures.`) },
  { name: "Terminal", file: "Terminal", code: snippet("sh", `pnpm stem check blocks/json/BLOCK_ID.json
pnpm stem render blocks/json/BLOCK_ID.json -o block.png
pnpm stem render blocks/json/BLOCK_ID.json -o story.png --beats`) },
];
function Use({ id }: { id: string }) {
  const ways = useMemo(() => {
    const own = (t: string) => t.replaceAll("BLOCK_ID", id);
    return WAYS.map((w) => ({ ...w, code: { ...w.code, code: own(w.code.code), lines: w.code.lines.map(own) } }));
  }, [id]);
  return (
    <Tabs defaultValue="React" className="tab-group">
      <TabsList className="tabs" aria-label="Ways to use it">{ways.map((w) => <TabsTab key={w.name} value={w.name}>{w.name}</TabsTab>)}<TabsIndicator /></TabsList>
      <div className="way">{ways.map((w) => <TabsPanel key={w.name} value={w.name} keepMounted><CodeBlock file={w.file} code={w.code} /></TabsPanel>)}</div>
    </Tabs>
  );
}
