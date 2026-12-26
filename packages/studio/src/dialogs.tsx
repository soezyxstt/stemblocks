import { dark, light, Stem } from "@stemblocks/core";
import { toSvg } from "@stemblocks/core/svg";
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Copy } from "./ui/copy.tsx";
import { Fold } from "./ui/fold.tsx";
import { SelectField } from "./ui/select.tsx";
import { useTheme } from "./ui/theme.tsx";
import { useDesk, useStudio } from "./context.tsx";
import { Icon } from "./icons.tsx";
import type { StemDoc } from "./model/core.ts";
import { MOST, newKey, type Lessons } from "./model/lesson.ts";
import { linkTo, LONG } from "./model/share.ts";
import type { Desk } from "./model/desk.ts";
import { titleWords } from "./model/simple.ts";
import { TEMPLATES } from "./model/templates.ts";

const STARTERS = [TEMPLATES[1], TEMPLATES[0], TEMPLATES[2]];
/** What a teacher gets, not how it is made */
const STARTER_SAY: Record<string, string> = { "spring-mass": "A block on a spring moves to and fro, with a chart of its position.", pendulum: "A ball swings on a rod. Students change its length and the starting angle.", circuit: "A battery, a resistor and a lamp that gets brighter or darker." };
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

export function Window({ title, open, onOpenChange, children, wide }: { title: string; open: boolean; onOpenChange: (o: boolean) => void; children: ReactNode; wide?: boolean }) {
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
export const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60_000);
  const f = new Intl.RelativeTimeFormat("en-GB", { numeric: "auto" });
  return m < 1 ? "just now" : m < 60 ? f.format(-m, "minute") : m < 1440 ? f.format(-Math.round(m / 60), "hour") : f.format(-Math.round(m / 1440), "day");
};
/** A new block: an empty one, or a small block that works already. */
export function NewBlock({ open, onOpenChange, onStart }: { open: boolean; onOpenChange: (o: boolean) => void; onStart: (id: string) => void }) {
  return (
    <Window title="New block" open={open} onOpenChange={onOpenChange} wide>
      <div className="st-open">
        <div className="st-open-head">
          <p className="st-note">Start with a small block that works, and change it. Or start with an empty scene.</p>
          <button type="button" className="st-button" onClick={() => onStart("empty")}><Icon name="plus" />Empty block</button>
        </div>
        <div className="st-starters">
          {STARTERS.map((t) => (
            <button key={t.id} type="button" className="st-starter" onClick={() => onStart(t.id)}>
              <StarterArt id={t.id} doc={t.doc} />
              <b>{t.name}</b>
              <small>{STARTER_SAY[t.id] ?? t.say}</small>
            </button>
          ))}
        </div>
      </div>
    </Window>
  );
}

/** A file from the disk, one that is dropped here, or a text. `take` gives the reason when it cannot be opened. */
export function OpenFile({ open, onOpenChange, take, choose }: { open: boolean; onOpenChange: (o: boolean) => void; take: (text: string, name: string) => string | null; /** The dialog of the computer, in place of the file field */ choose?: () => void }) {
  const [bad, setBad] = useState<string | null>(null);
  const [pasted, setPasted] = useState("");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) (setBad(null), setPasted(""));
  }, [open]);
  const put = (text: string, name: string) => {
    const why = take(text, name);
    if (why) setBad(why);
    else onOpenChange(false);
  };
  const read = async (f: File | undefined) => {
    if (!f) return;
    put(await f.text(), f.name);
  };
  return (
    <Window title="Open a file" open={open} onOpenChange={onOpenChange}>
      <div className="st-open" onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()} onDrop={(e) => (e.preventDefault(), e.stopPropagation(), void read(e.dataTransfer.files[0]))}>
        {bad && <p className="st-bad" role="alert">{bad}</p>}
        <div className="st-import-row">
          <button type="button" className="st-button st-main" onClick={() => (choose ? (onOpenChange(false), choose()) : file.current?.click())}>Choose a file</button>
          <input ref={file} type="file" accept=".json,.stemlesson,application/json" hidden onChange={(e) => (void read(e.target.files?.[0]), (e.target.value = ""))} />
          <span className="st-note">A block or a lesson that you saved, or that somebody sent you. You can also drop it here.</span>
        </div>
        <Fold summary="Paste the text of a block">
          <label className="st-paste">Text of the block<textarea rows={4} spellCheck={false} value={pasted} onChange={(e) => setPasted(e.target.value)} /></label>
          <p><button type="button" className="st-button" disabled={!pasted.trim()} onClick={() => put(pasted, "the pasted text")}>Open the block</button></p>
        </Fold>
      </div>
    </Window>
  );
}

