import { mkdtempSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "./database.js";
import { MIGRATIONS } from "./migrations.js";
import { getActiveAssignment } from "./assignments.js";
import { normalizeBarcode } from "./barcode.js";
import { applyDoorStates, getPlcLinkInfo, getPlcStatus } from "./plc-status.js";
import { DAY, T0, at } from "./test-helpers.js";
import { findUserByBarcode } from "./users.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

/** A database file as the previous release left it, status row included. */
function previousRelease(): string {
  const dir = mkdtempSync(join(tmpdir(), "loker-migrate-"));
  dirs.push(dir);
  const file = join(dir, "loker.db");
  const db = new DatabaseSync(file);
  // Everything before the gateway_status rename, which is what the previous release shipped.
  const before = MIGRATIONS.findIndex((sql) =>
    sql.includes("RENAME TO plc_status"),
  );
  for (const sql of MIGRATIONS.slice(0, before)) db.exec(sql);
  db.exec(`PRAGMA user_version = ${before}`);
  db.prepare(
    "INSERT INTO gateway_status (id, seen_at, plc_online, info) VALUES (1, ?, 1, ?)",
  ).run(T0.toISOString(), JSON.stringify({ driver: "simulated" }));
  db.prepare(
    "INSERT INTO alert_state (key, down_since, alerted_at) VALUES ('gateway', ?, NULL)",
  ).run(T0.toISOString());
  db.close();
  return file;
}

describe("plc_status migration", () => {
  it("renames the status table and keeps its row", () => {
    const db = openDatabase(previousRelease());
    expect(getPlcStatus(db, at(1))).toEqual({
      online: true,
      loopRunning: true,
      seenAt: T0.toISOString(),
    });
    expect(getPlcLinkInfo(db)).toEqual({ driver: "simulated" });
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((r) => (r as { name: string }).name);
    expect(tables).toContain("plc_status");
    expect(tables).not.toContain("gateway_status");
    expect(db.prepare("SELECT count(*) AS n FROM alert_state").get()).toEqual(
      expect.objectContaining({ n: 0 }),
    );
    db.close();
  });

  it("runs once: reopening an upgraded file changes nothing", () => {
    const file = previousRelease();
    openDatabase(file).close();
    const db = openDatabase(file);
    const version = db.prepare("PRAGMA user_version").get() as {
      user_version: number;
    };
    expect(version.user_version).toBe(MIGRATIONS.length);
    expect(getPlcLinkInfo(db)).toEqual({ driver: "simulated" });
    db.close();
  });
});

/** A database as the booking-flow release left it: one running, one ended rental. */
function bookingRelease(): string {
  const dir = mkdtempSync(join(tmpdir(), "loker-migrate-"));
  dirs.push(dir);
  const file = join(dir, "loker.db");
  const db = new DatabaseSync(file);
  const before = MIGRATIONS.findIndex((sql) =>
    sql.includes("ADD COLUMN barcode"),
  );
  for (const sql of MIGRATIONS.slice(0, before)) db.exec(sql);
  db.exec(`PRAGMA user_version = ${before}`);
  const user = db.prepare(
    `INSERT INTO users (id, email, name, password_hash, role, created_at)
     VALUES (?, ?, ?, 'x', 'user', ?)`,
  );
  user.run("u1", "budi@x.io", "Budi", T0.toISOString());
  user.run("u2", "sari@x.io", "Sari", T0.toISOString());
  const locker = db.prepare(
    "INSERT INTO lockers (id, label, coil, door_input, status) VALUES (?, ?, ?, ?, ?)",
  );
  locker.run("A01", "Loker A01", 0, 0, "assigned");
  locker.run("A02", "Loker A02", 1, 1, "available");
  const rental = db.prepare(
    `INSERT INTO assignments (id, locker_id, user_id, starts_at, ends_at, status, reminded_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL)`,
  );
  rental.run(
    "r1",
    "A01",
    "u1",
    T0.toISOString(),
    at(DAY).toISOString(),
    "active",
  );
  rental.run(
    "r2",
    "A02",
    "u2",
    at(-DAY).toISOString(),
    at(-1000).toISOString(),
    "released",
  );
  db.close();
  return file;
}

describe("barcode flow migration", () => {
  it("keeps every rental, turns the running one into 'stored' and backfills barcodes", () => {
    const db = openDatabase(bookingRelease());
    const rows = db
      .prepare(
        "SELECT id, status, phase, starts_at, released_at FROM assignments ORDER BY id",
      )
      .all();
    expect(rows).toEqual([
      {
        id: "r1",
        status: "active",
        phase: "stored",
        starts_at: T0.toISOString(),
        released_at: null,
      },
      {
        id: "r2",
        status: "released",
        phase: null,
        starts_at: at(-DAY).toISOString(),
        released_at: at(-1000).toISOString(),
      },
    ]);
    const columns = db
      .prepare("PRAGMA table_info(assignments)")
      .all()
      .map((c) => (c as { name: string }).name);
    expect(columns).not.toContain("ends_at");
    expect(columns).not.toContain("reminded_at");
    expect(getActiveAssignment(db, "u1")).toMatchObject({
      lockerId: "A01",
      phase: "stored",
    });
    const codes = (
      db.prepare("SELECT barcode FROM users ORDER BY id").all() as {
        barcode: string;
      }[]
    ).map((r) => r.barcode);
    expect(codes.every((c) => normalizeBarcode(c) === c)).toBe(true);
    expect(new Set(codes).size).toBe(2);
    expect(findUserByBarcode(db, codes[0]!)?.email).toBe("budi@x.io");
    db.close();
  });

  it("still enforces one active rental per locker and per user", () => {
    const db = openDatabase(bookingRelease());
    const insert = db.prepare(
      `INSERT INTO assignments (id, locker_id, user_id, starts_at, status, phase)
       VALUES (?, ?, ?, ?, 'active', 'depositing')`,
    );
    expect(() => insert.run("x1", "A01", "u2", T0.toISOString())).toThrow(
      /UNIQUE/,
    );
    expect(() => insert.run("x2", "A02", "u1", T0.toISOString())).toThrow(
      /UNIQUE/,
    );
    expect(() =>
      db
        .prepare(
          `INSERT INTO assignments (id, locker_id, user_id, starts_at, status)
           VALUES ('x3', 'A02', 'u2', ?, 'active')`,
        )
        .run(T0.toISOString()),
    ).toThrow(/CHECK/);
    db.close();
  });
});

describe("locker label migration", () => {
  function beforeLabels(): string {
    const dir = mkdtempSync(join(tmpdir(), "loker-migrate-"));
    dirs.push(dir);
    const file = join(dir, "loker.db");
    const db = new DatabaseSync(file);
    const before = MIGRATIONS.findIndex((sql) => sql.includes("'LOKER-'"));
    for (const sql of MIGRATIONS.slice(0, before)) db.exec(sql);
    db.exec(`PRAGMA user_version = ${before}`);
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, role, created_at, barcode)
       VALUES ('u1', 'budi@x.io', 'Budi', 'x', 'user', ?, 'LKBUDI000001')`,
    ).run(T0.toISOString());
    const locker = db.prepare(
      "INSERT INTO lockers (id, label, coil, door_input, status) VALUES (?, ?, ?, ?, ?)",
    );
    locker.run("A01", "Loker A01", 0, 0, "assigned");
    locker.run("A02", "A02", 1, 1, "available");
    locker.run("A03", "Ruang Tamu", 2, 2, "available");
    locker.run("A12", "Loker A12", 4, 4, "disabled");
    locker.run("B01", "Loker B01", 3, 3, "available");
    db.prepare(
      `INSERT INTO assignments (id, locker_id, user_id, starts_at, status, phase)
       VALUES ('r1', 'A01', 'u1', ?, 'active', 'stored')`,
    ).run(T0.toISOString());
    db.close();
    return file;
  }

  it("renames default labels only and keeps ids, slots and assignments", () => {
    const file = beforeLabels();
    const db = openDatabase(file);
    expect(
      db
        .prepare("SELECT id, label, coil, status FROM lockers ORDER BY id")
        .all(),
    ).toEqual([
      { id: "A01", label: "LOKER-01", coil: 0, status: "assigned" },
      { id: "A02", label: "LOKER-02", coil: 1, status: "available" },
      { id: "A03", label: "Ruang Tamu", coil: 2, status: "available" },
      { id: "A12", label: "LOKER-12", coil: 4, status: "disabled" },
      { id: "B01", label: "Loker B01", coil: 3, status: "available" },
    ]);
    expect(
      db.prepare("SELECT locker_id, status FROM assignments").all(),
    ).toEqual([{ locker_id: "A01", status: "active" }]);
    db.close();
  });

  it("is idempotent: reopening changes nothing", () => {
    const file = beforeLabels();
    openDatabase(file).close();
    const db = openDatabase(file);
    expect(db.prepare("SELECT label FROM lockers ORDER BY id").all()).toEqual([
      { label: "LOKER-01" },
      { label: "LOKER-02" },
      { label: "Ruang Tamu" },
      { label: "LOKER-12" },
      { label: "Loker B01" },
    ]);
    db.close();
  });
});

describe("command intent migration", () => {
  it("keeps existing commands working as 'open' and accepts new intents", () => {
    const dir = mkdtempSync(join(tmpdir(), "loker-migrate-"));
    dirs.push(dir);
    const file = join(dir, "loker.db");
    const old = new DatabaseSync(file);
    const before = MIGRATIONS.findIndex((sql) =>
      sql.includes("ADD COLUMN intent"),
    );
    expect(before).toBeGreaterThan(0);
    for (const sql of MIGRATIONS.slice(0, before)) old.exec(sql);
    old.exec(`PRAGMA user_version = ${before}`);
    old
      .prepare(
        `INSERT INTO lockers (id, label, coil, door_input, status) VALUES ('A01', 'L', 0, 0, 'available')`,
      )
      .run();
    old
      .prepare(
        `INSERT INTO commands (id, type, locker_id, requested_by, status, created_at, expires_at, updated_at)
       VALUES ('c1', 'unlock', 'A01', 'u', 'done', 't', 't', 't')`,
      )
      .run();
    old.close();

    openDatabase(file).close();
    const db = openDatabase(file);
    expect(
      db.prepare("SELECT intent FROM commands WHERE id = 'c1'").get(),
    ).toEqual({ intent: "open" });
    expect(() =>
      db
        .prepare(
          `INSERT INTO commands (id, type, locker_id, requested_by, status, intent, created_at, expires_at, updated_at)
           VALUES ('c2', 'unlock', 'A01', 'u', 'pending', 'bogus', 't', 't', 't')`,
        )
        .run(),
    ).toThrow();
    const version = db.prepare("PRAGMA user_version").get() as {
      user_version: number;
    };
    expect(version.user_version).toBe(MIGRATIONS.length);
    db.close();
  });
});

describe("door polarity migration", () => {
  it("flips the stored door and last_door once so the corrected reading writes no event", () => {
    const dir = mkdtempSync(join(tmpdir(), "loker-migrate-"));
    dirs.push(dir);
    const file = join(dir, "loker.db");
    const old = new DatabaseSync(file);
    const before = MIGRATIONS.findIndex((sql) =>
      sql.includes("door = CASE door WHEN"),
    );
    expect(before).toBeGreaterThan(0);
    for (const sql of MIGRATIONS.slice(0, before)) old.exec(sql);
    old.exec(`PRAGMA user_version = ${before}`);
    const insert = old.prepare(
      `INSERT INTO lockers (id, label, coil, door_input, status, door, last_door) VALUES (?, 'L', ?, ?, 'available', ?, ?)`,
    );
    // The old app read "all closed" physically as bit 1 = open.
    insert.run("A01", 0, 0, "open", "open");
    insert.run("A02", 1, 1, "unknown", "closed");
    insert.run("A03", 2, 2, "unknown", null);
    old.close();

    const db = openDatabase(file);
    expect(
      db.prepare("SELECT id, door, last_door FROM lockers ORDER BY id").all(),
    ).toEqual([
      { id: "A01", door: "closed", last_door: "closed" },
      { id: "A02", door: "unknown", last_door: "open" },
      { id: "A03", door: "unknown", last_door: null },
    ]);
    expect(
      applyDoorStates(db, [{ lockerId: "A01", door: "closed" }], new Date()),
    ).toBe(0);
    db.close();
  });
});

/** A database as the release before NIM login left it: accounts with their data. */
function beforeNim(): string {
  const dir = mkdtempSync(join(tmpdir(), "loker-migrate-"));
  dirs.push(dir);
  const file = join(dir, "loker.db");
  const db = new DatabaseSync(file);
  const before = MIGRATIONS.findIndex((sql) => sql.includes("users_next"));
  for (const sql of MIGRATIONS.slice(0, before)) db.exec(sql);
  db.exec(`PRAGMA user_version = ${before}`);
  const user = db.prepare(
    `INSERT INTO users (id, email, name, password_hash, role, created_at, barcode, must_change_password)
     VALUES (?, ?, ?, 'hash', ?, ?, ?, ?)`,
  );
  user.run("u1", "budi@x.io", "Budi", "user", T0.toISOString(), "BC1", 1);
  user.run("u2", "sari@x.io", "Sari", "admin", T0.toISOString(), "BC2", 0);
  db.prepare(
    "INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES ('s1', 'u1', ?, ?)",
  ).run(T0.toISOString(), at(DAY).toISOString());
  db.prepare(
    "INSERT INTO password_resets (token_hash, user_id, created_at, expires_at) VALUES ('t1', 'u1', ?, ?)",
  ).run(T0.toISOString(), at(DAY).toISOString());
  db.prepare(
    "INSERT INTO lockers (id, label, coil, door_input, status) VALUES ('A01', 'LOKER-01', 0, 0, 'assigned')",
  ).run();
  db.prepare(
    `INSERT INTO assignments (id, locker_id, user_id, starts_at, status, phase)
     VALUES ('r1', 'A01', 'u1', ?, 'active', 'stored')`,
  ).run(T0.toISOString());
  db.close();
  return file;
}

describe("NIM login migration", () => {
  const count = (db: ReturnType<typeof openDatabase>, table: string) =>
    (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

  it("keeps every account and everything that points at it", () => {
    const db = openDatabase(beforeNim());
    const rows = db
      .prepare(
        "SELECT id, email, nim, name, password_hash, role, barcode, must_change_password FROM users ORDER BY id",
      )
      .all();
    expect(rows).toEqual([
      {
        id: "u1",
        email: "budi@x.io",
        nim: null,
        name: "Budi",
        password_hash: "hash",
        role: "user",
        barcode: "BC1",
        must_change_password: 1,
      },
      {
        id: "u2",
        email: "sari@x.io",
        nim: null,
        name: "Sari",
        password_hash: "hash",
        role: "admin",
        barcode: "BC2",
        must_change_password: 0,
      },
    ]);
    expect(count(db, "sessions")).toBe(1);
    expect(count(db, "password_resets")).toBe(1);
    expect(count(db, "assignments")).toBe(1);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    db.close();
  });

  it("leaves foreign keys on and the old rules in force", () => {
    const db = openDatabase(beforeNim());
    expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({
      foreign_keys: 1,
    });
    const insertUser = db.prepare(
      `INSERT INTO users (id, email, nim, name, password_hash, role, created_at)
       VALUES (?, ?, ?, 'N', 'h', 'user', ?)`,
    );
    const t = T0.toISOString();
    expect(() => insertUser.run("x1", "budi@x.io", null, t)).toThrow(/UNIQUE/);
    expect(() =>
      db
        .prepare(
          "INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES ('s9', 'nobody', ?, ?)",
        )
        .run(t, t),
    ).toThrow(/FOREIGN KEY/);
    db.prepare("DELETE FROM users WHERE id = 'u1'").run();
    expect(count(db, "sessions")).toBe(0);
    expect(count(db, "assignments")).toBe(0);
    db.close();
  });

  it("allows a NIM-only account, many NULLs, and no duplicate NIM", () => {
    const db = openDatabase(beforeNim());
    const insertUser = db.prepare(
      `INSERT INTO users (id, email, nim, name, password_hash, role, created_at)
       VALUES (?, ?, ?, 'N', 'h', 'user', ?)`,
    );
    const t = T0.toISOString();
    insertUser.run("n1", null, "2021001", t);
    insertUser.run("n2", null, "2021002", t);
    expect(() => insertUser.run("n3", null, "2021001", t)).toThrow(/UNIQUE/);
    expect(() => insertUser.run("n4", null, null, t)).toThrow(/CHECK/);
    db.close();
  });

  it("runs once: reopening changes nothing", () => {
    const file = beforeNim();
    openDatabase(file).close();
    const db = openDatabase(file);
    expect(count(db, "users")).toBe(2);
    expect(count(db, "sessions")).toBe(1);
    db.close();
  });
});
