import { useEffect, useState } from "react";
import { useSearch } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Gift, Brush, Flame, PartyPopper, Hourglass, Repeat, Trash2 } from "lucide-react";
import type { PendingConsequence, SpinRequest } from "@shared/schema";
import { LoadingCards } from "@/components/loading-cards";
import { PageHeader } from "@/components/app-shell";
import { KidAvatar } from "@/components/kid-avatar";
import { ConfirmDialog } from "@/components/kid-dialogs";
import { DidIt, DidItNote, listHint, useAnswerClaim } from "@/components/did-it";
import { TradeForSpin, useMyPendingTrade, useTradeRequests } from "@/components/trade-spin";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { ago, errorMessage, useChildren, type ConsequenceType, type Me } from "@/lib/api";
import { choiceKeys, choiceTab } from "@/lib/choice-keys";
import { useUndoRemove } from "@/hooks/use-undo-remove";
import { LoadError } from "@/components/load-error";
import { openAppLink } from "@/lib/open-link";
import { cn } from "@/lib/utils";

const ICON: Record<string, typeof Gift> = { good: Gift, bad: Brush, fighting: Flame };
const TONE: Record<string, string> = {
  good: "bg-reward-soft text-amber-700 dark:text-amber-300",
  bad: "bg-chore-soft text-sky-700 dark:text-sky-300",
  fighting: "bg-fight-soft text-rose-700 dark:text-rose-300",
};
const HEADING: Record<string, string> = { good: "Prizes", bad: "From the Bad wheel", fighting: "From the Big Bad wheel" };

