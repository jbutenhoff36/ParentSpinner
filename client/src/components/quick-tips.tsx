import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Disc3, Inbox, ListChecks, Settings2, Sparkles, UserRound, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import type { Me } from "@/lib/api";
import { cn } from "@/lib/utils";

type Tip = { icon: LucideIcon; title: string; text: string };

const PARENT_TIPS: Tip[] = [
  { icon: CalendarCheck, title: "Log good days", text: "On Home, tap Good day on a kid's card. Missed one? Tap that day in their last week. Enough good days earn a spin on the Good wheel." },
  { icon: Disc3, title: "Spin the wheels", text: "Open Spin to spin for a reward, or the Bad and Big Bad wheels when something goes wrong. What it lands on goes on the kid's to-do list." },
  { icon: Inbox, title: "Answer requests", text: "Kids can send you a prize, ask for a respin, a bonus spin or a trade. These wait under Needs your OK on Home." },
  { icon: UserRound, title: "Tap a kid's picture", text: "Tap a kid's picture for more: edit their name or photo, set their password, give a Bad or Big Bad spin, or change their counts." },
  { icon: Settings2, title: "Make it yours", text: "In Setup, change what's on each wheel, how many good days earn a spin, and invite another parent or guardian." },
];

const KID_TIPS: Tip[] = [
  { icon: CalendarCheck, title: "Earn spins", text: "Each good day your parent logs fills your ring. When it's full, you've earned a spin." },
  { icon: Disc3, title: "Spin for a prize", text: "Tap Spin when you have one. Your prize is locked in, so send it to your parent or ask for a respin." },
  { icon: Sparkles, title: "Ask for more", text: "Did something great? Ask for a bonus spin on Home, or trade prizes you haven't used for a new spin." },
  { icon: ListChecks, title: "Check your list", text: "My list shows your prizes and chores. Your parent marks them done." },
];

/** A few quick tips on how to use the app. Shown once after the first sign-in, and any time from the account menu. */
export function QuickTipsDialog({ open, onOpenChange, me }: { open: boolean; onOpenChange: (o: boolean) => void; me: Me }) {
  const qc = useQueryClient();
  const tips = me.role === "child" ? KID_TIPS : PARENT_TIPS;
  const [i, setI] = useState(0);
  const seen = useMutation({
    mutationFn: () => apiRequest("POST", "/api/auth/tips-seen"),
    onSuccess: () => qc.setQueryData(["/api/auth/me"], (old: Me | null | undefined) => (old ? { ...old, tipsSeen: true } : old)),
  });
  const close = () => {
    if (!me.tipsSeen) seen.mutate();
    onOpenChange(false);
    setI(0);
  };
  const tip = tips[i];
  const Icon = tip.icon;
  const last = i === tips.length - 1;
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-sm" data-testid="dialog-quick-tips">
        <DialogHeader>
          <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Icon className="h-6 w-6" />
          </div>
          <DialogTitle>{tip.title}</DialogTitle>
          <DialogDescription className="text-base">{tip.text}</DialogDescription>
        </DialogHeader>
        <div className="flex justify-center gap-1.5" aria-label={`Tip ${i + 1} of ${tips.length}`}>
          {tips.map((t, n) => (
            <span key={t.title} className={cn("h-1.5 rounded-full transition-all", n === i ? "w-5 bg-primary" : "w-1.5 bg-muted-foreground/30")} />
          ))}
        </div>
        <DialogFooter className="flex-row gap-2 sm:justify-between">
          <Button variant="ghost" onClick={close} data-testid="button-tips-skip">{last ? "Close" : "Skip"}</Button>
          <div className="ml-auto flex gap-2">
            {i > 0 && <Button variant="outline" onClick={() => setI(i - 1)}>Back</Button>}
            <Button onClick={() => (last ? close() : setI(i + 1))} data-testid="button-tips-next">{last ? "Got it" : "Next"}</Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
