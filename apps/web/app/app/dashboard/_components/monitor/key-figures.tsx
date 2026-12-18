import { Sparkline } from "@/components/app/sparkline";
import type { MonitorData } from "@/lib/server/monitor-data";
import { cn } from "@/lib/utils";
import { FigureValue } from "./figure-value";

type Tone = "use" | "ok" | "alert" | "neutral";

/** Fill and ink per card. Only state counts get a state colour (DESIGN.md). */
const TONE: Readonly<Record<Tone, string>> = {
  use: "border-use-ink/20 bg-use text-use-ink",
  ok: "border-ok-ink/20 bg-ok text-ok-ink",
  alert: "border-alert-ink/25 bg-alert text-alert-ink",
  neutral: "bg-card text-card-foreground",
};

type Figure = {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  /** Spoken in place of the value when it is not a number (the dash). */
  readonly valueLabel?: string;
  readonly tone: Tone;
  readonly caption: string;
  readonly change?: string;
  readonly spark?: {
    readonly values: readonly number[];
    readonly kind: "line" | "bars";
    /** The series in words for screen readers. */
    readonly label: string;
  };
};

function signed(diff: number): string {
  if (diff > 0) return `+${diff}`;
  if (diff < 0) return `−${Math.abs(diff)}`;
  return "sama";
}

function inUseChange(now: number, dayAgo: number | null): string | undefined {
  if (dayAgo === null) return undefined;
  const diff = now - dayAgo;
  return diff === 0
    ? "sama dengan 24 jam lalu"
    : `${signed(diff)} dari 24 jam lalu`;
}

function doorsFigure(data: MonitorData): Figure {
  const { counts } = data;
  if (data.attention === "system") {
    return {
      key: "doors",
      label: "Pintu terbuka",
      value: "–",
      valueLabel: "tidak diketahui",
      tone: "neutral",
      caption: "Status pintu tidak terbaca selama gateway atau PLC mati",
    };
  }
  return {
    key: "doors",
    label: "Pintu terbuka",
    value: String(counts.doorsOpen),
    tone: counts.doorsOpen > 0 ? "alert" : "neutral",
    caption:
      counts.doorsOpen > 0
        ? "Cek di lokasi, lalu tutup pintunya"
        : "Tidak ada pintu yang terbuka",
  };
}

function figuresOf(data: MonitorData): readonly Figure[] {
  const { counts, trends, usage } = data;
  const newUsers = trends.newUsersWeek;
  return [
    {
      key: "in-use",
      label: "Loker dipakai",
      value: String(counts.inUse),
      tone: "use",
      caption: `dari ${counts.total} loker`,
      change: inUseChange(counts.inUse, trends.inUseDayAgo),
      spark:
        usage.length > 0
          ? {
              values: usage.map((u) => u.count),
              kind: "line",
              label: "Garis: loker dipakai per jam, 24 jam terakhir",
            }
          : undefined,
    },
    {
      key: "free",
      label: "Loker kosong",
      value: String(counts.available),
      tone: "ok",
      caption:
        counts.disabled > 0
          ? `siap dipakai, ${counts.disabled} nonaktif`
          : "siap dipakai sekarang",
    },
    doorsFigure(data),
    {
      key: "users",
      label: "Pengguna terdaftar",
      value: String(counts.users),
      tone: "neutral",
      caption: "akun yang bisa masuk",
      change:
        newUsers === null ? undefined : `${signed(newUsers)} dalam 7 hari`,
      spark: trends.registrations.some((n) => n > 0)
        ? {
            values: trends.registrations,
            kind: "bars",
            label: "Batang: akun baru per hari, 14 hari terakhir",
          }
        : undefined,
    },
  ];
}

function FigureCard({ figure, wall }: { figure: Figure; wall: boolean }) {
  const neutral = figure.tone === "neutral";
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-xl border",
        TONE[figure.tone],
      )}
    >
      <dt className="px-4 pt-3.5 text-sm font-semibold">{figure.label}</dt>
      <dd className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 px-4">
        <span
          aria-hidden={figure.valueLabel ? true : undefined}
          className={cn(
            "font-numeral leading-none font-black tabular-nums",
            wall ? "text-5xl" : "text-6xl",
          )}
        >
          <FigureValue value={figure.value} />
        </span>
        {figure.valueLabel ? (
          <span className="sr-only">{figure.valueLabel}</span>
        ) : null}
        {figure.change ? (
          <span className="rounded-full border border-current/25 bg-card/70 px-2 py-0.5 text-xs font-semibold text-current tabular-nums">
            {figure.change}
          </span>
        ) : null}
      </dd>
      <dd
        className={cn(
          "mt-1 px-4 text-sm leading-snug",
          neutral ? "text-muted-foreground" : "text-current",
          !figure.spark && (wall ? "pb-3" : "pb-4"),
        )}
      >
        {figure.caption}
      </dd>
      {figure.spark ? (
        <dd
          className={cn(
            "mt-auto pt-2",
            wall ? "h-8" : "h-12",
            neutral && "text-muted-foreground",
          )}
        >
          <span className="sr-only">{figure.spark.label}</span>
          <Sparkline values={figure.spark.values} kind={figure.spark.kind} />
        </dd>
      ) : null}
    </div>
  );
}

export function KeyFigures({
  data,
  wall = false,
}: {
  data: MonitorData;
  wall?: boolean;
}) {
  return (
    <dl className="grid grid-cols-1 gap-3 min-[26rem]:grid-cols-2 @4xl:grid-cols-4">
      {figuresOf(data).map((figure) => (
        <FigureCard key={figure.key} figure={figure} wall={wall} />
      ))}
    </dl>
  );
}
