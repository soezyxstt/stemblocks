"use client";
import { inLocale, register, Stem, StemError, stemById, stems, onStems, plainMaths, rawPick, type Issue, type AnyDoc, type Snap, type StemDoc, type Text } from "@stemblocks/core";
import { moment } from "@stemblocks/core/agent";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

/** Everything an assistant needs to answer a question about this very moment. */
export type Ask = { stem: Stem; /** A link back to this moment */ cite: string; /** The moment in words and numbers */ context: string; selected: string | null };

/** Words of the interface. Replace them to translate it. */
export const strings = {
  play: "Play", pause: "Pause", time: "Time", restart: "Start again", speed: "Speed", view: "View", flat: "2D", iso: "2.5D", deep: "3D", from: "Look from", front: "Front", top: "Top", side: "Side", home: "Back to the first view", small: "Small picture", smallHow: "Small picture. It looks from: {view}. Press to change places with the large one", apart: "Take apart", together: "Put back together",
  predict: "What do you expect?", skip: "Show me without choosing", right: "Right.", wrong: "Not this one.", chosen: "Your choice",
  check: "Check", again: "Try again", drawHere: "Draw here", drawHow: "Draw to the right edge with a finger or the mouse. With the keyboard, move the five points.", drawKeys: "The up and down keys move this point. The left and right keys go to the next one.", point: "Point", yours: "Your line goes from {from} to {to}.",
  mark: "Your mark", markHow: "Drag the mark in the picture, or move it with the arrow keys.", markAt: "{x}% from the left, {y}% from the top",
  more: "Show", less: "Hide", values: "values", plots: "plots", equations: "equations", legend: "Legend", controls: "Controls", trials: "Trials", units: "Units", unitOf: "Show {unit} as", move: "Move with the arrow keys or by dragging",
  walk: "Explain step by step", next: "Next", back: "Back", close: "Close", of: "of", reset: "Reset", pin: "Pin", unpin: "Unpin", pinned: "Pinned", runs: "Other runs, pale", pinHint: "Compare this setting live with another", unpinHint: "Stop comparing", compare: "Move a control to compare.", crowded: "Shown in the charts and values only.", difference: "Difference from the pinned setting:",
  saveTrial: "Save trial", clearTrials: "Clear all", removeTrial: "Remove trial", goToTrial: "Return to trial", trialsSame: "Same in all", trialsEmpty: "Save a setting and its values as a row. Press any row to return to it.", trialsFull: "All 12 trials are saved. Remove one or clear all to save another.", trialsAtStart: "Values are those at the start. Play or move the time bar to record a later moment.",
  ask: "Ask about this moment", askPart: "Ask about this part", drag: "Drag to change", cut: "Cut", cutOpen: "{x}% open", lens: "Zoom lens",
  measure: "Measure", ruler: "Ruler", protractor: "Protractor", rulerStart: "Ruler start", rulerEnd: "Ruler end", protractorVertex: "Protractor vertex", protractorArmA: "First arm", protractorArmB: "Second arm", planeXY: "xy plane", planeXZ: "xz plane", planeYZ: "yz plane", snappedTo: "snapped to {part}",
  arrow: "Arrow", limit: "limit", arrowRight: "right", arrowLeft: "left", arrowUp: "up", arrowDown: "down", arrowNear: "towards you", arrowAway: "away from you", and: "and", above: "above level", below: "below level", long: "length",
  counting: "being calculated", countingAll: "The grains are still being calculated. Their numbers follow in a moment.",
  settings: "Settings", broken: "This block has an error",
  moments: "Moments", prevMoment: "Previous moment", nextMoment: "Next moment", slow: "Slow", showNumbers: "Show numbers",
  full: "Full screen", unfull: "Leave full screen", float: "Keep the picture in sight", floatBack: "Put the picture back", floatAway: "The picture is in a corner of the window. The settings here still drive it.",
  floatAt: "The picture is at the {corner} of the window.", topLeft: "top left", topRight: "top right", bottomLeft: "bottom left", bottomRight: "bottom right",
  floatMove: "Move the picture to another corner, by dragging or with the arrow keys", floatSize: "Size of the picture", floatWide: "{w} pixels wide",
  keys: "Space plays or pauses. The arrow keys step through time. Square brackets step between moments. Shift with an arrow key turns the scene. P pins this setting, to compare it with others.",
};
export type Strings = typeof strings;

