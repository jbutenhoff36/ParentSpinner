import { useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Brush, CalendarCheck, Check, Flame, Gift, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { KidAvatar } from "@/components/kid-avatar";
import { KidFormDialog } from "@/components/kid-dialogs";
import { InviteCard } from "@/components/invite-card";
import { FamilyCard } from "@/components/family-card";
import { useWheelBalance } from "@/components/wheel-balance";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { GoalCard, WheelsEditor } from "@/pages/setup";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { APP_NAME } from "@/lib/brand";
import { errorMessage, firstName, useChildren, useConfig, TYPE_META, TYPE_HELP, type ConsequenceType, type Me } from "@/lib/api";
import { cn } from "@/lib/utils";
import { WheelArt } from "@/components/wheel-art";

const WHEEL_ICON: Record<ConsequenceType, typeof Gift> = { good: Gift, bad: Brush, fighting: Flame };
const WHEEL_TILE: Record<ConsequenceType, string> = {
  good: "bg-reward-soft text-amber-700 dark:text-amber-300",
  bad: "bg-chore-soft text-sky-700 dark:text-sky-300",
  fighting: "bg-fight-soft text-rose-700 dark:text-rose-300",
};

type Step = { id: string; title: string };

/** First-time walkthrough for parents: how it works, kids, good days, wheels, invites. */
export default function GetStartedPage({ me }: { me: Me }) {
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  const { toast } = useToast();
  const starter = me.familyStarter !== false;
  const steps: Step[] = starter
    ? [
        { id: "how", title: "How it works" },
        { id: "kids", title: "Add your kids" },
        { id: "goal", title: "Good days" },
        { id: "wheels", title: "Your wheels" },
        { id: "invite", title: "Invite your family" },
      ]
    : [
        { id: "how", title: "How it works" },
        { id: "wheels", title: "Your wheels" },
      ];
  // The step is in the address, so Back on the phone or browser goes to the step before.
  const asked = Number(new URLSearchParams(useSearch()).get("step")) || 1;
  const i = Math.min(steps.length, Math.max(1, Math.trunc(asked))) - 1;
  const [warn, setWarn] = useState(false);
  const balance = useWheelBalance();
  const { goodDaysRequired, data: config } = useConfig();
  const { data: kidList } = useChildren();
  const noKids = kidList?.length === 0;
  const goal = useRef<number | null>(null);
  const step = steps[i];
  const last = i === steps.length - 1;

  const finish = useMutation({
    mutationFn: () => apiRequest("POST", "/api/auth/onboarding", { done: true }),
    onSuccess: (r: { onboardedAt: string | null }) => {
      qc.setQueryData(["/api/auth/me"], { ...me, onboardedAt: r.onboardedAt });
      setLocation("/");
    },
    onError: (e) => toast({ title: "Couldn't save", description: errorMessage(e), variant: "destructive" }),
  });

  const go = (n: number) => {
    setLocation(n === 0 ? "/get-started" : `/get-started?step=${n + 1}`);
    window.scrollTo({ top: 0 });
  };
  const saveGoal = useMutation({
    mutationFn: (n: number) => apiRequest("POST", "/api/config", { goodDaysRequired: n }),
    onSuccess: (_r, n) => {
      qc.invalidateQueries({ queryKey: ["/api/config"] });
      qc.invalidateQueries({ queryKey: ["/api/children"] });
      toast({ title: "Saved", description: `Every ${n} good day${n === 1 ? "" : "s"} now earns a spin.` });
      go(i + 1);
    },
    onError: (e) => toast({ title: "Couldn't save", description: errorMessage(e), variant: "destructive" }),
  });
  const next = () => {
    if (step.id === "goal" && config && goal.current != null && goal.current !== goodDaysRequired) {
      saveGoal.mutate(goal.current);
      return;
    }
    if (!last) {
      go(i + 1);
      return;
    }
    // Recommend, don't require: a heads-up if Good and Bad don't match.
    if (balance.ready && !balance.balanced) setWarn(true);
    else finish.mutate();
  };

  return (
    <div className="mx-auto flex max-w-2xl flex-col max-md:min-h-[calc(100dvh-var(--header)-1rem-1px)]" data-testid="page-get-started">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="eyebrow">Setup guide · Step {i + 1} of {steps.length}</p>
        <Button variant="ghost" size="sm" onClick={() => finish.mutate()} disabled={finish.isPending} data-testid="button-skip-guide">
          Skip for now
        </Button>
      </div>
      <ol className="-mt-2 mb-2 flex gap-1.5 md:mb-4" aria-label="Steps">
        {steps.map((s, n) => (
          <li key={s.id} className="flex-1">
            <button
              type="button" onClick={() => go(n)} aria-current={n === i ? "step" : undefined} aria-label={s.title}
              className="flex h-11 w-full items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className={cn("block h-2 w-full rounded-full transition-colors", n <= i ? "bg-primary" : "bg-foreground/20")} />
            </button>
          </li>
        ))}
      </ol>

      {step.id === "how" && <HowItWorks me={me} />}
      {step.id === "kids" && <KidsStep />}
      {step.id === "goal" && <GoalStep onPick={(n) => { goal.current = n; }} />}
      {step.id === "wheels" && <WheelsStep />}
      {step.id === "invite" && <InviteStep me={me} />}

      <div className="mt-auto pt-6" />
      <div className="sticky bottom-0 z-10 -mx-4 flex items-center gap-2 border-t bg-background/95 px-4 pb-[max(var(--bar-bottom),0.75rem)] pt-3 backdrop-blur">
        {i > 0 && (
          <Button variant="outline" size="lg" className="px-5 md:px-8" onClick={() => go(i - 1)} data-testid="button-guide-back">
            <ArrowLeft /> Back
          </Button>
        )}
        <Button size="lg" variant={step.id === "kids" && noKids ? "outline" : "default"} className="ml-auto min-w-0 px-5 md:px-8" onClick={next} disabled={finish.isPending || saveGoal.isPending} data-testid="button-guide-next">
          {last ? <>Finish setup <Check /></> : <>Next: {steps[i + 1].title} <ArrowRight /></>}
        </Button>
      </div>

      <AlertDialog open={warn} onOpenChange={setWarn}>
        <AlertDialogContent className="sm:max-w-sm" data-testid="dialog-balance-warning">
          <AlertDialogHeader>
            <AlertDialogTitle>Your wheels aren't even</AlertDialogTitle>
            <AlertDialogDescription>
              You have {balance.good} Good and {balance.bad} Bad. We recommend the same number of each so kids see the system as fair.
              You can finish now and even them out later in Setup.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full" onClick={() => finish.mutate()} data-testid="button-finish-anyway">
              Finish anyway
            </AlertDialogCancel>
            <AlertDialogAction
              className="rounded-full"
              onClick={() => go(steps.findIndex((s) => s.id === "wheels"))}
              data-testid="button-even-out"
            >
              Even them out
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function StepHeader({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-5">
      <h1 className="text-2xl font-extrabold leading-tight md:text-3xl">{title}</h1>
      {children && <div className="mt-2 text-muted-foreground">{children}</div>}
    </div>
  );
}

function HowItWorks({ me }: { me: Me }) {
  const { goodDaysRequired } = useConfig();
  return (
    <div>
      <StepHeader title={`Welcome to ${APP_NAME}, ${firstName(me)}!`}>
        One wheel for good behavior, two for bad. The wheel makes the call, so it feels fair.
      </StepHeader>
      <div className="relative mb-4 h-32 overflow-hidden rounded-3xl bg-gradient-to-br from-[#5B3DF0] via-[#8B5CF6] to-[#EC4899] short:hidden md:h-44" aria-hidden="true">
        <WheelArt className="absolute left-1/2 top-3 w-64 -translate-x-1/2 md:w-80" />
      </div>
      <div className="surface divide-y" data-testid="how-it-works">
        {(["good", "bad", "fighting"] as ConsequenceType[]).map((t) => {
          const Icon = WHEEL_ICON[t];
          return (
            <div key={t} className="flex items-start gap-4 p-4">
              <span className={cn("flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl", WHEEL_TILE[t])}>
                <Icon className="h-6 w-6" aria-hidden="true" />
              </span>
              <div>
                <p className="font-bold">{TYPE_META[t].long}</p>
                <p className="text-sm text-muted-foreground">{TYPE_HELP[t]}</p>
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Tip icon={CalendarCheck} title="Good days earn spins">
          Tap Good day when a kid earns it. Every {goodDaysRequired} good days gives them a spin on the Good wheel.
        </Tip>
        <Tip icon={Sparkles} title="You're always in charge">
          Kids only get a Bad spin when you give them one. You OK every prize they win, and you can take a waiting spin back.
        </Tip>
      </div>
    </div>
  );
}

function Tip({ icon: Icon, title, children }: { icon: typeof Gift; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-secondary/60 p-4">
      <p className="flex items-center gap-2 font-bold"><Icon className="h-4 w-4 text-primary" aria-hidden="true" /> {title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{children}</p>
    </div>
  );
}

function KidsStep() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: kids = [] } = useChildren();
  const [open, setOpen] = useState(false);
  const save = useMutation({
    mutationFn: (data: { name: string; avatar: string | null }) => apiRequest("POST", "/api/children", data),
    onSuccess: (_r, data) => {
      qc.invalidateQueries({ queryKey: ["/api/children"] });
      setOpen(false);
      toast({ title: `${data.name} added` });
    },
    onError: (e) => toast({ title: "Couldn't add", description: errorMessage(e), variant: "destructive" }),
  });
  return (
    <div>
      <StepHeader title="Add your kids">
        Each kid gets their own good-day progress and spins. One kid or five, it works the same way.
      </StepHeader>
      <div className="surface p-5">
        {kids.length > 0 ? (
          <ul className="grid gap-2" data-testid="guide-kids">
            {kids.map((k) => (
              <li key={k.id} className="flex items-center gap-3 rounded-2xl border px-3 py-2">
                <KidAvatar name={k.name} avatar={k.avatar} className="h-10 w-10" />
                <span className="font-semibold">{k.name}</span>
                <Check className="ml-auto h-5 w-5 text-primary" aria-label="Added" />
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-4 text-center text-muted-foreground">No kids yet. Add the first one.</p>
        )}
        <Button className="mt-4 w-full" variant={kids.length ? "outline" : "default"} size="lg" onClick={() => setOpen(true)} data-testid="button-guide-add-kid">
          <Plus /> {kids.length ? "Add another kid" : "Add a kid"}
        </Button>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">Kids can make their own login later with your kid code. You'll see it in the last step.</p>
      <KidFormDialog open={open} onOpenChange={setOpen} onSave={(d) => save.mutate(d)} saving={save.isPending} />
    </div>
  );
}

function GoalStep({ onPick }: { onPick: (n: number) => void }) {
  return (
    <div>
      <StepHeader title="How many good days earn a spin?">
        Most families pick 3 to 7. Fewer days suits younger kids. You can change it any time.
      </StepHeader>
      <GoalCard onPick={onPick} />
    </div>
  );
}

function WheelsStep() {
  return (
    <div>
      <StepHeader title="Make the wheels yours">
        We filled each wheel with ideas to start. Swap in rewards your kids love and consequences that fit your house.
      </StepHeader>
      <WheelsEditor />
    </div>
  );
}

function InviteStep({ me }: { me: Me }) {
  return (
    <div>
      <StepHeader title="Bring in the family">
        Share a code by text, email or any app you use. This step is optional, and the codes stay in Setup.
      </StepHeader>
      <div className="space-y-4">
        <InviteCard me={me} />
        <FamilyCard />
      </div>
    </div>
  );
}
