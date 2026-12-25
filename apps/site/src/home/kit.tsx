import { merge, type StemDoc } from "@stemblocks/core";
import { StemBlock, useStem } from "@stemblocks/react";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { use, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { docOf } from "../blocks.ts";
import { needs } from "../needs.ts";
import { json } from "../ui/json.ts";
import { KITS, type Kit as Model } from "./kit.ts";

const begun = Object.fromEntries(KITS.map((k) => [k.block, k.extras.filter((e) => e.on).map((e) => e.id)]));

/** One model, and what a document can put on it. Each switch is a patch, and the patch stands below. */
export function Kit() {
  const [at, setAt] = useState(0);
  const [on, setOn] = useState<Record<string, string[]>>(begun);
  const [last, setLast] = useState<Record<string, string>>({});
  const kit = KITS[at];
  const active = on[kit.block];
  const now = kit.extras.find((e) => e.id === (last[kit.block] ?? "legend"))!;
  const flip = (id: string, yes: boolean) => {
    setOn((o) => ({ ...o, [kit.block]: yes ? [...o[kit.block], id] : o[kit.block].filter((x) => x !== id) }));
    setLast((l) => ({ ...l, [kit.block]: id }));
  };
  return (
    <section className="kit" aria-labelledby="kit">
      <div className="kit-head">
        <h2 id="kit">Legends, controls and instruments</h2>
        <p>Switch on the thermometer for the heat exchanger or the force arrows for the carts. Each switch shows the matching JSON below.</p>
      </div>
      <Shown key={kit.block} kit={kit} active={active} />
      <div className="kit-side">
        <div className="picks" role="group" aria-label="Model">
          {KITS.map((k, i) => <button key={k.block} type="button" className="button" aria-pressed={i === at} onClick={() => setAt(i)}>{k.name}</button>)}
        </div>
        <ul>
          {kit.extras.map((e) => (
            <li key={e.id}>
              <label>
                <span>{e.name}<small>{e.what}</small></span>
                <Switch className="kit-switch" checked={active.includes(e.id)} onCheckedChange={(yes) => flip(e.id, yes)}><SwitchThumb className="kit-thumb" /></Switch>
              </label>
            </li>
          ))}
        </ul>
      </div>
      <figure className="code kit-code" data-wrap="">
        <figcaption><span>{active.includes(now.id) ? "Added" : "Removed"}: {now.name}</span><Link to="/elements" viewTransition>Browse model elements</Link></figcaption>
        <pre><code>{json(now.patch, 88).lines.map((l, i) => <span key={i} className="line" data-mark={active.includes(now.id) ? "add" : "del"} dangerouslySetInnerHTML={{ __html: l }} />)}</code></pre>
      </figure>
    </section>
  );
}
/** The switches beside the picture need it where it is */
const STAYS = { scene: { full: false, float: false } };
function Shown({ kit, active }: { kit: Model; active: string[] }) {
  const own = use(docOf(kit.block));
  use(needs(kit));
  const doc = useMemo(() => {
    const id = `kit-${kit.block}`;
    return kit.extras.filter((e) => active.includes(e.id)).reduce((d, e) => merge(d, e.patch), merge({ ...own, id }, kit.base)) as StemDoc;
  }, [own, kit, active]);
  return <div className="kit-show"><StemBlock doc={doc} ui={STAYS} /><Run id={doc.id} /></div>;
}
/** Starts the model when it comes into sight. */
function Run({ id }: { id: string }) {
  const stem = useStem(id);
  const seen = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!stem) return;
    const sight = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      sight.disconnect();
      if (!stem.calm) stem.play();
    });
    sight.observe(seen.current!);
    return () => sight.disconnect();
  }, [stem]);
  return <span ref={seen} aria-hidden="true" />;
}