/** Puts one model into a lesson, or into a new one. */
type Item = { title: string } & ({ block: string } | { doc: StemDoc });
export function AddToLesson({ item }: { item: () => Item | Promise<Item | null> }) {
  const { lessons, tell, openLesson } = useStudio();
  const all = useLessons(lessons);
  const [said, setSaid] = useState("");
  const [into, setInto] = useState<string | null>(null);
  const add = async (to: string) => {
    const x = await item();
    if (!x) return setSaid("This block does not work yet. Repair the mistake first, then add it");
    // A new lesson has the name of its first model until it gets a better one
    const l = to === "+" ? lessons.create(x.title) : lessons.get(to);
    if (!l) return;
    if (l.items.length >= MOST.items) return setSaid(`"${l.title}" is full. A lesson can have ${MOST.items} blocks`);
    const kept = lessons.save({ ...l, items: [...l.items, { key: newKey(), ...x }] });
    const s = kept ? `Added to "${l.title}"` : `Added to "${l.title}", but the browser has no room to keep it`;
    setSaid(s);
    setInto(l.id);
    tell(s);
  };
  return (
    <span className="st-add">
      <SelectField action value="" aria-label="Add to a lesson" placeholder="Add to a lesson" onValueChange={(to) => void add(to)}
        options={[...all.map((l) => ({ value: l.id, label: l.title, note: count(l.items.length) })), { value: "+", label: "New lesson", separate: all.length > 0 }]} />
      <span className="st-note" role="status">{said}</span>
      {into && <button type="button" className="st-button" onClick={() => openLesson(into)}>Open the lesson</button>}
    </span>
  );
}
/** The block for a lesson. With a mistake in it, the class gets the last version that works, as with Teach. Null when none has worked yet. */
export const copyOf = async (desk: Desk) => {
  await desk.rest();
  const v = desk.view;
  if (v.partial || !Object.keys(v.shown.nodes ?? {}).length) return null;
  const doc = v.state === "held" ? v.shown : v.doc;
  return { title: (titleWords(doc) || "Untitled block").slice(0, MOST.title), doc };
};
export const count = (n: number) => `${n} ${n === 1 ? "block" : "blocks"}`;
export function useLessons(lessons: Lessons) {
  const [all, set] = useState(() => lessons.all());
  useEffect(() => {
    set(lessons.all());
    return lessons.subscribe(() => set(lessons.all()));
  }, [lessons]);
  return all;
}

