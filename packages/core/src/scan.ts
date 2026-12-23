import { randomInt, randomUUID } from "node:crypto";
import { getActiveAssignment } from "./assignments.js";
import { appendAudit } from "./audit.js";
import { normalizeBarcode, type RandomIndex } from "./barcode.js";
import type { CommandIntent } from "@loker/contracts";
import { enqueueUnlock } from "./commands.js";
import { transaction, type Database } from "./database.js";
import { DOOR_OPEN_MESSAGE, listDoorWarnings } from "./door-warning.js";
import { getPlcStatus } from "./plc-status.js";
import { RATE_LIMITS, hitRateLimit } from "./rate-limit.js";
import { fail, iso, ok, type Result } from "./result.js";
import { findUserByBarcode, userLabel } from "./users.js";

/** What the user picked on the HMI before scanning. */
export type ScanIntent = "store" | "retrieve";
export const SCAN_INTENTS: readonly ScanIntent[] = ["store", "retrieve"];

/**
 * assign: Simpan with no locker yet, a free locker was picked and opens.
 * reopen: Simpan again before the door closed (jammed, or a second try).
 * retrieve: Ambil, the locker opens so the items can come out.
 */
export type ScanAction = "assign" | "reopen" | "retrieve";

export type ScanOutcome = {
  readonly action: ScanAction;
  /** The user's full name; the HMI shows only the first word of it. */
  readonly userName: string;
  readonly lockerId: string;
  readonly lockerLabel: string;
};

export type ScanOptions = {
  /** Who runs the station (HMI device), for the audit row of a refused scan. */
  readonly stationActor?: string;
  /** Random pick among the free ones when no lockerId is given; tests pass a fixed one. */
  readonly randomIndex?: RandomIndex;
  /** Local callers (the kiosk, the LAN) are exempt from the per-barcode limit. */
  readonly skipRateLimit?: boolean;
};

export const SCAN_MESSAGES = {
  unknown: "Barcode tidak dikenal",
  tooMany: "Terlalu banyak percobaan, coba lagi sebentar lagi",
  full: "Semua loker sedang dipakai",
  taken: "Loker itu baru saja dipakai orang lain. Pilih loker lain.",
  offline: "Perangkat loker sedang offline, coba lagi sebentar lagi",
  nothingStored: "Kamu belum menyimpan barang. Pilih Simpan.",
  alreadyStored: (label: string) =>
    `Kamu sudah menyimpan barang di ${label}. Pilih Ambil.`,
} as const;

/**
 * `lockerId` is the locker the user chose on the HMI for Simpan; it is
 * checked again here, since someone else may have taken it meanwhile. Null
 * or undefined picks a free locker at random. Ignored for Ambil.
 *
 * One scan at the HMI, in one transaction (BEGIN IMMEDIATE), so two people
 * scanning at once never get the same locker.
 *
 * Simpan (store):
 * - no locker yet: take the locker the user chose (or, without a choice,
 *   one at random) among the free ones (status 'available' and door not
 *   open), assign it (phase 'depositing') and open it;
 * - depositing: open it again (the door may have jammed);
 * - stored or retrieving: refused, the user should pick Ambil.
 *
 * Ambil (retrieve):
 * - stored, retrieving, or depositing (changed their mind before closing
 *   the door): phase 'retrieving' and open it;
 * - no locker: refused, the user should pick Simpan.
 *
 * The door closing moves the phase on (see onDoorClosed). Nothing has a time
 * limit. While the PLC is not online (link down, no heartbeat from the
 * PLC, the loop not beating, or no status yet) the scan is refused and nothing
 * changes, so nobody is handed a locker that cannot open.
 */
