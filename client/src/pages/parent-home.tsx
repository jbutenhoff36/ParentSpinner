import { useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Gift, Plus, Sparkles, Pencil, SlidersHorizontal, KeyRound, CloudRain, Trash2, Link2, Share2, Brush, Flame, ListChecks, ChevronRight, MoreHorizontal } from "lucide-react";
import { format, subDays } from "date-fns";
import type { ChildProfile, GoodDayLog, PendingConsequence } from "@shared/schema";
import { WheelIcon } from "@/components/wheel-icon";
import { LoadingCards } from "@/components/loading-cards";
import { PageHeader } from "@/components/app-shell";
import ApprovalsInbox from "@/components/ApprovalsInbox";
import { NotificationsPrompt } from "@/components/notifications-card";
import { InstallBanner } from "@/components/install-app";
import { RecoveryPrompt } from "@/components/recovery-email";
import { InviteCard } from "@/components/invite-card";
import { RecapCard } from "@/components/recap-card";
import { KidAvatar } from "@/components/kid-avatar";
import { LoadError } from "@/components/load-error";
import { KidFormDialog, StatsDialog, PasswordDialog, ConfirmDialog } from "@/components/kid-dialogs";
import { InviteFamilyDialog } from "@/components/share-invite";
import { BonusSpinDialog } from "@/components/bonus-spin";
import { AssignSpinDialog, WaitingBadSpins } from "@/components/assigned-spins";
import { ConfettiCelebration } from "@/components/ui/confetti-celebration";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { errorMessage, firstName, useChildren, useConfig, dayKey, type Me } from "@/lib/api";
import { cn } from "@/lib/utils";

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

type Dialogs =
  | { kind: "add" } | { kind: "edit"; kid: ChildProfile } | { kind: "stats"; kid: ChildProfile }
  | { kind: "password"; kid: ChildProfile } | { kind: "badday"; kid: ChildProfile } | { kind: "remove"; kid: ChildProfile }
  | { kind: "undo"; kid: ChildProfile; day: string } | { kind: "invite" } | { kind: "bonus"; kid: ChildProfile }
  | { kind: "assignBad"; kid: ChildProfile } | { kind: "assignBigBad"; kid: ChildProfile } | null;

type MenuKind = "edit" | "stats" | "password" | "badday" | "remove" | "bonus" | "assignBad" | "assignBigBad";

