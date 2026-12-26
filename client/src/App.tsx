import { lazy, Suspense, useEffect, useRef } from "react";
import { Switch, Route, Redirect, useLocation } from "wouter";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./lib/queryClient";
import { Toaster } from "@/components/ui/toaster";
import { NotificationProvider, useNotificationContext } from "./context/notification-context";
import { WebSocketProvider } from "./context/websocket-context";
import { NotificationCenter } from "./components/ui/notification";
import { useMobileKeyboard } from "@/hooks/use-mobile-keyboard";
import { APP_NAME } from "@/lib/brand";
import { openAppLink, scrollToSection } from "@/lib/open-link";

const LoginPage = lazy(() => import("@/pages/login"));
const WelcomePage = lazy(() => import("@/pages/welcome"));
const PrivacyPage = lazy(() => import("@/pages/legal").then((m) => ({ default: m.PrivacyPage })));
const TermsPage = lazy(() => import("@/pages/legal").then((m) => ({ default: m.TermsPage })));
<<<<<<< HEAD
const loadSignedIn = () => import("./signed-in");
const SignedIn = lazy(loadSignedIn);
// Most visits are families who are already signed in: start that download right away.
if (!/^\/(login|welcome|privacy|terms|auth)\b/.test(window.location.pathname)) void loadSignedIn().catch(() => {});
=======
const ForgotPage = lazy(() => import("@/pages/reset").then((m) => ({ default: m.ForgotPage })));
const ResetPage = lazy(() => import("@/pages/reset").then((m) => ({ default: m.ResetPage })));
const loadSignedIn = () => import("./signed-in");
const SignedIn = lazy(loadSignedIn);
// Most visits are families who are already signed in: start that download right away.
if (!/^\/(login|welcome|privacy|terms|auth|forgot|reset)\b/.test(window.location.pathname)) void loadSignedIn().catch(() => {});
>>>>>>> claude/password-reset

/** Same launch screen as index.html, so opening the app shows one steady logo. */
function Splash() {
  return (
    <div className="ks-splash" role="status" aria-label="Loading KidSpin">
      <img src="/icon.svg?v=3" alt="" />
    </div>
  );
}

const TITLES: Record<string, string> = {
  "/": "Home", "/spin": "Spin", "/todos": "To-dos", "/recap": "Monthly recap", "/setup": "Setup", "/get-started": "Setup guide",
<<<<<<< HEAD
  "/login": "Sign in", "/welcome": "Welcome", "/privacy": "Privacy policy", "/terms": "Terms",
=======
  "/login": "Sign in", "/forgot": "Forgot password", "/reset": "New password", "/welcome": "Welcome", "/privacy": "Privacy policy", "/terms": "Terms",
>>>>>>> claude/password-reset
};

/** On each new screen: name it in the tab, start at the top, and move screen readers and keyboards to it. */
function useScreenChange() {
  const [location] = useLocation();
  const first = useRef(true);
  const wentBack = useRef(false);
  useEffect(() => {
    const onPop = () => { wentBack.current = true; };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    document.title = TITLES[location] ? `${TITLES[location]} · ${APP_NAME}` : APP_NAME;
    const back = wentBack.current;
    wentBack.current = false;
    if (first.current) {
      first.current = false;
      return;
    }
    if (!back && !window.location.hash) window.scrollTo({ top: 0 });
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [location]);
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
  useScreenChange();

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
      <Suspense fallback={<Splash />}>
      <Switch>
        <Route path="/login" component={LoginPage} />
        <Route path="/welcome" component={WelcomePage} />
        <Route path="/forgot" component={ForgotPage} />
        <Route path="/reset" component={ResetPage} />
        <Route path="/privacy" component={PrivacyPage} />
        <Route path="/terms" component={TermsPage} />
        <Route path="/auth"><Redirect to="/login" /></Route>
        <Route component={SignedIn} />
      </Switch>
      </Suspense>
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
