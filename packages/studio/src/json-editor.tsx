/** The document as text. It loads when somebody opens the panel. */
import { defaultKeymap, indentWithTab } from "@codemirror/commands";
import { json } from "@codemirror/lang-json";
import { bracketMatching, HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { Annotation, EditorState, StateEffect, StateField } from "@codemirror/state";
import { Decoration, drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, type DecorationSet } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { useEffect, useRef } from "react";
import { useDesk, useStudio } from "./context.tsx";
import { entryOf } from "./model/paths.ts";
import { pathAt, rangeOf, readJson } from "./model/json.ts";
import type { View } from "./model/desk.ts";

const Ours = Annotation.define<boolean>();
const mark = StateEffect.define<{ from: number; to: number } | null>();
/** The lines of the entry that is selected. */
const marked = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    let next = set.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(mark)) continue;
      const lines = [];
      if (e.value) for (let p = e.value.from; p <= e.value.to; ) {
        const l = tr.state.doc.lineAt(p);
        lines.push(Decoration.line({ class: "cm-picked" }).range(l.from));
        p = l.to + 1;
      }
      next = Decoration.set(lines);
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});
const colours = HighlightStyle.define([
  { tag: tags.propertyName, color: "var(--code-key)" }, { tag: tags.string, color: "var(--code-string)" }, { tag: tags.number, color: "var(--code-number)" },
  { tag: [tags.bool, tags.null], color: "var(--code-word)" }, { tag: [tags.punctuation, tags.separator, tags.brace, tags.squareBracket], color: "var(--code-soft)" },
]);

/** Only what differs is replaced, so the cursor and the place in the text stay. */
function change(old: string, next: string) {
  let a = 0;
  while (a < Math.min(old.length, next.length) && old[a] === next[a]) a++;
  let b = 0;
  while (b < Math.min(old.length, next.length) - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++;
  return { from: a, to: old.length - b, insert: next.slice(a, next.length - b) };
}
function problems(v: View): Diagnostic[] {
  const n = v.text.length;
  if (v.slip) return [{ from: Math.min(v.slip.at, Math.max(0, n - 1)), to: Math.min(v.slip.at + 1, n), severity: "error", message: v.slip.message }];
  return v.issues.map((i) => {
    const r = rangeOf(v.places, i.path);
    // A long entry is marked at its name, a short one as a whole
    const long = !r || /[\n{[]/.test(v.text.slice(r.value, r.to));
    const from = Math.min(r ? (long ? r.from : r.value) : 0, n);
    return { from, to: Math.min(r ? (long ? Math.max(from + 1, v.text.indexOf(":", from)) : r.to) : 1, n), severity: i.level === "error" ? "error" : "warning", message: `${i.message}${i.hint ? `. ${i.hint}` : ""}` };
  });
}

/** Lines far away have a guessed height until they are drawn, so the first jump can miss. The next frames set it right. */
function reach(e: EditorView, at: number, more = 3): void {
  requestAnimationFrame(() => {
    if (!e.dom.isConnected || at > e.state.doc.length) return;
    const [line, box] = [e.coordsAtPos(at), e.scrollDOM.getBoundingClientRect()];
    if (line && line.top >= box.top && line.bottom <= box.bottom) return;
    e.dispatch({ effects: EditorView.scrollIntoView(at, { y: "center" }), annotations: Ours.of(true) });
    if (more) reach(e, at, more - 1);
  });
}

export default function JsonEditor() {
  const { desk, goal } = useStudio();
  const v = useDesk();
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  /** The entry that the cursor chose. The text does not scroll to it then */
  const chosen = useRef<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const send = (e: EditorView) => (clearTimeout(timer), (timer = undefined), desk.type(e.state.doc.toString()));
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: desk.view.text,
        extensions: [
          lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), drawSelection(), bracketMatching(), highlightSelectionMatches(), lintGutter(), json(), indentUnit.of("  "), syntaxHighlighting(colours), marked, EditorView.lineWrapping,
          // Undo goes through the whole Studio, so the editor has none of its own
          keymap.of([{ key: "Mod-z", run: (e) => (timer && send(e), desk.undo(), true) }, { key: "Mod-Shift-z", run: () => (desk.redo(), true) }, { key: "Mod-y", run: () => (desk.redo(), true) }, { key: "Escape", run: (e) => (e.contentDOM.blur(), true) }]),
          keymap.of([...searchKeymap, ...defaultKeymap, indentWithTab]),
          EditorView.contentAttributes.of({ "aria-label": "JSON of the block. Press Escape to leave the editor" }),
          EditorView.updateListener.of((u) => {
            const own = u.transactions.some((t) => t.annotation(Ours));
            if (u.docChanged && !own) {
              clearTimeout(timer);
              timer = setTimeout(() => send(u.view), 220);
            }
            if (u.selectionSet && !own && u.view.hasFocus) {
              const places = u.docChanged ? readJson(u.state.doc.toString()).places : desk.view.places;
              const at = entryOf(pathAt(places, u.state.selection.main.head));
              if (at && at !== desk.view.selected && !desk.view.slip) (chosen.current = at), desk.select(at);
            }
          }),
          EditorView.domEventHandlers({ blur: (_, e) => void (timer && send(e)) }),
        ],
      }),
    });
    editor.current = view;
    return () => {
      if (timer) send(view);
      view.destroy();
      editor.current = null;
    };
  }, [desk]);
  // A change from somewhere else
  useEffect(() => {
    const e = editor.current!;
    const old = e.state.doc.toString();
    if (old !== desk.view.text) e.dispatch({ changes: change(old, desk.view.text), annotations: Ours.of(true) });
  }, [v.turn, desk]);
  useEffect(() => {
    const e = editor.current!;
    if (e.state.doc.toString() === v.text) e.dispatch(setDiagnostics(e.state, problems(v)));
  }, [v]);
  useEffect(() => {
    const e = editor.current!;
    const r = v.selected && v.selected !== "block" ? v.places.get(v.selected) : undefined;
    if (e.state.doc.toString() !== v.text) return;
    const own = chosen.current === v.selected;
    chosen.current = null;
    e.dispatch({ effects: [mark.of(r ? { from: r.from, to: r.to } : null), ...(r && !own ? [EditorView.scrollIntoView(r.from, { y: "center" })] : [])], annotations: Ours.of(true) });
    if (r && !own) reach(e, r.from);
  }, [v.selected, v.places, v.text]);
  useEffect(() => {
    const e = editor.current!;
    if (!goal?.path.startsWith("@")) return;
    const at = Math.min(+goal.path.slice(1), e.state.doc.length);
    e.focus();
    e.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }), annotations: Ours.of(true) });
    reach(e, at);
  }, [goal]);
  return <div ref={host} className="st-json" />;
}
