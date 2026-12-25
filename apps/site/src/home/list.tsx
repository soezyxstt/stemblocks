import { StemRoot, StemStage } from "@stemblocks/react";
import { startTransition, use, useEffect, useRef, useState } from "react";
import { Link, useViewTransitionState } from "react-router";
import { docOf, entries, entryOf, fieldOf, fields } from "../blocks.ts";
import { STILL } from "../stills.ts";
import { ready } from "../ui/wake.tsx";
import { behind } from "../ui/still.tsx";
import { From } from "../ui/live.tsx";

/** A few that differ in subject and in looks. The gallery has all of them. */
const PICKED = ["contours", "gyroscope", "heat-exchanger", "bond-energy", "rc-circuit", "double-integral"].map((id) => entryOf(id)!);

/** One stage for the whole list: the scene turns from one block into the next. */
export function List() {
  const [id, setId] = useState(PICKED[0].id);
  const doc = use(docOf(id));
  // The picture goes with the reader to the page of the block
  const going = useViewTransitionState(`/blocks/${id}`);
  const list = useRef<HTMLOListElement>(null);
  const show = (next: string) => startTransition(() => setId(next));
  useEffect(() => {
    // Without a mouse the line below the picture, a little under the middle of the screen, is the one that is meant
    if (matchMedia("(hover: hover)").matches) return;
    let wait = 0;
    const sight = new IntersectionObserver((all) => {
      const e = all.find((x) => x.isIntersecting);
      if (!e) return;
      clearTimeout(wait);
      // A fast scroll passes many lines: only the one it stops at is shown
      wait = window.setTimeout(() => show((e.target as HTMLElement).dataset.id!), 160);
    }, { rootMargin: "-60% 0px -36% 0px" });
    list.current!.querySelectorAll("[data-id]").forEach((el) => sight.observe(el));
    return () => {
      clearTimeout(wait);
      sight.disconnect();
    };
  }, []);
  return (
    <section className="index" aria-labelledby="index">
      <div className="index-show">
        <StemRoot doc={doc}>
          <From key={id} t={STILL[id] ?? 0} />
          <figure data-slot="stem" style={{ ...behind(id), viewTransitionName: going ? "scene" : undefined }}><StemStage /></figure>
        </StemRoot>
      </div>
      <div>
        <h2 id="index">Example models</h2>
        <ol ref={list}>
          {PICKED.map((e) => (
            <li key={e.id} data-id={e.id} data-now={e.id === id || undefined}>
              <Link to={`/blocks/${e.id}`} viewTransition prefetch="intent" onPointerEnter={(p) => { if (p.pointerType === "mouse") show(e.id); ready(e.id); }} onFocus={() => { show(e.id); ready(e.id); }}><span>{e.title}</span><small>{fieldOf(e.id)}</small></Link>
            </li>
          ))}
        </ol>
        <p className="index-all"><Link to="/blocks" viewTransition>See all {entries.length} blocks</Link></p>
        <nav aria-label="Blocks by subject">
          {fields.map((f) => <Link key={f} to={`/blocks?field=${encodeURIComponent(f)}`}>{f}</Link>)}
        </nav>
      </div>
    </section>
  );
}
