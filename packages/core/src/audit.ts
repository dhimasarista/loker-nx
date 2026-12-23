import type { Database } from "./database.js";
import { iso } from "./result.js";

export type AuditEntry = {
  readonly id: number;
  readonly actor: string;
  readonly action: string;
  readonly lockerId: string | null;
  readonly result: string;
  readonly detail: string | null;
  readonly createdAt: string;
};

export type NewAuditEntry = {
  /** User id, "plc", "system" or "anonymous". */
  readonly actor: string;
  readonly action: string;
  readonly lockerId?: string | null;
  readonly result: "ok" | "denied" | "failed";
  readonly detail?: string | null;
};

export function appendAudit(db: Database, entry: NewAuditEntry, now: Date) {
  db.prepare(
    `INSERT INTO audit_log (actor, action, locker_id, result, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    entry.actor,
    entry.action,
    entry.lockerId ?? null,
    entry.result,
    entry.detail ?? null,
    iso(now),
  );
}

type AuditRow = {
  id: number;
  actor: string;
  action: string;
  locker_id: string | null;
  result: string;
  detail: string | null;
  created_at: string;
};

/** Newest first. Actor ids are resolved to emails where they match a user. */
export function listAudit(db: Database, limit = 100): AuditEntry[] {
  const rows = db
    .prepare(
      `SELECT a.id, COALESCE(u.email, u.nim, a.actor) AS actor, a.action, a.locker_id,
              a.result, a.detail, a.created_at
       FROM audit_log a LEFT JOIN users u ON u.id = a.actor
       ORDER BY a.id DESC LIMIT ?`,
    )
    .all(limit) as AuditRow[];
  return rows.map((r) => ({
    id: r.id,
    actor: r.actor,
    action: r.action,
    lockerId: r.locker_id,
    result: r.result,
    detail: r.detail,
    createdAt: r.created_at,
  }));
}
