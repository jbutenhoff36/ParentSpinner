import { useState, useCallback, useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearch } from "wouter";
import { Sparkles, Hourglass, Lock, Gift, Brush, Flame, ChevronDown } from "lucide-react";
import type { Consequence, ChildProfile, SpinRequest } from "@shared/schema";
import { PrizeWheel, type PrizeWheelHandle, type WheelSlice } from "@/components/ui/prize-wheel";
import { KidAvatar } from "@/components/kid-avatar";
import { ProgressRing } from "@/components/progress-ring";
import { ConfettiCelebration } from "@/components/ui/confetti-celebration";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { initAudioSystem, playWheelStart, playWheelLand, playWheelTick, stopHeartbeat, tickPitch } from "@/lib/sound-utils";
import { errorMessage, NO_SIGNAL, useChildren, useConfig, TYPE_META, type ConsequenceType, type Me } from "@/lib/api";
import { choiceKeys, choiceTab } from "@/lib/choice-keys";
import { cn } from "@/lib/utils";
import { isMercy, whatItMeans } from "@shared/wheel-items";
import { AskBonusSpin, BonusSpinDialog } from "@/components/bonus-spin";
import { GoalRestartNote } from "@/components/family-goal";
import { useAssignedSpins, spinWord } from "@/components/assigned-spins";

type SpinResult = { id: number | null; text: string; type: string; section: number };
type ServerSpin = { spinId: string; type: string; section: number; consequence: SpinResult; locked?: boolean };
/** A kid's Good spin that landed and is locked in until it's sent or a parent OKs a respin. */
type LockedSpin = ServerSpin & { status: "open" | "respin_asked" };

/**
 * Wheel colors say what kind of spin it is: Good is bright candy colors,
 * Bad is gloomy grays and slate, Big Bad is black and red.
 * `odd` fills the last slice when the count would put two matching colors side by side.
 */
const PALETTES: Record<ConsequenceType, { colors: string[]; text: string; odd?: string }> = {
  good: { colors: ["#FFC93C", "#FF8F5E", "#FF7AA8", "#B794FF", "#5EC8FF", "#4FDC9A"], text: "#1A1436" },
  bad: { colors: ["#AEBBCB", "#7F93AD", "#CDC8BD", "#8FA394", "#B9C4D2", "#9A96B0"], text: "#0E1420" },
  fighting: { colors: ["#C8102E", "#161214"], text: "#FFFFFF", odd: "#6E0B17" },
};
const ICONS: Record<ConsequenceType, typeof Gift> = { good: Gift, bad: Brush, fighting: Flame };

/** Every choice on the wheel in full, since long ones are shortened on their slices. */
function WheelList({ options, isChild, wide, className }: { options: Consequence[]; isChild: boolean; wide?: boolean; className?: string }) {
  if (!options.length) return null;
  return (
    <details open className={cn("group w-full rounded-2xl border bg-card text-sm", className)} data-testid={wide ? "wheel-list-wide" : "wheel-list"}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-4 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        Everything on this wheel <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <ul className={cn("border-t px-4", wide ? "columns-2 gap-6 py-2" : "divide-y")}>
        {options.map((o) => {
          const hint = whatItMeans(o.text, isChild);
          return <li key={o.id} className={wide ? "break-inside-avoid py-1.5" : "py-2"}>{o.text}{hint && <span className="block text-muted-foreground">{hint}</span>}</li>;
        })}
      </ul>
    </details>
  );
}

