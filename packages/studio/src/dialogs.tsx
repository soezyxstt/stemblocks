import { dark, light, Stem } from "@stemblocks/core";
import { toSvg } from "@stemblocks/core/svg";
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Copy } from "./ui/copy.tsx";
import { useTheme } from "./ui/theme.tsx";
import { useDesk, useStudio } from "./context.tsx";
import { Icon } from "./icons.tsx";
import type { StemDoc } from "./model/core.ts";
import type { Draft, Drafts } from "./model/drafts.ts";
import { readJson } from "./model/json.ts";
import { isObj } from "./model/paths.ts";
import { linkTo, LONG } from "./model/share.ts";
import { EMPTY, TEMPLATES } from "./model/templates.ts";

const STARTERS = [TEMPLATES[1], TEMPLATES[0], TEMPLATES[2]];
const STARTER_T: Record<string, number> = { "spring-mass": 0.25, pendulum: 0.4, circuit: 0 };
const starterCache = new Map<string, string>();
function starterPicture(id: string, doc: StemDoc, theme: "light" | "dark"): string {
  const key = `${id} ${theme}`;
  let url = starterCache.get(key);
  if (url === undefined) {
    try {
      const s = new Stem(doc, { calm: true });
      const t = STARTER_T[id] ?? 0;
      if (t) s.seek(t);
      s.sim.at(s.t);
      const svg = toSvg(s.items(true), s.camera(), { env: s.env, width: 320, theme: theme === "dark" ? dark : light });
      url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    } catch {
      url = "";
    }
    starterCache.set(key, url);
  }
  return url;
}
function StarterArt({ id, doc }: { id: string; doc: StemDoc }) {
  const theme = useTheme();
  const [src, set] = useState(() => starterCache.get(`${id} ${theme}`) ?? "");
  useEffect(() => {
    const t = setTimeout(() => set(starterPicture(id, doc, theme)), 0);
    return () => clearTimeout(t);
  }, [id, doc, theme]);
  return <span className="st-starter-art" aria-hidden="true">{src ? <img src={src} alt="" /> : null}</span>;
}

function Window({ title, open, onOpenChange, children, wide }: { title: string; open: boolean; onOpenChange: (o: boolean) => void; children: ReactNode; wide?: boolean }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="shade" />
      <DialogContent className="st-window" data-wide={wide || undefined}>
        <header><DialogTitle>{title}</DialogTitle><DialogClose className="st-tool" aria-label="Close"><Icon name="cross" /></DialogClose></header>
        {children}
      </DialogContent>
    </Dialog>
  );
}
const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60_000);
  const f = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" });
  return m < 1 ? "just now" : m < 60 ? f.format(-m, "minute") : m < 1440 ? f.format(-Math.round(m / 60), "hour") : f.format(-Math.round(m / 1440), "day");
};
const LARGEST = 1_000_000;

