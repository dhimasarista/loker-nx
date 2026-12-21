import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { MAX_LOCKERS } from "@loker/contracts";
import { backupTo, transaction, type Database } from "./database.js";

export type TrimResult = {
  readonly removedLockers: number;
  readonly removedEvents: number;
  /** Ids over the cap that were kept because a rental or command uses them. */
  readonly keptInUse: readonly string[];
  readonly backupPath: string | null;
};

type Row = { id: string };

function databaseFile(db: Database): string | null {
  const rows = db.prepare("PRAGMA database_list").all() as {
    name: string;
    file: string;
  }[];
  const file = rows.find((r) => r.name === "main")?.file;
  return file ? file : null;
}

/** Local time stamp safe for a file name, e.g. 20261221-221530. */
function stamp(now: Date): string {
  return now
    .toISOString()
    .replace(/\.\d+Z$/, "")
    .replace(/[-:]/g, "")
    .replace("T", "-");
}

/**
 * Removes lockers on a slot the rig does not have (coil >= MAX_LOCKERS), left
 * over from before the cap. Runs after the migrations on every open and is a
 * no-op once nothing is over the cap. It is code rather than a numbered
 * migration because it writes a safety copy first, logs, and must look again
 * at a kept locker on every start: one with an active rental or a pending/sent
 * command is never deleted, only reported.
 */
export function trimLockersOverCap(
  db: Database,
  now: Date = new Date(),
): TrimResult {
  const over = db
    .prepare("SELECT id FROM lockers WHERE coil >= ? ORDER BY id")
    .all(MAX_LOCKERS) as Row[];
  if (over.length === 0) {
    return { removedLockers: 0, removedEvents: 0, keptInUse: [], backupPath: null };
  }

  const inUse = db.prepare(
    `SELECT 1 FROM assignments WHERE locker_id = ? AND status = 'active'
     UNION ALL
     SELECT 1 FROM commands WHERE locker_id = ? AND status IN ('pending', 'sent')`,
  );
  const keptInUse: string[] = [];
  const removable: string[] = [];
  for (const { id } of over) {
    (inUse.get(id, id) ? keptInUse : removable).push(id);
  }
  for (const id of keptInUse) {
    console.warn(
      `[loker] locker ${id} is over the cap of ${MAX_LOCKERS} but in use; kept. Release it, then restart to remove it.`,
    );
  }
  if (removable.length === 0) {
    return { removedLockers: 0, removedEvents: 0, keptInUse, backupPath: null };
  }

  const backupPath = writeSafetyCopy(db, now);
  const result = transaction(db, () => {
    let removedEvents = 0;
    for (const id of removable) {
      removedEvents += Number(
        db.prepare("DELETE FROM events WHERE locker_id = ?").run(id).changes,
      );
      // Finished rentals and old commands block the delete through their FK.
      db.prepare("DELETE FROM commands WHERE locker_id = ?").run(id);
      db.prepare(
        "DELETE FROM assignments WHERE locker_id = ? AND status <> 'active'",
      ).run(id);
      db.prepare("DELETE FROM lockers WHERE id = ?").run(id);
    }
    return removedEvents;
  });
  console.warn(
    `[loker] removed ${removable.length} locker(s) over the cap of ${MAX_LOCKERS} (${removable.join(", ")}) and ${result} event(s); safety copy: ${backupPath ?? "none (in-memory database)"}`,
  );
  return {
    removedLockers: removable.length,
    removedEvents: result,
    keptInUse,
    backupPath,
  };
}

function writeSafetyCopy(db: Database, now: Date): string | null {
  const file = databaseFile(db);
  if (!file) return null;
  const dir = join(dirname(file), "backups");
  mkdirSync(dir, { recursive: true });
  const target = join(dir, `before-trim-${stamp(now)}.db`);
  backupTo(db, target);
  return target;
}
