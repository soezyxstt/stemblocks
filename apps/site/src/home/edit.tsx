import type { Stem } from "@stemblocks/core";
import { useState } from "react";
import { needs } from "../needs.ts";
import { Fold } from "@stemblocks/studio/ui/fold";

export type Answer = { ok: boolean; text: string };
/** An edit may bring in elements of a field that is not loaded yet. */
export const toolOf = (stem: Stem, name: string) => async (args: Record<string, unknown>) => {
  const [{ stemTools }] = await Promise.all([import("@stemblocks/core/agent"), needs(args)]);
  return stemTools(() => [stem]).find((t) => t.name === name)!.execute(args);
};
export const accepted = (text: string) => !/^(Nothing changed|Failed)/.test(text);

/** Edits go through the same tool an agent has, so the answers here are the ones an agent gets. */
export function useEdit(stem: Stem) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const run = async (args: Record<string, unknown>) => {
    // Only this block: another one on the page may show the same document
    const text = await toolOf(stem, "stem_patch")(args);
    const a = { ok: accepted(text), text };
    setAnswer(a);
    return a;
  };
  return { answer, clear: () => setAnswer(null), apply: (patch: unknown) => run({ patch }), undo: () => run({ undo: true }) };
}
/** What came of an edit, in plain words first. The text an agent gets stays one click away. */
export function Outcome({ answer, said }: { answer: Answer | null; said?: string }) {
  const laws = [...(answer?.text ?? "").matchAll(/Does not hold: (.+?)\. At t/g)].map((m) => m[1]);
  const words = !answer ? "" : answer.ok ? (said ?? "Accepted. The block has changed.") : (said ?? (laws.length ? `Refused. This would no longer hold: ${laws.join(", ")}. The block is unchanged.` : "Refused. The block is unchanged."));
  return (
    <>
      <p className="answer" role="status" data-ok={answer?.ok}>{words}</p>
      {answer && !answer.ok && (
        <Fold className="raw" defaultOpen={!said && !laws.length} summary="Show the answer an AI assistant gets">
          <pre><code>{answer.text}</code></pre>
        </Fold>
      )}
    </>
  );
}
