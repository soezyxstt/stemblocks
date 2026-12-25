const PATHS = {
  play: "M5 3.2v9.6a.6.6 0 0 0 .92.5l7.4-4.8a.6.6 0 0 0 0-1L5.92 2.7A.6.6 0 0 0 5 3.2Z",
  pause: "M4.5 2.5h2.2v11H4.5zM9.3 2.5h2.2v11H9.3z",
  restart: "M8 2.6a5.4 5.4 0 1 0 5.4 5.4h-1.6A3.8 3.8 0 1 1 8 4.2v2.1l3.6-2.9L8 .5v2.1Z",
  ask: "M8 2C4.4 2 1.6 4.3 1.6 7.2c0 1.6.9 3 2.3 4l-.5 2.6 2.9-1.5c.5.1 1.1.2 1.7.2 3.6 0 6.4-2.3 6.4-5.3S11.6 2 8 2Z",
  more: "M5.6 2.9 4.4 4.1 8.3 8l-3.9 3.9 1.2 1.2L10.7 8Z",
  prev: "M3.5 3.5h1.5v9H3.5zM12 3.7 6.3 8l5.7 4.3V3.7Z",
  next: "M11 3.5h1.5v9H11zM4 3.7 9.7 8 4 12.3V3.7Z",
  home: "M8 2 1.6 7.6l1 1.2.9-.8v5.5h3.3V9.9h2.4v3.6h3.3V8l.9.8 1-1.2L8 2Z",
  small: "M2 2.5h12a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Zm.5 1.5v8h11V4h-11ZM8 7.5h4.5V11H8V7.5Z",
  close: "m4.2 3.1 3.8 3.8 3.8-3.8 1.1 1.1L9.1 8l3.8 3.8-1.1 1.1L8 9.1l-3.8 3.8-1.1-1.1L6.9 8 3.1 4.2l1.1-1.1Z",
} as const;
export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg data-slot="stem-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d={PATHS[name]} fill="currentColor" /></svg>
);
