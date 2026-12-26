/** Inputs for one value, made from its entry in the format table. No type of part is known here. */
import { useLive } from "@stemblocks/react";
import { createContext, use, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Fold } from "../ui/fold.tsx";
import { CheckField, SelectField } from "../ui/select.tsx";
import { useDesk, useStudio } from "./context.tsx";
import { Icon } from "./icons.tsx";
import { choices, COMMON, compile, inputKind, KINDS, MATERIALS, NODES, Scope, TONES, typeIn, type Field, type Fields, type Issue, type SceneNode } from "./model/core.ts";
import { renameInner, type Inner } from "./model/names.ts";
import { turned as retyped } from "./model/ops.ts";
import { blank, starter } from "./model/parts.ts";
import { get, isObj, put as putIn, rekey, within, type Obj } from "./model/paths.ts";

type Form = {
  /** Puts a value at a place. `undefined` takes it out */
  put: (path: string, value: unknown, label: string, key?: string) => void;
  issues: readonly Issue[];
  /** Shows what a field is for */
  tell: (f: { name: string; doc: string } | null) => void;
  off: boolean;
};
export const FormContext = createContext<Form | null>(null);
const useForm = () => use(FormContext)!;

const NUMBER = /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
/** What was typed: a number when it is one, and else a formula. */
export const typed = (s: string): number | string => (NUMBER.test(s.trim()) ? Number(s) : s);
const shown = (v: unknown) => (v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** The shape that a value has, where the format allows two. */
export function shapeOf(f: Field, v: unknown): Field {
  if (!f.or) return f;
  const main: Field = { ...f, or: undefined };
  const fits = (x: Field) => {
    if (x.t === "object" || x.t === "map") return isObj(v);
    if (["vec", "point", "span", "list"].includes(x.t)) return Array.isArray(v) || (!!x.place && typeof v === "string");
    return v === undefined || typeof v !== "object";
  };
  return fits(main) ? main : { doc: f.doc, ...f.or, or: undefined };
}
/** The other shape, for a switch. */
function otherOf(f: Field, v: unknown): Field | null {
  if (!f.or) return null;
  const main: Field = { ...f, or: undefined };
  return shapeOf(f, v).t === main.t ? { doc: f.doc, ...f.or } : main;
}
const KIND: Partial<Record<Field["t"], string>> = { expr: "one number", string: "a formula", vec: "three numbers", object: "more settings", list: "a list", map: "names" };
/** Goes from one shape to the other without losing what fits both. */
function turned(to: Field, v: unknown): unknown {
  if (to.t === "object" && to.fields?.expr && !isObj(v)) return { ...(blank(to) as Obj), expr: v };
  if (isObj(v) && to.t !== "object" && "expr" in v) return v.expr;
  if (to.t === "vec" && to.place) return [0, 0, 0];
  if (to.t === "vec" && !Array.isArray(v)) return [v ?? 1, v ?? 1, v ?? 1];
  if (Array.isArray(v) && to.t === "expr") return v[0];
  return blank(to);
}

// ------------------------------------------------------------------ one line of text

/** A number or a formula. The document follows while it is typed, and a wrong one is said below. */
export function Formula({ path, value, label, number, req, words, bad, autoFocus }: { path: string; value: unknown; label: string; number?: boolean; req?: boolean; /** Plain words instead of a formula */ words?: boolean; bad?: boolean; autoFocus?: boolean }) {
  const { put, off } = useForm();
  const [text, setText] = useState<string | null>(null);
  const [gap, setGap] = useState<string | null>(null);
  const now = text ?? shown(value);
  const set = (s: string) => {
    setText(s);
    setGap(null);
    if (words) return put(path, s, label, path);
    if (!s.trim()) return req ? setGap("This needs a value") : put(path, undefined, label, path);
    const v = typed(s);
    if (number && typeof v !== "number") return setGap("Write a number");
    put(path, v, label, path);
  };
  /** Arrow keys move a plain number by one unit of its last digit. */
  const nudge = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || words || !NUMBER.test(now.trim()) || e.altKey) return;
    e.preventDefault();
    const digits = /\.(\d+)/.exec(now)?.[1].length ?? 0;
    const unit = 10 ** -digits * (e.shiftKey ? 10 : 1);
    set(String(+(Number(now) + (e.key === "ArrowUp" ? unit : -unit)).toFixed(digits)));
  };
  const formula = !words && typeof value === "string" && !NUMBER.test(value.trim()) && !gap;
  return (
    <span className="st-value" data-formula={formula || undefined}>
      <input value={now} disabled={off} aria-label={label} aria-invalid={!!gap || bad || undefined} data-path={path} spellCheck={!!words} autoCapitalize="off" autoComplete="off" autoFocus={autoFocus} inputMode={words ? undefined : "text"}
        onChange={(e) => set(e.target.value)} onKeyDown={nudge} onBlur={() => (setText(null), setGap(null))} />
      {formula && <Live src={value} />}
      {gap && <span className="st-bad" role="alert">{gap}</span>}
    </span>
  );
}
/** What a formula is worth at this moment of the scene. Nothing where it counts copies. */
function Live({ src }: { src: string }) {
  const { stem } = useStudio();
  const version = useDesk((v) => v.shown);
  const got = useRef<{ of: unknown; src: string; f: ((e: never) => number) | null }>({ of: null, src: "", f: null });
  if (stem && (got.current.of !== version || got.current.src !== src)) {
    let f = null;
    try {
      f = compile(src, new Scope(stem.block.program.scope, true)).f as unknown as (e: never) => number;
    } catch {
      // Not finished, or it uses a name that only this part knows
    }
    got.current = { of: version, src, f };
  }
  const ref = useLive<HTMLSpanElement>(stem ?? undefined, (el, s) => {
    let x = Number.NaN;
    try {
      if (got.current.f) x = got.current.f(s.env as never);
    } catch {
      // The scene shows another version
    }
    el.textContent = Number.isFinite(x) ? `= ${+x.toPrecision(3)}` : "";
  }, 120);
  return <span ref={ref} className="st-live" aria-hidden="true" />;
}
function Words({ path, value, label, bad }: { path: string; value: unknown; label: string; bad?: boolean }) {
  const { put, off } = useForm();
  const [text, setText] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const now = text ?? shown(value);
  useEffect(() => {
    const el = box.current!;
    el.style.height = "0";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [now]);
  return <textarea ref={box} rows={1} value={now} disabled={off} aria-label={label} aria-invalid={bad || undefined} data-path={path} onChange={(e) => (setText(e.target.value), put(path, e.target.value, label, path))} onBlur={() => setText(null)} />;
}
/** Something the format leaves open, as JSON. */
function Raw({ path, value, label }: { path: string; value: unknown; label: string }) {
  const { put, off } = useForm();
  const [text, setText] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const set = (s: string) => {
    setText(s);
    try {
      put(path, JSON.parse(s), label, path);
      setBad(false);
    } catch {
      setBad(true);
    }
  };
  return <span className="st-value"><textarea rows={2} className="st-mono" value={text ?? JSON.stringify(value)} disabled={off} aria-label={label} aria-invalid={bad || undefined} data-path={path} onChange={(e) => set(e.target.value)} onBlur={() => !bad && setText(null)} />{bad && <span className="st-bad" role="alert">This is not JSON yet</span>}</span>;
}
function Pick({ path, value, label, options, req, bad, take }: { path: string; value: unknown; label: string; options: readonly string[]; req?: boolean; bad?: boolean; /** Does something else with the choice than putting it there */ take?: (v: string) => void }) {
  const { put, off } = useForm();
  const now = shown(value);
  const items = [
    ...(!options.includes(now) && now ? [{ value: now, label: `${now} (missing)` }] : []),
    ...options.map((o) => ({ value: o, label: o })),
  ];
  return (
    <SelectField
      value={now}
      disabled={off}
      invalid={bad}
      aria-label={label}
      data-path={path}
      placeholder={!req && !now ? "None" : undefined}
      options={items}
      onValueChange={(v) => (take ? take(v) : put(path, v, label))}
    />
  );
}
/** A colour, picked or written as #rrggbb. */
function Colour({ path, value, label, bad }: { path: string; value: unknown; label: string; bad?: boolean }) {
  const { put, off } = useForm();
  const now = shown(value);
  return (
    <span className="st-colour">
      <input type="color" value={/^#[0-9a-f]{6}$/i.test(now) ? now.toLowerCase() : "#808080"} disabled={off} aria-label={`Pick ${label}`} onChange={(e) => put(path, e.target.value, label, path)} />
      <Formula path={path} value={value} label={label} words bad={bad} />
    </span>
  );
}

// ------------------------------------------------------------------ a field with its name

const inline = (f: Field, v: unknown): boolean =>
  ["expr", "string", "number", "bool", "enum", "vec", "point", "span"].includes(f.t) || (f.t === "text" && !isObj(v)) || (f.t === "list" && f.of?.t === "expr" && (f.max ?? 9) <= 3);
const AXES: Partial<Record<Field["t"], string[]>> = { vec: ["x", "y", "z"], point: ["x", "y"], span: ["from", "to"] };

export function Row({ path, name, field, value, onRemove, onName }: { path: string; name: string; field: Field; value: unknown; onRemove?: () => void; /** The name is a key that can be changed */ onName?: (to: string) => string | null }) {
  const { issues, tell, put, off } = useForm();
  const f = shapeOf(field, value);
  const other = otherOf(field, value);
  const beside = !!field.place && other?.t === "object";
  const flat = inline(f, value);
  // A place inside a list or an object has its own row, which says it
  const mine = issues.filter((i) => (flat ? within(i.path, path) : i.path === path));
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const about = { name, doc: f.doc ?? field.doc ?? "" };
  return (
    <div ref={box} className="st-field" data-flat={flat || undefined} data-wrong={mine.some((i) => i.level === "error") || undefined} role="group" aria-labelledby={id} aria-describedby={mine.length ? `${id}-e` : undefined}
      onFocus={(e) => (e.stopPropagation(), tell(about))} onPointerEnter={() => tell(about)}>
      <div className="st-label">
        {onName ? <KeyName id={id} value={name} onName={onName} /> : <span id={id}>{name}</span>}
        <span className="st-tools">
          {other && !off && <button type="button" className="st-swap" onClick={() => put(path, turned(other, value), `Edit ${name}`)}>{`Use ${beside ? "a neighbour" : (KIND[other.t] ?? "the other form")}`}</button>}
          {onRemove && !off && <button type="button" className="st-tool" aria-label={`Remove ${name}`} title="Remove" onClick={onRemove}><Icon name="cross" /></button>}
        </span>
      </div>
      <Value path={path} name={name} field={f} value={value} />
      {mine.length > 0 && <p className="st-bad" id={`${id}-e`}>{mine.map((i) => `${i.message}${i.hint ? `. ${i.hint}` : ""}`).join(". ")}</p>}
    </div>
  );
}
function KeyName({ id, value, onName }: { id: string; value: string; onName: (to: string) => string | null }) {
  const { off } = useForm();
  const [text, setText] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const keep = () => {
    const to = (text ?? value).trim();
    const e = to === value ? null : onName(to);
    if (e) return setBad(e);
    setText(null);
    setBad(null);
  };
  return <span className="st-key"><input id={id} disabled={off} aria-label="Name" value={text ?? value} spellCheck={false} aria-invalid={!!bad || undefined} onChange={(e) => (setText(e.target.value), setBad(null))} onBlur={keep} onKeyDown={(e) => e.key === "Enter" && keep()} />{bad && <span className="st-bad" role="alert">{bad}</span>}</span>;
}

function Value({ path, name, field: f, value }: { path: string; name: string; field: Field; value: unknown }): ReactNode {
  const { put, off, issues } = useForm();
  const { desk } = useStudio();
  const doc = useDesk((v) => v.doc);
  // Inside an own part the names are those of the part
  const [top, part, group] = path.split(".");
  const def = top === "parts" ? get(doc, `parts.${part}`) : undefined;
  const nodes = ((isObj(def) ? def.nodes : doc.nodes) ?? {}) as Record<string, SceneNode>;
  const given = (kind: string) => (isObj(def) && isObj(def.inputs) ? Object.keys(def.inputs).filter((k) => inputKind((def.inputs as Obj)[k]) === kind) : []);
  const wrong = (at: string) => issues.some((i) => i.level === "error" && within(i.path, at));
  const label = `Edit ${name}`;
  const axes = AXES[f.t] ?? (f.t === "list" && f.of?.t === "expr" && (f.max ?? 9) <= 3 ? ["1", "2", "3"].slice(0, Math.max(Array.isArray(value) ? value.length : 0, f.min ?? 0)) : null);
  // A place can be another part: "pump.out"
  if (f.place && typeof value === "string") return <Formula path={path} value={value} label={name} words bad={wrong(path)} />;
  if (axes) {
    const v = Array.isArray(value) ? value : [];
    // A point in the plane has two numbers, and a third one may follow
    const used = f.t === "vec" ? axes.slice(0, Math.max(2, v.length)) : axes;
    return (
      <span className="st-axes">
        {used.map((a, i) => <span key={a} className="st-axis" data-word={a.length > 1 || undefined}><i aria-hidden="true">{f.t === "list" ? "" : a}</i><Formula path={`${path}.${i}`} value={v[i]} label={`${name}, ${a}`} req bad={wrong(`${path}.${i}`)} /></span>)}
        {f.t === "vec" && v.length === 2 && !off && <button type="button" className="st-swap" onClick={() => put(path, [...v, 0], label)}>Add z</button>}
        {f.t === "list" && v.length < (f.max ?? 0) && !off && <button type="button" className="st-tool" aria-label={`Add a value to ${name}`} onClick={() => put(path, [...v, 40], label)}><Icon name="plus" /></button>}
      </span>
    );
  }
  if (f.t === "expr" || f.t === "number") return <Formula path={path} value={value} label={name} number={f.t === "number"} req={f.req} bad={wrong(path)} />;
  if (f.t === "text" && isObj(value)) return <div className="st-in">{Object.entries(value).map(([l, s]) => <Row key={l} path={`${path}.${l}`} name={l} field={{ t: "text", doc: `The text in the language ${l}` }} value={s} />)}</div>;
  if (f.t === "text") return <Words path={path} value={value} label={name} bad={wrong(path)} />;
  if (f.t === "string") {
    if (f.hex) return <Colour path={path} value={value} label={name} bad={wrong(path)} />;
    if (f.style) return <Pick path={path} value={value} label={name} options={Object.keys(doc.styles ?? {})} bad={wrong(path)} />;
    if (f.node) return <Pick path={path} value={value} label={name} options={Object.keys(nodes).filter((n) => (!f.node!.length || f.node!.includes(nodes[n]?.type)) && n !== path.split(".")[isObj(def) ? 3 : 1])} req={f.req} bad={wrong(path)} />;
    if (name === "param") return <Pick path={path} value={value} label={name} options={Object.keys(doc.params ?? {})} req bad={wrong(path)} />;
    if (/^story\.\d+\.focus\.\d+$/.test(path) || /^story\.\d+\.view\.at$/.test(path)) return <Pick path={path} value={value} label={name} options={Object.keys(nodes)} bad={wrong(path)} />;
    return <Formula path={path} value={value} label={name} words bad={wrong(path)} />;
  }
  if (f.t === "enum" && top === "parts" && group === "nodes" && path.split(".").length === 5 && name === "type") return <Pick path={path} value={value} label={name} options={f.values!} req bad={wrong(path)} take={(t) => desk.edit(putIn(doc, path.slice(0, -5), retyped(doc, get(doc, path.slice(0, -5)) as SceneNode, t)), `Make it a ${t}`)} />;
  if (f.t === "enum") return <Pick path={path} value={value} label={name} options={[...given(f.values === TONES ? "tone" : f.values === MATERIALS ? "material" : ""), ...choices(doc, f)]} req={f.req} bad={wrong(path)} />;
  if (f.t === "bool") return <CheckField checked={value === true} disabled={off} data-path={path} label={value === true ? "Yes" : "No"} onCheckedChange={(c) => put(path, c, label)} />;
  if (f.t === "object") return isObj(value) ? <div className="st-in"><Inside path={path} fields={f.fields!} value={value} /></div> : <Raw path={path} value={value} label={name} />;
  if (f.t === "map") {
    const v = isObj(value) ? value : {};
    const free = () => {
      for (const n of ["i", "j", "s", "u", "w", "a", "b", "c"]) if (!Object.hasOwn(v, n)) return n;
      return `v${Object.keys(v).length}`;
    };
    // Where the names are those of the model, only those can be added
    const known = /\.(set|with)$/.test(path) ? (path.startsWith("events") ? Object.keys(doc.states ?? {}) : Object.keys(doc.params ?? {})) : null;
    const inner = isObj(def) && path === `parts.${part}.${group}` && ["inputs", "vars", "nodes", "ports"].includes(group) ? (group as Inner) : null;
    const of = (x: unknown): Field => (inner === "nodes" && isObj(x) ? { t: "object", doc: typeIn(doc, x.type)?.doc, fields: { type: { t: "enum", values: [...Object.keys(doc.parts ?? {}).filter((t) => t !== part), ...Object.keys(NODES)], req: true, doc: "What it is" }, ...typeIn(doc, x.type)?.fields, ...COMMON } } : f.of!);
    const fresh = () => (inner === "nodes" ? starter("box") : inner === "inputs" ? { value: 1 } : inner === "ports" ? [0, 0, 0] : blank(f.of!));
    const left = known?.filter((n) => !Object.hasOwn(v, n));
    return (
      <div className="st-in">
        {Object.entries(v).map(([k, x]) => (
          <Row key={k} path={`${path}.${k}`} name={k} field={of(x)} value={x} onRemove={() => put(`${path}.${k}`, undefined, `Remove ${k}`)}
            onName={known ? undefined : (to) => {
              if (inner) {
                try {
                  desk.edit(renameInner(doc, part, inner, k, to), `Rename ${k} to ${to}`);
                  return null;
                } catch (e) {
                  return (e as Error).message;
                }
              }
              if (!f.units && !/^[A-Za-z_]\w*$/.test(to)) return "Use letters, digits and _";
              if (Object.hasOwn(v, to)) return `"${to}" is already used`;
              put(path, rekey(v, k, to), `Rename ${k} to ${to}`);
              return null;
            }} />
        ))}
        {!off && (known ? !!left?.length && (
          <SelectField
            action
            className="st-add"
            aria-label={`Add to ${name}`}
            placeholder="Add a name"
            value=""
            options={left.map((n) => ({ value: n, label: n }))}
            onValueChange={(n) => put(path, { ...v, [n]: (path.startsWith("events") ? 0 : doc.params?.[n]?.value) ?? 0 }, `Add ${n}`)}
          />
        )
          : Object.keys(v).length < (f.max ?? 99) && <button type="button" className="st-swap" onClick={() => put(path, { ...v, [free()]: fresh() }, `Add to ${name}`)}><Icon name="plus" />Add a name</button>)}
      </div>
    );
  }
  if (f.t === "list") {
    const v = Array.isArray(value) ? value : [];
    const of = f.of!;
    const sway = (i: number, by: number) => {
      const next = [...v];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      put(path, next, `Move an entry of ${name}`);
    };
    return (
      <div className="st-in">
        {v.map((x, i) => (
          // The place is the name of an entry in a list
          <div key={i} className="st-entry">
            <Row path={`${path}.${i}`} name={String(i + 1)} field={of} value={x} onRemove={v.length > (f.min ?? 0) ? () => put(path, v.toSpliced(i, 1), `Remove from ${name}`) : undefined} />
            {!off && v.length > 1 && <button type="button" className="st-tool" disabled={!i} aria-label={`Move ${i + 1} up`} onClick={() => sway(i, -1)}><Icon name="up" /></button>}
          </div>
        ))}
        {!off && v.length < (f.max ?? 999) && <button type="button" className="st-swap" onClick={() => put(path, [...v, v.length && of.t !== "object" ? structuredClone(v.at(-1)) : blank(of)], `Add to ${name}`)}><Icon name="plus" />Add to the list</button>}
      </div>
    );
  }
  // The value of an input is what its kind says
  const kind = isObj(def) && isObj(def.inputs) && group === "inputs" && /^parts\.[^.]+\.inputs\.[^.]+\.value$/.test(path) ? KINDS[inputKind(def.inputs[path.split(".")[3]])] : undefined;
  if (kind && kind.t !== "any") return <Value path={path} name={name} field={shapeOf(kind, value)} value={value} />;
  return typeof value === "object" && value !== null ? <Raw path={path} value={value} label={name} /> : <Formula path={path} value={value} label={name} />;
}

/** The fields that are set, and a list of those that can be added. */
export function Inside({ path, fields, value, skip = [], first }: { path: string; fields: Fields; value: Obj; skip?: readonly string[]; /** A heading for each part of the table */ first?: { fields: Fields; title: string }[] }) {
  const { put } = useForm();
  const at = (k: string) => (path ? `${path}.${k}` : k);
  const row = (k: string, f: Field) => <Row key={k} path={at(k)} name={k} field={f} value={value[k]} onRemove={f.req ? undefined : () => put(at(k), undefined, `Remove ${k}`)} />;
  const parts = first ?? [{ fields, title: "" }];
  const strange = Object.keys(value).filter((k) => !Object.hasOwn(fields, k) && !skip.includes(k));
  return (
    <>
      {parts.map(({ fields: fs, title }) => {
        const set = Object.entries(fs).filter(([k, f]) => !skip.includes(k) && (Object.hasOwn(value, k) || f.req));
        const rest = Object.entries(fs).filter(([k, f]) => !skip.includes(k) && !Object.hasOwn(value, k) && !f.req);
        return (
          <div key={title} className="st-group">
            {title && <h3>{title}</h3>}
            {set.map(([k, f]) => row(k, f))}
            {rest.length > 0 && <More rest={rest} add={(k, f) => put(at(k), blank(f, k), `Add ${k}`)} path={path} />}
          </div>
        );
      })}
      {strange.map((k) => <Row key={k} path={at(k)} name={k} field={{ t: "any", doc: "The format does not know this name" }} value={value[k]} onRemove={() => put(at(k), undefined, `Remove ${k}`)} />)}
    </>
  );
}
function More({ rest, add, path }: { rest: [string, Field][]; add: (k: string, f: Field) => void; path: string }) {
  const { off } = useForm();
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState("");
  const box = useRef<HTMLDivElement>(null);
  if (off) return null;
  const hits = rest.filter(([k, f]) => !find || `${k} ${f.doc ?? ""}`.toLowerCase().includes(find.toLowerCase()));
  return (
    <div className="st-more" ref={box}>
      <Fold open={open} onOpenChange={(o) => (setOpen(o), setFind(""))} summary={open ? "Close the list" : "Add a setting"} triggerClassName="st-swap">
        <div className="st-list">
          {rest.length > 8 && <input autoFocus type="search" value={find} placeholder="Find a setting" aria-label="Find a setting" onChange={(e) => setFind(e.target.value)} />}
          {hits.map(([k, f]) => (
            <button key={k} type="button" onClick={() => {
              add(k, f);
              setOpen(false);
              const here = box.current?.closest(".st-form");
              const to = path ? `${path}.${k}` : k;
              setTimeout(() => (here?.querySelector(`[data-path="${CSS.escape(to)}"], [data-path^="${CSS.escape(to)}."]`) as HTMLElement | null)?.focus(), 30);
            }}><b>{k}</b><small><Note text={f.doc} /></small></button>
          ))}
          {!hits.length && <p className="st-quiet">No setting has this in its name or text.</p>}
        </div>
      </Fold>
    </div>
  );
}

/** A text of the format, where `names` stand in backticks. */
export const Note = ({ text = "" }: { text?: string }) => <>{text.split(/`([^`]+)`/).map((s, i) => (i % 2 ? <code key={i}>{s}</code> : s))}</>;
