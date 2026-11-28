import { useQuery } from "@tanstack/react-query";
import { Scale, TriangleAlert } from "lucide-react";
import type { Consequence } from "@shared/schema";
import { cn } from "@/lib/utils";

/** How many items are on the Good and Bad wheels, and whether they match. */
export function useWheelBalance() {
  const { data: all, isLoading } = useQuery<Consequence[]>({ queryKey: ["/api/consequences"] });
  const good = all?.filter((c) => c.type === "good").length ?? 0;
  const bad = all?.filter((c) => c.type === "bad").length ?? 0;
  const bigBad = all?.filter((c) => c.type === "fighting").length ?? 0;
  return { good, bad, bigBad, balanced: good === bad, ready: !isLoading && !!all };
}

/**
 * We recommend (but don't force) the same number of Good and Bad items,
 * so the wheels feel fair to kids: not just a prize machine, and not just punishment.
 */
export function WheelBalanceNotice({ className }: { className?: string }) {
  const { good, bad, bigBad, balanced, ready } = useWheelBalance();
  if (!ready) return null;
  if (balanced) {
    return (
      <div className={cn("flex items-start gap-3 rounded-2xl bg-secondary/60 p-3 text-sm", className)} role="status" data-testid="wheel-balance-ok">
        <Scale className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
        <p>
          <span className="font-bold">Balanced.</span> {good} Good and {bad} Bad. Keeping these even makes the wheels feel fair.
          {bigBad > 0 && <> The Big Bad wheel ({bigBad}) is extra, for the serious stuff, so it doesn't need to match.</>}
        </p>
      </div>
    );
  }
  const more = good > bad ? "Bad" : "Good";
  const diff = Math.abs(good - bad);
  return (
    <div className={cn("flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100", className)} role="status" data-testid="wheel-balance-warning">
      <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden="true" />
      <p>
        <span className="font-bold">Not balanced yet:</span> {good} Good and {bad} Bad.
        We recommend the same number on each, so kids see it as fair and not just {good > bad ? "a prize machine" : "punishment"}.
        Add {diff} more to the {more} wheel, or remove {diff} from the other.
      </p>
    </div>
  );
}
