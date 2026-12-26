import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from "@ui-sdk/react/tree";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { duplicate, move, name, nameOf, ONE, remove, SECTION, step } from "./actions.ts";
import { useDesk, useStudio } from "./context.tsx";
import { Icon } from "./icons.tsx";
import { DOC, type StemDoc } from "./model/core.ts";
import { addEntry, chain, parentOf, treeOf, type Branch } from "./model/ops.ts";
import { isObj, split } from "./model/paths.ts";


type Drop = { id: string; at: "before" | "in" | "after" };
/** The place that a drop means, for the document. */
function spotOf(doc: StemDoc, d: Drop): { in?: string; before?: string } {
  if (d.at === "in") return { in: d.id };
  const up = parentOf(doc.nodes, d.id);
  if (d.at === "before") return { in: up, before: d.id };
  const kin = Object.keys(doc.nodes).filter((n) => parentOf(doc.nodes, n) === up);
  return { in: up, before: kin[kin.indexOf(d.id) + 1] };
}

export function Parts() {
  const { desk, go, add, tell } = useStudio();
  const v = useDesk();
  /** A click on the name of a group selects it. Only the arrow, or a key, folds it */
  const named = useRef(false);
  const tree = useMemo(() => treeOf(v.doc.nodes ?? {}), [v.doc]);
  const groups = useMemo(() => Object.keys(v.doc.nodes ?? {}).filter((n) => v.doc.nodes[n]?.type === "group"), [v.doc]);
  const [closed, setClosed] = useState<string[]>([]);
  const [naming, setNaming] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const picked = v.selected?.startsWith("nodes.") ? v.selected.slice(6) : null;
  const broken = useMemo(() => new Set(v.issues.filter((i) => i.level === "error" && i.path.startsWith("nodes.")).map((i) => split(i.path)[1])), [v.issues]);
  // What is selected in the scene must be seen here, also inside a closed group
  useEffect(() => {
    if (picked === null) return;
    const up = [...chain(desk.view.doc.nodes, picked)].slice(1);
    setClosed((c) => (c.some((x) => up.includes(x)) ? c.filter((x) => !up.includes(x)) : c));
    requestAnimationFrame(() => document.querySelector(`.st-tree [data-id="${CSS.escape(picked)}"]`)?.scrollIntoView({ block: "nearest" }));
  }, [picked, desk]);

  const over = (e: DragEvent, id: string, group: boolean) => {
    if (drag === null || chain(v.doc.nodes, id).has(drag)) return;
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    const at = group ? (y < 0.25 ? "before" : y > 0.8 ? "after" : "in") : y < 0.5 ? "before" : "after";
    setDrop((d) => (d?.id === id && d.at === at ? d : { id, at }));
  };
  const end = () => (setDrag(null), setDrop(null));
  const row = (b: Branch): React.ReactNode => {
    const group = b.type === "group";
    const line = naming === b.id ? (
      <Naming key="n" value={b.id} label={`New name for ${b.id}`} done={() => setNaming(null)} save={(to) => name(desk, `nodes.${b.id}`, to)} />
    ) : (
      <TreeItemLabel className="st-row" data-id={b.id} data-path={`nodes.${b.id}`} data-selected={picked === b.id || undefined} data-drop={drop?.id === b.id ? drop.at : undefined} data-drag={drag === b.id || undefined} data-wrong={broken.has(b.id) || undefined}
        draggable={!v.slip} onDragStart={(e) => (e.dataTransfer.setData("text/plain", b.id), (e.dataTransfer.effectAllowed = "move"), setDrag(b.id))} onDragEnd={end}
        onDragOver={(e) => over(e, b.id, group)} onDrop={(e) => (e.preventDefault(), drag !== null && drop && move(desk, drag, spotOf(v.doc, drop)), end())}
        onDoubleClick={() => setNaming(b.id)}>
        {group ? <TreeItemIndicator className="st-turn"><Icon name="next" /></TreeItemIndicator> : <span className="st-turn" />}
        <span className="st-name">{b.id}</span>
        <span className="st-type">{b.type}</span>
      </TreeItemLabel>
    );
    return (
      <TreeItem key={b.id} value={b.id} label={b.id}>
        {line}
        {group && b.kids.length > 0 && <TreeGroup className="st-kids">{b.kids.map(row)}</TreeGroup>}
      </TreeItem>
    );
  };
  return (
    <div className="st-panel">
      <div className="st-head">
        <button type="button" className="st-button" onClick={add} disabled={!!v.slip}><Icon name="plus" />Add a part</button>
        {picked !== null && v.doc.nodes[picked] && (
          <span className="st-tools">
            <button type="button" className="st-tool" aria-label={`Duplicate ${picked}`} title="Duplicate" onClick={() => duplicate(desk, `nodes.${picked}`)}><Icon name="copy" /></button>
            <button type="button" className="st-tool" aria-label={`Delete ${picked}`} title="Delete" onClick={() => tell(remove(desk, `nodes.${picked}`) ?? "")}><Icon name="bin" /></button>
            <Menu>
              <MenuTrigger className="st-tool" aria-label={`More for ${picked}`}><Icon name="more" /></MenuTrigger>
              <MenuContent className="menu st-menu" align="end" sideOffset={4} aria-label={`More for ${picked}`}>
                <MenuItem value="name" shortcut="F2" onSelect={() => setTimeout(() => setNaming(picked), 60)}>Rename<kbd>F2</kbd></MenuItem>
                <MenuItem value="up" onSelect={() => step(desk, `nodes.${picked}`, -1)}>Move up<kbd>Alt ↑</kbd></MenuItem>
                <MenuItem value="down" onSelect={() => step(desk, `nodes.${picked}`, 1)}>Move down<kbd>Alt ↓</kbd></MenuItem>
                <MenuSeparator className="st-rule" />
                {parentOf(v.doc.nodes, picked) !== undefined && <MenuItem value="out" onSelect={() => move(desk, picked, { in: parentOf(v.doc.nodes, parentOf(v.doc.nodes, picked)!) })}>Take out of {parentOf(v.doc.nodes, picked)}</MenuItem>}
                {groups.filter((g) => g !== parentOf(v.doc.nodes, picked) && !chain(v.doc.nodes, g).has(picked)).map((g) => <MenuItem key={g} value={`in:${g}`} onSelect={() => move(desk, picked, { in: g })}>Move into {g}</MenuItem>)}
                {!groups.length && <MenuItem value="none" disabled>There is no group to move it into</MenuItem>}
              </MenuContent>
            </Menu>
          </span>
        )}
      </div>
      {tree.length ? (
        <Tree className="st-tree" aria-label="Parts" value={picked} onValueChange={(id) => typeof id === "string" && go(`nodes.${id}`)}
          expanded={groups.filter((g) => !closed.includes(g))} onPointerDownCapture={(e) => (named.current = !(e.target as Element).closest(".st-turn"))} onKeyDownCapture={() => (named.current = false)}
          onExpandedChange={(e) => !named.current && setClosed(groups.filter((g) => !(e as string[]).includes(g)))}
          onKeyDown={(e) => {
            if (picked === null || naming !== null || (e.target as HTMLElement).tagName === "INPUT") return;
            if (e.key === "F2") (e.preventDefault(), setNaming(picked));
          }}>
          {tree.map(row)}
        </Tree>
      ) : <p className="st-quiet">No parts yet.</p>}
    </div>
  );
}

