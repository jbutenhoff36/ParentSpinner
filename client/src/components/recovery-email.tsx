import { useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { scrollToSection } from "@/lib/open-link";
import { errorMessage, type Me, type Providers } from "@/lib/api";

const useProviders = () => useQuery<Providers>({ queryKey: ["/api/auth/providers"] });
const DISMISS_KEY = "kidspin.recoveryPromptDismissed";

/** Setup: the email a parent can reset their password with. It counts once they type the code we send there. */
export function RecoveryEmail({ me }: { me: Me }) {
  const { data: providers } = useProviders();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [step, setStep] = useState<"closed" | "email" | "code">("closed");
  const [email, setEmail] = useState(me.email ?? "");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState("");

  const finish = (title: string) => {
    setStep("closed");
    setPassword("");
    setCode("");
    qc.invalidateQueries({ queryKey: ["/api/auth/me"] });
    toast({ title });
  };
  const send = useMutation({
    mutationFn: () => apiRequest<{ sentTo: string }>("POST", "/api/auth/email", { email: email.trim(), currentPassword: password || undefined }),
    onSuccess: (r) => { setSentTo(r.sentTo); setCode(""); setStep("code"); },
  });
  const confirm = useMutation({
    mutationFn: () => apiRequest("POST", "/api/auth/email/confirm", { code }),
    onSuccess: () => finish("Email confirmed. You can use it to reset your password."),
  });
  const remove = useMutation({
    mutationFn: () => apiRequest("POST", "/api/auth/email/remove", { currentPassword: password || undefined }),
    onSuccess: () => { setEmail(""); finish("Email removed"); },
  });
  if (!providers?.passwordReset) return null;

  const problem = step === "code" ? confirm.error : send.error ?? remove.error;
  const errorLine = problem && <p role="alert" className="text-sm text-destructive" data-testid="text-email-error">{errorMessage(problem)}</p>;
  const cancel = <Button type="button" variant="ghost" onClick={() => { setStep("closed"); setPassword(""); send.reset(); confirm.reset(); remove.reset(); }}>Cancel</Button>;

  return (
    <div id="recovery-email" className="mb-6 scroll-mt-24 rounded-2xl border p-4" data-testid="setting-recovery-email">
      <div className="flex flex-wrap items-center gap-3">
        <Mail className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1 basis-40">
          <p className="font-semibold">Email for password reset</p>
          <p className="break-words text-sm text-muted-foreground" data-testid="text-recovery-email">
            {!me.email ? "None yet. Add one so you can get back in if you forget your password."
              : me.emailConfirmed ? me.email
              : `${me.email} isn't confirmed yet, so it can't be used to reset your password.`}
          </p>
        </div>
        {step === "closed" && (
          <Button variant="outline" size="sm" onClick={() => { setEmail(me.email ?? ""); setStep("email"); }} data-testid="button-recovery-email">
            {!me.email ? "Add email" : me.emailConfirmed ? "Change" : "Confirm"}
          </Button>
        )}
      </div>
      {step === "email" && (
        <form className="mt-4 grid grid-cols-1 gap-3" onSubmit={(e) => { e.preventDefault(); remove.reset(); send.mutate(); }}>
          <div className="grid min-w-0 grid-cols-1 gap-1.5">
            <Label htmlFor="recovery-address">Email</Label>
            <Input id="recovery-address" type="email" required autoComplete="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          {me.hasPassword && (
            <div className="grid min-w-0 grid-cols-1 gap-1.5">
              <Label htmlFor="recovery-password">Your current password</Label>
              <PasswordInput id="recovery-password" what="current password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
          )}
          {errorLine}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!email.trim() || (me.hasPassword && !password) || send.isPending || remove.isPending} data-testid="button-send-code">{send.isPending ? "Sending…" : "Send me a code"}</Button>
            {me.email && (
              <Button type="button" variant="outline" disabled={(me.hasPassword && !password) || send.isPending || remove.isPending} onClick={() => { send.reset(); remove.mutate(); }}>Remove email</Button>
            )}
            {cancel}
          </div>
        </form>
      )}
      {step === "code" && (
        <form className="mt-4 grid grid-cols-1 gap-3" onSubmit={(e) => { e.preventDefault(); confirm.mutate(); }}>
          <p role="status" className="break-words text-sm">We sent a 6-number code to <span className="font-semibold">{sentTo}</span>. It can take a minute, so check your spam folder too.</p>
          <div className="grid min-w-0 grid-cols-1 gap-1.5">
            <Label htmlFor="recovery-code">Code from the email</Label>
            <Input id="recovery-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="font-mono text-lg tracking-[0.3em]" />
          </div>
          {errorLine}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={code.length !== 6 || confirm.isPending} data-testid="button-confirm-code">Confirm email</Button>
            <Button type="button" variant="outline" onClick={() => { confirm.reset(); setStep("email"); }}>Send again</Button>
            {cancel}
          </div>
        </form>
      )}
    </div>
  );
}

/** Home: one quiet reminder for a parent who would be locked out if they forgot their password. */
export function RecoveryPrompt({ me }: { me: Me }) {
  const { data: providers } = useProviders();
  const [, setLocation] = useLocation();
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(DISMISS_KEY) === "1"; } catch { return false; }
  });
  if (dismissed || !providers?.passwordReset || !me.hasPassword || me.googleLinked || me.emailConfirmed) return null;
  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(DISMISS_KEY, "1"); } catch { /* private mode */ }
  };
  return (
    <section className="surface relative flex items-start gap-4 p-5 animate-rise" data-testid="card-recovery-prompt">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-secondary text-secondary-foreground"><Mail className="h-5 w-5" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1 pr-6">
        <h2 className="font-bold">{me.email ? "Confirm your email" : "Add an email"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">Then you can get back in if you forget your password.</p>
        <Button size="sm" className="mt-3" onClick={() => { setLocation("/setup"); scrollToSection("recovery-email"); }} data-testid="button-recovery-prompt">{me.email ? "Confirm it in Setup" : "Add it in Setup"}</Button>
      </div>
      <button className="absolute right-1.5 top-1.5 flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:bg-muted" onClick={dismiss} aria-label="Not now, hide this">
        <X className="h-4 w-4" />
      </button>
    </section>
  );
}
