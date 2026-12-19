import type { PlcLinkInfo, PlcStatus } from "@loker/core";
import { CircleCheck, CircleX } from "lucide-react";
import { PanelHeader } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import { formatDateTime } from "@/lib/labels";
import { ConnectionForm, type ConnectionValues } from "./connection-form";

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

const DRIVER_LABELS: Record<PlcLinkInfo["driver"], string> = {
  modbus: "Modbus",
  "modbus-server": "Modbus server (PLC connects as client)",
  simulated: "Simulator (no PLC)",
};

function LastError({ info }: { info: PlcLinkInfo }) {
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
  plc,
  info,
  values,
}: {
  plc: PlcStatus;
  info: PlcLinkInfo | null;
  values: ConnectionValues;
}) {
  return (
    <section
      aria-labelledby="system-connection"
      className="overflow-hidden rounded-xl border bg-card"
    >
      <PanelHeader
        titleId="system-connection"
        title="PLC connection"
        description="Connection settings are stored in the database. The status below is what the PLC link last reported."
        actions={<StatusBadge ok={plc.online} label="PLC" />}
      />
      {info ? (
        <dl className="grid divide-y lg:grid-cols-2 lg:divide-y-0 lg:[&>div]:border-b">
          <Row
            term="Driver"
            value={DRIVER_LABELS[info.driver] ?? info.driver}
          />
          <Row term="Endpoint" value={<code>{info.endpoint}</code>} />
          <Row term="Unit ID" value={info.unitId ?? "-"} />
          {info.driver === "modbus-server" ? (
            <Row
              term="PLC client"
              value={info.lastClient ?? "No approved client yet"}
            />
          ) : null}
          <Row term="Poll interval" value={`${info.pollMs} ms`} />
          <Row term="Lockers loaded" value={info.lockersLoaded} />
          <Row term="Last heartbeat" value={formatDateTime(plc.seenAt)} />
          <Row term="Running since" value={formatDateTime(info.startedAt)} />
          <Row term="Last error" value={<LastError info={info} />} />
        </dl>
      ) : (
        <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">
          The PLC link has not reported yet. If you just saved the settings,
          wait a few seconds; if it stays empty, check the log of service{" "}
          <code>loker-web</code>.
        </p>
      )}
      <ConnectionForm values={values} />
      {info?.driver === "modbus-server" ? (
        <p className="bg-inset px-4 pb-3 text-xs leading-relaxed text-muted-foreground sm:px-5">
          The Modbus server only answers PLC clients you approved under PLC
          connection requests. If <code>MODBUS_SERVER_ALLOW</code> is set, that
          list is used on its own and approvals here do not apply.
        </p>
      ) : null}
    </section>
  );
}
