import { cn } from "@/lib/utils";

/** The KidSpin logo: a kid spinning the good/bad prize wheel. Same artwork as the app icon. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <img
      src="/icon.svg?v=3"
      alt=""
      aria-hidden="true"
      draggable={false}
      className={cn("h-9 w-9 select-none rounded-[22%] dark:ring-1 dark:ring-white/20", className)}
    />
  );
}
