import type { MonitorData } from "@/lib/server/monitor-data";

/** One hour label every this many bars keeps the axis readable. */
const LABEL_EVERY = 6;

/** Axis top rounded up to an even number so the middle tick is whole. */
function axisTop(max: number): number {
  if (max <= 1) return 1;
  return max % 2 === 0 ? max : max + 1;
}

function ticks(top: number): readonly number[] {
  return top === 1 ? [0, 1] : [0, top / 2, top];
}

/**
 * Columns in plain HTML so the type scales with the wall mode rem. One
 * series, so no legend: the title names it. Hover shows the hour and the
 * count; the hidden table gives the same numbers to screen readers.
 */
export function UsageChart({ usage }: { usage: MonitorData["usage"] }) {
  const title = "Loker dipakai per jam, 24 jam terakhir";
  if (usage.length === 0) {
    return (
      <section
        aria-labelledby="monitor-usage"
        className="flex flex-col gap-2 rounded-xl border bg-card p-4"
      >
        <h2 id="monitor-usage" className="font-medium">
          {title}
        </h2>
        <p className="text-muted-foreground">
          Belum ada loker yang dipakai dalam 24 jam terakhir.
        </p>
      </section>
    );
  }
  const top = axisTop(Math.max(...usage.map((u) => u.count)));
  const scale = ticks(top);
  return (
    <section
      aria-labelledby="monitor-usage"
      className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3"
    >
      <h2 id="monitor-usage" className="leading-tight font-medium">
        {title}
      </h2>
      <div aria-hidden className="flex gap-2">
        <div className="relative h-12 w-[2ch] shrink-0 text-right text-sm text-muted-foreground tabular-nums">
          {scale.map((value) => (
            <span
              key={value}
              className="absolute right-0 translate-y-1/2 leading-none"
              style={{ bottom: `${(value / top) * 100}%` }}
            >
              {value}
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-12">
            {scale.map((value) => (
              <div
                key={value}
                className="absolute inset-x-0 border-t border-border"
                style={{ bottom: `${(value / top) * 100}%` }}
              />
            ))}
            <div className="relative flex h-full items-end gap-0.5">
              {usage.map((u) => (
                <div
                  key={u.hour}
                  className="group relative flex h-full flex-1 items-end justify-center"
                >
                  {u.count > 0 ? (
                    <div
                      className="w-full max-w-4 rounded-t-[4px] bg-chart-1"
                      style={{ height: `${(u.count / top) * 100}%` }}
                    />
                  ) : null}
                  <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-md border bg-popover px-2 py-1 text-sm whitespace-nowrap text-popover-foreground shadow-sm group-hover:block">
                    {u.hour}, {u.count} loker
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-1 flex gap-0.5 text-sm text-muted-foreground tabular-nums">
            {usage.map((u, i) => (
              <span
                key={u.hour}
                className="flex-1 overflow-visible whitespace-nowrap"
              >
                {i % LABEL_EVERY === 0 ? u.hour : ""}
              </span>
            ))}
          </div>
        </div>
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Jam</th>
            <th scope="col">Loker dipakai</th>
          </tr>
        </thead>
        <tbody>
          {usage.map((u) => (
            <tr key={u.hour}>
              <td>{u.hour}</td>
              <td>{u.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
