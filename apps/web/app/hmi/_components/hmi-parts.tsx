import type { HmiLockerCell, HmiLockerState } from "@loker/core";
import { Check, WifiOff } from "lucide-react";
import { Logo } from "@/components/logo";
import { cn } from "@/lib/utils";
import { shortLabel } from "./hmi-flow";

/*
 * Sizes are in viewport-height units with a pixel floor, so the same screen
 * fits 800x480 and 1024x600 without scrolling and grows on a bigger monitor.
 */
export const TEXT = {
  hero: "text-[max(44px,11dvh)] leading-none",
  headline: "text-[max(40px,9dvh)] leading-tight",
  title: "text-[max(30px,7dvh)] leading-tight",
  body: "text-[max(20px,4.6dvh)] leading-snug",
  small: "text-[max(16px,3.6dvh)] leading-snug",
} as const;

export const STATE_LABEL: Readonly<Record<HmiLockerState, string>> = {
  available: "Tersedia",
  used: "Terpakai",
  disabled: "Nonaktif",
};

const CELL_TONE: Readonly<Record<HmiLockerState, string>> = {
  available: "bg-ok-cell text-cell-ink border-ok-cell",
  used: "bg-use-cell text-cell-ink border-use-cell",
  disabled: "hatch bg-off-cell text-hero-foreground border-off-edge",
};

/** Greyed on the choose screen: not choosable, the state still in words. */
const CELL_OFF = "hatch bg-off-cell text-hero-foreground border-off-edge";

const BUTTON_BASE =
  "inline-flex min-h-12 items-center justify-center gap-[1.5dvh] rounded-xl font-semibold outline-none focus-visible:ring-4 focus-visible:ring-hero-foreground focus-visible:ring-offset-4 focus-visible:ring-offset-hero disabled:opacity-50";

/** Light filled button on the dark ground: the main action of a screen. */
export const BUTTON_PRIMARY = cn(
  BUTTON_BASE,
  "bg-hero-foreground px-[4dvh] text-hero active:bg-hero-muted",
);

/** Outlined button for Batal, Kembali, Bantuan, Tutup. */
export const BUTTON_SECONDARY = cn(
  BUTTON_BASE,
  "border-2 border-hero-edge bg-hero-raised px-[4dvh] text-hero-foreground active:bg-hero-border",
);

export function TopBar({
  online,
  children,
}: {
  online: boolean;
  children?: React.ReactNode;
}) {
  return (
    <header className="flex h-[max(48px,10dvh)] shrink-0 items-center justify-between gap-4">
      <Logo className="text-[max(20px,4.6dvh)] text-hero-foreground" />
      <div className="flex items-center gap-[2dvh]">
        {online ? null : <OfflineBadge />}
        {children}
      </div>
    </header>
  );
}

export function OfflineBadge() {
  return (
    <p
      role="status"
      className={cn(
        TEXT.small,
        "flex items-center gap-2 rounded-full bg-warn-cell px-[2.5dvh] py-[1dvh] font-semibold text-cell-ink",
      )}
    >
      <WifiOff aria-hidden className="size-[max(18px,3.6dvh)]" />
      Offline, mencoba lagi
    </p>
  );
}

/** A locker on the home row: label and state in words, coloured by state. */
export function LockerCell({ locker }: { locker: HmiLockerCell }) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col items-center justify-center gap-[1dvh] rounded-xl border-2 px-2",
        CELL_TONE[locker.state],
      )}
    >
      <span className="max-w-full truncate font-display text-[max(28px,7dvh)] leading-none font-extrabold tracking-tight">
        {shortLabel(locker.label)}
      </span>
      <span className={cn(TEXT.small, "font-semibold")}>
        {STATE_LABEL[locker.state]}
      </span>
    </div>
  );
}

/** A locker on the choose screen; only available ones respond to a tap. */
export function ChoiceCell({
  locker,
  selected,
  onSelect,
}: {
  locker: HmiLockerCell;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const choosable = locker.state === "available";
  return (
    <button
      type="button"
      disabled={!choosable}
      aria-pressed={choosable ? selected : undefined}
      onClick={() => onSelect(locker.id)}
      className={cn(
        "relative flex min-h-12 min-w-0 flex-col items-center justify-center gap-[1dvh] rounded-xl border-2 px-2 outline-none disabled:cursor-default",
        choosable ? CELL_TONE.available : CELL_OFF,
        selected &&
          "ring-[max(4px,0.9dvh)] ring-hero-foreground ring-offset-[max(3px,0.7dvh)] ring-offset-hero",
      )}
    >
      {selected ? (
        <Check
          aria-hidden
          strokeWidth={3}
          className="absolute top-[1.5dvh] right-[1.5dvh] size-[max(22px,5dvh)]"
        />
      ) : null}
      <span className="max-w-full truncate font-display text-[max(32px,8.5dvh)] leading-none font-extrabold tracking-tight">
        {shortLabel(locker.label)}
      </span>
      <span className={cn(TEXT.small, "font-semibold")}>
        {selected ? "Dipilih" : STATE_LABEL[locker.state]}
      </span>
    </button>
  );
}
