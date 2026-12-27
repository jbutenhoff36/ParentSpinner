import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trophy, PartyPopper, ChevronRight, RotateCcw } from "lucide-react";
import { formatDistanceToNowStrict, format } from "date-fns";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/kid-dialogs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/queryClient";
import { scrollToSection } from "@/lib/open-link";
import { useToast } from "@/hooks/use-toast";
import { errorMessage, dayKey, type Me } from "@/lib/api";
import { cn } from "@/lib/utils";

export type FamilyGoal = {
  id: number;
  days: number;
  prize: string;
  status: "active" | "won";
  streakDays: number;
  streakStart: string;
  resets: number;
  bestDays: number;
  wonAt: string | null;
  createdAt: string;
  lastResetAt: string | null;
  lastResetBy: string | null; // parents only
};

const KEY = ["/api/family-goal"];

export function useFamilyGoal() {
  return useQuery<FamilyGoal | null>({ queryKey: KEY, refetchInterval: 60_000 });
}

/** Call after anything that can restart the streak (giving or keeping a Bad spin). */
export function refreshFamilyGoal(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: KEY });
}

function daysWord(n: number) {
  return `${n} day${n === 1 ? "" : "s"}`;
}

/** The family goal banner across the top of every screen, for kids and parents, once a parent sets a goal. */
export function FamilyGoalBanner({ me, className }: { me: Me; className?: string }) {
  const { data: goal } = useFamilyGoal();
  const [path, setLocation] = useLocation();
  if (!goal) return null;
  const isParent = me.role === "parent";
  const openSetup = isParent ? () => { setLocation("/setup"); scrollToSection("family-goal"); } : undefined;
  const Wrapper = openSetup ? "button" : "div";

  if (goal.status === "won") {
    return (
      <Wrapper
        type={openSetup ? "button" : undefined}
        onClick={openSetup}
        className={cn("mb-4 flex w-full items-center gap-3 rounded-2xl bg-gradient-to-r from-orange-700 via-rose-600 to-pink-600 p-4 text-left text-white shadow-lg shadow-orange-500/20 md:mb-6 md:p-5", className)}
        data-testid="banner-family-goal" data-status="won"
      >
        <PartyPopper className="h-9 w-9 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-lg font-extrabold leading-tight md:text-xl">You did it! {daysWord(goal.days)} with no Bad spins!</p>
          <p className="font-semibold ">The whole family won: <span className="font-extrabold text-white">{goal.prize}</span> 🏆</p>
          {isParent && <p className="mt-1 text-sm">Tap to start a new goal when you're ready.</p>}
        </div>
        {isParent && <ChevronRight className="h-5 w-5 shrink-0 text-white/80" aria-hidden="true" />}
      </Wrapper>
    );
  }

  const pct = Math.round((goal.streakDays / goal.days) * 100);
  const left = goal.days - goal.streakDays;
  const justReset = goal.streakDays === 0 && goal.lastResetAt && Date.now() - new Date(goal.lastResetAt).getTime() < 36 * 3600_000;

  return (
    <Wrapper
      type={openSetup ? "button" : undefined}
      onClick={openSetup}
      className={cn("mb-4 block w-full rounded-2xl border border-amber-500/60 bg-gradient-to-r from-amber-50 to-orange-50 px-3 py-2.5 text-left shadow-sm dark:border-amber-400/30 dark:from-amber-500/10 dark:to-orange-500/10 md:mb-6", className)}
      data-testid="banner-family-goal" data-status="active"
    >
      <div className="flex items-center gap-3">
        <span className={cn("flex shrink-0 items-center justify-center rounded-xl bg-amber-400 text-amber-950 shadow-sm", "h-8 w-8")}>
          <Trophy className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-3">
            <p className={cn("min-w-0 flex-1 font-bold leading-snug", "line-clamp-3 text-sm [overflow-wrap:anywhere]")}>
              <span className={cn("text-amber-800 dark:text-amber-300")}>Family goal: </span>
              <span data-testid="text-goal-prize">{goal.prize}</span>
            </p>
            <p className="shrink-0 text-sm font-bold tabular-nums" data-testid="text-goal-progress">
              {goal.streakDays} <span className="font-semibold text-muted-foreground">of {daysWord(goal.days)}</span>
            </p>
          </div>
          <div className={cn("overflow-hidden rounded-full bg-foreground/15", "mt-1 h-1.5")} role="progressbar" aria-valuemin={0} aria-valuemax={goal.days} aria-valuenow={goal.streakDays} aria-label="Days with no Bad spins">
            <div className="h-full rounded-full bg-orange-600 transition-all dark:bg-amber-400" style={{ width: `${Math.max(pct, goal.streakDays > 0 ? 3 : 0)}%` }} />
          </div>
        </div>
      </div>
      {/* A second line only on Home, and only when there's news: it just started over, or it's nearly won. */}
      {path === "/" && (justReset || left === 1) && <p className="mt-2 text-sm text-muted-foreground short:hidden" data-testid="text-goal-hint">
        {justReset
          ? `Started over after a Bad spin${isParent && goal.lastResetBy ? ` (${goal.lastResetBy})` : ""}. You can do it!${goal.bestDays > goal.streakDays ? ` Best so far: ${daysWord(goal.bestDays)}.` : ""}`
          : "Just 1 more day with no Bad spins!"}
      </p>}
    </Wrapper>
  );
}

/** Said before a parent gives or keeps a Bad spin, since it restarts the whole family's count. */
export function GoalRestartNote({ className }: { className?: string }) {
  const { data: goal } = useFamilyGoal();
  if (!goal || goal.status !== "active" || goal.streakDays < 1) return null;
  return (
    <p className={cn("flex items-start gap-2 rounded-xl bg-reward-soft p-3 text-left text-sm", className)} data-testid="text-goal-restart">
      <Trophy className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
      <span>This starts your family goal over. You're at {goal.streakDays} of {daysWord(goal.days)}.</span>
    </p>
  );
}

const QUICK_DAYS = [7, 14, 30, 60, 90];

/** Setup: parents opt in, pick the length and the big prize, and can change or turn it off. */
export function FamilyGoalCard() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: goal, isLoading } = useFamilyGoal();
  const [editing, setEditing] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [days, setDays] = useState(30);
  const [prize, setPrize] = useState("");
  const [start, setStart] = useState(dayKey());

  const active = goal?.status === "active";
  useEffect(() => {
    if (!goal) return;
    setDays(goal.days);
    setPrize(goal.prize);
    setStart(active ? dayKey(new Date(goal.streakStart)) : dayKey());
  }, [goal?.id, goal?.days, goal?.prize, goal?.streakStart, editing]); // opening or cancelling a change starts from what's saved

  const done = (title: string, description?: string) => {
    refreshFamilyGoal(qc);
    setEditing(false);
    toast({ title, description });
  };
  const fail = (e: unknown) => toast({ title: "Couldn't save", description: errorMessage(e), variant: "destructive" });

  // A start day picked in the date box means "from that morning"; today means "from right now".
  const startValue = () => (start === dayKey() ? undefined : new Date(`${start}T00:00:00`).toISOString());

  const create = useMutation({
    mutationFn: () => apiRequest("POST", "/api/family-goal", { days, prize: prize.trim(), streakStart: startValue() }),
    onSuccess: () => done("Family goal is on! 🏆", `${daysWord(days)} with no Bad spins wins: ${prize.trim()}`),
    onError: fail,
  });
  const update = useMutation({
    mutationFn: () => apiRequest("PUT", "/api/family-goal", {
      days, prize: prize.trim(),
      ...(goal && start !== dayKey(new Date(goal.streakStart)) ? { streakStart: startValue() ?? new Date().toISOString() } : {}),
    }),
    onSuccess: () => done("Saved"),
    onError: fail,
  });
  const turnOff = useMutation({
    mutationFn: () => apiRequest("DELETE", "/api/family-goal"),
    onSuccess: () => {
      setPrize("");
      setDays(30);
      setStart(dayKey());
      done("Family goal turned off");
    },
    onError: fail,
  });

  const form = (submit: () => void, submitLabel: string, pending: boolean) => (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div>
        <Label htmlFor="goal-days">How many days in a row with no Bad or Big Bad spins?</Label>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {QUICK_DAYS.map((n) => (
            <Button key={n} type="button" size="sm" variant={days === n ? "default" : "outline"} onClick={() => setDays(n)} data-testid={`button-goal-days-${n}`}>
              {n}
            </Button>
          ))}
          <Input
            id="goal-days" type="number" min={1} max={365} inputMode="numeric" className="w-24"
            value={days} onChange={(e) => setDays(Math.max(1, Math.min(365, Number(e.target.value) || 1)))}
            data-testid="input-goal-days"
          />
          <span className="text-muted-foreground">days</span>
        </div>
      </div>
      <div>
        <Label htmlFor="goal-prize">The big prize</Label>
        <Input id="goal-prize" className="mt-2" placeholder="Family vacation" maxLength={120} value={prize} onChange={(e) => setPrize(e.target.value)} data-testid="input-goal-prize" />
      </div>
      <div>
        <Label htmlFor="goal-start">Counting from</Label>
        <Input id="goal-start" type="date" className="mt-2 w-48 max-w-full" max={dayKey()} value={start} onChange={(e) => setStart(e.target.value || dayKey())} data-testid="input-goal-start" />
        <p className="mt-1 text-xs text-muted-foreground">Leave it on today, or pick the day your streak really started. You can also use this to undo a Bad spin given by mistake.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={!prize.trim() || pending} data-testid="button-save-family-goal">{submitLabel}</Button>
        {editing && <Button type="button" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
      </div>
    </form>
  );

  return (
    <section id="family-goal" className="surface p-5 md:p-6" data-testid="card-family-goal">
      <h2 className="flex items-center gap-2 text-lg font-bold"><Trophy className="h-5 w-5 text-amber-500" /> Family goal</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">
        Optional. If none of the kids get a Bad or Big Bad spin for a set number of days, the whole family wins a big prize.
        A banner across the top shows everyone how close you are. Giving or keeping any Bad spin starts the count over.
      </p>
      <div className="mt-5">
        {isLoading ? (
          <div className="h-24 animate-pulse rounded-2xl bg-muted" />
        ) : !goal ? (
          form(() => create.mutate(), "Turn on family goal", create.isPending)
        ) : goal.status === "won" ? (
          <div className="space-y-3">
            <p className="font-semibold">🎉 Won {goal.wonAt ? format(new Date(goal.wonAt), "MMM d") : ""}: {goal.prize}</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => turnOff.mutate()} variant="outline" disabled={turnOff.isPending}>Hide the banner</Button>
              <Button onClick={() => create.mutate()} disabled={create.isPending} data-testid="button-goal-again">
                <RotateCcw /> Same goal again
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">Or set a new one below.</p>
            {form(() => create.mutate(), "Start new goal", create.isPending)}
          </div>
        ) : editing ? (
          form(() => update.mutate(), "Save changes", update.isPending)
        ) : (
          <div className="space-y-3">
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <Stat label="Streak" value={`${goal.streakDays} of ${goal.days}`} />
              <Stat label="Best" value={daysWord(goal.bestDays)} />
              <Stat label="Started over" value={`${goal.resets} time${goal.resets === 1 ? "" : "s"}`} />
              <Stat label="Counting since" value={format(new Date(goal.streakStart), "MMM d")} />
            </dl>
            {goal.lastResetAt && (
              <p className="text-sm text-muted-foreground">
                Last started over {formatDistanceToNowStrict(new Date(goal.lastResetAt), { addSuffix: true })}{goal.lastResetBy ? ` (${goal.lastResetBy})` : ""}.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setEditing(true)} data-testid="button-edit-family-goal">Change goal</Button>
              <Button variant="ghost" className={cn("text-destructive hover:text-destructive")} disabled={turnOff.isPending} onClick={() => setConfirmOff(true)} data-testid="button-off-family-goal">
                Turn off
              </Button>
            </div>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirmOff} onOpenChange={setConfirmOff} title="Turn off the family goal?"
        description="The banner goes away for everyone and the days counted so far are cleared."
        confirmLabel="Turn off" onConfirm={() => turnOff.mutate()}
      />
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-muted/60 p-3">
      <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
      <dd className="font-bold tabular-nums">{value}</dd>
    </div>
  );
}
