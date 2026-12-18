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
      <div className="grid items-start gap-6 2xl:grid-cols-2">
        <section aria-labelledby="system-map" className="min-w-0 space-y-3">
          <div>
            <h2 id="system-map" className="font-display text-xl font-semibold">
              Peta register
            </h2>
            <p className="text-sm text-muted-foreground">
              Alamat Modbus tiap loker. Ubah di sini kalau kabel dipindah.
            </p>
          </div>
          <MappingWarnings warnings={data.warnings} />
          <div className="overflow-hidden rounded-xl border bg-card">
            <MappingTable lockers={data.lockers} />
          </div>
        </section>
        <section aria-labelledby="system-io" className="min-w-0 space-y-3">
          <div>
            <h2 id="system-io" className="font-display text-xl font-semibold">
              Alat uji I/O
            </h2>
            <p className="text-sm text-muted-foreground">
              Untuk commissioning: baca input pintu dan kirim pulse ke coil.
            </p>
          </div>
          <IoTools mapped={mapped} gatewayOnline={data.gateway.online} />
        </section>
      </div>
    </div>
  );
}
