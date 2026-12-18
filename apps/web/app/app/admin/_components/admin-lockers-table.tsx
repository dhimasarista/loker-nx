import type { LockerView } from "@loker/core";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  adminReleaseAction,
  setLockerDisabledAction,
} from "@/lib/actions/admin-actions";
import { DOOR_LABEL, LOCKER_STATUS_LABEL, formatDateTime } from "@/lib/labels";
import { ActionButton } from "@/app/app/dashboard/_components/action-button";
import { AssignDialog } from "./assign-dialog";
import { UnlockButton } from "@/app/app/dashboard/_components/unlock-button";

type UserOption = { readonly id: string; readonly label: string };

function LockerActions({
  locker,
  users,
}: {
  locker: LockerView;
  users: readonly UserOption[];
}) {
  const fields = { lockerId: locker.id };
  return (
    <div className="flex flex-wrap items-start gap-2">
      {locker.status !== "disabled" ? (
        <UnlockButton lockerId={locker.id} size="sm" />
      ) : null}
      {locker.status === "available" ? (
        <AssignDialog
          lockerId={locker.id}
          lockerLabel={locker.label}
          users={users}
        />
      ) : null}
      {locker.status === "assigned" ? (
        <ActionButton
          action={adminReleaseAction}
          label="Lepas"
          fields={fields}
          confirm={{
            title: `Lepas ${locker.label}?`,
            description: `Pemakaian oleh ${locker.holder ?? "pengguna"} diakhiri sekarang.`,
            confirmLabel: "Lepas loker",
          }}
        />
      ) : null}
      {locker.status === "disabled" ? (
        <ActionButton
          action={setLockerDisabledAction}
          label="Aktifkan"
          fields={{ ...fields, disabled: "false" }}
        />
      ) : (
        <ActionButton
          action={setLockerDisabledAction}
          label="Nonaktifkan"
          fields={{ ...fields, disabled: "true" }}
          variant="ghost"
        />
      )}
    </div>
  );
}

export function AdminLockersTable({
  lockers,
  users,
}: {
  lockers: readonly LockerView[];
  users: readonly UserOption[];
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>ID</TableHead>
          <TableHead>Label</TableHead>
          <TableHead>Coil</TableHead>
          <TableHead>Input</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Pintu</TableHead>
          <TableHead>Pemegang</TableHead>
          <TableHead>Sampai</TableHead>
          <TableHead>Aksi</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {lockers.map((locker) => (
          <TableRow key={locker.id}>
            <TableCell className="font-medium">{locker.id}</TableCell>
            <TableCell>{locker.label}</TableCell>
            <TableCell>{locker.plcAddress.coil}</TableCell>
            <TableCell>{locker.plcAddress.doorInput}</TableCell>
            <TableCell>
              <Badge
                variant={
                  locker.status === "available" ? "secondary" : "outline"
                }
              >
                {LOCKER_STATUS_LABEL[locker.status]}
              </Badge>
            </TableCell>
            <TableCell>{DOOR_LABEL[locker.door]}</TableCell>
            <TableCell>{locker.holder ?? "-"}</TableCell>
            <TableCell>{formatDateTime(locker.endsAt)}</TableCell>
            <TableCell>
              <LockerActions locker={locker} users={users} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