export function scanBarcode(
  db: Database,
  code: string,
  intent: ScanIntent,
  lockerId: string | null | undefined,
  now: Date,
  options: ScanOptions = {},
): Result<ScanOutcome> {
  return transaction(db, () => {
    if (listDoorWarnings(db, now).length > 0) {
      return fail("door_open", DOOR_OPEN_MESSAGE);
    }
    // Per code, so one barcode cannot be hammered; the web also limits per IP.
    const key =
      normalizeBarcode(code) ?? code.trim().slice(0, 32).toUpperCase();
    if (!options.skipRateLimit) {
      const limit = hitRateLimit(
        db,
        `scan-code:${key}`,
        RATE_LIMITS.scanCode,
        now,
      );
      if (!limit.allowed) return fail("rate_limited", SCAN_MESSAGES.tooMany);
    }
    const user = findUserByBarcode(db, code);
    if (!user || user.disabledAt) {
      appendAudit(
        db,
        {
          actor: options.stationActor ?? "station",
          action: "scan_denied",
          result: "denied",
          detail: user ? `disabled ${userLabel(user)}` : "unknown barcode",
        },
        now,
      );
      return fail("not_found", SCAN_MESSAGES.unknown);
    }
    if (!getPlcStatus(db, now).online) {
      return fail("device_offline", SCAN_MESSAGES.offline);
    }
    const active = getActiveAssignment(db, user.id);
    if (intent === "store") {
      if (!active) return assignFreeLocker(db, user, lockerId, now, options);
      if (active.phase !== "depositing") {
        return fail(
          "conflict",
          SCAN_MESSAGES.alreadyStored(active.lockerLabel),
        );
      }
      return openAgain(db, user, active, "reopen", "scan_reopen", "store", now);
    }
    if (!active) return fail("not_found", SCAN_MESSAGES.nothingStored);
    if (active.phase !== "retrieving") {
      db.prepare(
        "UPDATE assignments SET phase = 'retrieving' WHERE id = ?",
      ).run(active.id);
    }
    return openAgain(
      db,
      user,
      active,
      "retrieve",
      "scan_retrieve",
      "take",
      now,
    );
  });
}

function openAgain(
  db: Database,
  user: { readonly id: string; readonly name: string },
  active: { readonly lockerId: string; readonly lockerLabel: string },
  action: ScanAction,
  auditAction: string,
  intent: CommandIntent,
  now: Date,
): Result<ScanOutcome> {
  enqueueUnlock(db, active.lockerId, user.id, now, intent);
  appendAudit(
    db,
    {
      actor: user.id,
      action: auditAction,
      lockerId: active.lockerId,
      result: "ok",
    },
    now,
  );
  return ok({
    action,
    userName: user.name,
    lockerId: active.lockerId,
    lockerLabel: active.lockerLabel,
  });
}

function assignFreeLocker(
  db: Database,
  user: { readonly id: string; readonly name: string },
  lockerId: string | null | undefined,
  now: Date,
  options: ScanOptions,
): Result<ScanOutcome> {
  const free = db
    .prepare(
      `SELECT l.id, l.label FROM lockers l
       WHERE l.status = 'available' AND l.door <> 'open'
         AND NOT EXISTS (
           SELECT 1 FROM assignments a
           WHERE a.locker_id = l.id AND a.status = 'active'
         )
       ORDER BY l.id`,
    )
    .all() as { id: string; label: string }[];
  if (lockerId) {
    const chosen = free.find((l) => l.id === lockerId);
    if (!chosen) {
      appendAudit(
        db,
        {
          actor: user.id,
          action: "scan_assign",
          lockerId: lockerId.slice(0, 32),
          result: "denied",
          detail: "chosen locker not free",
        },
        now,
      );
      return fail("conflict", SCAN_MESSAGES.taken);
    }
    return assign(db, user, chosen, now);
  }
  if (free.length === 0) {
    appendAudit(
      db,
      {
        actor: user.id,
        action: "scan_assign",
        result: "denied",
        detail: "no free locker",
      },
      now,
    );
    return fail("conflict", SCAN_MESSAGES.full);
  }
  const pick = options.randomIndex ?? randomInt;
  return assign(db, user, free[pick(free.length)]!, now);
}

function assign(
  db: Database,
  user: { readonly id: string; readonly name: string },
  locker: { readonly id: string; readonly label: string },
  now: Date,
): Result<ScanOutcome> {
  db.prepare(
    `INSERT INTO assignments (id, locker_id, user_id, starts_at, status, phase)
     VALUES (?, ?, ?, ?, 'active', 'depositing')`,
  ).run(randomUUID(), locker.id, user.id, iso(now));
  db.prepare("UPDATE lockers SET status = 'assigned' WHERE id = ?").run(
    locker.id,
  );
  enqueueUnlock(db, locker.id, user.id, now, "store");
  appendAudit(
    db,
    {
      actor: user.id,
      action: "scan_assign",
      lockerId: locker.id,
      result: "ok",
    },
    now,
  );
  return ok({
    action: "assign",
    userName: user.name,
    lockerId: locker.id,
    lockerLabel: locker.label,
  });
}
