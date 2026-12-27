import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Gift, Brush, Flame, Minus, Plus, Trash2, Check, Pencil, X, Compass, SlidersHorizontal, Users, UserRound } from "lucide-react";
import type { Consequence } from "@shared/schema";
import { PageHeader } from "@/components/app-shell";
import { InviteCard } from "@/components/invite-card";
import { FamilyCard } from "@/components/family-card";
import { FamilyGoalCard } from "@/components/family-goal";
import { NotificationsSetting, NotifyPrefs } from "@/components/notifications-card";
import { RecoveryEmail } from "@/components/recovery-email";
import { DeleteAccountDialog } from "@/components/delete-account";
import { WheelIcon } from "@/components/wheel-icon";
import { WheelBalanceNotice } from "@/components/wheel-balance";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { GoogleG } from "@/components/google-g";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { errorMessage, useConfig, TYPE_META, TYPE_HELP, type ConsequenceType, type Me, type Providers } from "@/lib/api";
import { choiceKeys, choiceTab } from "@/lib/choice-keys";
import { useUndoRemove } from "@/hooks/use-undo-remove";
import { cn } from "@/lib/utils";

/** How many of a wheel's choices to list before "Show all". */
const WHEEL_PREVIEW = 6;
const ICONS: Record<ConsequenceType, typeof Gift> = { good: Gift, bad: Brush, fighting: Flame };

/** Setup shows one part at a time, so each is short. The address remembers which, and links to anything inside one open it. */
export default function SetupPage({ me }: { me: Me }) {
  const [part, setPart] = useState(() => PARTS.find((p) => `#${p.id}` === window.location.hash)?.id ?? PARTS[0].id);
  const parts = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = parts.current;
    if (!box) return;
    const open = (e: Event) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>("[data-part]")?.id;
      if (id) setPart(id);
    };
    const hash = () => { const p = PARTS.find((x) => `#${x.id}` === window.location.hash); if (p) setPart(p.id); };
    box.addEventListener("open-section", open);
    window.addEventListener("hashchange", hash);
    return () => {
      box.removeEventListener("open-section", open);
      window.removeEventListener("hashchange", hash);
    };
  }, []);
  const show = (id: string) => {
    setPart(id);
    window.history.replaceState(window.history.state, "", `#${id}`);
    window.scrollTo({ top: 0 });
  };
  return (
    <div>
      <PageHeader
        title="Setup"
        action={<Button variant="outline" size="sm" asChild data-testid="button-setup-guide"><Link href="/get-started"><Compass /> Setup guide</Link></Button>}
      />
      <div className="lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:items-start lg:gap-8">
        <nav aria-label="Parts of Setup" className="mb-4 grid grid-cols-4 gap-1.5 lg:sticky lg:top-[calc(var(--header)+1.5rem)] lg:grid-cols-1" data-testid="setup-jump">
          {PARTS.map((p) => (
            <a
              key={p.id} href={`#${p.id}`} onClick={(e) => { e.preventDefault(); show(p.id); }}
              aria-current={part === p.id ? "true" : undefined}
              className={cn("flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl border px-1 py-1.5 text-xs font-semibold lg:flex-row lg:justify-start lg:gap-2.5 lg:px-3 lg:text-sm",
                part === p.id ? "border-primary bg-secondary text-secondary-foreground" : "bg-card hover:bg-muted")}
            >
              <p.icon className="h-4 w-4 text-primary" aria-hidden="true" /> {p.label}
            </a>
          ))}
        </nav>
        <div ref={parts}>
          <div id="setup-wheels" data-part hidden={part !== "setup-wheels"} tabIndex={-1} className="scroll-mt-[60vh] outline-none"><WheelsEditor /></div>
          <div id="setup-rules" data-part hidden={part !== "setup-rules"} tabIndex={-1} className="scroll-mt-[60vh] space-y-4 outline-none md:space-y-6">
            <GoalCard />
            <TradeCard />
            <FamilyGoalCard />
          </div>
          <div id="setup-family" data-part hidden={part !== "setup-family"} tabIndex={-1} className="scroll-mt-[60vh] space-y-4 outline-none md:space-y-6">
            <InviteCard me={me} />
            <FamilyCard />
          </div>
          <div id="setup-account" data-part hidden={part !== "setup-account"} tabIndex={-1} className="scroll-mt-[60vh] outline-none"><AccountCard me={me} /></div>
        </div>
      </div>
    </div>
  );
}

