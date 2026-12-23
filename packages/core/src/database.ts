import { DatabaseSync } from "node:sqlite";
import { backfillBarcodes } from "./barcode.js";
import { MIGRATIONS } from "./migrations.js";
import { trimLockersOverCap } from "./trim-lockers.js";

export type Database = DatabaseSync;

/** How long a writer waits for the other process's lock before failing. */
const BUSY_TIMEOUT_MS = 5000;

/**
 * Opens the SQLite file. The web process holds one connection, shared by
 * its routes and its PLC runtime.
 * WAL lets readers run while the PLC loop writes; busy_timeout absorbs the short
 * overlap when both write at once.
 */
export function openDatabase(path: string): Database {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  transaction(db, () => backfillBarcodes(db));
  trimLockersOverCap(db);
  return db;
}

/**
 * Foreign keys are off while migrating: rebuilding a table other tables point
 * at (DROP + RENAME) would otherwise cascade-delete their rows. Each step
 * checks the keys before it commits, so a bad rebuild rolls back.
 */
function migrate(db: Database): void {
  const row = db.prepare("PRAGMA user_version").get() as {
    user_version: number;
  };
  if (row.user_version >= MIGRATIONS.length) return;
  db.exec("PRAGMA foreign_keys = OFF");
  try {
    for (let v = row.user_version; v < MIGRATIONS.length; v++) {
      transaction(db, () => {
        db.exec(MIGRATIONS[v]!);
        const broken = db.prepare("PRAGMA foreign_key_check").all();
        if (broken.length > 0) {
          throw new Error(`migration ${v + 1} breaks a foreign key`);
        }
        db.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}

/**
 * BEGIN IMMEDIATE takes the write lock up front, so two scans racing for the same
 * free locker serialise instead of both reading "available".
 */
export function transaction<T>(db: Database, fn: () => T): T {
  // Nested call: join the outer transaction; its ROLLBACK covers us too.
  if (db.isTransaction) return fn();
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** Online copy for the nightly backup; safe while the web runs. */
export function backupTo(db: Database, targetPath: string): void {
  db.exec(`VACUUM INTO '${targetPath.replaceAll("'", "''")}'`);
}
