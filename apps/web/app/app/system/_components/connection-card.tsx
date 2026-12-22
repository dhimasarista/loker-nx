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
  s7: "Siemens S7",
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
        actions={<StatusBadge ok={plc.online} label="PLC" />}
      />
      {info ? (
        <dl className="grid divide-y lg:grid-cols-2 lg:divide-y-0 lg:[&>div]:border-b">
          <Row
            term="Driver"
            value={DRIVER_LABELS[info.driver] ?? info.driver}
          />
          <Row term="Endpoint" value={<code>{info.endpoint}</code>} />
          {info.driver === "s7" && info.s7 ? (
            <>
              <Row
                term="Last exchange"
                value={
                  info.lastExchangeAt
                    ? `${formatDateTime(info.lastExchangeAt)}`
                    : "No successful exchange yet"
                }
              />
            </>
          ) : null}
          <Row term="Loker terdaftar" value={info.lockersLoaded} />
          <Row term="Last heartbeat" value={formatDateTime(plc.seenAt)} />
          <Row term="Running since" value={formatDateTime(info.startedAt)} />
          <Row term="Last error" value={<LastError info={info} />} />
        </dl>
      ) : (
        <p className="px-4 py-4 text-sm text-muted-foreground sm:px-5">
          Belum ada laporan dari PLC.
        </p>
      )}
      <ConnectionForm values={values} />
    </section>
  );
}
