import { navigate } from "wouter/use-browser-location";

/**
 * Opens a link from a notification inside the app (no page reload).
 * Links can end in #section, e.g. "/#needs-ok", to scroll to that part of the page.
 */
export function openAppLink(url: string | undefined | null) {
  if (!url) return;
  let target: URL;
  try {
    target = new URL(url, window.location.origin);
  } catch {
    return;
  }
  if (target.origin !== window.location.origin) return;
  const path = target.pathname + target.search;
  if (path !== window.location.pathname + window.location.search) navigate(path);
  if (target.hash) scrollToSection(target.hash.slice(1));
  else window.scrollTo({ top: 0, behavior: "smooth" });
}

/** Scrolls to an element by id, waiting a little for it to appear while data loads. */
export function scrollToSection(id: string, flash = true) {
  if (!id) return;
  let tries = 0;
  const attempt = () => {
    const el = document.getElementById(id);
    if (el) {
      // Anything folded away around it opens first, so there is something to scroll to.
      el.dispatchEvent(new CustomEvent("open-section", { bubbles: true }));
      requestAnimationFrame(() => requestAnimationFrame(() => el.scrollIntoView({ behavior: "smooth", block: "start" })));
      if (!flash) {
        el.focus({ preventScroll: true });
        return;
      }
      el.classList.add("flash-target");
      setTimeout(() => el.classList.remove("flash-target"), 1600);
      return;
    }
    if (++tries < 30) setTimeout(attempt, 100);
  };
  setTimeout(attempt, 50);
}
