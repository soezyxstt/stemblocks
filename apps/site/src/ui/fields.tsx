import type { FieldRow } from "../../build/content.ts";
import { Fold } from "@stemblocks/studio/ui/fold";

/** The fields of a part of the format, as spec.ts has them. */
export function FieldTable({ rows }: { rows: readonly FieldRow[] }) {
  return (
    <dl className="fields">
      {rows.map((f) => (
        <div key={f.name}>
          <dt><code>{f.name}</code>{f.req && <span>required</span>}</dt>
          <dd>
            <span className="type">{f.type}</span>
            {f.doc && <p>{f.doc}</p>}
            {f.values && <p className="values">{f.values.map((v) => <code key={v}>{v}</code>)}</p>}
            {f.fields && <Fold summary={`${f.fields.length} ${f.fields.length === 1 ? "field" : "fields"} inside`}><FieldTable rows={f.fields} /></Fold>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
