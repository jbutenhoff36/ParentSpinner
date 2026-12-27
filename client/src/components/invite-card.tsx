import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Copy, RefreshCw, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copyText } from "@/lib/copy-text";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { errorMessage, type Me } from "@/lib/api";
import { ConfirmDialog } from "@/components/kid-dialogs";
import { ShareInviteButton } from "@/components/share-invite";

/** The kid code kids type in when they make their own login. */
export function InviteCard({ me }: { me: Me }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const rotate = useMutation({
    mutationFn: () => apiRequest<{ joinCode: string }>("POST", "/api/auth/join-code"),
    onSuccess: (d) => {
      qc.setQueryData(["/api/auth/me"], { ...me, joinCode: d.joinCode });
      toast({ title: "New code made", description: "The old code no longer works." });
    },
    onError: (e) => toast({ title: "Couldn't make a new code", description: errorMessage(e), variant: "destructive" }),
  });
  return (
    <section className="surface overflow-hidden" data-testid="card-parent-code">
      <div className="flex flex-wrap items-center gap-3 p-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-secondary text-secondary-foreground">
          <Users className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="font-bold">Kid code: let your kids sign in</h2>
          <p className="text-sm text-muted-foreground">They pick "I'm a kid" at sign up and type this code.</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 md:w-auto">
          <span className="flex h-11 items-center rounded-xl bg-muted px-3 font-mono text-xl font-bold tracking-[0.2em]" data-testid="text-parent-code">
            {me.joinCode}
          </span>
          <Button
            variant="outline" size="icon" aria-label="Copy kid code"
            onClick={() => {
              copyText(me.joinCode || "").then((ok) => toast({ title: ok ? "Copied" : "Couldn't copy", description: `Kid code ${me.joinCode}` }));
            }}
          >
            <Copy />
          </Button>
          <ShareInviteButton kind="kid" code={me.joinCode || ""} className="max-md:flex-1" />
        </div>
        <Button variant="ghost" size="sm" className="-mb-1 -ml-3 text-muted-foreground" onClick={() => setConfirm(true)} data-testid="button-new-code">
          <RefreshCw /> Make a new code
        </Button>
      </div>
      <ConfirmDialog
        open={confirm} onOpenChange={setConfirm} title="Make a new kid code?"
        description="Use this if someone outside your family got the code. Kids who already have a login stay connected."
        confirmLabel="Make new code" onConfirm={() => rotate.mutate()}
      />
    </section>
  );
}
