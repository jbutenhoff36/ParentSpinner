import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { errorMessage, NO_SIGNAL, type Me } from "@/lib/api";
import { Loader2, Users, Smile, Check } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { KidAvatar } from "@/components/kid-avatar";
import { BrandMark } from "@/components/brand-mark";
import { WheelArt } from "@/components/wheel-art";
import { ThemeMenu, ThemeToggle } from "@/components/theme-toggle";
import { PasswordInput } from "@/components/ui/password-input";
import { choiceKeys, choiceTab } from "@/lib/choice-keys";
import { APP_NAME, APP_TAGLINE } from "@/lib/brand";
import { cn } from "@/lib/utils";

/** A wrong code and "too many tries" (or a server hiccup) need different words, or people retype a code that was right. */
const codeProblem = (r: Response) => (r.status === 429 || r.status >= 500 ? "busy" : "bad");

export type Role = "parent" | "child";

export function RolePicker({ role, onChange }: { role: Role; onChange: (r: Role) => void }) {
  const opts: { value: Role; title: string; icon: typeof Users }[] = [
    { value: "parent", title: "I'm a parent", icon: Users },
    { value: "child", title: "I'm a kid", icon: Smile },
  ];
  return (
    <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Account type" onKeyDown={choiceKeys}>
      {opts.map((o) => (
        <button
          key={o.value} type="button" role="radio" aria-checked={role === o.value} tabIndex={role === o.value ? 0 : -1} onClick={() => onChange(o.value)}
          data-testid={`role-${o.value}`}
          className={cn(
            "flex min-h-14 items-center gap-2 rounded-2xl border-2 px-3 text-left transition-colors",
            role === o.value ? "border-primary bg-secondary" : "border-border bg-card hover:bg-muted",
          )}
        >
          <o.icon className={cn("h-6 w-6", role === o.value ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />
          <span className="min-w-0 flex-1 whitespace-nowrap font-bold">{o.title}</span>
          {role === o.value && <Check className="h-4 w-4 shrink-0 text-primary max-[389px]:hidden" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

type Profile = { id: number; name: string; avatar: string | null };

/** Kid sign-up: enter the parent code, then pick which kid you are. */
export function KidJoinFields({ onChange, onSignIn, initialCode = "" }: { onChange: (v: { code: string; profileId: number | null; full: boolean }) => void; onSignIn?: () => void; initialCode?: string }) {
  const [code, setCode] = useState(initialCode);
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [parentName, setParentName] = useState("");
  const [status, setStatus] = useState<"idle" | "checking" | "bad" | "busy" | "offline">("idle");
  const [picked, setPicked] = useState<number | null>(null);

  useEffect(() => {
    onChange({ code, profileId: picked, full: profiles?.length === 0 });
  }, [code, picked, profiles]);

  useEffect(() => {
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
    setPicked(null);
    if (clean.length < 6) {
      setProfiles(null);
      setStatus("idle");
      return;
    }
    let cancelled = false;
    setStatus("checking");
    fetch(`/api/auth/verify-parent-code?code=${encodeURIComponent(clean)}`)
      .then(async (r) => {
        if (cancelled) return;
        if (!r.ok) {
          setStatus(codeProblem(r));
          setProfiles(null);
          return;
        }
        const d = await r.json();
        setStatus("idle");
        setParentName(d.parentUsername);
        setProfiles(d.unlinkedChildProfiles || []);
        if (d.unlinkedChildProfiles?.length === 1) setPicked(d.unlinkedChildProfiles[0].id);
      })
      .catch(() => !cancelled && setStatus("offline"));
    return () => {
      cancelled = true;
    };
  }, [code]);

  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor="parent-code">Kid code</Label>
        <Input
          id="parent-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={8}
          placeholder="ABC123" autoCapitalize="characters" autoComplete="off" spellCheck={false}
          className="font-mono text-lg tracking-[0.3em] uppercase" data-testid="input-parent-code"
        />
        <p role="status" className={cn("text-xs", status === "bad" || status === "busy" || status === "offline" ? "text-destructive" : "text-muted-foreground")}>
          {status === "checking" ? <><Loader2 className="mr-1 inline h-3 w-3 animate-spin" />Checking…</>
            : status === "offline" ? NO_SIGNAL
            : status === "busy" ? "We couldn't check that code just now. Wait a few minutes and try again."
            : status === "bad" ? "That code doesn't match a family. Check with your parent."
            : profiles ? `Found ${parentName}'s family` : "Your parent can find it on their Home screen."}
        </p>
      </div>
      {profiles && (
        <div className="grid gap-2">
          <p id="which-kid" className="text-sm font-medium">Which one are you?</p>
          {profiles.length === 0 ? (
            <>
              <p className="rounded-xl bg-muted p-3 text-sm">Every kid in this family already has a login. If one is yours, sign in instead. If not, ask your parent to add you first.</p>
              {onSignIn && <Button type="button" size="lg" className="mt-1 h-12" onClick={() => { rememberFamilyCode(code); onSignIn(); }} data-testid="button-kid-signin-instead">Sign in instead</Button>}
            </>
          ) : (
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="which-kid" onKeyDown={choiceKeys}>
              {profiles.map((p, i) => (
                <button
                  key={p.id} type="button" role="radio" aria-checked={picked === p.id} tabIndex={choiceTab(picked === p.id, i, picked != null)} onClick={() => setPicked(p.id)}
                  data-testid={`profile-${p.id}`}
                  className={cn("flex items-center gap-2 rounded-full border-2 py-1 pl-1 pr-4 font-semibold", picked === p.id ? "border-primary bg-secondary" : "bg-card")}
                >
                  <KidAvatar name={p.name} avatar={p.avatar} className="h-9 w-9 text-sm ring-0" /> {p.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const FAMILY_CODE_KEY = "kidspin-family-code";
/** Remember the family code on this device so a kid only needs their PIN next time. */
export function rememberFamilyCode(code: string) {
  try {
    localStorage.setItem(FAMILY_CODE_KEY, code.toUpperCase().replace(/[^A-Z0-9]/g, ""));
  } catch {
    /* storage blocked */
  }
}
export function savedFamilyCode() {
  try {
    return localStorage.getItem(FAMILY_CODE_KEY) || "";
  } catch {
    return "";
  }
}

/** Kid sign-in: family code, tap your name, type your PIN. No username or email. */
export function KidSignIn({ onSignedIn, onError }: { onSignedIn: (u: Me) => void; onError: (msg: string) => void }) {
  const [code, setCode] = useState(savedFamilyCode);
  const [kids, setKids] = useState<Profile[] | null>(null);
  const [familyOf, setFamilyOf] = useState("");
  const [status, setStatus] = useState<"idle" | "checking" | "bad" | "busy" | "offline">("idle");
  const [picked, setPicked] = useState<number | null>(null);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "");

  useEffect(() => {
    setPicked(null);
    if (clean.length < 6) {
      setKids(null);
      setStatus("idle");
      return;
    }
    let cancelled = false;
    setStatus("checking");
    fetch(`/api/auth/family-kids?code=${encodeURIComponent(clean)}`)
      .then(async (r) => {
        if (cancelled) return;
        if (!r.ok) {
          setStatus(codeProblem(r));
          setKids(null);
          return;
        }
        const d = await r.json();
        setStatus("idle");
        setFamilyOf(d.familyOf);
        setKids(d.kids || []);
        if (d.kids?.length === 1) setPicked(d.kids[0].id);
      })
      .catch(() => !cancelled && setStatus("offline"));
    return () => {
      cancelled = true;
    };
  }, [clean]);

  // Ready to type the PIN, without the page jumping down past its own heading.
  useEffect(() => {
    if (picked) document.getElementById("kid-pin")?.focus({ preventScroll: true });
  }, [picked]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const need = clean.length < 6 || !kids ? "Type your kid code first." : !picked ? "Tap your name first." : !pin ? "Type your PIN first." : "";
    if (need) return onError(need);
    setBusy(true);
    onError("");
    try {
      const user = await apiRequest<Me>("POST", "/api/auth/kid-login", { code: clean, childProfileId: picked, pin });
      rememberFamilyCode(clean);
      onSignedIn(user);
    } catch (err) {
      onError(errorMessage(err));
      setPin("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <div className="grid gap-2">
        <Label htmlFor="kid-family-code">Kid code</Label>
        <Input
          id="kid-family-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={8}
          placeholder="ABC123" autoCapitalize="characters" autoComplete="off" spellCheck={false}
          className="font-mono text-lg tracking-[0.3em] uppercase" data-testid="input-kid-family-code"
        />
        <p role="status" className={cn("text-xs", status === "bad" || status === "busy" || status === "offline" ? "text-destructive" : "text-muted-foreground")}>
          {status === "checking" ? <><Loader2 className="mr-1 inline h-3 w-3 animate-spin" />Checking…</>
            : status === "offline" ? NO_SIGNAL
            : status === "busy" ? "We couldn't check that code just now. Wait a few minutes and try again."
            : status === "bad" ? "That code doesn't match a family. Check with your parent."
            : kids ? `${familyOf}'s family` : "The same code you used to join. Your parent has it."}
        </p>
      </div>
      {kids && (
        <div className="grid gap-2">
          <p id="which-kid" className="text-sm font-medium">Who's spinning?</p>
          {kids.length === 0 ? (
            <p className="rounded-xl bg-muted p-3 text-sm">No kids have joined yet. Tap Sign up, then "I'm a kid".</p>
          ) : (
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="which-kid" onKeyDown={choiceKeys}>
              {kids.map((p, i) => (
                <button
                  key={p.id} type="button" role="radio" aria-checked={picked === p.id} tabIndex={choiceTab(picked === p.id, i, picked != null)} onClick={() => setPicked(p.id)}
                  data-testid={`kid-signin-${p.id}`}
                  className={cn("flex items-center gap-2 rounded-full border-2 py-1 pl-1 pr-4 font-semibold", picked === p.id ? "border-primary bg-secondary" : "bg-card")}
                >
                  <KidAvatar name={p.name} avatar={p.avatar} className="h-9 w-9 text-sm ring-0" /> {p.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {picked && (
        <div className="grid gap-2">
          <Label htmlFor="kid-pin">Your PIN</Label>
          <PasswordInput
            what="PIN" id="kid-pin" inputMode="numeric" autoComplete="current-password" value={pin}
            onChange={(e) => setPin(e.target.value)} className="font-mono text-lg tracking-[0.3em]" data-testid="input-kid-signin-pin"
          />
          <p className="text-xs text-muted-foreground">Forgot it? Ask a parent. On their Home, they tap More on your card.</p>
        </div>
      )}
      <Button type="submit" size="lg" className="h-12" disabled={busy} data-testid="button-kid-login">
        {busy ? <Loader2 className="animate-spin" /> : "Let's go"}
      </Button>
    </form>
  );
}

export type ParentJoin = { mode: "new" | "join"; code: string; valid: boolean };

/** Parent sign-up: start a new family, or join one with a family invite code. */
export function ParentJoinFields({ onChange, initialCode = "" }: { onChange: (v: ParentJoin) => void; initialCode?: string }) {
  const [mode, setMode] = useState<"new" | "join">(initialCode ? "join" : "new");
  const [code, setCode] = useState(initialCode);
  const [status, setStatus] = useState<"idle" | "checking" | "bad" | "busy" | "offline" | "ok">("idle");
  const [familyOf, setFamilyOf] = useState("");
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "");

  useEffect(() => {
    onChange({ mode, code: clean, valid: mode === "new" || status === "ok" });
  }, [mode, clean, status]);

  useEffect(() => {
    if (mode !== "join" || clean.length < 8) {
      setStatus("idle");
      return;
    }
    let cancelled = false;
    setStatus("checking");
    fetch(`/api/auth/verify-guardian-code?code=${encodeURIComponent(clean)}`)
      .then(async (r) => {
        if (cancelled) return;
        const d = r.ok ? await r.json() : null;
        if (d?.valid) {
          setFamilyOf(d.familyOf);
          setStatus("ok");
        } else setStatus(codeProblem(r));
      })
      .catch(() => !cancelled && setStatus("offline"));
    return () => {
      cancelled = true;
    };
  }, [clean, mode]);

  const tab = (m: "new" | "join", label: string) => (
    <button
      type="button" role="radio" aria-checked={mode === m} tabIndex={mode === m ? 0 : -1} onClick={() => setMode(m)} data-testid={`parent-mode-${m}`}
      className={cn("flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition-colors", mode === m ? "seg-on" : "text-muted-foreground hover:text-foreground")}
    >
      {label}
    </button>
  );

  return (
    <div className="grid gap-3">
      <div className="flex gap-1 rounded-xl bg-muted p-1" role="radiogroup" aria-label="Family" onKeyDown={choiceKeys}>
        {tab("new", "Start a new family")}
        {tab("join", "Join a family")}
      </div>
      {mode === "join" && (
        <div className="grid gap-2">
          <Label htmlFor="guardian-code">Parent invite code</Label>
          <Input
            id="guardian-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={9}
            placeholder="ABCD-1234" autoCapitalize="characters" autoComplete="off" spellCheck={false}
            className="font-mono text-lg tracking-[0.2em] uppercase" data-testid="input-guardian-code"
          />
          <p role="status" className={cn("text-xs", status === "bad" || status === "busy" || status === "offline" ? "text-destructive" : status === "ok" ? "font-semibold text-primary" : "text-muted-foreground")} data-testid="text-guardian-status">
            {status === "checking" ? <><Loader2 className="mr-1 inline h-3 w-3 animate-spin" />Checking…</>
              : status === "offline" ? NO_SIGNAL
              : status === "busy" ? "We couldn't check that code just now. Wait a few minutes and try again."
              : status === "bad" ? "That code doesn't match a family. Ask for a fresh one."
              : status === "ok" ? `Joining ${familyOf}'s family as a parent`
              : "Another parent can find it under Setup, Family."}
          </p>
        </div>
      )}
    </div>
  );
}

/** Two-column layout for the sign-in screens. */
export function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-[100dvh] lg:grid-cols-[1.1fr_1fr]">
      <aside className="sticky top-0 hidden h-[100dvh] overflow-hidden bg-gradient-to-br from-[#5B3DF0] via-[#8B5CF6] to-[#EC4899] p-12 text-white lg:flex lg:flex-col">
        <div className="flex items-center gap-3 text-xl font-extrabold"><BrandMark className="h-10 w-10" /> {APP_NAME}</div>
        <div className="mt-[7vh] max-w-lg">
          <p className="text-3xl font-extrabold leading-tight tracking-tight xl:text-4xl"><span className="block">Good choices get rewards.</span> <span className="block">Bad choices get consequences.</span></p>
          <p className="mt-5 text-lg text-white/85">Turn your family's rules into wheels. Good days earn kids a spin for a reward, and misbehavior gets a fair spin for a consequence. Clear, consistent, and even a little fun.</p>
          <p className="mt-4 flex items-center gap-3 font-semibold"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/20"><Check className="h-4 w-4" aria-hidden="true" /></span>You decide who spins, and approve every prize.</p>
        </div>
        <div className="relative mt-10 min-h-0 flex-1"><WheelArt className="absolute left-1/2 top-0 w-[min(100%,34rem)] -translate-x-1/2 drop-shadow-2xl" /></div>
      </aside>
      <main className="screen relative flex flex-col items-center px-5 lg:justify-center">
        <ThemeToggle compact className="absolute right-4 top-4 hidden w-auto lg:flex" />
        <div className="mb-6 flex w-full max-w-sm items-center gap-3 md:mt-10 lg:hidden">
          <BrandMark className="h-12 w-12 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-xl font-extrabold leading-tight">{APP_NAME}</p>
            <p className="text-balance text-sm leading-snug text-muted-foreground short:hidden">{APP_TAGLINE}</p>
          </div>
          <ThemeMenu className="-mr-2 self-start" />
        </div>
        <div className="w-full max-w-sm lg:pt-8">{children}</div>
        <nav className="mt-auto flex pt-6 lg:mt-10 lg:pt-0 gap-2 text-xs text-muted-foreground" aria-label="Legal">
          <a href="/privacy" className="px-2 py-1.5 underline hover:text-foreground">Privacy</a>
          <a href="/terms" className="px-2 py-1.5 underline hover:text-foreground">Terms</a>
        </nav>
      </main>
    </div>
  );
}

/**
 * Invite links: /login?kid=CODE (a kid joining) or /login?family=CODE (a parent joining).
 * Kept for this browser tab so the code survives the trip through Google sign-in.
 */
export type Invite = { kind: "kid" | "parent"; code: string } | null;
const INVITE_KEY = "kidspin-invite";
export function readInvite(): Invite {
  const q = new URLSearchParams(window.location.search);
  const clean = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const kid = q.get("kid"), family = q.get("family");
  const found: Invite = kid ? { kind: "kid", code: clean(kid) } : family ? { kind: "parent", code: clean(family) } : null;
  try {
    if (found) sessionStorage.setItem(INVITE_KEY, JSON.stringify(found));
    else return JSON.parse(sessionStorage.getItem(INVITE_KEY) || "null");
  } catch {
    /* storage blocked */
  }
  return found;
}
