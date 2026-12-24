import "@stemblocks/react/styles.css";
import "../styles/live.css";
import "../styles/docs.css";
import "../styles/pages.css";
import elements from "virtual:elements";
import common from "virtual:fields";
import { lazy, Suspense } from "react";
import { Link, useParams, type MetaArgs } from "react-router";
import { entries } from "../blocks.ts";
import { DEMOS } from "../elements/demos.ts";
import { GROUPS } from "../elements/groups.ts";
import { head } from "../site.ts";
import { FieldTable } from "../ui/fields.tsx";
import { Still } from "../ui/still.tsx";
import Lost from "./lost.tsx";

const Demo = lazy(() => import("../elements/demo.tsx").then((m) => ({ default: m.Demo })));
const order = [...GROUPS.flatMap((g) => g.types), ...elements.map((e) => e.type)].filter((t, i, all) => all.indexOf(t) === i && elements.some((e) => e.type === t));
const plain = (s: string) => s.replace(/`/g, "");

export function meta({ params }: MetaArgs) {
  const e = elements.find((x) => x.type === params.type);
  return e ? head(`/elements/${e.type}`, `The element ${e.type}`, plain(DEMOS[e.type]?.say ?? e.doc)) : [{ title: "No such element | StemBlocks" }];
}
export default function Element() {
  const e = elements.find((x) => x.type === useParams().type);
  if (!e) return <Lost />;
  const i = order.indexOf(e.type);
  const [prev, next] = [order[i - 1], order[i + 1]];
  const seen = entries.filter((b) => b.nodes.includes(e.type));
  return (
    <main id="main" className="page element" tabIndex={-1} key={e.type}>
      <nav className="trail" aria-label="Where you are"><Link to="/elements" viewTransition>Elements</Link></nav>
      <div className="page-head">
        <h1>{e.type}</h1>
        <p>{(DEMOS[e.type]?.say ?? e.doc).split("`").map((s, k) => (k % 2 ? <code key={k}>{s}</code> : s))}</p>
      </div>
      {DEMOS[e.type] && <Suspense fallback={<div className="demo"><Still name={`el-${e.type}`} aspect={1.5} now /></div>}><Demo type={e.type} /></Suspense>}
      <div className="pair">
        <section aria-labelledby="own">
          <h2 id="own">Its own fields</h2>
          <FieldTable rows={e.fields} />
        </section>
        <section aria-labelledby="common">
          <h2 id="common">Fields of every element</h2>
          <FieldTable rows={common.common} />
        </section>
      </div>
      {seen.length > 0 && <p className="after">See it at work in {seen.slice(0, 4).map((b, k, all) => <span key={b.id}>{k ? (k === all.length - 1 ? " and " : ", ") : ""}<Link to={`/blocks/${b.id}`} viewTransition>{b.title}</Link></span>)}.</p>}
      <nav className="turn" aria-label="Elements before and after">
        {prev ? <Link to={`/elements/${prev}`} rel="prev" viewTransition prefetch="intent"><small>Previous</small>{prev}</Link> : <span />}
        {next && <Link to={`/elements/${next}`} rel="next" viewTransition prefetch="intent"><small>Next</small>{next}</Link>}
      </nav>
    </main>
  );
}
