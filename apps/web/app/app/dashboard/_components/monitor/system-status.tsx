import { CircleCheck, CircleX, TriangleAlert } from "lucide-react";
import { Panel, PanelHeader } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import type { SystemState } from "@/lib/server/monitor-data";
import { cn } from "@/lib/utils";

function problem(system: SystemState): { title: string; body: string } | null {
  if (!system.gatewayOnline) {
    return {
      title: "Gateway tidak terhubung",
      body: system.gatewaySeen
        ? `Pintu tidak bisa dibuka dari web dan status pintu tidak diketahui. Gateway terakhir terlihat ${system.gatewaySeen}.`
        : "Pintu tidak bisa dibuka dari web dan status pintu tidak diketahui. Gateway belum pernah terhubung ke server ini.",
    };
  }
  if (!system.plcOnline) {
    return {
      title: "PLC tidak menjawab",
      body: `Gateway online, tapi PLC tidak menjawab${
        system.plcOfflineSince ? ` sejak ${system.plcOfflineSince}` : ""
      }. Pintu tidak bisa dibuka dan status pintu tidak diketahui.`,
    };
  }
  return null;
}

/** Full-width banner in the alert family, only while something is wrong. */
export function SystemAlert({ system }: { system: SystemState }) {
  const issue = problem(system);
  if (!issue) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-4 rounded-xl border border-alert-ink/30 bg-alert px-5 py-3 text-alert-ink"
    >
      <TriangleAlert aria-hidden className="mt-1 size-7 shrink-0" />
      <div>
        <p className="font-display text-2xl font-semibold">{issue.title}</p>
        <p>{issue.body}</p>
      </div>
    </div>
  );
}

function OnlineChip({ online }: { online: boolean | null }) {
  if (online === null)
    return <StatusChip tone="off">Tidak diketahui</StatusChip>;
  return online ? (
    <StatusChip tone="ok" icon={CircleCheck}>
      Online
    </StatusChip>
  ) : (
    <StatusChip tone="alert" icon={CircleX}>
      Offline
    </StatusChip>
  );
}

function Row({
  name,
  online,
  detail,
  compact,
}: {
  name: string;
  online: boolean | null;
  detail: string;
  compact: boolean;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 items-center gap-x-3 gap-y-1 px-4 py-2.5 sm:px-5",
        compact && "flex-wrap",
      )}
    >
      <dt className={cn("shrink-0 font-semibold", !compact && "w-[4.5em]")}>
        {name}
      </dt>
      <dd className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <OnlineChip online={online} />
        <span
          className={cn(
            "text-sm text-muted-foreground tabular-nums",
            compact && "sr-only",
          )}
        >
          {detail}
        </span>
      </dd>
    </div>
  );
}

/** Two one-line rows; the full explanation lives in SystemAlert. */
export function SystemStatus({
  system,
  compact = false,
}: {
  system: SystemState;
  /** Wall: both rows side by side, details for screen readers only. */
  compact?: boolean;
}) {
  const seen = system.gatewaySeen
    ? `terlihat ${system.gatewaySeen}`
    : "belum pernah terhubung";
  const plcDetail = !system.gatewayOnline
    ? "menunggu gateway"
    : system.plcOnline
      ? "menjawab"
      : system.plcOfflineSince
        ? `sejak ${system.plcOfflineSince}`
        : "tidak menjawab";
  return (
    <Panel aria-labelledby="monitor-system">
      <PanelHeader
        titleId="monitor-system"
        title="Sistem"
        className={compact ? "py-2" : undefined}
      />
      <dl className={compact ? "grid grid-cols-2 divide-x" : "divide-y"}>
        <Row
          name="Gateway"
          online={system.gatewayOnline}
          detail={seen}
          compact={compact}
        />
        <Row
          name="PLC"
          online={system.gatewayOnline ? system.plcOnline : null}
          detail={plcDetail}
          compact={compact}
        />
      </dl>
    </Panel>
  );
}
