import { describe, expect, it } from "vitest";
import { MAX_LOCKERS } from "@loker/contracts";
import {
  countLockers,
  createLocker,
  listLockers,
  listPublicLockers,
  seedLockers,
  setLockerDisabled,
} from "./index.js";
import { addUser, freshDb, holdLocker, T0 } from "./test-helpers.js";

describe("lockers", () => {
  it("seeds A01..An once", () => {
    const db = freshDb(3);
    expect(listLockers(db).map((l) => l.id)).toEqual(["A01", "A02", "A03"]);
    expect(seedLockers(db, 5, T0)).toBe(0);
  });

  it("creates lockers and rejects clashes and bad input", () => {
    const db = freshDb(1);
    const ok = createLocker(
      db,
      {
        id: "B01",
        label: " Loker B ",
        plcAddress: { coil: 4, doorInput: 10 },
      },
      "admin",
      T0,
    );
    expect(ok).toEqual({ ok: true, value: { id: "B01" } });
    expect(listLockers(db)[1]).toMatchObject({
      label: "Loker B",
      plcAddress: { coil: 4, doorInput: 10 },
      door: "unknown",
    });
    const clash = createLocker(
      db,
      { id: "B02", label: "x", plcAddress: { coil: 4, doorInput: 11 } },
      "admin",
      T0,
    );
    expect(clash).toMatchObject({ code: "conflict" });
    for (const bad of [
      { id: "no space", label: "x", plcAddress: { coil: 1, doorInput: 1 } },
      { id: "C1", label: " ", plcAddress: { coil: 1, doorInput: 1 } },
      { id: "C1", label: "x", plcAddress: { coil: 70000, doorInput: 1 } },
      { id: "C1", label: "x", plcAddress: { coil: 6, doorInput: 1 } },
      { id: "C1", label: "x", plcAddress: { coil: 1, doorInput: -1 } },
    ]) {
      expect(createLocker(db, bad, "admin", T0)).toMatchObject({
        code: "validation_failed",
      });
    }
  });

  it("lets a door input repeat and stores a free one instead", () => {
    const db = freshDb(2);
    expect(
      createLocker(
        db,
        { id: "B01", label: "x", plcAddress: { coil: 3, doorInput: 0 } },
        "admin",
        T0,
      ).ok,
    ).toBe(true);
    expect(listLockers(db)[2]).toMatchObject({
      id: "B01",
      plcAddress: { coil: 3, doorInput: 2 },
    });
  });

  it("refuses a slot past 5 with a clear message", () => {
    const db = freshDb(1);
    expect(
      createLocker(
        db,
        { id: "B01", label: "x", plcAddress: { coil: 6, doorInput: 6 } },
        "admin",
        T0,
      ),
    ).toMatchObject({
      code: "validation_failed",
      message: "Slot PLC (coil) harus 0 sampai 5",
    });
  });

  it("disables only a free locker and hides PLC wiring publicly", () => {
    const db = freshDb(2);
    const user = addUser(db, "u@x.io");
    holdLocker(db, user.id, "A01");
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
    expect(listPublicLockers(db)[0]).toEqual({
      id: "A01",
      label: "Loker A01",
      status: "assigned",
      door: "unknown",
    });
  });
});

describe("locker views", () => {
  it("shows the holder and phase of a locker in use", () => {
    const db = freshDb(2);
    const user = addUser(db, "u@x.io");
    holdLocker(db, user.id, "A02", "retrieving");
    expect(listLockers(db)[1]).toMatchObject({
      status: "assigned",
      holder: "u@x.io",
      phase: "retrieving",
    });
    expect(listLockers(db)[0]).toMatchObject({ holder: null, phase: null });
  });
});

describe("locker cap", () => {
  it("never seeds or creates more than MAX_LOCKERS lockers", () => {
    const db = freshDb(0);
    expect(seedLockers(db, 10, T0)).toBe(MAX_LOCKERS);
    expect(countLockers(db)).toBe(6);
    expect(
      createLocker(
        db,
        { id: "B01", label: "x", plcAddress: { coil: 5, doorInput: 50 } },
        "admin",
        T0,
      ),
    ).toEqual({ ok: false, code: "conflict", message: "Maksimal 6 loker" });
    const fresh = freshDb(0);
    expect(seedLockers(fresh)).toBe(6);
  });

  it("leaves an older database with more lockers untouched", () => {
    const db = freshDb(0);
    for (let i = 0; i < 8; i++) {
      db.prepare(
        "INSERT INTO lockers (id, label, coil, door_input, status) VALUES (?, ?, ?, ?, 'available')",
      ).run(`X${i}`, `X${i}`, i, i);
    }
    expect(seedLockers(db, 6, T0)).toBe(0);
    expect(countLockers(db)).toBe(8);
    expect(
      createLocker(
        db,
        { id: "B01", label: "x", plcAddress: { coil: 5, doorInput: 50 } },
        "admin",
        T0,
      ),
    ).toMatchObject({ code: "conflict" });
  });
});
