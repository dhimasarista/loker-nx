"use client";

import { CircleHelp, DoorClosed, DoorOpen } from "lucide-react";
import { useEffect, useState } from "react";
import type { MonitorTile } from "@/lib/server/monitor-data";
import { cn } from "@/lib/utils";

/** Above this many lockers the tiles get narrower so more fit per row. */
const DENSE_FROM = 24;
const HIGHLIGHT_MS = 1600;

const STATUS_TEXT = {
  available: "Tersedia",
  assigned: "Dipakai",
  disabled: "Nonaktif",
} as const;

/** Fill and edge carry state as well as the text: filled = in use, dashed = off. */
const STATUS_STYLE = {
  available: "border-foreground/25 bg-card",
  assigned: "border-foreground/70 bg-foreground/10",
  disabled: "border-dashed border-foreground/40 text-muted-foreground",
} as const;

const DOOR = {
  open: { text: "Terbuka", Icon: DoorOpen },
  closed: { text: "Tertutup", Icon: DoorClosed },
  unknown: { text: "Tidak diketahui", Icon: CircleHelp },
} as const;

function changedIds(
  before: readonly MonitorTile[],
  after: readonly MonitorTile[],
): ReadonlySet<string> {
  const old = new Map(before.map((t) => [t.id, t]));
  return new Set(
    after
      .filter((t) => {
        const prev = old.get(t.id);
        return prev && (prev.status !== t.status || prev.door !== t.door);
      })
      .map((t) => t.id),
  );
}

/** Ids whose state changed in the latest render, cleared after a moment. */
function useChanged(tiles: readonly MonitorTile[]): ReadonlySet<string> {
  const [previous, setPrevious] = useState(tiles);
  const [changed, setChanged] = useState<ReadonlySet<string>>(new Set());
  if (previous !== tiles) {
    setPrevious(tiles);
    setChanged(changedIds(previous, tiles));
  }
  useEffect(() => {
    if (changed.size === 0) return;
    const timer = setTimeout(() => setChanged(new Set()), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [changed]);
  return changed;
}

function Tile({
  tile,
  changed,
  showDoor,
}: {
  tile: MonitorTile;
  changed: boolean;
  showDoor: boolean;
}) {
  const door = DOOR[tile.door];
  const name = `${tile.label}: ${STATUS_TEXT[tile.status]}${
    tile.remaining ? `, ${tile.remaining}` : ""
  }, pintu ${door.text.toLowerCase()}`;
  return (
    <li
      aria-label={name}
      className={cn(
        "flex flex-col gap-1.5 rounded-lg border-2 px-3 py-2.5 motion-safe:transition-shadow motion-safe:duration-500",
        STATUS_STYLE[tile.status],
        changed &&
          "ring-4 ring-foreground ring-offset-2 ring-offset-background",
      )}
    >
      <span className="font-display text-xl leading-none font-semibold break-words">
        {tile.label}
      </span>
      <span aria-hidden className="leading-tight">
        <span className="block font-semibold">{STATUS_TEXT[tile.status]}</span>
        {tile.remaining ? (
          <span className="block tabular-nums">{tile.remaining}</span>
        ) : null}
        {showDoor ? (
          <span
            className={cn(
              "mt-0.5 block",
              tile.door === "open"
                ? "w-fit rounded-md bg-foreground px-1.5 font-semibold text-background"
                : "text-foreground/75",
            )}
          >
            <door.Icon className="mr-1.5 inline size-[1em] align-[-0.125em]" />
            {door.text}
          </span>
        ) : null}
      </span>
    </li>
  );
}

/**
 * `showDoor` is false while the gateway or PLC is down: every door is then
 * unknown, the banner says so once, and the tiles stay short enough to fit.
 */
export function LockerBoard({
  tiles,
  showDoor,
  fill = false,
}: {
  tiles: readonly MonitorTile[];
  showDoor: boolean;
  /** Wall mode: rows share the height left on screen. */
  fill?: boolean;
}) {
  const changed = useChanged(tiles);
  return (
    <ul
      className={cn(
        "grid gap-2",
        fill && "min-h-0 flex-1 auto-rows-fr [&>li]:justify-center",
        tiles.length > DENSE_FROM
          ? "grid-cols-[repeat(auto-fill,minmax(7rem,1fr))]"
          : "grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]",
      )}
    >
      {tiles.map((tile) => (
        <Tile
          key={tile.id}
          tile={tile}
          changed={changed.has(tile.id)}
          showDoor={showDoor}
        />
      ))}
    </ul>
  );
}
