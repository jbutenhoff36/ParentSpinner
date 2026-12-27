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
    const focused = () => show(300);
    // The page gets shorter as the keyboard slides up, sometimes in many small steps, so this waits for the last one.
    // Getting taller again is the keyboard or the address bar going away, and needs nothing.
    let height = window.visualViewport?.height ?? window.innerHeight;
    const resized = () => {
      const now = window.visualViewport?.height ?? window.innerHeight;
      if (now < height) show(100);
      height = now;
    };
    document.addEventListener("focusin", focused);
    window.addEventListener("resize", resized);
    window.visualViewport?.addEventListener("resize", resized);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("focusin", focused);
      window.removeEventListener("resize", resized);
      window.visualViewport?.removeEventListener("resize", resized);
    };
  }, []);
}
