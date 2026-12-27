import { useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Brush, Flame, X } from "lucide-react";
import type { AssignedSpin, ChildProfile } from "@shared/schema";
import { GoalRestartNote } from "@/components/family-goal";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { errorMessage, TYPE_META } from "@/lib/api";
import { cn } from "@/lib/utils";

export type BadType = "bad" | "fighting";
const ICON: Record<BadType, typeof Brush> = { bad: Brush, fighting: Flame };
const IDEAS: Record<BadType, string[]> = {
  bad: ["Didn't listen", "Talked back", "Didn't do a chore", "Left a mess"],
  fighting: ["Fighting", "Hitting", "Lying", "Being mean"],
};

/** Bad and Big Bad spins waiting to be spun: a kid's own, or (for a parent) the whole family's. */
export function useAssignedSpins(enabled = true) {
  return useQuery<AssignedSpin[]>({ queryKey: ["/api/assigned-spins"], enabled, refetchInterval: 20000 });
}

export function spinWord(type: BadType, n: number) {
  return `${n} ${TYPE_META[type].label} spin${n === 1 ? "" : "s"}`;
}

/** Parent: give a kid a Bad or Big Bad spin. They get a notification and spin it themselves. */
export function AssignSpinDialog({ open, onOpenChange, kid, initialType = "bad" }: {
  open: boolean; onOpenChange: (o: boolean) => void; kid: ChildProfile | null; initialType?: BadType;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [type, setType] = useState<BadType>(initialType);
  const [reason, setReason] = useState("");
  const give = useMutation({
    mutationFn: () => apiRequest("POST", `/api/children/${kid!.id}/assign-spin`, { type, reason: reason.trim() || undefined }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/assigned-spins"] });
      qc.invalidateQueries({ queryKey: ["/api/family-goal"] });
      onOpenChange(false);
      setReason("");
      toast({
        title: `${kid?.name} got a ${TYPE_META[type].label} spin`,
        description: kid?.childUserId ? "They'll get a notification and spin it themselves." : `${kid?.name} doesn't have a login yet, so spin it with them on the Spin screen.`,
      });
    },
    onError: (e) => toast({ title: "Couldn't give the spin", description: errorMessage(e), variant: "destructive" }),
  });
  if (!kid) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="dialog-assign-spin">
        <DialogHeader>
          <DialogTitle>Give {kid.name} a {TYPE_META[type].label} spin</DialogTitle>
          <DialogDescription>
            {kid.name} spins it from their own sign-in, and what it lands on goes on their list. To spin it yourself, use the Spin screen.
          </DialogDescription>
        </DialogHeader>
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); give.mutate(); }}>
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1" role="group" aria-label="Which wheel">
            {(["bad", "fighting"] as BadType[]).map((t) => {
              const Icon = ICON[t];
              return (
                <button
                  key={t} type="button" onClick={() => { setType(t); setReason(""); }} aria-pressed={type === t} data-testid={`button-assign-type-${t}`}
                  className={cn("flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-semibold transition-all",
                    type === t ? "seg-on" : "text-muted-foreground hover:text-foreground")}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" /> {TYPE_META[t].label}
                </button>
              );
            })}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="assign-reason">What for? <span className="font-normal text-muted-foreground">(optional, {kid.name} will see it)</span></Label>
            <Input id="assign-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="e.g. Didn't listen at bedtime" data-testid="input-assign-reason" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {IDEAS[type].map((t) => (
              <button key={t} type="button" onClick={() => setReason(t)} className="rounded-full border bg-card min-h-10 px-3.5 text-sm font-semibold hover:bg-muted">{t}</button>
            ))}
          </div>
          <GoalRestartNote />
          <DialogFooter className="mt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={give.isPending} className={type === "bad" ? "bg-sky-700 text-white hover:bg-sky-800" : "bg-rose-700 text-white hover:bg-rose-800"} data-testid="button-give-assigned">
              {type === "bad" ? <Brush /> : <Flame />} Give {TYPE_META[type].label} spin
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Parent, on a kid's card: the Bad spins still waiting, each with a way to take it back. */
export function WaitingBadSpins({ kid }: { kid: ChildProfile }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: all = [] } = useAssignedSpins();
  const mine = all.filter((a) => a.childId === kid.id);
  const takeBack = useMutation({
    mutationFn: (id: number) => apiRequest("DELETE", `/api/assigned-spins/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/assigned-spins"] });
      toast({ title: "Spin taken back" });
    },
    onError: (e) => toast({ title: "Couldn't take it back", description: errorMessage(e), variant: "destructive" }),
  });
  if (mine.length === 0) return null;
  return (
    <ul className="space-y-1.5" data-testid={`waiting-bad-spins-${kid.id}`}>
      {mine.map((a) => {
        const t = a.type as BadType;
        const Icon = ICON[t];
        return (
          <li key={a.id} className={cn("flex items-center gap-2 rounded-xl px-3 py-2 text-sm", TYPE_META[t].soft)}>
            <Icon className={cn("h-4 w-4 shrink-0", TYPE_META[t].text)} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{TYPE_META[t].label} spin waiting</span>
              {a.reason && <span className="block text-muted-foreground">{a.reason}</span>}
            </span>
            <button
              type="button" disabled={takeBack.isPending} onClick={() => takeBack.mutate(a.id)}
              className="flex items-center gap-1 min-h-10 rounded-full px-3 text-xs font-semibold text-muted-foreground hover:bg-card hover:text-foreground"
              aria-label={`Take back this ${TYPE_META[t].label} spin`} data-testid={`button-take-back-${a.id}`}
            >
              <X className="h-3.5 w-3.5" /> Take back
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Kid home: "You have a Bad spin to do", with the reason and a button to go spin it. */
export function KidBadSpinsCard() {
  const { data: waiting = [] } = useAssignedSpins();
  if (waiting.length === 0) return null;
  const types = (["fighting", "bad"] as BadType[]).filter((t) => waiting.some((a) => a.type === t));
  return (
    <section className="space-y-3" data-testid="card-kid-bad-spins">
      {types.map((t) => {
        const list = waiting.filter((a) => a.type === t);
        const Icon = ICON[t];
        const reasons = Array.from(new Set(list.map((a) => a.reason).filter(Boolean)));
        return (
          <div key={t} className={cn("surface flex items-center gap-4 p-5", t === "fighting" && "border-rose-300 dark:border-rose-900")}>
            <span className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl", TYPE_META[t].soft, TYPE_META[t].text)}>
              <Icon className="h-6 w-6" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-bold" data-testid={`text-kid-waiting-${t}`}>Uh-oh. You have {spinWord(t, list.length)} to do</p>
              {reasons.length > 0 && <p className="text-sm text-muted-foreground">For: {reasons.join(", ")}</p>}
            </div>
            <Button asChild variant="outline" className="shrink-0" data-testid={`button-go-spin-${t}`}>
              <Link href={`/spin?type=${t}`}>Spin it</Link>
            </Button>
          </div>
        );
      })}
    </section>
  );
}
