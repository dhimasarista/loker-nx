import { describe, expect, it } from "vitest";
import {
  assignLocker,
  createLocker,
  getActiveAssignment,
  listLockers,
  listPublicLockers,
  releaseLockerByAdmin,
  releaseOwnLocker,
  seedLockers,
  setLockerDisabled,
} from "./index.js";
import { addUser, at, DAY, freshDb, T0 } from "./test-helpers.js";

describe("lockers", () => {
  it("seeds A01..An once", () => {
    const db = freshDb(3);
    expect(listLockers(db, T0).map((l) => l.id)).toEqual(["A01", "A02", "A03"]);
    expect(seedLockers(db, 5, T0)).toBe(0);
  });

  it("creates lockers and rejects clashes and bad input", () => {
    const db = freshDb(1);
    const ok = createLocker(
      db,
      {
        id: "B01",
        label: " Loker B ",
        plcAddress: { coil: 10, doorInput: 10 },
      },
      "admin",
      T0,
    );
    expect(ok).toEqual({ ok: true, value: { id: "B01" } });
    expect(listLockers(db, T0)[1]).toMatchObject({
      label: "Loker B",
      plcAddress: { coil: 10, doorInput: 10 },
      door: "unknown",
    });
    const clash = createLocker(
      db,
      { id: "B02", label: "x", plcAddress: { coil: 10, doorInput: 11 } },
      "admin",
      T0,
    );
    expect(clash).toMatchObject({ code: "conflict" });
    for (const bad of [
      { id: "no space", label: "x", plcAddress: { coil: 1, doorInput: 1 } },
      { id: "C1", label: " ", plcAddress: { coil: 1, doorInput: 1 } },
      { id: "C1", label: "x", plcAddress: { coil: 70000, doorInput: 1 } },
    ]) {
      expect(createLocker(db, bad, "admin", T0)).toMatchObject({
        code: "validation_failed",
      });
    }
  });

  it("disables only a free locker and hides PLC wiring publicly", () => {
    const db = freshDb(2);
    const user = addUser(db, "u@x.io");
    assignLocker(
      db,
      { userId: user.id, lockerId: "A01", days: 1, actor: user.id },
      T0,
    );
    expect(setLockerDisabled(db, "A01", true, "admin", T0)).toMatchObject({
      code: "conflict",
    });
    expect(setLockerDisabled(db, "A02", true, "admin", T0)).toMatchObject({
      value: { status: "disabled" },
    });
    expect(setLockerDisabled(db, "A02", false, "admin", T0)).toMatchObject({
      value: { status: "available" },
    });
    expect(setLockerDisabled(db, "A01", false, "admin", T0)).toMatchObject({
      value: { status: "assigned" },
    });
    expect(setLockerDisabled(db, "ZZ", true, "admin", T0)).toMatchObject({
      code: "not_found",
    });
    expect(listPublicLockers(db, T0)[0]).toEqual({
      id: "A01",
      label: "Loker A01",
      status: "assigned",
      door: "unknown",
    });
  });
});

describe("assignments", () => {
  it("books a free locker and shows it as mine", () => {
    const db = freshDb();
    const user = addUser(db, "u@x.io");
    const result = assignLocker(
      db,
      { userId: user.id, lockerId: "A02", days: 3, actor: user.id },
      T0,
    );
    expect(result).toMatchObject({
      ok: true,
      value: { lockerId: "A02", endsAt: at(3 * DAY).toISOString() },
    });
    expect(getActiveAssignment(db, user.id, T0)?.lockerId).toBe("A02");
    expect(listLockers(db, T0)[1]).toMatchObject({
      status: "assigned",
      holder: "u@x.io",
    });
  });

  it("refuses double booking of a locker and a second locker per user", () => {
    const db = freshDb();
    const a = addUser(db, "a@x.io");
    const b = addUser(db, "b@x.io");
    assignLocker(
      db,
      { userId: a.id, lockerId: "A01", days: 1, actor: a.id },
      T0,
    );
    expect(
      assignLocker(
        db,
        { userId: b.id, lockerId: "A01", days: 1, actor: b.id },
        T0,
      ),
    ).toMatchObject({ code: "conflict", message: "Loker tidak tersedia" });
    expect(
      assignLocker(
        db,
        { userId: a.id, lockerId: "A02", days: 1, actor: a.id },
        T0,
      ),
    ).toMatchObject({ code: "conflict", message: /sudah memakai/ });
  });

  it("validates days, user and locker", () => {
    const db = freshDb();
    const a = addUser(db, "a@x.io");
    for (const days of [0, 31, 1.5]) {
      expect(
        assignLocker(
          db,
          { userId: a.id, lockerId: "A01", days, actor: a.id },
          T0,
        ),
      ).toMatchObject({ code: "validation_failed" });
    }
    expect(
      assignLocker(
        db,
        { userId: "ghost", lockerId: "A01", days: 1, actor: "x" },
        T0,
      ),
    ).toMatchObject({ code: "not_found" });
    expect(
      assignLocker(
        db,
        { userId: a.id, lockerId: "ZZ", days: 1, actor: a.id },
        T0,
      ),
    ).toMatchObject({ code: "not_found" });
  });

  it("expires at ends_at and frees the locker", () => {
    const db = freshDb();
    const a = addUser(db, "a@x.io");
    assignLocker(
      db,
      { userId: a.id, lockerId: "A01", days: 1, actor: a.id },
      T0,
    );
    expect(getActiveAssignment(db, a.id, at(DAY - 1))).not.toBeNull();
    expect(getActiveAssignment(db, a.id, at(DAY))).toBeNull();
    expect(listLockers(db, at(DAY))[0]?.status).toBe("available");
  });

  it("releases by the user and by an admin", () => {
    const db = freshDb();
    const a = addUser(db, "a@x.io");
    const admin = addUser(db, "admin@x.io", "admin");
    assignLocker(
      db,
      { userId: a.id, lockerId: "A01", days: 1, actor: a.id },
      T0,
    );
    expect(releaseOwnLocker(db, a.id, at(1))).toEqual({
      ok: true,
      value: { lockerId: "A01" },
    });
    expect(releaseOwnLocker(db, a.id, at(2))).toMatchObject({
      code: "not_found",
    });

    assignLocker(
      db,
      { userId: a.id, lockerId: "A02", days: 1, actor: admin.id },
      at(3),
    );
    expect(releaseLockerByAdmin(db, "A02", admin.id, at(4))).toMatchObject({
      ok: true,
    });
    expect(releaseLockerByAdmin(db, "A02", admin.id, at(5))).toMatchObject({
      code: "not_found",
    });
    expect(listLockers(db, at(6)).every((l) => l.status === "available")).toBe(
      true,
    );
  });
});