const react = (doc: StemDoc, text: string) => `import { StemBlock } from "@stemblocks/react";
import "@stemblocks/react/styles.css";

const doc = ${text.trim()};

export function ${(/^[a-z][\w-]*$/i.test(doc.id) ? doc.id : "block").replace(/(^|-)(\w)/g, (_, __, c: string) => c.toUpperCase())}() {
  return <StemBlock doc={doc} />;
}
`;
export function Share({ open, onOpenChange, onSaveFile }: { open: boolean; onOpenChange: (o: boolean) => void; onSaveFile: () => void }) {
  const { host, desk } = useStudio();
  const v = useDesk();
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => {
    if (!open || v.slip) return;
    let on = true;
    setLink(null);
    linkTo(v.doc, host.page()).then((l) => on && setLink(l), () => on && setLink(""));
    return () => void (on = false);
  }, [open, v.doc, v.slip, host]);
  const errors = v.issues.some((i) => i.level === "error");
  return (
    <Window title="Share" open={open} onOpenChange={onOpenChange}>
      {v.slip ? <p className="st-bad">The text of this block has a mistake in line {v.slip.line}. Undo the last change, or open all tools to repair it. Then share the block.</p> : (
        <div className="st-share">
          {errors && <p className="st-bad">This version has a mistake, so nobody can run it yet. Undo the last change, or repair it before you share it.</p>}
          <section>
            <h3>Link</h3>
            <p>Send it to students or put it in your course page. Whoever opens it gets a copy of the block as it is now. After a change, send a new link.</p>
            {link && link.length > LONG && <p>This link is very long. Some mail and chat programs cut it. The file is safer.</p>}
            <div className="st-line"><input readOnly aria-label="Link to this block" value={link ?? "Making the link"} onFocus={(e) => e.target.select()} />{link && <Copy text={link}>Copy link</Copy>}</div>
          </section>
          <section>
            <h3>File</h3>
            <p>Keep it with your teaching material, or send it to a colleague. It opens here again.</p>
            <div className="st-line"><button type="button" className="st-button" onClick={onSaveFile}>Save as a file</button></div>
          </section>
          <section>
            <h3>Lesson</h3>
            <p>A lesson shows several blocks in an order, with your notes. It gets a copy of the block as it is now.</p>
            {/* The window starts fresh each time, so what was said last time is gone */}
            {open && <AddToLesson item={() => copyOf(desk)} />}
          </section>
          <Fold summary="For websites and developers">
            <div className="st-share">
              <section>
                <h3>JSON</h3>
                <p>The document itself, for a project that uses StemBlocks.</p>
                <div className="st-line"><Copy text={v.text}>Copy JSON</Copy></div>
              </section>
              <section>
                <h3>React</h3>
                <p>A component with this block in it. It needs the package <code>@stemblocks/react</code>.</p>
                <div className="st-line"><Copy text={() => react(v.doc, v.text)}>Copy React code</Copy></div>
              </section>
            </div>
          </Fold>
        </div>
      )}
    </Window>
  );
}
/** The name of the file of a block. */
export const fileName = (doc: StemDoc) => `${typeof doc.id === "string" && /^[\w-]+$/.test(doc.id) ? doc.id : "block"}.stem.json`;
export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const KEYS: [string, string][] = [["Ctrl Z", "Undo"], ["Ctrl Shift Z", "Redo"], ["Ctrl S", "Save"], ["Ctrl B", "Hide or show the side panel"], ["Ctrl J", "Hide or show the panel at the scene"], ["Space", "Play or pause, in the scene"], ["← →", "Step through time, in the scene"], ["Shift with an arrow", "Turn the scene"], ["Escape", "Select nothing"], ["?", "This list"]];
const FILE_KEYS: [string, string][] = [["Ctrl O", "Open a file"], ["Ctrl Shift S", "Save as another file"]];
const TOOL_KEYS: [string, string][] = [["Ctrl I", "Add a part"], ["Ctrl D", "Duplicate what is selected"], ["Delete", "Delete what is selected"], ["F2", "Rename it"], ["Alt ↑  Alt ↓", "Move it up or down"], ["Alt 1 to Alt 7", "Parts, Model, Inspector, Assistant, JSON, Problems, Reader"], ["Escape", "Leave the JSON editor"]];
export function Help({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { host, view, simple } = useStudio();
  const mac = /Mac|iP(hone|ad)/.test(navigator.platform);
  const list = (keys: [string, string][]) => <dl className="st-keys">{keys.map(([k, s]) => <div key={k}><dt><kbd>{mac ? k.replaceAll("Ctrl", "⌘").replaceAll("Alt", "⌥") : k}</kbd></dt><dd>{s}</dd></div>)}</dl>;
  return (
    <Window title="Keyboard keys" open={open} onOpenChange={onOpenChange}>
      {list([...KEYS, ...(host.files ? FILE_KEYS : [])])}
      {view === "edit" && !simple && <><h3 className="st-keys-more">With all tools</h3>{list(TOOL_KEYS)}</>}
    </Window>
  );
}
