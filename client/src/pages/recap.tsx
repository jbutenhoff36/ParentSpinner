import { Link, useLocation, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ChevronLeft, ChevronRight, Gift, Brush, Flame, CalendarCheck, Check, Repeat2, Sparkles, Sun } from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import { KidAvatar } from "@/components/kid-avatar";
import { LoadingCards } from "@/components/loading-cards";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import type { Me } from "@/lib/api";
import { cn } from "@/lib/utils";

type Totals = {
  goodSpins: number; badSpins: number; bigBadSpins: number; prizesUsed: number; choresDone: number;
  trades: number; prizesTraded: number; bonusSpins: number; goodDays: number; badFreeDays: number;
};
type Recap = {
  month: string; label: string; isCurrent: boolean; daysCounted: number;
  family: Totals & { allBadFreeDays: number };
  kids: { id: number; name: string; avatar: string | null; totals: Totals; daysCounted: number; since: string | null; badWaiting: number; prizes: { text: string; count: number }[] }[];
  firstMonth: string; doneTrackedSince: string;
};

function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

const STATS: { key: keyof Totals; label: string; icon: typeof Gift; tone: string }[] = [
  { key: "goodSpins", label: "Good spins", icon: Gift, tone: "bg-reward-soft text-amber-600 dark:text-amber-300" },
  { key: "badSpins", label: "Bad spins", icon: Brush, tone: "bg-chore-soft text-sky-600 dark:text-sky-300" },
  { key: "bigBadSpins", label: "Big Bad spins", icon: Flame, tone: "bg-fight-soft text-rose-600 dark:text-rose-300" },
  { key: "goodDays", label: "Good days", icon: CalendarCheck, tone: "bg-success-soft text-success" },
  { key: "prizesUsed", label: "Prizes used", icon: Check, tone: "bg-reward-soft text-amber-600 dark:text-amber-300" },
  { key: "choresDone", label: "Chores done", icon: Check, tone: "bg-chore-soft text-sky-600 dark:text-sky-300" },
  { key: "trades", label: "Trades", icon: Repeat2, tone: "bg-secondary text-secondary-foreground" },
  { key: "bonusSpins", label: "Bonus spins", icon: Sparkles, tone: "bg-secondary text-secondary-foreground" },
];

const dayName = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

