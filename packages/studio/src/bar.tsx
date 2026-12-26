/** The line above the editor: where you are, what is kept, and the way to the class. */
import "./styles/simple.css";
import { useEffect, useRef, useState } from "react";
import { useDesk, useStudio } from "./context.tsx";
import { Icon } from "./icons.tsx";
import { PaneButtons, type Panes, type Side } from "./panes.tsx";
import { titleOf } from "./model/desk.ts";
import type { OnDisk } from "./model/workspace.ts";
import { setTitle, titleWords } from "./model/simple.ts";
import { ThemeSwitch } from "./ui/theme.tsx";

/** The app on a computer has no header of a site, so these stand in the bar. */
export function Corner({ onHelp }: { onHelp: () => void }) {
  const { host, settings } = useStudio();
  return (
    <>
      <button type="button" className="st-tool" aria-label="Settings" title="Settings" onClick={settings}><Icon name="gear" /></button>
      {host.kind === "desktop" && <ThemeSwitch />}
      <button type="button" className="st-tool st-help" aria-label="Keyboard keys" title="Keyboard keys" onClick={onHelp}>?</button>
    </>
  );
}

/** The title of the block. A click makes it a field. */
function Title() {
  const { desk } = useStudio();
  const v = useDesk();
  const [text, setText] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const words = titleWords(v.doc);
  const done = (keep: boolean) => {
    const s = text?.trim();
    if (keep && s && s !== words) desk.edit(setTitle(desk.view.doc, s), "Change the title");
    setText(null);
  };
  const was = useRef(false);
  useEffect(() => {
    if (was.current && text === null && document.activeElement === document.body) button.current?.focus();
    was.current = text !== null;
  }, [text]);
  if (text !== null) {
    return <input className="st-bar-title" aria-label="Title of the block" autoFocus value={text} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} onBlur={() => done(true)}
      onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && (e.preventDefault(), e.stopPropagation(), done(e.key === "Enter"))} />;
  }
  const title = titleOf(v.doc);
  return <h1><button ref={button} type="button" className="st-bar-title" title={`${title}. Click to change the title`} disabled={!!v.slip} onClick={() => setText(words)}>{title}</button></h1>;
}

type BarProps = { panes: Panes; sides: readonly Side[]; said: string | null; file: OnDisk | null; /** A project or a conversation found no room */ full: boolean; /** Without room for the column, the projects open in a window */ onProjects?: () => void; onHelp: () => void; onShare: () => void; onSave: (as: boolean) => void; onOpen: () => void };
export function Bar({ panes, sides, said, file, full, onProjects, onHelp, onShare, onSave, onOpen }: BarProps) {
  const v = useDesk();
  const { desk, host, home, teachThis, simple, setSimple } = useStudio();
  const { origin } = v;
  const app = host.kind === "desktop";
  const state = v.saving === "failed" ? (app ? "There is no room to keep this. Save it as a file" : "The browser could not save this. Use Share to save a file")
    : full ? "There is no room for all projects and conversations. Delete some that you do not need"
    : file ? (file.text === v.text ? `Saved in ${file.name}` : "Changed since the last save")
    : v.forked && v.saving === "saved" ? "Saved as a copy, because another tab changed this block"
    : v.saving === "saved" ? (app ? "Saved in the app" : "Saved in this browser") : v.saving === "soon" ? "Saving"
    : origin.kind === "link" ? "From a link, not changed yet" : origin.kind === "block" ? "Your copy, not changed yet" : "Not changed yet";
  return (
    <div className="st-bar">
      <button type="button" className="st-swap st-bar-home" onClick={home}><svg className="st-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9.75 3.5 5.25 8l4.5 4.5" /></svg>Home</button>
      {onProjects ? <button type="button" className="st-tool" aria-label="Projects" title="Projects" onClick={onProjects}><Icon name="list" /></button> : <PaneButtons panes={panes} sides={["projects"]} />}
      <Title />
      <span className="st-pair" data-pulse={v.motion ? `${v.motion.kind}-${v.motion.n % 2}` : undefined}>
        <button type="button" className="st-tool" disabled={v.undo === null} aria-label={v.undo === null ? "Undo" : `Undo: ${v.undo}`} title={v.undo === null ? "Nothing to undo" : `Undo: ${v.undo}`} onClick={() => desk.undo()}><Icon name="undo" /></button>
        <button type="button" className="st-tool" disabled={v.redo === null} aria-label={v.redo === null ? "Redo" : `Redo: ${v.redo}`} title={v.redo === null ? "Nothing to redo" : `Redo: ${v.redo}`} onClick={() => desk.redo()}><Icon name="redo" /></button>
      </span>
      <p className="st-state" role="status" data-bad={v.saving === "failed" || full || undefined} title={file?.path ?? said ?? state}><span key={said ?? state}>{said ?? state}</span></p>
      <span className="st-bar-more">
        <Corner onHelp={onHelp} />
        <PaneButtons panes={panes} sides={sides} />
        <button type="button" className="st-swap" onClick={() => setSimple(!simple)}>{simple ? "All tools" : "Simple view"}</button>
        {host.files && (
          <>
            <button type="button" className="st-swap" onClick={onOpen}>Open</button>
            <button type="button" className="st-swap" title="Save (Ctrl S)" onClick={() => onSave(false)}>Save</button>
            <button type="button" className="st-swap" title="Save as another file (Ctrl Shift S)" onClick={() => onSave(true)}>Save as</button>
          </>
        )}
        <button type="button" className="st-button" onClick={onShare}>Share</button>
      </span>
      <button type="button" className="st-button st-main" onClick={teachThis}>Teach</button>
    </div>
  );
}
