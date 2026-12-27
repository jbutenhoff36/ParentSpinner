import { Link } from "wouter";
import { BarChart3, ChevronRight } from "lucide-react";

/** Small link card for Home: last month's recap in the first week, this month's after. */
export function RecapCard() {
  const now = new Date();
  const lastMonth = now.getDate() <= 7;
  const d = lastMonth ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : now;
  const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const name = d.toLocaleDateString("en-US", { month: "long" });
  return (
    <Link href={`/recap?month=${month}`} className="surface flex items-center gap-3 p-4 transition-colors hover:bg-muted/60" data-testid="link-recap">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-success-soft text-success">
        <BarChart3 className="h-5 w-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-bold">{lastMonth ? `${name} recap is ready` : `${name} so far`}</span>
        <span className="block text-sm text-muted-foreground">Good and Bad spins, prizes and trades</span>
      </span>
      <ChevronRight className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}
