import { Panel, PanelHeader } from "@/components/app/panel";
import type { MonitorData } from "@/lib/server/monitor-data";
import { cn } from "@/lib/utils";

/** One hour label every this many bars keeps the axis readable. */
const LABEL_EVERY = 6;
const TITLE = "Loker dipakai per jam, 24 jam terakhir";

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
 * series in the "in use" blue, so no legend: the title names it. Hover
 * shows the hour and the count; the hidden table gives the same numbers to
 * screen readers.
 */
export function UsageChart({
  usage,
  className,
}: {
  usage: MonitorData["usage"];
  className?: string;
}) {
  if (usage.length === 0) {
    return (
      <Panel aria-labelledby="monitor-usage" className={className}>
        <PanelHeader titleId="monitor-usage" title={TITLE} />
        <p className="px-4 py-4 text-muted-foreground sm:px-5">
          Belum ada loker yang dipakai dalam 24 jam terakhir.
        </p>
      </Panel>
    );
  }
  const top = axisTop(Math.max(...usage.map((u) => u.count)));
  const scale = ticks(top);
  return (
    <Panel aria-labelledby="monitor-usage" className={cn(className)}>
      <PanelHeader titleId="monitor-usage" title={TITLE} />
      <div aria-hidden className="flex gap-2 px-4 pt-4 pb-3 sm:px-5">
        <div className="relative h-16 w-[2ch] shrink-0 text-right text-sm text-muted-foreground tabular-nums">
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
          <div className="relative h-16">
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
                      className="w-full max-w-4 rounded-t-[4px] bg-use-solid"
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
      {/* A table ignores the 1px sr-only box, so the wrapper hides it. */}
      <div className="sr-only">
        <table>
          <caption>{TITLE}</caption>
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
      </div>
    </Panel>
  );
}
