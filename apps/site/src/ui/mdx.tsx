import { FieldTable } from "./fields.tsx";
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import elements from "virtual:elements";
import fields from "virtual:fields";
import { Children, isValidElement, lazy, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { Link } from "react-router";
import { CodeBlock, type CodeBlockProps, type Snippet } from "./code.tsx";

const LiveBlock = lazy(() => import("./live.tsx").then((m) => ({ default: m.LiveBlock })));
const LiveDoc = lazy(() => import("./live.tsx").then((m) => ({ default: m.LiveDoc })));
const Demo = lazy(() => import("../elements/demo.tsx").then((m) => ({ default: m.Demo })));

/** Links inside the site go through the router, and a heading of the same page is only a jump. */
export function A({ href = "", ...props }: ComponentProps<"a">) {
  return href[0] === "/" && !/\.\w+$/.test(href.split("#")[0]) ? <Link to={href} viewTransition prefetch="intent" {...props} /> : <a href={href} {...props} />;
}
const heading = (Tag: "h2" | "h3") => function Heading({ id, children, ...props }: ComponentProps<"h2">) {
  return <Tag id={id} {...props}>{children}{id && <a className="anchor" href={`#${id}`} aria-label="Link to this section"><span aria-hidden="true">#</span></a>}</Tag>;
};
/** Something to know before going on. `kind="care"` for what can go wrong. */
export function Note({ title, kind, children }: { title?: string; kind?: "care"; children: ReactNode }) {
  return <aside className="note" data-kind={kind}>{title && <p className="note-title">{title}</p>}{children}</aside>;
}
/** An ordered list of <Step title>. */
export const Steps = ({ children }: { children: ReactNode }) => <ol className="steps">{children}</ol>;
export const Step = ({ title, children }: { title: string; children: ReactNode }) => <li><h3>{title}</h3>{children}</li>;
const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;
/** <TabGroup label><Tab name="React">...</Tab></TabGroup> */
export const Tab = ({ children }: { name: string; children: ReactNode }) => children;
export function TabGroup({ label, children }: { label: string; children: ReactNode }) {
  const all = Children.toArray(children).filter((c): c is ReactElement<{ name: string; children: ReactNode }> => isValidElement(c));
  const [value, setValue] = useState(() => all[0]?.props.name ?? "");
  const stage = useRef<HTMLDivElement>(null);
  const from = useRef<number | null>(null);
  useIso(() => {
    const el = stage.current;
    const start = from.current;
    from.current = null;
    if (!el || start === null || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.style.height = "";
    const panel = el.querySelector<HTMLElement>('[role="tabpanel"][data-selected]') ?? el.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])');
    const end = panel?.getBoundingClientRect().height ?? el.getBoundingClientRect().height;
    if (Math.abs(end - start) < 1) return;
    el.style.height = `${start}px`;
    void el.offsetHeight;
    el.style.height = `${end}px`;
    const done = (e: TransitionEvent) => {
      if (e.target === el && e.propertyName === "height") el.style.height = "";
    };
    el.addEventListener("transitionend", done);
    return () => {
      el.removeEventListener("transitionend", done);
      el.style.height = "";
    };
  }, [value]);
  return (
    <Tabs className="tab-group" value={value} onValueChange={(v) => { if (!v || v === value) return; from.current = stage.current?.getBoundingClientRect().height ?? null; setValue(String(v)); }}>
      <TabsList className="tabs" aria-label={label}>{all.map((t) => <TabsTab key={t.props.name} value={t.props.name}>{t.props.name}</TabsTab>)}<TabsIndicator /></TabsList>
      <div className="tab-stage" ref={stage}>
        {all.map((t) => <TabsPanel key={t.props.name} value={t.props.name}>{t.props.children}</TabsPanel>)}
      </div>
    </Tabs>
  );
}

/** Fields of the format, from the same table that checks a document. */
/** <Fields element="spring" />, <Fields section="params" /> or <Fields common />. Several sections: "vars,states" */
export function Fields({ element, section, common }: { element?: string; section?: string; common?: boolean }) {
  const names = section?.split(",").map((s) => s.trim());
  const rows = common ? fields.common : element ? elements.find((e) => e.type === element)?.fields : names ? fields.sections.filter((s) => names.includes(s.name)) : fields.sections;
  if (!rows) throw new Error(`There is no element "${element}"`);
  return <FieldTable rows={names?.length === 1 ? (rows[0]?.fields ?? rows) : rows} />;
}
/** A block of the library in a page, also as <Live>: <Block id="gyroscope" hide={["plots"]} /> */
export const Block = (props: ComponentProps<typeof LiveBlock>) => <div className="wide"><LiveBlock {...props} /></div>;
/** The demo of an element: <Element type="spring" /> */
export const Element = ({ type }: { type: string }) => <div className="wide"><Demo type={type} /></div>;
/** A fence with `json live`: the document runs above its code. */
export function LiveCode({ data, still, ...props }: CodeBlockProps & { still?: string }) {
  const { code } = JSON.parse(data!) as Snippet;
  return <div className="live-code"><LiveDoc doc={JSON.parse(code)} still={still} /><CodeBlock data={data} {...props} /></div>;
}

/** Components that only the docs need. Each export can be used in MDX without an import, also in place of one below. */
const own = Object.assign({}, ...Object.values(import.meta.glob<Record<string, unknown>>("../docs/components.tsx", { eager: true })));

export { FieldTable };
export const mdx = {
  a: A, h2: heading("h2"), h3: heading("h3"), table: (p: ComponentProps<"table">) => <div className="table" tabIndex={0} role="region" aria-label="Table"><table {...p} /></div>,
  CodeBlock, LiveCode, Note, Steps, Step, TabGroup, Tab, Fields, Block, Live: Block, Element, ...own,
};
