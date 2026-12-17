import { MAX_BOOKING_DAYS } from "@loker/contracts";
import { describe, expect, it } from "vitest";
import {
  assignLocker,
  extendOwnAssignment,
  getActiveAssignment,
  listAudit,
  type Database,
} from "./index.js";
import { addUser, at, DAY, freshDb, T0 } from "./test-helpers.js";

function book(db: Database, days: number) {
  const user = addUser(db, "u@x.io");
  assignLocker(
    db,
    { userId: user.id, lockerId: "A01", days, actor: user.id },
    T0,
  );
  return user;
}

describe("extendOwnAssignment", () => {
  it("adds days to the current end, not to now", () => {
    const db = freshDb(1);
    const user = book(db, 2);
    const result = extendOwnAssignment(db, user.id, 3, at(DAY));
    expect(result).toMatchObject({
      ok: true,
      value: { endsAt: at(5 * DAY).toISOString(), lockerId: "A01" },
    });
    expect(getActiveAssignment(db, user.id, at(DAY))?.endsAt).toBe(
      at(5 * DAY).toISOString(),
    );
  });

  it("refuses to go past the maximum remaining time", () => {
    const db = freshDb(1);
    const user = book(db, MAX_BOOKING_DAYS - 1);
    expect(extendOwnAssignment(db, user.id, 2, T0)).toMatchObject({
      ok: false,
      code: "validation_failed",
      message: expect.stringContaining(String(MAX_BOOKING_DAYS)),
    });
    expect(extendOwnAssignment(db, user.id, 1, T0).ok).toBe(true);
    // Time already used makes room again.
    expect(extendOwnAssignment(db, user.id, 2, at(2 * DAY)).ok).toBe(true);
  });

  it("cannot extend an expired assignment", () => {
    const db = freshDb(1);
    const user = book(db, 1);
    expect(extendOwnAssignment(db, user.id, 1, at(DAY + 1))).toMatchObject({
      ok: false,
      code: "not_found",
    });
  });

  it("needs an active assignment", () => {
    const db = freshDb(1);
    const user = addUser(db, "u@x.io");
    expect(extendOwnAssignment(db, user.id, 1, T0)).toEqual({
      ok: false,
      code: "not_found",
      message: "Kamu belum memakai loker",
    });
  });

  it("rejects invalid days", () => {
    const db = freshDb(1);
    const user = book(db, 1);
    for (const days of [0, -1, 1.5, MAX_BOOKING_DAYS + 1, Number.NaN]) {
      expect(extendOwnAssignment(db, user.id, days, T0)).toMatchObject({
        ok: false,
        code: "validation_failed",
      });
    }
  });

  it("writes an audit row", () => {
    const db = freshDb(1);
    const user = book(db, 1);
    extendOwnAssignment(db, user.id, 2, T0);
    expect(listAudit(db, 1)[0]).toMatchObject({
      action: "extend",
      lockerId: "A01",
      result: "ok",
      detail: "+2 hari",
    });
  });
});
