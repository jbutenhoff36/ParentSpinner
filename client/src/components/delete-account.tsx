import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { ConfirmDialog } from "@/components/kid-dialogs";
import { apiRequest } from "@/lib/queryClient";
import { errorMessage, type Me } from "@/lib/api";
import { useToast } from "@/hooks/use-toast";

/** What deleting means for this person: the family starter takes the whole family with them. */
function deleteCopy(me: Me) {
  if (me.role === "child") {
    return {
      title: "Delete your login?",
      description: "Your login is deleted. Your profile, good days and spins stay with your family, and a parent can help you make a new login later. This can't be undone.",
      confirmLabel: "Delete my login",
    };
  }
  if (me.parentId == null) {
    return {
      title: "Delete your account and family?",
      description: "This deletes your account and your whole family in KidSpin: every kid's profile, good days, spins, wheels and kid logins. This can't be undone.",
      confirmLabel: "Delete everything",
    };
  }
  return {
    title: "Delete your account?",
    description: "Your login is deleted and you leave the family. The family keeps its kids, good days and spins. This can't be undone.",
    confirmLabel: "Delete my account",
  };
}

/** Asks once, then deletes the signed-in account and goes back to the sign-in screen. */
export function DeleteAccountDialog({ open, onOpenChange, me }: { open: boolean; onOpenChange: (o: boolean) => void; me: Me }) {
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const remove = useMutation({
    mutationFn: () => apiRequest("POST", "/api/auth/delete-account", { confirm: true }),
    onSuccess: () => {
      qc.clear();
      qc.setQueryData(["/api/auth/me"], null);
      setLocation("/login");
      toast({ title: me.role === "child" ? "Your login was deleted" : "Your account was deleted" });
    },
    onError: (e) => toast({ title: "Couldn't delete", description: errorMessage(e), variant: "destructive" }),
  });
  const copy = deleteCopy(me);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={copy.title}
      description={copy.description}
      confirmLabel={copy.confirmLabel}
      destructive
      onConfirm={() => remove.mutate()}
    />
  );
}
