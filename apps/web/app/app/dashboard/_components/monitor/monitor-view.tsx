import Link from "next/link";
import { Button } from "@/components/ui/button";
import { STRONG_FOCUS } from "@/lib/focus-ring";
import { cn } from "@/lib/utils";
import type { MonitorData } from "@/lib/server/monitor-data";
import { KeyFigures } from "./key-figures";
import { LockerBoard } from "./locker-board";
import { MonitorShell } from "./monitor-shell";
import { EndingSoon, RecentActivity } from "./side-lists";
import { SystemAlert, SystemStatus } from "./system-status";
import { UsageChart } from "./usage-chart";

function NoLockers() {
  return (
    <div className="rounded-xl border border-dashed p-8">
      <h2 className="font-display text-2xl font-semibold">Belum ada loker</h2>
      <p className="mt-2 max-w-prose text-muted-foreground">
        Monitor ini menampilkan loker dari database. Tambahkan loker beserta
        alamat coil dan input pintunya di halaman Kelola, lalu kembali ke sini.
      </p>
      <Button asChild className={cn("mt-5", STRONG_FOCUS)}>
        <Link href="/app/admin">Tambah loker di Kelola</Link>
      </Button>
    </div>
  );
}

/**
 * One grid, three arrangements by container width (rem based, so wall mode
 * keeps the 1920 layout at any screen size):
 * phone: figures, board, system and lists, chart stacked;
 * laptop: board left, system and lists right, chart under the board;
 * wall: figures and chart share the top row.
 */
const GRID =
  "grid gap-4 [grid-template-areas:'figs'_'board'_'side'_'chart'] " +
  "@4xl:grid-cols-[minmax(0,1fr)_20rem] @4xl:[grid-template-areas:'figs_figs'_'board_side'_'chart_side'] " +
  "@6xl:grid-cols-[minmax(0,1fr)_21rem] @6xl:[grid-template-areas:'figs_chart'_'board_side']";

export function MonitorView({
  data,
  wall,
}: {
  data: MonitorData;
  wall: boolean;
}) {
  return (
    <MonitorShell wall={wall} updated={data.updated}>
      <SystemAlert system={data.system} />
      {data.tiles.length === 0 ? (
        <NoLockers />
      ) : (
        <div
          className={cn(
            GRID,
            wall && "flex-1 @6xl:grid-rows-[auto_minmax(0,1fr)]",
          )}
        >
          <div className="[grid-area:figs]">
            <KeyFigures data={data} />
          </div>
          <section
            aria-labelledby="monitor-board"
            className={cn(
              "[grid-area:board]",
              wall ? "flex min-h-0 flex-col gap-2" : "space-y-2",
            )}
          >
            <h2
              id="monitor-board"
              className={
                wall ? "sr-only" : "font-display text-xl font-semibold"
              }
            >
              Loker
            </h2>
            <LockerBoard
              tiles={data.tiles}
              showDoor={data.attention !== "system"}
              fill={wall}
            />
          </section>
          <div className="flex flex-col gap-3 self-start [grid-area:side]">
            {data.attention === "system" ? null : (
              <SystemStatus system={data.system} />
            )}
            <EndingSoon items={data.endingSoon} />
            <RecentActivity items={data.activity} />
          </div>
          <div className="self-stretch [grid-area:chart] *:h-full">
            <UsageChart usage={data.usage} />
          </div>
        </div>
      )}
    </MonitorShell>
  );
}
