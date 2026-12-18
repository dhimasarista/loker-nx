import type { ActiveAssignment } from "@loker/core";
import { CircleHelp, DoorClosed, DoorOpen } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { releaseLockerAction } from "@/lib/actions/locker-actions";
import { DOOR_LABEL, formatDateTime } from "@/lib/labels";
import { formatRemaining } from "@/lib/monitor-format";
import { ActionButton } from "./action-button";
import { ExtendDialog } from "./extend-dialog";
import { UnlockButton } from "./unlock-button";

const DOOR_ICON = {
  open: DoorOpen,
  closed: DoorClosed,
  unknown: CircleHelp,
} as const;

export function MyLockerCard({
  assignment,
  now,
}: {
  assignment: ActiveAssignment;
  now: Date;
}) {
  const DoorIcon = DOOR_ICON[assignment.door];
  return (
    <Card className="w-full sm:max-w-md">
      <CardHeader>
        <CardDescription>Loker kamu</CardDescription>
        <CardTitle className="font-display text-4xl leading-none">
          {assignment.lockerLabel}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-3">
          <div className="flex items-center justify-between gap-4">
            <dt className="text-muted-foreground">Pintu</dt>
            <dd
              className={
                assignment.door === "open"
                  ? "flex items-center gap-2 font-semibold"
                  : "flex items-center gap-2 font-medium"
              }
            >
              <DoorIcon aria-hidden className="size-4" />
              {DOOR_LABEL[assignment.door]}
            </dd>
          </div>
          <div className="flex items-start justify-between gap-4">
            <dt className="text-muted-foreground">Waktu pakai</dt>
            <dd className="text-right">
              <span className="block font-semibold">
                {formatRemaining(assignment.endsAt, now)}
              </span>
              <span className="block text-sm text-muted-foreground">
                sampai {formatDateTime(assignment.endsAt)}
              </span>
            </dd>
          </div>
        </dl>
      </CardContent>
      <CardFooter className="grid gap-3">
        <UnlockButton lockerId={assignment.lockerId} size="lg" fullWidth />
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
      </CardFooter>
    </Card>
  );
}
