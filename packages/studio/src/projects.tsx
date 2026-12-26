/** The projects of a person: their conversations and the versions of the block. In a column beside the block, and on the first screen. */
import "./styles/projects.css";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useStudio } from "./context.tsx";
import { Icon } from "./icons.tsx";
import type { Project } from "./model/projects.ts";

export function useProjects(): Project[] {
  const { ws } = useStudio();
  return useSyncExternalStore(ws.projects.subscribe, ws.projects.all);
}
type State = "name" | "sure" | null;
type LineProps = {
  title: string; note?: ReactNode; /** It is on the screen */ on?: boolean; /** What an answer does there, in words */ mark?: "busy" | "news" | null;
  open: () => void; rename?: (s: string) => void; duplicate?: () => void; remove?: () => void; focus?: string; expanded?: boolean;
};
const MARKS = { busy: "The assistant is working", news: "The assistant has finished" };

/** One line with a menu. A new name is typed in its place, and to delete it asks once more there. */
export function Line({ title, note, on, mark, open, rename, duplicate, remove, focus, expanded }: LineProps) {
  const [state, setState] = useState<State>(null);
  const line = useRef<HTMLDivElement>(null);
  const back = (s: State = null) => {
    setState(s);
    if (!s) setTimeout(() => line.current?.querySelector<HTMLElement>("button")?.focus(), 30);
  };
  if (state === "name") return <div ref={line} className="st-pline"><Naming title={title} done={(s) => (s !== null && rename?.(s), back())} /></div>;
  if (state === "sure") return (
    <div ref={line} className="st-pline" role="group" aria-label={`Delete ${title}?`} onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), back())}>
      <button type="button" className="st-swap st-bad" autoFocus onClick={() => (setState(null), remove?.())}>Delete permanently</button><button type="button" className="st-swap" onClick={() => back()}>Keep</button>
    </div>
  );
  return (
    <div ref={line} className="st-pline" data-on={on || undefined}>
      <button type="button" className="st-pline-open" data-key={focus} title={title} aria-current={on || undefined} aria-expanded={expanded} onClick={open} onDoubleClick={() => rename && setState("name")}>
        <span>{title}</span>{note && <small>{note}</small>}
        {mark && <i data-mark={mark} title={MARKS[mark]}><span className="said">{MARKS[mark]}</span></i>}
      </button>
      {(rename || duplicate || remove) && (
        <Menu>
          <MenuTrigger className="st-tool" aria-label={`More for ${title}`}><Icon name="more" /></MenuTrigger>
          <MenuContent className="menu st-menu" align="end" sideOffset={4} aria-label={`More for ${title}`}>
            {rename && <MenuItem value="name" onSelect={() => setTimeout(() => setState("name"), 60)}>Rename</MenuItem>}
            {duplicate && <MenuItem value="copy" onSelect={duplicate}>Duplicate</MenuItem>}
            {remove && <><MenuSeparator className="st-rule" /><MenuItem value="bin" onSelect={() => setTimeout(() => setState("sure"), 60)}>Delete</MenuItem></>}
          </MenuContent>
        </Menu>
      )}
    </div>
  );
}
function Naming({ title, done }: { title: string; done: (s: string | null) => void }) {
  const [text, setText] = useState(title);
  const over = useRef(false);
  const end = (s: string | null) => {
    if (over.current) return;
    over.current = true;
    done(s === title ? null : s);
  };
  return <input aria-label="Name" autoFocus value={text} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} onBlur={() => end(text)}
    onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && (e.preventDefault(), e.stopPropagation(), end(e.key === "Enter" ? text : null))} />;
}

/** What can be done with a project, the same in both places. */
export function useProjectWays() {
  const { ws, tell, home, enter, view } = useStudio();
  return (p: Project) => ({
    rename: (s: string) => ws.rename(p.id, s),
    duplicate: () => void ws.duplicate(p.id).then((made) => {
      tell(made?.missed ? `Made a copy of ${p.title}, without ${made.missed === 1 ? "one conversation" : `${made.missed} conversations`} that could not be read` : made ? `Made a copy of ${p.title}` : "The block of this project is not here any more");
      // Who copies what they work on wants to go on with the copy
      if (made && view === "edit" && ws.view.project === p.id) void enter(made.id);
    }),
    remove: () => {
      if (view === "edit" && ws.view.project === p.id) home();
      ws.remove(p.id);
      tell(`Deleted ${p.title}`);
    },
  });
}

/** The column. `onOpen` runs when something was chosen, so that a window can close. */
export function ProjectList({ onNew, onOpen }: { onNew: () => void; onOpen?: () => void }) {
  const { ws, enter, show } = useStudio();
  const all = useProjects();
  const { project, talk, desk, busy, news } = useSyncExternalStore(ws.subscribe, () => ws.view);
  const draft = useSyncExternalStore(desk.subscribe, () => desk.view.draft);
  const asked = useSyncExternalStore(talk.subscribe, () => talk.view.items.length > 0);
  const ways = useProjectWays();
  const mark = (id: string) => (busy.has(id) ? "busy" : news.has(id) ? "news" : null);
  const markOf = (p: Project) => (p.chats.some((c) => busy.has(c.id)) ? "busy" : p.chats.some((c) => news.has(c.id)) ? "news" : null);
  const list = useRef<HTMLDivElement>(null);
  // The open project comes into sight, for example after a reload
  useEffect(() => void list.current?.querySelector('[data-open="true"]')?.scrollIntoView({ block: "nearest" }), [project]);
  const go = (id: string, o: { chat?: string | null; block?: string } = {}) => {
    void enter(id, o);
    if (o.chat) show("assistant");
    onOpen?.();
  };
  return (
    <div className="st-projects" ref={list}>
      <div className="st-head"><h2>Projects</h2><button type="button" className="st-tool" aria-label="New project" title="New project" onClick={onNew}><Icon name="plus" /></button></div>
      {!all.length && <p className="st-quiet">A project starts with your first change to a block. It keeps the block, its versions and your conversations.</p>}
      <ul>
        {all.map((p) => {
          const on = p.id === project;
          return (
            <li key={p.id} data-open={on}>
              <Line title={p.title} on={on} expanded={on} mark={on ? null : markOf(p)} open={() => !on && go(p.id)} {...ways(p)} />
              {on && (
                <div className="st-project">
                  <div className="st-project-head"><h3>Conversations</h3><button type="button" className="st-tool" aria-label="New conversation" title="New conversation" disabled={!asked} onClick={() => (ws.newChat(), show("assistant"), onOpen?.())}><Icon name="plus" /></button></div>
                  {p.chats.length ? <ul>{p.chats.toSorted((a, b) => b.at - a.at).map((c) => (
                    <li key={c.id}><Line title={c.title} on={c.id === talk.id} mark={mark(c.id)} open={() => go(p.id, { chat: c.id })} rename={(s) => ws.renameChat(p.id, c.id, s)} remove={() => ws.removeChat(p.id, c.id)} /></li>
                  ))}</ul> : <p className="st-note">Nothing was asked yet.</p>}
                  <div className="st-project-head"><h3>Versions</h3><button type="button" className="st-tool" aria-label="New version" title="Copy this version, to try something" onClick={() => ws.newVersion()}><Icon name="plus" /></button></div>
                  <ul>{p.versions.map((v) => (
                    <li key={v.id}><Line title={v.name} on={v.id === draft} open={() => (ws.version(v.id), onOpen?.())} rename={(s) => ws.renameVersion(p.id, v.id, s)} remove={p.versions.length > 1 ? () => ws.removeVersion(p.id, v.id) : undefined} /></li>
                  ))}</ul>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
