import type { Stem } from "@stemblocks/core";
import { useSnap, useStem } from "@stemblocks/react";
import { useRef, useState } from "react";
import { TRY } from "../blocks.ts";
import { Outcome, useEdit } from "../home/edit.tsx";
import { useHydrated } from "@stemblocks/studio/ui/hooks";
import { pretty } from "./json.ts";

/** A place to edit a block that is on this page, with the tool that an agent has. */
export function Try({ id }: { id: string }) {
  const stem = useStem(id);
  // On the server there is no running block, so the first render here has none either
  const here = useHydrated();
  return stem && here ? <Desk key={id} id={id} stem={stem} /> : null;
}
function Desk({ id, stem }: { id: string; stem: Stem }) {
  const idea = TRY[id];
  const first = Object.entries(stem.snap.doc.params ?? {}).find(([, p]) => !p.hidden);
  const { answer, apply, undo, clear } = useEdit(stem);
  const [slip, setSlip] = useState("");
  const [busy, setBusy] = useState(false);
  const canUndo = useSnap(stem, (s) => s.canUndo);
  const box = useRef<HTMLTextAreaElement>(null);
  const start = pretty(idea?.patch ?? { params: { [first?.[0] ?? "a"]: { value: first?.[1].value ?? 1 } } }, 34);
  const go = async () => {
    clear();
    setSlip("");
    let patch: unknown;
    try {
      patch = JSON.parse(box.current!.value);
    } catch (e) {
      return setSlip(`This is not JSON yet: ${(e as Error).message}`);
    }
    setBusy(true);
    const a = await apply(patch);
    setBusy(false);
    // The scene may be out of sight. The change is what the reader wants to see
    if (a.ok) document.getElementById(id)?.scrollIntoView({ behavior: stem.calm ? "auto" : "smooth", block: "start" });
  };
  return (
    <div className="desk">
      <textarea ref={box} aria-label="The edit, as JSON" defaultValue={start} spellCheck={false} rows={start.split("\n").length + 2} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void go(); }} />
      <div className="actions">
        <button type="button" className="button main" disabled={busy} onClick={() => void go()}>Apply the edit</button>
        <button type="button" className="button" disabled={!canUndo || busy} onClick={() => { clear(); void undo(); }}>Undo</button>
      </div>
      {slip ? <p className="answer" data-ok="false" role="alert">{slip}</p> : <Outcome answer={answer} />}
    </div>
  );
}
