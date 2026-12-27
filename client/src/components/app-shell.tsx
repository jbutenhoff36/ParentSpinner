import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { Home, ListChecks, Settings2, LogOut, Copy, ChevronDown, Download, Share2, Bell, BarChart3, Lightbulb } from "lucide-react";
import { useDoneClaims } from "@/components/did-it";
import { NotificationsDialog } from "@/components/notifications-card";
import { PageTips, useTipOpen, useTipsChange } from "@/components/quick-tips";
import { useAssignedSpins } from "@/components/assigned-spins";
import { WheelIcon } from "@/components/wheel-icon";
import { BrandMark } from "@/components/brand-mark";
import { FamilyGoalBanner } from "@/components/family-goal";
import { ThemeMenu, ThemeToggle } from "@/components/theme-toggle";
import { InviteFamilyDialog } from "@/components/share-invite";
import { useInstallAction } from "@/components/install-app";
import { APP_NAME } from "@/lib/brand";
import { useMe, useChildren, type Me } from "@/lib/api";
import { usePendingApprovals, useBonusRequests, useRespinRequests } from "@/components/ApprovalsInbox";
import { useTradeRequests } from "@/components/trade-spin";
import { useQuery } from "@tanstack/react-query";
import type { PendingConsequence, SpinRequest } from "@shared/schema";
import { authService } from "@/lib/auth-service";
import { useToast } from "@/hooks/use-toast";
import { copyText } from "@/lib/copy-text";
import { useHiddenItems } from "@/hooks/use-undo-remove";
import { cn } from "@/lib/utils";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type NavItem = { href: string; label: string; icon: typeof Home; badge?: number; badgeTone?: string; testId: string };

function useNav(me: Me): NavItem[] {
  const isParent = me.role === "parent";
  const { data: approvals = [] } = usePendingApprovals(isParent);
  const { data: bonusAsks = [] } = useBonusRequests(isParent);
  const { data: respinAsks = [] } = useRespinRequests(isParent);
  const { data: tradeAsks = [] } = useTradeRequests(isParent);
  const claims = useDoneClaims(isParent);
  const { data: children = [] } = useChildren();
  const { data: pending = [] } = useQuery<PendingConsequence[]>({ queryKey: ["/api/pending"] });
  const { data: mine = [] } = useQuery<SpinRequest[]>({ queryKey: ["/api/spinrequests/mine"], enabled: !isParent, refetchInterval: 15000 });
  const { data: owed = [] } = useAssignedSpins(!isParent);
  const hidden = useHiddenItems();
  const todos = pending.filter((p) => !p.completed && !hidden.has(p.id)).length;
  if (isParent) {
    return [
      { href: "/", label: "Home", icon: Home, badge: approvals.length + bonusAsks.length + respinAsks.length + tradeAsks.length + claims.length, badgeTone: "bg-rose-600", testId: "nav-home" },
      { href: "/spin", label: "Spin", icon: WheelIcon, testId: "nav-spin" },
      { href: "/todos", label: "To-dos", icon: ListChecks, badge: todos, badgeTone: "bg-primary text-primary-foreground", testId: "nav-todos" },
      { href: "/setup", label: "Setup", icon: Settings2, testId: "nav-setup" },
    ];
  }
  const waiting = mine.filter((r) => r.status === "pending" && r.type === "good").length;
  const spins = Math.max(0, (children[0]?.earnedSpins || 0) - waiting) + owed.length;
  return [
    { href: "/", label: "Home", icon: Home, testId: "nav-home" },
    { href: "/spin", label: "Spin", icon: WheelIcon, badge: spins, badgeTone: "bg-primary text-primary-foreground", testId: "nav-spin" },
    { href: "/todos", label: "My list", icon: ListChecks, badge: todos, badgeTone: "bg-primary text-primary-foreground", testId: "nav-todos" },
  ];
}

function Badge({ n, tone, className }: { n?: number; tone?: string; className?: string }) {
  if (!n) return null;
  return (
    <span aria-label={`${n} waiting`} role="img" className={cn("min-w-[1.25rem] h-5 px-1.5 rounded-full text-[0.6875rem] font-bold text-white flex items-center justify-center", tone, className)} data-testid="nav-badge">
      {n > 99 ? "99+" : n}
    </span>
  );
}

