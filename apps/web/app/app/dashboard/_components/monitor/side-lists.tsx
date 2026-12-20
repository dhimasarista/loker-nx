import { CircleCheck, DoorOpen } from "lucide-react";
import { Panel, PanelHeader } from "@/components/app/panel";
import { StatusChip } from "@/components/app/status-chip";
import type { MonitorData } from "@/lib/server/monitor-data";
import { cn } from "@/lib/utils";
import { ActivityList } from "./activity-list";

type AttentionItem = {
  readonly key: string;
  readonly title: string;
  readonly detail: string;
};

/**
 * Open doors. A locker only moves on when its door closes, so an open door
 * is always the thing to look at; while it is held the detail says which
 * step it is waiting in.
 */
function attentionItems(data: MonitorData): AttentionItem[] {
  // Stored door states are stale while the PLC link is down, so none show then.
  if (data.attention === "system") return [];
  return data.tiles
    .filter((t) => t.door === "open")
    .map((t) => ({
      key: `door-${t.id}`,
      title: t.label,
      detail:
        t.phase === "depositing"
          ? "Pintu terbuka, menunggu barang disimpan"
          : t.phase === "retrieving"
            ? "Pintu terbuka, menunggu barang diambil"
            : t.status === "assigned"
              ? "Pintu terbuka, loker sedang dipakai"
              : "Pintu terbuka, loker tidak dipakai",
    }));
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
              Semua pintu tertutup.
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
              <StatusChip tone="alert" icon={DoorOpen} className="mt-0.5">
                Pintu terbuka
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
          Belum ada aktivitas loker. Pemakaian, pintu dibuka, barang tersimpan,
          dan pelepasan muncul di sini.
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
