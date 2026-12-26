import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import { Input, type InputProps } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** A password or PIN box with a Show button, so people can check what they typed. */
export const PasswordInput = React.forwardRef<HTMLInputElement, Omit<InputProps, "type"> & { what?: string }>(
  ({ className, what = "password", ...props }, ref) => {
    const [show, setShow] = React.useState(false);
    const Icon = show ? EyeOff : Eye;
    return (
      <div className="relative">
        <Input ref={ref} type={show ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={cn("pr-12", className)} {...props} />
        <button
          type="button" onClick={() => setShow(!show)} aria-pressed={show} aria-label={`Show ${what}`}
          className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    );
  },
);
PasswordInput.displayName = "PasswordInput";
