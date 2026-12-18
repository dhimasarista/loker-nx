import { appendAudit } from "./audit.js";
import { transaction, type Database } from "./database.js";
import { fail, iso, ok, type Result } from "./result.js";

/**
 * Which client IPs may talk to the Modbus server of the PLC runtime. Modbus TCP has no
 * login, so the IP is the only handle there is. A new IP lands as "pending"
 * and gets no answer until an admin approves it.
 */
export type PlcClientStatus = "pending" | "approved" | "rejected";

export type PlcClient = {
  readonly ip: string;
  readonly status: PlcClientStatus;
  readonly unitId: number | null;
  readonly firstSeen: string;
  readonly lastSeen: string;
  readonly attempts: number;
  readonly decidedBy: string | null;
  readonly decidedAt: string | null;
};

/** Rows kept in total; a scan from many addresses cannot grow the table. */
export const MAX_PLC_CLIENTS = 200;

type Row = {
  ip: string;
  status: PlcClientStatus;
  unit_id: number | null;
  first_seen: string;
  last_seen: string;
  attempts: number;
  decided_by: string | null;
  decided_at: string | null;
};

const COLUMNS =
  "ip, status, unit_id, first_seen, last_seen, attempts, decided_by, decided_at";

function toClient(row: Row): PlcClient {
  return {
    ip: row.ip,
    status: row.status,
    unitId: row.unit_id,
    firstSeen: row.first_seen,
    lastSeen: row.last_seen,
    attempts: row.attempts,
    decidedBy: row.decided_by,
    decidedAt: row.decided_at,
  };
}

/**
 * Notes that `ip` talked to the server. One row per IP: a repeat only moves
 * last_seen and attempts. Over MAX_PLC_CLIENTS rows the oldest pending or
 * rejected ones go; approved rows are never dropped.
 */
export function recordAttempt(
  db: Database,
  ip: string,
  unitId: number | null,
  now: Date,
): void {
  const at = iso(now);
  transaction(db, () => {
    db.prepare(
      `INSERT INTO plc_clients (ip, status, unit_id, first_seen, last_seen, attempts)
       VALUES (?, 'pending', ?, ?, ?, 1)
       ON CONFLICT (ip) DO UPDATE SET
         last_seen = excluded.last_seen,
         attempts = attempts + 1,
         unit_id = COALESCE(excluded.unit_id, unit_id)`,
    ).run(ip, unitId, at, at);
    db.prepare(
      `DELETE FROM plc_clients WHERE ip IN (
         SELECT ip FROM plc_clients WHERE status != 'approved' AND ip != ?
         ORDER BY last_seen ASC
         LIMIT MAX(0, (SELECT COUNT(*) FROM plc_clients) - ?)
       )`,
    ).run(ip, MAX_PLC_CLIENTS);
  });
}

/** Newest activity first. */
export function listPlcClients(db: Database): PlcClient[] {
  const rows = db
    .prepare(`SELECT ${COLUMNS} FROM plc_clients ORDER BY last_seen DESC`)
    .all() as Row[];
  return rows.map(toClient);
}

export function isAllowed(db: Database, ip: string): boolean {
  return (
    db
      .prepare("SELECT 1 FROM plc_clients WHERE ip = ? AND status = 'approved'")
      .get(ip) !== undefined
  );
}

/** Every approved IP, for the PLC runtime's periodic re-read. */
export function listApprovedIps(db: Database): string[] {
  const rows = db
    .prepare("SELECT ip FROM plc_clients WHERE status = 'approved'")
    .all() as { ip: string }[];
  return rows.map((r) => r.ip);
}

type Decision = {
  readonly status: Exclude<PlcClientStatus, "pending">;
  readonly from: readonly PlcClientStatus[];
  readonly action: string;
};

const APPROVE: Decision = {
  status: "approved",
  from: ["pending", "rejected"],
  action: "plc_client_approve",
};
const REJECT: Decision = {
  status: "rejected",
  from: ["pending"],
  action: "plc_client_reject",
};
const REVOKE: Decision = {
  status: "rejected",
  from: ["approved"],
  action: "plc_client_revoke",
};

function decide(
  db: Database,
  ip: string,
  actor: string,
  decision: Decision,
  now: Date,
): Result<PlcClient> {
  return transaction(db, () => {
    const row = db
      .prepare(`SELECT ${COLUMNS} FROM plc_clients WHERE ip = ?`)
      .get(ip) as Row | undefined;
    if (!row) return fail("not_found", `Client ${ip} tidak dikenal`);
    if (!decision.from.includes(row.status)) {
      return fail("conflict", `Client ${ip} sudah ${row.status}`);
    }
    db.prepare(
      "UPDATE plc_clients SET status = ?, decided_by = ?, decided_at = ? WHERE ip = ?",
    ).run(decision.status, actor, iso(now), ip);
    appendAudit(
      db,
      { actor, action: decision.action, result: "ok", detail: ip },
      now,
    );
    return ok(toClient({ ...row, status: decision.status }));
  });
}

export function approvePlcClient(
  db: Database,
  ip: string,
  actor: string,
  now: Date,
): Result<PlcClient> {
  return decide(db, ip, actor, APPROVE, now);
}

export function rejectPlcClient(
  db: Database,
  ip: string,
  actor: string,
  now: Date,
): Result<PlcClient> {
  return decide(db, ip, actor, REJECT, now);
}

export function revokePlcClient(
  db: Database,
  ip: string,
  actor: string,
  now: Date,
): Result<PlcClient> {
  return decide(db, ip, actor, REVOKE, now);
}

/** Pending IPs the admins have not been emailed about yet, oldest first. */
export function listUnnotifiedPending(db: Database): PlcClient[] {
  const rows = db
    .prepare(
      `SELECT ${COLUMNS} FROM plc_clients
       WHERE status = 'pending' AND notified_at IS NULL ORDER BY first_seen ASC`,
    )
    .all() as Row[];
  return rows.map(toClient);
}

export function markPlcClientsNotified(
  db: Database,
  ips: readonly string[],
  now: Date,
): void {
  const stmt = db.prepare(
    "UPDATE plc_clients SET notified_at = ? WHERE ip = ?",
  );
  transaction(db, () => {
    for (const ip of ips) stmt.run(iso(now), ip);
  });
}
