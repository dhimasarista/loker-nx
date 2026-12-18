import type { AuditEntry } from "@loker/core";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { auditActionLabel, formatDateTime } from "@/lib/labels";

export function AuditTable({ entries }: { entries: readonly AuditEntry[] }) {
  if (entries.length === 0) {
    return (
      <p className="p-6 text-center text-sm text-muted-foreground">
        Belum ada catatan.
      </p>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Waktu</TableHead>
          <TableHead>Pelaku</TableHead>
          <TableHead>Aksi</TableHead>
          <TableHead>Loker</TableHead>
          <TableHead>Hasil</TableHead>
          <TableHead>Detail</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((entry) => (
          <TableRow key={entry.id}>
            <TableCell>{formatDateTime(entry.createdAt)}</TableCell>
            <TableCell>{entry.actor}</TableCell>
            <TableCell>{auditActionLabel(entry.action)}</TableCell>
            <TableCell>{entry.lockerId ?? "-"}</TableCell>
            <TableCell>{entry.result}</TableCell>
            <TableCell className="max-w-xs truncate">
              {entry.detail ?? "-"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