export default function ParentHome({ me }: { me: Me }) {
  const { data: kids = [], isLoading, isError: kidsFailed, refetch: refetchKids, isFetching: kidsFetching } = useChildren();
  const { goodDaysRequired: goal } = useConfig();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [celebrate, setCelebrate] = useState(false);
  const close = () => setDialog(null);

  const refresh = (kidId?: number) => {
    qc.invalidateQueries({ queryKey: ["/api/children"] });
    if (kidId) qc.invalidateQueries({ queryKey: ["gooddays", kidId] });
  };

  const logDay = useMutation({
    mutationFn: ({ kid, day }: { kid: ChildProfile; day: string }) =>
      apiRequest<{ isSpinAvailable: boolean; child: ChildProfile }>("POST", `/api/children/${kid.id}/goodday`, { day }),
    onSuccess: (r, { kid, day }) => {
      refresh(kid.id);
      if (r.isSpinAvailable) {
        setCelebrate(true);
        toast({ title: `${kid.name} earned a spin! 🎉`, description: "They can spin the Good wheel now." });
      } else {
        const left = goal - r.child.goodDayCount;
        toast({
          title: day === dayKey() ? `Good day for ${kid.name}` : `Logged ${format(new Date(day + "T12:00"), "EEEE")} for ${kid.name}`,
          description: `${left} more to the next spin.`,
        });
      }
    },
    onError: (e, { kid }) => {
      refresh(kid.id);
      toast({ title: "Couldn't log it", description: errorMessage(e), variant: "destructive" });
    },
  });

  const undoDay = useMutation({
    mutationFn: ({ kid, day }: { kid: ChildProfile; day: string }) => apiRequest("DELETE", `/api/children/${kid.id}/goodday/${day}`),
    onSuccess: (_r, { kid }) => {
      refresh(kid.id);
      toast({ title: "Good day removed" });
    },
    onError: (e, { kid }) => {
      refresh(kid.id);
      toast({ title: "Couldn't remove it", description: errorMessage(e), variant: "destructive" });
    },
  });

  const saveKid = useMutation({
    mutationFn: ({ id, data }: { id?: number; data: { name: string; avatar: string | null } }) =>
      id ? apiRequest("PUT", `/api/children/${id}`, data) : apiRequest("POST", "/api/children", data),
    onSuccess: (_r, v) => {
      refresh();
      close();
      toast({ title: v.id ? "Saved" : `${v.data.name} added` });
    },
    onError: (e) => toast({ title: "Couldn't save", description: errorMessage(e), variant: "destructive" }),
  });

  const saveStats = useMutation({
    mutationFn: ({ kid, data }: { kid: ChildProfile; data: { goodDayCount: number; earnedSpins: number } }) =>
      apiRequest<ChildProfile>("PUT", `/api/children/${kid.id}/statistics`, data),
    onSuccess: (r, { kid }) => {
      refresh(kid.id);
      close();
      toast({ title: "Counts updated", description: `${kid.name}: ${r.goodDayCount} good days, ${r.earnedSpins} spins ready.` });
    },
    onError: (e) => toast({ title: "Couldn't save", description: errorMessage(e), variant: "destructive" }),
  });

  const setPassword = useMutation({
    mutationFn: ({ kid, password }: { kid: ChildProfile; password: string }) => apiRequest("POST", `/api/children/${kid.id}/password`, { password }),
    onSuccess: (_r, { kid }) => {
      close();
      toast({ title: "Password set", description: `${kid.name} can sign in with the new PIN or password.` });
    },
    onError: (e) => toast({ title: "Couldn't set password", description: errorMessage(e), variant: "destructive" }),
  });

  const simple = useMutation({
    mutationFn: ({ url, method }: { url: string; method: string; done: string }) => apiRequest(method, url),
    onSuccess: (_r, v) => {
      refresh();
      close();
      toast({ title: v.done });
    },
    onError: (e) => toast({ title: "That didn't work", description: errorMessage(e), variant: "destructive" }),
  });

  // One kid leaves half of a wide screen free, so the smaller cards sit beside them there instead of below.
  const beside = kids.length === 1;
  const extras = (
    <div className={cn("grid grid-cols-1 content-start gap-3", beside ? "md:gap-4" : "mt-3 md:mt-4 md:gap-4")}>
      {kids.length > 0 && (
        <>
          <RecapCard />
          {/* One reminder at a time: the next shows once this one is done or put away. */}
          <div className="contents [&>:nth-child(n+2)]:hidden">
            <RecoveryPrompt me={me} />
            <NotificationsPrompt role="parent" />
            <InstallBanner />
          </div>
        </>
      )}
      {!isLoading && !kidsFailed && (kids.some((k) => !k.childUserId) || kids.length === 0) ? <InviteCard me={me} /> : null}
    </div>
  );

  return (
    <div>
      <PageHeader
        small eyebrow={format(new Date(), "EEEE, MMMM d")} title={`${greeting()}, ${firstName(me)}`}
        action={<Button variant="outline" className="hidden md:inline-flex" onClick={() => setDialog({ kind: "invite" })} data-testid="button-invite-family"><Share2 /> Invite family</Button>}
      >
        {!isLoading && !kidsFailed && kids.length === 0 && "Let's set up your family."}
      </PageHeader>

      <ApprovalsInbox />
      <section aria-labelledby="kids-heading">
        <div className="mb-2 flex min-h-10 items-center justify-between">
          <h2 id="kids-heading" className="text-lg font-bold">Your kids</h2>
          {kids.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setDialog({ kind: "add" })} data-testid="button-add-child">
              <Plus /> Add kid
            </Button>
          )}
        </div>

        {kids.length > 1 && (
          <div className="mb-3 flex flex-wrap items-center gap-2 md:hidden short:gap-1.5" role="group" aria-label="Log a good day for today" data-testid="quick-good-days">
            <span className="text-sm font-semibold text-muted-foreground short:text-[0.8125rem]" aria-hidden="true">Good day:</span>
            {kids.map((kid) => (
              <QuickGoodDay key={kid.id} kid={kid} busy={logDay.isPending || undoDay.isPending} onLog={() => logDay.mutate({ kid, day: dayKey() })} />
            ))}
          </div>
        )}

        {isLoading ? (
          <LoadingCards count={2} rows={3} className="grid gap-4 md:grid-cols-2" />
        ) : kidsFailed && kids.length === 0 ? (
          <LoadError onRetry={() => void refetchKids()} retrying={kidsFetching} />
        ) : kids.length === 0 ? (
          <div className="surface flex flex-col items-center px-6 py-12 text-center">
            <div className="mb-4 flex -space-x-3">
              {["A", "M", "J"].map((l, i) => <KidAvatar key={l} name={l + i} className="h-14 w-14" />)}
            </div>
            <h3 className="text-xl font-bold">Add your first kid</h3>
            <p className="mt-1 max-w-sm text-muted-foreground">Each kid gets their own progress. Every {goal} good days earns a spin on the Good wheel.</p>
            <Button className="mt-6" size="lg" onClick={() => setDialog({ kind: "add" })} data-testid="button-add-child">
              <Plus /> Add a kid
            </Button>
          </div>
        ) : (
          <div className={cn("grid grid-cols-1 gap-4 md:grid-cols-2", kids.length === 3 && "lg:grid-cols-3")}>
            {kids.map((kid) => (
              <KidCard
                key={kid.id}
                kid={kid}
                goal={goal}
                busy={logDay.isPending || undoDay.isPending}
                onLog={(day) => logDay.mutate({ kid, day })}
                onUndo={(day) => setDialog({ kind: "undo", kid, day })}
                onMenu={(kind) => setDialog({ kind, kid } as Dialogs)}
              />
            ))}
            {beside && extras}
          </div>
        )}
      </section>

      {!beside && extras}

      <ConfettiCelebration active={celebrate} duration={4000} onComplete={() => setCelebrate(false)} />

      <AssignSpinDialog
        key={dialog?.kind === "assignBad" || dialog?.kind === "assignBigBad" ? `${dialog.kind}-${dialog.kid.id}` : "assign"}
        open={dialog?.kind === "assignBad" || dialog?.kind === "assignBigBad"} onOpenChange={(o) => !o && close()}
        kid={dialog?.kind === "assignBad" || dialog?.kind === "assignBigBad" ? dialog.kid : null}
        initialType={dialog?.kind === "assignBigBad" ? "fighting" : "bad"}
      />
      <BonusSpinDialog open={dialog?.kind === "bonus"} onOpenChange={(o) => !o && close()} kid={dialog?.kind === "bonus" ? dialog.kid : null} />
      <InviteFamilyDialog open={dialog?.kind === "invite"} onOpenChange={(o) => !o && close()} kidCode={me.joinCode} />
      <KidFormDialog
        open={dialog?.kind === "add" || dialog?.kind === "edit"}
        onOpenChange={(o) => !o && close()}
        kid={dialog?.kind === "edit" ? dialog.kid : null}
        saving={saveKid.isPending}
        onSave={(data) => saveKid.mutate({ id: dialog?.kind === "edit" ? dialog.kid.id : undefined, data })}
      />
      <StatsDialog
        open={dialog?.kind === "stats"} onOpenChange={(o) => !o && close()}
        kid={dialog?.kind === "stats" ? dialog.kid : null} goal={goal} saving={saveStats.isPending}
        onSave={(data) => dialog?.kind === "stats" && saveStats.mutate({ kid: dialog.kid, data })}
      />
      <PasswordDialog
        open={dialog?.kind === "password"} onOpenChange={(o) => !o && close()}
        kid={dialog?.kind === "password" ? dialog.kid : null} saving={setPassword.isPending}
        onSave={(password) => dialog?.kind === "password" && setPassword.mutate({ kid: dialog.kid, password })}
      />
      <ConfirmDialog
        open={dialog?.kind === "badday"} onOpenChange={(o) => !o && close()}
        title={`Start ${dialog && "kid" in dialog ? dialog.kid.name : ""}'s count over?`}
        description="Their good days go back to 0. Spins they already earned are kept."
        confirmLabel="Start over"
        onConfirm={() => dialog?.kind === "badday" && simple.mutate({ url: `/api/children/${dialog.kid.id}/badspin`, method: "POST", done: "Count reset to 0" })}
      />
      <ConfirmDialog
        open={dialog?.kind === "remove"} onOpenChange={(o) => !o && close()} destructive
        title={`Remove ${dialog && "kid" in dialog ? dialog.kid.name : ""}?`}
        description="This deletes their progress, to-dos, history and their login. This can't be undone."
        confirmLabel="Remove"
        onConfirm={() => dialog?.kind === "remove" && simple.mutate({ url: `/api/children/${dialog.kid.id}`, method: "DELETE", done: `${dialog.kid.name} removed` })}
      />
      <ConfirmDialog
        open={dialog?.kind === "undo"} onOpenChange={(o) => !o && close()}
        title="Remove this good day?"
        description={dialog?.kind === "undo" ? `${format(new Date(dialog.day + "T12:00"), "EEEE, MMM d")} for ${dialog.kid.name}. If it had just earned a spin, that spin is taken back.` : ""}
        confirmLabel="Remove good day"
        onConfirm={() => dialog?.kind === "undo" && undoDay.mutate({ kid: dialog.kid, day: dialog.day })}
      />
    </div>
  );
}

