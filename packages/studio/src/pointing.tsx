/** A right click on a part of the block, or on marked words, puts them into the message to the assistant. */
import { createMenuController, Menu, MenuContent, MenuItem } from "@ui-sdk/react/menu";
import { useState, type ComponentProps, type MouseEvent } from "react";
import { nameOf } from "./actions.ts";
import { partMark, quote, type Mark } from "./ai/marks.ts";
import { useStudio } from "./context.tsx";
import { Icon } from "./icons.tsx";
import { get, split } from "./model/paths.ts";

/** Words that can be marked: what readers see, and the conversation */
const WORDS = ".st-stage, .st-reader, .st-lines";
const near = (n: Node | null | undefined) => (n instanceof Element ? n : n?.parentElement) ?? null;

/** The page of the editor */
export function Pointing({ on, children, ...main }: ComponentProps<"main"> & { on: boolean }) {
  const { desk, talk, stem, show, tell } = useStudio();
  const [menu] = useState(() => createMenuController());
  const [found, setFound] = useState<{ part?: Mark; words?: Mark; /** As it stands on the page */ copy?: string }>({});
  const { part, words, copy = "" } = found;
  const onContextMenu = (e: MouseEvent) => {
    const el = e.target as Element;
    // A field has the menu of the browser, with paste and spelling
    if (e.defaultPrevented || el.closest("input, textarea, [contenteditable='true'], .cm-editor, [role='menu'], dialog")) return;
    const { doc } = desk.view;
    const of = (at: Element | null): Mark | undefined => {
      const path = at?.closest<HTMLElement>("[data-path]")?.dataset.path;
      return path && get(doc, path) !== undefined ? partMark(doc, path, nameOf(doc, path)) : undefined;
    };
    const picked = getSelection();
    const start = near(picked?.anchorNode);
    const words = picked && !picked.isCollapsed && start?.closest(WORDS) && start.closest(WORDS) === near(picked.focusNode)?.closest(WORDS) && picked.containsNode(el, true) ? quote(picked.toString(), of(start)) : undefined;
    const scene = !!el.closest('[data-slot="stem-scene"]');
    const id = scene ? (e.button === 2 ? stem?.pointed : stem?.snap.selected) : null;
    const part = id && doc.nodes?.[id] ? { path: `nodes.${id}`, name: id } : of(el);
    if (!part && !words) return;
    e.preventDefault();
    setFound({ part, words, copy: picked?.toString() });
    // The key for this menu has no place of the pointer
    const r = el.getBoundingClientRect();
    void menu.open({ anchor: e.button === 2 || e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : { x: r.left + r.width / 2, y: r.top + r.height / 2 } });
  };
  const add = (m: Mark) => {
    talk.point(m);
    getSelection()?.removeAllRanges();
    show("assistant");
    setTimeout(() => document.querySelector<HTMLElement>(".st-composer [data-slot='trigger-menu-input']")?.focus(), 80);
  };
  const what = part && split(part.path)[0] === "story" ? "this step" : part?.name;
  return (
    <main {...main} onContextMenu={on ? onContextMenu : undefined}>
      {children}
      <Menu controller={menu}>
        <MenuContent className="menu st-menu" align="start" aria-label="Add to the message">
          {words && <MenuItem value="words" onSelect={() => add(words)}>Ask about the marked words<Icon name="pen" /></MenuItem>}
          {part && <MenuItem value="part" onSelect={() => add(part)}><span className="st-menu-name">Ask about {what}</span><Icon name="pen" /></MenuItem>}
          {words && <MenuItem value="copy" onSelect={() => void navigator.clipboard.writeText(copy).then(undefined, () => tell("The browser did not let me copy."))}>Copy<Icon name="copy" /></MenuItem>}
        </MenuContent>
      </Menu>
    </main>
  );
}
