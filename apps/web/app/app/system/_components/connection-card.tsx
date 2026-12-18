import type { GatewayInfo, GatewayStatus } from "@loker/core";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/labels";

function StatusBadge({ ok, label }: { ok: boolean; label: string }) {
  return (
    <Badge variant={ok ? "secondary" : "destructive"}>
      {label}: {ok ? "online" : "offline"}
    </Badge>
  );
}

function Row({ term, value }: { term: string; value: React.ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[10rem_1fr]">
      <dt className="text-sm text-muted-foreground">{term}</dt>
      <dd className="text-sm break-words">{value}</dd>
    </div>
  );
}

const DRIVER_LABELS: Record<GatewayInfo["driver"], string> = {
  modbus: "Modbus",
  "modbus-server": "Modbus server (PLC sebagai client)",
  simulated: "Simulator (tanpa PLC)",
};

function LastError({ info }: { info: GatewayInfo }) {
  if (!info.lastError) return "-";
  return (
    <>
      <code>{info.lastError}</code>
      <span className="text-muted-foreground">
        {" "}
        ({formatDateTime(info.lastErrorAt)})
      </span>
    </>
  );
}

export function ConnectionCard({
  gateway,
  info,
}: {
  gateway: GatewayStatus;
  info: GatewayInfo | null;
}) {
  return (
    <section className="space-y-4 rounded-xl border bg-card p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Koneksi PLC</h2>
        <div className="flex flex-wrap gap-2">
          <StatusBadge ok={gateway.online} label="Gateway" />
          <StatusBadge ok={gateway.plcOnline} label="PLC" />
        </div>
      </div>
      {info ? (
        <dl className="grid gap-3">
          <Row
            term="Driver"
            value={DRIVER_LABELS[info.driver] ?? info.driver}
          />
          <Row term="Alamat" value={<code>{info.endpoint}</code>} />
          <Row term="Unit ID" value={info.unitId ?? "-"} />
          {info.driver === "modbus-server" ? (
            <Row
              term="Client PLC"
              value={info.lastClient ?? "Belum ada client yang disetujui"}
            />
          ) : null}
          <Row term="Interval baca" value={`${info.pollMs} ms`} />
          <Row term="Loker dimuat" value={info.lockersLoaded} />
          <Row
            term="Heartbeat terakhir"
            value={formatDateTime(gateway.seenAt)}
          />
          <Row term="Gateway mulai" value={formatDateTime(info.startedAt)} />
          <Row term="Error terakhir" value={<LastError info={info} />} />
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">
          Gateway belum melapor. Pastikan service <code>loker-gateway</code>{" "}
          berjalan.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Parameter koneksi (<code>DRIVER</code>, <code>MODBUS_TRANSPORT</code>,{" "}
        <code>MODBUS_HOST</code>, <code>MODBUS_PORT</code>,{" "}
        <code>MODBUS_SERIAL_PATH</code>, <code>MODBUS_BAUD</code>,{" "}
        <code>MODBUS_UNIT_ID</code>, <code>MODBUS_SERVER_*</code>) diatur di{" "}
        <code>apps/gateway/.env</code>. Setelah diubah, jalankan{" "}
        <code>Restart-Service loker-gateway</code>.
      </p>
      {info?.driver === "modbus-server" ? (
        <p className="text-xs text-muted-foreground">
          Gateway hanya menjawab client PLC yang sudah kamu setujui di bagian
          Permintaan koneksi PLC. Kalau <code>MODBUS_SERVER_ALLOW</code> diisi,
          daftar itu dipakai sendiri dan persetujuan di sini tidak berlaku.
        </p>
      ) : null}
    </section>
  );
}
