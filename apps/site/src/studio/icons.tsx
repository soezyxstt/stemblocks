/** Line icons on a grid of 16, drawn with one stroke. */
const PATHS = {
  plus: "M8 3v10M3 8h10",
  minus: "M3 8h10",
  undo: "M6 3 2.75 6.25 6 9.5M3 6.25h6.25a3.5 3.5 0 0 1 0 7H7",
  redo: "m10 3 3.25 3.25L10 9.5M13 6.25H6.75a3.5 3.5 0 0 0 0 7H9",
  copy: "M5.75 5.75h7.5v7.5h-7.5zM10.25 5.5V2.75h-7.5v7.5H5.5",
  bin: "M2.75 4.25h10.5M6 4V2.5h4V4M4 4.5l.75 9h6.5l.75-9M6.75 7v4M9.25 7v4",
  up: "m4 9.75 4-4 4 4",
  down: "m4 6.25 4 4 4-4",
  right: "m6.25 4 4 4-4 4",
  pen: "m3 13 .75-3L10.5 3.25l2.25 2.25L6 12.25 3 13Z",
  more: "M3.5 8h.01M8 8h.01M12.5 8h.01",
  out: "M9.5 3H13v3.5M13 3 7.5 8.5M11.5 9.5V13H3V4.5h3.5",
  cross: "m4 4 8 8m0-8-8 8",
  tick: "M3 8.5 6.5 12 13 4.5",
  stop: "M4.5 4.5h7v7h-7z",
  send: "M8 13V3.5M4 7.25 8 3.25l4 4",
  gear: "M2.5 5h6M11.5 5h2M2.5 11h2M7.5 11h6M10 3.25v3.5M6 9.25v3.5",
  alert: "M8 2.5 14 13H2L8 2.5ZM8 6.5v3M8 11.4v.1",
} as const;
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => (
  <svg className="st-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={name === "more" ? 2.25 : 1.5} strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[name]} /></svg>
);
