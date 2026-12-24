import { StemLink, StemPlayer, StemRoot, StemStage, StemValue, StemViews, useSnap, useStem, type StemDoc } from "@stemblocks/react";
import { startTransition, use, useEffect, useRef, useState } from "react";
import { docOf, entries, titleOf } from "./blocks.ts";
import { Going, Outcome, pretty, useEdit } from "./edit.tsx";

export default function Home() {
  return (
    <main>
      <Hero />
      <Index />
      <InText />
      <Use />
    </main>
  );
}

// ------------------------------------------------------------------ hero

const EDITS: { name: string; said: string; patch: Record<string, unknown> }[] = [
  { name: "Make the rod longer", said: "Accepted. A longer rod tilts less, so the two turning points of the piston are more alike.", patch: { params: { l: { value: 0.22 } } } },
  {
    name: "Add a flywheel",
    said: "Accepted. The new part turns with the shaft, and it comes off when you take the engine apart.",
    patch: {
      nodes: {
        flywheel: {
          type: "extrude", in: "shaft", at: [0, 0, -0.092], disc: 0.082,
          holes: [{ r: 0.013, count: 5, ring: 0.052 }], depth: 0.018, material: "steel",
          explode: [0, 0, -0.14], about: "The flywheel. It stores motion and carries the crank through the weak parts of the turn.",
        },
      },
    },
  },
  { name: "Try an impossible motion", said: "Refused. The rod would have to change its length while the crank turns. The engine is unchanged.", patch: { vars: { x: { expr: "r*cos(th) + l" } } } },
];

