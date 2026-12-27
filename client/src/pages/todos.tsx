import { useEffect, useState } from "react";
import { useSearch } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { Check, Gift, Brush, Flame, PartyPopper, Hourglass, Trash2 } from "lucide-react";
import type { PendingConsequence, SpinRequest } from "@shared/schema";
import { PageHeader } from "@/components/app-shell";
import { KidAvatar } from "@/components/kid-avatar";
import { ConfirmDialog } from "@/components/kid-dialogs";
import { TradeForSpin, useMyPendingTrade, useTradeRequests } from "@/components/trade-spin";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { errorMessage, useChildren, type ConsequenceType, type Me } from "@/lib/api";
import { choiceKeys, choiceTab } from "@/lib/choice-keys";
import { useUndoRemove } from "@/hooks/use-undo-remove";
import { LoadError } from "@/components/load-error";
import { cn } from "@/lib/utils";

const ICON: Record<string, typeof Gift> = { good: Gift, bad: Brush, fighting: Flame };
const TONE: Record<string, string> = {
  good: "bg-reward-soft text-amber-700 dark:text-amber-300",
  bad: "bg-chore-soft text-sky-700 dark:text-sky-300",
  fighting: "bg-fight-soft text-rose-700 dark:text-rose-300",
};
const HEADING: Record<string, string> = { good: "Good: prizes to give", bad: "Bad: to do", fighting: "Big Bad: to do" };
const KID_HEADING: Record<string, string> = { good: "My prizes", bad: "Bad: to do", fighting: "Big Bad: to do" };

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
      if (v.kind === "complete") toast({ title: "Done ✓" });
    },
    onError: (e) => {
      refresh();
      toast({ title: "That didn't work", description: errorMessage(e), variant: "destructive" });
    },
  });
  const clearAll = useMutation({
    mutationFn: () => apiRequest("DELETE", "/api/pending"),
    onSuccess: () => {
      refresh();
      toast({ title: "List cleared" });
    },
    onError: (e) => toast({ title: "Couldn't clear it", description: errorMessage(e), variant: "destructive" }),
  });

  const { hidden, removeWithUndo } = useUndoRemove(async (id) => {
    await act.mutateAsync({ id, kind: "delete" });
    await qc.refetchQueries({ queryKey: ["/api/pending"] });
  });
  const open = items.filter((i) => !i.completed && !hidden.has(i.id) && (filter === "all" || i.childId === filter));
  const kidName = (id: number) => kids.find((k) => k.id === id)?.name || "";
  const waiting = mine.filter((r) => r.status === "pending");
  const groups = (["good", "bad", "fighting"] as ConsequenceType[])
    .map((t) => ({ type: t, items: open.filter((i) => i.type === t) }))
    .filter((g) => g.items.length);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow={isParent ? "Earned from spins" : "Your list"}
        title={isParent ? "To-dos" : "My prizes and chores"}
        action={isParent && open.length > 0 ? <Button variant="ghost" size="sm" onClick={() => setConfirmClear(true)}>Clear all</Button> : undefined}
      />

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
        <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="surface h-20 animate-pulse" />)}</div>
      ) : isError && items.length === 0 ? (
        <LoadError onRetry={() => void refetch()} retrying={isFetching} />
      ) : open.length === 0 ? (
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
        <div className="space-y-5 md:space-y-6" data-testid="pending-list">
          {groups.map((g) => (
            <section key={g.type}>
              <h2 className="eyebrow mb-2">{(isParent ? HEADING : KID_HEADING)[g.type]} · {g.items.length}</h2>
              <ul className="surface divide-y">
                {g.items.map((item) => {
                  const Icon = ICON[item.type] || Gift;
                  const kid = kids.find((k) => k.id === item.childId);
                  return (
                    <li key={item.id} className="flex items-center gap-3 py-2.5 pl-3.5 pr-2.5 md:py-3 md:pl-4" data-testid={`pending-item-${item.id}`}>
                      <span className={cn("h-10 w-10 shrink-0 items-center justify-center rounded-xl", TONE[item.type], isParent ? "hidden sm:flex" : "flex")}>
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-bold leading-snug [overflow-wrap:anywhere]">{item.text}</p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
                          {isParent && kid && <><KidAvatar name={kid.name} avatar={kid.avatar} className="h-5 w-5 text-[0.625rem] ring-0" />{kidName(item.childId)} ·</>}
                          <span>{formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })}</span>
                          {inTrade.has(item.id) && <span className="rounded-full bg-secondary px-2 py-0.5 text-xs font-semibold text-secondary-foreground">In a trade</span>}
                        </p>
                      </div>
                      {isParent && (
                        <div className="flex shrink-0 items-center gap-1">
                          <Button variant="ghost" size="icon" className="text-muted-foreground" aria-label={`Remove ${item.text}`} title="Remove" onClick={() => removeWithUndo(item.id, item.text)}>
                            <Trash2 />
                          </Button>
                          <Button aria-label={`Done: ${item.text}`} className="bg-success px-4 text-success-foreground shadow-success/30 hover:bg-success/90" onClick={() => act.mutate({ id: item.id, kind: "complete" })} disabled={act.isPending} data-testid={`button-complete-${item.id}`}>
                            <Check strokeWidth={3} /> Done
                          </Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={confirmClear} onOpenChange={setConfirmClear} destructive
        title="Clear the whole list?" description={kids.length > 1 ? "This removes every open to-do for all your kids, not only the ones showing. It can't be undone." : "This removes every open to-do. It can't be undone."}
        confirmLabel="Clear all" onConfirm={() => clearAll.mutate()}
      />
    </div>
  );
}
