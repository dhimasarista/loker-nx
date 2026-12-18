"use client";

import { CircleHelp, DoorClosed, DoorOpen } from "lucide-react";
import { useEffect, useState } from "react";
import type { MonitorTile } from "@/lib/server/monitor-data";
import { cn } from "@/lib/utils";

/** Above this many lockers the cells get narrower so more fit per row. */
const DENSE_FROM = 24;
const HIGHLIGHT_MS = 1600;

type Mode = "status" | "door";
type CellTone = "ok" | "use" | "warn" | "alert" | "off";

/** Cell colours on the dark hero; text on them is always --cell-ink. */
const CELL: Readonly<Record<CellTone, string>> = {
  ok: "bg-ok-cell text-cell-ink",
  use: "bg-use-cell text-cell-ink",
  warn: "bg-warn-cell text-cell-ink",
  alert: "bg-alert-cell text-cell-ink",
  off: "hatch border border-dashed border-off-edge bg-off-cell text-hero-foreground",
};

const STATUS_KEYS = ["available", "assigned", "ending", "disabled"] as const;
type StatusKey = (typeof STATUS_KEYS)[number];

const STATUS: Readonly<
  Record<StatusKey, { readonly text: string; readonly tone: CellTone }>
> = {
  available: { text: "Tersedia", tone: "ok" },
  assigned: { text: "Dipakai", tone: "use" },
  ending: { text: "Segera berakhir", tone: "warn" },
  disabled: { text: "Nonaktif", tone: "off" },
};

const DOOR_KEYS = ["open", "closed", "unknown"] as const;

const DOOR: Readonly<
  Record<
    MonitorTile["door"],
    {
      readonly text: string;
      readonly tone: CellTone;
      readonly Icon: typeof DoorOpen;
    }
  >
> = {
  open: { text: "Terbuka", tone: "alert", Icon: DoorOpen },
  closed: { text: "Tertutup", tone: "ok", Icon: DoorClosed },
  unknown: { text: "Belum terbaca", tone: "off", Icon: CircleHelp },
};

function statusKey(tile: MonitorTile): StatusKey {
  if (tile.status === "assigned")
    return tile.endingSoon ? "ending" : "assigned";
  return tile.status;
}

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

function Cell({
  tile,
  mode,
  changed,
  showDoor,
  fill,
}: {
  tile: MonitorTile;
  mode: Mode;
  changed: boolean;
  showDoor: boolean;
  fill: boolean;
}) {
  const status = STATUS[statusKey(tile)];
  const door = DOOR[tile.door];
  const tone = mode === "status" ? status.tone : door.tone;
  const name = `${tile.label}: ${status.text}${
    tile.remaining ? `, ${tile.remaining}` : ""
  }, pintu ${door.text.toLowerCase()}`;
  return (
    <li
      aria-label={name}
      className={cn(
        "flex min-w-0 flex-col rounded-xl px-3 py-2 motion-safe:transition-shadow motion-safe:duration-500",
        fill
          ? "min-h-0 justify-center gap-1"
          : "min-h-[5.5rem] justify-between gap-2",
        CELL[tone],
        changed && "ring-4 ring-hero-foreground ring-offset-2 ring-offset-hero",
      )}
    >
      <span className="font-display text-xl leading-none font-semibold break-words">
        {tile.label}
      </span>
      <span aria-hidden className="text-sm leading-tight">
        {mode === "status" ? (
          <>
            <span className="block font-semibold">{status.text}</span>
            {tile.remaining ? (
              <span className="block tabular-nums">{tile.remaining}</span>
            ) : null}
            {showDoor && tile.door === "open" ? (
              <span className="mt-1 inline-flex items-center gap-1 rounded-md bg-cell-ink px-1.5 py-0.5 font-semibold whitespace-nowrap text-hero-foreground">
                <DoorOpen className="size-[1em]" />
                {fill ? "Terbuka" : "Pintu terbuka"}
              </span>
            ) : null}
          </>
        ) : (
          <span className="flex items-center gap-1.5 font-semibold">
            <door.Icon className="size-[1em] shrink-0" />
            {door.text}
          </span>
        )}
      </span>
    </li>
  );
}

