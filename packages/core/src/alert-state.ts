import type { Database } from "./database.js";
import { iso } from "./result.js";

/**
 * Remembers an ongoing outage across restarts, so a web restart during a
 * gateway outage neither resends the alert nor forgets to send the recovery.
 */
export type AlertState = {
  readonly key: string;
  readonly downSince: string;
  readonly alertedAt: string | null;
};

type Row = { key: string; down_since: string; alerted_at: string | null };

export function getAlertState(db: Database, key: string): AlertState | null {
  const row = db
    .prepare(
      "SELECT key, down_since, alerted_at FROM alert_state WHERE key = ?",
    )
    .get(key) as Row | undefined;
  return row
    ? { key: row.key, downSince: row.down_since, alertedAt: row.alerted_at }
    : null;
}

/** Starts tracking an outage; keeps the original start if one is open. */
export function markDown(db: Database, key: string, since: Date): AlertState {
  db.prepare(
    "INSERT INTO alert_state (key, down_since, alerted_at) VALUES (?, ?, NULL) ON CONFLICT (key) DO NOTHING",
  ).run(key, iso(since));
  return getAlertState(db, key)!;
}

export function markAlerted(db: Database, key: string, at: Date): void {
  db.prepare("UPDATE alert_state SET alerted_at = ? WHERE key = ?").run(
    iso(at),
    key,
  );
}

/** Ends the outage; returns what it was so the caller can send a recovery. */
export function clearAlertState(db: Database, key: string): AlertState | null {
  const state = getAlertState(db, key);
  if (state) db.prepare("DELETE FROM alert_state WHERE key = ?").run(key);
  return state;
}
