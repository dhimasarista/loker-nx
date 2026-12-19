import { assignLocker } from "@loker/core";
import { afterEach, describe, expect, it } from "vitest";
import { addUser, plcUp, useMemoryDb } from "@/test/helpers";
import { setDb } from "./db";
import { buildSnapshot, snapshotKey } from "./snapshot";

describe("buildSnapshot", () => {
  afterEach(() => setDb(undefined));

  it("hides PLC wiring and holder email", () => {
    const db = useMemoryDb();
    const { user } = addUser(db, "holder@contoh.com");
    assignLocker(
      db,
      { userId: user.id, actor: user.id, lockerId: "A02", days: 1 },
      new Date(),
    );
    const snapshot = buildSnapshot(db, new Date());
    const json = JSON.stringify(snapshot);
    expect(json).not.toContain("plcAddress");
    expect(json).not.toContain("coil");
    expect(json).not.toContain("holder@contoh.com");
    expect(snapshot.lockers.find((l) => l.id === "A02")?.status).toBe(
      "assigned",
    );
  });

  it("reports the PLC offline without a heartbeat", () => {
    const snapshot = buildSnapshot(useMemoryDb(), new Date());
    expect(snapshot.plc).toEqual({ online: false });
  });

  it("reports the PLC online after a heartbeat", () => {
    const db = useMemoryDb();
    plcUp(db);
    const snapshot = buildSnapshot(db, new Date());
    expect(snapshot.plc).toEqual({ online: true });
    expect(snapshot).not.toHaveProperty("gateway");
  });

  it("change key ignores generatedAt", () => {
    const db = useMemoryDb();
    plcUp(db);
    const now = new Date();
    const a = buildSnapshot(db, now);
    const b = buildSnapshot(db, new Date(now.getTime() + 100));
    expect(a.generatedAt).not.toBe(b.generatedAt);
    expect(snapshotKey(a)).toBe(snapshotKey(b));
    const { user } = addUser(db, "holder@contoh.com");
    assignLocker(
      db,
      { userId: user.id, actor: user.id, lockerId: "A01", days: 1 },
      now,
    );
    expect(snapshotKey(a)).not.toBe(snapshotKey(buildSnapshot(db, now)));
  });
});