function StatGrid({ totals, compact, badWaiting = 0 }: { totals: Totals; compact?: boolean; badWaiting?: number }) {
  const nothing = badWaiting > 0 ? `${badWaiting === 1 ? "A Bad spin is" : `${badWaiting} Bad spins are`} waiting to be spun.` : "Nothing yet this month.";
  // One kid among several: only what happened, in one line of small labels, instead of a wall of zeros.
  if (compact) {
    const some = STATS.filter((s) => totals[s.key] > 0);
    if (some.length === 0) return <p className="text-sm text-muted-foreground">{nothing}</p>;
    return (
      <dl className="flex flex-wrap gap-1.5">
        {some.map((s) => (
          <div key={s.key} className="flex flex-row-reverse items-center gap-1.5 rounded-full border bg-card py-1 pl-1.5 pr-3 text-sm" data-testid={`stat-${s.key}`}>
            <dt className="text-muted-foreground">{totals[s.key] === 1 ? s.label.replace(/s$/, "") : s.label}</dt>
            <dd className="flex items-center gap-1.5 font-extrabold tabular-nums">
              <span className={cn("flex h-7 w-7 items-center justify-center rounded-full", s.tone)}><s.icon className="h-4 w-4" aria-hidden="true" /></span>
              {totals[s.key]}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  const shown = STATS.filter((s) => totals[s.key] > 0);
  if (shown.length === 0) return <p className="text-sm text-muted-foreground">{nothing}</p>;
  return (
    <dl className="flex flex-wrap gap-2">
      {shown.map((s) => (
        <div key={s.key} className="relative flex min-h-16 min-w-0 grow basis-[40%] flex-col-reverse justify-end rounded-2xl md:basis-[22%] lg:basis-[40%] border bg-card py-3 pl-14 pr-2" data-testid={`stat-${s.key}`}>
          <dt className="mt-1 text-xs text-muted-foreground">
            <span className={cn("absolute left-2.5 top-3 flex h-10 w-10 items-center justify-center rounded-xl", s.tone)}>
              <s.icon className="h-5 w-5" aria-hidden="true" />
            </span>
            {totals[s.key] === 1 ? s.label.replace(/s$/, "") : s.label}
          </dt>
          <dd className={cn("text-2xl font-extrabold tabular-nums leading-none")}>{totals[s.key]}</dd>
        </div>
      ))}
    </dl>
  );
}

function PrizesHeading({ under: Tag, children }: { under: "h2" | "h3" | "h4"; children: React.ReactNode }) {
  return <Tag className="eyebrow mb-2">{children}</Tag>;
}

export default function RecapPage({ me }: { me: Me }) {
  const isParent = me.role === "parent";
  const [, setLocation] = useLocation();
  const asked = new URLSearchParams(useSearch()).get("month") || "";
  const { data: recap, isLoading, isError, refetch, isFetching } = useQuery<Recap>({ queryKey: [`/api/recap${asked ? `?month=${asked}` : ""}`] });
  const go = (month: string) => setLocation(`/recap?month=${month}`);

  if (isError && !recap) {
    return (
      <div>
        <LoadError onRetry={() => void refetch()} retrying={isFetching} />
      </div>
    );
  }

  if (isLoading || !recap) {
    return (
      <LoadingCards count={2} rows={2} className="space-y-4" />
    );
  }

  const { family, kids } = recap;
  const canBack = recap.month > recap.firstMonth;
  const days = recap.daysCounted;
  const hasSummary = days > 0 || (isParent && kids.length > 1);
  const oldMonth = recap.month < recap.doneTrackedSince.slice(0, 7);
  const kid = !isParent ? kids[0] : null;
  // Counting starts the day the first kid was added, which can be partway through the month.
  const since = kids.length > 0 && kids.every((k) => k.since) ? kids.map((k) => k.since!).sort()[0] : null;
  const short = days < 14;
  const badFree = isParent ? family.allBadFreeDays : kid?.totals.badFreeDays ?? 0;

  return (
    <div>
      <PageHeader
        eyebrow={recap.isCurrent ? "Monthly recap · so far" : "Monthly recap"}
        title={recap.label}
        action={
          <div className="flex items-center gap-1">
            <Button variant="outline" size="icon" aria-label="Previous month" disabled={!canBack} onClick={() => go(shiftMonth(recap.month, -1))} data-testid="button-recap-prev">
              <ChevronLeft />
            </Button>
            <Button variant="outline" size="icon" aria-label="Next month" disabled={recap.isCurrent} onClick={() => go(shiftMonth(recap.month, 1))} data-testid="button-recap-next">
              <ChevronRight />
            </Button>
          </div>
        }
      >
      </PageHeader>

      {kids.length === 0 ? (
        <div className="surface p-8 text-center text-muted-foreground">
          {isParent ? <>Add a kid on <Link href="/" className="font-semibold text-primary">Home</Link> and their month shows up here.</> : "Your profile isn't linked yet."}
        </div>
      ) : (
        <div className={cn("grid grid-cols-1 items-start gap-6", hasSummary && "lg:grid-cols-2")}>
          {hasSummary && <div className="min-w-0 space-y-6">
          {days > 0 && <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-700 via-teal-700 to-sky-700 p-5 text-white shadow-xl shadow-emerald-500/20" data-testid="recap-hero">
            <Sun className="absolute -right-6 -top-6 h-36 w-36 text-white/10" aria-hidden="true" />
            <p className="relative text-sm font-semibold ">{isParent && kids.length > 1 ? "Days nobody got a Bad spin" : "Days with no Bad spins"}</p>
            <p className="relative mt-1 text-5xl font-extrabold tabular-nums" data-testid="text-bad-free-days">
              {badFree}<span className="text-2xl font-bold"> of {days} {days === 1 ? "day" : "days"}</span>
            </p>
            {since && <p className="relative text-sm">Counting since {format(new Date(`${since}T12:00`), "MMM d")}</p>}
            <p className="relative mt-2">
              {badFree === days ? (recap.isCurrent ? (short ? "Perfect so far. Amazing! 🎉" : "A perfect month so far. Amazing! 🎉") : "A perfect month. Amazing! 🎉") : badFree >= days * 0.75 ? (short ? "Great start. Keep it going!" : "Great month. Keep it going!") : recap.isCurrent ? "Every good day counts. Keep going!" : "Every good day counts. A new month is a fresh start."}
            </p>
          </section>}

          {isParent && kids.length > 1 && (
            <section aria-labelledby="family-heading">
              <h2 id="family-heading" className="mb-3 text-lg font-bold">Whole family</h2>
              <StatGrid totals={family} />
              {family.trades > 0 && (
                <p className="mt-2 text-sm text-muted-foreground">{family.prizesTraded} prizes traded in for {family.trades} new spin{family.trades === 1 ? "" : "s"}.</p>
              )}
            </section>
          )}
          </div>}

          <section aria-label={isParent ? undefined : "My month"} aria-labelledby={isParent ? "kids-recap-heading" : undefined} className="space-y-4">
            {isParent && <h2 id="kids-recap-heading" className="text-lg font-bold">{kids.length > 1 ? "Each kid" : kids[0].name}</h2>}
            {kids.map((k) => (
              <article key={k.id} className="surface p-4 md:p-5" data-testid={`recap-kid-${k.id}`}>
                {(isParent && kids.length > 1) && (
                  <div className="mb-3 flex items-center gap-3">
                    <KidAvatar name={k.name} avatar={k.avatar} className="h-11 w-11" />
                    <div className="min-w-0 flex-1">
                      <h3 className="font-bold">{k.name}</h3>
                      <p className="text-sm text-muted-foreground">{k.totals.badFreeDays} of {k.daysCounted} day{k.daysCounted === 1 ? "" : "s"} with no Bad spins{k.since && k.daysCounted < days ? `, since ${dayName(k.since)}` : ""}</p>
                    </div>
                  </div>
                )}
                <StatGrid totals={k.totals} compact={isParent && kids.length > 1} badWaiting={k.badWaiting} />
                {k.totals.trades > 0 && (isParent ? kids.length === 1 : true) && (
                  <p className="mt-2 text-sm text-muted-foreground">{k.totals.prizesTraded} prizes traded in for {k.totals.trades} new spin{k.totals.trades === 1 ? "" : "s"}.</p>
                )}
                {(k.prizes.length > 0 || kids.length === 1) && <div className="mt-4">
                  {isParent ? <PrizesHeading under={kids.length > 1 ? "h4" : "h3"}>Prizes won</PrizesHeading> : <PrizesHeading under="h2">Prizes I won</PrizesHeading>}
                  {k.prizes.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No Good spins this month{recap.isCurrent ? " yet" : ""}.</p>
                  ) : (
                    <ul className="flex flex-wrap gap-2">
                      {k.prizes.map((p) => (
                        <li key={p.text} className="rounded-full bg-reward-soft px-3 py-1 text-sm font-semibold text-amber-800 dark:text-amber-200">
                          {p.text}{p.count > 1 && <span className="ml-1">×{p.count}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>}
              </article>
            ))}
          </section>

          {oldMonth && (
            <p className="text-balance text-center text-xs text-muted-foreground lg:col-span-full">
              KidSpin started counting prizes used and chores done on {new Date(`${recap.doneTrackedSince}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
