import { useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AuthLayout } from "@/components/auth-parts";
import { apiRequest } from "@/lib/queryClient";
import { authService } from "@/lib/auth-service";
import { errorMessage } from "@/lib/api";
import { APP_NAME } from "@/lib/brand";
import { CONSENT_POINTS, CONSENT_VERSION } from "@shared/consent";

/**
 * The parent's privacy notice and "I agree" box. Shown at parent sign-up (password or Google),
 * and once to signed-in parents who haven't agreed to the current version (ConsentGate).
 */
export function ParentConsent({ checked, onChange, id = "parent-consent" }: { checked: boolean; onChange: (v: boolean) => void; id?: string }) {
  return (
    <div className="grid gap-3 rounded-xl border border-border p-3 text-sm" data-testid="parent-consent">
      <p className="flex items-center gap-2 font-semibold">
        <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" /> What {APP_NAME} keeps about your kids
      </p>
      <ul className="ml-5 list-disc space-y-1.5 text-muted-foreground">
        {CONSENT_POINTS.map((p) => <li key={p}>{p}</li>)}
      </ul>
      <label htmlFor={id} className="flex cursor-pointer items-start gap-3">
        <input
          id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)}
          className="mt-0.5 h-5 w-5 shrink-0 accent-primary" data-testid="checkbox-parent-consent"
        />
        {/* Same words as CONSENT_STATEMENT in shared/consent.ts, which is saved with each version: change both together. */}
        <span>
          I'm a parent or legal guardian, 18 or older. I've read the{" "}
          <a href="/privacy" target="_blank" rel="noopener" className="font-semibold text-primary underline">Privacy Policy</a> and{" "}
          <a href="/terms" target="_blank" rel="noopener" className="font-semibold text-primary underline">Terms</a>, and I agree to {APP_NAME} keeping
          this information about my kids so it can run for my family.
        </span>
      </label>
    </div>
  );
}

/** Signed-in parents who haven't agreed to the current privacy notice see this before anything else. */
export function ConsentGate() {
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState("");
  const agree = useMutation({
    mutationFn: () => apiRequest("POST", "/api/auth/consent", { agree: true, version: CONSENT_VERSION }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/auth/me"] }),
    onError: (e) => setError(errorMessage(e)),
  });
  const signOut = async () => {
    try {
      await authService.logout();
    } catch {
      /* clear local state anyway */
    }
    qc.clear();
    qc.setQueryData(["/api/auth/me"], null);
    setLocation("/login");
  };

  return (
    <AuthLayout>
      <h1 className="text-3xl font-extrabold">Before you go on</h1>
      <p className="mt-1 text-muted-foreground">
        We've written down plainly what {APP_NAME} keeps about kids. Please read it and agree for your family. You only need to do this once.
      </p>
      {error && (
        <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </p>
      )}
      <form className="mt-6 grid gap-4" onSubmit={(e) => { e.preventDefault(); setError(""); if (checked) agree.mutate(); }}>
        <ParentConsent checked={checked} onChange={setChecked} id="gate-consent" />
        <Button type="submit" size="lg" className="h-12" disabled={!checked || agree.isPending} data-testid="button-consent-agree">
          {agree.isPending ? <Loader2 className="animate-spin" /> : "Agree and continue"}
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          Don't agree? Sign out, and use the contact on the Privacy Policy to have your family's account deleted.
        </p>
        <Button type="button" variant="ghost" onClick={signOut} data-testid="button-consent-signout">Sign out</Button>
      </form>
    </AuthLayout>
  );
}
