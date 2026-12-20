import type { HmiHelp } from "@/lib/server/hmi-status";
import { cn } from "@/lib/utils";
import { BUTTON_PRIMARY, TEXT } from "./hmi-parts";

/**
 * Full-screen Bantuan: the site's contact texts, phone numbers large. Plain
 * text on purpose (no tel: or wa.me links): the kiosk cannot call anyone.
 */
export function HelpOverlay({
  help,
  onClose,
}: {
  help: HmiHelp;
  onClose: () => void;
}) {
  const labelled = help.lines.filter((line) => line.label !== "");
  const plain = help.lines.filter((line) => line.label === "");
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="hmi-help-title"
      className="fixed inset-0 z-50 flex flex-col gap-[3dvh] bg-hero p-[4dvh] text-hero-foreground"
    >
      <div className="flex shrink-0 items-start justify-between gap-4">
        <h1
          id="hmi-help-title"
          className={cn(TEXT.headline, "font-display font-bold")}
        >
          {help.title}
        </h1>
        <button
          type="button"
          onClick={onClose}
          className={cn(BUTTON_PRIMARY, TEXT.body, "h-[max(56px,13dvh)]")}
        >
          Tutup
        </button>
      </div>
      <div className="flex min-h-0 flex-col gap-[2dvh] overflow-hidden">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-[4dvh] gap-y-[2dvh]">
          {labelled.map((line) => (
            <div key={line.key} className="contents">
              <dt className={cn(TEXT.body, "text-hero-muted")}>{line.label}</dt>
              <dd
                className={cn(
                  "min-w-0 break-words",
                  line.large
                    ? "font-display text-[max(36px,8.5dvh)] leading-tight font-bold tabular-nums"
                    : cn(TEXT.body, "font-medium"),
                )}
              >
                {line.value}
              </dd>
            </div>
          ))}
        </dl>
        {plain.map((line) => (
          <p key={line.key} className={cn(TEXT.body, "font-medium")}>
            {line.value}
          </p>
        ))}
      </div>
    </div>
  );
}