/** One tap per kid at the top of a phone's Home, so logging today for everyone needs no scrolling. */
function QuickGoodDay({ kid, busy, onLog }: { kid: ChildProfile; busy: boolean; onLog: () => void }) {
  const { data: logs } = useQuery<GoodDayLog[]>({
    queryKey: ["gooddays", kid.id],
    queryFn: () => apiRequest("GET", `/api/children/${kid.id}/gooddays`),
  });
  const done = !!logs?.some((l) => l.day === dayKey());
  return (
    <button
      type="button" disabled={busy || done || !logs} onClick={onLog} data-testid={`button-quick-good-day-${kid.id}`}
      aria-label={done ? `${kid.name}'s good day is logged` : `Log a good day for ${kid.name}`}
      className={cn("inline-flex min-h-11 max-w-full items-center gap-1 rounded-full border px-3 text-sm short:px-2.5 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        done ? "border-success/40 bg-success-soft text-success" : "border-primary/50 bg-card text-primary hover:bg-muted")}
    >
      {done ? <Check className="h-4 w-4 shrink-0" strokeWidth={3} aria-hidden="true" /> : <Plus className="h-4 w-4 shrink-0" strokeWidth={3} aria-hidden="true" />}
      <span className="truncate">{kid.name}</span>
    </button>
  );
}

function KidCard({
  kid, goal, busy, onLog, onUndo, onMenu,
}: {
  kid: ChildProfile; goal: number; busy: boolean;
  onLog: (day: string) => void; onUndo: (day: string) => void;
  onMenu: (kind: MenuKind) => void;
}) {
  const [, setLocation] = useLocation();
  const { data: logs = [] } = useQuery<GoodDayLog[]>({
    queryKey: ["gooddays", kid.id],
    queryFn: () => apiRequest("GET", `/api/children/${kid.id}/gooddays`),
  });
  const logged = new Set(logs.map((l) => l.day));
  const today = dayKey();
  const loggedToday = logged.has(today);
  const days = Array.from({ length: 7 }, (_, i) => subDays(new Date(), 6 - i));

  return (
    <article className="surface flex min-w-0 flex-col gap-3 p-4 md:gap-4 lg:p-5" data-testid={`card-child-${kid.id}`}>
      <div className="flex items-center gap-3 lg:gap-4">
        <button
          type="button" onClick={() => onMenu("edit")} aria-label={`Edit ${kid.name}'s name or photo`} data-testid={`button-kid-photo-${kid.id}`}
          className="group relative shrink-0 rounded-3xl transition-transform hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          <KidAvatar name={kid.name} avatar={kid.avatar} className="h-[4.5rem] w-[4.5rem] rounded-3xl text-3xl shadow-md lg:h-24 lg:w-24 lg:text-4xl" />
          <span className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full border-2 border-card bg-primary text-primary-foreground shadow" aria-hidden="true">
            <Pencil className="h-3.5 w-3.5" />
          </span>
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <h3 className="min-w-0 flex-1 self-center text-xl font-bold leading-tight line-clamp-2 [overflow-wrap:anywhere]" data-testid={`text-child-name-${kid.id}`}>{kid.name}</h3>
            <KidMenu kid={kid} onMenu={onMenu} />
          </div>
          {/* The same height with or without a spin, so cards side by side line up. */}
          <p
            className={cn("mt-1 flex h-6 w-fit items-center gap-1 whitespace-nowrap text-sm", kid.earnedSpins > 0 ? "rounded-full bg-reward-soft px-2 font-bold text-amber-800 dark:text-amber-300" : "font-semibold text-muted-foreground")}
            data-testid={`text-spins-${kid.id}`}
          >
            {kid.earnedSpins > 0 ? <><Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" /> {kid.earnedSpins} spin{kid.earnedSpins > 1 ? "s" : ""} ready</> : "No spin yet"}
          </p>
          <div className="mt-2 flex items-center gap-2">
            <div className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/15" role="progressbar" aria-valuemin={0} aria-valuemax={goal} aria-valuenow={kid.goodDayCount} aria-label={`${kid.name}'s good days`}>
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.min(100, (kid.goodDayCount / goal) * 100)}%` }} />
            </div>
            <p className="shrink-0 text-sm font-semibold tabular-nums"><span data-testid={`text-good-days-${kid.id}`}>{kid.goodDayCount}</span> of {goal} {kid.earnedSpins > 0 ? "to the next" : "good days"}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <Button
          size="lg"
          className={cn("h-12 px-4", loggedToday && "bg-success-soft text-success shadow-none hover:bg-success-soft disabled:bg-success-soft disabled:text-success disabled:ring-success/40")}
          disabled={busy || loggedToday}
          onClick={() => onLog(today)}
          data-testid={`button-good-day-${kid.id}`}
        >
          {loggedToday ? <Check strokeWidth={3} /> : <Plus strokeWidth={3} />} {loggedToday ? "Good day logged" : "Good day"}
        </Button>
        <Button
          size="lg" variant="outline" className="h-12 px-5"
          onClick={() => setLocation(`/spin?child=${kid.id}`)}
          data-testid={`button-spin-child-${kid.id}`}
        >
          <WheelIcon /> Spin
        </Button>
      </div>
      {/* Last 7 days: tap to log a missed day, tap a logged day to remove it */}
      <div>
        <p className="eyebrow mb-1.5">Last 7 days <span className="font-medium normal-case tracking-normal">· tap a day to change it</span></p>
        <ol className="grid grid-cols-7 gap-1.5">
          {days.map((d) => {
            const key = dayKey(d);
            const on = logged.has(key);
            const isToday = key === today;
            return (
              <li key={key}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => (on ? onUndo(key) : onLog(key))}
                  data-testid={`day-${kid.id}-${key}`}
                  className={cn(
                    "flex w-full flex-col items-center gap-1 rounded-2xl py-2 text-xs font-semibold transition-colors",
                    on ? "bg-success text-success-foreground" : "bg-muted text-muted-foreground hover:bg-secondary",
                    isToday && !on && "ring-2 ring-primary/60",
                  )}
                >
                  <span className="sr-only">{`${format(d, "EEEE MMM d")}: ${on ? "good day. Remove it" : "log a good day"}`}</span>
                  <span aria-hidden="true">{format(d, "EEEEE")}</span>
                  <span aria-hidden="true" className="flex h-5 items-center">{on ? <Check className="h-4 w-4" strokeWidth={3} /> : <span className="text-sm">{format(d, "d")}</span>}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <WaitingBadSpins kid={kid} />
      <KidTodos kid={kid} />
      <div className="mt-auto grid grid-cols-4 gap-1.5">
        <Button variant="ghost" size="sm" className="h-auto min-h-14 flex-col gap-1 whitespace-normal bg-reward-soft px-1 py-2 leading-tight text-xs text-amber-800 hover:bg-reward-soft/70 dark:text-amber-300" onClick={() => onMenu("bonus")} data-testid={`button-bonus-${kid.id}`}>
          <Sparkles /> Bonus spin
        </Button>
        <Button variant="ghost" size="sm" className="h-auto min-h-14 flex-col gap-1 whitespace-normal bg-chore-soft px-1 py-2 leading-tight text-xs text-sky-800 hover:bg-chore-soft/70 dark:text-sky-300" onClick={() => onMenu("assignBad")} data-testid={`button-assign-bad-${kid.id}`}>
          <Brush /> Bad spin
        </Button>
        <Button variant="ghost" size="sm" className="h-auto min-h-14 flex-col gap-1 whitespace-normal bg-fight-soft px-1 py-2 leading-tight text-xs text-rose-800 hover:bg-fight-soft/70 dark:text-rose-300" onClick={() => onMenu("assignBigBad")} data-testid={`button-assign-bigbad-${kid.id}`}>
          <Flame /> Big Bad
        </Button>
        <Button variant="ghost" size="sm" className="h-auto min-h-14 flex-col gap-1 whitespace-normal bg-muted px-1 py-2 leading-tight text-xs hover:bg-muted/70" onClick={() => onMenu("stats")} data-testid={`button-edit-spins-${kid.id}`}>
          <SlidersHorizontal /> Fix counts
        </Button>
      </div>
    </article>
  );
}

/** On a small phone the menu opens beside its button, because there is never enough room above or below it. */
const shortPhone = () => window.innerHeight <= 700 && window.innerWidth < 768;

/** What the buttons on the card don't cover, in a clearly labeled menu at the top of it. */
function KidMenu({ kid, onMenu }: { kid: ChildProfile; onMenu: (kind: MenuKind) => void }) {
  const [, setLocation] = useLocation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="h-10 shrink-0 self-start px-3" data-testid={`button-kid-menu-${kid.id}`} aria-label={`More for ${kid.name}`}>
          <MoreHorizontal /> More
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent {...(shortPhone() ? { side: "left", align: "start", className: "w-56" } as const : { align: "end", className: "w-64" } as const)}>
        <DropdownMenuLabel className="flex items-center gap-2">
          <span className="min-w-0 truncate">{kid.name}</span>
          <span className="ml-auto flex shrink-0 items-center gap-1 text-xs font-normal text-muted-foreground">
            {kid.childUserId ? <><Link2 className="h-3 w-3" aria-hidden="true" /> Has a login</> : "No login yet"}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => setLocation(`/todos?child=${kid.id}`)} data-testid={`menu-todos-${kid.id}`}><ListChecks /> See to-dos</DropdownMenuItem>
          <DropdownMenuItem onClick={() => onMenu("badday")}><CloudRain /> Bad day: start count over</DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => onMenu("edit")}><Pencil /> Edit name or photo</DropdownMenuItem>
          {kid.childUserId && <DropdownMenuItem onClick={() => onMenu("password")}><KeyRound /> Reset PIN or password</DropdownMenuItem>}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => onMenu("remove")} className="text-destructive focus:text-destructive" data-testid={`menu-remove-${kid.id}`}><Trash2 /> Remove</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const TODO_MARK: Record<string, { icon: typeof Gift; tone: string; name: string }> = {
  good: { icon: Gift, tone: "text-amber-700 dark:text-amber-300", name: "Prize" },
  bad: { icon: Brush, tone: "text-sky-700 dark:text-sky-300", name: "Chore" },
  fighting: { icon: Flame, tone: "text-rose-700 dark:text-rose-300", name: "Big Bad" },
};

/** A shape as well as a color, so a prize and a chore can be told apart without seeing color. */
function TodoMark({ type }: { type: string }) {
  const { icon: Icon, tone, name } = TODO_MARK[type] ?? TODO_MARK.bad;
  return (
    <>
      <Icon className={cn("h-4 w-4 shrink-0", tone)} aria-hidden="true" />
      <span className="sr-only">{name}:</span>
    </>
  );
}

/** A short look at one kid's open to-dos, with a link to their full list. */
function KidTodos({ kid }: { kid: ChildProfile }) {
  const { data: pending = [] } = useQuery<PendingConsequence[]>({ queryKey: ["/api/pending"] });
  const open = pending.filter((p) => !p.completed && p.childId === kid.id);
  const shown = open.slice(0, 3);
  return (
    <Link
      href={`/todos?child=${kid.id}`}
      className="block rounded-2xl border bg-muted/40 p-3 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      data-testid={`link-kid-todos-${kid.id}`}
    >
      <span className="flex items-center gap-2 text-sm font-semibold">
        <ListChecks className="h-4 w-4 text-primary" aria-hidden="true" />
        To-dos
        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary tabular-nums">{open.length}</span>
        <span className="ml-auto flex items-center text-xs font-semibold text-primary">
          {open.length > 2 ? `See all ${open.length}` : "Open list"} <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </span>
      {shown.length > 0 ? (
        <ul className="mt-2 grid gap-1">
          {shown.map((t, i) => (
            <li key={t.id} className={cn("flex items-center gap-2 text-sm", i > 1 && "max-md:hidden")}>
              <TodoMark type={t.type} />
              <span className="truncate">{t.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <span className="mt-1 block text-sm text-muted-foreground">Nothing on {kid.name}'s list</span>
      )}
    </Link>
  );
}
