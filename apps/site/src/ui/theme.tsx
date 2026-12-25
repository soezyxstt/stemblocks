import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

export type Choice = "light" | "dark" | "system";
/** When a picture is the dark one */
export const DARK: Record<Choice, string> = { system: "(prefers-color-scheme: dark)", dark: "all", light: "not all" };
/**
 * Runs in the head, before anything is painted, so the page never flashes in the wrong theme. A reader who has chosen one
 * gets its pictures too, while the page still arrives.
 */
export const FIRST_PAINT = `(function(d){var c;try{c=localStorage.getItem("theme")}catch(e){}if(c!=="light"&&c!=="dark")c="";d.dataset.choice=c||"system";d.dataset.theme=c||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");if(c)new MutationObserver(function(_,o){if("ready"in d.dataset)return o.disconnect();document.querySelectorAll(".still source").forEach(function(s){s.media=c==="dark"?"all":"not all"})}).observe(d,{childList:true,subtree:true})})(document.documentElement)`;

const listeners = new Set<() => void>();
const dark = () => matchMedia("(prefers-color-scheme: dark)");
const choice = (): Choice => (document.documentElement.dataset.choice as Choice) ?? "system";
const apply = (c: Choice) => {
  const d = document.documentElement;
  d.dataset.choice = c;
  d.dataset.swap = "";
  d.dataset.theme = c === "system" ? (dark().matches ? "dark" : "light") : c;
  // Reading a size settles the new colours while no transition may start
  void d.offsetHeight;
  delete d.dataset.swap;
  listeners.forEach((f) => f());
};
const listen = (f: () => void) => {
  const media = dark();
  const follow = () => choice() === "system" && apply("system");
  const sync = (e: StorageEvent) => {
    if (e.key !== "theme" && e.key !== null) return;
    cancelWave();
    const v = e.newValue;
    apply(v === "light" || v === "dark" ? v : "system");
  };
  listeners.add(f);
  media.addEventListener("change", follow);
  addEventListener("storage", sync);
  return () => {
    listeners.delete(f);
    media.removeEventListener("change", follow);
    removeEventListener("storage", sync);
  };
};
/** What the reader has chosen. "system" while the page is made on the server. */
export const useChoice = (): Choice => useSyncExternalStore(listen, choice, () => "system");
/** "light" or "dark" as it is on the screen now. "light" while the page is made on the server. */
export const useTheme = (): "light" | "dark" => useSyncExternalStore(listen, () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light"), () => "light");

/** The edge of the new theme is the sine wave of the logo. It crosses the page from top to bottom. */
function wave(at: number): string {
  const n = 48;
  const edge = Array.from({ length: n + 1 }, (_, i) => `${((100 * i) / n).toFixed(2)}% ${(at + 5 * Math.sin((i / n) * Math.PI * 2)).toFixed(2)}%`);
  return `polygon(0% -10%, ${edge.join(", ")}, 100% -10%)`;
}

let active: ViewTransition | null = null;
let turn = 0;
let pending: Choice | null = null;

function cancelWave() {
  ++turn;
  pending = null;
  active?.skipTransition();
  active = null;
  delete document.documentElement.dataset.turning;
}

export function setTheme(c: Choice) {
  try {
    if (c === "system") localStorage.removeItem("theme");
    else localStorage.setItem("theme", c);
  } catch {
    // Without storage the choice lasts as long as the page
  }
  const d = document.documentElement;
  const next = c === "system" ? (dark().matches ? "dark" : "light") : c;
  if (active || next === d.dataset.theme || !document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    cancelWave();
    return apply(c);
  }
  pending = next;
  const id = ++turn;
  d.dataset.turning = "";
  const t = document.startViewTransition(() => {
    if (turn !== id) return;
    pending = null;
    flushSync(() => apply(c));
  });
  active = t;
  t.ready.then(() => {
    if (turn !== id) return;
    d.animate({ clipPath: [wave(-7), wave(107)] }, { duration: 620, easing: "cubic-bezier(0.6, 0, 0.25, 1)", pseudoElement: "::view-transition-new(root)" });
  }).catch(() => {});
  t.finished.catch(() => {}).finally(() => {
    if (turn !== id) return;
    active = null;
    delete d.dataset.turning;
  });
}

export function ThemeSwitch() {
  const theme = useTheme();
  return (
    <Switch
      className="theme-switch"
      aria-label="Dark theme"
      checked={theme === "dark"}
      onCheckedChange={() => setTheme((pending ?? theme) === "dark" ? "light" : "dark")}
    >
      <span className="theme-track" aria-hidden="true">
        <SwitchThumb className="theme-thumb" />
        <span className="theme-icon theme-sun">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
            <circle cx="8" cy="8" r="3" />
            <path d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.58 3.58l1.06 1.06M11.36 11.36l1.06 1.06M12.42 3.58l-1.06 1.06M4.64 11.36l-1.06 1.06" />
          </svg>
        </span>
        <span className="theme-icon theme-moon">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12.75 9.85A5.25 5.25 0 0 1 6.15 3.25a5.25 5.25 0 1 0 6.6 6.6Z" />
          </svg>
        </span>
      </span>
    </Switch>
  );
}
