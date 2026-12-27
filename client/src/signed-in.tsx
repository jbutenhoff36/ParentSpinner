import { LoadingCards } from "@/components/loading-cards";
import { lazy, Suspense, useEffect } from "react";
import { Switch, Route, Redirect, useLocation } from "wouter";
import NotFound from "@/pages/not-found";
import { AppShell } from "@/components/app-shell";
import { LoadError } from "@/components/load-error";
import { ConsentGate } from "@/components/parent-consent";
import { useMe } from "@/lib/api";

// Each screen is its own small download, so the first one opens fast. The rest are fetched once the phone is idle.
const pages = {
  parentHome: () => import("@/pages/parent-home"),
  kidHome: () => import("@/pages/kid-home"),
  spin: () => import("@/pages/spin"),
  todos: () => import("@/pages/todos"),
  recap: () => import("@/pages/recap"),
  setup: () => import("@/pages/setup"),
  getStarted: () => import("@/pages/get-started"),
};
const ParentHome = lazy(pages.parentHome);
const KidHome = lazy(pages.kidHome);
const SpinPage = lazy(pages.spin);
const TodosPage = lazy(pages.todos);
const RecapPage = lazy(pages.recap);
const SetupPage = lazy(pages.setup);
const GetStartedPage = lazy(pages.getStarted);

function PageLoading() {
  return (
    <div role="status" aria-label="Loading" className="space-y-4">
      <div className="h-9 w-2/3 animate-pulse rounded-xl bg-muted" />
      <LoadingCards rows={3} />
    </div>
  );
}

/** Everything behind sign-in shares the app frame. */
export default function SignedIn() {
  const { data: me, isLoading, isError, refetch, isFetching } = useMe();
  const [, setLocation] = useLocation();

  // Only a real "not signed in" answer goes to the login page. A dropped connection or a
  // server that is still waking up shows "Try again" instead of logging the person out.
  useEffect(() => {
    if (!isLoading && !isError && !me) setLocation("/login");
  }, [isLoading, isError, me, setLocation]);

  const role = me?.role;
  useEffect(() => {
    if (!role) return;
    const rest = role === "parent" ? [pages.spin, pages.todos, pages.setup, pages.recap] : [pages.spin, pages.todos, pages.recap];
    const timer = setTimeout(() => rest.forEach((load) => void load().catch(() => {})), 2500);
    return () => clearTimeout(timer);
  }, [role]);

  if (isError && !me) {
    return (
      <main className="mx-auto screen flex max-w-md items-center px-4">
        <LoadError className="w-full" onRetry={() => void refetch()} retrying={isFetching} />
      </main>
    );
  }

  if (isLoading || !me) {
    return (
      // Same launch screen as index.html, so opening the app shows one steady logo, not a logo then a spinner.
      <div className="ks-splash" role="status" aria-label="Loading KidSpin">
        <img src="/icon.svg?v=3" alt="" />
      </div>
    );
  }
  const isParent = me.role === "parent";
  // Parents agree to the privacy notice for their kids before anything else.
  if (isParent && me.consentNeeded) return <ConsentGate />;
  // New parents land on the setup guide the first time (until they finish or skip it).
  const needsGuide = isParent && !me.onboardedAt;
  return (
    <AppShell me={me}>
      <Suspense fallback={<PageLoading />}>
      <Switch>
        <Route path="/">{needsGuide ? <Redirect to="/get-started" /> : isParent ? <ParentHome me={me} /> : <KidHome me={me} />}</Route>
        <Route path="/get-started">{isParent ? <GetStartedPage me={me} /> : <Redirect to="/" />}</Route>
        <Route path="/spin"><SpinPage me={me} /></Route>
        <Route path="/todos"><TodosPage me={me} /></Route>
        <Route path="/recap"><RecapPage me={me} /></Route>
        <Route path="/setup">{isParent ? <SetupPage me={me} /> : <Redirect to="/" />}</Route>
        {/* Old addresses */}
        <Route path="/parent-dashboard"><Redirect to="/" /></Route>
        <Route path="/child-dashboard"><Redirect to="/" /></Route>
        <Route component={NotFound} />
      </Switch>
      </Suspense>
    </AppShell>
  );
}
