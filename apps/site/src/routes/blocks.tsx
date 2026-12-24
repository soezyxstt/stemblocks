import "@stemblocks/react/styles.css";
import "../styles/live.css";
import "../styles/pages.css";
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router";
import { entries, fieldOf, fields } from "../blocks.ts";
import { head } from "../site.ts";
import { Search } from "../ui/icons.tsx";
import { Wake } from "../ui/wake.tsx";

export const meta = () => head("/blocks", "Blocks", "Physics models that are ready to use: machines, circuits, heat, waves and quantum physics. Each one is a JSON document that you can copy and change.");

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

export default function Blocks() {
  const [field, setField] = useState("");
  const [text, setText] = useState("");
  const words = useDeferredValue(text);
  const topics = useRef<HTMLDivElement>(null);
  const active = useRef<ViewTransition | null>(null);
  const sortId = useRef(0);
  const shown = useMemo(() => {
    const parts = words.toLowerCase().split(/\s+/).filter(Boolean);
    return entries.filter((e) => (!field || fieldOf(e.id) === field) && parts.every((w) => `${e.title} ${e.about} ${e.topics.join(" ")} ${e.id}`.toLowerCase().includes(w)));
  }, [field, words]);
  useIso(() => {
    const el = topics.current;
    if (!el) return;
    const place = () => {
      const b = el.querySelector<HTMLElement>('[aria-pressed="true"]');
      el.style.setProperty("--x", `${b?.offsetLeft ?? 0}px`);
      el.style.setProperty("--w", b ? String(b.offsetWidth) : "0");
    };
    place();
    void document.fonts?.ready.then(place);
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  }, [field]);
  /** The pictures that stay glide to their new places. */
  const pick = (f: string) => {
    const go = () => setField(f);
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return go();
    active.current?.skipTransition();
    const id = ++sortId.current;
    document.documentElement.dataset.sort = "";
    const t = document.startViewTransition(() => flushSync(go));
    active.current = t;
    void t.finished.catch(() => {}).finally(() => {
      if (sortId.current !== id) return;
      active.current = null;
      delete document.documentElement.dataset.sort;
    });
  };
  return (
    <main id="main" className="page gallery" tabIndex={-1}>
      <div className="page-head">
        <h1>Blocks</h1>
        <p>Working models, ready for your page. Point at one to see it run. Each is one JSON document, so you can also use it as a start for your own.</p>
      </div>
      <div className="sift">
        <div ref={topics} role="group" aria-label="Topic">
          {["", ...fields].map((f) => <button key={f} type="button" aria-pressed={field === f} onClick={() => pick(f)}>{f || "All"}<small>{f ? entries.filter((e) => fieldOf(e.id) === f).length : entries.length}</small></button>)}
        </div>
        <label><Search /><span className="said">Search the blocks</span><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search the blocks" /></label>
      </div>
      <p className="said" role="status">{shown.length} {shown.length === 1 ? "block" : "blocks"}</p>
      <ul className="shelf">
        {shown.map((e, i) => (
          <li key={e.id} style={{ viewTransitionName: `at-${e.id}` }}>
            <Wake to={`/blocks/${e.id}`} name={e.id} block={e.id} aspect={1.6} now={i < 6}
              head={<span className="wake-head"><strong>{e.title}</strong><small>{fieldOf(e.id)}</small></span>}>
              <span>{e.about}</span>
            </Wake>
          </li>
        ))}
      </ul>
      {!shown.length && (
        <div className="none">
          <p>No block fits {text ? `“${text}”` : "this topic"}{field && text ? ` in ${field}` : ""}.</p>
          <button type="button" className="button" onClick={() => { setText(""); setField(""); }}>Show all blocks</button>
        </div>
      )}
      <p className="after">Is a model missing? <Link to="/docs/first-block" viewTransition>Write your first block</Link>, or install the <Link to="/skills" viewTransition>Agent skill</Link>.</p>
    </main>
  );
}
