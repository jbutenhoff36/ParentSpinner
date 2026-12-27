import { forwardRef } from "react";
import type { LucideIcon, LucideProps } from "lucide-react";

/** A small prize wheel with its pointer, drawn to match the other line icons. */
export const WheelIcon = forwardRef<SVGSVGElement, LucideProps>(function WheelIcon({ size = 24, strokeWidth = 2, absoluteStrokeWidth: _, ...props }, ref) {
  return (
    <svg ref={ref} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <circle cx="12" cy="13.5" r="8.5" />
      <path d="M12 13.5 4.64 9.25M12 13.5l7.36-4.25M12 13.5V22" />
      <path d="M9.75 1.5h4.5L12 6z" fill="currentColor" />
    </svg>
  );
}) as LucideIcon;
