import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Hourglass, Sparkles } from "lucide-react";
import type { BonusRequest, ChildProfile } from "@shared/schema";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

const IDEAS = ["Did something kind on their own", "Helped without being asked", "Did a deal we made", "Great attitude today"];

/** Parent: give a kid a bonus Good spin any time (exceptional behavior, or a deal you made). */
export function BonusSpinDialog({ open, onOpenChange, kid }: { open: boolean; onOpenChange: (o: boolean) => void; kid: ChildProfile | null }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const give = useMutation({
    mutationFn: () => apiRequest("POST", `/api/children/${kid!.id}/bonus-spin`, { reason: reason.trim() || undefined }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/children"] });
      onOpenChange(false);
      setReason("");
      toast({ title: `${kid?.name} got a bonus spin! 🎉`, description: "They can spin the Good wheel now." });
    },
    onError: (e) => toast({ title: "Couldn't give the spin", description: errorMessage(e), variant: "destructive" }),
  });
  if (!kid) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="dialog-bonus-spin">
        <DialogHeader>
          <DialogTitle>Give {kid.name} a bonus spin</DialogTitle>
          <DialogDescription>For something exceptional, or a deal you made. It adds one Good wheel spin right away, on top of good days.</DialogDescription>
        </DialogHeader>
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); give.mutate(); }}>
          <div className="grid gap-1.5">
            <Label htmlFor="bonus-reason">What for? <span className="font-normal text-muted-foreground">(optional, {kid.name} will see it)</span></Label>
            <Input id="bonus-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="e.g. Cleaned the garage" data-testid="input-bonus-reason" />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {IDEAS.map((t) => (
              <button key={t} type="button" onClick={() => setReason(t)} className="rounded-full border bg-card min-h-10 px-3.5 text-sm font-semibold hover:bg-muted">{t}</button>
            ))}
          </div>
          <DialogFooter className="mt-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={give.isPending} data-testid="button-give-bonus">
              <Sparkles /> Give bonus spin
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Kid: ask a parent for a bonus spin. Shows "waiting" while one is pending. */
export function AskBonusSpin({ className, variant = "outline", tone = "default" }: { className?: string; variant?: ButtonProps["variant"]; tone?: "default" | "onColor" }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const { data: mine = [] } = useQuery<BonusRequest[]>({ queryKey: ["/api/bonus-requests/mine"], refetchInterval: 20000 });
  const pending = mine.find((r) => r.status === "pending");
  const ask = useMutation({
    mutationFn: () => apiRequest("POST", "/api/bonus-requests", { reason: reason.trim() }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/bonus-requests/mine"] });
      setOpen(false);
      setReason("");
      toast({ title: "Sent to your parent! 🤞", description: "You'll hear back when they answer." });
    },
    onError: (e) => toast({ title: "Couldn't send it", description: errorMessage(e), variant: "destructive" }),
  });

  if (pending) {
    return (
      <p className={cn("flex items-start gap-2 rounded-2xl px-4 py-3 text-sm font-semibold", tone === "onColor" ? "bg-white/15" : "bg-muted", className)} data-testid="text-bonus-waiting">
        <Hourglass className="mt-0.5 h-4 w-4 shrink-0" /> You asked for a bonus spin: "{pending.reason}". Waiting for your parent.
      </p>
    );
  }
  return (
    <>
      <Button variant={variant} className={className} onClick={() => setOpen(true)} data-testid="button-ask-bonus">
        <Sparkles /> Did something great? Ask for a bonus spin
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md" data-testid="dialog-ask-bonus">
          <DialogHeader>
            <DialogTitle>Ask for a bonus spin</DialogTitle>
            <DialogDescription>Tell your parent what you did. If they say yes, you get a spin on the Good wheel.</DialogDescription>
          </DialogHeader>
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (reason.trim()) ask.mutate(); }}>
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} rows={3} placeholder="I helped clean up after dinner without being asked" aria-label="What did you do?" data-testid="input-ask-reason" />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!reason.trim() || ask.isPending} data-testid="button-send-ask">Send to my parent</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
