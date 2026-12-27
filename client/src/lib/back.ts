// The phone's Back button (or back swipe) closes whatever is open on top, the way people expect,
// instead of leaving the screen underneath it.
import { useEffect } from "react";

const OPEN = ["dialog", "alertdialog", "menu"].map((r) => `[role="${r}"][data-state="open"]`).join(",");

/** Closes the top pop-up or menu the same way the Escape key does. False when nothing was open. */
export function closeTop(): boolean {
  if (!document.querySelector(OPEN)) return false;
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  return true;
}

type Watcher = { onclose: (() => void) | null; destroy: () => void };

/** Put inside a pop-up or menu. In Chrome on Android, Back then closes it. */
export function BackCloses() {
  useEffect(() => {
    const Make = (window as unknown as { CloseWatcher?: new () => Watcher }).CloseWatcher;
    if (!Make) return;
    let w: Watcher | undefined;
    try {
      w = new Make();
      w.onclose = () => { w = undefined; closeTop(); };
    } catch {
      return; // the browser allows only so many at once
    }
    return () => w?.destroy();
  }, []);
  return null;
}

type Bridge = {
  isNativePlatform?: () => boolean;
  nativePromise?: (plugin: string, method: string, options?: unknown) => Promise<unknown>;
  addListener?: (plugin: string, event: string, cb: (data: { canGoBack?: boolean }) => void) => unknown;
};

/** In the Android app: close what's open, else go back a screen, else leave the app. */
export function listenForAppBack(): void {
  const cap = (window as unknown as { Capacitor?: Bridge }).Capacitor;
  if (!cap?.isNativePlatform?.() || !cap.addListener || !cap.nativePromise) return;
  cap.addListener("App", "backButton", ({ canGoBack } = {}) => {
    if (closeTop()) return;
    if (canGoBack && window.location.pathname !== "/") window.history.back();
    else void cap.nativePromise!("App", "minimizeApp").catch(() => {});
  });
}
