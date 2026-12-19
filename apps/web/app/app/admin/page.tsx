import { getActiveAssignment } from "@loker/core";
import { PageHeader } from "@/components/app/page-header";
import { parseAdminTab } from "@/lib/admin-tabs";
import { loadAdminTab } from "@/lib/server/admin-data";
import { getDb } from "@/lib/server/db";
import { requireAdmin } from "@/lib/server/session";
import { parseTableParams, type SearchParamsInput } from "@/lib/table-params";
import { LiveUpdates } from "../dashboard/_components/live-updates";
import { MyLockerCard } from "../dashboard/_components/my-locker-card";
import { AdminPanel } from "./_components/admin-panel";

export const dynamic = "force-dynamic";

/**
 * Everything the admin used to do below the dashboard: lockers, users and
 * the audit log, plus the admin's own locker if they hold one, since the
 * dashboard is now the wall monitor for admins. The tab, search, page and
 * size come from the URL; only the open tab is read, one page at a time.
 */
export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsInput>;
}) {
  const user = await requireAdmin();
  const params = await searchParams;
  const now = new Date();
  const db = getDb();
  const assignment = getActiveAssignment(db, user.id, now);
  const data = loadAdminTab(
    db,
    parseAdminTab(params.tab),
    parseTableParams(params),
    now,
  );

  return (
    <div className="space-y-8">
      <LiveUpdates />
      <PageHeader
        title="Kelola"
        description="Atur loker, kelola akun pengguna, dan baca catatan audit. Loker baru ditambahkan di halaman Sistem."
      />
      {assignment ? <MyLockerCard assignment={assignment} now={now} /> : null}
      <AdminPanel data={data} currentUserId={user.id} />
    </div>
  );
}
