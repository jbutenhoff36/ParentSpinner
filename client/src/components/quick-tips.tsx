import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BarChart3, CalendarCheck, Inbox, ListChecks, Settings2, Sparkles, UserRound, X, type LucideIcon } from "lucide-react";
import { WheelIcon } from "@/components/wheel-icon";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import type { Me } from "@/lib/api";
import { showTips, tipPageFor, withSeen, type TipPage, type TipsState } from "@shared/tips";

type Tip = { icon: LucideIcon; title: string; text: string };

const PARENT_TIPS: Record<TipPage, Tip[]> = {
  home: [
    { icon: CalendarCheck, title: "Log good days", text: "Tap Good day on a kid's card. Missed one? Tap that day in their last week. Enough good days earn a spin on the Good wheel." },
    { icon: Inbox, title: "Answer requests", text: "Kids can ask for a prize, another try, a bonus spin or a trade, or say a chore is done. These wait under Needs your OK." },
    { icon: UserRound, title: "More for each kid", text: "The buttons on a kid's card give spins and fix counts. Tap More for their to-dos, starting their count over, their PIN and removing them." },
  ],
  spin: [
    { icon: WheelIcon, title: "Spin the wheels", text: "Pick a kid and a wheel: Good for a reward, Bad or Big Bad when something goes wrong. Grab the arrow and flick it. What it lands on goes on that kid's to-do list." },
  ],
  todos: [
    { icon: ListChecks, title: "To-dos", text: "Prizes and chores from spins wait here. Tap Mark done when one is finished. When a kid taps I did it, you answer Done or Not yet." },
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
    { icon: WheelIcon, title: "Spin for a prize", text: "Grab the arrow and flick it. When it lands on a prize, ask your parent for it, or ask to spin again." },
  ],
  todos: [
    { icon: ListChecks, title: "My list", text: "Finished a chore? Tap I did it, and your parent checks it off. You can trade prizes you haven't used for a new spin." },
  ],
  recap: [
    { icon: BarChart3, title: "My month", text: "See how your month went: your spins and the prizes you won." },
  ],
};

const NONE: TipsState = { seen: [], off: false };

/** Whether a tip is showing on this screen, so other cards can step aside for it. */
export function useTipOpen(me: Me) {
  const [location] = useLocation();
  const page = tipPageFor(location);
  const list = page ? (me.role === "child" ? KID_TIPS[page] : PARENT_TIPS[page]) : undefined;
  // Parents see tips once the setup guide is done or skipped.
  return (me.role === "child" || !!me.onboardedAt) && !!list && showTips(me.tips ?? NONE, page);
}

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
  const open = useTipOpen(me);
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
      className="mb-4 rounded-2xl border border-primary/40 bg-secondary p-4 md:mb-6"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-card text-primary">
          <Icon className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p id="page-tip-title" className="font-bold">{tip.title}</p>
          <p className="mt-0.5 max-w-prose text-sm">{tip.text}</p>
        </div>
        <button
          type="button"
          aria-label="Close tips"
          className="-mr-2 -mt-2 flex h-10 w-10 items-center justify-center rounded-full hover:bg-card"
          onClick={() => change.mutate({ page })}
          data-testid="button-tip-close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <button type="button" className="-ml-2 h-9 rounded-full px-2 text-sm font-semibold underline" onClick={() => change.mutate({ page, off: true })} data-testid="button-tips-off">
          Turn off tips
        </button>
        {list.length > 1 && <span className="ml-auto text-xs">Tip {at + 1} of {list.length}</span>}
        <Button size="sm" className={list.length > 1 ? "" : "ml-auto"} onClick={() => (last ? change.mutate({ page }) : setI(at + 1))} data-testid="button-tip-next">
          {last ? "Got it" : "Next"}
        </Button>
      </div>
    </div>
  );
}
