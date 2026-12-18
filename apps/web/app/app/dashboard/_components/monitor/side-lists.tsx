import { CircleCheck, DoorOpen, TriangleAlert } from "lucide-react";
import { Panel, PanelHeader } from "@/components/app/panel";
import { StatusChip, type StatusTone } from "@/components/app/status-chip";
import type { MonitorData } from "@/lib/server/monitor-data";
import { cn } from "@/lib/utils";
import { ActivityList } from "./activity-list";

type AttentionItem = {
  readonly key: string;
  readonly tone: Extract<StatusTone, "alert" | "warn">;
  readonly title: string;
  readonly detail: string;
  readonly chip: string;
  readonly door?: boolean;
};

function systemItems(system: MonitorData["system"]): AttentionItem[] {
  if (!system.gatewayOnline) {
    return [
      {
        key: "gateway",
        tone: "alert",
        title: "Gateway",
        detail: system.gatewaySeen
          ? `Terakhir terlihat ${system.gatewaySeen}. Pintu tidak bisa dibuka dari web.`
          : "Belum pernah terhubung. Pintu tidak bisa dibuka dari web.",
        chip: "Offline",
      },
    ];
  }
  if (!system.plcOnline) {
    return [
      {
        key: "plc",
        tone: "alert",
        title: "PLC",
        detail: `Tidak menjawab${
          system.plcOfflineSince ? ` sejak ${system.plcOfflineSince}` : ""
        }. Pintu tidak bisa dibuka.`,
        chip: "Tidak menjawab",
      },
    ];
  }
  return [];
}

/** Action first: the system, then open doors, then rentals about to end. */
function attentionItems(data: MonitorData): AttentionItem[] {
  // While the gateway or PLC is down the stored door states are stale.
  const doorsKnown = data.attention !== "system";
  const doors = data.tiles
    .filter((t) => doorsKnown && t.door === "open")
    .map<AttentionItem>((t) => ({
      key: `door-${t.id}`,
      tone: "alert",
      title: t.label,
      detail:
        t.status === "assigned"
          ? "Pintu terbuka, loker sedang dipakai"
          : "Pintu terbuka, loker tidak dipakai",
      chip: "Pintu terbuka",
      door: true,
    }));
  const ending = data.endingSoon.map<AttentionItem>((e) => ({
    key: `end-${e.id}`,
    tone: "warn",
    title: e.label,
    detail: "Masa pakai habis dalam 24 jam",
    chip: e.remaining,
  }));
  return [...systemItems(data.system), ...doors, ...ending];
}

/** Rows shown before the rest are summarised, so the wall never scrolls. */
const ROWS = { wall: 3, page: 6 } as const;
const WALL_ACTIVITY_ROWS = 3;

export function AttentionList({
  data,
  wall = false,
  className,
}: {
  data: MonitorData;
  wall?: boolean;
  className?: string;
}) {
  const items = attentionItems(data);
  const shown = items.slice(0, wall ? ROWS.wall : ROWS.page);
  const more = items.length - shown.length;
  return (
    <Panel aria-labelledby="monitor-attention" className={className}>
      <PanelHeader
        titleId="monitor-attention"
        className={wall ? "py-2" : undefined}
        title="Perlu perhatian"
        description={
          items.length > 0 && !wall
            ? "Gangguan dulu, lalu pintu, lalu masa pakai."
            : undefined
        }
      />
      {items.length === 0 ? (
        <p className="flex items-start gap-3 px-4 py-4 sm:px-5">
          <CircleCheck
            aria-hidden
            className="mt-0.5 size-5 shrink-0 text-ok-solid"
          />
          <span>
            <span className="block font-medium">
              Tidak ada yang perlu ditindak
            </span>
            <span className="block text-sm text-muted-foreground">
              Gateway dan PLC online, tidak ada pintu terbuka, dan tidak ada
              masa pakai yang habis dalam 24 jam.
            </span>
          </span>
        </p>
      ) : (
        <ul className="divide-y">
          {shown.map((item) => (
            <li
              key={item.key}
              className="flex items-start justify-between gap-3 px-4 py-2.5 sm:px-5"
            >
              <span className="min-w-0">
                <span className="block font-semibold">{item.title}</span>
                <span
                  className={cn(
                    "block text-sm text-muted-foreground",
                    wall && "sr-only",
                  )}
                >
                  {item.detail}
                </span>
              </span>
              <StatusChip
                tone={item.tone}
                icon={
                  item.door
                    ? DoorOpen
                    : item.tone === "alert"
                      ? TriangleAlert
                      : undefined
                }
                className="mt-0.5"
              >
                {item.chip}
              </StatusChip>
            </li>
          ))}
          {more > 0 ? (
            <li className="px-4 py-2.5 text-sm text-muted-foreground sm:px-5">
              dan {more} lainnya
            </li>
          ) : null}
        </ul>
      )}
    </Panel>
  );
}

export function RecentActivity({
  items,
  wall = false,
  className,
}: {
  items: MonitorData["activity"];
  wall?: boolean;
  className?: string;
}) {
  const shown = wall ? items.slice(0, WALL_ACTIVITY_ROWS) : items;
  return (
    <Panel aria-labelledby="monitor-activity" className={className}>
      <PanelHeader
        titleId="monitor-activity"
        title="Aktivitas terakhir"
        className={wall ? "py-2" : undefined}
      />
      {shown.length === 0 ? (
        <p className="px-4 py-4 text-muted-foreground sm:px-5">
          Belum ada aktivitas loker. Pemakaian, pintu dibuka, dan pelepasan
          muncul di sini.
        </p>
      ) : (
        <ActivityList
          items={shown}
          className={cn("px-4 sm:px-5", wall && "[&>li]:py-1.5")}
        />
      )}
    </Panel>
  );
}
