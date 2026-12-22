import type { AdminTabData } from "@/lib/server/admin-data";
import { AdminLockersTable } from "./admin-lockers-table";
import { AdminTabs } from "./admin-tabs";
import { AdminUsersTable } from "./admin-users-table";
import { AuditTable } from "./audit-table";

const CARD = "min-w-0 overflow-hidden rounded-xl border bg-card";

function ActiveTable({
  data,
  currentUserId,
  doorWarning,
}: {
  data: AdminTabData;
  currentUserId: string;
  doorWarning: readonly string[];
}) {
  switch (data.tab) {
    case "lockers":
      return (
        <div className={CARD}>
          <AdminLockersTable
            lockers={data.page.items}
            page={data.page}
            doorWarning={doorWarning}
          />
        </div>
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
  doorWarning,
}: {
  data: AdminTabData;
  currentUserId: string;
  doorWarning: readonly string[];
}) {
  return (
    <section aria-label="Data loker, pengguna, dan audit">
      <AdminTabs active={data.tab}>
        <ActiveTable
          data={data}
          currentUserId={currentUserId}
          doorWarning={doorWarning}
        />
      </AdminTabs>
    </section>
  );
}
