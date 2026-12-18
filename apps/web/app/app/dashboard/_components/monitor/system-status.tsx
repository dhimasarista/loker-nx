import { CircleCheck, CircleX } from "lucide-react";
import { Panel, PanelHeader } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import type { SystemState } from "@/lib/server/monitor-data";
import { cn } from "@/lib/utils";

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

/** One line for the PLC link; Perlu perhatian explains a down PLC. */
export function SystemStatus({
  system,
  compact = false,
}: {
  system: SystemState;
  /** Wall: tighter header, details for screen readers only. */
  compact?: boolean;
}) {
  const plcDetail = !system.plcKnown
    ? "status tidak terbaca"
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
      <dl>
        <Row
          name="PLC"
          online={system.plcKnown ? system.plcOnline : null}
          detail={plcDetail}
          compact={compact}
        />
      </dl>
    </Panel>
  );
}
