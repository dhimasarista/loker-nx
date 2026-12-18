import type { GatewayInfo, GatewayStatus } from "@loker/core";
import { CircleCheck, CircleX } from "lucide-react";
import { PanelHeader } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { formatDateTime } from "@/lib/labels";

function StatusBadge({ ok, label }: { ok: boolean; label: string }) {
  return (
    <StatusChip
      tone={ok ? "ok" : "alert"}
      icon={ok ? CircleCheck : CircleX}
      className="px-3 py-1 text-sm"
    >
      {label}: {ok ? "online" : "offline"}
    </StatusChip>
  );
}

function Row({ term, value }: { term: string; value: React.ReactNode }) {
  return (
    <div className="grid gap-1 px-4 py-2.5 sm:grid-cols-[10rem_1fr] sm:px-5">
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
    <section
      aria-labelledby="system-connection"
      className="overflow-hidden rounded-xl border bg-card"
    >
      <PanelHeader
        titleId="system-connection"
        title="Koneksi PLC"
        description="Yang dilaporkan gateway terakhir kali."
        actions={
          <>
            <StatusBadge ok={gateway.online} label="Gateway" />
            <StatusBadge ok={gateway.plcOnline} label="PLC" />
          </>
        }
      />
      {info ? (
        <dl className="grid divide-y lg:grid-cols-2 lg:divide-y-0 lg:[&>div]:border-b">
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
        <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">
          Gateway belum melapor. Pastikan service <code>loker-gateway</code>{" "}
          berjalan.
        </p>
      )}
      <p className="border-t bg-inset px-4 py-3 text-xs leading-relaxed text-muted-foreground sm:px-5">
        Parameter koneksi (<code>DRIVER</code>, <code>MODBUS_TRANSPORT</code>,{" "}
        <code>MODBUS_HOST</code>, <code>MODBUS_PORT</code>,{" "}
        <code>MODBUS_SERIAL_PATH</code>, <code>MODBUS_BAUD</code>,{" "}
        <code>MODBUS_UNIT_ID</code>, <code>MODBUS_SERVER_*</code>) diatur di{" "}
        <code>apps/gateway/.env</code>. Setelah diubah, jalankan{" "}
        <code>Restart-Service loker-gateway</code>.
      </p>
      {info?.driver === "modbus-server" ? (
        <p className="bg-inset px-4 pb-3 text-xs leading-relaxed text-muted-foreground sm:px-5">
          Gateway hanya menjawab client PLC yang sudah kamu setujui di bagian
          Permintaan koneksi PLC. Kalau <code>MODBUS_SERVER_ALLOW</code> diisi,
          daftar itu dipakai sendiri dan persetujuan di sini tidak berlaku.
        </p>
      ) : null}
    </section>
  );
}
