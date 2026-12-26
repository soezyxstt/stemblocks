import "@stemblocks/react/styles.css";
import "../styles/live.css";
import "../styles/pages.css";
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useHydrated } from "@stemblocks/studio/ui/hooks";
import { Link, useSearchParams } from "react-router";
import { entries, fieldOf, fields } from "../blocks.ts";
import { head } from "../site.ts";
import { Search } from "../ui/icons.tsx";
import { Wake } from "../ui/wake.tsx";

export const meta = () => head("/blocks", "Blocks", "Browse models by subject or search for a machine or circuit. Each block is a JSON document that you can copy and edit.");

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

export default function Blocks() {
  const [params, setParams] = useSearchParams();
  // The prerendered gallery always starts with all subjects.
  const requested = useHydrated() ? params.get("field") : null;
  const field = requested && fields.includes(requested) ? requested : "";
  const setField = (next: string) => {
    const query = new URLSearchParams(params);
    if (next) query.set("field", next);
    else query.delete("field");
    setParams(query, { preventScrollReset: true, flushSync: true });
  };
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
      if (b && (b.offsetLeft < el.scrollLeft || b.offsetLeft + b.offsetWidth > el.scrollLeft + el.clientWidth)) {
        el.scrollLeft = b.offsetLeft;
      }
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
    if (f === field) return;
    const go = () => setField(f);
    if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return go();
    active.current?.skipTransition();
    const id = ++sortId.current;
    document.documentElement.dataset.sort = "";
    const t = document.startViewTransition(go);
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
        <p>Point at a model to see it run. To build a similar model, copy the JSON and change the equations or parts.</p>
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
          <p>No blocks match {text ? `“${text}”` : "this topic"}{field && text ? ` in ${field}` : ""}.</p>
          <button type="button" className="button" onClick={() => { setText(""); setField(""); }}>Show all blocks</button>
        </div>
      )}
      <p className="after"><Link to="/docs/first-block" viewTransition>Write your first block</Link> or install the <Link to="/skills" viewTransition>Agent skill</Link> to help an AI assistant write the JSON.</p>
    </main>
  );
}
