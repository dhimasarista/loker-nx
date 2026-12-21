import { describe, expect, it } from "vitest";
import {
  getActiveAssignment,
  getCommand,
  getUserStatus,
  listAudit,
  listLockers,
  releaseLockerByAdmin,
  requestAdminUnlock,
} from "./index.js";
import { addUser, at, freshDb, holdLocker, plcUp, T0 } from "./test-helpers.js";

describe("getActiveAssignment", () => {
  it("returns the user's locker with its phase, or null", () => {
    const db = freshDb();
    const user = addUser(db, "u@x.io");
    expect(getActiveAssignment(db, user.id)).toBeNull();
    holdLocker(db, user.id, "A02", "depositing");
    expect(getActiveAssignment(db, user.id)).toMatchObject({
      lockerId: "A02",
      lockerLabel: "LOKER-02",
      phase: "depositing",
      door: "unknown",
      startsAt: T0.toISOString(),
    });
  });
});

describe("getUserStatus", () => {
  it("returns the barcode and the locker with its phase", () => {
    const db = freshDb();
    const user = addUser(db, "u@x.io");
    expect(getUserStatus(db, user.id)).toEqual({
      barcode: user.barcode,
      assignment: null,
    });
    holdLocker(db, user.id, "A03", "retrieving");
    expect(getUserStatus(db, user.id)).toEqual({
      barcode: user.barcode,
      assignment: { lockerLabel: "LOKER-03", phase: "retrieving" },
    });
    expect(getUserStatus(db, "ghost")).toBeNull();
  });
});

describe("releaseLockerByAdmin", () => {
  it("frees the locker, keeps history and cancels queued unlocks", () => {
    const db = freshDb();
    const user = addUser(db, "u@x.io");
    const admin = addUser(db, "admin@x.io", "admin");
    const id = holdLocker(db, user.id, "A01");
    plcUp(db);
    const unlock = requestAdminUnlock(db, admin, "A01", T0);
    if (!unlock.ok) throw new Error(unlock.message);

    expect(releaseLockerByAdmin(db, "A01", admin.id, at(1000))).toEqual({
      ok: true,
      value: { lockerId: "A01" },
    });
    expect(getActiveAssignment(db, user.id)).toBeNull();
    expect(listLockers(db)[0]?.status).toBe("available");
    expect(getCommand(db, unlock.value.commandId)).toMatchObject({
      status: "expired",
      error: "locker released",
    });
    expect(
      db
        .prepare("SELECT status, released_at FROM assignments WHERE id = ?")
        .get(id),
    ).toEqual({ status: "released", released_at: at(1000).toISOString() });
    expect(listAudit(db, 1)[0]).toMatchObject({
      action: "admin_release",
      lockerId: "A01",
    });
    expect(releaseLockerByAdmin(db, "A01", admin.id, at(2000))).toMatchObject({
      code: "not_found",
    });
  });

  it("queues a take command, the release that clears the PLC latch", () => {
    const db = freshDb(1);
    const user = addUser(db, "u@x.io");
    const admin = addUser(db, "admin@x.io", "admin");
    holdLocker(db, user.id, "A01");
    plcUp(db);
    releaseLockerByAdmin(db, "A01", admin.id, at(1000));
    const rows = db
      .prepare("SELECT intent, status, requested_by FROM commands")
      .all();
    expect(rows).toEqual([
      { intent: "take", status: "pending", requested_by: admin.id },
    ]);
  });

  it("does not touch commands already sent", () => {
    const db = freshDb(1);
    const user = addUser(db, "u@x.io");
    const admin = addUser(db, "admin@x.io", "admin");
    holdLocker(db, user.id, "A01");
    plcUp(db);
    const unlock = requestAdminUnlock(db, admin, "A01", T0);
    if (!unlock.ok) throw new Error(unlock.message);
    db.prepare("UPDATE commands SET status = 'sent' WHERE id = ?").run(
      unlock.value.commandId,
    );
    releaseLockerByAdmin(db, "A01", admin.id, at(1000));
    expect(getCommand(db, unlock.value.commandId)?.status).toBe("sent");
  });
});
