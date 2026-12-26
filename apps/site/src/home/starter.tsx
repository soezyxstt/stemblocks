import { compileBlock, compiled, type StemDoc } from "@stemblocks/core";
import { StemControls, StemPlayer, StemRoot, StemStage } from "@stemblocks/react";
import { use, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { needs } from "../needs.ts";
import { ON_NPM } from "../site.ts";
import { Copy } from "@stemblocks/studio/ui/copy";

const STARTER_DOC: StemDoc = {
  stem: 1,
  id: "starter-spring",
  title: "A block on a spring",
  about: "A sliding block pulled back to the middle by a spring.",
  params: {
    m: { value: 1, min: 0.5, max: 4, step: 0.1, label: "Mass", unit: "kg" },
    k: { value: 40, min: 10, max: 100, step: 5, label: "Spring stiffness", unit: "N/m" },
    A: { value: 0.1, min: 0.04, max: 0.16, step: 0.01, label: "Start position", unit: "m" },
  },
  states: {
    x: { init: "A", rate: "v", label: "Position", unit: "m" },
    v: { init: 0, rate: "-k*x/m", label: "Velocity", unit: "m/s" },
  },
  time: { duration: 6 },
  view: { mode: "3d", aspect: 1.75, yaw: -22, pitch: 18 },
  nodes: {
    table: { type: "box", at: [0, -0.02, 0], size: [0.84, 0.04, 0.24], material: "wood" },
    wall: { type: "box", at: [-0.4, 0.07, 0], size: [0.04, 0.14, 0.24], material: "graphite" },
    block: { type: "box", at: ["x + 0.06", 0.05, 0], size: [0.12, 0.1, 0.12], material: "aluminium" },
    spring: { type: "spring", from: [-0.38, 0.05, 0], to: ["x", 0.05, 0], r: 0.024, material: "steel" },
    force: { type: "arrow", at: ["x + 0.06", 0.13, 0], vec: ["-k*x", 0], len: 0.022, tone: "force", label: "F" },
  },
};

const INITIAL = JSON.stringify(STARTER_DOC, null, 2);

const toBase64Url = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

async function packForStudio(doc: StemDoc): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(doc));
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const parts: Uint8Array[] = [];
  let size = 0;
  const r = stream.getReader();
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    size += value.length;
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return `1.${toBase64Url(out)}`;
}

/** A short complete JSON document beside its live block, editable right on the home page. */
export function Starter() {
  use(needs(STARTER_DOC));
  const navigate = useNavigate();
  const [text, setText] = useState(INITIAL);
  const [doc, setDoc] = useState<StemDoc>(STARTER_DOC);
  const [error, setError] = useState("");
  const [opening, setOpening] = useState(false);
  const timer = useRef(0);

  useEffect(() => () => clearTimeout(timer.current), []);

  const update = (next: string) => {
    setText(next);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      try {
        const parsed = JSON.parse(next) as StemDoc;
        await needs(parsed);
        const built = compileBlock(parsed);
        if (!compiled(built)) {
          const first = built.issues[0];
          setError(first ? first.message : "Check the fields in spring.json.");
          return;
        }
        setError("");
        setDoc(parsed);
      } catch (e) {
        setError(`Check the JSON in spring.json. ${(e as Error).message}`);
      }
    }, 240);
  };

  const reset = () => {
    clearTimeout(timer.current);
    setText(INITIAL);
    setDoc(STARTER_DOC);
    setError("");
  };

  const openStudio = async () => {
    setOpening(true);
    try {
      const hash = typeof CompressionStream !== "undefined" ? `#doc=${await packForStudio(doc)}` : "";
      void navigate(`/studio${hash}`);
    } catch {
      void navigate("/studio");
    } finally {
      setOpening(false);
    }
  };

  const edited = text !== INITIAL;

  return (
    <section className="starter" aria-labelledby="starter">
      <div className="starter-head">
        <h2 id="starter">Edit the spring model</h2>
        <p>Increase the mass in spring.json and press play. The block takes longer to move back and forth.</p>
      </div>
      <div className="starter-grid">
        <div className="starter-code">
          <div className="starter-bar">
            <span className="file">spring.json</span>
            <div className="tools">
              {edited && <button type="button" className="button quiet starter-reset" onClick={reset}>Reset</button>}
              <Copy text={text} label="Copy the starter JSON" />
              <button type="button" className="button main starter-open" disabled={opening} onClick={() => void openStudio()}>Open in Studio</button>
            </div>
          </div>
          <textarea className="starter-input" aria-label="Starter JSON document" value={text} onChange={(e) => update(e.target.value)} spellCheck={false} rows={24} />
          <p className="starter-status" role={error ? "alert" : "status"} data-ok={!error || undefined}>
            {error || (edited ? "Spring model updated." : "Set the value of m for mass or k for spring stiffness.")}
          </p>
        </div>
        <div className="starter-live">
          <StemRoot doc={doc}>
            <figure data-slot="stem">
              <StemStage />
              <StemPlayer />
              <StemControls />
            </figure>
          </StemRoot>
        </div>
      </div>
      <div className="starter-links">
        <Link to="/docs/first-block" viewTransition>Write your first block</Link>
        <Link to="/skills" viewTransition>Agent skill</Link>
        <Link to="/docs/agents/page-tools" viewTransition>Tools for AI tutors</Link>
        {!ON_NPM && <span className="soon">Version 0.1 is not on npm yet. <Link to="/docs/installation">How to install it</Link></span>}
      </div>
    </section>
  );
}
