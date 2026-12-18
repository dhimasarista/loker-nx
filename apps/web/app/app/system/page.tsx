import { PageHeader } from "@/components/app/page-header";
import { getDb } from "@/lib/server/db";
import { requireAdmin } from "@/lib/server/session";
import { loadSystem } from "@/lib/server/system-data";
import { LiveUpdates } from "../dashboard/_components/live-updates";
import { PlcClientsCard } from "./_components/plc-clients-card";
import { ConnectionCard } from "./_components/connection-card";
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
        description="Koneksi PLC, peta register Modbus, dan alat uji untuk commissioning."
      />
      <ConnectionCard gateway={data.gateway} info={data.info} />
      {data.info?.driver === "modbus-server" || data.plcClients.length > 0 ? (
        <PlcClientsCard clients={data.plcClients} />
      ) : null}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Peta register</h2>
        <MappingWarnings warnings={data.warnings} />
        <div className="rounded-xl border bg-card shadow-xs">
          <MappingTable lockers={data.lockers} />
        </div>
      </section>
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Alat uji I/O</h2>
        <IoTools mapped={mapped} gatewayOnline={data.gateway.online} />
      </section>
    </div>
  );
}
