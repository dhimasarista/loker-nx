import type { AdminTabData } from "@/lib/server/admin-data";
import { AdminLockersTable } from "./admin-lockers-table";
import { AdminTabs } from "./admin-tabs";
import { AdminUsersTable } from "./admin-users-table";
import { AuditTable } from "./audit-table";
import { CreateLockerForm } from "./create-locker-form";

const CARD = "min-w-0 overflow-hidden rounded-xl border bg-card";

function ActiveTable({
  data,
  currentUserId,
}: {
  data: AdminTabData;
  currentUserId: string;
}) {
  switch (data.tab) {
    case "lockers":
      return (
        <>
          <div className={CARD}>
            <AdminLockersTable
              lockers={data.page.items}
              page={data.page}
              users={data.users.map((user) => ({
                id: user.id,
                label: `${user.name} (${user.email})`,
              }))}
            />
          </div>
          <CreateLockerForm />
        </>
      );
    case "users":
      return (
        <div className={CARD}>
          <AdminUsersTable
            users={data.page.items}
            page={data.page}
            currentUserId={currentUserId}
          />
        </div>
      );
    case "audit":
      return (
        <div className={CARD}>
          <AuditTable entries={data.page.items} page={data.page} />
        </div>
      );
  }
}

export function AdminPanel({
  data,
  currentUserId,
}: {
  data: AdminTabData;
  currentUserId: string;
}) {
  return (
    <section aria-label="Data loker, pengguna, dan audit">
      <AdminTabs active={data.tab}>
        <ActiveTable data={data} currentUserId={currentUserId} />
      </AdminTabs>
    </section>
  );
}
