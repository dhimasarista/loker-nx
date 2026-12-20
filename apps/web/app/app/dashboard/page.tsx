import { BarcodeCard } from "@/components/app/barcode-card";
import { PageHeader } from "@/components/app/page-header";
import { getDb } from "@/lib/server/db";
import { loadUserStatus } from "@/lib/server/dashboard-data";
import { loadMonitor } from "@/lib/server/monitor-data";
import { requireReadyUser } from "@/lib/server/session";
import { HowItWorks } from "./_components/how-it-works";
import { LiveUpdates } from "./_components/live-updates";
import { LockerStatusCard } from "./_components/locker-status-card";
import { MonitorView } from "./_components/monitor/monitor-view";

export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;

type DashboardPageProps = {
  searchParams: Promise<Params>;
};

/** The user's status page: barcode, the two-scan flow, and their locker. */
function StatusView({
  user,
}: {
  user: { id: string; name: string; barcode: string };
}) {
  const status = loadUserStatus(getDb(), user);
  return (
    <div className="space-y-6">
      <LiveUpdates />
      <PageHeader title="Status" description={`Halo, ${user.name}.`} />
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <BarcodeCard barcode={status.barcode} name={user.name} />
        <div className="space-y-6">
          <LockerStatusCard assignment={status.assignment} />
          <HowItWorks />
        </div>
      </div>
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
  return <StatusView user={user} />;
}
