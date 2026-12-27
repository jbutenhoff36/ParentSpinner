import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { spinRequestService } from "@/lib/spin-request-service";
import { Brush, Check, ChevronRight, Gift, Repeat, RotateCcw, Sparkles } from "lucide-react";
import { useAnswerClaim, useDoneClaims } from "@/components/did-it";
import { useTradeRequests } from "@/components/trade-spin";
import { apiRequest } from "@/lib/queryClient";
import type { BonusRequest } from "@shared/schema";
import { ago, errorMessage, useChildren } from "@/lib/api";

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

  const claims = useDoneClaims(true);
  const answer = useAnswerClaim();
  const { data: kids = [] } = useChildren();
  const done = claims.map((c) => ({ ...c, childName: kids.find((k) => k.id === c.childId)?.name ?? null }));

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
      toast({ title: yes ? "They can spin again 🎡" : "Spin stays as is", description: yes ? "We'll let them know." : "We'll let them know." });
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

  const [all, setAll] = useState(false);
  const total = requests.length + asks.length + respins.length + trades.length + done.length;
  // A link to this part of Home (a notification, or a trade on To-dos) opens every request.
  const [section, setSection] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!section) return;
    const open = () => setAll(true);
    section.addEventListener("open-section", open);
    return () => section.removeEventListener("open-section", open);
  }, [section]);
  if (total === 0) return null;
  const busy = approve.isPending || reject.isPending || decide.isPending || decideRespin.isPending || decideTrade.isPending || answer.isPending;

  const cards = [
    ...done.map((d) => (
      <Ask
        key={`done-${d.id}`} testId={`card-did-it-${d.id}`} icon={Brush} kid={d.childName} at={d.kidDoneAt!} says="says this is done"
        no={{ label: "Not yet", onClick: () => answer.mutate({ id: d.id, yes: false }), testId: `button-did-it-no-${d.id}` }}
        yes={{ label: "Done", icon: Check, onClick: () => answer.mutate({ id: d.id, yes: true }), testId: `button-did-it-yes-${d.id}` }}
        busy={busy}
      >
        {d.text}
      </Ask>
    )),
    ...trades.map((t) => (
      <Ask
        key={`trade-${t.id}`} testId={`card-trade-${t.id}`} icon={Repeat} kid={t.childName} at={t.createdAt}
        says={`wants to trade ${t.itemTexts.length} prize${t.itemTexts.length === 1 ? "" : "s"} for a new spin`}
        no={{ label: "Say no", onClick: () => decideTrade.mutate({ id: t.id, yes: false }), testId: `button-trade-no-${t.id}` }}
        yes={{ label: "Trade", icon: Repeat, onClick: () => decideTrade.mutate({ id: t.id, yes: true }), testId: `button-trade-yes-${t.id}` }}
        busy={busy}
      >
        {t.itemTexts.join(", ")}
      </Ask>
    )),
    ...respins.map((r) => (
      <Ask
        key={`respin-${r.spinId}`} testId={`card-respin-${r.spinId}`} icon={RotateCcw} kid={r.childName} at={r.createdAt} says="wants to spin again instead of"
        no={{ label: "Say no", onClick: () => decideRespin.mutate({ id: r.spinId, yes: false }), testId: `button-respin-no-${r.spinId}` }}
        yes={{ label: "Allow", icon: RotateCcw, onClick: () => decideRespin.mutate({ id: r.spinId, yes: true }), testId: `button-respin-yes-${r.spinId}` }}
        busy={busy}
      >
        {r.text}
      </Ask>
    )),
    ...asks.map((a) => (
      <Ask
        key={`bonus-${a.id}`} testId={`card-bonus-${a.id}`} icon={Sparkles} kid={a.childName} at={a.createdAt} says="is asking for a bonus spin"
        no={{ label: "Say no", onClick: () => decide.mutate({ id: a.id, yes: false }), testId: `button-bonus-no-${a.id}` }}
        yes={{ label: "Give a spin", icon: Sparkles, onClick: () => decide.mutate({ id: a.id, yes: true }), testId: `button-bonus-yes-${a.id}` }}
        busy={busy}
      >
        "{a.reason}"
      </Ask>
    )),
    ...requests.map((r: any) => (
      <Ask
        key={r.id} testId={`card-request-${r.id}`} icon={Gift} kid={r.childName} at={r.requestedAt} says="won"
        no={{ label: "Say no", onClick: () => reject.mutate(r.id), testId: `button-reject-${r.id}` }}
        yes={{ label: "Approve", icon: Check, onClick: () => approve.mutate(r.id), testId: `button-approve-${r.id}` }}
        busy={busy}
      >
        {r.consequenceText || "A prize"}
        {r.description && <span className="block text-sm font-normal text-muted-foreground">"{r.description}"</span>}
      </Ask>
    )),
  ];
  const who = Array.from(new Set([...done, ...trades, ...respins, ...asks, ...requests].map((r: { childName?: string | null }) => r.childName || "Your child")));
  const dot = (
    <span className="relative flex h-2.5 w-2.5 shrink-0">
      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-60 motion-reduce:hidden" />
      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-500" />
    </span>
  );

  // Several wait behind one line, so the kids and their Good day button stay near the top.
  if (total > 1 && !all) {
    return (
      <section id="needs-ok" ref={setSection} aria-labelledby="approvals-heading" className="mb-4 animate-rise md:mb-6">
        <button
          type="button" aria-expanded={false} onClick={() => setAll(true)} data-testid="button-approvals-all"
          className="surface flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {dot}
          <span className="min-w-0 flex-1 leading-snug">
            <span id="approvals-heading" className="block font-bold">Needs your OK <span className="font-semibold text-muted-foreground" data-testid="badge-approvals-inline">({total})</span></span>
            <span className="block truncate text-sm text-muted-foreground">From {who.length > 2 ? `${who.slice(0, 2).join(", ")} and ${who.length - 2} more` : who.join(" and ")}</span>
          </span>
          <span className="flex shrink-0 items-center text-sm font-semibold text-primary">Review <ChevronRight className="h-4 w-4" aria-hidden="true" /></span>
        </button>
      </section>
    );
  }

  return (
    <section id="needs-ok" ref={setSection} aria-labelledby="approvals-heading" className="mb-6 animate-rise">
      <div className="mb-2 flex min-h-10 items-center gap-2">
        {dot}
        <h2 id="approvals-heading" className="text-lg font-bold">
          Needs your OK <span className="text-muted-foreground font-semibold" data-testid="badge-approvals-inline">({total})</span>
        </h2>
        {total > 1 && (
          <Button variant="ghost" size="sm" className="ml-auto text-primary" aria-expanded onClick={() => setAll(false)} data-testid="button-approvals-all">Hide</Button>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{cards}</div>
    </section>
  );
}

type Answer = { label: string; icon?: typeof Gift; onClick: () => void; testId: string };

/** One thing a kid is waiting on: what they want on top, no and yes below. */
function Ask({ icon: Icon, kid, says, at, children, no, yes, busy, testId }: {
  icon: typeof Gift; kid?: string | null; says: string; at: string | Date; children: ReactNode; no: Answer; yes: Answer; busy: boolean; testId: string;
}) {
  return (
    <article className="surface flex flex-col p-3.5 md:p-4" data-testid={testId}>
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-reward-soft text-amber-700 dark:text-amber-300">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-snug text-muted-foreground">
            <span className="font-semibold text-foreground">{kid || "Your child"}</span> {says} · {ago(at)}
          </p>
          <p className="mt-0.5 font-bold leading-snug [overflow-wrap:anywhere]">{children}</p>
        </div>
      </div>
      <div className="mt-auto grid grid-cols-2 gap-2 pt-3">
        <Button variant="outline" onClick={no.onClick} disabled={busy} aria-label={`${no.label}, ${kid || "your child"}`} data-testid={no.testId}>{no.label}</Button>
        <Button className="bg-success text-success-foreground shadow-success/30 hover:bg-success/90" onClick={yes.onClick} disabled={busy} aria-label={`${yes.label}, ${kid || "your child"}`} data-testid={yes.testId}>
          {yes.icon && <yes.icon aria-hidden="true" />} {yes.label}
        </Button>
      </div>
    </article>
  );
}
