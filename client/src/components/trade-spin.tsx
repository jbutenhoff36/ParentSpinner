import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Gift, Hourglass, Repeat } from "lucide-react";
import type { PendingConsequence, TradeRequest } from "@shared/schema";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { errorMessage, useConfig } from "@/lib/api";
import { cn } from "@/lib/utils";

export type TradeAsk = TradeRequest & { childName: string | null };

/** Parent: kids' trades waiting on a yes or no. */
export function useTradeRequests(enabled: boolean) {
  return useQuery<TradeAsk[]>({ queryKey: ["/api/trade-requests/pending"], enabled, refetchInterval: 15000 });
}

/** Kid: their own trade that's waiting on a parent, if any. */
export function useMyPendingTrade(enabled = true) {
  const { data: mine = [] } = useQuery<TradeRequest[]>({ queryKey: ["/api/trade-requests/mine"], enabled, refetchInterval: 20000 });
  return mine.find((r) => r.status === "pending");
}

/**
 * Kid: trade some Good prizes from their list for one new Good spin.
 * Shows the button once they have enough prizes, and a "waiting" note while a parent decides.
 */
export function TradeForSpin({ className, variant = "outline", tone = "default" }: { className?: string; variant?: ButtonProps["variant"]; tone?: "default" | "onColor" }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { tradeSpinsRequired: need } = useConfig();
  const { data: items = [] } = useQuery<PendingConsequence[]>({ queryKey: ["/api/pending"] });
  const pending = useMyPendingTrade();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const prizes = items.filter((i) => !i.completed && i.type === "good");

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["/api/trade-requests/mine"] });
    qc.invalidateQueries({ queryKey: ["/api/pending"] });
  };
  const ask = useMutation({
    mutationFn: () => apiRequest("POST", "/api/trade-requests", { itemIds: picked }),
    onSuccess: () => {
      refresh();
      setOpen(false);
      setPicked([]);
      toast({ title: "Trade sent to your parent! 🤞", description: "If they say yes, you get a new spin." });
    },
    onError: (e) => { refresh(); toast({ title: "Couldn't send it", description: errorMessage(e), variant: "destructive" }); },
  });
  const cancel = useMutation({
    mutationFn: (id: number) => apiRequest("POST", `/api/trade-requests/${id}/cancel`),
    onSuccess: () => { refresh(); toast({ title: "Trade cancelled", description: "Your prizes stay on your list." }); },
    onError: (e) => { refresh(); toast({ title: "Couldn't cancel", description: errorMessage(e), variant: "destructive" }); },
  });

  if (pending) {
    return (
      <div className={cn("flex items-start gap-2 rounded-2xl px-4 py-3 text-sm font-semibold", tone === "onColor" ? "bg-white/15" : "bg-muted", className)} data-testid="text-trade-waiting">
        <Hourglass className="mt-0.5 h-4 w-4 shrink-0" />
        <span className="flex-1">You asked to trade {pending.itemTexts.join(", ")} for a new spin. Waiting for your parent.</span>
        <button type="button" className="-my-2.5 -mr-2 flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl px-2 underline underline-offset-2 hover:no-underline" onClick={() => cancel.mutate(pending.id)} disabled={cancel.isPending} data-testid="button-cancel-trade">
          Cancel
        </button>
      </div>
    );
  }
  if (prizes.length < need) return null;

  const toggle = (id: number) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= need ? p : [...p, id]));

  return (
    <>
      <Button variant={variant} className={className} onClick={() => { setPicked([]); setOpen(true); }} data-testid="button-trade">
        <Repeat /> Trade {need} prize{need === 1 ? "" : "s"} for a new spin
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md" data-testid="dialog-trade">
          <DialogHeader>
            <DialogTitle>Trade for a new spin</DialogTitle>
            <DialogDescription>
              Pick {need} Good prize{need === 1 ? "" : "s"} to give up. If your parent says yes, they come off your list and you get a new spin on the Good wheel.
            </DialogDescription>
          </DialogHeader>
          <ul className="grid max-h-[50vh] gap-2 overflow-y-auto" aria-label="Prizes to trade">
            {prizes.map((p) => {
              const on = picked.includes(p.id);
              const full = !on && picked.length >= need;
              return (
                <li key={p.id}>
                  <button
                    type="button" role="checkbox" aria-checked={on} disabled={full} onClick={() => toggle(p.id)}
                    className={cn("flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition-colors",
                      on ? "border-primary bg-secondary" : "bg-card hover:bg-muted", full && "opacity-50")}
                    data-testid={`trade-item-${p.id}`}
                  >
                    <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", on ? "bg-primary text-primary-foreground" : "bg-reward-soft text-amber-600")}>
                      {on ? <Check className="h-5 w-5" strokeWidth={3} /> : <Gift className="h-5 w-5" />}
                    </span>
                    <span className="font-semibold">{p.text}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="text-sm font-semibold text-muted-foreground" data-testid="text-trade-count">{picked.length} of {need} picked</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" disabled={picked.length !== need || ask.isPending} onClick={() => ask.mutate()} data-testid="button-send-trade">
              Send to my parent
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