/** A name that is being written. Enter keeps it, Escape does not. */
export function Naming({ value, label, save, done }: { value: string; label: string; save: (to: string) => void; done: () => void }) {
  const [text, setText] = useState(value);
  const [bad, setBad] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => (field.current?.focus(), field.current?.select()), []);
  const keep = (leave: boolean) => {
    if (text.trim() === value) return done();
    try {
      save(text.trim());
      done();
    } catch (e) {
      // Leaving the field with a name that cannot be used keeps the old one
      leave ? done() : setBad((e as Error).message);
    }
  };
  return (
    <span className="st-naming">
      <input ref={field} value={text} aria-label={label} aria-invalid={!!bad} spellCheck={false} autoCapitalize="off" onChange={(e) => (setText(e.target.value), setBad(null))} onBlur={() => keep(true)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") keep(false);
          if (e.key === "Escape") done();
        }} />
      {bad && <span role="alert" className="st-bad">{bad}</span>}
    </span>
  );
}

// ------------------------------------------------------------------ the rest of the document

const unit = (v: Record<string, unknown>) => (typeof v.unit === "string" && v.unit !== "1" ? ` ${v.unit}` : "");
/** What stands at the end of a row: enough to know the entry again. */
function sum(section: string, v: unknown): string {
  if (Array.isArray(v)) return `${v.length} colours`;
  if (!isObj(v)) return section === "readouts" ? "" : String(v);
  if (section === "params") return `${String(v.value)}${unit(v)}`;
  if (section === "states") return `rate ${String(v.rate)}`;
  if (section === "lists") return `${String(v.count)} × ${String(v.expr)}`;
  if (section === "vars") return String(v.expr);
  if (section === "fns") return `(${Array.isArray(v.args) ? v.args.join(", ") : ""})`;
  if (section === "fields") return String(v.kind);
  if (section === "equations") return "";
  if (section === "parts") return Object.keys(isObj(v.inputs) ? v.inputs : {}).join(", ");
  if (section === "styles") return Object.keys(v).filter((k) => k !== "about").join(", ");
  if (section === "tones") return String(v.light);
  if (section === "plots") return typeof v.title === "string" ? v.title : "";
  return section === "story" && v.ask ? "asks first" : "";
}
export function Model() {
  const { desk, go } = useStudio();
  const v = useDesk();
  const all = v.doc as unknown as Record<string, unknown>;
  const wrong = useMemo(() => new Set(v.issues.filter((i) => i.level === "error").map((i) => split(i.path).slice(0, 2).join("."))), [v.issues]);
  return (
    <div className="st-panel st-model">
      <button type="button" className="st-row" data-selected={v.selected === "block" || undefined} aria-current={v.selected === "block" || undefined} onClick={() => go("block")}><span className="st-name">About the block</span><span className="st-type">title, time, view</span></button>
      {Object.entries(SECTION).filter(([s]) => Object.hasOwn(DOC, s)).map(([section, title]) => {
        const rows = Object.entries((all[section] as object | undefined) ?? {});
        return (
          <section key={section} aria-label={title}>
            <header>
              <h2>{title}</h2>
              <button type="button" className="st-tool" disabled={!!v.slip} aria-label={`Add a ${ONE[section]}`} title={DOC[section].doc} onClick={() => {
                const r = addEntry(v.doc, section);
                desk.edit(r.doc, `Add a ${ONE[section]}`);
                go(r.at);
              }}><Icon name="plus" /></button>
            </header>
            {rows.map(([k, x]) => {
              const at = `${section}.${k}`;
              return <button key={k} type="button" className="st-row" data-path={at} data-selected={v.selected === at || undefined} aria-current={v.selected === at || undefined} data-wrong={wrong.has(at) || undefined} onClick={() => go(at)}><span className="st-name" data-words={/^\d+$/.test(k) || undefined}>{nameOf(v.doc, at)}</span><span className="st-type">{sum(section, x)}</span></button>;
            })}
          </section>
        );
      })}
    </div>
  );
}
