import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { Tabs, TabsIndicator, TabsList, TabsTab } from "@ui-sdk/react/tabs";
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import type { Pm, Snippet } from "../../build/code.ts";
import { json } from "./json.ts";

export type { Snippet };
const plain = (lang: string, code: string): Snippet => ({ lang, code, lines: code.split("\n").map((l) => l.replace(/&/g, "&amp;").replace(/</g, "&lt;")) });
/**
 * Coloured code for a component: snippet("tsx", `...`). The build replaces the call by its result, so
 * the template must be plain, without ${}. A third argument marks lines: "{1,3-5}" or "diff".
 */
export const snippet = (lang: string, code: string, _marks?: string): Snippet => plain(lang, code);
/** One command for all package managers, written for pnpm: packages(`pnpm add x`). */
export const packages = (command: string): { pm: Pm } => ({ pm: { pnpm: plain("sh", command), npm: plain("sh", command), yarn: plain("sh", command), bun: plain("sh", command) } });

export type CodeBlockProps = {
  /** From snippet(), or a text together with `lang`. JSON as an object is written out and coloured */
  code?: Snippet | { pm: Pm } | string | object;
  lang?: string;
  /** Name of the file, above the code */
  file?: ReactNode;
  /** Breaks long lines instead of scrolling */
  wrap?: boolean;
  /** Shows this many lines first, with a button for the rest */
  lines?: number;
  /** Lines to mark, from 1. They may change while the page runs */
  lit?: readonly number[];
  /** Which line the pointer is on, from 1, or null */
  onLine?: (line: number | null) => void;
  /** Buttons beside the copy button */
  tools?: ReactNode;
  /** For fences in MDX, made by the build */
  data?: string;
  className?: string;
  style?: CSSProperties;
};
const isSnippet = (v: unknown): v is Snippet => typeof v === "object" && !!v && "lines" in v && "code" in v;

export function CodeBlock({ code, lang = "text", data, ...props }: CodeBlockProps) {
  const [given] = useState(() => (data ? (JSON.parse(data) as Snippet | { pm: Pm }) : null));
  const all = given ?? code ?? "";
  if (typeof all === "object" && "pm" in all && !isSnippet(all)) return <Managers pm={all.pm as Pm} {...props} />;
  const s = isSnippet(all) ? all : typeof all === "object" ? json(all) : lang === "json" ? json(all) : plain(lang, all);
  return <Lines s={s} {...props} />;
}

function Lines({ s, file, wrap, lines, lit, onLine, tools, tabs, className = "", style }: Omit<CodeBlockProps, "code" | "lang" | "data"> & { s: Snippet; tabs?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const fold = !!(lines && s.lines.length > lines + 4);
  const shown = fold ? s.lines.slice(0, lines) : s.lines;
  const extra = fold ? s.lines.slice(lines) : [];
  const mark = (n: number) => (s.add?.includes(n) ? "add" : s.del?.includes(n) ? "del" : lit?.includes(n) || s.hl?.includes(n) ? "hl" : undefined);
  const head = file || tabs || tools;
  const one = s.lines.length === 1 && !head;
  const line = (h: string, i: number) => (
    <span key={i} className="line" data-mark={mark(i + 1)} onPointerEnter={onLine && (() => onLine(i + 1))} dangerouslySetInnerHTML={{ __html: h + "\n" }} />
  );
  const body = (
    <>
      {head ? <figcaption>{tabs ?? <span className="file">{file}</span>}<span className="tools">{tools}<Copy text={s.code} /></span></figcaption> : <Copy text={s.code} />}
      <pre tabIndex={0} role="group" aria-label={typeof file === "string" ? file : "Code"} onPointerLeave={onLine && (() => onLine(null))}>
        <code>
          {shown.map((h, i) => line(h, i))}
          {fold && (
            <CollapsiblePanel render={<span />} className="code-extra">
              {extra.map((h, i) => line(h, i + lines!))}
            </CollapsiblePanel>
          )}
        </code>
      </pre>
      {fold && (
        <CollapsibleTrigger className="rest">
          <svg className="fold-chevron" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M6 3.5 11 8l-5 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>{open ? "Show less" : `Show all ${s.lines.length} lines`}</span>
        </CollapsibleTrigger>
      )}
    </>
  );
  if (fold) {
    return (
      <Collapsible render={<figure />} className={`code ${className}`} data-wrap={wrap || undefined} data-one={one || undefined} data-cut={!open ? "" : undefined} style={style} open={open} onOpenChange={setOpen}>
        {body}
      </Collapsible>
    );
  }
  return (
    <figure className={`code ${className}`} data-wrap={wrap || undefined} data-one={one || undefined} style={style}>
      {body}
    </figure>
  );
}

// ------------------------------------------------------------------ copy

/** Copies a text and says so, in the button and to a screen reader. */
export function Copy({ text, label = "Copy", children }: { text: string | (() => string | Promise<string>); label?: string; children?: ReactNode }) {
  const [state, set] = useState<"" | "done" | "failed">("");
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const go = async () => {
    try {
      await navigator.clipboard.writeText(typeof text === "string" ? text : await text());
      set("done");
    } catch {
      set("failed");
    }
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => set(""), 1800);
  };
  return (
    <button type="button" className="copy" data-state={state || undefined} data-words={children ? "" : undefined} aria-label={children ? undefined : label} onClick={() => void go()}>
      <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
        <g className="sheets"><rect x="5.75" y="5.75" width="7.5" height="7.5" rx="1" /><path d="M10.25 5.5V3.75a1 1 0 0 0-1-1h-5.5a1 1 0 0 0-1 1v5.5a1 1 0 0 0 1 1H5.5" /></g>
        <path className="tick" d="M3 8.5 6.5 12 13 4.5" pathLength="1" />
      </svg>
      {children && <span>{state === "done" ? "Copied" : children}</span>}
      <span className="said" role="status">{state === "done" ? "Copied" : state === "failed" ? "The browser did not allow copying. Select the text instead" : ""}</span>
    </button>
  );
}

// ------------------------------------------------------------------ package managers

const KEY = "package-manager";
const others = new Set<() => void>();
let chosen: string | null = null;
const read = () => {
  try {
    chosen ??= localStorage.getItem(KEY);
  } catch {
    // The choice then lasts as long as the page
  }
  return chosen ?? "pnpm";
};
const choose = (v: string) => {
  chosen = v;
  try {
    localStorage.setItem(KEY, v);
  } catch {
    // As above
  }
  others.forEach((f) => f());
};
/** All tabs on the page change together, and the next visit starts with the same one. */
const useManager = () => useSyncExternalStore((f) => (others.add(f), () => void others.delete(f)), read, () => "pnpm");
function Managers({ pm, ...props }: Omit<CodeBlockProps, "code" | "lang" | "data"> & { pm: Pm }) {
  const now = useManager() as keyof Pm;
  return (
    <Tabs value={now in pm ? now : "pnpm"} onValueChange={(v) => v && choose(String(v))}>
      <Lines s={pm[now] ?? pm.pnpm} {...props} tabs={(
        <TabsList aria-label="Package manager" className="tabs">
          {Object.keys(pm).map((k) => <TabsTab key={k} value={k}>{k}</TabsTab>)}
          <TabsIndicator />
        </TabsList>
      )} />
    </Tabs>
  );
}
