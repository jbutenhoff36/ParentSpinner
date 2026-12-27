import { formatDistanceToNowStrict } from "date-fns";
import { useQuery } from "@tanstack/react-query";
import type { ChildProfile, Configuration } from "@shared/schema";
import type { TipsState } from "@shared/tips";
import { apiRequest } from "./queryClient";

export type Me = {
  id: number;
  username: string;
  displayName: string | null;
  role: "parent" | "child";
  parentId: number | null;
  email: string | null;
  joinCode: string | null;
  hasPassword: boolean;
  googleLinked: boolean;
  /** Parents: when they finished or skipped the first-time setup guide. */
  onboardedAt?: string | null;
  /** Parents: true for the account that started the family. */
  familyStarter?: boolean;
  /** Parents: true until they agree to the current privacy notice (shared/consent.ts). */
  consentNeeded?: boolean;
  /** Parents: their email was proved with a code, so it can reset their password. */
  emailConfirmed?: boolean;
  /** Which screens' quick tips they've closed, and whether tips are off. */
  tips?: TipsState;
  /** Kinds of phone notification this person turned off (false). */
  notifyPrefs?: Record<string, boolean>;
};

/** Ways to sign in or get back in that this site has set up. */
export type Providers = { google: boolean; googleViaBrowser?: boolean; passwordReset?: boolean };

/** "fighting" is the stored name of the Big Bad wheel (kept so existing data keeps working). */
export type ConsequenceType = "good" | "bad" | "fighting";

/** What each wheel is for, in plain words, shown in setup and the first-time guide. */
export const TYPE_HELP: Record<ConsequenceType, string> = {
  good: "Rewards for good behavior. Kids spin this when they've earned it with good days.",
  bad: "Consequences for everyday misbehavior, like a chore or losing a privilege.",
  fighting: "Bigger consequences for serious stuff: fighting, lying, being mean, breaking big rules.",
};

/** Shown when a request never got through. */
export const NO_SIGNAL = "No connection. Check your internet and try again.";

/** apiRequest errors look like `403: {"message":"..."}`; pull out the message. */
export function errorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (!(error instanceof Error)) return fallback;
  // What fetch throws when the request never got through.
  if (error instanceof TypeError) return NO_SIGNAL;
  const match = error.message.match(/^\d+: (.*)$/s);
  if (match) {
    try {
      return JSON.parse(match[1]).message || fallback;
    } catch {
      return match[1] || fallback;
    }
  }
  return error.message || fallback;
}

/** The logged-in user, or null when logged out. */
export function useMe() {
  return useQuery<Me | null>({
    queryKey: ["/api/auth/me"],
    queryFn: async () => {
      try {
        return await apiRequest<Me>("GET", "/api/auth/me");
      } catch (e) {
        if (e instanceof Error && e.message.startsWith("401")) return null;
        throw e;
      }
    },
  });
}

export function useChildren(enabled = true) {
  return useQuery<ChildProfile[]>({ queryKey: ["/api/children"], enabled });
}

export function useConfig(enabled = true) {
  const q = useQuery<Configuration>({ queryKey: ["/api/config"], enabled });
  return { ...q, goodDaysRequired: q.data?.goodDaysRequired || 7, tradeSpinsRequired: q.data?.tradeSpinsRequired || 3 };
}

export function firstName(me: Me | null | undefined) {
  return (me?.displayName || me?.username || "").split(" ")[0];
}

/** Today's date as YYYY-MM-DD in the browser's time zone. */
export function dayKey(d = new Date()) {
  return d.toLocaleDateString("en-CA");
}

export const TYPE_META: Record<ConsequenceType, { label: string; long: string; tone: string; soft: string; text: string }> = {
  good: { label: "Good", long: "Good wheel", tone: "bg-reward", soft: "bg-reward-soft", text: "text-amber-700 dark:text-amber-300" },
  bad: { label: "Bad", long: "Bad wheel", tone: "bg-chore", soft: "bg-chore-soft", text: "text-sky-700 dark:text-sky-300" },
  fighting: { label: "Big Bad", long: "Big Bad wheel", tone: "bg-fight", soft: "bg-fight-soft", text: "text-rose-700 dark:text-rose-300" },
};

/** "just now", "5 min ago", "2 hours ago", "3 days ago". */
export function ago(date: string | Date) {
  const at = new Date(date);
  return Date.now() - at.getTime() < 60_000 ? "just now" : formatDistanceToNowStrict(at, { addSuffix: true }).replace(/minutes?/, "min");
}
