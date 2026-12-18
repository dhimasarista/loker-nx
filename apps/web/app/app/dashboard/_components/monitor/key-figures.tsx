import type { MonitorData } from "@/lib/server/monitor-data";
import { cn } from "@/lib/utils";

type Figure = {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly suffix?: string;
  readonly signal?: boolean;
};

function FigureTile({ figure }: { figure: Figure }) {
  return (
    <div
      className={cn(
        "flex flex-col justify-between gap-1 rounded-xl border px-4 py-3",
        figure.signal
          ? "border-alert-ink/30 bg-alert text-alert-ink"
          : "bg-card text-card-foreground",
      )}
    >
      <dt className={cn(!figure.signal && "text-muted-foreground")}>
        {figure.label}
      </dt>
      <dd className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-6xl leading-none font-semibold">
          {figure.value}
        </span>
        {figure.suffix ? (
          <span className="text-xl font-medium">{figure.suffix}</span>
        ) : null}
      </dd>
    </div>
  );
}

export function KeyFigures({ data }: { data: MonitorData }) {
  const { counts } = data;
  const figures: readonly Figure[] = [
    {
      key: "in-use",
      label: "Loker dipakai",
      value: counts.inUse,
      suffix: `dari ${counts.total}`,
    },
    { key: "free", label: "Loker kosong", value: counts.available },
    {
      key: "doors",
      label: "Pintu terbuka sekarang",
      value: counts.doorsOpen,
      signal: data.attention === "doors",
    },
    { key: "users", label: "Pengguna terdaftar", value: counts.users },
  ];
  return (
    <dl className="grid h-full grid-cols-2 gap-3 @3xl:grid-cols-4">
      {figures.map((figure) => (
        <FigureTile key={figure.key} figure={figure} />
      ))}
    </dl>
  );
}