export default function SpinPage({ me }: { me: Me }) {
  const isChild = me.role === "child";
  const search = new URLSearchParams(useSearch());
  const { toast } = useToast();
  const qc = useQueryClient();
  const wheelRef = useRef<PrizeWheelHandle>(null);
  const spinRef = useRef<ServerSpin | null>(null);

  const [type, setType] = useState<ConsequenceType>(() => {
    const t = search.get("type");
    return t === "bad" || t === "fighting" ? t : "good";
  });
  const [childId, setChildId] = useState<number | null>(() => Number(search.get("child")) || null);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<ServerSpin | null>(null);
  const [reason, setReason] = useState("");
  const [celebrate, setCelebrate] = useState(false);
  const [bonusOpen, setBonusOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  // Opening /spin?type=bad from a notification while already on this page switches the wheel.
  const searchType = search.get("type");
  const searchChild = Number(search.get("child")) || null;
  useEffect(() => {
    if (spinning) return;
    if (searchType === "good" || searchType === "bad" || searchType === "fighting") setType(searchType);
    if (searchChild) setChildId(searchChild);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchType, searchChild]);

  const { data: kids = [] } = useChildren();
  const { goodDaysRequired: goal } = useConfig();
  const { data: consequences = [], isPending: wheelLoading, isError: wheelFailed } = useQuery<Consequence[]>({ queryKey: ["/api/consequences"] });
  const { data: mine = [] } = useQuery<SpinRequest[]>({ queryKey: ["/api/spinrequests/mine"], enabled: isChild, refetchInterval: 15000 });
  // Bad / Big Bad spins a parent gave: kids spin these themselves.
  const { data: owedAll = [] } = useAssignedSpins();
  const { data: locked = null } = useQuery<LockedSpin | null>({ queryKey: ["/api/spins/locked"], enabled: isChild, refetchInterval: 15000 });

  // Kids spin for themselves; with one kid a parent doesn't need to pick
  useEffect(() => {
    if (isChild && kids[0]) setChildId(kids[0].id);
    else if (!childId && kids.length === 1) setChildId(kids[0].id);
  }, [isChild, kids, childId]);

  const kid: ChildProfile | undefined = kids.find((k) => k.id === childId);
  const options = consequences.filter((c) => c.type === type).sort((a, b) => a.section - b.section);
  const palette = PALETTES[type];
  const slices: WheelSlice[] = (options.length ? options.map((o) => o.text) : [wheelLoading || wheelFailed ? "" : "Add some in Setup"]).map((label, i, arr) => ({
    label,
    color: i === arr.length - 1 && arr.length > 1 && arr.length % palette.colors.length === 1
      ? palette.odd ?? palette.colors[(i + 1) % palette.colors.length]
      : palette.colors[i % palette.colors.length],
    textColor: palette.text,
  }));

  const waiting = isChild ? mine.filter((r) => r.status === "pending" && r.type === "good").length : 0;
  const waitingFor = isChild ? mine.find((r) => r.status === "pending" && r.type === "good")?.consequenceText : null;
  const spinsLeft = Math.max(0, (kid?.earnedSpins || 0) - waiting - (isChild && locked ? 1 : 0));
  const needsSpin = type === "good";
  const owed = owedAll.filter((a) => a.childId === kid?.id && a.type === type);
  const owedReasons = Array.from(new Set(owed.map((a) => a.reason).filter(Boolean)));
  // A kid sees the Bad wheels only when a parent gave them one to spin (or one is open now).
  const kidTypes = (["good", "bad", "fighting"] as ConsequenceType[]).filter((t) => t === "good" || t === type || owedAll.some((a) => a.type === t));
  const kidOwesSpin = !isChild || needsSpin || owed.length > 0;
  const lockedHere = isChild && needsSpin && !!locked;
  const lockedAt = lockedHere ? options.findIndex((o) => o.id === locked?.consequence.id) : -1;
  const canSpin = !!kid && options.length > 0 && !spinning && !result && (!needsSpin || spinsLeft > 0) && kidOwesSpin && !lockedHere;

  const refreshAll = () => {
    ["/api/pending", "/api/children", "/api/spinrequests/mine", "pendingSpinRequests", "/api/assigned-spins", "/api/spins/locked", "/api/family-goal"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  };

  const closeReveal = () => {
    setResult(null);
    setReason("");
    setCelebrate(false);
    spinRef.current = null;
  };

  const request = useMutation({
    mutationFn: (spinId: string) => apiRequest("POST", "/api/spinrequests", { spinId }),
    onSuccess: () => {
      refreshAll();
      toast({ title: "Sent! 📨", description: "Your parent will look at it soon." });
      closeReveal();
    },
    onError: (e) => toast({ title: "Couldn't send it", description: errorMessage(e), variant: "destructive" }),
  });

  const accept = useMutation({
    mutationFn: () => apiRequest("POST", `/api/spins/${result?.spinId}/accept`, { reason: reason.trim() || undefined }),
    onSuccess: () => {
      refreshAll();
      if (isMercy(result?.consequence.text)) toast({ title: "Lucky! No chore this time", description: `Nothing goes on ${kid?.name}'s list.` });
      else toast({ title: "Added to the list", description: `${kid?.name} will see it under To-dos.` });
      closeReveal();
    },
    onError: (e) => toast({ title: "Couldn't add it", description: errorMessage(e), variant: "destructive" }),
  });

  const respin = useMutation({
    mutationFn: (spinId: string) => apiRequest("POST", `/api/spins/${spinId}/respin-request`),
    onSuccess: () => {
      refreshAll();
      toast({ title: "Asked to spin again 📨", description: "If your parent says yes, you can spin again." });
      closeReveal();
    },
    onError: (e) => toast({ title: "Couldn't ask", description: errorMessage(e), variant: "destructive" }),
  });

  const explainBlocked = useCallback(() => {
    if (spinning || result) return;
    if (lockedHere) toast({ title: `You landed on "${locked?.consequence.text}"`, description: locked?.status === "respin_asked" ? "You asked to spin again. Waiting for your parent." : "Ask your parent for it, or ask to spin again. That unlocks your next spin." });
    else if (!kid) toast({ title: "Pick who this spin is for" });
    else if (!options.length && wheelFailed) toast({ title: "Couldn't load the wheel", description: NO_SIGNAL, variant: "destructive" });
    else if (!options.length && !wheelLoading) toast({ title: "This wheel is empty", description: "Add some to it in Setup." });
    else if (!kidOwesSpin) toast({ title: "Nothing to spin here", description: "You only spin this wheel when a parent gives you a spin." });
    else if (needsSpin && spinsLeft <= 0) {
      toast({
        title: "No spins yet",
        description: isChild
          ? waiting > 0 ? "Your last spin is waiting for your parent." : `Every ${goal} good days earns a spin. Keep going!`
          : `${kid.name} needs ${goal - kid.goodDayCount} more good day${goal - kid.goodDayCount === 1 ? "" : "s"} for a spin.`,
      });
    }
  }, [spinning, result, kid, options.length, needsSpin, spinsLeft, isChild, waiting, goal, toast, kidOwesSpin, lockedHere, locked]);

  const handleSpinEnd = useCallback(() => {
    const spin = spinRef.current;
    setSpinning(false);
    if (!spin) return;
    setResult(spin);
    setAnnouncement(`The wheel landed on ${spin.consequence.text}`);
    if (spin.type === "good") setCelebrate(true);
    else playWheelLand(spin.type, 0.5);
    // A kid's Bad spin is already on their list: refresh so the counts and list match.
    if (isChild) qc.invalidateQueries({ queryKey: ["/api/spins/locked"] });
    if (spin.locked) ["/api/pending", "/api/assigned-spins", "/api/children"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  }, [qc, isChild]);

  const handleSpinStart = useCallback(async (): Promise<number | null> => {
    initAudioSystem();
    setSpinning(true);
    setAnnouncement("Spinning…");
    playWheelStart(type, 0.3);
    try {
      const spin = await apiRequest<ServerSpin>("POST", "/api/spins", { type, childId: isChild ? undefined : childId });
      spinRef.current = spin;
      let index = options.findIndex((c) => c.id === spin.consequence.id);
      if (index === -1) index = options.findIndex((c) => c.section === spin.section);
      if (index === -1) {
        qc.invalidateQueries({ queryKey: ["/api/consequences"] });
        setTimeout(handleSpinEnd, 0);
        return null;
      }
      return index;
    } catch (e) {
      stopHeartbeat();
      setSpinning(false);
      setAnnouncement("");
      toast({ title: "Can't spin right now", description: errorMessage(e), variant: "destructive" });
      refreshAll();
      return null;
    }
  }, [type, isChild, childId, options.map((o) => o.id).join(","), toast, handleSpinEnd]);

  useEffect(closeReveal, [type, childId]);
  useEffect(() => stopHeartbeat, []);

  // With nothing to spin, the box above the wheel already says why and what to do, so no dead button under it.
  const showSpin = canSpin || spinning || !!result || !kid || !options.length;
  const inlineSpin = (canSpin || spinning || !!result) && (
    <Button className="hidden h-12 shrink-0 px-6 text-base font-extrabold short:inline-flex" onClick={() => wheelRef.current?.spin()} disabled={spinning} data-testid="button-spin-inline">
      {spinning ? "Spinning…" : "Spin!"}
    </Button>
  );
  const isGood = result?.type === "good";
  const lucky = isMercy(result?.consequence.text);
  const meaning = result ? whatItMeans(result.consequence.text, isChild) : null;
  const busy = accept.isPending || request.isPending || respin.isPending;
  const meta = TYPE_META[type];
  const spinLabel = !kid ? "Pick a kid first"
    : !options.length ? (wheelLoading ? "Getting the wheel…" : wheelFailed ? "Couldn't load the wheel" : "This wheel is empty")
    : lockedHere ? "Your prize is waiting"
    : needsSpin && spinsLeft <= 0 ? (waiting > 0 ? "Waiting for a parent" : "No spins yet")
    : !kidOwesSpin ? "No spins to do" : "Spin!";

  return (
    <div>
      <div aria-live="polite" className="sr-only">{announcement}</div>
      <h1 className={cn("mb-3 text-2xl font-extrabold leading-tight md:mb-6 md:text-3xl short:sr-only", !isChild && "sr-only md:not-sr-only")}>
        {isChild ? (needsSpin ? "Spin to win" : "Uh-oh. Time to spin") : meta.long}
      </h1>

      <div className="grid items-start gap-3 md:gap-6 lg:gap-8 lg:grid-cols-[1fr_minmax(0,360px)] xl:grid-cols-[1fr_minmax(0,400px)] xl:gap-12">
        {/* Controls */}
        <div className="order-1 min-w-0 space-y-2.5 md:space-y-4 lg:order-2 lg:space-y-5">
          {(!isChild || kidTypes.length > 1) && (
            <div className={cn("grid gap-1 rounded-2xl bg-muted p-1", (isChild ? kidTypes.length : 3) === 2 ? "grid-cols-2" : "grid-cols-3")} role="group" aria-label="Which wheel">
              {(isChild ? kidTypes : (["good", "bad", "fighting"] as ConsequenceType[])).map((t) => {
                const Icon = ICONS[t];
                return (
                  <button
                    key={t}
                    onClick={() => setType(t)}
                    disabled={spinning}
                    aria-pressed={type === t}
                    data-testid={`button-type-${t}`}
                    className={cn(
                      "flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold transition-all",
                      type === t ? "seg-on" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" /> {TYPE_META[t].label}
                  </button>
                );
              })}
            </div>
          )}

          {!isChild && (
            <div>
              <p className={cn("mb-2 font-bold", childId != null && "max-lg:sr-only")} aria-hidden="true">Who is this spin for?</p>
              {kids.length === 0 ? (
                <p className="text-sm text-muted-foreground">Add a kid on the Home screen first.</p>
              ) : (
                <div className="flex flex-wrap gap-2 short:gap-1.5" role="radiogroup" aria-label="Spin for" onKeyDown={choiceKeys}>
                  {kids.map((k, i) => (
                    <button
                      key={k.id}
                      type="button"
                      role="radio"
                      tabIndex={choiceTab(childId === k.id, i, childId != null)}
                      aria-checked={childId === k.id}
                      disabled={spinning}
                      onClick={() => setChildId(k.id)}
                      data-testid={`chip-child-${k.id}`}
                      className={cn(
                        "flex items-center gap-2 min-h-11 rounded-full border py-1 pl-1 pr-4 text-sm font-semibold transition-colors short:gap-1.5 short:pr-3",
                        childId === k.id ? "border-primary bg-secondary text-secondary-foreground" : "bg-card hover:bg-muted",
                      )}
                    >
                      <KidAvatar name={k.name} avatar={k.avatar} className="h-8 w-8 text-sm ring-0 short:h-6 short:w-6 short:text-xs" />
                      {k.name}
                      {needsSpin && k.earnedSpins > 0 && <span className="rounded-full bg-reward px-1.5 text-xs font-bold text-amber-950"><span className="sr-only">, spins ready: </span>{k.earnedSpins}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {kid && (
            <div className={cn("rounded-2xl px-3.5 py-2.5 short:py-2 lg:rounded-3xl lg:p-5", needsSpin ? "bg-reward-soft" : meta.soft)} data-testid="card-spin-status">
              {needsSpin ? (
                <div className="flex items-center gap-3">
                  <ProgressRing value={kid.goodDayCount} max={goal} size={48} stroke={5} label={`${kid.goodDayCount} of ${goal} good days`}>
                    <span className="text-sm font-extrabold tabular-nums">{kid.goodDayCount}/{goal}</span>
                  </ProgressRing>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold leading-snug" data-testid={spinsLeft > 0 ? "text-spins-available" : "text-no-spins"}>
                      {spinsLeft > 0 ? (
                        <><Sparkles className="mr-1 inline h-4 w-4 text-amber-600" />{isChild ? "You have" : `${kid.name} has`} {spinsLeft} spin{spinsLeft > 1 ? "s" : ""}!</>
                      ) : lockedHere ? (
                        <><Gift className="mr-1 inline h-4 w-4" />Your prize is waiting</>
                      ) : waiting > 0 ? (
                        <><Hourglass className="mr-1 inline h-4 w-4" />Waiting for your parent{waitingFor ? ` to OK "${waitingFor}"` : ""}</>
                      ) : (
                        <><Lock className="mr-1 inline h-4 w-4" />No spins yet</>
                      )}
                    </p>
                    <p className="text-sm text-muted-foreground short:hidden" data-testid="text-good-days">
                      {kid.goodDayCount} of {goal} good days toward the next one
                    </p>
                  </div>
                  {inlineSpin}
                </div>
              ) : null}
              {lockedHere && locked && (
                <div className="my-2 rounded-2xl bg-card p-3.5 md:p-4" data-testid="card-locked-spin">
                  <p className="text-sm text-muted-foreground">You landed on</p>
                  <p className="mt-0.5 text-lg font-extrabold leading-snug" data-testid="text-locked-prize">{locked.consequence.text}</p>
                  {locked.status === "respin_asked" ? (
                    <p className="mt-2 text-sm font-semibold" data-testid="text-respin-waiting"><Hourglass className="mr-1 inline h-4 w-4" />You asked to spin again. Waiting for your parent.</p>
                  ) : (
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <Button variant="outline" onClick={() => respin.mutate(locked.spinId)} disabled={respin.isPending} data-testid="button-locked-respin">Ask to spin again</Button>
                      <Button onClick={() => request.mutate(locked.spinId)} disabled={request.isPending} data-testid="button-locked-send">{request.isPending ? "Asking…" : "Keep it"}</Button>
                    </div>
                  )}
                  {spinsLeft > 0 && (
                    <p className="mt-2 text-sm text-muted-foreground">
                      {locked.status === "respin_asked" ? "You can spin again once they answer." : "Pick one, and your next spin unlocks."}
                    </p>
                  )}
                </div>
              )}
              {needsSpin && spinsLeft <= 0 && waiting === 0 && !lockedHere && (
                isChild
                  ? <AskBonusSpin className="my-2 h-auto min-h-11 w-full whitespace-normal py-2" />
                  : (
                    <Button variant="outline" className="my-2 w-full" onClick={() => setBonusOpen(true)} data-testid="button-spin-give-bonus">
                      <Sparkles /> Give {kid.name} a bonus spin
                    </Button>
                  )
              )}
              {!needsSpin && isChild && (
                <div className="flex items-center gap-3">
                <p className="min-w-0 flex-1 text-sm" data-testid="text-kid-owed">
                  {owed.length > 0 ? (
                    <><span className="font-bold">You have {spinWord(type as "bad" | "fighting", owed.length)} to do.</span>{owedReasons.length > 0 && <> For: {owedReasons.join(", ")}.</>} Whatever it lands on goes on your list.</>
                  ) : (
                    <span className="font-bold">All done. No {meta.label} spins left!</span>
                  )}
                </p>
                {inlineSpin}
                </div>
              )}
              {!needsSpin && !isChild && owed.length > 0 && (
                <p className="mb-2 text-sm font-bold">{kid.name} has {spinWord(type as "bad" | "fighting", owed.length)} from you waiting. Keeping this spin uses one up.</p>
              )}
              {!needsSpin && !isChild && (
                <div className="flex items-center gap-3">
                  <p className="min-w-0 flex-1 text-sm">You spin it here, and nothing is added until you tap Give it.{kid.childUserId ? ` To let ${kid.name} spin it, tap ${type === "fighting" ? "Big Bad" : "Bad spin"} on Home.` : ""}</p>
                  {inlineSpin}
                </div>
              )}
            </div>
          )}

          {showSpin && (
            <div className="hidden lg:block">
              <SpinButton canSpin={canSpin} spinning={spinning} label={spinLabel} onClick={() => wheelRef.current?.spin()} testId="button-spin" />
            </div>
          )}
          <WheelList options={options} isChild={isChild} wide className="hidden lg:block" />
        </div>

        {/* Wheel */}
        <div className="order-2 flex flex-col items-center lg:order-1">
          <div className={cn("w-full transition-opacity", canSpin || spinning || !kid || lockedHere ? "" : "opacity-80 saturate-[.75]")}>
            <PrizeWheel
              ref={wheelRef}
              slices={slices}
              canSpin={canSpin}
              pointAt={lockedAt >= 0 ? lockedAt : null}
              onBlocked={explainBlocked}
              onSpinStart={handleSpinStart}
              onSpinEnd={handleSpinEnd}
              onTick={() => playWheelTick(0.3, tickPitch(type))}
              onWeakSwipe={() => toast({ title: "Give it a bigger swipe! 💨", description: "Grab the arrow and flick it around to spin." })}
              ariaLabel={`${meta.long} with ${options.length} choices: ${options.map((o) => o.text).join(", ")}`}
            />
          </div>
          {/* Stays just above the tab bar, so it can always be reached however tall the phone is. Small phones have it beside the spin count instead once a kid is picked. */}
          {showSpin && (
            <div className={cn("sticky bottom-[calc(var(--tabs)+0.75rem)] z-10 mt-3 w-full max-w-sm lg:hidden", options.length > 0 && "short:hidden")}>
              <SpinButton canSpin={canSpin} spinning={spinning} label={spinLabel} onClick={() => wheelRef.current?.spin()} testId="button-spin-mobile" />
            </div>
          )}
          {canSpin && <p className="mt-2 text-center text-sm text-muted-foreground">Or grab the arrow and swipe it around</p>}
          <WheelList options={options} isChild={isChild} className="mt-3 max-w-sm lg:hidden" />
        </div>
      </div>

      {!isChild && <BonusSpinDialog open={bonusOpen} onOpenChange={setBonusOpen} kid={kid ?? null} />}
      <ConfettiCelebration active={celebrate} duration={4000} onComplete={() => setCelebrate(false)} />

      <Dialog open={!!result} onOpenChange={(o) => { if (!o && !busy) closeReveal(); }}>
        <DialogContent className="overflow-hidden p-0 sm:max-w-sm" data-testid="spin-result">
          <div className={cn("px-6 pb-6 pt-8 text-center", isGood ? "bg-gradient-to-b from-reward-soft to-card" : `bg-gradient-to-b from-muted to-card`)}>
            <div className={cn("mx-auto mb-4 flex h-16 w-16 animate-pop-in items-center justify-center rounded-3xl", isGood ? "bg-reward text-amber-950" : "bg-card text-foreground shadow-sm ring-1 ring-foreground/10")}>
              {isGood ? <Gift className="h-8 w-8" /> : type === "fighting" ? <Flame className="h-8 w-8" /> : <Brush className="h-8 w-8" />}
            </div>
            <DialogHeader className="space-y-1 text-center">
              <DialogTitle className="pr-0 text-center text-sm font-semibold uppercase tracking-wider text-muted-foreground">
                {isGood ? (isChild ? "You landed on" : `${kid?.name} landed on`) : lucky ? "Lucky spin" : type === "fighting" ? "Big Bad consequence" : "Bad consequence"}
              </DialogTitle>
              <DialogDescription className="sr-only">The result of this spin</DialogDescription>
            </DialogHeader>
            <p className="mt-1 text-3xl font-extrabold leading-tight" data-testid="text-spin-result">{result?.consequence.text}</p>
            {meaning && <p className="mt-2 text-sm text-muted-foreground">{meaning}</p>}
          </div>

          {result?.locked ? (
            <div className="grid gap-3 px-6 pb-6">
              <Button size="lg" onClick={closeReveal} data-testid="button-close-locked">OK</Button>
              <p className="text-center text-xs text-muted-foreground" data-testid="text-locked-note">{lucky ? "There's nothing to do for this one." : "It's on your list now."}</p>
            </div>
          ) : (
          <div className="grid gap-3 px-6 pb-6">
            {isChild ? (
              <>
              <p className="text-center text-sm text-muted-foreground">{isGood ? "If you keep it, a parent gives the last OK. Or ask to spin again and give this one back. It's saved, so you can choose later." : "Keep it, or ask to spin again and give this one back. It's saved, so you can choose later."}</p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" size="lg" onClick={() => result && respin.mutate(result.spinId)} disabled={busy} data-testid="button-ask-respin">Ask to spin again</Button>
                <Button size="lg" onClick={() => result && request.mutate(result.spinId)} disabled={busy} data-testid="button-accept-consequence">
                  {request.isPending ? "Asking…" : "Keep it"}
                </Button>
              </div>
              </>
            ) : (
              <>
                {!isGood && !lucky && <GoalRestartNote />}
                <div className="grid gap-2 text-left">
                  <Label htmlFor="keep-reason">What for? <span className="font-normal text-muted-foreground">(optional{kid?.childUserId ? `, ${kid.name} will see it` : ""})</span></Label>
                  <Input id="keep-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder={isGood ? "e.g. Great week at school" : "e.g. Didn't listen at bedtime"} data-testid="input-keep-reason" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" size="lg" onClick={closeReveal} disabled={busy} data-testid="button-reset">{isGood ? "Don't keep it" : "Let it go"}</Button>
                  <Button size="lg" onClick={() => accept.mutate()} disabled={busy} data-testid="button-accept-consequence">
                    {accept.isPending ? "Adding…" : isGood || lucky ? "Keep it" : "Give it"}
                  </Button>
                </div>
              </>
            )}
            {!isChild && (
              <p className="text-center text-xs text-muted-foreground">
                {lucky ? `Keep it, and nothing goes on ${kid?.name}'s list.` : `${isGood ? "Keep it" : "Give it"} adds it to ${kid?.name}'s to-dos.`}
              </p>
            )}
          </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SpinButton({ canSpin, spinning, label, onClick, testId }: { canSpin: boolean; spinning: boolean; label: string; onClick: () => void; testId: string }) {
  return (
    <Button
      size="lg"
      onClick={onClick}
      disabled={spinning}
      aria-disabled={!canSpin}
      data-testid={testId}
      className={cn("h-14 w-full text-lg md:h-16 font-extrabold", canSpin ? "shadow-lg shadow-primary/40" : !spinning && "border bg-muted text-muted-foreground shadow-none hover:bg-muted")}
    >
      {spinning ? "Spinning…" : label}
    </Button>
  );
}
