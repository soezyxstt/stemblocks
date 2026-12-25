/** The search over all physical properties, made from the data package itself. */
import { useDeferredValue, useEffect, useState } from "react";
import { labels, lookup, search, sources } from "../../../../packages/data/src/index.ts";
import { Search } from "../ui/icons.tsx";

type Found = Awaited<ReturnType<typeof lookup>>;
const STEP = 8;
const SMALL = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const raise = (s: string) => s.replace("-", "⁻").replace(/\d/g, (d) => SMALL[+d]);
const unitText = (u: string) => u === "1" ? "" : ` ${u.replace(/\^(-?\d+)/g, (_, n: string) => raise(n)).replaceAll("*", " · ").replaceAll("ohm", "Ω")}`;
/** As many digits as the package has, up to six. A constant shows all of them */
function number(v: number, digits = 6) {
  const s = String(+v.toPrecision(digits));
  if (v === 0 || (Math.abs(v) >= 1e-3 && Math.abs(v) < 1e6)) return s;
  const [m, e] = (+v.toPrecision(digits)).toExponential().split("e");
  return `${m} × 10${raise(e.replace("+", ""))}`;
}

/** Only the properties that the words ask for, or all when they name none */
function asked(values: Found["values"], text: string) {
  const ask = text.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 3);
  const all = Object.entries(values);
  const some = all.filter(([key]) => ask.some((w) => `${key} ${labels[key]}`.toLowerCase().split(/[^a-z]+/).some((x) => x.startsWith(w))));
  return some.length ? some : all;
}

export function Properties() {
  const [text, setText] = useState("copper");
  const [limit, setLimit] = useState(STEP);
  const [found, setFound] = useState<{ rows: Found[]; total: number; ranges: Record<string, string>; none?: string }>();
  const ask = useDeferredValue(text);
  useEffect(() => {
    let old = false;
    search(ask).then(async (hits) => {
      const some = hits.slice(0, limit);
      // Room temperature, or as near as the fluid comes
      const rows = await Promise.all(some.map((r) => lookup(r.id, r.kelvin && Math.min(Math.max(300, r.kelvin[0]), r.kelvin.at(-1)!))));
      const ranges = Object.fromEntries(some.flatMap((r) => r.kelvin ? [[r.id, `Curve from ${r.kelvin[0]} to ${r.kelvin.at(-1)} K`]] : []));
      if (!old) setFound({ rows, total: hits.length, ranges });
    }).catch((e: Error) => { if (!old) setFound({ rows: [], total: 0, ranges: {}, none: e.message }); });
    return () => { old = true; };
  }, [ask, limit]);
  return (
    <div className="wide lookup">
      <label><Search /><span className="said">Search materials, constants and units</span><input type="search" value={text} onChange={(e) => { setText(e.target.value); setLimit(STEP); }} placeholder="Try k_B, psi, engine oil or CO2" /></label>
      <p role="status">{found ? found.none ?? `${found.total} ${found.total === 1 ? "record" : "records"}` : "Loading"}</p>
      {found && found.rows.length > 0 && (
        <table>
          <thead><tr><th scope="col">Property</th><th scope="col">Value</th><th scope="col">Condition and source</th></tr></thead>
          {found.rows.map((r) => (
            <tbody key={r.id}>
              <tr><th scope="rowgroup" colSpan={3}>{r.name}{r.symbol && ` (${r.symbol})`} <code>{r.id}</code>{found.ranges[r.id] && <small>{found.ranges[r.id]}</small>}</th></tr>
              {asked(r.values, ask).map(([key, v]) => (
                <tr key={key}>
                  <td>{labels[key] ?? key} <code>{key}</code></td>
                  <td>{number(v.value, /^(constant|unit)/.test(r.id) ? 12 : 6)}{unitText(v.unit)}{v.range && <small>{number(v.range[0])} to {number(v.range[1])}</small>}</td>
                  <td>{v.condition}. <a href={sources[v.source].url}>{sources[v.source].publisher}, {sources[v.source].year}</a></td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      )}
      {found && found.total > found.rows.length && <button type="button" className="button" onClick={() => setLimit(limit + 3 * STEP)}>Show more</button>}
    </div>
  );
}