type Context = { stem: Stem; onAsk?: (a: Ask) => void; tex?: (src: string) => string; words: Strings };
const StemContext = createContext<Context | null>(null);

export type StemRootProps = {
  /** The document, or what you import from its JSON file */
  doc: AnyDoc;
  /** A block that already runs, to go on with its time, camera and settings. Without it the document makes a new one. Read once, at the first render */
  stem?: Stem;
  locale?: string;
  strings?: Partial<Strings>;
  /** Shows the ask buttons. Send `context` to your assistant with the question */
  onAsk?: (a: Ask) => void;
  /** Runs after an edit, by an agent or through `patch`, so the document can be saved */
  onDocChange?: (doc: StemDoc) => void;
  /** Turns TeX into HTML, in place of the built-in MathML */
  renderTex?: (src: string) => string;
  /** Shown when the document cannot run */
  fallback?: (issues: Issue[]) => ReactNode;
  children?: ReactNode;
};

/** Makes a block out of a document and gives it to the parts inside. A new document morphs into place. */
export function StemRoot({ doc: any, stem: running, locale = "en", strings: own, onAsk, onDocChange, renderTex, fallback, children }: StemRootProps) {
  const doc = any as StemDoc;
  const [made] = useState(() => {
    if (running) return { stem: running, issues: [] as Issue[] };
    try {
      return { stem: new Stem(doc, { locale, lazy: true }), issues: [] as Issue[] };
    } catch (e) {
      if (!(e instanceof StemError)) throw e;
      return { stem: null, issues: e.issues };
    }
  });
  const { stem } = made;
  // One that ran before may still have an older document
  const given = useRef(stem?.block.doc ?? doc);
  const save = useRef(onDocChange);
  save.current = onDocChange;
  useEffect(() => {
    if (!stem || given.current === doc) return;
    given.current = doc;
    if (JSON.stringify(doc) !== JSON.stringify(stem.block.doc)) stem.replace(doc);
  }, [stem, doc]);
  useEffect(() => {
    if (!stem) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const set = () => void (stem.calm = calm.matches);
    set();
    calm.addEventListener("change", set);
    let version = stem.snap.version;
    const off = stem.subscribe(() => {
      if (stem.snap.version === version) return;
      version = stem.snap.version;
      if (stem.block.doc !== given.current) save.current?.(stem.block.doc);
    });
    const gone = register(stem);
    return () => {
      gone();
      off();
      calm.removeEventListener("change", set);
    };
  }, [stem]);
  useEffect(() => {
    if (stem && stem.locale !== locale) {
      stem.locale = locale;
      stem.touch();
    }
  }, [stem, locale]);
  const words = useMemo(() => ({ ...strings, ...own }), [own]);
  const context = useMemo(() => stem && { stem, onAsk, tex: renderTex, words }, [stem, onAsk, renderTex, words]);
  if (!context) return fallback ? fallback(made.issues) : <StemIssues title={words.broken} issues={made.issues} />;
  return <StemContext value={context}>{children}</StemContext>;
}

