import { describe, expect, it } from "vitest";
import {
  appendAudit,
  appendEvent,
  countRegisteredUsers,
  lastPlcOfflineAt,
  listLockerActivity,
  listHmiLockers,
  listMonitorLockers,
  lockersInUseByHour,
  releaseLockerByAdmin,
  setLockerDisabled,
  setUserDisabled,
} from "./index.js";
import { addUser, at, DAY, freshDb, holdLocker, T0 } from "./test-helpers.js";

const HOUR = 60 * 60 * 1000;

describe("listMonitorLockers", () => {
  it("returns state and door without any holder identity", () => {
    const db = freshDb(3);
    const user = addUser(db, "u@x.io");
    holdLocker(db, user.id, "A02");
    setLockerDisabled(db, "A03", true, "admin", T0);

    const lockers = listMonitorLockers(db);

    expect(lockers).toEqual([
      { id: "A01", label: "Loker A01", status: "available", door: "unknown" },
      { id: "A02", label: "Loker A02", status: "assigned", door: "unknown" },
      { id: "A03", label: "Loker A03", status: "disabled", door: "unknown" },
    ]);
    expect(JSON.stringify(lockers)).not.toContain("u@x.io");
  });
});

describe("listHmiLockers", () => {
  it("says only whether each locker can be chosen, at most six, by id", () => {
    const db = freshDb(0);
    for (let i = 7; i >= 0; i--) {
      db.prepare(
        "INSERT INTO lockers (id, label, coil, door_input, status) VALUES (?, ?, ?, ?, 'available')",
      ).run(`A0${i}`, `Loker A0${i}`, i, i);
    }
    const user = addUser(db, "u@x.io");
    holdLocker(db, user.id, "A01");
    setLockerDisabled(db, "A02", true, "admin", T0);
    db.prepare("UPDATE lockers SET door = 'open' WHERE id = 'A03'").run();
    db.prepare("UPDATE lockers SET door = 'closed' WHERE id = 'A04'").run();

    const cells = listHmiLockers(db);

    expect(cells).toEqual([
      { id: "A00", label: "Loker A00", state: "available" },
      { id: "A01", label: "Loker A01", state: "used" },
      { id: "A02", label: "Loker A02", state: "disabled" },
      { id: "A03", label: "Loker A03", state: "used" },
      { id: "A04", label: "Loker A04", state: "available" },
      { id: "A05", label: "Loker A05", state: "available" },
    ]);
    expect(JSON.stringify(cells)).not.toContain("u@x.io");
  });
});

describe("countRegisteredUsers", () => {
  it("counts accounts that can sign in, admins included", () => {
    const db = freshDb(1);
    const admin = addUser(db, "a@x.io", "admin");
    addUser(db, "u1@x.io");
    const gone = addUser(db, "u2@x.io");
    expect(countRegisteredUsers(db)).toBe(3);

    setUserDisabled(db, admin, gone.id, true, T0);
    expect(countRegisteredUsers(db)).toBe(2);
  });
});