function Swatch({ tone }: { tone: CellTone }) {
  return (
    <span
      aria-hidden
      className={cn("size-3.5 shrink-0 rounded-[4px]", CELL[tone])}
    />
  );
}

function Legend({
  tiles,
  mode,
}: {
  tiles: readonly MonitorTile[];
  mode: Mode;
}) {
  const entries =
    mode === "status"
      ? STATUS_KEYS.map((key) => ({
          key,
          ...STATUS[key],
          count: tiles.filter((t) => statusKey(t) === key).length,
        }))
      : DOOR_KEYS.map((key) => ({
          key,
          ...DOOR[key],
          count: tiles.filter((t) => t.door === key).length,
        }));
  return (
    <ul
      aria-label="Keterangan warna"
      className="flex flex-wrap gap-x-5 gap-y-2 border-t border-hero-border px-4 py-3 text-sm sm:px-5"
    >
      {entries.map((entry) => (
        <li key={entry.key} className="flex items-center gap-2">
          <Swatch tone={entry.tone} />
          <span className="text-hero-muted">{entry.text}</span>
          <span className="font-semibold tabular-nums">{entry.count}</span>
        </li>
      ))}
    </ul>
  );
}

function ModeSwitch({
  mode,
  onChange,
}: {
  mode: Mode;
  onChange: (mode: Mode) => void;
}) {
  const options: readonly { value: Mode; label: string }[] = [
    { value: "status", label: "Status" },
    { value: "door", label: "Pintu" },
  ];
  return (
    <div
      role="group"
      aria-label="Warnai peta menurut"
      className="inline-flex rounded-lg border border-hero-border bg-hero-raised p-1"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={mode === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "min-h-9 rounded-md px-3.5 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-hero-foreground",
            mode === option.value
              ? "bg-hero-foreground text-hero"
              : "text-hero-muted hover:text-hero-foreground",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The hero of the monitor: one cell per locker on the dark panel, coloured
 * by status or by door. `showDoor` is false while the gateway or PLC is
 * down: every door is then unknown and the banner says so once.
 */
export function LockerBoard({
  tiles,
  showDoor,
  fill = false,
}: {
  tiles: readonly MonitorTile[];
  showDoor: boolean;
  /** Wall mode: the panel takes the height left and rows share it. */
  fill?: boolean;
}) {
  const [mode, setMode] = useState<Mode>("status");
  const changed = useChanged(tiles);
  return (
    <section
      aria-labelledby="monitor-board"
      className={cn(
        "flex min-w-0 flex-col rounded-xl border border-hero-border bg-hero text-hero-foreground",
        fill && "min-h-0 flex-1",
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 pb-3 sm:px-5">
        <div>
          <h2
            id="monitor-board"
            className="font-display text-xl leading-tight font-semibold"
          >
            Peta loker
          </h2>
          <p className="mt-0.5 text-sm text-hero-muted">
            Satu kotak untuk setiap loker,{" "}
            {mode === "status"
              ? "diwarnai menurut status"
              : "diwarnai menurut pintu"}
            .
          </p>
        </div>
        <ModeSwitch mode={mode} onChange={setMode} />
      </header>
      <ul
        className={cn(
          "grid gap-2 px-4 pb-4 sm:px-5",
          fill && "min-h-0 flex-1 auto-rows-fr",
          tiles.length > DENSE_FROM || fill
            ? "grid-cols-[repeat(auto-fill,minmax(7rem,1fr))]"
            : "grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]",
        )}
      >
        {tiles.map((tile) => (
          <Cell
            key={tile.id}
            tile={tile}
            mode={mode}
            changed={changed.has(tile.id)}
            showDoor={showDoor}
            fill={fill}
          />
        ))}
      </ul>
      <Legend tiles={tiles} mode={mode} />
    </section>
  );
}
