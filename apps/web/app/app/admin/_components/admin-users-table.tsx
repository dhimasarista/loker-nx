"use client";

import type { User } from "@loker/core";
import {
  DataTable,
  type DataTableColumn,
  type DataTablePage,
} from "@/components/data-table/data-table";
import { StatusChip } from "@/components/app/status-chip";
import {
  regenerateBarcodeAction,
  setUserDisabledAction,
  setUserRoleAction,
} from "@/lib/actions/admin-actions";
import { userLabel } from "@/lib/identity";
import { ROLE_LABEL, formatDateTime } from "@/lib/labels";
import { ActionButton } from "@/app/app/dashboard/_components/action-button";
import { ResetPasswordDialog } from "./reset-password-dialog";

function UserStatus({ user }: { user: User }) {
  if (user.disabledAt) return <StatusChip tone="off">Nonaktif</StatusChip>;
  if (user.mustChangePassword) {
    return <StatusChip tone="warn">Wajib ganti password</StatusChip>;
  }
  return <StatusChip tone="ok">Aktif</StatusChip>;
}

function UserIdentity({ user }: { user: User }) {
  return (
    <>
      {user.nim ? <span className="block tabular-nums">{user.nim}</span> : null}
      {user.email ? (
        <span className="block break-all">{user.email}</span>
      ) : null}
    </>
  );
}

function RoleAction({ user }: { user: User }) {
  if (user.role === "admin") {
    return (
      <ActionButton
        action={setUserRoleAction}
        label="Jadikan pengguna"
        fields={{ userId: user.id, role: "user" }}
        confirm={{
          title: `Turunkan ${userLabel(user)}?`,
          description: "Akses admin akan dicabut.",
          confirmLabel: "Turunkan",
        }}
      />
    );
  }
  return (
    <ActionButton
      action={setUserRoleAction}
      label="Jadikan admin"
      fields={{ userId: user.id, role: "admin" }}
    />
  );
}

function RegenerateBarcode({ user }: { user: User }) {
  return (
    <ActionButton
      action={regenerateBarcodeAction}
      label="Barcode baru"
      fields={{ userId: user.id }}
      confirm={{
        title: `Buat barcode baru untuk ${userLabel(user)}?`,
        description:
          "Barcode lama langsung tidak berlaku. Pengguna membuka barcode baru di halaman Status. Loker yang sedang dipakai tetap miliknya.",
        confirmLabel: "Buat barcode baru",
      }}
    />
  );
}

function UserActions({ user, isSelf }: { user: User; isSelf: boolean }) {
  if (isSelf) {
    return (
      <div className="flex flex-wrap items-start gap-2">
        <RegenerateBarcode user={user} />
        <span className="text-xs text-muted-foreground">
          Password diganti di halaman Akun
        </span>
      </div>
    );
  }
  if (user.disabledAt) {
    return (
      <ActionButton
        action={setUserDisabledAction}
        label="Aktifkan"
        fields={{ userId: user.id, disabled: "false" }}
      />
    );
  }
  return (
    <div className="flex flex-wrap items-start gap-2">
      <RoleAction user={user} />
      <RegenerateBarcode user={user} />
      <ResetPasswordDialog userId={user.id} label={userLabel(user)} />
      <ActionButton
        action={setUserDisabledAction}
        label="Nonaktifkan"
        variant="destructive"
        fields={{ userId: user.id, disabled: "true" }}
        confirm={{
          title: `Nonaktifkan ${userLabel(user)}?`,
          description:
            "Pengguna dikeluarkan dari semua perangkat dan tidak bisa masuk. Riwayat dan audit tetap tersimpan. Bisa diaktifkan lagi kapan saja.",
          confirmLabel: "Nonaktifkan",
        }}
      />
    </div>
  );
}

export function AdminUsersTable({
  users,
  page,
  currentUserId,
}: {
  users: readonly User[];
  page: DataTablePage;
  currentUserId: string;
}) {
  const columns: DataTableColumn<User>[] = [
    {
      id: "name",
      header: "Nama",
      sortKey: "name",
      className: "font-medium",
      cell: (user) => (
        <>
          {user.name}
          {user.id === currentUserId ? " (kamu)" : ""}
        </>
      ),
    },
    {
      id: "email",
      header: "NIM / Email",
      sortKey: "email",
      cell: (u) => <UserIdentity user={u} />,
    },
    {
      id: "barcode",
      header: "Barcode",
      cell: (u) => <span className="font-mono tracking-wide">{u.barcode}</span>,
    },
    {
      id: "role",
      header: "Peran",
      sortKey: "role",
      cell: (u) => ROLE_LABEL[u.role],
    },
    {
      id: "createdAt",
      header: "Terdaftar",
      sortKey: "createdAt",
      cell: (u) => formatDateTime(u.createdAt),
    },
    { id: "status", header: "Status", cell: (u) => <UserStatus user={u} /> },
    {
      id: "actions",
      header: "Aksi",
      className: "md:min-w-[26rem]",
      cell: (u) => <UserActions user={u} isSelf={u.id === currentUserId} />,
    },
  ];
  return (
    <DataTable
      label="Daftar pengguna"
      columns={columns}
      rows={users}
      getRowKey={(user) => user.id}
      page={page}
      searchLabel="Cari pengguna"
      searchPlaceholder="Cari nama, NIM, email, atau barcode"
      emptyMessage="Belum ada pengguna."
    />
  );
}