describe("listLockerActivity", () => {
  it("maps successful locker actions to kinds, newest first, without actors", () => {
    const db = freshDb(3);
    const admin = addUser(db, "a@x.io", "admin");
    const user = addUser(db, "u@x.io");
    const log = (action: string, lockerId: string, hour: number) =>
      appendAudit(
        db,
        { actor: user.id, action, lockerId, result: "ok" },
        at(hour * HOUR),
      );
    log("scan_assign", "A01", 0);
    log("unlock_done", "A01", 1);
    log("door_stored", "A01", 2);
    log("door_released", "A01", 3);
    holdLocker(db, user.id, "A02");
    releaseLockerByAdmin(db, "A02", admin.id, at(4 * HOUR));

    const activity = listLockerActivity(db, 20);

    expect(activity.map((a) => [a.lockerId, a.kind])).toEqual([
      ["A02", "released"],
      ["A01", "released"],
      ["A01", "stored"],
      ["A01", "opened"],
      ["A01", "taken"],
    ]);
    expect(activity[0]).toMatchObject({ lockerLabel: "Loker A02" });
    expect(activity[0]!.createdAt).toBe(at(4 * HOUR).toISOString());
    expect(JSON.stringify(activity)).not.toMatch(/u@x\.io|a@x\.io/);
  });

  it("skips denied attempts, unrelated actions and honours the limit", () => {
    const db = freshDb(2);
    const user = addUser(db, "u@x.io");
    appendAudit(
      db,
      { actor: user.id, action: "scan_assign", lockerId: "A01", result: "ok" },
      T0,
    );
    appendAudit(
      db,
      {
        actor: user.id,
        action: "scan_assign",
        lockerId: "A02",
        result: "denied",
      },
      T0,
    );
    appendAudit(db, { actor: user.id, action: "login", result: "ok" }, T0);
    appendAudit(
      db,
      { actor: user.id, action: "scan_assign", lockerId: "A02", result: "ok" },
      T0,
    );

    expect(listLockerActivity(db, 10).map((a) => a.lockerId)).toEqual([
      "A02",
      "A01",
    ]);
    expect(listLockerActivity(db, 1)).toHaveLength(1);
  });

  it("falls back to the locker id when the locker row is gone", () => {
    const db = freshDb(1);
    appendAudit(
      db,
      {
        actor: "system",
        action: "admin_release",
        lockerId: "Z99",
        result: "ok",
      },
      T0,
    );
    expect(listLockerActivity(db, 5)[0]).toMatchObject({
      lockerId: "Z99",
      lockerLabel: "Z99",
    });
  });
});

describe("lockersInUseByHour", () => {
  it("counts lockers in use during each of the last hours", () => {
    const db = freshDb(3);
    const u1 = addUser(db, "u1@x.io");
    const u2 = addUser(db, "u2@x.io");
    const now = at(10 * HOUR + 30 * 60 * 1000);
    // In use from hour 2 to hour 5.
    holdLocker(db, u1.id, "A01", "stored", at(2 * HOUR));
    releaseLockerByAdmin(db, "A01", "admin", at(5 * HOUR));
    // In use from hour 4 until now and beyond.
    holdLocker(db, u2.id, "A02", "stored", at(4 * HOUR));

    const series = lockersInUseByHour(db, now, 12);

    expect(series).toHaveLength(12);
    // Last bucket is the current hour, 10:00 to 11:00 after T0.
    expect(series[11]!.hourStart).toBe(at(10 * HOUR).toISOString());
    expect(series[0]!.hourStart).toBe(at(-1 * HOUR).toISOString());
    const byOffset = (h: number) =>
      series.find((s) => s.hourStart === at(h * HOUR).toISOString())!.count;
    expect(byOffset(1)).toBe(0);
    expect(byOffset(2)).toBe(1);
    expect(byOffset(4)).toBe(2);
    expect(byOffset(5)).toBe(1);
    expect(byOffset(10)).toBe(1);
  });

  it("counts a history row from the booking flow only up to its end", () => {
    const db = freshDb(1);
    const user = addUser(db, "u@x.io");
    db.prepare(
      `INSERT INTO assignments (id, locker_id, user_id, starts_at, status, released_at)
       VALUES ('old', 'A01', ?, ?, 'expired', ?)`,
    ).run(user.id, at(-DAY).toISOString(), at(2 * HOUR).toISOString());
    const series = lockersInUseByHour(db, at(5 * HOUR), 6);
    expect(series.map((s) => s.count)).toEqual([1, 1, 0, 0, 0, 0]);
  });

  it("rejects a bad window", () => {
    const db = freshDb(1);
    expect(() => lockersInUseByHour(db, T0, 0)).toThrow(RangeError);
    expect(() => lockersInUseByHour(db, T0, 1000)).toThrow(RangeError);
  });
});

describe("lastPlcOfflineAt", () => {
  it("returns the newest plc_offline event time or null", () => {
    const db = freshDb(1);
    expect(lastPlcOfflineAt(db)).toBeNull();
    appendEvent(db, { lockerId: null, kind: "plc_offline" }, at(HOUR));
    appendEvent(db, { lockerId: "A01", kind: "door_open" }, at(2 * HOUR));
    appendEvent(db, { lockerId: null, kind: "plc_offline" }, at(3 * HOUR));
    expect(lastPlcOfflineAt(db)).toBe(at(3 * HOUR).toISOString());
  });
});
