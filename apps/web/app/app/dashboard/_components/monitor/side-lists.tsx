import type { MonitorData } from "@/lib/server/monitor-data";
import { cn } from "@/lib/utils";

/** Rows shown before the rest are summarised, so the wall never scrolls. */
const ENDING_SOON_ROWS = 3;

/** Hidden entirely when nothing ends within 24 hours: no filler. */
export function EndingSoon({ items }: { items: MonitorData["endingSoon"] }) {
  if (items.length === 0) return null;
  const shown = items.slice(0, ENDING_SOON_ROWS);
  const more = items.length - shown.length;
  return (
    <section aria-labelledby="monitor-ending" className="space-y-1">
      <h2 id="monitor-ending" className="font-display text-xl font-semibold">
        Segera berakhir
      </h2>
      <ul className="divide-y">
        {shown.map((item) => (
          <li
            key={item.id}
            className="flex justify-between gap-4 py-1 leading-snug"
          >
            <span className="font-medium">{item.label}</span>
            <span className="tabular-nums">{item.remaining}</span>
          </li>
        ))}
        {more > 0 ? (
          <li className="py-1 leading-snug text-muted-foreground">
            dan {more} loker lain
          </li>
        ) : null}
      </ul>
    </section>
  );
}

export function RecentActivity({ items }: { items: MonitorData["activity"] }) {
  // "16 Des 16:15" is wider than "16:15"; one width keeps the verbs aligned.
  const withDate = items.some((item) => item.time.length > 5);
  return (
    <section aria-labelledby="monitor-activity" className="space-y-1">
      <h2 id="monitor-activity" className="font-display text-xl font-semibold">
        Aktivitas terakhir
      </h2>
      {items.length === 0 ? (
        <p className="py-2 text-muted-foreground">
          Belum ada aktivitas loker. Pemakaian, pintu dibuka, dan pelepasan
          muncul di sini.
        </p>
      ) : (
        <ol className="divide-y">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-baseline gap-4 py-1 leading-snug"
            >
              <span
                className={cn(
                  "shrink-0 whitespace-nowrap text-muted-foreground tabular-nums",
                  withDate ? "w-[11ch]" : "w-[5ch]",
                )}
              >
                {item.time}
              </span>
              <span>{item.text}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
