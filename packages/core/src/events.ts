import type { EventKind } from "@loker/contracts";
import type { Database } from "./database.js";
import { iso } from "./result.js";

export type StoredEvent = {
  readonly id: number;
  readonly lockerId: string | null;
  readonly kind: EventKind;
  readonly payload: Record<string, unknown> | null;
  readonly createdAt: string;
};

export type NewEvent = {
  readonly lockerId: string | null;
  readonly kind: EventKind;
  readonly payload?: Record<string, unknown> | null;
};

export function appendEvent(db: Database, event: NewEvent, now: Date): number {
  const result = db
    .prepare(
      "INSERT INTO events (locker_id, kind, payload, created_at) VALUES (?, ?, ?, ?)",
    )
    .run(
      event.lockerId,
      event.kind,
      event.payload ? JSON.stringify(event.payload) : null,
      iso(now),
    );
  return Number(result.lastInsertRowid);
}

type EventRow = {
  id: number;
  locker_id: string | null;
  kind: EventKind;
  payload: string | null;
  created_at: string;
};

/** Oldest first, strictly after the SSE cursor. */
export function listEventsAfter(
  db: Database,
  cursor: number,
  limit = 100,
): StoredEvent[] {
  const rows = db
    .prepare("SELECT * FROM events WHERE id > ? ORDER BY id LIMIT ?")
    .all(cursor, limit) as EventRow[];
  return rows.map((r) => ({
    id: r.id,
    lockerId: r.locker_id,
    kind: r.kind,
    payload: r.payload
      ? (JSON.parse(r.payload) as Record<string, unknown>)
      : null,
    createdAt: r.created_at,
  }));
}

export function latestEventId(db: Database): number {
  const row = db
    .prepare("SELECT COALESCE(MAX(id), 0) AS id FROM events")
    .get() as {
    id: number;
  };
  return row.id;
}
