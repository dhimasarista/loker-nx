"use client";

import type { LockerView } from "@loker/core";
import { DoorOpen } from "lucide-react";
import { StatusChip, type StatusTone } from "@/components/app/status-chip";
import {
  DataTable,
  type DataTableColumn,
  type DataTablePage,
} from "@/components/data-table/data-table";
import {
  adminReleaseAction,
  setLockerDisabledAction,
} from "@/lib/actions/admin-actions";
import { DOOR_LABEL, LOCKER_STATUS_LABEL, PHASE_LABEL } from "@/lib/labels";
import { ActionButton } from "@/app/app/dashboard/_components/action-button";
import { UnlockButton } from "./unlock-button";

const STATUS_TONE: Readonly<Record<LockerView["status"], StatusTone>> = {
  available: "ok",
  assigned: "use",
  disabled: "off",
};

function DoorCell({
  door,
  warned,
}: {
  door: LockerView["door"];
  warned: boolean;
}) {
  if (warned) {
    return (
      <StatusChip tone="alert" icon={DoorOpen}>
        Pintu belum tertutup
      </StatusChip>
    );
  }
  if (door === "open") {
    return (
      <StatusChip tone="alert" icon={DoorOpen}>
        {DOOR_LABEL.open}
      </StatusChip>
    );
  }
  return (
    <span className={door === "unknown" ? "text-muted-foreground" : undefined}>
      {DOOR_LABEL[door]}
    </span>
  );
}

function LockerActions({ locker }: { locker: LockerView }) {
  const fields = { lockerId: locker.id };
  return (
    <div className="flex flex-wrap items-start gap-2">
      {locker.status !== "disabled" ? (
        <UnlockButton lockerId={locker.id} size="sm" />
      ) : null}
      {locker.status === "assigned" ? (
        <ActionButton
          action={adminReleaseAction}
          label="Lepas loker"
          fields={fields}
          confirm={{
            title: `Lepas ${locker.label}?`,
            description: `Pemakaian oleh ${locker.holder ?? "pengguna"} diakhiri sekarang. Barang yang masih di dalam menjadi tanggung jawab admin.`,
            confirmLabel: "Lepas",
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
  page,
  doorWarning,
}: {
  lockers: readonly LockerView[];
  page: DataTablePage;
  /** Labels of lockers whose door stayed open too long. */
  doorWarning: readonly string[];
}) {
  const columns: DataTableColumn<LockerView>[] = [
    {
      id: "id",
      header: "ID",
      sortKey: "id",
      className: "font-medium",
      cell: (l) => l.id,
    },
    { id: "label", header: "Label", sortKey: "label", cell: (l) => l.label },
    {
      id: "coil",
      header: "Slot",
      cell: (l) => (
        <span className="font-mono tabular-nums">{l.plcAddress.coil}</span>
      ),
    },
    {
      id: "status",
      header: "Status",
      sortKey: "status",
      cell: (l) => (
        <StatusChip tone={STATUS_TONE[l.status]}>
          {LOCKER_STATUS_LABEL[l.status]}
        </StatusChip>
      ),
    },
    {
      id: "door",
      header: "Pintu",
      cell: (l) => (
        <DoorCell door={l.door} warned={doorWarning.includes(l.label)} />
      ),
    },
    { id: "holder", header: "Pemegang", cell: (l) => l.holder ?? "-" },
    {
      id: "phase",
      header: "Tahap",
      sortKey: "phase",
      cell: (l) => (l.phase ? PHASE_LABEL[l.phase] : "-"),
    },
    {
      id: "actions",
      header: "Aksi",
      className: "md:min-w-[28rem]",
      cell: (l) => <LockerActions locker={l} />,
    },
  ];
  return (
    <DataTable
      label="Daftar loker"
      columns={columns}
      rows={lockers}
      getRowKey={(locker) => locker.id}
      page={page}
      searchLabel="Cari loker"
      searchPlaceholder="Cari ID, label, atau pemegang"
      emptyMessage="Belum ada loker."
    />
  );
}
