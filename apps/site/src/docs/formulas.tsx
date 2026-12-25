/** Tables of the formula language, from the lists that the compiler reads. */
import { BINDERS, BUILTINS } from "../../../../packages/core/src/expr.ts";

/** The functions of the formula language, from the table that the compiler reads. */
export function Functions() {
  const rows = Object.entries(BUILTINS).filter(([, b]) => !b.units).map(([name, b]) => {
    const own = b.doc.startsWith(`${name}(`);
    const args = ["x", "y", "z"].slice(0, b.n[0]).join(", ") + (b.n[1] > b.n[0] ? ", ..." : "");
    const at = b.doc.indexOf(":");
    return own ? [at < 0 ? b.doc : b.doc.slice(0, at), at < 0 ? "x, kept between low and high" : b.doc.slice(at + 2)] : [name === "atan2" ? "atan2(y, x)" : `${name}(${args})`, b.doc];
  });
  return <Rows head={["Function", "Result"]} rows={rows} />;
}
/** Properties of water and R134a. The two have the same functions, so one table names both. */
export const Fluids = () => <Rows head={["Function", "Result"]} rows={Object.entries(BUILTINS).filter(([k, b]) => b.units && k.startsWith("water_")).map(([, b]) => [b.doc.slice(0, b.doc.indexOf(": ")), b.doc.slice(b.doc.indexOf(": ") + 2)])} />;
/** Functions that run over a variable. */
export const Binders = () => <Rows head={["Form", "Result"]} rows={Object.values(BINDERS).map((d) => [d.slice(0, d.indexOf(": ")), d.slice(d.indexOf(": ") + 2)])} />;

const Rows = ({ head, rows }: { head: string[]; rows: string[][] }) => (
  <div className="table" tabIndex={0} role="region" aria-label={head[0]}>
    <table>
      <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map(([a, b]) => <tr key={a}><td><code>{a}</code></td><td>{b}</td></tr>)}</tbody>
    </table>
  </div>
);
