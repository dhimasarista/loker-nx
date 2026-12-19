import { cookies, headers } from "next/headers";
import { PageHeader } from "@/components/app/page-header";
import { getDb } from "@/lib/server/db";
import { getEnv } from "@/lib/server/env";
import { loadDashboard } from "@/lib/server/dashboard-data";
import { loadMonitor } from "@/lib/server/monitor-data";
import { clientIp } from "@/lib/server/http";
import { GEO_COOKIE, PRESENCE_COOKIE } from "@/lib/server/presence";
import { requireReadyUser } from "@/lib/server/session";
import { AvailableLockers } from "./_components/available-lockers";
import { LiveUpdates } from "./_components/live-updates";
import { MonitorView } from "./_components/monitor/monitor-view";
import { MyLockerCard } from "./_components/my-locker-card";
import { PresenceBanner, QrExpiredNotice } from "./_components/status-banners";

export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;

type DashboardPageProps = {
  searchParams: Promise<Params>;
};

/** The phone view after scanning the kiosk QR: own locker, or book one. */
async function PersonalView({
  user,
  params,
}: {
  user: { id: string; name: string; role: "user" | "admin" };
  params: Params;
}) {
  const store = await cookies();
  const now = new Date();
  const data = loadDashboard(
    getDb(),
    user,
    store.get(PRESENCE_COOKIE)?.value,
    getEnv().WIFI_NAME,
    now,
    {
      geoToken: store.get(GEO_COOKIE)?.value,
      ip: clientIp(await headers()),
    },
  );
  const available = data.snapshot.lockers.filter(
    (locker) => locker.status === "available",
  );

  return (
    <div className="space-y-6">
      <LiveUpdates />
      <PageHeader
        title={data.assignment ? "Loker kamu" : "Pilih loker"}
        description={`Halo, ${user.name}.`}
      />
      <div className="space-y-3">
        {params.qr === "expired" ? <QrExpiredNotice /> : null}
        <PresenceBanner access={data.access} />
      </div>
      {data.assignment ? (
        <MyLockerCard
          assignment={data.assignment}
          now={now}
          canUnlock={data.access.ok}
        />
      ) : (
        <section aria-labelledby="available-heading" className="space-y-4">
          <h2
            id="available-heading"
            className="font-display text-xl font-semibold"
          >
            Loker tersedia
          </h2>
          <AvailableLockers
            lockers={available.map(({ id, label }) => ({ id, label }))}
          />
        </section>
      )}
    </div>
  );
}

export default async function DashboardPage({
  searchParams,
}: DashboardPageProps) {
  const user = await requireReadyUser();
  const params = await searchParams;
  if (user.role === "admin") {
    return (
      <MonitorView
        data={loadMonitor(getDb(), new Date())}
        wall={params.wall === "1"}
      />
    );
  }
  return <PersonalView user={user} params={params} />;
}
