import { useEffect } from "react";
import { Switch, Route, Redirect, useLocation } from "wouter";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/queryClient";
import { Toaster } from "@/components/ui/toaster";
import NotFound from "@/pages/not-found";
import LoginPage from "@/pages/login";
import WelcomePage from "@/pages/welcome";
import ParentHome from "@/pages/parent-home";
import KidHome from "@/pages/kid-home";
import SpinPage from "@/pages/spin";
import TodosPage from "@/pages/todos";
import SetupPage from "@/pages/setup";
import RecapPage from "@/pages/recap";
import GetStartedPage from "@/pages/get-started";
import { PrivacyPage, TermsPage } from "@/pages/legal";
import { AppShell } from "@/components/app-shell";
import { LoadError } from "@/components/load-error";
import { ConsentGate } from "@/components/parent-consent";
import { NotificationProvider, useNotificationContext } from "./context/notification-context";
import { WebSocketProvider } from "./context/websocket-context";
import { NotificationCenter } from "./components/ui/notification";
import { useMobileKeyboard } from "@/hooks/use-mobile-keyboard";
import { useMe } from "@/lib/api";
import { openAppLink, scrollToSection } from "@/lib/open-link";

/** Everything behind sign-in shares the app frame. */
function SignedIn() {
  const { data: me, isLoading, isError, refetch, isFetching } = useMe();
  const [, setLocation] = useLocation();

  // Only a real "not signed in" answer goes to the login page. A dropped connection or a
  // server that is still waking up shows "Try again" instead of logging the person out.
  useEffect(() => {
    if (!isLoading && !isError && !me) setLocation("/login");
  }, [isLoading, isError, me, setLocation]);

  if (isError && !me) {
    return (
      <main className="mx-auto flex min-h-[100dvh] max-w-md items-center px-4">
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
    </AppShell>
  );
}

/** Reopening the app after a while shows fresh numbers, not what was on screen when it was put away. */
function useRefreshOnReturn(awayMs = 60_000) {
  useEffect(() => {
    let hiddenAt = 0;
    const onChange = () => {
      if (document.visibilityState === "hidden") hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > awayMs) void queryClient.invalidateQueries();
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [awayMs]);
}

function AppContent() {
  const { notifications, dismissNotification } = useNotificationContext();
  useMobileKeyboard();
  useRefreshOnReturn();

  // A tapped phone notification: the service worker asks this open window to go to its screen.
  useEffect(() => {
    if (window.location.hash) scrollToSection(window.location.hash.slice(1));
    const sw = navigator.serviceWorker;
    if (!sw) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type !== "kidspin-open") return;
      openAppLink(event.data.url);
      event.ports?.[0]?.postMessage("ok");
    };
    sw.addEventListener("message", onMessage);
    return () => sw.removeEventListener("message", onMessage);
  }, []);
  return (
    <>
      <Switch>
        <Route path="/login" component={LoginPage} />
        <Route path="/welcome" component={WelcomePage} />
        <Route path="/privacy" component={PrivacyPage} />
        <Route path="/terms" component={TermsPage} />
        <Route path="/auth"><Redirect to="/login" /></Route>
        <Route component={SignedIn} />
      </Switch>
      <NotificationCenter notifications={notifications} onDismiss={dismissNotification} />
      <Toaster />
    </>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <WebSocketProvider>
          <AppContent />
        </WebSocketProvider>
      </NotificationProvider>
    </QueryClientProvider>
  );
}
