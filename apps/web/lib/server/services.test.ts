import { listAudit, listLockers, type Database } from "@loker/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { okState } from "@/lib/action-state";
import {
  addUser,
  presenceToken,
  useMemoryDb,
  type TestUser,
} from "@/test/helpers";
import {
  adminAssign,
  adminCreateLocker,
  adminRelease,
  adminSetDisabled,
  adminSetRole,
} from "./admin-service";
import { loadDashboard } from "./dashboard-data";
import { setDb } from "./db";
import { bookLocker, extendOwn, releaseOwn } from "./locker-service";

const now = () => new Date();

describe("locker-service", () => {
  let db: Database;
  let user: TestUser;
  beforeEach(() => {
    db = useMemoryDb();
    user = addUser(db, "u@contoh.com");
  });
  afterEach(() => setDb(undefined));

  it("books, refuses a second booking, then releases", () => {
    expect(
      bookLocker(db, user.user, { lockerId: "A01", days: 3 }, now()),
    ).toEqual({
      status: "ok",
      message: "Loker A01 sekarang milikmu",
    });
    expect(
      bookLocker(db, user.user, { lockerId: "A02", days: 1 }, now()).status,
    ).toBe("error");
    expect(releaseOwn(db, user.user, now()).status).toBe("ok");
    expect(releaseOwn(db, user.user, now())).toEqual({
      status: "error",
      message: "Kamu belum memakai loker",
    });
  });

  it("validates the days range", () => {
    const state = bookLocker(
      db,
      user.user,
      { lockerId: "A01", days: 31 },
      now(),
    );
    expect(state.status).toBe("error");
    expect(
      bookLocker(db, user.user, { lockerId: "A01", days: Number.NaN }, now())
        .status,
    ).toBe("error");
  });

  it("extends the own rental and reports errors", () => {
    expect(extendOwn(db, user.user, 1, now())).toEqual({
      status: "error",
      message: "Kamu belum memakai loker",
    });
    bookLocker(db, user.user, { lockerId: "A01", days: 1 }, now());
    expect(extendOwn(db, user.user, 2, now())).toEqual({
      status: "ok",
      message: "Loker A01 diperpanjang 2 hari",
    });
    expect(extendOwn(db, user.user, 30, now()).status).toBe("error");
  });
});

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
      adminAssign(db, u, { userId: u.id, lockerId: "A01", days: 1 }, now()),
      adminCreateLocker(
        db,
        u,
        { id: "B1", label: "B1", coil: 9, doorInput: 9 },
        now(),
      ),
      adminSetRole(db, u, { userId: u.id, role: "admin" }, now()),
    ];
    expect(results.every((r) => r.status === "error")).toBe(true);
  });

  it("assigns, releases, disables and enables a locker", () => {
    const a = admin.user;
    expect(
      adminAssign(db, a, { userId: "", lockerId: "A01", days: 1 }, now())
        .status,
    ).toBe("error");
    expect(
      adminAssign(
        db,
        a,
        { userId: user.user.id, lockerId: "A01", days: 2 },
        now(),
      ).status,
    ).toBe("ok");
    expect(adminSetDisabled(db, a, "A01", true, now()).status).toBe("error");
    expect(adminRelease(db, a, "A01", now()).status).toBe("ok");
    expect(adminRelease(db, a, "A01", now()).status).toBe("error");
    expect(adminSetDisabled(db, a, "A01", true, now())).toEqual(
      okState("Loker A01 dinonaktifkan"),
    );
    expect(adminSetDisabled(db, a, "A01", false, now())).toEqual(
      okState("Loker A01 diaktifkan"),
    );
  });

  it("creates a locker and rejects a clashing coil", () => {
    const a = admin.user;
    expect(
      adminCreateLocker(
        db,
        a,
        { id: " B01 ", label: "Loker B01", coil: 50, doorInput: 50 },
        now(),
      ).status,
    ).toBe("ok");
    expect(listLockers(db, now()).some((l) => l.id === "B01")).toBe(true);
    expect(
      adminCreateLocker(
        db,
        a,
        { id: "B02", label: "B02", coil: 50, doorInput: 51 },
        now(),
      ).status,
    ).toBe("error");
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

describe("loadDashboard", () => {
  afterEach(() => setDb(undefined));

  it("adds admin data only for admins and reads presence", () => {
    const db = useMemoryDb();
    const admin = addUser(db, "admin@contoh.com", "admin").user;
    const user = addUser(db, "u@contoh.com").user;
    const forUser = loadDashboard(db, user, undefined, "W", now());
    expect(forUser.admin).toBeNull();
    expect(forUser.presence).toBeNull();
    expect(forUser.assignment).toBeNull();
    expect(forUser.snapshot.lockers).toHaveLength(3);

    const forAdmin = loadDashboard(db, admin, presenceToken(), "W", now());
    expect(forAdmin.presence?.kioskId).toBe("kiosk-1");
    expect(forAdmin.admin?.users).toHaveLength(2);
    expect(forAdmin.admin?.lockers[0]?.plcAddress).toEqual({
      coil: 0,
      doorInput: 0,
    });
  });
});
