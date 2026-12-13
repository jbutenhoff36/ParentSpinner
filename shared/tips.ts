/**
 * Quick tips: each screen shows a few tips the first time someone opens it.
 * What they've seen is kept on the server (app_settings "tips_seen:<user>"), so it follows them to other phones.
 * It holds only which screens' tips were closed and whether tips are off: nothing about the family.
 */

export const TIP_PAGES = ["home", "spin", "todos", "setup", "recap"] as const;
export type TipPage = (typeof TIP_PAGES)[number];
export type TipsState = { seen: TipPage[]; off: boolean };

const isPage = (p: unknown): p is TipPage => typeof p === "string" && (TIP_PAGES as readonly string[]).includes(p);

/** The screen a path belongs to, or null for screens without tips (like the setup guide). */
export function tipPageFor(path: string): TipPage | null {
  const p = path.replace(/\/+$/, "") || "/";
  if (p === "/") return "home";
  const name = p.slice(1);
  return isPage(name) ? name : null;
}

/** Reads the saved value. The old "seen the tour" timestamp, or anything unreadable, counts as nothing seen yet. */
export function parseTips(value: string | null | undefined): TipsState {
  try {
    const v = JSON.parse(value || "");
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const seen = Array.isArray(v.seen) ? v.seen.filter(isPage) : [];
      return { seen: Array.from(new Set(seen)) as TipPage[], off: v.off === true };
    }
  } catch {
    /* not JSON: the old timestamp */
  }
  return { seen: [], off: false };
}

export const showTips = (s: TipsState, page: TipPage | null) => !!page && !s.off && !s.seen.includes(page);
export const withSeen = (s: TipsState, page: TipPage): TipsState => (s.seen.includes(page) ? s : { ...s, seen: [...s.seen, page] });