export function Open({ open, onOpenChange, drafts, onDraft }: { open: boolean; onOpenChange: (o: boolean) => void; drafts: Drafts; onDraft: (d: Draft) => void }) {
  const { desk, tell, host } = useStudio();
  const theme = useTheme();
  const now = useDesk((v) => v.draft);
  const [mine, setMine] = useState<Draft[]>([]);
  const [sure, setSure] = useState<string | null>(null);
  const [bad, setBad] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [pasted, setPasted] = useState("");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    desk.flush();
    setMine(drafts.all());
    setBad(null);
    setSure(null);
    setQuery("");
    setPasted("");
  }, [open, drafts, desk]);
  const close = () => onOpenChange(false);
  const start = (doc: StemDoc, kind: "empty" | "template", name?: string) => (desk.open(doc, { kind, name }, { trust: true }), close());
  const block = async (id: string) => {
    try {
      desk.open(await host.block(id), { kind: "block", name: id }, { trust: true });
      close();
    } catch {
      setBad("This block could not be loaded. Check your connection and try again");
    }
  };
  const shownExamples = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return host.blocks;
    return host.blocks.filter((e) => {
      const hay = `${e.title} ${e.id} ${(e.topics ?? []).join(" ")}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [query, host]);
  /** A file from anywhere is data from a stranger: read, checked, and never put over saved work. */
  const take = (text: string, name: string) => {
    if (text.length > LARGEST) return setBad("This is larger than a block can be, which is 1 MB");
    const { value, slip } = readJson(text);
    if (slip) return setBad(`This is not JSON that can be read. Line ${slip.line}, column ${slip.column}: ${slip.message}`);
    if (!isObj(value) || !isObj(value.nodes)) return setBad("This is JSON, but not a StemBlocks document. A document has a \"nodes\" object");
    desk.open(value as unknown as StemDoc, { kind: "file", name });
    desk.hold();
    tell(`Opened ${name}`);
    close();
  };
  const read = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > LARGEST) return setBad("This is larger than a block can be, which is 1 MB");
    take(await f.text(), f.name);
  };
  return (
    <Window title="Open" open={open} onOpenChange={onOpenChange} wide>
      <div className="st-open" onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()} onDrop={(e) => (e.preventDefault(), void read(e.dataTransfer.files[0]))}>
        {bad && <p className="st-bad" role="alert">{bad}</p>}
        {mine.length > 0 && (
          <section className="st-open-full">
            <h3>Your drafts in this browser</h3>
            <ul className="st-drafts">
              {mine.map((d) => (
                <li key={d.id} className="st-mine">
                  <button type="button" aria-current={d.id === now || undefined} onClick={() => (onDraft(d), close())}><b>{d.title}</b><small>{d.id === now ? "Open now" : `Changed ${ago(d.at)}`}</small></button>
                  {sure === d.id ? <button type="button" className="st-swap st-bad" onClick={() => (drafts.remove(d.id), setMine(drafts.all()), setSure(null))}>Delete for good</button>
                    : <button type="button" className="st-tool" disabled={d.id === now} aria-label={`Delete ${d.title}`} title={d.id === now ? "This one is open" : "Delete"} onClick={() => setSure(d.id)}><Icon name="bin" /></button>}
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="st-open-full">
          <div className="st-open-head">
            <h3>Start from a model</h3>
            <button type="button" className="st-button" onClick={() => start(EMPTY, "empty")}><Icon name="plus" />Empty block</button>
          </div>
          <div className="st-starters">
            {STARTERS.map((t) => (
              <button key={t.id} type="button" className="st-starter" onClick={() => start(t.doc, "template", t.name)}>
                <StarterArt id={t.id} doc={t.doc} />
                <b>{t.name}</b>
                <small>{t.say}</small>
              </button>
            ))}
          </div>
        </section>
        <section className="st-open-full">
          <div className="st-open-head">
            <h3>Examples</h3>
            <input type="search" className="st-find" value={query} placeholder="Filter examples" aria-label="Filter examples" onChange={(e) => setQuery(e.target.value)} />
          </div>
          {shownExamples.length ? (
            <ul className="st-examples">
              {shownExamples.map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => void block(e.id)}>
                    <img className="st-ex-art" src={host.still(e.id, theme)} alt="" loading="lazy" decoding="async" />
                    <span><b>{e.title}</b><small>{e.id}</small></span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="st-quiet">No example matches "{query.trim()}".</p>}
        </section>
        <section className="st-open-full st-import">
          <h3>Import from a file or JSON</h3>
          <div className="st-import-row">
            <button type="button" className="st-button" onClick={() => file.current?.click()}>Choose a JSON file</button>
            <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => (void read(e.target.files?.[0]), (e.target.value = ""))} />
            <span className="st-note">Or drop a .json file anywhere in this window.</span>
          </div>
          <label className="st-paste">Paste JSON<textarea rows={3} spellCheck={false} value={pasted} onChange={(e) => setPasted(e.target.value)} /></label>
          <p><button type="button" className="st-button" disabled={!pasted.trim()} onClick={() => take(pasted, "the pasted text")}>Open pasted JSON</button></p>
        </section>
      </div>
    </Window>
  );
}

const react = (doc: StemDoc, text: string) => `import { StemBlock } from "@stemblocks/react";
import "@stemblocks/react/styles.css";

const doc = ${text.trim()};

export function ${(/^[a-z][\w-]*$/i.test(doc.id) ? doc.id : "block").replace(/(^|-)(\w)/g, (_, __, c: string) => c.toUpperCase())}() {
  return <StemBlock doc={doc} />;
}
`;
export function Share({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { host } = useStudio();
  const v = useDesk();
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => {
    if (!open || v.slip) return;
    let on = true;
    setLink(null);
    linkTo(v.doc, host.page()).then((l) => on && setLink(l), () => on && setLink(""));
    return () => void (on = false);
  }, [open, v.doc, v.slip, host]);
  const save = () => {
    const url = URL.createObjectURL(new Blob([v.text], { type: "application/json" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${/^[\w-]+$/.test(v.doc.id) ? v.doc.id : "block"}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const errors = v.issues.some((i) => i.level === "error");
  return (
    <Window title="Share and export" open={open} onOpenChange={onOpenChange}>
      {v.slip ? <p className="st-bad">The JSON has a mistake in line {v.slip.line}. Repair it first, and then share the block.</p> : (
        <div className="st-share">
          {errors && <p className="st-bad">This version has errors, so nobody can run it yet. The list of problems says what to repair.</p>}
          <section>
            <h3>Link</h3>
            <p>The link holds the whole block, so no server keeps it. Whoever opens it gets a copy. Later changes need a new link.</p>
            {link && link.length > LONG && <p>It is {Math.round(link.length / 1000)} thousand characters long. Some mail and chat programs cut such a link. The file is safer.</p>}
            <div className="st-line"><input readOnly aria-label="Link to this block" value={link ?? "Making the link"} onFocus={(e) => e.target.select()} />{link && <Copy text={link}>Copy link</Copy>}</div>
          </section>
          <section>
            <h3>JSON</h3>
            <p>The document itself. Keep it with your project, and open it here again later.</p>
            <div className="st-line"><button type="button" className="st-button" onClick={save}>Save as a file</button><Copy text={v.text}>Copy JSON</Copy></div>
          </section>
          <section>
            <h3>React</h3>
            <p>A component with this block in it. It needs the package <code>@stemblocks/react</code>.</p>
            <div className="st-line"><Copy text={() => react(v.doc, v.text)}>Copy React code</Copy></div>
          </section>
        </div>
      )}
    </Window>
  );
}

const KEYS: [string, string][] = [
  ["Ctrl Z", "Undo"], ["Ctrl Shift Z", "Do again"], ["Ctrl I", "Add a part"], ["Ctrl D", "Duplicate what is selected"], ["Delete", "Delete what is selected"], ["F2", "Rename it"], ["Alt ↑  Alt ↓", "Move it up or down"], ["Alt 1 to Alt 7", "Parts, Model, Inspector, Assistant, JSON, Problems, Reader"], ["Space", "Play or pause, in the scene"], ["← →", "Step through time, in the scene"], ["Shift with an arrow", "Turn the scene"], ["Escape", "Select nothing, or leave the JSON editor"], ["?", "This list"],
];
export function Help({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const mac = /Mac|iP(hone|ad)/.test(navigator.platform);
  return <Window title="Keys" open={open} onOpenChange={onOpenChange}><dl className="st-keys">{KEYS.map(([k, s]) => <div key={k}><dt><kbd>{mac ? k.replaceAll("Ctrl", "⌘").replaceAll("Alt", "⌥") : k}</kbd></dt><dd>{s}</dd></div>)}</dl></Window>;
}
