import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { spinRequestService } from "@/lib/spin-request-service";
import { Check, Gift, Repeat, RotateCcw, Sparkles } from "lucide-react";
import { useTradeRequests } from "@/components/trade-spin";
import { apiRequest } from "@/lib/queryClient";
import type { BonusRequest } from "@shared/schema";
import { formatDistanceToNow } from "date-fns";
import { errorMessage } from "@/lib/api";

export function usePendingApprovals(enabled: boolean) {
  return useQuery({
    queryKey: ["pendingSpinRequests"],
    queryFn: () => spinRequestService.getPendingRequests(),
    enabled,
    refetchInterval: 15000,
  });
}

export type BonusAsk = BonusRequest & { childName: string | null };

/** Kids' requests for a bonus Good spin, waiting on a parent. */
export function useBonusRequests(enabled: boolean) {
  return useQuery<BonusAsk[]>({ queryKey: ["/api/bonus-requests/pending"], enabled, refetchInterval: 15000 });
}

export type RespinAsk = { spinId: string; childId: number; text: string; createdAt: string; childName: string | null };

/** Kids asking to respin a locked-in Good spin. */
export function useRespinRequests(enabled: boolean) {
  return useQuery<RespinAsk[]>({ queryKey: ["/api/respin-requests/pending"], enabled, refetchInterval: 15000 });
}

