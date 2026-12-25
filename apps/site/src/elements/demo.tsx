import { StemControls, StemPlayer, StemRoot, StemStage, StemViews, useSnap, useStem } from "@stemblocks/react";
import { SegmentedControl, SegmentedControlIndicator, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { use, useEffect, useId, useMemo, useRef, useState } from "react";
import { needs } from "../needs.ts";
import { CodeBlock } from "../ui/code.tsx";
import { json, pretty } from "../ui/json.ts";
import { behind } from "../ui/still.tsx";
import { DEMOS, demoOf, type Pick } from "./demos.ts";

/** A live element with its settings, and the text that makes it. A change in one shows in the other. */
export function Demo({ type }: { type: string }) {
  const doc = useMemo(() => demoOf(type), [type]);
  use(needs(doc));
  return doc && (
    <StemRoot doc={doc}>
      <div className="demo">
        <figure data-slot="stem" style={behind(`el-${type}`)}>
          <StemStage />
          {doc.time && <StemPlayer />}
        </figure>
        <div className="demo-side" data-slot="stem">
          <StemViews />
          <div className="demo-set">
            {DEMOS[type].pick?.map((p) => <Choice key={p.field} main={DEMOS[type].main} pick={p} />)}
            <StemControls />
          </div>
          <Text type={type} />
        </div>
      </div>
    </StemRoot>
  );
}
function Choice({ main, pick }: { main: string; pick: Pick }) {
  const stem = useStem();
  const id = useId();
  const now = useSnap(stem, (s) => (s.doc.nodes[main] as unknown as Record<string, unknown>)[pick.field]);
  const words = (v: unknown) => (v === true ? "Yes" : v === false ? "No" : String(v).replace(/^\w/, (c) => c.toUpperCase()));
  return (
    <div data-slot="stem-control">
      <span data-slot="stem-control-label" id={id}>{pick.label}</span>
      <SegmentedControl aria-labelledby={id} value={String(now)} onValueChange={(v) => v !== null && stem.patch({ nodes: { [main]: { [pick.field]: pick.values.find((x) => String(x) === v) } } })}>
        <SegmentedControlIndicator />
        {pick.values.map((v) => <SegmentedControlItem key={String(v)} value={String(v)}>{words(v)}</SegmentedControlItem>)}
      </SegmentedControl>
    </div>
  );
}
/** The element as it is now. A setting that stands alone in the text is written as its number. */
function Text({ type }: { type: string }) {
  const stem = useStem();
  const { main } = DEMOS[type];
  const node = useSnap(stem, (s) => s.doc.nodes[main]);
  const params = useSnap(stem, (s) => s.params);
  const code = useMemo(() => {
    const fill = (v: unknown): unknown => (typeof v === "string" && Object.hasOwn(params, v) ? +params[v].toPrecision(4) : Array.isArray(v) ? v.map(fill) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "type" || k === "in" ? x : fill(x)])) : v);
    // One field on each line, so that a change is easy to find
    const rows = Object.entries(fill(node) as Record<string, unknown>).map(([k, v]) => `  ${JSON.stringify(k)}: ${pretty(v, 58, "  ")}`);
    return json(`"${main}": {\n${rows.join(",\n")}\n}`);
  }, [main, node, params]);
  const old = useRef(code.code);
  const [lit, setLit] = useState<number[]>([]);
  useEffect(() => {
    const was = old.current.split("\n");
    if (old.current === code.code) return;
    old.current = code.code;
    const next = code.code.split("\n");
    setLit(next.flatMap((l, i) => (l !== was[i] ? [i + 1] : [])));
    const t = setTimeout(() => setLit([]), 900);
    return () => clearTimeout(t);
  }, [code]);
  return <CodeBlock file="In nodes" code={code} lit={lit} wrap />;
}
