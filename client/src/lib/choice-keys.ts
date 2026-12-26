import type { KeyboardEvent } from "react";

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * Arrow, Home and End keys for a row of choices (role="radiogroup" or "tablist"):
 * moves to the next choice and picks it, the way built-in radio buttons and tabs work.
 */
export function choiceKeys(e: KeyboardEvent<HTMLElement>) {
  if (!(e.key in STEP) && e.key !== "Home" && e.key !== "End") return;
  const all = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=radio]:not(:disabled), [role=tab]:not(:disabled)"));
  const at = all.indexOf(document.activeElement as HTMLButtonElement);
  if (at < 0) return;
  e.preventDefault();
  const next = e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : (at + STEP[e.key] + all.length) % all.length;
  all[next].focus();
  all[next].click();
}

/** One Tab stop per group: the picked choice, or the first one when nothing is picked yet. */
export function choiceTab(picked: boolean, index: number, anyPicked: boolean) {
  return picked || (!anyPicked && index === 0) ? 0 : -1;
}
