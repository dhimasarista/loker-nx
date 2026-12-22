import { randomUUID } from "node:crypto";
import { appendAudit } from "./audit.js";
import { transaction, type Database } from "./database.js";
import { getPlcStatus } from "./plc-status.js";
import { fail, iso, ok, type Failure, type Result } from "./result.js";
import type { User } from "./users.js";

/**
 * Raw PLC requests for commissioning: an admin requests an open of any
 * register slot (kind write_coil, address = slot) or reads the open doors of a
 * range of slots (kind read_inputs) to find which slot belongs to which
 * door. They bypass the locker state on purpose, so only admins may queue
 * them. The kind names are stored values kept from the first PLC link.
 */
export const IO_REQUEST_TTL_MS = 10_000;
export const MAX_IO_READ_COUNT = 64;
const MAX_ADDRESS = 65_535;

/**
 * write_coil pulses the store (open) bit of a slot, pulse_take the take bit.
 * read_inputs reads the door bits; read_live reads door bits then lamp bits
 * of the same range (values = doors followed by lamps).
 */
export type IoKind = "write_coil" | "read_inputs" | "pulse_take" | "read_live";
export type IoStatus = "pending" | "done" | "failed" | "expired";

export type IoRequest = {
  readonly id: string;
  readonly kind: IoKind;
  readonly address: number;
  readonly count: number;
  readonly requestedBy: string;
  readonly status: IoStatus;
  /** Bits read, index 0 = `address`. Only for a done read_inputs. */
  readonly values: readonly boolean[] | null;
  readonly error: string | null;
  readonly createdAt: string;
  readonly expiresAt: string;
};

type IoRow = {
  id: string;
  kind: IoKind;
  address: number;
  count: number;
  requested_by: string;
  status: IoStatus;
  result: string | null;
  error: string | null;
  created_at: string;
  expires_at: string;
};

function parseValues(result: string | null): boolean[] | null {
  if (result === null) return null;
  try {
    const parsed: unknown = JSON.parse(result);
    return Array.isArray(parsed) ? parsed.map((bit) => bit === true) : null;
  } catch {
    return null;
  }
}

function toRequest(r: IoRow): IoRequest {
  return {
    id: r.id,
    kind: r.kind,
    address: r.address,
    count: r.count,
    requestedBy: r.requested_by,
    status: r.status,
    values: parseValues(r.result),
    error: r.error,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
  };
}

export type NewIoRequest = {
  readonly kind: IoKind;
  readonly address: number;
  /** Ignored for write_coil and pulse_take (always 1). */
  readonly count?: number;
};

function validate(input: NewIoRequest): Failure | number {
  const isAddress =
    Number.isInteger(input.address) &&
    input.address >= 0 &&
    input.address <= MAX_ADDRESS;
  if (!isAddress)
    return fail("validation_failed", "Alamat harus 0 sampai 65535");
  if (input.kind === "write_coil" || input.kind === "pulse_take") return 1;
  const count = input.count ?? 1;
  if (!Number.isInteger(count) || count < 1 || count > MAX_IO_READ_COUNT) {
    return fail(
      "validation_failed",
      `Jumlah input harus 1 sampai ${MAX_IO_READ_COUNT}`,
    );
  }
  if (input.address + count - 1 > MAX_ADDRESS) {
    return fail("validation_failed", "Rentang melewati alamat 65535");
  }
  return count;
}

const IO_ACTION: Readonly<Record<IoKind, string>> = {
  write_coil: "io_write_coil",
  pulse_take: "io_pulse_take",
  read_inputs: "io_read_inputs",
  read_live: "io_read_live",
};

export function requestIo(
  db: Database,
  user: Pick<User, "id" | "role">,
  input: NewIoRequest,
  now: Date,
): Result<{ id: string }> {
  if (user.role !== "admin") {
    return fail("forbidden", "Hanya admin yang boleh melakukan ini");
  }
  const count = validate(input);
  if (typeof count !== "number") return count;
  return transaction(db, () => {
    const moves = input.kind === "write_coil" || input.kind === "pulse_take";
    const action = IO_ACTION[input.kind];
    const detail = moves
      ? `${input.kind === "write_coil" ? "coil" : "take"} ${input.address}`
      : `input ${input.address}+${count}`;
    if (!getPlcStatus(db, now).loopRunning) {
      appendAudit(
        db,
        {
          actor: user.id,
          action,
          result: "denied",
          detail: `${detail} offline`,
        },
        now,
      );
      return fail("device_offline", "PLC runtime tidak berjalan");
    }
    const id = randomUUID();
    db.prepare(
      `INSERT INTO io_requests
         (id, kind, address, count, requested_by, status, result, error, created_at, expires_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending', NULL, NULL, ?, ?, ?)`,
    ).run(
      id,
      input.kind,
      input.address,
      count,
      user.id,
      iso(now),
      iso(new Date(now.getTime() + IO_REQUEST_TTL_MS)),
      iso(now),
    );
    // Reads are polled every second while watching inputs; only pulses move
    // hardware, so only writes go to the audit log.
    if (moves) {
      appendAudit(db, { actor: user.id, action, result: "ok", detail }, now);
    }
    return ok({ id });
  });
}

/** A pending request past its expiry reads as expired before the PLC loop marks it. */
export function getIoRequest(
  db: Database,
  id: string,
  now: Date,
): IoRequest | null {
  const row = db.prepare("SELECT * FROM io_requests WHERE id = ?").get(id) as
    IoRow | undefined;
  if (!row) return null;
  const request = toRequest(row);
  const late = request.status === "pending" && request.expiresAt <= iso(now);
  return late ? { ...request, status: "expired" } : request;
}

/** PLC loop side: expires stale requests, returns the rest oldest first. */
export function takePendingIoRequests(
  db: Database,
  now: Date,
  limit = 10,
): IoRequest[] {
  return transaction(db, () => {
    db.prepare(
      `UPDATE io_requests SET status = 'expired', updated_at = ?
       WHERE status = 'pending' AND expires_at <= ?`,
    ).run(iso(now), iso(now));
    const rows = db
      .prepare(
        "SELECT * FROM io_requests WHERE status = 'pending' ORDER BY created_at LIMIT ?",
      )
      .all(limit) as IoRow[];
    return rows.map(toRequest);
  });
}

export type IoOutcome =
  | { readonly ok: true; readonly values?: readonly boolean[] }
  | { readonly ok: false; readonly error: string };

/** pending -> done | failed. False when it already moved on. */
export function finishIoRequest(
  db: Database,
  id: string,
  outcome: IoOutcome,
  now: Date,
): boolean {
  const result =
    outcome.ok && outcome.values ? JSON.stringify(outcome.values) : null;
  const error = outcome.ok ? null : outcome.error.slice(0, 500);
  const changed = db
    .prepare(
      `UPDATE io_requests SET status = ?, result = ?, error = ?, updated_at = ?
       WHERE id = ? AND status = 'pending'`,
    )
    .run(outcome.ok ? "done" : "failed", result, error, iso(now), id);
  return changed.changes === 1;
}

/** Keeps the table small: polling reads add one row per second. */
export function pruneIoRequests(db: Database, before: Date): number {
  return Number(
    db
      .prepare(
        "DELETE FROM io_requests WHERE status != 'pending' AND created_at < ?",
      )
      .run(iso(before)).changes,
  );
}
