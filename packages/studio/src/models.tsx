/** Settings: which AI models stand in the list beside the message, and in which order. */
import { useEffect, useState } from "react";
import { FIRST } from "./ai/keys.ts";
import { ALL_SHOWN, logoOf, modelLogo, moved, sorted, type Shown } from "./ai/names.ts";
import { loadModels, useWho, type Entry } from "./composer.tsx";
import { Icon } from "./icons.tsx";
import { prefs, setPrefs } from "./model/prefs.ts";
import { useSetup } from "./settings.tsx";
import { Logo } from "./ui/logo.tsx";
import { CheckField } from "./ui/select.tsx";

const LONG = 80;
export function Models() {
  const { all, look, setup, agents } = useWho();
  const saved = useSetup() ?? FIRST;
  const [of, setOf] = useState(setup.provider);
  const [q, setQ] = useState("");
  const [, loaded] = useState(0);
  useEffect(look, []); // eslint-disable-line react-hooks/exhaustive-deps
  const who = all.find((w) => w.provider === of) ?? all[0];
  const provider = who?.provider;
  useEffect(() => (provider ? loadModels({ ...saved, provider }, () => loaded((n) => n + 1)) : undefined), [provider]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!who) return <section aria-label="AI models"><p className="st-note" role="status">{agents?.loading ? "Looking for assistants on this computer." : "No assistant is ready. Set one up under Assistant."}</p></section>;
  const shown = prefs().models[who.provider] ?? ALL_SHOWN;
  const save = (s: Shown) => setPrefs({ models: { ...prefs().models, [who.provider]: s } });
  const entries = who.every.filter((e) => e.model);
  const groups = sorted(entries, shown);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = (list: Entry[]) => list.filter((e) => words.every((w) => `${e.label} ${e.model}`.toLowerCase().includes(w)));
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const changed = shown.stars.length + shown.hidden.length + shown.order.length > 0;
  const row = (e: Entry, i: number, group: Entry[], off = false) => {
    const star = shown.stars.includes(e.model);
    return (
      <li key={e.model} data-off={off || undefined}>
        <button type="button" className="st-tool" aria-pressed={star} disabled={off} aria-label={`Favourite: ${e.label}`} title={star ? "Take out of the favourites" : "Make it a favourite"} onClick={() => save({ ...shown, stars: flip(shown.stars, e.model) })}><Icon name="star" /></button>
        <Logo name={modelLogo(who.provider, e.model, e.label)} />
        <span><b>{e.label}</b>{e.model !== e.label && <small>{e.model}</small>}</span>
        {!off && !words.length && <>
          <button type="button" className="st-tool" disabled={!i} aria-label={`Move ${e.label} up`} title="Move up" onClick={() => save(moved(entries, shown, e.model, -1))}><Icon name="up" /></button>
          <button type="button" className="st-tool" disabled={i === group.length - 1} aria-label={`Move ${e.label} down`} title="Move down" onClick={() => save(moved(entries, shown, e.model, 1))}><Icon name="down" /></button>
        </>}
        <CheckField checked={!off} label={<span className="said">Show {e.label}</span>} onCheckedChange={() => save({ ...shown, hidden: flip(shown.hidden, e.model) })} />
      </li>
    );
  };
  const part = (title: string, group: Entry[], off = false) => {
    const some = found(group);
    return some.length > 0 && <div><h3 className="st-set-head">{title}</h3><ul className="st-model-list">{some.slice(0, LONG).map((e, i) => row(e, i, group, off))}</ul>{some.length > LONG && <p className="st-note">Showing {LONG} of {some.length}. Type to narrow.</p>}</div>;
  };
  return (
    <section aria-label="AI models">
      <p className="st-note">Choose what stands in the list beside your message. Favourites come first.</p>
      {all.length > 1 && <div className="st-models-who" role="group" aria-label="Assistant">{all.map((w) => <button key={w.provider} type="button" aria-pressed={w === who} onClick={() => (setOf(w.provider), setQ(""))}><Logo name={logoOf(w.provider)} />{w.name}</button>)}</div>}
      {entries.length > 8 && <input value={q} aria-label="Find an AI model" placeholder="Find an AI model" onChange={(e) => setQ(e.target.value)} />}
      {part("Favourites", groups.stars)}
      {part(groups.stars.length ? "All others" : "All", groups.rest)}
      {part("Hidden", groups.hidden, true)}
      {!entries.length && <p className="st-note" role="status">{agents?.loading ? "Asking for the AI models." : `${who.name} gave no list of AI models.`}</p>}
      {entries.length > 0 && !found(entries).length && <p className="st-note" role="status">No AI model has this name.</p>}
      {changed && <button type="button" className="st-swap" onClick={() => save(ALL_SHOWN)}>Show all in their first order</button>}
    </section>
  );
}