const PARTS = [
  { id: "setup-wheels", label: "Wheels", icon: WheelIcon },
  { id: "setup-rules", label: "Rules", icon: SlidersHorizontal },
  { id: "setup-family", label: "Family", icon: Users },
  { id: "setup-account", label: "Account", icon: UserRound },
];

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="surface p-5 md:p-6">
      <h2 className="text-lg font-bold">{title}</h2>
      {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

export function WheelsEditor() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [type, setType] = useState<ConsequenceType>("good");
  const [newText, setNewText] = useState("");
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const { data: all = [] } = useQuery<Consequence[]>({ queryKey: ["/api/consequences"] });
  const { hidden, removeWithUndo } = useUndoRemove((id) => remove.mutateAsync(id));
  const list = all.filter((c) => c.type === type && !hidden.has(c.id)).sort((a, b) => a.section - b.section);
  // A full wheel is a long list on a phone, so show the start of it until they ask for the rest.
  const shown = showAll || list.length <= WHEEL_PREVIEW + 2 ? list : list.slice(0, WHEEL_PREVIEW);
  const refresh = () => qc.invalidateQueries({ queryKey: ["/api/consequences"] });

  const add = useMutation({
    mutationFn: () => apiRequest("POST", "/api/consequences", { text: newText.trim(), type }),
    onSuccess: () => {
      setNewText("");
      setShowAll(true);
      refresh();
    },
    onError: (e) => toast({ title: "Couldn't add it", description: errorMessage(e), variant: "destructive" }),
  });
  const save = useMutation({
    mutationFn: (v: { id: number; text: string }) => apiRequest("PUT", `/api/consequences/${v.id}`, { text: v.text.trim() }),
    onSuccess: () => {
      setEditing(null);
      refresh();
    },
    onError: (e) => toast({ title: "Couldn't save", description: errorMessage(e), variant: "destructive" }),
  });
  const remove = useMutation({
    mutationFn: (id: number) => apiRequest("DELETE", `/api/consequences/${id}`),
    onSettled: () => refresh(),
    onError: (e) => toast({ title: "Couldn't remove it", description: errorMessage(e), variant: "destructive" }),
  });

  return (
    <Section title="Wheels" description="What can land on each wheel. Changes show up on the next spin.">
      <div className="mb-4 grid grid-cols-3 gap-1 rounded-2xl bg-muted p-1" role="tablist" aria-label="Which wheel" onKeyDown={choiceKeys}>
        {(["good", "bad", "fighting"] as ConsequenceType[]).map((t, i) => {
          const Icon = ICONS[t];
          return (
            <button
              key={t} type="button" role="tab" id={`wheel-tab-${t}`} aria-controls="wheel-panel" tabIndex={choiceTab(type === t, i, true)} aria-selected={type === t} onClick={() => { setType(t); setEditing(null); setShowAll(false); }}
              data-testid={`tab-wheel-${t}`}
              className={cn("flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-semibold", type === t ? "seg-on" : "text-muted-foreground")}
            >
              <Icon className="h-4 w-4" aria-hidden="true" /> {TYPE_META[t].label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id="wheel-panel" aria-labelledby={`wheel-tab-${type}`}>
      <p className="mb-3 text-sm text-muted-foreground" data-testid="text-wheel-help">{TYPE_HELP[type]}</p>
      {type !== "fighting" && <WheelBalanceNotice className="mb-4" />}
      <p className="eyebrow mb-2">{list.length} on this wheel</p>
      <ul className="divide-y rounded-2xl border" data-testid="wheel-items">
        {shown.map((c) => (
          <li key={c.id} className="flex items-center gap-2 px-3 py-2">
            {editing?.id === c.id ? (
              <form className="flex flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (editing.text.trim()) save.mutate(editing); }}>
                <Input value={editing.text} onChange={(e) => setEditing({ id: c.id, text: e.target.value })} className="h-10" maxLength={200} autoFocus aria-label="Prize text" />
                <Button type="submit" size="icon-sm" className="shrink-0" aria-label="Save"><Check /></Button>
                <Button type="button" variant="ghost" size="icon-sm" className="shrink-0" aria-label="Cancel" onClick={() => setEditing(null)}><X /></Button>
              </form>
            ) : (
              <>
                <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", TYPE_META[type].tone)} aria-hidden="true" />
                <span className="flex-1 py-1.5 font-medium">{c.text}</span>
                <Button variant="ghost" size="icon-sm" aria-label={`Edit ${c.text}`} onClick={() => setEditing({ id: c.id, text: c.text })}><Pencil /></Button>
                <Button variant="ghost" size="icon-sm" aria-label={`Remove ${c.text}`} onClick={() => removeWithUndo(c.id, c.text)}><Trash2 /></Button>
              </>
            )}
          </li>
        ))}
        {shown.length < list.length && (
          <li className="p-1">
            <Button type="button" variant="ghost" className="w-full" onClick={(e) => {
              const listEl = e.currentTarget.closest("ul");
              setShowAll(true);
              // Keep the keyboard where it was: on the first choice that just appeared.
              requestAnimationFrame(() => listEl?.children[WHEEL_PREVIEW]?.querySelector("button")?.focus());
            }} data-testid="button-show-all-items">Show all {list.length}</Button>
          </li>
        )}
        {list.length === 0 && <li className="px-4 py-6 text-center text-sm text-muted-foreground">Nothing here yet. Add the first one below.</li>}
      </ul>

      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newText.trim()) add.mutate(); }}>
        <Input
          value={newText} onChange={(e) => setNewText(e.target.value)} maxLength={200}
          placeholder={type === "good" ? "New reward" : type === "bad" ? "New consequence" : "New big consequence"}
          aria-label={type === "good" ? "New reward" : type === "bad" ? "New consequence" : "New big consequence"} data-testid="input-new-consequence"
        />
        <Button type="submit" disabled={!newText.trim() || add.isPending || list.length >= 50} data-testid="button-add-consequence">
          <Plus /> Add
        </Button>
      </form>
      </div>
    </Section>
  );
}

/** In the setup guide there is no Save button: Next saves the number, so the guide can't lose it. */
export function GoalCard({ onPick }: { onPick?: (n: number) => void } = {}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { goodDaysRequired, data } = useConfig();
  const [goal, setGoal] = useState(goodDaysRequired);
  useEffect(() => setGoal(goodDaysRequired), [goodDaysRequired]);
  useEffect(() => onPick?.(goal), [goal]);
  const save = useMutation({
    mutationFn: (n: number) => apiRequest("POST", "/api/config", { goodDaysRequired: n }),
    onSuccess: (_r, n) => {
      qc.invalidateQueries({ queryKey: ["/api/config"] });
      qc.invalidateQueries({ queryKey: ["/api/children"] });
      toast({ title: "Saved", description: `Every ${n} good days now earns a spin.` });
    },
    onError: (e) => toast({ title: "Couldn't save", description: errorMessage(e), variant: "destructive" }),
  });
  return (
    <Section title="Good days for a spin" description="How many good days a kid needs to earn one spin on the Good wheel.">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 rounded-2xl border p-1.5">
          <Button variant="ghost" size="icon" onClick={() => setGoal(Math.max(1, goal - 1))} aria-label="Fewer days"><Minus /></Button>
          <span className="w-10 text-center text-2xl font-extrabold tabular-nums" data-testid="text-goal">{goal}</span>
          <Button variant="ghost" size="icon" onClick={() => setGoal(Math.min(30, goal + 1))} aria-label="More days"><Plus /></Button>
        </div>
        <span className="text-muted-foreground">good days</span>
        {!onPick && <Button className="ml-auto" disabled={goal === goodDaysRequired || !data || save.isPending} onClick={() => save.mutate(goal)} data-testid="button-save-goal">
          Save
        </Button>}
      </div>
      {goal < goodDaysRequired && (
        <p className="mt-3 text-sm text-muted-foreground">Kids who already have {goal} or more good days will get their spin right away.</p>
      )}
    </Section>
  );
}

export function TradeCard() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { tradeSpinsRequired, data } = useConfig();
  const [n, setN] = useState(tradeSpinsRequired);
  useEffect(() => setN(tradeSpinsRequired), [tradeSpinsRequired]);
  const save = useMutation({
    mutationFn: (v: number) => apiRequest("POST", "/api/config", { tradeSpinsRequired: v }),
    onSuccess: (_r, v) => {
      qc.invalidateQueries({ queryKey: ["/api/config"] });
      toast({ title: "Saved", description: `Kids can now trade ${v} Good prize${v === 1 ? "" : "s"} for a new spin.` });
    },
    onError: (e) => toast({ title: "Couldn't save", description: errorMessage(e), variant: "destructive" }),
  });
  return (
    <Section title="Trades" description="Kids can trade Good prizes they haven't used for one new Good spin. You approve each trade, and the traded prizes come off their list.">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 rounded-2xl border p-1.5">
          <Button variant="ghost" size="icon" onClick={() => setN(Math.max(1, n - 1))} aria-label="Fewer prizes"><Minus /></Button>
          <span className="w-10 text-center text-2xl font-extrabold tabular-nums" data-testid="text-trade-size">{n}</span>
          <Button variant="ghost" size="icon" onClick={() => setN(Math.min(20, n + 1))} aria-label="More prizes"><Plus /></Button>
        </div>
        <span className="text-muted-foreground">prizes for 1 new spin</span>
        <Button className="ml-auto" disabled={n === tradeSpinsRequired || !data || save.isPending} onClick={() => save.mutate(n)} data-testid="button-save-trade">
          Save
        </Button>
      </div>
    </Section>
  );
}

function AccountCard({ me }: { me: Me }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: providers } = useQuery<Providers>({ queryKey: ["/api/auth/providers"] });
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [deleting, setDeleting] = useState(false);
  const setPw = useMutation({
    mutationFn: () => apiRequest("POST", "/api/auth/password", { currentPassword: current || undefined, newPassword: next }),
    onSuccess: () => {
      setCurrent("");
      setNext("");
      qc.invalidateQueries({ queryKey: ["/api/auth/me"] });
      toast({ title: "Password saved", description: "Your other devices need to sign in again." });
    },
    onError: (e) => toast({ title: "Couldn't save password", description: errorMessage(e), variant: "destructive" }),
  });
  const unlink = useMutation({
    mutationFn: () => apiRequest("POST", "/api/auth/google/unlink"),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/auth/me"] });
      toast({ title: "Google disconnected" });
    },
    onError: (e) => toast({ title: "Couldn't disconnect", description: errorMessage(e), variant: "destructive" }),
  });

  return (
    <Section title="Your account" description={`Signed in as @${me.username}${me.email && !providers?.passwordReset ? ` · ${me.email}` : ""}`}>
      <div className="mb-4 grid gap-3"><NotificationsSetting /><NotifyPrefs me={me} /></div>
      {providers?.google && (
        <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl border p-4">
          <GoogleG />
          <div className="min-w-0 flex-1 basis-52">
            <p className="font-semibold">Sign in with Google</p>
            <p className="text-sm text-muted-foreground">{me.googleLinked ? "Connected" : "Connect it so you can still get in if you forget your password."}</p>
          </div>
          {me.googleLinked ? (
            <Button variant="outline" size="sm" disabled={!me.hasPassword || unlink.isPending} onClick={() => unlink.mutate()} title={me.hasPassword ? "" : "Set a password first"}>
              Disconnect
            </Button>
          ) : providers.googleViaBrowser ? (
            <p className="text-sm text-muted-foreground">Connect it on the KidSpin website</p>
          ) : (
            <Button variant="outline" size="sm" asChild data-testid="button-connect-google">
              <a href="/api/auth/google?mode=link">Connect</a>
            </Button>
          )}
        </div>
      )}
      <RecoveryEmail me={me} />
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); setPw.mutate(); }}>
        <p className="font-semibold">{me.hasPassword ? "Change password" : "Add a password"}</p>
        {me.hasPassword && (
          <div className="grid gap-2">
            <Label htmlFor="pw-current">Current password</Label>
            <PasswordInput id="pw-current" what="current password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>
        )}
        <div className="grid gap-2">
          <Label htmlFor="pw-new">New password</Label>
          <PasswordInput id="pw-new" what="new password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="At least 8 characters" />
        </div>
        <Button type="submit" variant="outline" className="justify-self-start" disabled={next.length < 8 || (me.hasPassword && !current) || setPw.isPending}>
          Save password
        </Button>
      </form>
      <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-destructive/40 p-4">
        <div className="min-w-0 flex-1 basis-52">
          <p className="font-semibold">Delete account</p>
          <p className="text-sm text-muted-foreground">
            {me.parentId == null
              ? "Deletes your account and everything in this family. Other parents have to leave first."
              : "Deletes your login. The family keeps its kids and history."}
          </p>
        </div>
        <Button variant="outline" size="sm" className="border-destructive/50 text-destructive hover:bg-destructive/10" onClick={() => setDeleting(true)} data-testid="button-delete-account">
          Delete
        </Button>
      </div>
      <DeleteAccountDialog open={deleting} onOpenChange={setDeleting} me={me} />
    </Section>
  );
}
