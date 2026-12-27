import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Hourglass } from "lucide-react";
import type { PendingConsequence } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { errorMessage } from "@/lib/api";

/** Chores a kid says are done, waiting for a parent to agree. Newest first. */
export function useDoneClaims(enabled: boolean) {
  const { data = [] } = useQuery<PendingConsequence[]>({ queryKey: ["/api/pending"], enabled, refetchInterval: 15000 });
  return enabled
    ? data.filter((p) => !p.completed && p.kidDoneAt).sort((a, b) => +new Date(b.kidDoneAt!) - +new Date(a.kidDoneAt!))
    : [];
}

/** A parent's answer to "I did it": Done takes it off the list, Not yet hands it back. */
export function useAnswerClaim() {
  const qc = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: ({ id, yes }: { id: number; yes: boolean }) => apiRequest("POST", `/api/pending/${id}/${yes ? "complete" : "not-yet"}`),
    onSuccess: (_r, { yes }) => toast({ title: yes ? "Checked off ✓" : "Not yet", description: yes ? "We'll let them know." : "It's still on their list. We'll let them know." }),
    onError: (e) => toast({ title: "That didn't work", description: errorMessage(e), variant: "destructive" }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["/api/pending"] }),
  });
}

/** On a kid's list, beside a chore: say it's done, or see that a parent has been asked. Prizes have none. */
export function DidIt({ item }: { item: PendingConsequence }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const tap = useMutation({
    mutationFn: (undo: boolean) => apiRequest("POST", `/api/pending/${item.id}/did-it${undo ? "/undo" : ""}`),
    onSuccess: (_r, undo) => toast(undo ? { title: "OK, not done yet" } : { title: "Nice work! 🎉", description: "We asked your parent to check it off." }),
    onError: (e) => toast({ title: "That didn't work", description: errorMessage(e), variant: "destructive" }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["/api/pending"] }),
  });
  if (item.type === "good") return null;
  return item.kidDoneAt ? (
    <Button variant="ghost" className="shrink-0 px-3 text-muted-foreground" aria-label={`Undo, not done yet: ${item.text}`} onClick={() => tap.mutate(true)} disabled={tap.isPending} data-testid={`button-did-it-undo-${item.id}`}>
      Undo
    </Button>
  ) : (
    <Button variant="outline" className="shrink-0 border-success px-3.5 text-success hover:bg-success-soft hover:text-success" aria-label={`I did it: ${item.text}`} onClick={() => tap.mutate(false)} disabled={tap.isPending} data-testid={`button-did-it-${item.id}`}>
      <Check strokeWidth={3} aria-hidden="true" /> I did it
    </Button>
  );
}

/** Where a chore stands, under its name on the kid's list. */
export function DidItNote({ item }: { item: PendingConsequence }) {
  if (item.kidDoneAt) return <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground"><Hourglass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Waiting for your parent</p>;
  if (item.sentBackAt) return <p className="mt-0.5 text-sm font-semibold text-rose-700 dark:text-rose-300">Not done yet. Finish it, then tap again.</p>;
  return null;
}

/** One line on how things come off a kid's list. */
export function listHint(open: PendingConsequence[]) {
  const chores = open.some((i) => i.type !== "good"), prizes = open.some((i) => i.type === "good");
  return [chores && "Finished a chore? Tap \"I did it\".", prizes && "Used a prize? Tell your parent."].filter(Boolean).join(" ");
}