function Hero() {
  const doc = use(docOf("slider-crank"));
  return (
    <StemRoot doc={doc}>
      <section className="hero">
        <div className="lead">
          <h1>Physics you can take apart</h1>
          <p>StemBlocks is an open-source React library of working physics models for engineering students. Drag this engine to turn it around, stop it <StemLink href="stem:slider-crank?t=0.207">where the piston is fastest</StemLink>, or take it apart. Each model is one JSON document that you or an AI assistant can edit.</p>
          <Apart />
        </div>
        <figure className="show" data-slot="stem">
          <StemStage />
          <StemPlayer />
        </figure>
        <Edits />
      </section>
    </StemRoot>
  );
}
function Apart() {
  const stem = useStem();
  const { explode } = useSnap(stem);
  return <button type="button" className="main" onClick={() => stem.explode(explode > 0 ? 0 : 1, 1400)}>{explode > 0 ? "Put back together" : "Take apart"}</button>;
}
function Edits() {
  const stem = useStem();
  const { answer, apply, undo } = useEdit(stem);
  const { canUndo } = useSnap(stem);
  const [at, setAt] = useState<number | null>(null);
  return (
    <div className="edits">
      <h2>Try changing the engine</h2>
      <p>Choose a change. StemBlocks checks the units and the physics before it applies it.</p>
      <div className="picks">
        {EDITS.map((e, i) => (
          <button key={e.name} type="button" data-now={at === i || undefined} onClick={() => { setAt(i); void apply(e.patch); }}>{e.name}</button>
        ))}
      </div>
      <div className="out">
        {at !== null && <pre><code>{pretty(EDITS[at].patch)}</code></pre>}
        <Outcome answer={answer} said={at === null ? "The last change is undone." : EDITS[at].said} />
        {canUndo && <div className="picks"><button type="button" className="quiet" onClick={() => { setAt(null); void undo(); }}>Undo</button></div>}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ index

/** One stage for the whole list: the scene turns from one block into the next. */
function Index() {
  const [id, setId] = useState(entries[0].id);
  const doc = use(docOf(id));
  const list = useRef<HTMLOListElement>(null);
  const show = (next: string) => startTransition(() => setId(next));
  useEffect(() => {
    // Without a mouse the line below the picture, a little under the middle of the screen, is the one that is meant
    if (matchMedia("(hover: hover)").matches) return;
    let wait = 0;
    let sight: IntersectionObserver | undefined;
    const look = () => {
      sight?.disconnect();
      // A fast scroll passes many lines: only the one it stops at is shown
      sight = new IntersectionObserver((all) => {
        const e = all.find((x) => x.isIntersecting);
        if (!e) return;
        clearTimeout(wait);
        wait = window.setTimeout(() => show((e.target as HTMLElement).dataset.id!), 160);
      }, { rootMargin: `${-Math.round(innerHeight * 0.6)}px 0px ${-Math.round(innerHeight * 0.36)}px 0px` });
      list.current!.querySelectorAll("[data-id]").forEach((el) => sight!.observe(el));
    };
    look();
    addEventListener("resize", look);
    return () => {
      removeEventListener("resize", look);
      clearTimeout(wait);
      sight?.disconnect();
    };
  }, []);
  return (
    <section className="index" id="blocks">
      <div className="preview">
        <StemRoot doc={doc}>
          <Going />
          <figure data-slot="stem" className="show">
            <StemStage />
            <figcaption><a href={`?b=${id}`}>{titleOf(id)}</a></figcaption>
          </figure>
        </StemRoot>
      </div>
      <div>
        <h2>{entries.length} blocks to start from</h2>
        <ol ref={list}>
          {entries.map((e) => (
            <li key={e.id} data-id={e.id} data-now={e.id === id || undefined}>
              <a href={`?b=${e.id}`} onPointerEnter={(p) => p.pointerType === "mouse" && show(e.id)} onFocus={() => show(e.id)}>
                <span>{e.title}</span>
                <small>{e.topics.slice(0, 2).join(", ")}</small>
              </a>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ a text

function InText() {
  const doc: StemDoc = use(docOf("coupled-carts"));
  return (
    <section className="text" id="text">
      <StemRoot doc={doc}>
        <figure data-slot="stem" data-stem={doc.id} className="show">
          <StemStage />
          <StemPlayer />
          <StemViews />
        </figure>
        <article>
          <h2>Words that move the figure</h2>
          <p className="note">Every underlined phrase takes the figure to a moment or a setting.</p>
          <h3>How two carts trade their energy</h3>
          <p>
            Two carts sit between springs. <StemLink href="stem:coupled-carts?beat=pull">Pull the left cart and let go</StemLink>, and at first only that cart moves back and forth. Look again <StemLink href="stem:coupled-carts?t=2.24">about two seconds later</StemLink>: now the right cart has nearly all the motion, and the left one hardly moves.
          </p>
          <p>
            The <StemLink href="stem:coupled-carts?sel=springC">middle spring</StemLink> passes the motion on. It is the only link between the two carts. The energy takes <StemValue name="Tb" /> to cross over and return. <StemLink href="stem:coupled-carts?kc=120&t=0">Make that spring stiffer</StemLink> and the trade gets faster.
          </p>
          <p>
            There are two ways to start the carts so that neither takes over from the other. <StemLink href="stem:coupled-carts?beat=together">Move both together</StemLink>, and the middle spring never stretches. <StemLink href="stem:coupled-carts?beat=against">Move them against each other</StemLink>, and its centre stands still. Every other motion is a mix of these two.
          </p>
        </article>
      </StemRoot>
    </section>
  );
}

// ------------------------------------------------------------------ use

const REACT = `import { StemBlock } from "@stemblocks/react";
import "@stemblocks/react/styles.css";
import doc from "./slider-crank.json";

<StemBlock doc={doc} />`;
const AGENT = `import { stemTools } from "@stemblocks/core/agent";

const tools = stemTools();
// stem_read, stem_control, stem_compute, stem_patch`;
const SHELL = `pnpm stem check my-block.json
pnpm stem render my-block.json -o out.png
pnpm stem patch my-block.json edit.json`;

function Use() {
  return (
    <section className="use" id="use">
      <h2>Get started</h2>
      <div>
        <h3>In React 19</h3>
        <p>The components are built on UI SDK and take their colours from your theme.</p>
        <pre><code>{REACT}</code></pre>
      </div>
      <div>
        <h3>With an AI assistant</h3>
        <p>Four tools let it read what the student sees, calculate with the model, jump to a moment and edit the block. A link such as <code>stem:coupled-carts?t=2.24</code> in its answer takes the student to that moment.</p>
        <pre><code>{AGENT}</code></pre>
      </div>
      <div>
        <h3>From a terminal</h3>
        <p>A coding agent can check a block, draw it and edit it without opening a browser.</p>
        <pre><code>{SHELL}</code></pre>
      </div>
    </section>
  );
}
