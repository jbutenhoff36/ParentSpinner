import { RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Shown when a screen's data couldn't be loaded (no connection, or the server was busy),
 * so a hiccup never looks like an empty family or a missing profile.
 */
export function LoadError({ onRetry, retrying, className }: { onRetry: () => void; retrying?: boolean; className?: string }) {
  return (
    <div className={cn("surface flex flex-col items-center px-6 py-10 text-center", className)} role="alert" data-testid="load-error">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary text-secondary-foreground">
        <WifiOff className="h-6 w-6" aria-hidden="true" />
      </span>
      <h2 className="mt-4 text-lg font-bold">Couldn't load this right now</h2>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
        Check your connection and try again. Nothing was lost.
      </p>
      <Button className="mt-5" onClick={onRetry} disabled={retrying} data-testid="button-retry">
        <RefreshCw className={cn(retrying && "animate-spin")} /> {retrying ? "Trying again…" : "Try again"}
      </Button>
    </div>
  );
}
