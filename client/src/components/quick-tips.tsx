import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BarChart3, CalendarCheck, Disc3, Inbox, ListChecks, Settings2, Sparkles, UserRound, X, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import type { Me } from "@/lib/api";
import { showTips, tipPageFor, withSeen, type TipPage, type TipsState } from "@shared/tips";

type Tip = { icon: LucideIcon; title: string; text: string };

const PARENT_TIPS: Record<TipPage, Tip[]> = {
  home: [
    { icon: CalendarCheck, title: "Log good days", text: "Tap Good day on a kid's card. Missed one? Tap that day in their last week. Enough good days earn a spin on the Good wheel." },
    { icon: Inbox, title: "Answer requests", text: "Kids can send you a prize, ask for a respin, a bonus spin or a trade. These wait under Needs your OK." },
    { icon: UserRound, title: "Each kid's More menu", text: "Tap More on a kid's card for everything else: their to-dos, Bad or Big Bad spins, counts, password and more. Tap their picture to change their name or photo." },
  ],
  spin: [
    { icon: Disc3, title: "Spin the wheels", text: "Pick a kid and a wheel: Good for a reward, Bad or Big Bad when something goes wrong. Grab the arrow and flick it. What it lands on goes on that kid's to-do list." },
  ],
  todos: [
    { icon: ListChecks, title: "To-dos", text: "Prizes and chores from spins wait here. Tap Done when one is finished, or pick a kid to see just their list." },
  ],
  setup: [
    { icon: Settings2, title: "Make it yours", text: "Invite another parent, and change what's on each wheel, how many good days earn a spin, and how trades work." },
    { icon: UserRound, title: "Your account", text: "At the bottom: your password, Google sign-in, and Delete account." },
  ],
  recap: [
    { icon: BarChart3, title: "Monthly recap", text: "See how the whole family did this month, and each kid. Use the arrows to look at other months." },
  ],
};

// Kids' tips: short words, one idea each.
const KID_TIPS: Partial<Record<TipPage, Tip[]>> = {
  home: [
    { icon: CalendarCheck, title: "Earn spins", text: "Each good day fills your ring. When it's full, you get a spin!" },
    { icon: Sparkles, title: "Ask for more", text: "Did something great? Tap Ask for a bonus spin and tell your parent what you did." },
  ],
  spin: [
    { icon: Disc3, title: "Spin for a prize", text: "Grab the arrow and flick it. Your prize is locked in. Send it to your parent, or ask for a respin." },
  ],
  todos: [
    { icon: ListChecks, title: "My list", text: "Your prizes and chores are here. Your parent marks them done. You can trade prizes you haven't used for a new spin." },
  ],
  recap: [
    { icon: BarChart3, title: "My month", text: "See how your month went: your spins and the prizes you won." },
  ],
};

const NONE: TipsState = { seen: [], off: false };

/** Saves a tips change and updates the signed-in person right away. */
export function useTipsChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { page: TipPage } | { page?: TipPage; off: true } | { reset: true }) =>
      apiRequest<{ tips: TipsState }>("POST", "/api/auth/tips-seen", body),
    onMutate: (body) =>
      qc.setQueryData(["/api/auth/me"], (old: Me | null | undefined) => {
        if (!old) return old;
        const t = old.tips ?? NONE;
        const next = "reset" in body ? NONE : { ...(body.page ? withSeen(t, body.page) : t), off: "off" in body ? true : t.off };
        return { ...old, tips: next };
      }),
    onSuccess: ({ tips }) => qc.setQueryData(["/api/auth/me"], (old: Me | null | undefined) => (old ? { ...old, tips } : old)),
  });
}

/**
 * Quick tips: a small card with a few tips for the screen that just opened, the first time it opens.
 * Got it or × closes it, Turn off tips stops them all, and Show tips again in the account menu brings them back.
 * Leaving a screen without closing its card shows the card again next time.
 */
export function PageTips({ me }: { me: Me }) {
  const [location] = useLocation();
  const change = useTipsChange();
  const page = tipPageFor(location);
  const list = page ? (me.role === "child" ? KID_TIPS[page] : PARENT_TIPS[page]) : undefined;
  // Parents see tips once the setup guide is done or skipped.
  const ready = me.role === "child" || !!me.onboardedAt;
  const open = ready && !!list && showTips(me.tips ?? NONE, page);
  const [i, setI] = useState(0);
  useEffect(() => setI(0), [page]);

  useEffect(() => {
    if (!open || !page) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("[role=dialog][data-state=open]")) change.mutate({ page });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open, page]);

  if (!open || !page || !list) return null;
  const at = Math.min(i, list.length - 1);
  const tip = list[at];
  const Icon = tip.icon;
  const last = at === list.length - 1;
  return (
    <div
      role="region"
      aria-labelledby="page-tip-title"
      aria-live="polite"
      data-testid="card-page-tip"
      className="fixed inset-x-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-md rounded-2xl border border-border bg-card p-4 shadow-xl md:bottom-6"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p id="page-tip-title" className="font-bold">{tip.title}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">{tip.text}</p>
        </div>
        <button
          type="button"
          aria-label="Close tips"
          className="-mr-2 -mt-2 flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
          onClick={() => change.mutate({ page })}
          data-testid="button-tip-close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <button type="button" className="-ml-2 h-9 rounded-full px-2 text-sm font-semibold text-muted-foreground underline" onClick={() => change.mutate({ page, off: true })} data-testid="button-tips-off">
          Turn off tips
        </button>
        {list.length > 1 && <span className="ml-auto text-xs text-muted-foreground">Tip {at + 1} of {list.length}</span>}
        <Button size="sm" className={list.length > 1 ? "" : "ml-auto"} onClick={() => (last ? change.mutate({ page }) : setI(at + 1))} data-testid="button-tip-next">
          {last ? "Got it" : "Next"}
        </Button>
      </div>
    </div>
  );
}
