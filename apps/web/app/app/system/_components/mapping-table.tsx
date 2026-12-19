import type { LockerView } from "@loker/core";
import { DoorOpen } from "lucide-react";
import { StatusChip } from "@/components/app/status-chip";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DOOR_LABEL, LOCKER_STATUS_LABEL } from "@/lib/labels";
import { RewireDialog } from "./rewire-dialog";

export function MappingTable({ lockers }: { lockers: readonly LockerView[] }) {
  if (lockers.length === 0) {
    return (
      <p className="p-4 text-sm text-muted-foreground">Belum ada loker.</p>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="px-4 sm:px-5">Loker</TableHead>
          <TableHead>Coil (FC05)</TableHead>
          <TableHead>Door input (FC02)</TableHead>
          <TableHead>Door</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Action</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {lockers.map((locker) => (
          <TableRow key={locker.id}>
            <TableCell className="px-4 sm:px-5">
              <div className="font-medium">{locker.id}</div>
              <div className="text-xs text-muted-foreground">
                {locker.label}
              </div>
            </TableCell>
            <TableCell className="font-mono">
              {locker.plcAddress.coil}
            </TableCell>
            <TableCell className="font-mono">
              {locker.plcAddress.doorInput}
            </TableCell>
            <TableCell>
              {locker.door === "open" ? (
                <StatusChip tone="alert" icon={DoorOpen}>
                  {DOOR_LABEL.open}
                </StatusChip>
              ) : (
                <span
                  className={
                    locker.door === "unknown"
                      ? "text-muted-foreground"
                      : undefined
                  }
                >
                  {DOOR_LABEL[locker.door]}
                </span>
              )}
            </TableCell>
            <TableCell>
              <StatusChip
                tone={
                  locker.status === "available"
                    ? "ok"
                    : locker.status === "assigned"
                      ? "use"
                      : "off"
                }
              >
                {LOCKER_STATUS_LABEL[locker.status]}
              </StatusChip>
            </TableCell>
            <TableCell className="text-right">
              <RewireDialog
                lockerId={locker.id}
                lockerLabel={locker.label}
                coil={locker.plcAddress.coil}
                doorInput={locker.plcAddress.doorInput}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
