import { useEffect, useRef, useState, type ReactNode } from "react";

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
