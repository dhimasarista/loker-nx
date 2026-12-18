"use client";

import type { AuditEntry } from "@loker/core";
import {
  DataTable,
  type DataTableColumn,
  type DataTablePage,
} from "@/components/data-table/data-table";
import { auditActionLabel, formatDateTime } from "@/lib/labels";

const COLUMNS: DataTableColumn<AuditEntry>[] = [
  {
    id: "time",
    header: "Waktu",
    sortKey: "time",
    cell: (e) => formatDateTime(e.createdAt),
  },
  { id: "actor", header: "Pelaku", sortKey: "actor", cell: (e) => e.actor },
  {
    id: "action",
    header: "Aksi",
    sortKey: "action",
    cell: (e) => auditActionLabel(e.action),
  },
  {
    id: "locker",
    header: "Loker",
    sortKey: "locker",
    cell: (e) => e.lockerId ?? "-",
  },
  { id: "result", header: "Hasil", sortKey: "result", cell: (e) => e.result },
  {
    id: "detail",
    header: "Detail",
    className: "sm:max-w-xs sm:truncate",
    cell: (e) => e.detail ?? "-",
  },
];

export function AuditTable({
  entries,
  page,
}: {
  entries: readonly AuditEntry[];
  page: DataTablePage;
}) {
  return (
    <DataTable
      label="Catatan audit"
      columns={COLUMNS}
      rows={entries}
      getRowKey={(entry) => entry.id}
      page={page}
      searchLabel="Cari catatan audit"
      searchPlaceholder="Cari pelaku, aksi, loker, atau detail"
      emptyMessage="Belum ada catatan."
    />
  );
}
