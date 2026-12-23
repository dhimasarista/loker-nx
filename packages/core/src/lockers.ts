import {
  MAX_LOCKERS,
  lockerIdSchema,
  lockerSlotSchema,
  plcAddressSchema,
  type AssignmentPhase,
  type LockerStatus,
  type PlcAddress,
} from "@loker/contracts";
import { appendAudit } from "./audit.js";
import { transaction, type Database } from "./database.js";
import { fail, iso, ok, type Result } from "./result.js";

export type DoorState = "open" | "closed" | "unknown";

export type LockerView = {
  readonly id: string;
  readonly label: string;
  readonly status: LockerStatus;
  readonly door: DoorState;
  readonly plcAddress: PlcAddress;
  /** Email of the active holder, admin views only. */
  readonly holder: string | null;
  /** Where the holder is in the two-scan flow, null when free. */
  readonly phase: AssignmentPhase | null;
};

export type PublicLockerView = Pick<
  LockerView,
  "id" | "label" | "status" | "door"
>;

type LockerRow = {
  id: string;
  label: string;
  status: LockerStatus;
  door: DoorState;
  coil: number;
  door_input: number;
  holder: string | null;
  phase: AssignmentPhase | null;
};

/**
 * When a locker is released, an unlock queued for the previous holder must
 * not run: the PLC loop may pick it up seconds later and open the door for
 * nobody. Commands already sent cannot be recalled.
 */
export function cancelPendingUnlocks(
  db: Database,
  lockerId: string,
  now: Date,
): number {
  return Number(
    db
      .prepare(
        `UPDATE commands SET status = 'expired', error = 'locker released', updated_at = ?
         WHERE locker_id = ? AND status = 'pending'`,
      )
      .run(iso(now), lockerId).changes,
  );
}

/** True while a user holds the locker (an active assignment exists). */
export function hasActiveAssignment(db: Database, lockerId: string): boolean {
  return (
    db
      .prepare(
        "SELECT 1 FROM assignments WHERE locker_id = ? AND status = 'active' LIMIT 1",
      )
      .get(lockerId) !== undefined
  );
}

export function listLockers(db: Database): LockerView[] {
  const rows = db
    .prepare(
      `SELECT l.*, COALESCE(u.email, u.nim) AS holder, a.phase
       FROM lockers l
       LEFT JOIN assignments a ON a.locker_id = l.id AND a.status = 'active'
       LEFT JOIN users u ON u.id = a.user_id
       ORDER BY l.id`,
    )
    .all() as LockerRow[];
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    status: r.status,
    door: r.door,
    plcAddress: { coil: r.coil, doorInput: r.door_input },
    holder: r.holder,
    phase: r.phase,
  }));
}

export function listPublicLockers(db: Database): PublicLockerView[] {
  return listLockers(db).map(({ id, label, status, door }) => ({
    id,
    label,
    status,
    door,
  }));
}

export function getLocker(
  db: Database,
  id: string,
): { id: string; label: string; status: LockerStatus; door: DoorState } | null {
  const row = db
    .prepare("SELECT id, label, status, door FROM lockers WHERE id = ?")
    .get(id) as
    | { id: string; label: string; status: LockerStatus; door: DoorState }
    | undefined;
  return row ?? null;
}

export function countLockers(db: Database): number {
  const row = db.prepare("SELECT COUNT(*) AS n FROM lockers").get() as {
    n: number;
  };
  return row.n;
}

export type NewLocker = {
  readonly id: string;
  readonly label: string;
  readonly plcAddress: PlcAddress;
};

export function createLocker(
  db: Database,
  input: NewLocker,
  actor: string,
  now: Date,
): Result<{ id: string }> {
  if (!lockerIdSchema.safeParse(input.id).success) {
    return fail("validation_failed", "ID loker hanya huruf, angka, - dan _");
  }
  const invalid = addressProblem(input.plcAddress);
  if (invalid) return fail("validation_failed", invalid);
  const label = input.label.trim();
  if (label.length === 0 || label.length > 64) {
    return fail("validation_failed", "Label wajib diisi, maksimal 64 karakter");
  }
  return transaction(db, () => {
    if (countLockers(db) >= MAX_LOCKERS) {
      return fail("conflict", `Maksimal ${MAX_LOCKERS} loker`);
    }
    const clash = db
      .prepare("SELECT id FROM lockers WHERE id = ? OR coil = ?")
      .get(input.id, input.plcAddress.coil) as { id: string } | undefined;
    if (clash) {
      return fail("conflict", `ID atau slot PLC sudah dipakai ${clash.id}`);
    }
    const doorInput = freeDoorInput(db, input.plcAddress.doorInput, null);
    db.prepare(
      `INSERT INTO lockers (id, label, coil, door_input, status)
       VALUES (?, ?, ?, ?, 'available')`,
    ).run(input.id, label, input.plcAddress.coil, doorInput);
    appendAudit(
      db,
      { actor, action: "locker_create", lockerId: input.id, result: "ok" },
      now,
    );
    return ok({ id: input.id });
  });
}

