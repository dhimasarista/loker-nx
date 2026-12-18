import { cookies } from "next/headers";
import { PageHeader } from "@/components/app/page-header";
import { getDb } from "@/lib/server/db";
import { getEnv } from "@/lib/server/env";
import { loadDashboard } from "@/lib/server/dashboard-data";
import { PRESENCE_COOKIE } from "@/lib/server/presence";
import { requireAdmin } from "@/lib/server/session";
import { LiveUpdates } from "../dashboard/_components/live-updates";
import { MyLockerCard } from "../dashboard/_components/my-locker-card";
import { AdminPanel } from "./_components/admin-panel";

export const dynamic = "force-dynamic";

/**
 * Everything the admin used to do below the dashboard: lockers, users and
 * the audit log, plus the admin's own locker if they hold one, since the
 * dashboard is now the wall monitor for admins.
 */
export default async function AdminPage() {
  const user = await requireAdmin();
  const store = await cookies();
  const now = new Date();
  const data = loadDashboard(
    getDb(),
    user,
    store.get(PRESENCE_COOKIE)?.value,
    getEnv().WIFI_NAME,
    now,
  );

  return (
    <div className="space-y-8">
      <LiveUpdates />
      <PageHeader
        title="Kelola"
        description="Tambah dan atur loker, kelola akun pengguna, dan baca catatan audit."
      />
      {data.assignment ? (
        <MyLockerCard assignment={data.assignment} now={now} />
      ) : null}
      {data.admin ? (
        <AdminPanel data={data.admin} currentUserId={user.id} />
      ) : null}
    </div>
  );
}
