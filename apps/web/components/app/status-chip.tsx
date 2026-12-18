import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type StatusTone = "ok" | "use" | "warn" | "alert" | "off" | "neutral";

/**
 * Fill + ink per tone from the semantic set (DESIGN.md). "off" is striped,
 * because disabled or unread has no colour of its own.
 */
const TONE: Readonly<Record<StatusTone, string>> = {
  ok: "border-ok-ink/20 bg-ok text-ok-ink",
  use: "border-use-ink/20 bg-use text-use-ink",
  warn: "border-warn-ink/25 bg-warn text-warn-ink",
  alert: "border-alert-ink/25 bg-alert text-alert-ink",
  off: "hatch border-border-strong/60 bg-inset text-muted-foreground",
  neutral: "border-border bg-inset text-foreground",
};

type StatusChipProps = {
  tone: StatusTone;
  children: React.ReactNode;
  icon?: LucideIcon;
  className?: string;
};

/** A state in words on a pill. The words carry the meaning, the colour helps. */
export function StatusChip({
  tone,
  children,
  icon: Icon,
  className,
}: StatusChipProps) {
  return (
    <span
      data-tone={tone}
      className={cn(
        "inline-flex w-fit shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs leading-5 font-medium whitespace-nowrap",
        TONE[tone],
        className,
      )}
    >
      {Icon ? <Icon aria-hidden className="size-3.5 shrink-0" /> : null}
      {children}
    </span>
  );
}
