import {
  appendEvent,
  applyDoorStates,
  assignLocker,
  createUser,
  openDatabase,
  recordHeartbeat,
  seedLockers,
  setLockerDisabled,
  type Database,
} from "@loker/core";
import { describe, expect, it } from "vitest";
import { loadMonitor } from "./monitor-data";

const TZ = "Asia/Jakarta";
const NOW = new Date("2026-12-18T07:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW.getTime() - ms);

function setup(lockers = 4): Database {
  const db = openDatabase(":memory:");
  seedLockers(db, lockers, ago(48 * HOUR));
  return db;
}

function user(db: Database, email: string): string {
  const created = createUser(
    db,
    { email, name: "Rahasia Orang", passwordHash: "x", role: "user" },
    ago(48 * HOUR),
  );
  if (!created.ok) throw new Error(created.message);
  return created.value.id;
}

describe("loadMonitor", () => {
  it("summarises lockers, users, ending-soon and activity from real rows", () => {
    const db = setup(4);
    const a = user(db, "a@x.io");
    const b = user(db, "b@x.io");
    // A01: one-day rental started 20 h ago, so 4 h are left.
    assignLocker(
      db,
      { userId: a, lockerId: "A01", days: 1, actor: a },
      ago(20 * HOUR),
    );
    // A02: three-day rental started now.
    assignLocker(db, { userId: b, lockerId: "A02", days: 3, actor: b }, NOW);
    setLockerDisabled(db, "A04", true, "system", NOW);
    recordHeartbeat(db, true, NOW);
    applyDoorStates(db, [{ lockerId: "A02", door: "open" }], NOW);

    const data = loadMonitor(db, NOW, TZ);

    expect(data.counts).toEqual({
      total: 4,
      inUse: 2,
      available: 1,
      disabled: 1,
      doorsOpen: 1,
      users: 2,
    });
    expect(
      data.tiles.map((t) => [t.id, t.status, t.door, t.remaining]),
    ).toEqual([
      ["A01", "assigned", "unknown", "sisa 4 jam"],
      ["A02", "assigned", "open", "sisa 3 hari"],
      ["A03", "available", "unknown", null],
      ["A04", "disabled", "unknown", null],
    ]);
    expect(data.endingSoon).toEqual([
      { id: "A01", label: "Loker A01", remaining: "sisa 4 jam" },
    ]);
    expect(data.activity.map((x) => x.text)).toEqual([
      "Loker A02 dipakai",
      "Loker A01 dipakai",
    ]);
    expect(data.activity[0]!.time).toBe("14:00");
    expect(data.attention).toBe("doors");
    expect(data.system).toEqual({
      gatewayOnline: true,
      plcOnline: true,
      gatewaySeen: "14:00:00",
      plcOfflineSince: null,
    });
    expect(data.updated).toBe("14:00:00");
    expect(data.usage).toHaveLength(24);
    expect(data.usage.at(-1)).toEqual({ hour: "14:00", count: 2 });
    expect(data.tiles.map((t) => t.endingSoon)).toEqual([
      true,
      false,
      false,
      false,
    ]);
    // Records start 48 h ago: a 24 h comparison exists, a 7-day one does not.
    expect(data.trends.inUseDayAgo).toBe(0);
    expect(data.trends.newUsersWeek).toBeNull();
    expect(data.trends.registrations).toHaveLength(14);
    expect(data.trends.registrations[11]).toBe(2);
    expect(data.trends.registrations.reduce((a, n) => a + n, 0)).toBe(2);
    expect(JSON.stringify(data)).not.toMatch(/Rahasia|a@x\.io|b@x\.io/);
  });

  it("compares with a day ago and counts the week once the data is old enough", () => {
    const db = openDatabase(":memory:");
    seedLockers(db, 2, ago(10 * DAY));
    const created = createUser(
      db,
      { email: "old@x.io", name: "Lama", passwordHash: "x", role: "user" },
      ago(9 * DAY),
    );
    if (!created.ok) throw new Error(created.message);
    const fresh = createUser(
      db,
      { email: "new@x.io", name: "Baru", passwordHash: "x", role: "user" },
      ago(2 * DAY),
    );
    if (!fresh.ok) throw new Error(fresh.message);
    assignLocker(
      db,
      { userId: created.value.id, lockerId: "A01", days: 2, actor: "x" },
      ago(30 * HOUR),
    );

    const { trends } = loadMonitor(db, NOW, TZ);

    expect(trends.inUseDayAgo).toBe(1);
    expect(trends.newUsersWeek).toBe(1);
  });

  it("puts the system first when the PLC is offline, with the time it went", () => {
    const db = setup(2);
    recordHeartbeat(db, false, NOW);
    appendEvent(db, { lockerId: null, kind: "plc_offline" }, ago(HOUR));

    const data = loadMonitor(db, NOW, TZ);

    expect(data.attention).toBe("system");
    expect(data.system).toMatchObject({
      gatewayOnline: true,
      plcOnline: false,
      plcOfflineSince: "13:00",
    });
  });

  it("reports a gateway that never connected and hides the empty chart", () => {
    const db = setup(2);

    const data = loadMonitor(db, NOW, TZ);

    expect(data.system).toEqual({
      gatewayOnline: false,
      plcOnline: false,
      gatewaySeen: null,
      plcOfflineSince: null,
    });
    expect(data.attention).toBe("system");
    expect(data.usage).toEqual([]);
    expect(data.activity).toEqual([]);
    expect(data.endingSoon).toEqual([]);
  });

  it("asks for no attention when there are no lockers at all", () => {
    const db = setup(0);
    const data = loadMonitor(db, NOW, TZ);
    expect(data.tiles).toEqual([]);
    expect(data.attention).toBeNull();
    // An empty database has no past to compare with.
    expect(data.trends.inUseDayAgo).toBeNull();
    expect(data.trends.newUsersWeek).toBeNull();
  });

  it("asks for no attention when everything is online and shut", () => {
    const db = setup(1);
    recordHeartbeat(db, true, NOW);
    applyDoorStates(db, [{ lockerId: "A01", door: "closed" }], NOW);
    expect(loadMonitor(db, NOW, TZ).attention).toBeNull();
  });
});
