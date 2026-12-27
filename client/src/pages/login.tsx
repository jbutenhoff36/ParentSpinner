import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ParentConsent } from "@/components/parent-consent";
import { AuthLayout, KidJoinFields, KidSignIn, rememberFamilyCode, ParentJoinFields, RolePicker, readInvite, savedFamilyCode, type ParentJoin, type Role } from "@/components/auth-parts";
import { GoogleG } from "@/components/google-g";
import { PasswordInput } from "@/components/ui/password-input";
import { apiRequest } from "@/lib/queryClient";
import { errorMessage, type Me, type Providers } from "@/lib/api";
import { startAppGoogleSignIn } from "@/lib/native-google";
import { cn } from "@/lib/utils";

export default function LoginPage() {
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  // An invite link (?kid=CODE or ?family=CODE) opens sign-up with the code filled in
  const [invite] = useState(() => (new URLSearchParams(window.location.search).has("kid") || new URLSearchParams(window.location.search).has("family") ? readInvite() : null));
  const [mode, setMode] = useState<"signin" | "signup">(() => (invite || new URLSearchParams(window.location.search).get("mode") === "signup" ? "signup" : "signin"));
  const [error, setError] = useState(() => new URLSearchParams(window.location.search).get("error") || "");
  const [role, setRole] = useState<Role>(() => (invite?.kind === "kid" || (mode === "signin" && savedFamilyCode()) ? "child" : "parent"));
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  // A few kids sign in with a username instead of the kid code
  const [kidUsername, setKidUsername] = useState(false);
  const kidSignIn = role === "child" && !kidUsername;
  const [join, setJoin] = useState<{ code: string; profileId: number | null; full?: boolean }>({ code: "", profileId: null });
  const [pjoin, setPjoin] = useState<ParentJoin>({ mode: "new", code: "", valid: true });
  const { data: providers, isPending: asking } = useQuery<Providers>({ queryKey: ["/api/auth/providers"] });

  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, "", "/login");
  }, []);

  const done = (user: Me) => {
    qc.clear();
    qc.setQueryData(["/api/auth/me"], user);
    qc.invalidateQueries({ queryKey: ["/api/auth/me"] });
    setLocation("/");
  };

  const signIn = useMutation({
    mutationFn: () => apiRequest<Me>("POST", "/api/auth/login", { username, password }),
    onSuccess: done,
    onError: (e) => setError(errorMessage(e)),
  });
  const signUp = useMutation({
    mutationFn: () =>
      apiRequest<Me>("POST", "/api/auth/register", {
        username: username.trim(), password, role, email: email.trim() || undefined,
        parentCode: role === "child" ? join.code : undefined,
        childProfileId: role === "child" ? join.profileId : undefined,
        guardianCode: role === "parent" && pjoin.mode === "join" ? pjoin.code : undefined,
        consent: role === "parent" ? consent : undefined,
      }),
    onSuccess: (user) => {
      if (role === "child") rememberFamilyCode(join.code);
      done(user);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const busy = signIn.isPending || signUp.isPending;
  const u = username.trim();
  const canSignUp = role === "parent"
    ? u.length >= 3 && password.length >= 8 && pjoin.valid && consent
    : (u === "" || u.length >= 3) && password.length >= 4 && !!join.profileId;

  // Says what is still needed, so a gray button is never a mystery.
  const missing = (role === "parent"
    ? [u.length < 3 && "a username (3 or more characters)", password.length < 8 && "a password (8 or more characters)", !pjoin.valid && "a working parent invite code", !consent && "the box above ticked"]
    : [!join.profileId && "your kid code and your name", !!join.profileId && password.length < 4 && "a PIN (4 or more numbers)", u !== "" && u.length < 3 && "a longer username"]
  ).filter((x): x is string => !!x);

  // Most parents use Google, most kids use the kid code, so each sees theirs first.
  const google = providers?.google && (
        <>
          {role === "child" && <OrLine>or</OrLine>}
          {providers.googleViaBrowser ? (
            <Button type="button" variant="outline" size="lg" className={cn("h-12 w-full text-[0.9375rem]", role === "parent" && "mt-4")} data-testid="button-google"
              onClick={() => { setError(""); startAppGoogleSignIn().catch(() => setError("Couldn't open Google sign-in. Please try again.")); }}>
              <GoogleG /> Continue with Google
            </Button>
          ) : (
            <Button asChild variant="outline" size="lg" className={cn("h-12 w-full text-[0.9375rem]", role === "parent" && "mt-4")} data-testid="button-google">
              <a href="/api/auth/google"><GoogleG /> Continue with Google</a>
            </Button>
          )}
          {role === "parent" && <OrLine>{mode === "signin" ? "or with a username" : "or without Google"}</OrLine>}
        </>
      );

  return (
    <AuthLayout>
      <h1 className="text-2xl font-extrabold md:text-3xl">{mode === "signin" ? "Welcome back" : "Create your account"}</h1>
      <p className="mt-1 text-muted-foreground">{mode === "signin" ? "Who's signing in?" : "Takes less than a minute. Who is it for?"}</p>

      <div className="mt-3"><RolePicker role={role} onChange={(r) => { setRole(r); setError(""); }} /></div>

      <div className="mt-3 grid grid-cols-2 gap-1 rounded-2xl bg-muted p-1">
        {(["signin", "signup"] as const).map((m) => (
          <button
            key={m} type="button" onClick={() => { setMode(m); setError(""); }} aria-pressed={mode === m}
            data-testid={`tab-${m}`}
            className={cn("min-h-11 rounded-xl text-sm font-semibold", mode === m ? "seg-on" : "text-muted-foreground")}
          >
            {m === "signin" ? "Sign in" : "Sign up"}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl bg-destructive/10 p-3 text-sm font-medium text-destructive" data-testid="text-auth-error">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </p>
      )}

      {role === "parent" && google}
      {/* Holds the Google button's place until it's here, so the boxes below don't move just as someone taps one. */}
      {role === "parent" && asking && <div className="invisible" aria-hidden="true"><div className="mt-4 h-12" /><OrLine>or</OrLine></div>}

      {mode === "signin" && kidSignIn ? (
        <div className="mt-5">
          <KidSignIn onSignedIn={done} onError={setError} />
          <button type="button" className="mt-2 min-h-11 w-full text-center text-sm font-semibold text-primary hover:underline" onClick={() => { setKidUsername(true); setError(""); }} data-testid="button-use-username">
            Sign in with a username instead
          </button>
        </div>
      ) : mode === "signin" ? (
        <form className={cn("grid gap-4", (role === "child" || (!asking && !providers?.google)) && "mt-5")} onSubmit={(e) => { e.preventDefault(); if (!u || !password) return setError("Type your username and password first."); setError(""); signIn.mutate(); }}>
          <div className="grid gap-2">
            <Label htmlFor="login-username">Username</Label>
            <Input id="login-username" name="username" autoComplete="username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="login-password">Password</Label>
            <PasswordInput id="login-password" name="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <Button type="submit" size="lg" className="mt-1 h-12" disabled={busy} data-testid="button-login">
            {signIn.isPending ? <Loader2 className="animate-spin" /> : "Sign in"}
          </Button>
          {role === "child" && (
            <button type="button" className="min-h-11 w-full text-center text-sm font-semibold text-primary hover:underline" onClick={() => { setKidUsername(false); setError(""); }} data-testid="button-use-kid-code">
              Use the kid code instead
            </button>
          )}
          <details className="group text-sm open:rounded-xl open:border open:bg-card open:p-3">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center font-semibold text-muted-foreground underline underline-offset-4 hover:text-foreground group-open:min-h-0 group-open:justify-start group-open:no-underline [&::-webkit-details-marker]:hidden">Forgot a password or PIN?</summary>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-muted-foreground">
              <li><span className="font-semibold text-foreground">Kids:</span> a parent can set a new one. On Home, tap More on your card.</li>
              {providers?.passwordReset && <li><span className="font-semibold text-foreground">Parents:</span> <Link href="/forgot" className="font-semibold text-primary underline" data-testid="link-forgot">get a link by email</Link> to choose a new password.</li>}
              {providers?.google && <li><span className="font-semibold text-foreground">Parents:</span> if you connected Google, tap Continue with Google.</li>}
              <li><span className="font-semibold text-foreground">{providers?.passwordReset ? "No email on your account?" : providers?.google ? "No Google?" : "Parents:"}</span> another parent in your family can invite you again from Setup, and you make a new login.</li>
            </ul>
          </details>
        </form>
      ) : (
        <form className={cn("grid gap-4", (role === "child" || (!asking && !providers?.google)) && "mt-5")} onSubmit={(e) => { e.preventDefault(); setError(""); if (canSignUp) signUp.mutate(); }}>
          {role === "child" && <KidJoinFields onSignIn={() => { setMode("signin"); setKidUsername(false); setError(""); }} onChange={setJoin} initialCode={invite?.kind === "kid" ? invite.code : ""} />}
          {role === "parent" && <ParentJoinFields onChange={setPjoin} initialCode={invite?.kind === "parent" ? invite.code : ""} />}
          {role === "child" ? join.profileId !== null && (
            <>
              <div className="grid gap-2">
                <Label htmlFor="register-password">Make a secret PIN</Label>
                <PasswordInput
                  id="register-password" what="PIN" inputMode="numeric" autoComplete="new-password" value={password}
                  onChange={(e) => setPassword(e.target.value)} placeholder="4 or more numbers" className="font-mono text-lg tracking-[0.3em]"
                  data-testid="input-kid-pin"
                />
                <p className="text-xs text-muted-foreground">Next time: type the kid code, tap your name, type your PIN. A password works too.</p>
              </div>
              <details className="group rounded-xl border border-border p-3 text-sm">
                <summary className="cursor-pointer font-semibold text-muted-foreground">More options (optional)</summary>
                <div className="mt-3 grid gap-3">
                  <div className="grid gap-2">
                    <Label htmlFor="register-username">Username <span className="font-normal text-muted-foreground">(we'll make one if blank)</span></Label>
                    <Input id="register-username" autoComplete="username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="At least 3 characters" />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="register-email">Email <span className="font-normal text-muted-foreground">(optional)</span></Label>
                    <Input id="register-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                  </div>
                </div>
              </details>
            </>
          ) : (
            <>
              <div className="grid gap-2">
                <Label htmlFor="register-username">Username</Label>
                <Input id="register-username" autoComplete="username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="At least 3 characters" />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="register-password">Password</Label>
                <PasswordInput id="register-password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="register-email">Email <span className="font-normal text-muted-foreground">(optional)</span></Label>
                <Input id="register-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                {providers?.passwordReset && <p className="text-xs text-muted-foreground">So you can get back in if you forget your password. Confirm it in Setup afterwards.</p>}
              </div>
              <ParentConsent checked={consent} onChange={setConsent} />
            </>
          )}
          {!(role === "child" && join.full) && <>
          <div id="signup-missing" role="status" className={cn("rounded-xl bg-muted px-3.5 py-3 text-sm", canSignUp && "sr-only")} data-testid="text-signup-missing">
            {missing.length > 0 ? (
              <>
                <p className="font-semibold">Still needed</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">{missing.map((x) => <li key={x}>{x.charAt(0).toUpperCase() + x.slice(1)}</li>)}</ul>
              </>
            ) : "Ready to go."}
          </div>
          <Button type="submit" size="lg" className="h-12" disabled={busy || !canSignUp} aria-describedby="signup-missing" data-testid="button-register">
            {signUp.isPending ? <Loader2 className="animate-spin" /> : role === "parent" ? (pjoin.mode === "join" ? "Join this family" : "Create family account") : "Join my family"}
          </Button>
          </>}
        </form>
      )}
      {role === "child" && !(mode === "signup" && join.full) && google}
    </AuthLayout>
  );
}

function OrLine({ children }: { children: React.ReactNode }) {
  return (
    <div className="my-4 flex items-center gap-3 text-xs text-muted-foreground">
      <span className="h-px flex-1 bg-border" /> {children} <span className="h-px flex-1 bg-border" />
    </div>
  );
}
