import type { User } from "@loker/core";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { setUserRoleAction } from "@/lib/actions/admin-actions";
import { ROLE_LABEL, formatDateTime } from "@/lib/labels";
import { ActionButton } from "./action-button";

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
              {user.role === "admin" ? (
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
              ) : (
                <ActionButton
                  action={setUserRoleAction}
                  label="Jadikan admin"
                  fields={{ userId: user.id, role: "admin" }}
                />
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
