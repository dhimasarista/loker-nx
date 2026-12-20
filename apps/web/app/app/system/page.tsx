import {
  HELP_MAX_LENGTH,
  getHelpSettings,
  getPresenceSettings,
} from "@loker/core";
import { headers } from "next/headers";
import { PageHeader } from "@/components/app/page-header";
import { getDb } from "@/lib/server/db";
import { clientIp } from "@/lib/server/http";
import { requireAdmin } from "@/lib/server/session";
import { loadSystem } from "@/lib/server/system-data";
import { LiveUpdates } from "../dashboard/_components/live-updates";
import { PresenceCard } from "./_components/presence-card";
import { HelpCard } from "./_components/help-card";
import { PlcClientsCard } from "./_components/plc-clients-card";
import { ConnectionCard } from "./_components/connection-card";
import { CreateLockerForm } from "./_components/create-locker-form";
import { IoTools } from "./_components/io-tools";
import { MappingTable } from "./_components/mapping-table";
import { MappingWarnings } from "./_components/mapping-warnings";

export const dynamic = "force-dynamic";

export default async function SystemPage() {
  await requireAdmin();
  const data = loadSystem(getDb(), new Date());
  const mapped = data.lockers.map((l) => ({
    id: l.id,
    coil: l.plcAddress.coil,
    doorInput: l.plcAddress.doorInput,
  }));

  return (
    <div className="space-y-8">
      <LiveUpdates />
      <PageHeader
        title="Sistem"
        description="PLC connection, lockers with their Modbus addresses, and commissioning tools."
      />
      <ConnectionCard
        plc={data.plc}
        info={data.info}
        values={data.connection}
      />
      <PresenceCard
        settings={getPresenceSettings(getDb())}
        yourIp={clientIp(await headers())}
      />
      <HelpCard
        settings={getHelpSettings(getDb())}
        maxLength={HELP_MAX_LENGTH}
      />
      {data.info?.driver === "modbus-server" || data.plcClients.length > 0 ? (
        <PlcClientsCard clients={data.plcClients} />
      ) : null}
      <div className="grid items-start gap-6 2xl:grid-cols-2">
        <section aria-labelledby="system-map" className="min-w-0 space-y-3">
          <div>
            <h2 id="system-map" className="font-display text-xl font-semibold">
              Register map
            </h2>
            <p className="text-sm text-muted-foreground">
              Modbus address of each locker. Add a locker, or change an address
              after rewiring.
            </p>
          </div>
          <MappingWarnings warnings={data.warnings} />
          <div className="overflow-hidden rounded-xl border bg-card">
            <MappingTable lockers={data.lockers} />
          </div>
          <CreateLockerForm />
        </section>
        <section aria-labelledby="system-io" className="min-w-0 space-y-3">
          <div>
            <h2 id="system-io" className="font-display text-xl font-semibold">
              I/O test tools
            </h2>
            <p className="text-sm text-muted-foreground">
              For commissioning: read the door inputs and send a pulse to a
              coil.
            </p>
          </div>
          <IoTools mapped={mapped} loopRunning={data.plc.loopRunning} />
        </section>
      </div>
    </div>
  );
}
