import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Link2, Mail, MessageCircle, MessageSquare, Share2, Smile, Users } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { APP_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";

export type InviteKind = "kid" | "parent";

/** The link and message for an invite. The link opens sign-up with the code filled in. */
export function inviteMessage(kind: InviteKind, code: string) {
  const url = `${window.location.origin}/login?${kind === "kid" ? "kid" : "family"}=${encodeURIComponent(code)}`;
  const pretty = kind === "parent" && code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
  const text = kind === "kid"
    ? `Join our family on ${APP_NAME}! Open the link, choose "I'm a kid", and pick your name. Our parent code is ${pretty}.`
    : `Join our family on ${APP_NAME} so we can log good days and spin together. Open the link to sign up. Our family invite code is ${pretty}.`;
  return { url, text, title: kind === "kid" ? `Join our family on ${APP_NAME}` : `Help run our family on ${APP_NAME}` };
}

/**
 * Share button: opens the phone's own share sheet (texts, Messenger, WhatsApp, email…)
 * where the browser has one, and our own list of options where it doesn't.
 */
export function ShareInviteButton({
  kind, code, label = "Share", className, variant = "default", size = "default",
}: {
  kind: InviteKind; code: string; label?: string; className?: string;
  variant?: ButtonProps["variant"]; size?: ButtonProps["size"];
}) {
  const [open, setOpen] = useState(false);
  const share = async () => {
    const msg = inviteMessage(kind, code);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: msg.title, text: msg.text, url: msg.url });
        return;
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return; // they closed the share sheet
      }
    }
    setOpen(true);
  };
  return (
    <>
      <Button variant={variant} size={size} className={className} onClick={share} disabled={!code} data-testid={`button-share-${kind}`}>
        <Share2 /> {label}
      </Button>
      <ShareDialog open={open} onOpenChange={setOpen} kind={kind} code={code} />
    </>
  );
}

function ShareDialog({ open, onOpenChange, kind, code }: { open: boolean; onOpenChange: (o: boolean) => void; kind: InviteKind; code: string }) {
  const { toast } = useToast();
  const { url, text, title } = inviteMessage(kind, code);
  const full = `${text}\n${url}`;
  const copy = (value: string, what: string) => {
    navigator.clipboard?.writeText(value).then(
      () => toast({ title: `${what} copied`, description: "Paste it into any app." }),
      () => toast({ title: "Couldn't copy", description: value }),
    );
  };
  const options = [
    { label: "Text message", icon: MessageSquare, href: `sms:?&body=${encodeURIComponent(full)}` },
    { label: "Email", icon: Mail, href: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(full)}` },
    { label: "WhatsApp", icon: MessageCircle, href: `https://wa.me/?text=${encodeURIComponent(full)}` },
    { label: "Messenger", icon: MessageCircle, href: `fb-messenger://share/?link=${encodeURIComponent(url)}` },
  ];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm" data-testid="dialog-share">
        <DialogHeader>
          <DialogTitle>{kind === "kid" ? "Invite your kids" : "Invite a parent or guardian"}</DialogTitle>
          <DialogDescription>Send this link. It opens {APP_NAME} with your code already filled in.</DialogDescription>
        </DialogHeader>
        <p className="rounded-2xl bg-muted p-3 text-sm">{text}</p>
        <div className="grid grid-cols-2 gap-2">
          {options.map((o) => (
            <a
              key={o.label} href={o.href} target={o.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer"
              className={cn("flex items-center gap-2 rounded-2xl border bg-card px-3 py-3 text-sm font-semibold hover:bg-muted")}
              data-testid={`share-${o.label.toLowerCase().replace(/\s+/g, "-")}`}
            >
              <o.icon className="h-4 w-4 text-primary" aria-hidden="true" /> {o.label}
            </a>
          ))}
          <button type="button" onClick={() => copy(full, "Message")} className="flex items-center gap-2 rounded-2xl border bg-card px-3 py-3 text-sm font-semibold hover:bg-muted" data-testid="share-copy-message">
            <Copy className="h-4 w-4 text-primary" aria-hidden="true" /> Copy message
          </button>
          <button type="button" onClick={() => copy(url, "Link")} className="flex items-center gap-2 rounded-2xl border bg-card px-3 py-3 text-sm font-semibold hover:bg-muted" data-testid="share-copy-link">
            <Link2 className="h-4 w-4 text-primary" aria-hidden="true" /> Copy link
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** One place to invite everyone: kids (kid code) and other grown-ups (family invite code). */
export function InviteFamilyDialog({ open, onOpenChange, kidCode }: { open: boolean; onOpenChange: (o: boolean) => void; kidCode: string | null }) {
  const { data } = useQuery<{ guardianCode: string }>({ queryKey: ["/api/family"], enabled: open });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="dialog-invite-family">
        <DialogHeader>
          <DialogTitle>Invite your family</DialogTitle>
          <DialogDescription>Pick who you're inviting. You'll get the usual options to send it by text, email, Messenger and more.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="flex items-center gap-3 rounded-2xl border p-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-reward-soft text-amber-700 dark:text-amber-300"><Smile className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <p className="font-bold">A kid</p>
              <p className="text-sm text-muted-foreground">So they can see their spins and prizes.</p>
            </div>
            <ShareInviteButton kind="kid" code={kidCode || ""} size="sm" />
          </div>
          <div className="flex items-center gap-3 rounded-2xl border p-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-secondary text-secondary-foreground"><Users className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <p className="font-bold">A parent or grandparent</p>
              <p className="text-sm text-muted-foreground">Full parent access. Don't send this one to kids.</p>
            </div>
            <ShareInviteButton kind="parent" code={data?.guardianCode || ""} size="sm" />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