/** Parent's inbox of prizes their kids asked to keep. Hidden when there's nothing to do. */
export default function ApprovalsInbox() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: requests = [] } = usePendingApprovals(true);
  const { data: asks = [] } = useBonusRequests(true);
  const { data: respins = [] } = useRespinRequests(true);
  const { data: trades = [] } = useTradeRequests(true);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["pendingSpinRequests"] });
    queryClient.invalidateQueries({ queryKey: ["/api/pending"] });
    queryClient.invalidateQueries({ queryKey: ["/api/children"] });
    queryClient.invalidateQueries({ queryKey: ["/api/bonus-requests/pending"] });
    queryClient.invalidateQueries({ queryKey: ["/api/respin-requests/pending"] });
    queryClient.invalidateQueries({ queryKey: ["/api/trade-requests/pending"] });
  };

  const decideTrade = useMutation({
    mutationFn: ({ id, yes }: { id: number; yes: boolean }) => apiRequest("POST", `/api/trade-requests/${id}/${yes ? "approve" : "reject"}`),
    onSuccess: (_r, { yes }) => {
      refresh();
      toast({ title: yes ? "Trade done 🎉" : "Not this time", description: yes ? "Those prizes are off their list, and they have a new spin." : "Their prizes stay on their list." });
    },
    onError: (error) => {
      refresh();
      toast({ title: "Couldn't update", description: errorMessage(error), variant: "destructive" });
    },
  });

  const decideRespin = useMutation({
    mutationFn: ({ id, yes }: { id: string; yes: boolean }) => apiRequest("POST", `/api/spins/${id}/respin/${yes ? "approve" : "reject"}`),
    onSuccess: (_r, { yes }) => {
      refresh();
      toast({ title: yes ? "Respin OK'd 🎡" : "Spin stays as is", description: yes ? "They can spin the Good wheel again." : "We'll let them know." });
    },
    onError: (error) => {
      refresh();
      toast({ title: "Couldn't update", description: errorMessage(error), variant: "destructive" });
    },
  });

  const decide = useMutation({
    mutationFn: ({ id, yes }: { id: number; yes: boolean }) => apiRequest("POST", `/api/bonus-requests/${id}/${yes ? "approve" : "reject"}`),
    onSuccess: (_r, { yes }) => {
      refresh();
      toast({ title: yes ? "Bonus spin given 🎉" : "Not this time", description: yes ? "They can spin the Good wheel now." : "We'll let them know." });
    },
    onError: (error) => {
      refresh();
      toast({ title: "Couldn't update", description: errorMessage(error), variant: "destructive" });
    },
  });

  const approve = useMutation({
    mutationFn: (id: number) => spinRequestService.approveRequest(id),
    onSuccess: () => {
      refresh();
      toast({ title: "Approved", description: "It's on their list now." });
    },
    onError: (error) => {
      refresh();
      toast({ title: "Couldn't approve", description: errorMessage(error), variant: "destructive" });
    },
  });

  const reject = useMutation({
    mutationFn: (id: number) => spinRequestService.rejectRequest(id),
    onSuccess: () => {
      refresh();
      toast({ title: "Not approved", description: "They keep the spin and can try again." });
    },
    onError: (error) => {
      refresh();
      toast({ title: "Couldn't update", description: errorMessage(error), variant: "destructive" });
    },
  });

  if (requests.length === 0 && asks.length === 0 && respins.length === 0 && trades.length === 0) return null;
  const busy = approve.isPending || reject.isPending || decide.isPending || decideRespin.isPending || decideTrade.isPending;

  return (
    <section id="needs-ok" aria-labelledby="approvals-heading" className="mb-8 animate-rise scroll-mt-24">
      <div className="mb-3 flex items-center gap-2">
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-60 motion-reduce:hidden" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-500" />
        </span>
        <h2 id="approvals-heading" className="text-lg font-bold">
          Needs your OK <span className="text-muted-foreground font-semibold" data-testid="badge-approvals-inline">({requests.length + asks.length + respins.length + trades.length})</span>
        </h2>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {trades.map((t) => (
          <article key={`trade-${t.id}`} className="surface p-5" data-testid={`card-trade-${t.id}`}>
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-reward-soft text-amber-600">
                <Repeat className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-muted-foreground">
                  <span className="font-semibold text-foreground">{t.childName || "Your child"}</span> wants to trade {t.itemTexts.length} prize{t.itemTexts.length === 1 ? "" : "s"} for a new spin
                  <span className="ml-1">· {formatDistanceToNow(new Date(t.createdAt), { addSuffix: true })}</span>
                </p>
                <ul className="mt-2 space-y-1">
                  {t.itemTexts.map((text, i) => (
                    <li key={i} className="flex items-center gap-2 rounded-xl bg-muted px-3 py-1.5 text-sm font-semibold"><Gift className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />{text}</li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => decideTrade.mutate({ id: t.id, yes: false })} disabled={busy} data-testid={`button-trade-no-${t.id}`}>
                Not now
              </Button>
              <Button className="bg-success text-success-foreground hover:bg-success/90 shadow-success/30" onClick={() => decideTrade.mutate({ id: t.id, yes: true })} disabled={busy} data-testid={`button-trade-yes-${t.id}`}>
                <Repeat aria-hidden="true" /> Trade
              </Button>
            </div>
          </article>
        ))}
        {respins.map((r) => (
          <article key={`respin-${r.spinId}`} className="surface p-5" data-testid={`card-respin-${r.spinId}`}>
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-reward-soft text-amber-600">
                <RotateCcw className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-muted-foreground">
                  <span className="font-semibold text-foreground">{r.childName || "Your child"}</span> wants to respin
                  <span className="ml-1">· {formatDistanceToNow(new Date(r.createdAt), { addSuffix: true })}</span>
                </p>
                <p className="mt-0.5 text-sm">They landed on <span className="font-bold">{r.text}</span></p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => decideRespin.mutate({ id: r.spinId, yes: false })} disabled={busy} data-testid={`button-respin-no-${r.spinId}`}>
                No respin
              </Button>
              <Button className="bg-success text-success-foreground hover:bg-success/90 shadow-success/30" onClick={() => decideRespin.mutate({ id: r.spinId, yes: true })} disabled={busy} data-testid={`button-respin-yes-${r.spinId}`}>
                <RotateCcw aria-hidden="true" /> Let them respin
              </Button>
            </div>
          </article>
        ))}
        {asks.map((a) => (
          <article key={`bonus-${a.id}`} className="surface p-5" data-testid={`card-bonus-${a.id}`}>
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-reward-soft text-amber-600">
                <Sparkles className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-muted-foreground">
                  <span className="font-semibold text-foreground">{a.childName || "Your child"}</span> is asking for a bonus spin
                  <span className="ml-1">· {formatDistanceToNow(new Date(a.createdAt), { addSuffix: true })}</span>
                </p>
                <p className="mt-2 rounded-xl bg-muted px-3 py-2 text-base font-semibold">"{a.reason}"</p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => decide.mutate({ id: a.id, yes: false })} disabled={busy} data-testid={`button-bonus-no-${a.id}`}>
                Not now
              </Button>
              <Button className="bg-success text-success-foreground hover:bg-success/90 shadow-success/30" onClick={() => decide.mutate({ id: a.id, yes: true })} disabled={busy} data-testid={`button-bonus-yes-${a.id}`}>
                <Sparkles aria-hidden="true" /> Give a spin
              </Button>
            </div>
          </article>
        ))}
        {requests.map((r: any) => (
          <article key={r.id} className="surface p-5" data-testid={`card-request-${r.id}`}>
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-reward-soft text-amber-600">
                <Gift className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-muted-foreground">
                  <span className="font-semibold text-foreground">{r.childName || "Your child"}</span> won
                  <span className="ml-1">· {formatDistanceToNow(new Date(r.requestedAt), { addSuffix: true })}</span>
                </p>
                <p className="mt-0.5 text-lg font-bold leading-snug">{r.consequenceText || "A prize"}</p>
                {r.description && (
                  <p className="mt-2 rounded-xl bg-muted px-3 py-2 text-sm">"{r.description}"</p>
                )}
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => reject.mutate(r.id)} disabled={busy} data-testid={`button-reject-${r.id}`}>
                Not now
              </Button>
              <Button className="bg-success text-success-foreground hover:bg-success/90 shadow-success/30" onClick={() => approve.mutate(r.id)} disabled={busy} data-testid={`button-approve-${r.id}`}>
                <Check aria-hidden="true" /> Approve
              </Button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
