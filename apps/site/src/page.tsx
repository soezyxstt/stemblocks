import { StemBlock, useSnap, useStem, type StemDoc } from "@stemblocks/react";
import { print, type Stem } from "@stemblocks/core";
import { use, useEffect, useMemo, useState } from "react";
import { docOf, entries, TRY } from "./blocks.ts";
import { Outcome, pretty, useEdit } from "./edit.tsx";

export default function BlockPage({ id }: { id: string }) {
  if (!entries.some((e) => e.id === id)) return <main className="page"><h1>No block named “{id}”</h1><p><a href="./#blocks">All blocks</a></p></main>;
  return <Page id={id} />;
}
function Page({ id }: { id: string }) {
  const doc = use(docOf(id));
  const at = entries.findIndex((e) => e.id === id);
  const next = entries[(at + 1) % entries.length];
  useEffect(() => {
    document.title = `${entries[at].title} | StemBlocks`;
  }, [at]);
  return (
    <main className="page">
      <StemBlock doc={doc} heading={1} />
      <Console id={id} />
      <p className="next">Next: <a href={`?b=${next.id}`}>{next.title}</a></p>
    </main>
  );
}

function Console({ id }: { id: string }) {
  const stem = useStem(id);
  return stem ? <Edit id={id} stem={stem} /> : null;
}
function Edit({ id, stem }: { id: string; stem: Stem }) {
  const { answer, apply, undo } = useEdit(stem);
  const snap = useSnap(stem);
  const [src, setSrc] = useState(() => pretty(TRY[id]?.patch ?? { title: "Another title" }, 48));
  const [bad, setBad] = useState("");
  const go = () => {
    let patch: unknown;
    try {
      patch = JSON.parse(src);
    } catch (e) {
      return setBad((e as Error).message);
    }
    setBad("");
    void apply(patch);
  };
  return (
    <section className="console" aria-labelledby="edit">
      <div>
        <h2 id="edit">Edit this block</h2>
        <p>{TRY[id]?.say} Or write your own patch: only the fields that change, with <code>null</code> to delete one.</p>
        <label htmlFor="patch">Patch</label>
        <textarea id="patch" spellCheck={false} rows={Math.min(16, Math.max(4, src.split("\n").length + 1))} value={src} onChange={(e) => setSrc(e.target.value)} onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && go()} />
        <div className="picks">
          <button type="button" className="main" onClick={go}>Apply patch</button>
          <button type="button" className="quiet" disabled={!snap.canUndo} onClick={() => { setBad(""); void undo(); }}>Undo</button>
        </div>
        {bad ? <p className="answer" role="status" data-ok={false}>Not valid JSON. {bad}</p> : <Outcome answer={answer} />}
      </div>
      <Whole doc={snap.doc} />
    </section>
  );
}
/** Written out only while somebody can see it. */
function Whole({ doc }: { doc: StemDoc }) {
  const [open, setOpen] = useState(() => matchMedia("(width >= 60rem)").matches);
  const text = useMemo(() => (open ? print(doc) : ""), [open, doc]);
  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>The full JSON document</summary>
      <pre tabIndex={0} aria-label="The full JSON document"><code>{text}</code></pre>
    </details>
  );
}
