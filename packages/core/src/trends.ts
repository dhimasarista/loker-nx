import type { Database } from "./database.js";
import { iso } from "./result.js";

/**
 * Read queries behind the monitor's sparklines and change chips. Like the
 * rest of the monitor, nothing here returns a name, an email or an actor id.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS = 90;

/**
 * Lockers with a rental running at `at`. Released rentals end at their
 * release time, so this matches what the monitor showed back then (an
 * extension moves the end forward, as the hourly usage query also assumes).
 */
export function lockersInUseAt(db: Database, at: Date): number {
  const moment = iso(at);
  const row = db
    .prepare(
      "SELECT COUNT(DISTINCT locker_id) AS n FROM assignments WHERE starts_at <= ? AND ends_at > ?",
    )
    .get(moment, moment) as { n: number };
  return row.n;
}

export type DailyRegistrations = {
  /** Start of the 24-hour window, ISO. The last window ends at `now`. */
  readonly dayStart: string;
  readonly count: number;
};

/**
 * Accounts created in each of the last `days` rolling 24-hour windows, the
 * last one ending at `now`. Rolling windows need no time zone, so the counts
 * are the same wherever the server runs. Disabled accounts count too: they
 * did register.
 */
export function usersRegisteredByDay(
  db: Database,
  now: Date,
  days: number,
): DailyRegistrations[] {
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
    throw new RangeError(`days must be 1 to ${MAX_DAYS}`);
  }
  const end = now.getTime();
  const start = end - days * DAY_MS;
  const rows = db
    .prepare(
      "SELECT created_at FROM users WHERE created_at > ? AND created_at <= ?",
    )
    .all(iso(new Date(start)), iso(now)) as { created_at: string }[];
  const times = rows.map((r) => Date.parse(r.created_at));
  return Array.from({ length: days }, (_, i) => {
    const from = start + i * DAY_MS;
    const to = from + DAY_MS;
    return {
      dayStart: iso(new Date(from)),
      count: times.filter((t) => t > from && t <= to).length,
    };
  });
}

/**
 * The oldest record in the database (first account or first audit entry),
 * or null on an empty database. A change chip compares with a moment in the
 * past only when the database already existed then.
 */
export function dataSince(db: Database): string | null {
  const row = db
    .prepare(
      `SELECT MIN(t) AS since FROM (
         SELECT MIN(created_at) AS t FROM users
         UNION ALL
         SELECT MIN(created_at) AS t FROM audit_log
       )`,
    )
    .get() as { since: string | null };
  return row.since;
}
