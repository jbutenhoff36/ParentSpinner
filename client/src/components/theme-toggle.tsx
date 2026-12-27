import { Check, Monitor, Moon, Sun } from "lucide-react";
import { useTheme, type ThemeChoice } from "@/lib/theme";
import { choiceKeys } from "@/lib/choice-keys";
import { cn } from "@/lib/utils";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

const OPTIONS: { value: ThemeChoice; label: string; icon: typeof Sun }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Auto", icon: Monitor },
];

/** Light / Dark / Auto switch. Auto follows the phone or computer setting. */
export function ThemeToggle({ className, compact }: { className?: string; compact?: boolean }) {
  const [theme, setTheme] = useTheme();
  return (
    <div className={cn("keep-row flex rounded-xl bg-muted p-1", className)} role="radiogroup" aria-label="Appearance" onKeyDown={choiceKeys}>
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={theme === o.value}
          tabIndex={theme === o.value ? 0 : -1}
          aria-label={compact ? o.label : undefined}
          title={o.value === "system" ? "Match my device" : o.label}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setTheme(o.value);
          }}
          data-testid={`theme-${o.value}`}
          className={cn(
            "flex flex-1 items-center justify-center min-h-9 min-w-9 gap-1.5 rounded-lg px-2 text-xs font-semibold transition-colors",
            theme === o.value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <o.icon className="h-4 w-4" aria-hidden="true" />
          {!compact && o.label}
        </button>
      ))}
    </div>
  );
}

/** The same choice as one small button, for the top bar on phones and tablets. */
export function ThemeMenu({ className }: { className?: string }) {
  const [theme, setTheme] = useTheme();
  const now = OPTIONS.find((o) => o.value === theme) ?? OPTIONS[2];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground", className)}
        aria-label={`Appearance: ${now.label}`} data-testid="button-theme-menu"
      >
        <now.icon className="h-5 w-5" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {OPTIONS.map((o) => (
          <DropdownMenuItem key={o.value} role="menuitemradio" aria-checked={theme === o.value} onClick={() => setTheme(o.value)} data-testid={`theme-menu-${o.value}`}>
            <o.icon /> {o.value === "system" ? "Match my device" : o.label}
            {theme === o.value && <Check className="ml-auto text-primary" aria-hidden="true" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
