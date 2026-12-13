import { Link, useLocation, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Gift, Brush, Flame, CalendarCheck, Check, Repeat2, Sparkles, Sun, BarChart3 } from "lucide-react";
import { PageHeader } from "@/components/app-shell";
import { KidAvatar } from "@/components/kid-avatar";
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
  kids: { id: number; name: string; avatar: string | null; totals: Totals; prizes: { text: string; count: number }[] }[];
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

function StatGrid({ totals, compact }: { totals: Totals; compact?: boolean }) {
  return (
    <dl className={cn("grid gap-2", compact ? "grid-cols-4" : "grid-cols-2 sm:grid-cols-4")}>
      {STATS.map((s) => (
        <div key={s.key} className={cn("rounded-2xl border bg-card", compact ? "p-2.5 text-center" : "flex items-center gap-3 p-3")} data-testid={`stat-${s.key}`}>
          {!compact && (
            <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", s.tone)}>
              <s.icon className="h-5 w-5" aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <dd className={cn("font-extrabold tabular-nums leading-none", compact ? "text-xl" : "text-2xl")}>{totals[s.key]}</dd>
            <dt className={cn("mt-1 text-muted-foreground", compact ? "text-[11px] leading-tight" : "text-xs")}>{s.label}</dt>
          </div>
        </div>
      ))}
    </dl>
  );
}

export default function RecapPage({ me }: { me: Me }) {
  const isParent = me.role === "parent";
  const [, setLocation] = useLocation();
  const asked = new URLSearchParams(useSearch()).get("month") || "";
  const { data: recap, isLoading, isError, refetch, isFetching } = useQuery<Recap>({ queryKey: [`/api/recap${asked ? `?month=${asked}` : ""}`] });
  const go = (month: string) => setLocation(`/recap?month=${month}`);

  if (isError && !recap) {
    return (
      <div className="mx-auto max-w-3xl">
        <LoadError onRetry={() => void refetch()} retrying={isFetching} />
      </div>
    );
  }

  if (isLoading || !recap) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="surface h-24 animate-pulse" />
        <div className="surface h-64 animate-pulse" />
      </div>
    );
  }

  const { family, kids } = recap;
  const canBack = recap.month > recap.firstMonth;
  const days = recap.daysCounted;
  const oldMonth = recap.month < recap.doneTrackedSince.slice(0, 7);
  const kid = !isParent ? kids[0] : null;
  const badFree = isParent ? family.allBadFreeDays : kid?.totals.badFreeDays ?? 0;

  return (
    <div className="mx-auto max-w-3xl">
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
        {isParent ? "How the whole family did, and each kid." : "How your month went."}
      </PageHeader>

      {kids.length === 0 ? (
        <div className="surface p-8 text-center text-muted-foreground">
          {isParent ? <>Add a kid on <Link href="/" className="font-semibold text-primary">Home</Link> and their month shows up here.</> : "Your profile isn't linked yet."}
        </div>
      ) : (
        <div className="space-y-6">
          <section className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-emerald-500 via-teal-500 to-sky-500 p-6 text-white shadow-xl shadow-emerald-500/20" data-testid="recap-hero">
            <Sun className="absolute -right-6 -top-6 h-36 w-36 text-white/10" aria-hidden="true" />
            <p className="relative text-sm font-semibold text-white/85">{isParent && kids.length > 1 ? "Days nobody got a Bad spin" : "Days with no Bad spins"}</p>
            <p className="relative mt-1 text-5xl font-extrabold tabular-nums" data-testid="text-bad-free-days">
              {badFree}<span className="text-2xl font-bold text-white/80"> / {days}</span>
            </p>
            <p className="relative mt-2 text-white/90">
              {days === 0 ? "This month hasn't started yet." : badFree === days ? "A perfect month so far. Amazing! 🎉" : badFree >= days * 0.75 ? "Great month. Keep it going!" : "Every Good day counts. Next month is a fresh start."}
            </p>
          </section>

          {isParent && kids.length > 1 && (
            <section aria-labelledby="family-heading">
              <h2 id="family-heading" className="mb-3 text-lg font-bold">Whole family</h2>
              <StatGrid totals={family} />
              {family.trades > 0 && (
                <p className="mt-2 text-sm text-muted-foreground">{family.prizesTraded} prizes traded in for {family.trades} new spin{family.trades === 1 ? "" : "s"}.</p>
              )}
            </section>
          )}

          <section aria-labelledby="kids-recap-heading" className="space-y-4">
            {isParent && <h2 id="kids-recap-heading" className="text-lg font-bold">{kids.length > 1 ? "Each kid" : kids[0].name}</h2>}
            {kids.map((k) => (
              <article key={k.id} className="surface p-4 md:p-5" data-testid={`recap-kid-${k.id}`}>
                {(isParent && kids.length > 1) && (
                  <div className="mb-3 flex items-center gap-3">
                    <KidAvatar name={k.name} avatar={k.avatar} className="h-11 w-11" />
                    <div className="min-w-0 flex-1">
                      <h3 className="font-bold">{k.name}</h3>
                      <p className="text-sm text-muted-foreground">{k.totals.badFreeDays} day{k.totals.badFreeDays === 1 ? "" : "s"} with no Bad spins</p>
                    </div>
                  </div>
                )}
                <StatGrid totals={k.totals} compact={isParent && kids.length > 1} />
                {k.totals.trades > 0 && (isParent ? kids.length === 1 : true) && (
                  <p className="mt-2 text-sm text-muted-foreground">{k.totals.prizesTraded} prizes traded in for {k.totals.trades} new spin{k.totals.trades === 1 ? "" : "s"}.</p>
                )}
                <div className="mt-4">
                  <h4 className="eyebrow mb-2">{isParent ? "Prizes won" : "Prizes I won"}</h4>
                  {k.prizes.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No Good spins this month{recap.isCurrent ? " yet" : ""}.</p>
                  ) : (
                    <ul className="flex flex-wrap gap-2">
                      {k.prizes.map((p) => (
                        <li key={p.text} className="rounded-full bg-reward-soft px-3 py-1 text-sm font-semibold text-amber-700 dark:text-amber-200">
                          {p.text}{p.count > 1 && <span className="ml-1 opacity-70">×{p.count}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </article>
            ))}
          </section>

          {oldMonth && (
            <p className="text-center text-xs text-muted-foreground">
              Prizes used and chores done are counted from {new Date(`${recap.doneTrackedSince}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })} on.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Small link card for Home: last month's recap in the first week, this month's after. */
export function RecapCard() {
  const now = new Date();
  const lastMonth = now.getDate() <= 7;
  const d = lastMonth ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : now;
  const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const name = d.toLocaleDateString("en-US", { month: "long" });
  return (
    <Link href={`/recap?month=${month}`} className="surface flex items-center gap-4 p-4 transition-colors hover:bg-muted/60" data-testid="link-recap">
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-success-soft text-success">
        <BarChart3 className="h-6 w-6" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-bold">{lastMonth ? `${name} recap is ready` : `${name} so far`}</span>
        <span className="block text-sm text-muted-foreground">Good and Bad spins, prizes and trades</span>
      </span>
      <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}
