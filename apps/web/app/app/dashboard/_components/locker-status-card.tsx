import type { UserStatus } from "@loker/core";
import { PanelHeader } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { phaseText } from "@/lib/locker-status";

/**
 * The user's locker in plain words: which one and what to do now. It moves
 * on by itself (LiveUpdates) when the door closes.
 */
export function LockerStatusCard({
  assignment,
}: {
  assignment: UserStatus["assignment"];
}) {
  if (!assignment) {
    return (
      <section
        aria-labelledby="locker-status-title"
        className="overflow-hidden rounded-xl border bg-card"
      >
        <PanelHeader titleId="locker-status-title" title="Loker kamu" />
        <p className="px-4 py-4 sm:px-5">
          Kamu belum menyimpan barang.
          <span className="mt-1 block text-sm text-muted-foreground">
            Pilih Simpan di layar loker, lalu scan barcode kamu.
          </span>
        </p>
      </section>
    );
  }
  const text = phaseText(assignment.phase, assignment.lockerLabel);
  return (
    <section
      aria-labelledby="locker-status-title"
      className="overflow-hidden rounded-xl border bg-card"
    >
      <div className="flex flex-col gap-3 border-b border-use-ink/20 bg-use px-4 py-5 text-use-ink sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">Loker kamu</p>
            <h2
              id="locker-status-title"
              className="mt-1 font-display text-4xl leading-none font-semibold"
            >
              {assignment.lockerLabel}
            </h2>
          </div>
          <StatusChip tone="use" className="bg-card/70">
            {text.chip}
          </StatusChip>
        </div>
      </div>
      <p role="status" className="px-4 py-4 text-lg sm:px-5">
        {text.message}
      </p>
    </section>
  );
}
