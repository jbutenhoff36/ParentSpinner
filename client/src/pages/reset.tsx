import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Loader2, MailCheck } from "lucide-react";
import { AuthLayout } from "@/components/auth-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import { apiRequest } from "@/lib/queryClient";
import { errorMessage } from "@/lib/api";

function Problem({ children }: { children: string }) {
  return (
    <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive" data-testid="text-reset-error">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {children}
    </p>
  );
}

const backToSignIn = (
  <Link href="/login" className="flex min-h-11 items-center justify-center text-sm font-semibold text-primary hover:underline">Back to sign in</Link>
);

/** A parent who forgot their password asks for a link by email. */
export function ForgotPage() {
  const [email, setEmail] = useState("");
  const ask = useMutation({ mutationFn: () => apiRequest("POST", "/api/auth/forgot", { email: email.trim() }) });

  if (ask.isSuccess) {
    return (
      <AuthLayout>
        <div role="status" data-testid="text-reset-sent">
          <MailCheck className="h-10 w-10 text-primary" aria-hidden="true" />
          <h1 className="mt-3 text-2xl font-extrabold md:text-3xl">Check your email</h1>
          <p className="mt-2 text-muted-foreground">
            If <span className="break-words font-semibold text-foreground">{email.trim()}</span> is the confirmed email on a parent's account, a link is on its way. It works for one hour.
          </p>
        </div>
        <h2 className="mt-6 font-bold">Nothing after a few minutes?</h2>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>Look in your spam or junk folder.</li>
          <li>Try another address you may have used.</li>
          <li>Ask another parent in your family to invite you again from Setup.</li>
        </ul>
        <Button variant="outline" size="lg" className="mt-6 h-12 w-full" onClick={() => ask.reset()}>Try another email</Button>
        {backToSignIn}
      </AuthLayout>
    );
  }
  return (
    <AuthLayout>
      <h1 className="text-2xl font-extrabold md:text-3xl">Forgot your password?</h1>
      <p className="mt-1 text-muted-foreground">We'll email you a link to choose a new one.</p>
      {ask.isError && <Problem>{errorMessage(ask.error)}</Problem>}
      <form className="mt-6 grid gap-4" onSubmit={(e) => { e.preventDefault(); ask.mutate(); }}>
        <div className="grid gap-2">
          <Label htmlFor="forgot-email">Your email</Label>
          <Input id="forgot-email" type="email" required autoComplete="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <Button type="submit" size="lg" className="h-12" disabled={!email.trim() || ask.isPending} data-testid="button-send-reset">
          {ask.isPending ? <Loader2 className="animate-spin" aria-label="Sending" /> : "Email me a link"}
        </Button>
      </form>
      <p className="mt-4 rounded-xl bg-muted p-3 text-sm"><span className="font-semibold">Are you a kid?</span> Ask a parent to set a new PIN. On their Home, they tap More on your card.</p>
      {backToSignIn}
    </AuthLayout>
  );
}

/** Where the link in the email opens. The secret part comes after a #, so it never reaches server logs. */
export function ResetPage() {
  const [, setLocation] = useLocation();
  const qc = useQueryClient();
  const [token] = useState(() => window.location.hash.slice(1));
  const [password, setPassword] = useState("");
  // Take the secret out of the address bar, so it isn't left in the history or shared by accident.
  useEffect(() => { if (window.location.hash) window.history.replaceState(null, "", "/reset"); }, []);

  const link = useQuery<{ username: string }>({
    queryKey: ["reset-link"], queryFn: () => apiRequest("POST", "/api/auth/reset/check", { token }),
    enabled: !!token, retry: false, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false,
  });
  const save = useMutation({
    mutationFn: () => apiRequest<{ username: string }>("POST", "/api/auth/reset", { token, password }),
    onSuccess: () => { qc.removeQueries({ queryKey: ["/api/auth/me"] }); },
  });
  const gone = (e: unknown) => e instanceof Error && e.message.startsWith("410");

  if (save.isSuccess) {
    return (
      <AuthLayout>
        <div role="status" data-testid="text-reset-done">
          <h1 className="text-2xl font-extrabold md:text-3xl">New password saved</h1>
          <p className="mt-2 text-muted-foreground">Sign in as <span className="font-semibold text-foreground">{save.data.username}</span> with your new password. Every device was signed out to keep your family safe.</p>
        </div>
        <Button size="lg" className="mt-6 h-12 w-full" onClick={() => setLocation("/login")}>Go to sign in</Button>
      </AuthLayout>
    );
  }
  if (link.isLoading) return <AuthLayout><Loader2 className="mx-auto animate-spin" aria-label="Loading" /></AuthLayout>;
  if (!token || gone(link.error) || gone(save.error)) {
    return (
      <AuthLayout>
        <h1 className="text-2xl font-extrabold md:text-3xl">This link doesn't work anymore</h1>
        <p className="mt-2 text-muted-foreground">Links work once, for one hour. Ask for a new one and open the newest email.</p>
        <Button size="lg" className="mt-6 h-12 w-full" onClick={() => setLocation("/forgot")}>Get a new link</Button>
        {backToSignIn}
      </AuthLayout>
    );
  }
  if (!link.data) {
    return (
      <AuthLayout>
        <h1 className="text-2xl font-extrabold md:text-3xl">Couldn't check your link</h1>
        <Problem>{errorMessage(link.error)}</Problem>
        <Button size="lg" className="mt-6 h-12 w-full" disabled={link.isFetching} onClick={() => void link.refetch()}>Try again</Button>
      </AuthLayout>
    );
  }
  return (
    <AuthLayout>
      <h1 className="text-2xl font-extrabold md:text-3xl">Choose a new password</h1>
      <p className="mt-1 text-muted-foreground">For your login <span className="font-semibold text-foreground [overflow-wrap:anywhere]">{link.data.username}</span>.</p>
      {save.isError && <Problem>{errorMessage(save.error)}</Problem>}
      <form className="mt-6 grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        {/* Lets the phone's password manager update the right login. */}
        <input type="text" name="username" autoComplete="username" value={link.data.username} readOnly hidden />
        <div className="grid gap-2">
          <Label htmlFor="reset-password">New password</Label>
          <PasswordInput id="reset-password" what="new password" autoComplete="new-password" aria-describedby="reset-help" value={password} onChange={(e) => setPassword(e.target.value)} />
          <p id="reset-help" className="text-xs text-muted-foreground">At least 8 characters.</p>
        </div>
        <Button type="submit" size="lg" className="h-12" disabled={password.length < 8 || save.isPending} data-testid="button-save-reset">
          {save.isPending ? <Loader2 className="animate-spin" aria-label="Saving" /> : "Save new password"}
        </Button>
      </form>
    </AuthLayout>
  );
}
