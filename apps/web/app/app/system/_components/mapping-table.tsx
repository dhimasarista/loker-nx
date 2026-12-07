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
          <TableHead>Loker</TableHead>
          <TableHead>Coil (FC05)</TableHead>
          <TableHead>Input pintu (FC02)</TableHead>
          <TableHead>Pintu</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Aksi</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {lockers.map((locker) => (
          <TableRow key={locker.id}>
            <TableCell>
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
              <Badge variant={locker.door === "open" ? "default" : "outline"}>
                {DOOR_LABEL[locker.door]}
              </Badge>
            </TableCell>
            <TableCell>{LOCKER_STATUS_LABEL[locker.status]}</TableCell>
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
