import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { MonitorData } from "@/lib/server/monitor-data";
import { KeyFigures } from "./key-figures";
import { LockerBoard } from "./locker-board";
import { MonitorShell } from "./monitor-shell";
import { AttentionList, RecentActivity } from "./side-lists";
import { SystemAlert, SystemStatus } from "./system-status";
import { UsageChart } from "./usage-chart";

function NoLockers() {
  return (
    <div className="rounded-xl border border-dashed border-border-strong bg-card hatch p-8 text-muted-foreground">
      <h2 className="font-display text-2xl font-semibold text-foreground">
        Belum ada loker
      </h2>
      <p className="mt-2 max-w-prose">
        Monitor ini menampilkan loker dari database. Tambahkan loker beserta
        alamat coil dan input pintunya di halaman Kelola, lalu kembali ke sini.
      </p>
      <Button asChild className="mt-5">
        <Link href="/app/admin">Tambah loker di Kelola</Link>
      </Button>
    </div>
  );
}

/**
 * Desk layout: figures, the map across the full width, then the lists in
 * a varied row (attention widest, because it is what the admin acts on).
 */
function PageLayout({ data }: { data: MonitorData }) {
  return (
    <div className="flex flex-col gap-4 lg:gap-5">
      <KeyFigures data={data} />
      <LockerBoard tiles={data.tiles} showDoor={data.attention !== "system"} />
      <div className="grid items-start gap-4 lg:gap-5 @4xl:grid-cols-2 @6xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <AttentionList data={data} />
        <div className="flex min-w-0 flex-col gap-4 lg:gap-5">
          <SystemStatus system={data.system} />
          <UsageChart usage={data.usage} />
        </div>
        <RecentActivity
          items={data.activity}
          className="@4xl:col-span-2 @6xl:col-span-1"
        />
      </div>
    </div>
  );
}

/**
 * Wall layout: figures on top, the map takes every row of height left, the
 * side column carries what annotates it. Below @4xl it stacks like a phone.
 * The 24-hour chart stays on the desk view only: on the wall the same series
 * is the line on the Loker dipakai card, and the height goes to the map.
 */
function WallLayout({ data }: { data: MonitorData }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 @4xl:grid @4xl:grid-cols-[minmax(0,1fr)_24rem] @4xl:grid-rows-[auto_minmax(0,1fr)]">
      <div className="@4xl:col-span-2">
        <KeyFigures data={data} wall />
      </div>
      <LockerBoard
        tiles={data.tiles}
        showDoor={data.attention !== "system"}
        fill
      />
      <div className="flex min-h-0 flex-col gap-3">
        <AttentionList data={data} wall />
        {/* The banner above already explains a down system on the wall. */}
        {data.attention === "system" ? null : (
          <SystemStatus system={data.system} compact />
        )}
        <RecentActivity items={data.activity} wall className="flex-1" />
      </div>
    </div>
  );
}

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
      ) : wall ? (
        <WallLayout data={data} />
      ) : (
        <PageLayout data={data} />
      )}
    </MonitorShell>
  );
}
