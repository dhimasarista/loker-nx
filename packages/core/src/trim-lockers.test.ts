import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_LOCKERS } from "@loker/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openDatabase, type Database } from "./database.js";
import { trimLockersOverCap } from "./trim-lockers.js";
import { addUser, holdLocker, T0 } from "./test-helpers.js";

const dirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function lockerId(i: number): string {
  return `A${String(i + 1).padStart(2, "0")}`;
}

/** A file database that still holds `count` lockers, as before the cap. */
function legacyFile(count: number): string {
  const dir = mkdtempSync(join(tmpdir(), "loker-trim-"));
  dirs.push(dir);
  const file = join(dir, "loker.db");
  const db = openDatabase(file);
  for (let i = 0; i < count; i++) {
    db.prepare(
      `INSERT INTO lockers (id, label, coil, door_input, status)
       VALUES (?, ?, ?, ?, 'available')`,
    ).run(lockerId(i), `LOKER-${String(i + 1).padStart(2, "0")}`, i, i);
    db.prepare(
      "INSERT INTO events (locker_id, kind, created_at) VALUES (?, 'door_open', ?)",
    ).run(lockerId(i), T0.toISOString());
  }
  db.close();
  return file;
}

function ids(db: Database): string[] {
  return (db.prepare("SELECT id FROM lockers ORDER BY id").all() as { id: string }[]).map(
    (r) => r.id,
  );
}

function backups(file: string): string[] {
  const dir = join(file, "..", "backups");
  return existsSync(dir) ? readdirSync(dir) : [];
}

describe("trimLockersOverCap", () => {
  it("does nothing on a fresh database", () => {
    const db = openDatabase(":memory:");
    expect(trimLockersOverCap(db)).toEqual({
      removedLockers: 0,
      removedEvents: 0,
      keptInUse: [],
      backupPath: null,
    });
    db.close();
  });

  it("removes unused lockers over the cap, with their events, after a safety copy", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const file = legacyFile(12);
    const db = openDatabase(file);
    expect(ids(db)).toEqual(Array.from({ length: MAX_LOCKERS }, (_, i) => lockerId(i)));
    expect(
      db.prepare("SELECT count(*) AS n FROM events WHERE locker_id = 'A07'").get(),
    ).toEqual(expect.objectContaining({ n: 0 }));
    expect(
      db.prepare("SELECT count(*) AS n FROM events WHERE locker_id = 'A01'").get(),
    ).toEqual(expect.objectContaining({ n: 1 }));
    db.close();

    const [name] = backups(file);
    expect(backups(file)).toHaveLength(1);
    expect(name).toMatch(/^before-trim-\d{8}-\d{6}\.db$/);
    const copy = new DatabaseSync(join(file, "..", "backups", name!), {
      readOnly: true,
    });
    expect(copy.prepare("SELECT count(*) AS n FROM lockers").get()).toEqual(
      expect.objectContaining({ n: 12 }),
    );
    copy.close();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(`removed ${12 - MAX_LOCKERS} locker(s)`),
    );
  });

  it("removes finished rentals and old commands of the removed lockers", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const file = legacyFile(12);
    const raw = new DatabaseSync(file);
    raw.exec("PRAGMA foreign_keys = ON");
    raw.prepare(
      `INSERT INTO users (id, email, name, password_hash, role, created_at)
       VALUES ('u1', 'u1@example.test', 'u1', 'x', 'user', ?)`,
    ).run(T0.toISOString());
    raw.prepare(
      `INSERT INTO assignments (id, locker_id, user_id, starts_at, status, released_at)
       VALUES ('old', 'A12', 'u1', ?, 'released', ?)`,
    ).run(T0.toISOString(), T0.toISOString());
    raw.prepare(
      `INSERT INTO commands (id, type, locker_id, requested_by, status, created_at, expires_at, updated_at)
       VALUES ('c1', 'unlock', 'A12', 'u1', 'done', ?, ?, ?)`,
    ).run(T0.toISOString(), T0.toISOString(), T0.toISOString());
    raw.close();
    const db = openDatabase(file);
    expect(ids(db)).toHaveLength(MAX_LOCKERS);
    expect(db.prepare("SELECT count(*) AS n FROM assignments").get()).toEqual(
      expect.objectContaining({ n: 0 }),
    );
    db.close();
  });

  it("keeps a locker over the cap that has an active rental, and warns", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const file = legacyFile(8);
    const raw = openDatabase(file);
    raw.close();
    const db = new DatabaseSync(file);
    db.exec("PRAGMA foreign_keys = ON");
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, role, created_at)
       VALUES ('u1', 'u1@example.test', 'u1', 'x', 'user', ?)`,
    ).run(T0.toISOString());
    db.close();
    const open = openDatabase(file);
    // openDatabase already trimmed A07 and A08; put one back in use.
    open.prepare(
      `INSERT INTO lockers (id, label, coil, door_input, status)
       VALUES ('A08', 'LOKER-08', 7, 7, 'available')`,
    ).run();
    holdLocker(open, "u1", "A08");
    const result = trimLockersOverCap(open);
    expect(result.keptInUse).toEqual(["A08"]);
    expect(result.removedLockers).toBe(0);
    expect(ids(open)).toContain("A08");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("A08"));
    open.close();
  });

  it("keeps a locker over the cap that has a pending command", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const db = openDatabase(":memory:");
    const user = addUser(db, "p@example.test");
    db.prepare(
      `INSERT INTO lockers (id, label, coil, door_input, status)
       VALUES ('A09', 'LOKER-09', 8, 8, 'available')`,
    ).run();
    db.prepare(
      `INSERT INTO commands (id, type, locker_id, requested_by, status, created_at, expires_at, updated_at)
       VALUES ('c1', 'unlock', 'A09', ?, 'pending', ?, ?, ?)`,
    ).run(user.id, T0.toISOString(), T0.toISOString(), T0.toISOString());
    expect(trimLockersOverCap(db).keptInUse).toEqual(["A09"]);
    expect(ids(db)).toEqual(["A09"]);
    db.close();
  });

  it("is idempotent: a second open removes nothing and writes no second copy", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const file = legacyFile(12);
    openDatabase(file).close();
    const db = openDatabase(file);
    expect(trimLockersOverCap(db).removedLockers).toBe(0);
    expect(ids(db)).toHaveLength(MAX_LOCKERS);
    db.close();
    expect(backups(file)).toHaveLength(1);
  });
});
