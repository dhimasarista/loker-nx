import { describe, expect, it } from "vitest";
import {
  appendAudit,
  appendEvent,
  assignLocker,
  extendOwnAssignment,
  countRegisteredUsers,
  lastPlcOfflineAt,
  listLockerActivity,
  listMonitorLockers,
  lockersInUseByHour,
  releaseLockerByAdmin,
  releaseOwnLocker,
  setLockerDisabled,
  setUserDisabled,
} from "./index.js";
import { addUser, at, DAY, freshDb, T0 } from "./test-helpers.js";

const HOUR = 60 * 60 * 1000;

describe("listMonitorLockers", () => {
  it("returns state, door and end time without any holder identity", () => {
    const db = freshDb(3);
    const user = addUser(db, "u@x.io");
    assignLocker(
      db,
      { userId: user.id, lockerId: "A02", days: 2, actor: user.id },
      T0,
    );
    setLockerDisabled(db, "A03", true, "admin", T0);

    const lockers = listMonitorLockers(db, T0);

    expect(lockers).toEqual([
      {
        id: "A01",
        label: "Loker A01",
        status: "available",
        door: "unknown",
        endsAt: null,
      },
      {
        id: "A02",
        label: "Loker A02",
        status: "assigned",
        door: "unknown",
        endsAt: at(2 * DAY).toISOString(),
      },
      {
        id: "A03",
        label: "Loker A03",
        status: "disabled",
        door: "unknown",
        endsAt: null,
      },
    ]);
    expect(JSON.stringify(lockers)).not.toContain("u@x.io");
  });

  it("frees lockers whose rental has passed before reporting", () => {
    const db = freshDb(1);
    const user = addUser(db, "u@x.io");
    assignLocker(
      db,
      { userId: user.id, lockerId: "A01", days: 1, actor: user.id },
      T0,
    );

    expect(listMonitorLockers(db, at(DAY + 1))[0]).toMatchObject({
      status: "available",
      endsAt: null,
    });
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
    assignLocker(
      db,
      { userId: user.id, lockerId: "A01", days: 1, actor: user.id },
      at(0),
    );
    extendOwnAssignment(db, user.id, 1, at(HOUR));
    appendAudit(
      db,
      {
        actor: "gateway",
        action: "unlock_done",
        lockerId: "A01",
        result: "ok",
      },
      at(2 * HOUR),
    );
    releaseOwnLocker(db, user.id, at(3 * HOUR));
    assignLocker(
      db,
      { userId: user.id, lockerId: "A02", days: 1, actor: admin.id },
      at(4 * HOUR),
    );
    releaseLockerByAdmin(db, "A02", admin.id, at(5 * HOUR));
    assignLocker(
      db,
      { userId: user.id, lockerId: "A03", days: 1, actor: user.id },
      at(6 * HOUR),
    );
    listMonitorLockers(db, at(6 * HOUR + DAY));

    const activity = listLockerActivity(db, 20);

    expect(activity.map((a) => [a.lockerId, a.kind])).toEqual([
      ["A03", "expired"],
      ["A03", "taken"],
      ["A02", "released"],
      ["A02", "taken"],
      ["A01", "released"],
      ["A01", "opened"],
      ["A01", "extended"],
      ["A01", "taken"],
    ]);
    expect(activity[0]).toMatchObject({ lockerLabel: "Loker A03" });
    expect(activity[0]!.createdAt).toBe(at(6 * HOUR + DAY).toISOString());
    expect(JSON.stringify(activity)).not.toMatch(/u@x\.io|a@x\.io/);
  });

  it("skips denied attempts, unrelated actions and honours the limit", () => {
    const db = freshDb(2);
    const user = addUser(db, "u@x.io");
    const other = addUser(db, "o@x.io");
    assignLocker(
      db,
      { userId: user.id, lockerId: "A01", days: 1, actor: user.id },
      T0,
    );
    assignLocker(
      db,
      { userId: other.id, lockerId: "A01", days: 1, actor: other.id },
      T0,
    );
    appendAudit(db, { actor: user.id, action: "login", result: "ok" }, T0);
    assignLocker(
      db,
      { userId: other.id, lockerId: "A02", days: 1, actor: other.id },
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
        action: "assignment_expired",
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
    assignLocker(
      db,
      { userId: u1.id, lockerId: "A01", days: 1, actor: u1.id },
      at(2 * HOUR),
    );
    releaseOwnLocker(db, u1.id, at(5 * HOUR));
    // In use from hour 4 until now and beyond.
    assignLocker(
      db,
      { userId: u2.id, lockerId: "A02", days: 1, actor: u2.id },
      at(4 * HOUR),
    );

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

  it("counts an expired rental only up to its end", () => {
    const db = freshDb(1);
    const user = addUser(db, "u@x.io");
    assignLocker(
      db,
      { userId: user.id, lockerId: "A01", days: 1, actor: user.id },
      at(-DAY + 2 * HOUR),
    );
    const now = at(5 * HOUR);
    listMonitorLockers(db, now);

    const series = lockersInUseByHour(db, now, 6);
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
