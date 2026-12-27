import { useEffect } from "react";

const typing = () => {
  const el = document.activeElement as HTMLElement | null;
  return el && (el.matches("input:not([type=checkbox],[type=radio],[type=file]),textarea") || el.isContentEditable) ? el : null;
};

/** Keeps the box being typed in above the phone's keyboard, however long the keyboard takes to slide up. */
export function useMobileKeyboard() {
  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (wait: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => typing()?.scrollIntoView({ block: "center", inline: "nearest" }), wait);
    };
    // A box that is already in plain view stays where it is, so a page doesn't open part way down.
    const focused = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const el = typing();
        if (!el) return;
        const box = el.getBoundingClientRect();
        const top = window.visualViewport?.offsetTop ?? 0;
        const bottom = top + (window.visualViewport?.height ?? window.innerHeight);
        if (box.top < top + 72 || box.bottom > bottom - 24) el.scrollIntoView({ block: "center", inline: "nearest" });
      }, 300);
    };
    // Tells the page the keyboard is up, so the tab bar steps aside (index.css). Turning the phone starts over.
    let tallest = window.innerHeight;
    let width = window.innerWidth;
    const mark = () => {
      const now = window.visualViewport?.height ?? window.innerHeight;
      if (window.innerWidth !== width) [width, tallest] = [window.innerWidth, now];
      tallest = Math.max(tallest, now);
      document.documentElement.toggleAttribute("data-keyboard", !!typing() && now < tallest - 140);
    };
    // The page gets shorter as the keyboard slides up, sometimes in many small steps, so this waits for the last one.
    // Getting taller again is the keyboard or the address bar going away, and needs nothing.
    let height = window.visualViewport?.height ?? window.innerHeight;
    const resized = () => {
      const now = window.visualViewport?.height ?? window.innerHeight;
      if (now < height) show(100);
      height = now;
      mark();
    };
    const left = () => setTimeout(mark, 50);
    document.addEventListener("focusin", focused);
    document.addEventListener("focusout", left);
    window.addEventListener("resize", resized);
    window.visualViewport?.addEventListener("resize", resized);
    return () => {
      clearTimeout(timer);
      document.documentElement.removeAttribute("data-keyboard");
      document.removeEventListener("focusin", focused);
      document.removeEventListener("focusout", left);
      window.removeEventListener("resize", resized);
      window.visualViewport?.removeEventListener("resize", resized);
    };
  }, []);
}