export function StemIssues({ title, issues }: { title: string; issues: readonly Issue[] }) {
  return (
    <div data-slot="stem-issues" role="alert">
      <p>{title}</p>
      <ul>
        {issues.map((i, k) => (
          <li key={k}>
            <code>{i.path || "document"}</code> {i.message}. {i.hint}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function useBlock(): Context {
  const c = use(StemContext);
  if (!c) throw new Error("Put this part inside <StemRoot> or <StemBlock>");
  return c;
}
/** The block around this component, or the one with this id anywhere on the page. */
export function useStem(id: string): Stem | undefined;
export function useStem(): Stem;
export function useStem(id?: string): Stem | undefined {
  const near = use(StemContext)?.stem;
  const all = useSyncExternalStore(onStems, stems, () => stems());
  if (id === undefined) {
    if (!near) throw new Error("There is no block around this. Give useStem the id of one");
    return near;
  }
  return near?.id === id ? near : (all.find((s) => s.id === id) ?? stemById(id));
}
/**
 * What changes at a click: settings, view, story, selection. Not the time. Give `pick` to render
 * only when that part changes; it returns something the snapshot holds, or a plain value.
 */
export function useSnap(stem: Stem): Snap;
export function useSnap<T>(stem: Stem, pick: (s: Snap) => T): T;
export function useSnap<T>(stem: Stem, pick?: (s: Snap) => T): T | Snap {
  const get = () => (pick ? pick(stem.snap) : stem.snap);
  return useSyncExternalStore(stem.subscribe, get, get);
}
const never = () => () => {};
export function useMaybeSnap<T>(stem: Stem | undefined, pick: (s: Snap) => T): T | undefined {
  const get = () => stem && pick(stem.snap);
  return useSyncExternalStore(stem?.subscribe ?? never, get, get);
}
/** A number for people, or words where a slow run has not reached it yet. */
export const orWait = (stem: Stem, words: Strings, v: number, s: string): string => (Number.isNaN(v) && stem.counting ? words.counting : s);
const watched = new WeakMap<Element, (e: IntersectionObserverEntry) => void>();
let sight: IntersectionObserver | undefined;
/**
 * Tells when an element comes within half a screen of what the reader sees, and when it leaves.
 * What is on the screen comes first: the rest is told a moment later, one by one.
 */
export function near(el: Element, f: (on: boolean) => void): () => void {
  let late: ReturnType<typeof setTimeout> | undefined;
  sight ??= new IntersectionObserver((all) => all.forEach((e) => watched.get(e.target)?.(e)), { rootMargin: "50% 0px" });
  watched.set(el, ({ isIntersecting: on, boundingClientRect: r }) => {
    clearTimeout(late);
    if (on && (r.bottom < 0 || r.top > innerHeight)) late = setTimeout(() => f(true), 120);
    else f(on);
  });
  sight.observe(el);
  return () => {
    clearTimeout(late);
    watched.delete(el);
    sight!.unobserve(el);
  };
}
/**
 * Runs `f` while the block moves and the element is near the screen, straight on the element and
 * without a render. `every` keeps numbers slow enough to read, in milliseconds.
 */
export function useLive<E extends Element>(stem: Stem | undefined, f: (el: E, stem: Stem) => void, every = 0): (el: E | null) => (() => void) | undefined {
  const run = useRef(f);
  run.current = f;
  return useCallback(
    (el: E | null) => {
      if (!el || !stem) return undefined;
      let last = -Infinity;
      let late: ReturnType<typeof setTimeout> | undefined;
      const go = () => {
        last = performance.now();
        late = undefined;
        run.current(el, stem);
      };
      let off: (() => void) | undefined;
      const live = (on: boolean) => {
        if (on === !!off) return;
        if (on) {
          off = stem.onFrame(() => {
            const wait = last + every - performance.now();
            if (wait <= 0) go();
            else late ??= setTimeout(go, wait);
          });
          stem.sim.at(stem.t);
          go();
        } else {
          off!();
          off = undefined;
          clearTimeout(late);
          late = undefined;
        }
      };
      // A block that runs already has its values, so they are here from the first moment
      if (stem.started) live(true);
      const gone = near(el, live);
      return () => {
        gone();
        live(false);
      };
    },
    [stem, every],
  );
}
export function askOf(stem: Stem): Ask {
  return { stem, cite: stem.cite(), context: moment(stem), selected: stem.snap.selected };
}
/** Plain words, for a name that is read aloud or stands where no maths can be drawn. `Named` draws it. */
export const said = (stem: Stem, t: Text | undefined) => plainMaths(rawPick(t, stem.locale));
export { inLocale };
