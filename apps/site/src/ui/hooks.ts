import { useSyncExternalStore } from "react";

const never = () => () => {};
/** False in the first render, so that it is the same as on the server. */
export const useHydrated = () => useSyncExternalStore(never, () => true, () => false);
const calm = () => matchMedia("(prefers-reduced-motion: reduce)");
export const useCalm = () => useSyncExternalStore((f) => {
  const m = calm();
  m.addEventListener("change", f);
  return () => m.removeEventListener("change", f);
}, () => calm().matches, () => false);
