import { stemTools } from "@stemblocks/core/agent";
import type { Stem } from "@stemblocks/core";
import { useSnap, useStem } from "@stemblocks/react";
import { useEffect, useState } from "react";

export type Answer = { ok: boolean; text: string };

/** Edits go through the same tool an agent has, so the answers here are the ones an agent gets. */
export function useEdit(stem: Stem) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const run = async (args: Record<string, unknown>) => {
    // Only this block: another one on the page may show the same document
    const text = await stemTools(() => [stem]).find((t) => t.name === "stem_patch")!.execute(args);
    setAnswer({ ok: !/^(Nothing changed|Failed)/.test(text), text });
  };
  return { answer, clear: () => setAnswer(null), apply: (patch: unknown) => run({ patch }), undo: () => run({ undo: true }) };
}

/** Sets each block going that takes the place of the one before, unless the reader wants no motion. */
export function Going() {
  const stem = useStem();
  const { id } = useSnap(stem).doc;
  useEffect(() => {
    if (stem.calm) return;
    stem.seek(0);
    stem.play();
  }, [stem, id]);
  return null;
}

/** What came of an edit, in plain words first. The text an agent gets stays one click away. */
export function Outcome({ answer, said }: { answer: Answer | null; said?: string }) {
  const laws = [...(answer?.text ?? "").matchAll(/Does not hold: (.+?)\. At t/g)].map((m) => m[1]);
  const words = !answer ? "" : answer.ok ? (said ?? "Accepted. The block has changed.") : (said ?? (laws.length ? `Refused. This would no longer hold: ${laws.join(", ")}. The block is unchanged.` : "Refused. The block is unchanged."));
  return (
    <>
      <p className="answer" role="status" data-ok={answer?.ok}>{words}</p>
      {answer && (!answer.ok || answer.text !== "Done.") && (
        <details className="raw" open={!answer.ok && !said && !laws.length}>
          <summary>Show the answer an AI assistant gets</summary>
          <pre><code>{answer.text}</code></pre>
        </details>
      )}
    </>
  );
}

/** JSON the way a person would write it: short things on one line. */
export function pretty(v: unknown, width = 64, pad = ""): string {
  const flat = JSON.stringify(v, null, 1)?.replace(/\n\s*/g, " ").replace(/^\[ /, "[").replace(/ \]$/, "]") ?? "null";
  if (flat.length + pad.length <= width || typeof v !== "object" || !v) return flat;
  const next = `${pad}  `;
  const rows = Array.isArray(v) ? v.map((x) => next + pretty(x, width, next)) : Object.entries(v).map(([k, x]) => `${next}${JSON.stringify(k)}: ${pretty(x, width, next)}`);
  const [a, z] = Array.isArray(v) ? "[]" : "{}";
  return `${a}\n${rows.join(",\n")}\n${pad}${z}`;
}
