import { cn } from "@/lib/utils";

const Bone = ({ className }: { className?: string }) => <div className={cn("rounded-xl bg-foreground/10", className)} />;

/** Grey shapes in the place of what's still loading, so the page doesn't jump when it arrives. */
export function LoadingCards({ count = 1, rows = 2, className }: { count?: number; rows?: number; className?: string }) {
  return (
    <div className={className} role="status" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="surface animate-pulse space-y-4 p-4 lg:p-5" aria-hidden="true">
          <div className="flex items-center gap-3">
            <Bone className="h-14 w-14 shrink-0 rounded-2xl" />
            <div className="flex-1 space-y-2">
              <Bone className="h-4 w-1/2" />
              <Bone className="h-3 w-1/3" />
            </div>
          </div>
          {Array.from({ length: rows }, (_, r) => <Bone key={r} className="h-11 w-full" />)}
        </div>
      ))}
    </div>
  );
}