export function AppShell({ me, children }: { me: Me; children: React.ReactNode }) {
  const [location, setLocation] = useLocation();
  const nav = useNav(me);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  // Result of "Connect Google" in Setup comes back as ?google=...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const g = params.get("google");
    if (!g) return;
    if (g === "linked") {
      toast({ title: "Google connected", description: "You can now sign in with Google." });
      queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
    } else {
      toast({ title: "Couldn't connect Google", description: g, variant: "destructive" });
    }
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const logout = async () => {
    try {
      await authService.logout();
    } catch {
      /* clear local state anyway */
    }
    queryClient.clear();
    queryClient.setQueryData(["/api/auth/me"], null);
    setLocation("/login");
  };

  const installer = useInstallAction();
  const [inviting, setInviting] = useState(false);
  const [notifying, setNotifying] = useState(false);
  // Quick tips show on each screen the first time it opens (components/quick-tips.tsx).
  const tipsChange = useTipsChange();
  const tipsAgain = () =>
    tipsChange.mutate({ reset: true }, { onSuccess: () => toast({ title: "Tips are back on", description: "They'll show again on each screen." }) });
  const isActive = (href: string) => (href === "/" ? location === "/" || location.startsWith("/recap") : location.startsWith(href));
  // Kids' logins are often lowercase (robin7): show the name on their profile instead.
  const { data: myKids = [] } = useChildren();
  const name = me.displayName || (me.role === "child" && myKids[0]?.name) || me.username;
  const guide = location.startsWith("/get-started");
  const tipOpen = useTipOpen(me);

  return (
    <div className="min-h-[100dvh] bg-background">
      <a href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }} className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-[calc(var(--bar-top)+0.75rem)] focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:font-semibold focus:text-primary-foreground">
        Skip to main content
      </a>
      <header className="sticky top-0 z-30 border-b border-border/60 bg-background/90 pt-[var(--bar-top)] backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-[clamp(0.5rem,4vw,1rem)] md:h-16 xl:max-w-6xl">
          <Link href="/" className="flex min-w-0 items-center gap-2.5 whitespace-nowrap font-extrabold text-[1rem] tracking-tight sm:text-[1.0625rem]">
            <BrandMark className="h-8 w-8 shrink-0" />
            <span className="truncate" data-testid="text-app-name">{APP_NAME}</span>
          </Link>

          <nav className="ml-2 hidden items-center gap-0.5 md:flex lg:ml-6 lg:gap-1" aria-label="Main">
            {nav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                data-testid={item.testId}
                aria-current={isActive(item.href) ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center gap-2 whitespace-nowrap rounded-full px-3 text-sm font-semibold transition-colors lg:px-4",
                  isActive(item.href) ? "bg-secondary text-secondary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <item.icon className="h-4 w-4" aria-hidden="true" />
                {item.label}
                <Badge n={item.badge} tone={item.badgeTone} />
              </Link>
            ))}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-1 lg:gap-2">
            <ThemeMenu className="lg:hidden" />
            <ThemeToggle compact className="hidden w-auto lg:flex" />
            <DropdownMenu>
              <DropdownMenuTrigger
                className="flex items-center gap-2 rounded-full border border-border bg-card p-1 text-sm font-semibold hover:bg-muted lg:pr-3"
                data-testid="button-user-menu"
              >
                <span className="sr-only">Account menu for {name.split(" ")[0]}</span>
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary text-secondary-foreground font-bold" aria-hidden="true">
                  {name.charAt(0).toUpperCase()}
                </span>
                <span className="hidden max-w-[7rem] truncate lg:block" aria-hidden="true">{name.split(" ")[0]}</span>
                <ChevronDown className="hidden h-4 w-4 shrink-0 text-muted-foreground lg:block" aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="font-normal">
                  <div className="font-semibold">{name}</div>
                  <div className="text-xs text-muted-foreground">{me.role === "parent" ? "Parent" : "Kid"} · @{me.username}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {me.role === "parent" && (
                  <DropdownMenuItem onClick={() => setInviting(true)} data-testid="button-invite-menu">
                    <Share2 /> Invite family
                  </DropdownMenuItem>
                )}
                {me.role === "parent" && me.joinCode && (
                  <DropdownMenuItem
                    onClick={() => {
                      copyText(me.joinCode || "").then((ok) =>
                        toast({ title: ok ? "Kid code copied" : `Kid code: ${me.joinCode}`, description: `Kids enter ${me.joinCode} when they sign up.` }));
                    }}
                  >
                    <Copy /> Kid code <span className="ml-auto font-mono tracking-widest">{me.joinCode}</span>
                  </DropdownMenuItem>
                )}
                {me.role === "parent" && (
                  <DropdownMenuItem onClick={() => setLocation("/setup")}>
                    <Settings2 /> Setup and account
                  </DropdownMenuItem>
                )}
                {me.role === "child" && (
                  <DropdownMenuItem onClick={() => setNotifying(true)} data-testid="button-notifications-menu">
                    <Bell /> Notifications
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={tipsAgain} data-testid="button-tips-menu">
                  <Lightbulb /> Show tips again
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setLocation("/recap")} data-testid="button-recap-menu">
                  <BarChart3 /> Monthly recap
                </DropdownMenuItem>
                {installer.mode !== "installed" && (
                  <DropdownMenuItem onClick={installer.start} data-testid="button-install-menu">
                    <Download /> Install app
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={logout} data-testid="button-logout">
                  <LogOut /> Log out
                </DropdownMenuItem>

              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {installer.dialog}
      <NotificationsDialog open={notifying} onOpenChange={setNotifying} me={me} />
      {me.role === "parent" && <InviteFamilyDialog open={inviting} onOpenChange={setInviting} kidCode={me.joinCode} />}
      <main id="main" tabIndex={-1} className={cn("mx-auto max-w-5xl px-4 pt-4 outline-none md:pt-8 xl:max-w-6xl", guide ? "pb-0 md:pb-12" : "pb-[calc(var(--tabs)+1.5rem)] md:pb-12")}>
        <PageTips me={me} />
        {/* The wheel needs the whole screen, so the goal banner sits out the Spin screen. A tip takes its place until it's read. */}
        {!location.startsWith("/spin") && !guide && !tipOpen && <FamilyGoalBanner me={me} />}
        {children}
      </main>

      {/* Phone tab bar. The setup guide has its own Next and Back, so the tabs wait until it's done. */}
      {!guide && <nav
        className="phone-tabs pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border/60 bg-background/90 backdrop-blur-xl md:hidden"
        aria-label="Main"
      >
        <div className={cn("mx-auto grid max-w-md", nav.length === 4 ? "grid-cols-4" : "grid-cols-3")}>
          {nav.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                data-testid={`${item.testId}-mobile`}
                aria-current={active ? "page" : undefined}
                className={cn("flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs font-semibold", active ? "text-primary" : "text-muted-foreground")}
              >
                <span className={cn("relative flex h-8 w-14 max-w-full items-center justify-center rounded-full transition-colors", active && "bg-secondary")}>
                  <item.icon className="h-[22px] w-[22px]" aria-hidden="true" />
                  <Badge n={item.badge} tone={item.badgeTone} className="absolute -right-0.5 -top-1 ring-2 ring-background" />
                </span>
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>}
    </div>
  );
}

/** Page title block used at the top of each screen. */
export function PageHeader({ eyebrow, title, small, action, children }: { eyebrow?: string; title: string; small?: boolean; action?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-x-3 gap-y-2 md:mb-6">
      <div className="min-w-0 flex-1">
        {eyebrow && <p className={cn("eyebrow mb-1", small && "short:hidden")}>{eyebrow}</p>}
        <h1 className={cn("font-extrabold leading-tight md:text-3xl", small ? "text-xl" : "text-2xl")}>{title}</h1>
        {children && <div className="mt-1 text-balance text-sm text-muted-foreground md:text-base">{children}</div>}
      </div>
      {action}
    </div>
  );
}
