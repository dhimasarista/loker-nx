import type { ActiveAssignment } from "@loker/core";
import { Badge } from "@/components/ui/badge";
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
import { ActionButton } from "./action-button";
import { ExtendDialog } from "./extend-dialog";
import { UnlockButton } from "./unlock-button";

export function MyLockerCard({ assignment }: { assignment: ActiveAssignment }) {
  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardDescription>Loker kamu</CardDescription>
        <CardTitle className="text-2xl">{assignment.lockerLabel}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">Pintu</span>
          <Badge variant={assignment.door === "open" ? "default" : "outline"}>
            {DOOR_LABEL[assignment.door]}
          </Badge>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground">Berlaku sampai</span>
          <span className="font-medium">
            {formatDateTime(assignment.endsAt)}
          </span>
        </div>
      </CardContent>
      <CardFooter className="flex flex-wrap items-start gap-3">
        <UnlockButton lockerId={assignment.lockerId} size="lg" />
        <ExtendDialog lockerLabel={assignment.lockerLabel} />
        <ActionButton
          action={releaseLockerAction}
          label="Lepas"
          size="default"
          confirm={{
            title: `Lepas ${assignment.lockerLabel}?`,
            description:
              "Pastikan barangmu sudah diambil. Setelah dilepas, loker bisa dipakai orang lain.",
            confirmLabel: "Lepas loker",
          }}
        />
      </CardFooter>
    </Card>
  );
}