/**
 * Rewires a locker to other PLC addresses (commissioning, or a replaced
 * relay). The PLC loop picks the new map up within LOCKER_MAP_RELOAD_MS.
 */
export function updateLockerAddress(
  db: Database,
  id: string,
  address: PlcAddress,
  actor: string,
  now: Date,
): Result<{ id: string; plcAddress: PlcAddress }> {
  const invalid = addressProblem(address);
  if (invalid) return fail("validation_failed", invalid);
  return transaction(db, () => {
    const row = db
      .prepare("SELECT coil, door_input FROM lockers WHERE id = ?")
      .get(id) as { coil: number; door_input: number } | undefined;
    if (!row) return fail("not_found", "Loker tidak ditemukan");
    const clash = db
      .prepare("SELECT id FROM lockers WHERE id != ? AND coil = ?")
      .get(id, address.coil) as { id: string } | undefined;
    if (clash) {
      return fail("conflict", `Slot PLC sudah dipakai ${clash.id}`);
    }
    const doorInput = freeDoorInput(db, address.doorInput, id);
    db.prepare(
      "UPDATE lockers SET coil = ?, door_input = ?, door = 'unknown', last_door = NULL WHERE id = ?",
    ).run(address.coil, doorInput, id);
    appendAudit(
      db,
      {
        actor,
        action: "locker_rewire",
        lockerId: id,
        result: "ok",
        detail: `coil ${row.coil}->${address.coil}, input ${row.door_input}->${doorInput}`,
      },
      now,
    );
    return ok({ id, plcAddress: { coil: address.coil, doorInput } });
  });
}

function addressProblem(address: PlcAddress): string | null {
  if (!plcAddressSchema.safeParse(address).success) {
    return "Alamat PLC harus 0 sampai 65535";
  }
  if (!lockerSlotSchema.safeParse(address.coil).success) {
    return `Slot PLC (coil) harus 0 sampai ${MAX_LOCKERS - 1}`;
  }
  return null;
}

/**
 * The door input means nothing on register map v2 (the slot carries the
 * door bit) but the column stays UNIQUE. The wanted value is kept when it is
 * free; otherwise the next value above every used one is taken.
 */
function freeDoorInput(
  db: Database,
  wanted: number,
  exceptId: string | null,
): number {
  const taken = db
    .prepare("SELECT id FROM lockers WHERE door_input = ? AND id IS NOT ?")
    .get(wanted, exceptId) as { id: string } | undefined;
  if (!taken) return wanted;
  const row = db
    .prepare("SELECT MAX(door_input) AS top FROM lockers WHERE id IS NOT ?")
    .get(exceptId) as { top: number | null };
  return (row.top ?? -1) + 1;
}

/** A locker in use cannot be disabled; release it first. */
export function setLockerDisabled(
  db: Database,
  id: string,
  disabled: boolean,
  actor: string,
  now: Date,
): Result<{ id: string; status: LockerStatus }> {
  return transaction(db, () => {
    const locker = getLocker(db, id);
    if (!locker) return fail("not_found", "Loker tidak ditemukan");
    if (disabled && locker.status === "assigned") {
      return fail("conflict", "Loker sedang dipakai, lepas dulu");
    }
    if (!disabled && locker.status !== "disabled") {
      return ok({ id, status: locker.status });
    }
    const status: LockerStatus = disabled ? "disabled" : "available";
    db.prepare("UPDATE lockers SET status = ? WHERE id = ?").run(status, id);
    appendAudit(
      db,
      {
        actor,
        action: disabled ? "locker_disable" : "locker_enable",
        lockerId: id,
        result: "ok",
      },
      now,
    );
    return ok({ id, status });
  });
}

/**
 * Gives a fresh database ids A01..An (labels LOKER-01..) on slots (coils) and inputs 0..n-1, n capped at
 * MAX_LOCKERS. A database that already has lockers is left alone, even one
 * from before the cap that holds more.
 */
export function seedLockers(
  db: Database,
  count: number = MAX_LOCKERS,
  now: Date = new Date(),
): number {
  if (countLockers(db) > 0) return 0;
  const n = Math.max(0, Math.min(Math.trunc(count), MAX_LOCKERS));
  for (let i = 0; i < n; i++) {
    const id = `A${String(i + 1).padStart(2, "0")}`;
    createLocker(
      db,
      {
        id,
        label: `LOKER-${id.slice(1)}`,
        plcAddress: { coil: i, doorInput: i },
      },
      "system",
      now,
    );
  }
  return n;
}
