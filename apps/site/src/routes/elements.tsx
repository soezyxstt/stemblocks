import "@stemblocks/react/styles.css";
import "../styles/live.css";
import "../styles/pages.css";
import elements from "virtual:elements";
import { Link } from "react-router";
import { GROUPS } from "../elements/groups.ts";
import { DEMOS } from "../elements/demos.ts";
import { head } from "../site.ts";
import { slug } from "../ui/slug.ts";
import { Wake } from "../ui/wake.tsx";

export const meta = () => head("/elements", "Elements", `The ${elements.length} parts that a scene is built from: machine parts, circuits, arrows, surfaces and fields. Each with a live example and all its fields.`);

export default function Elements() {
  const known = new Set(GROUPS.flatMap((g) => g.types));
  const rest = elements.filter((e) => !known.has(e.type)).map((e) => e.type);
  const groups = [...GROUPS, ...(rest.length ? [{ name: "More", about: "", types: rest }] : [])];
  return (
    <main id="main" className="page elements" tabIndex={-1}>
      <div className="page-head">
        <h1>Elements</h1>
        <p>A scene is a list of these {elements.length} types. Point at one to see what it does. Every number in them can be a formula, so any of them can move.</p>
      </div>
      {groups.map((g) => (
        <section key={g.name} aria-labelledby={slug(g.name)}>
          <div>
            <h2 id={slug(g.name)}>{g.name}</h2>
            <p>{g.about}</p>
          </div>
          <ul>
            {g.types.flatMap((t) => elements.find((e) => e.type === t) ?? []).map((e) => (
              <li key={e.type}>
                {DEMOS[e.type] ? <Wake to={`/elements/${e.type}`} name={`el-${e.type}`} element={e.type} aspect={1.5}><strong>{e.type}</strong></Wake> : <Link className="wake" to={`/elements/${e.type}`} viewTransition><strong>{e.type}</strong><span>{e.doc}</span></Link>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
