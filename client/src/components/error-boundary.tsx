import { Component, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

const RELOADED_AT = "ks-reloaded-at";

/** A screen's file wouldn't download: usually a new version went out while this one was open. */
const isMissingFile = (e: unknown) => /dynamically imported module|Importing a module script failed|module script|Unable to preload/i.test(String((e as Error)?.message ?? e));

/** Reloads to pick up the new version, but never twice within a minute, so it can't loop. */
function reloadOnce(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_AT) || 0) < 60_000) return false;
    sessionStorage.setItem(RELOADED_AT, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

/** Without this, one broken screen would leave the whole app blank. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    if (navigator.onLine && isMissingFile(error)) reloadOnce();
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="mx-auto flex min-h-[100dvh] max-w-md items-center px-4">
        <div className="surface flex w-full flex-col items-center px-6 py-10 text-center" role="alert" data-testid="app-error">
          <h1 className="text-lg font-bold">This screen didn't open</h1>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">Check your connection, then reload. Nothing was lost.</p>
          <Button className="mt-5" onClick={() => window.location.assign("/")}><RefreshCw /> Reload KidSpin</Button>
        </div>
      </main>
    );
  }
}
