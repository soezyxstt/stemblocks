/**
 * A link to a place on the same page glides there. It goes through the router: the address of a plain "#" link has no
 * key there, so the router would take the page back to where it was before. Smooth scrolling is on only for this one
 * journey, because another page has to open at its top at once.
 */
export function glide(go: (hash: string) => void): () => void {
  const root = document.documentElement;
  let wait = 0;
  const stop = () => {
    clearTimeout(wait);
    root.style.scrollBehavior = "";
    removeEventListener("scrollend", stop);
  };
  const click = (e: MouseEvent) => {
    stop();
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !(e.target instanceof Element)) return;
    const a = e.target.closest<HTMLAnchorElement>("a[href*='#']:not(.skip)");
    if (!a || !a.hash || a.target || a.origin !== location.origin || a.pathname !== location.pathname) return;
    const to = document.getElementById(decodeURIComponent(a.hash.slice(1)));
    if (!to) return;
    e.preventDefault();
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      root.style.scrollBehavior = "smooth";
      addEventListener("scrollend", stop);
      // Older Safari has no scrollend, and a link to the present place does not scroll
      wait = window.setTimeout(stop, 1500);
    }
    go(a.hash);
    // The next Tab goes on from there, as after a plain link
    if (!to.hasAttribute("tabindex")) to.tabIndex = -1;
    to.focus({ preventScroll: true });
  };
  document.addEventListener("click", click, true);
  return () => (stop(), document.removeEventListener("click", click, true));
}
