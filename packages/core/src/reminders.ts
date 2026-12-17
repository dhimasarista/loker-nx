import type { Database } from "./database.js";
import { iso } from "./result.js";

export const REMINDER_WINDOW_MS = 24 * 60 * 60 * 1000;

export type DueReminder = {
  readonly assignmentId: string;
  readonly email: string;
  readonly name: string;
  readonly lockerLabel: string;
  readonly endsAt: string;
};

/**
 * Active assignments ending within `windowMs` that have not been reminded
 * yet. A rental booked for less than the window is due right away.
 */
export function listDueReminders(
  db: Database,
  now: Date,
  windowMs: number = REMINDER_WINDOW_MS,
): DueReminder[] {
  const rows = db
    .prepare(
      `SELECT a.id, u.email, u.name, l.label, a.ends_at
       FROM assignments a
       JOIN users u ON u.id = a.user_id
       JOIN lockers l ON l.id = a.locker_id
       WHERE a.status = 'active'
         AND a.reminded_at IS NULL
         AND a.ends_at > ?
         AND a.ends_at <= ?
       ORDER BY a.ends_at`,
    )
    .all(iso(now), iso(new Date(now.getTime() + windowMs))) as {
    id: string;
    email: string;
    name: string;
    label: string;
    ends_at: string;
  }[];
  return rows.map((r) => ({
    assignmentId: r.id,
    email: r.email,
    name: r.name,
    lockerLabel: r.label,
    endsAt: r.ends_at,
  }));
}

export function markReminded(
  db: Database,
  assignmentId: string,
  now: Date,
): void {
  db.prepare("UPDATE assignments SET reminded_at = ? WHERE id = ?").run(
    iso(now),
    assignmentId,
  );
}
