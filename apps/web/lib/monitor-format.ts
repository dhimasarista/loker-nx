import type { LockerActivityKind } from "@loker/core";

/**
 * Text for the wall monitor. Times are formatted on the server, in its time
 * zone (the site's local time), so the client never re-formats them.
 */

type Part = "hour" | "minute" | "second" | "day" | "month";

function parts(
  iso: string,
  options: Intl.DateTimeFormatOptions,
  timeZone: string | undefined,
): Partial<Record<Part, string>> {
  const formatted = new Intl.DateTimeFormat("id-ID", {
    ...options,
    hourCycle: "h23",
    timeZone,
  }).formatToParts(new Date(iso));
  return Object.fromEntries(
    formatted.filter((p) => p.type !== "literal").map((p) => [p.type, p.value]),
  );
}

/** HH:MM:SS. Colons, not the id-ID dots, read better from a distance. */
export function formatClock(iso: string, timeZone?: string): string {
  const p = parts(
    iso,
    { hour: "2-digit", minute: "2-digit", second: "2-digit" },
    timeZone,
  );
  return `${p.hour}:${p.minute}:${p.second}`;
}

/** HH:00 style label for a chart hour. */
export function formatHour(iso: string, timeZone?: string): string {
  const p = parts(iso, { hour: "2-digit", minute: "2-digit" }, timeZone);
  return `${p.hour}:${p.minute}`;
}

/** HH:MM for today, "16 Des HH:MM" for an earlier day. */
export function formatShortTime(
  iso: string,
  now: Date,
  timeZone?: string,
): string {
  const at = parts(
    iso,
    { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" },
    timeZone,
  );
  const today = parts(
    now.toISOString(),
    { day: "numeric", month: "short" },
    timeZone,
  );
  const time = `${at.hour}:${at.minute}`;
  const sameDay = at.day === today.day && at.month === today.month;
  return sameDay ? time : `${at.day} ${at.month} ${time}`;
}

const ACTIVITY_VERB: Readonly<Record<LockerActivityKind, string>> = {
  taken: "dipakai",
  opened: "dibuka",
  stored: "terisi",
  released: "dilepas",
};

export function activityLine(label: string, kind: LockerActivityKind): string {
  return `${label} ${ACTIVITY_VERB[kind]}`;
}
