import { DatabaseSync } from "node:sqlite";
import { MIGRATIONS } from "./migrations.js";

export type Database = DatabaseSync;

/** How long a writer waits for the other process's lock before failing. */
const BUSY_TIMEOUT_MS = 5000;

/**
 * Opens the shared SQLite file. Web and gateway each hold one connection.
 * WAL lets the gateway poll while web writes; busy_timeout absorbs the short
 * overlap when both write at once.
 */
export function openDatabase(path: string): Database {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  if (path !== ":memory:") db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  return db;
}

function migrate(db: Database): void {
  const row = db.prepare("PRAGMA user_version").get() as {
    user_version: number;
  };
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

/**
 * BEGIN IMMEDIATE takes the write lock up front, so two bookings for the same
 * locker serialise instead of both reading "available".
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

/** Online copy for the nightly backup; safe while web and gateway run. */
export function backupTo(db: Database, targetPath: string): void {
  db.exec(`VACUUM INTO '${targetPath.replaceAll("'", "''")}'`);
}
