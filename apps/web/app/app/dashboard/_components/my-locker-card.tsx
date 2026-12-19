import type { ActiveAssignment } from "@loker/core";
import { CircleHelp, DoorClosed, DoorOpen } from "lucide-react";
import { StatusChip } from "@/components/app/status-chip";
import { releaseLockerAction } from "@/lib/actions/locker-actions";
import { DOOR_LABEL, formatDateTime } from "@/lib/labels";
import { formatRemaining } from "@/lib/monitor-format";
import { cn } from "@/lib/utils";
import { ActionButton } from "./action-button";
import { ExtendDialog } from "./extend-dialog";
import { UnlockButton } from "./unlock-button";

/** Same window as "Segera berakhir" on the monitor. */
const ENDING_SOON_MS = 24 * 60 * 60 * 1000;

const DOOR = {
  open: { Icon: DoorOpen, tone: "alert" },
  closed: { Icon: DoorClosed, tone: "neutral" },
  unknown: { Icon: CircleHelp, tone: "off" },
} as const;

/**
 * The phone view's focal point: the locker in the colour of its state, the
 * time left in words above the exact end, then the actions at thumb height.
 */
export function MyLockerCard({
  assignment,
  now,
  canUnlock = true,
}: {
  assignment: ActiveAssignment;
  now: Date;
  /** False while a presence check an admin switched on has not passed. */
  canUnlock?: boolean;
}) {
  const door = DOOR[assignment.door];
  const endingSoon =
    Date.parse(assignment.endsAt) - now.getTime() <= ENDING_SOON_MS;
  return (
    <section
      data-slot="card"
      aria-labelledby="my-locker-title"
      className="w-full overflow-hidden rounded-xl border bg-card"
    >
      <div
        className={cn(
          "flex flex-col gap-4 border-b px-4 py-5 sm:px-6",
          endingSoon
            ? "border-warn-ink/20 bg-warn text-warn-ink"
            : "border-use-ink/20 bg-use text-use-ink",
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">Sedang kamu pakai</p>
            <h2
              id="my-locker-title"
              className="mt-1 font-display text-4xl leading-none font-semibold"
            >
              {assignment.lockerLabel}
            </h2>
          </div>
          <StatusChip tone={endingSoon ? "warn" : "use"} className="bg-card/70">
            {endingSoon ? "Segera berakhir" : "Dipakai"}
          </StatusChip>
        </div>
        <div>
          <p className="font-display text-2xl font-semibold tabular-nums">
            {formatRemaining(assignment.endsAt, now)}
          </p>
          <p className="text-sm tabular-nums">
            sampai {formatDateTime(assignment.endsAt)}
          </p>
        </div>
      </div>
      <dl className="flex items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <dt className="text-muted-foreground">Pintu</dt>
        <dd>
          <StatusChip tone={door.tone} icon={door.Icon} className="text-sm">
            {DOOR_LABEL[assignment.door]}
          </StatusChip>
        </dd>
      </dl>
      <div className="grid gap-3 border-t bg-inset px-4 py-4 sm:px-6">
        <UnlockButton
          lockerId={assignment.lockerId}
          size="lg"
          fullWidth
          disabled={!canUnlock}
        />
        <div className="grid grid-cols-2 gap-3">
          <ExtendDialog lockerLabel={assignment.lockerLabel} fullWidth />
          <ActionButton
            action={releaseLockerAction}
            label="Lepas"
            size="default"
            fullWidth
            confirm={{
              title: `Lepas ${assignment.lockerLabel}?`,
              description:
                "Pastikan barangmu sudah diambil. Setelah dilepas, loker bisa dipakai orang lain.",
              confirmLabel: "Lepas loker",
            }}
          />
        </div>
      </div>
    </section>
  );
}
