import type { User } from "@loker/core";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  setUserDisabledAction,
  setUserRoleAction,
} from "@/lib/actions/admin-actions";
import { ROLE_LABEL, formatDateTime } from "@/lib/labels";
import { ActionButton } from "@/app/app/dashboard/_components/action-button";
import { ResetPasswordDialog } from "./reset-password-dialog";

function UserStatus({ user }: { user: User }) {
  if (user.disabledAt) return <Badge variant="destructive">Nonaktif</Badge>;
  if (user.mustChangePassword) {
    return <Badge variant="outline">Wajib ganti password</Badge>;
  }
  return <Badge variant="secondary">Aktif</Badge>;
}

function RoleAction({ user }: { user: User }) {
  if (user.role === "admin") {
    return (
      <ActionButton
        action={setUserRoleAction}
        label="Jadikan pengguna"
        fields={{ userId: user.id, role: "user" }}
        confirm={{
          title: `Turunkan ${user.email}?`,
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

function UserActions({ user, isSelf }: { user: User; isSelf: boolean }) {
  if (isSelf) {
    return (
      <span className="text-xs text-muted-foreground">
        Kelola akunmu di halaman Akun
      </span>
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
      <ResetPasswordDialog userId={user.id} email={user.email} />
      <ActionButton
        action={setUserDisabledAction}
        label="Nonaktifkan"
        variant="destructive"
        fields={{ userId: user.id, disabled: "true" }}
        confirm={{
          title: `Nonaktifkan ${user.email}?`,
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
  currentUserId,
}: {
  users: readonly User[];
  currentUserId: string;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Nama</TableHead>
          <TableHead>Email</TableHead>
          <TableHead>Peran</TableHead>
          <TableHead>Terdaftar</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Aksi</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.map((user) => (
          <TableRow key={user.id}>
            <TableCell className="font-medium">
              {user.name}
              {user.id === currentUserId ? " (kamu)" : ""}
            </TableCell>
            <TableCell>{user.email}</TableCell>
            <TableCell>{ROLE_LABEL[user.role]}</TableCell>
            <TableCell>{formatDateTime(user.createdAt)}</TableCell>
            <TableCell>
              <UserStatus user={user} />
            </TableCell>
            <TableCell>
              <UserActions user={user} isSelf={user.id === currentUserId} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
