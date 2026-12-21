import {
  findUserById,
  listAudit,
  listLockers,
  scanBarcode,
  type Database,
} from "@loker/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { okState } from "@/lib/action-state";
import {
  addUser,
  holdLocker,
  useMemoryDb,
  type TestUser,
} from "@/test/helpers";
import {
  adminCreateLocker,
  adminRegenerateBarcode,
  adminRelease,
  adminSetDisabled,
  adminSetRole,
  lockerCapReached,
} from "./admin-service";
import { loadUserStatus } from "./dashboard-data";
import { setDb } from "./db";

const now = () => new Date();

describe("admin-service", () => {
  let db: Database;
  let admin: TestUser;
  let user: TestUser;
  beforeEach(() => {
    db = useMemoryDb();
    admin = addUser(db, "admin@contoh.com", "admin");
    user = addUser(db, "u@contoh.com");
  });
  afterEach(() => setDb(undefined));

  it("refuses non-admins everywhere", () => {
    const u = user.user;
    const results = [
      adminSetDisabled(db, u, "A01", true, now()),
      adminRelease(db, u, "A01", now()),
      adminRegenerateBarcode(db, u, u.id, now()),
      adminCreateLocker(db, u, { id: "B1", label: "B1", coil: 4 }, now()),
      adminSetRole(db, u, { userId: u.id, role: "admin" }, now()),
    ];
    expect(results.every((r) => r.status === "error")).toBe(true);
  });

  it("force-releases a stored locker, then disables and enables it", () => {
    const a = admin.user;
    holdLocker(db, user.user, "A01", "stored");
    expect(adminSetDisabled(db, a, "A01", true, now()).status).toBe("error");
    expect(adminRelease(db, a, "A01", now())).toEqual(
      okState("Loker A01 dilepas"),
    );
    expect(adminRelease(db, a, "A01", now()).status).toBe("error");
    expect(adminSetDisabled(db, a, "A01", true, now())).toEqual(
      okState("Loker A01 dinonaktifkan"),
    );
    expect(adminSetDisabled(db, a, "A01", false, now())).toEqual(
      okState("Loker A01 diaktifkan"),
    );
  });

  it("force-release queues a take command for the PLC latch", () => {
    holdLocker(db, user.user, "A01", "stored");
    adminRelease(db, admin.user, "A01", now());
    expect(
      db
        .prepare("SELECT intent FROM commands ORDER BY rowid DESC LIMIT 1")
        .get(),
    ).toEqual({ intent: "take" });
  });

  it("issues a new barcode, audits it, and the old one stops working", () => {
    const old = user.user.barcode;
    const state = adminRegenerateBarcode(db, admin.user, user.user.id, now());
    const fresh = findUserById(db, user.user.id)?.barcode ?? "";
    expect(fresh).not.toBe("");
    expect(fresh).not.toBe(old);
    expect(state).toEqual(okState(`Barcode baru untuk u@contoh.com: ${fresh}`));
    expect(
      listAudit(db, 5).some((e) => e.action === "barcode_regenerate"),
    ).toBe(true);
    const scan = scanBarcode(db, old, "store", null, now());
    expect(scan.ok).toBe(false);
    expect(
      adminRegenerateBarcode(db, admin.user, "missing", now()).status,
    ).toBe("error");
  });

  it("creates a locker and rejects a clashing or out-of-range slot", () => {
    const a = admin.user;
    expect(
      adminCreateLocker(
        db,
        a,
        { id: " B01 ", label: "Loker B01", coil: 3 },
        now(),
      ).status,
    ).toBe("ok");
    expect(listLockers(db).find((l) => l.id === "B01")?.plcAddress).toEqual({
      coil: 3,
      doorInput: 3,
    });
    expect(
      adminCreateLocker(
        db,
        a,
        { id: "B02", label: "B02", coil: 3, doorInput: 51 },
        now(),
      ).status,
    ).toBe("error");
    expect(
      adminCreateLocker(db, a, { id: "B03", label: "B03", coil: 6 }, now()),
    ).toEqual({ status: "error", message: "Slot PLC (coil) harus 0 sampai 5" });
  });

  it("reports the six-locker cap and refuses a seventh", () => {
    const a = admin.user;
    expect(lockerCapReached(db)).toBe(false);
    for (let i = 4; i <= 6; i++) {
      const created = adminCreateLocker(
        db,
        a,
        {
          id: `A0${i}`,
          label: `LOKER-0${i}`,
          coil: i - 1,
        },
        now(),
      );
      expect(created.status).toBe("ok");
    }
    expect(lockerCapReached(db)).toBe(true);
    expect(
      adminCreateLocker(
        db,
        a,
        { id: "A07", label: "LOKER-07", coil: 5 },
        now(),
      ),
    ).toEqual({ status: "error", message: "Maksimal 6 loker" });
  });

  it("changes roles, audits it, and protects the last admin", () => {
    const a = admin.user;
    expect(
      adminSetRole(db, a, { userId: user.user.id, role: "root" }, now()).status,
    ).toBe("error");
    expect(adminSetRole(db, a, { userId: a.id, role: "user" }, now())).toEqual({
      status: "error",
      message: "Admin terakhir tidak bisa diturunkan",
    });
    expect(
      adminSetRole(db, a, { userId: user.user.id, role: "admin" }, now())
        .status,
    ).toBe("ok");
    expect(listAudit(db, 5).some((e) => e.action === "role_change")).toBe(true);
    expect(
      adminSetRole(db, a, { userId: "missing", role: "user" }, now()).status,
    ).toBe("error");
  });
});

describe("loadUserStatus", () => {
  afterEach(() => setDb(undefined));

  it("returns the barcode and no locker for a new user", () => {
    const db = useMemoryDb();
    const { user } = addUser(db, "u@contoh.com");
    expect(loadUserStatus(db, user)).toEqual({
      barcode: user.barcode,
      assignment: null,
    });
  });

  it("follows the locker through the two scans", () => {
    const db = useMemoryDb();
    const { user } = addUser(db, "u@contoh.com");
    holdLocker(db, user, "A02", "depositing");
    expect(loadUserStatus(db, user).assignment).toEqual({
      lockerLabel: "LOKER-02",
      phase: "depositing",
    });
  });

  it("falls back to the session barcode for a user missing from the database", () => {
    const db = useMemoryDb();
    expect(loadUserStatus(db, { id: "gone", barcode: "LKAAAAAAAAAA" })).toEqual(
      { barcode: "LKAAAAAAAAAA", assignment: null },
    );
  });
});
