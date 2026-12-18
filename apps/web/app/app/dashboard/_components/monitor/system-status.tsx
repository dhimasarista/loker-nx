import { CircleCheck, CircleX, TriangleAlert } from "lucide-react";
import type { SystemState } from "@/lib/server/monitor-data";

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

/** Full-width Signal banner, only while something is wrong. */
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

function Row({
  name,
  online,
  detail,
}: {
  name: string;
  online: boolean | null;
  detail: string;
}) {
  const Icon = online ? CircleCheck : CircleX;
  return (
    <div className="flex items-baseline gap-3 py-1 leading-snug">
      <dt className="w-[4.5em] shrink-0 font-medium">{name}</dt>
      <dd className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          {online === null ? null : (
            <Icon aria-hidden className="size-[1em] self-center" />
          )}
          {online === null ? "Tidak diketahui" : online ? "Online" : "Offline"}
        </span>
        <span className="text-muted-foreground tabular-nums">{detail}</span>
      </dd>
    </div>
  );
}

/** Two one-line rows; the full explanation lives in SystemAlert. */
export function SystemStatus({ system }: { system: SystemState }) {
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
    <section aria-labelledby="monitor-system">
      <h2 id="monitor-system" className="font-display text-xl font-semibold">
        Sistem
      </h2>
      <dl className="divide-y">
        <Row name="Gateway" online={system.gatewayOnline} detail={seen} />
        <Row
          name="PLC"
          online={system.gatewayOnline ? system.plcOnline : null}
          detail={plcDetail}
        />
      </dl>
    </section>
  );
}
