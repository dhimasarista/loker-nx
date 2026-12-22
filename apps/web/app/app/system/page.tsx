import { HELP_MAX_LENGTH, getHelpSettings } from "@loker/core";
import { PageHeader } from "@/components/app/page-header";
import { getDb } from "@/lib/server/db";
import { requireAdmin } from "@/lib/server/session";
import { parseSystemTab, type SystemTab } from "@/lib/system-tabs";
import type { SearchParamsInput } from "@/lib/table-params";
import { loadSystem, type SystemData } from "@/lib/server/system-data";
import { LiveUpdates } from "../dashboard/_components/live-updates";
import { HelpCard } from "./_components/help-card";
import { ConnectionCard } from "./_components/connection-card";
import { IoTools } from "./_components/io-tools";
import { PlcTestPanel } from "./_components/plc-test-panel";
import { SystemTabs } from "./_components/system-tabs";
import { FeedbackTable } from "./_components/feedback-table";
import { MappingTable } from "./_components/mapping-table";
import { MappingWarnings } from "./_components/mapping-warnings";

export const dynamic = "force-dynamic";

function ConnectionTab({ data }: { data: SystemData }) {
  return (
    <ConnectionCard plc={data.plc} info={data.info} values={data.connection} />
  );
}

function LockersTab({ data }: { data: SystemData }) {
  return (
    <section aria-labelledby="system-map" className="min-w-0 space-y-3">
      <h2 id="system-map" className="font-display text-xl font-semibold">
        Daftar loker
      </h2>
      <MappingWarnings warnings={data.warnings} />
      <div className="overflow-hidden rounded-xl border bg-card">
        <MappingTable lockers={data.lockers} />
      </div>
    </section>
  );
}

function TestTab({ data }: { data: SystemData }) {
  const targets = data.lockers.map((l) => ({
    id: l.id,
    label: l.label,
    slot: l.plcAddress.coil,
    status: l.status,
  }));
  const mapped = data.lockers.map((l) => ({
    id: l.id,
    coil: l.plcAddress.coil,
    doorInput: l.plcAddress.doorInput,
  }));
  const signals = data.info?.extraFeedback ?? [];
  return (
    <div className="space-y-8">
      <section aria-labelledby="system-test" className="min-w-0 space-y-3">
        <h2 id="system-test" className="font-display text-xl font-semibold">
          Uji PLC
        </h2>
        <PlcTestPanel
          targets={targets}
          plcOnline={data.plc.online}
          loopRunning={data.plc.loopRunning}
        />
      </section>
      {signals.length > 0 ? (
        <section aria-labelledby="system-feedback" className="space-y-3">
          <h2
            id="system-feedback"
            className="font-display text-xl font-semibold"
          >
            Sinyal tambahan
          </h2>
          <div className="overflow-hidden rounded-xl border bg-card">
            <FeedbackTable
              initial={{ online: data.plc.online, entries: signals }}
            />
          </div>
        </section>
      ) : null}
      <details className="rounded-xl border bg-card p-4 sm:p-5">
        <summary className="cursor-pointer font-display text-lg font-semibold">
          Uji per slot
        </summary>
        <div className="mt-4">
          <IoTools mapped={mapped} loopRunning={data.plc.loopRunning} />
        </div>
      </details>
    </div>
  );
}

function HelpTab() {
  return (
    <HelpCard settings={getHelpSettings(getDb())} maxLength={HELP_MAX_LENGTH} />
  );
}

function renderTab(tab: SystemTab, data: SystemData) {
  switch (tab) {
    case "connection":
      return <ConnectionTab data={data} />;
    case "lockers":
      return <LockersTab data={data} />;
    case "test":
      return <TestTab data={data} />;
    case "help":
      return <HelpTab />;
  }
}

export default async function SystemPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsInput>;
}) {
  await requireAdmin();
  const tab = parseSystemTab((await searchParams).tab);
  const data = loadSystem(getDb(), new Date());

  return (
    <div className="space-y-8">
      <LiveUpdates />
      <PageHeader title="Sistem" />
      <SystemTabs active={tab}>{renderTab(tab, data)}</SystemTabs>
    </div>
  );
}