export default function TodosPage({ me }: { me: Me }) {
  const isParent = me.role === "parent";
  const { toast } = useToast();
  const qc = useQueryClient();
  // A notification about one kid opens their list (/todos?child=ID).
  const childParam = Number(new URLSearchParams(useSearch()).get("child")) || null;
  const [filter, setFilter] = useState<number | "all">(childParam ?? "all");
  useEffect(() => {
    if (childParam) setFilter(childParam);
  }, [childParam]);
  const [confirmClear, setConfirmClear] = useState(false);
  const { data: items = [], isLoading, isError, refetch, isFetching } = useQuery<PendingConsequence[]>({ queryKey: ["/api/pending"] });
  const { data: kids = [] } = useChildren();
  const { data: mine = [] } = useQuery<SpinRequest[]>({ queryKey: ["/api/spinrequests/mine"], enabled: !isParent });
  const myTrade = useMyPendingTrade(!isParent);
  const { data: trades = [] } = useTradeRequests(isParent);
  const inTrade = new Set<number>(isParent ? trades.flatMap((t) => t.itemIds) : myTrade?.itemIds ?? []);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["/api/pending"] });
    qc.invalidateQueries({ queryKey: ["/api/children"] });
  };
  const act = useMutation({
    mutationFn: ({ id, kind }: { id: number; kind: "complete" | "delete" }) =>
      kind === "complete" ? apiRequest("POST", `/api/pending/${id}/complete`) : apiRequest("DELETE", `/api/pending/${id}`),
    onSuccess: (_r, v) => {
      refresh();
      if (v.kind === "complete") toast({ title: "Checked off ✓" });
    },
    onError: (e) => {
      refresh();
      toast({ title: "That didn't work", description: errorMessage(e), variant: "destructive" });
    },
  });
  const clearAll = useMutation({
    mutationFn: () => apiRequest("DELETE", filter === "all" ? "/api/pending" : `/api/pending?child=${filter}`),
    onSuccess: () => {
      refresh();
      toast({ title: "List cleared" });
    },
    onError: (e) => toast({ title: "Couldn't clear it", description: errorMessage(e), variant: "destructive" }),
  });

  const answer = useAnswerClaim();
  const { hidden, removeWithUndo } = useUndoRemove(async (id) => {
    await act.mutateAsync({ id, kind: "delete" });
    await qc.refetchQueries({ queryKey: ["/api/pending"] });
  });
  const open = items.filter((i) => !i.completed && !hidden.has(i.id) && (filter === "all" || i.childId === filter));
  // A parent answers a trade as a whole, so its prizes show in the trade card and not again below.
  const listed = isParent ? open.filter((i) => !inTrade.has(i.id)) : open;
  const kidName = (id: number) => kids.find((k) => k.id === id)?.name || "";
  const only = filter === "all" ? "" : kidName(filter);
  const waiting = mine.filter((r) => r.status === "pending");
  // A kid sees chores first: those are theirs to do, and "I did it" is there.
  const groups = ((isParent ? ["good", "bad", "fighting"] : ["bad", "fighting", "good"]) as ConsequenceType[])
    .map((t) => ({ type: t, items: listed.filter((i) => i.type === t).sort((a, b) => (isParent ? Number(!!b.kidDoneAt) - Number(!!a.kidDoneAt) : 0)) }))
    .filter((g) => g.items.length);

  return (
    <div>
      <PageHeader
        eyebrow={isParent ? "Prizes and chores" : "Your list"}
        title={isParent ? "To-dos" : "My prizes and chores"}
        action={isParent && open.length > 0 ? <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)} data-testid="button-clear-list"><span className="max-w-[9rem] truncate">{only ? `Clear ${only}'s list` : "Clear all"}</span></Button> : undefined}
      >
        {!isParent && open.length > 0 && listHint(open)}
      </PageHeader>

      {isParent && kids.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-2" role="radiogroup" aria-label="Show to-dos for" onKeyDown={choiceKeys}>
          {[{ id: "all" as const, name: "Everyone" }, ...kids].map((k, i) => (
            <button
              key={k.id}
              type="button"
              role="radio"
              tabIndex={choiceTab(filter === k.id, i, true)}
              aria-checked={filter === k.id}
              onClick={() => setFilter(k.id)}
              className={cn(
                "min-h-11 rounded-full border px-4 text-sm font-semibold",
                filter === k.id ? "border-primary bg-secondary text-secondary-foreground" : "bg-card hover:bg-muted",
              )}
            >
              {k.name}
            </button>
          ))}
        </div>
      )}

      {isParent && trades.filter((t) => filter === "all" || t.childId === filter).map((t) => (
        <div key={t.id} className="surface mb-4 flex items-center gap-3 p-3.5" data-testid={`trade-note-${t.id}`}>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-reward-soft text-amber-700 dark:text-amber-300"><Repeat className="h-5 w-5" aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <p className="font-bold leading-snug">{t.childName || "Your kid"} wants to trade {t.itemIds.length} prize{t.itemIds.length === 1 ? "" : "s"} for a new spin</p>
            <p className="mt-0.5 text-sm text-muted-foreground [overflow-wrap:anywhere]">{t.itemTexts.join(", ")}</p>
          </div>
          <Button variant="outline" onClick={() => openAppLink("/#needs-ok")} aria-label={`Answer ${t.childName || "your kid"}'s trade`}>Answer</Button>
        </div>
      ))}

      {!isParent && waiting.length > 0 && (
        <div className="mb-6 space-y-2">
          {waiting.map((r) => (
            <div key={r.id} className="flex items-center gap-3 rounded-2xl border border-dashed p-4" data-testid={`waiting-${r.id}`}>
              <Hourglass className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
              <div className="flex-1">
                <p className="font-semibold">{r.consequenceText}</p>
                <p className="text-sm text-muted-foreground">Waiting for your parent to OK it</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {!isParent && <TradeForSpin className="mb-6 h-auto min-h-12 w-full whitespace-normal py-3" />}

      {isLoading ? (
        <LoadingCards count={2} rows={1} className="space-y-3" />
      ) : isError && items.length === 0 ? (
        <LoadError onRetry={() => void refetch()} retrying={isFetching} />
      ) : listed.length === 0 && open.length > 0 ? null : open.length === 0 ? (
        <div className="surface flex flex-col items-center px-6 py-14 text-center">
          <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-3xl bg-success-soft text-success">
            <PartyPopper className="h-8 w-8" aria-hidden="true" />
          </span>
          <h2 className="text-xl font-bold">All clear</h2>
          <p className="mt-1 text-muted-foreground">
            {isParent ? "When you keep a spin, it shows up here until it's done." : "Prizes you win and chores you get show up here."}
          </p>
        </div>
      ) : (
        <div className={cn("grid items-start gap-5 md:gap-6", groups.length > 1 && "lg:grid-cols-2")} data-testid="pending-list">
          {groups.map((g) => {
            const GroupIcon = ICON[g.type];
            return (
            <section key={g.type} className="min-w-0">
              <h2 className="mb-2 flex items-center gap-2 font-bold">
                <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", TONE[g.type])}><GroupIcon className="h-4 w-4" aria-hidden="true" /></span>
                {HEADING[g.type]} <span className="font-semibold text-muted-foreground"><span className="sr-only">, </span>{g.items.length}</span>
              </h2>
              <ul className="surface divide-y">
                {g.items.map((item) => {
                  const kid = kids.find((k) => k.id === item.childId);
                  return (
                    <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 min-h-16 py-2.5 pl-4 pr-2.5 md:py-3" data-testid={`pending-item-${item.id}`}>
                      <div className="min-w-0 flex-1">
                        <p className="font-bold leading-snug [overflow-wrap:anywhere]">{item.text}</p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
                          {isParent && kid && <><KidAvatar name={kid.name} avatar={kid.avatar} className="h-5 w-5 text-[0.625rem] ring-0" />{kidName(item.childId)} ·</>}
                          <span>{ago(item.createdAt)}</span>
                        </p>
                        {!isParent && <DidItNote item={item} />}
                        {isParent && item.kidDoneAt && <p className="mt-1.5 w-fit rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-semibold text-success" data-testid={`text-says-done-${item.id}`}>Says it's done · {ago(item.kidDoneAt)}</p>}
                        {inTrade.has(item.id) && <p className="mt-1.5 w-fit rounded-full bg-secondary px-2.5 py-0.5 text-xs font-semibold text-secondary-foreground">In a trade</p>}
                      </div>
                      {!isParent && <DidIt item={item} />}
                      {isParent && item.kidDoneAt && (
                        <div className="grid w-full grid-cols-2 gap-2 pb-1 pr-1.5 sm:w-auto sm:pb-0 sm:pr-0">
                          <Button variant="outline" aria-label={`Not yet: ${item.text}`} onClick={() => answer.mutate({ id: item.id, yes: false })} disabled={answer.isPending} data-testid={`button-not-yet-${item.id}`}>Not yet</Button>
                          <Button className="bg-success text-success-foreground shadow-success/30 hover:bg-success/90" aria-label={`Done: ${item.text}`} onClick={() => answer.mutate({ id: item.id, yes: true })} disabled={answer.isPending} data-testid={`button-agree-${item.id}`}><Check strokeWidth={3} aria-hidden="true" /> Done</Button>
                        </div>
                      )}
                      {isParent && !item.kidDoneAt && (
                        <div className="flex shrink-0 items-center gap-1">
                          <Button variant="ghost" size="icon" className="text-muted-foreground" aria-label={`Remove ${item.text}`} title="Remove" onClick={() => removeWithUndo(item.id, item.text)}>
                            <Trash2 />
                          </Button>
                          <Button variant="outline" aria-label={`${item.type === "good" ? "Mark given" : "Mark done"}: ${item.text}`} className="border-success px-3.5 text-success hover:bg-success-soft hover:text-success" onClick={() => act.mutate({ id: item.id, kind: "complete" })} disabled={act.isPending} data-testid={`button-complete-${item.id}`}>
                            <Check strokeWidth={3} aria-hidden="true" /> {item.type === "good" ? "Mark given" : "Mark done"}
                          </Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={confirmClear} onOpenChange={setConfirmClear} destructive
        title={only ? `Clear ${only}'s list?` : "Clear the whole list?"}
        description={only ? `This removes every open to-do for ${only}. It can't be undone.` : kids.length > 1 ? "This removes every open to-do for all your kids. It can't be undone." : "This removes every open to-do. It can't be undone."}
        confirmLabel={only ? "Clear list" : "Clear all"} onConfirm={() => clearAll.mutate()}
      />
    </div>
  );
}
