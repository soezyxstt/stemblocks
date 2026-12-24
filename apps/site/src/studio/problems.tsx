import { useDesk, useStudio } from "./context.tsx";
import { nameOf } from "./actions.ts";
import { rangeOf, lineOf } from "./model/json.ts";
import { entryOf, get, split } from "./model/paths.ts";

/** All the checker has to say. Each line leads to its place. */
export function Problems() {
  const { go, show } = useStudio();
  const v = useDesk();
  const jump = (path: string) => {
    const entry = entryOf(path);
    if (entry && (entry === "block" || get(v.doc, entry) !== undefined)) return go(path);
    show("json");
    go(`@${rangeOf(v.places, path)?.from ?? 0}`);
  };
  if (v.slip) {
    const { line, column, message, at } = v.slip;
    return <div className="st-panel st-problems"><button type="button" onClick={() => (show("json"), go(`@${at}`))}><b>Line {line}, column {column}</b><span>{message}.</span></button></div>;
  }
  const sorted = [...v.issues].sort((a, b) => +(a.level !== "error") - +(b.level !== "error"));
  return (
    <div className="st-panel st-problems" aria-busy={v.state === "checking"}>
      {sorted.map((i, k) => {
        const entry = entryOf(i.path);
        const rest = split(i.path).slice(2).join(".");
        const where = !i.path ? "The block" : entry === "block" || !entry || get(v.doc, entry) === undefined ? i.path : `${nameOf(v.doc, entry)}${rest ? `, ${rest}` : ""}`;
        return (
          <button key={k} type="button" data-level={i.level} onClick={() => jump(i.path)}>
            <b>{where}</b><small>{i.level === "error" ? "Error" : `Warning, line ${lineOf(v.text, rangeOf(v.places, i.path)?.from ?? 0).line}`}</small><span>{i.message}.{i.hint ? ` ${i.hint}.` : ""}</span>
          </button>
        );
      })}
      {!sorted.length && <p className="st-quiet">{v.state === "checking" ? "The checker is at work." : "No errors and no warnings."}</p>}
      {v.laws.length > 0 && <section><h4>Laws that were tested</h4><ul>{v.laws.map((l, i) => <li key={i}>{l.about}. <small>{l.settings} settings, largest error {(l.worst * 100).toPrecision(2)} %</small></li>)}</ul></section>}
    </div>
  );
}
