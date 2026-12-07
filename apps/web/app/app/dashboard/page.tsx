import { cookies } from "next/headers";
import { PageHeader } from "@/components/app/page-header";
import { getDb } from "@/lib/server/db";
import { getEnv } from "@/lib/server/env";
import { loadDashboard } from "@/lib/server/dashboard-data";
import { PRESENCE_COOKIE } from "@/lib/server/presence";
import { requireReadyUser } from "@/lib/server/session";
import { AdminPanel } from "./_components/admin-panel";
import { AvailableLockers } from "./_components/available-lockers";
import { LiveUpdates } from "./_components/live-updates";
import { MyLockerCard } from "./_components/my-locker-card";
import {
  GatewayWarning,
  PresenceBanner,
  QrExpiredNotice,
} from "./_components/status-banners";

export const dynamic = "force-dynamic";

type DashboardPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function DashboardPage({
  searchParams,
}: DashboardPageProps) {
  const user = await requireReadyUser();
  const [params, store] = await Promise.all([searchParams, cookies()]);
  const data = loadDashboard(
    getDb(),
    user,
    store.get(PRESENCE_COOKIE)?.value,
    getEnv().WIFI_NAME,
    new Date(),
  );
  const available = data.snapshot.lockers.filter(
    (locker) => locker.status === "available",
  );

  return (
    <div className="space-y-8">
      <LiveUpdates />
      <PageHeader title="Dashboard" description={`Halo, ${user.name}.`} />

      <section className="space-y-4">
        {params.qr === "expired" ? <QrExpiredNotice /> : null}
        <GatewayWarning
          online={data.snapshot.gateway.online}
          plcOnline={data.snapshot.gateway.plcOnline}
        />
        <PresenceBanner expiresAt={data.presence?.expiresAt ?? null} />
        {data.assignment ? (
          <MyLockerCard assignment={data.assignment} />
        ) : (
          <>
            <h2 className="text-lg font-semibold">Loker tersedia</h2>
            <AvailableLockers
              lockers={available.map(({ id, label }) => ({ id, label }))}
            />
          </>
        )}
      </section>

      {data.admin ? (
        <AdminPanel data={data.admin} currentUserId={user.id} />
      ) : null}
    </div>
  );
}
