import { useRef, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Sparkles, Hourglass, ChevronRight, Gift, Brush, Flame, Star, Camera, Trash2 } from "lucide-react";
import type { PendingConsequence, SpinRequest } from "@shared/schema";
import { LoadingCards } from "@/components/loading-cards";
import { ProgressRing } from "@/components/progress-ring";
import { KidAvatar } from "@/components/kid-avatar";
import { LoadError } from "@/components/load-error";
import { KidPhotoDialog } from "@/components/kid-dialogs";
import { AskBonusSpin } from "@/components/bonus-spin";
import { DidIt, DidItNote, listHint } from "@/components/did-it";
import { TradeForSpin } from "@/components/trade-spin";
import { KidBadSpinsCard } from "@/components/assigned-spins";
import { RecapCard } from "@/components/recap-card";
import { Button } from "@/components/ui/button";
import { NotificationsPrompt } from "@/components/notifications-card";
import { InstallBanner } from "@/components/install-app";
import { useChildren, useConfig, errorMessage, type Me } from "@/lib/api";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { shrinkPhoto } from "@/lib/avatar";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

const ICON: Record<string, typeof Gift> = { good: Gift, bad: Brush, fighting: Flame };

export default function KidHome(_props: { me: Me }) {
  const { data: kids = [], isLoading, isError: kidsFailed, refetch: refetchKids, isFetching: kidsFetching } = useChildren();
  const { goodDaysRequired: goal } = useConfig();
  const { data: mine = [] } = useQuery<SpinRequest[]>({ queryKey: ["/api/spinrequests/mine"], refetchInterval: 15000 });
  const { data: items = [] } = useQuery<PendingConsequence[]>({ queryKey: ["/api/pending"] });
  const kid = kids[0];
  const [photo, setPhoto] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const savePhoto = useMutation({
    mutationFn: (avatar: string | null) => apiRequest("PUT", "/api/auth/me/avatar", { avatar }),
    onSuccess: (_r, avatar) => {
      queryClient.invalidateQueries({ queryKey: ["/api/children"] });
      toast({ title: avatar ? "New picture saved!" : "Picture removed" });
    },
    onError: (e) => toast({ title: "Couldn't change your picture", description: errorMessage(e), variant: "destructive" }),
  });

  if (isLoading) return <LoadingCards rows={3} />;
  if (kidsFailed && !kid) return <LoadError onRetry={() => void refetchKids()} retrying={kidsFetching} />;
  if (!kid) {
    return (
      <div className="surface p-8 text-center">
        <h1 className="text-xl font-bold">Your profile isn't linked</h1>
        <p className="mt-1 text-muted-foreground">Ask your parent to check their family list.</p>
      </div>
    );
  }

  const waiting = mine.filter((r) => r.status === "pending" && r.type === "good").length;
  const spins = Math.max(0, kid.earnedSpins - waiting);
  const left = goal - kid.goodDayCount;
  // Chores first, the same as on My list.
  const open = items.filter((i) => !i.completed).sort((a, b) => Number(a.type === "good") - Number(b.type === "good"));

  return (
    <div className="grid grid-cols-1 items-start gap-4 md:gap-6 lg:grid-cols-2">
      <div className="min-w-0 space-y-4 md:space-y-6">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#5B3DF0] via-[#7C3AED] to-[#BE2575] p-5 text-white shadow-xl shadow-primary/20 md:p-8">
        <Star className="absolute -right-6 -top-6 h-40 w-40 rotate-12 text-white/10" aria-hidden="true" />
        <div className="relative flex items-center gap-3">
          <button type="button" onClick={() => setPhoto(true)} aria-label="See or change my picture" data-testid="button-my-photo" className="shrink-0 rounded-3xl transition-transform hover:scale-[1.03]">
            <KidAvatar name={kid.name} avatar={kid.avatar} className="h-24 w-24 rounded-3xl text-4xl shadow-lg ring-4 ring-white/50" />
          </button>
          <div className="min-w-0">
            <h1 className="text-3xl font-extrabold leading-tight [overflow-wrap:anywhere]">Hi {kid.name}!</h1>
          </div>
        </div>

        <div className="relative mt-5 flex items-center gap-4">
          <ProgressRing value={kid.goodDayCount} max={goal} size={96} stroke={9} className="[&_circle:first-child]:stroke-white/25 [&_circle:last-child]:stroke-white" label={`${kid.goodDayCount} of ${goal} good days`}>
            <span className="text-4xl font-extrabold leading-none tabular-nums">{kid.goodDayCount}</span>
            <span className="text-xs font-semibold">of {goal}</span>
          </ProgressRing>
          <div>
            <p className="text-lg font-bold leading-snug" data-testid="text-good-days">
              {left === 1 ? "Just 1 more good day" : `${left} more good days`}
            </p>
            <p>until your next spin</p>
          </div>
        </div>

        <div className="relative mt-5">
          {spins > 0 ? (
            <Button asChild size="lg" className="h-14 w-full bg-white text-[#5B3DF0] shadow-lg hover:bg-white/90" data-testid="button-go-spin">
              <Link href="/spin"><Sparkles /> You have {spins} spin{spins > 1 ? "s" : ""}! Spin now</Link>
            </Button>
          ) : waiting > 0 ? (
            <p className="flex items-center gap-2 rounded-2xl bg-white/15 px-4 py-3 font-semibold" data-testid="text-waiting">
              <Hourglass className="h-5 w-5" /> Your prize is waiting for your parent's OK
            </p>
          ) : (
            <p className="font-semibold" data-testid="text-no-spins">Keep going! Good days earn spins.</p>
          )}
          <AskBonusSpin tone="onColor" variant="ghost" className="mt-3 h-auto min-h-12 w-full whitespace-normal py-3 bg-white/15 text-white hover:bg-white/25 hover:text-white" />
        </div>
      </section>

      <KidBadSpinsCard />
      </div>
      <div className="min-w-0 space-y-4 md:space-y-6">
      <section>
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-lg font-bold">My list</h2>
          <Link href="/todos" className="-mr-2 flex min-h-11 items-center rounded-full px-2 text-sm font-semibold text-primary" aria-label="See all of my list">See all <ChevronRight className="h-4 w-4" /></Link>
        </div>
        {open.length === 0 ? (
          <p className="surface p-5 text-muted-foreground">Nothing on your list right now.</p>
        ) : (
          <ul className="surface divide-y">
            {open.slice(0, 4).map((i) => {
              const Icon = ICON[i.type] || Gift;
              return (
                <li key={i.id} className="flex items-center gap-3 p-3">
                  <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", i.type === "good" ? "bg-reward-soft text-amber-700 dark:text-amber-300" : i.type === "bad" ? "bg-chore-soft text-sky-700 dark:text-sky-300" : "bg-fight-soft text-rose-700 dark:text-rose-300")}>
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold leading-snug [overflow-wrap:anywhere]">{i.text}</p>
                    <DidItNote item={i} />
                  </div>
                  <DidIt item={i} />
                </li>
              );
            })}
            {open.length > 4 && <li><Link href="/todos" className="flex min-h-12 items-center justify-center text-sm font-semibold text-primary">+{open.length - 4} more</Link></li>}
          </ul>
        )}
        {open.length > 0 && <p className="mt-2 text-balance text-sm text-muted-foreground">{listHint(open)}</p>}
        <TradeForSpin className="mt-3 h-auto min-h-12 w-full whitespace-normal py-3" />
      </section>

      <RecapCard />
      <InstallBanner />
      <NotificationsPrompt role="child" />
      </div>
      <KidPhotoDialog
        open={photo} onOpenChange={setPhoto} kid={kid} square
        actions={[
          { label: savePhoto.isPending ? "Saving…" : kid.avatar ? "Change my picture" : "Add a picture", icon: Camera, onClick: () => fileRef.current?.click(), testId: "button-change-my-photo" },
          ...(kid.avatar ? [{ label: "Remove my picture", icon: Trash2, destructive: true, onClick: () => savePhoto.mutate(null), testId: "button-remove-my-photo" }] : []),
        ]}
      />
      <input
        ref={fileRef} type="file" accept="image/*" className="hidden" data-testid="input-my-photo"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          try {
            savePhoto.mutate(await shrinkPhoto(f));
          } catch (err) {
            toast({ title: "Couldn't use that picture", description: (err as Error).message, variant: "destructive" });
          }
        }}
      />
    </div>
  );
}
